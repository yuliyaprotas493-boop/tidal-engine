//! wgpu 31 physical sky & atmosphere rendering pipeline (`tidal-sky`).
//!
//! Architecture (Sébastien Hillaire EGSR 2020 + Bruneton 2017 + SebLague Clouds):
//! 1. Static Precomputation Pass (startup / parameter change only, 0 ms/frame steady state):
//!    - Transmittance LUT (`Rgba16Float`, 2D render pass)
//!    - Multiple-Scattering LUT (`Rgba16Float`, 2D render pass)
//! 2. Dynamic Per-Frame (or dirty-state) LUT Pass:
//!    - Sky-View LUT (`Rgba16Float`, 2D render pass, altitude + sun/moon dependent)
//!    - Aerial Perspective Volume LUT (`Rgba16Float`, 3D compute shader)
//! 3. Final Sky + Cloud Layer + Exposure/Tone-Mapping Render Pass:
//!    - Fullscreen pass consuming the 4 LUTs.

use crate::config::{AtmosphereParams, QualityTier, SkyAtmosphereUniform, SKY_UNIFORM_BYTES};
use crate::solar::SolarState;
use glam::Vec3;
use wgpu::util::DeviceExt;

pub const SKY_COMMON_WGSL: &str = include_str!("../shaders/sky_common.wgsl");
pub const TRANSMITTANCE_WGSL: &str = include_str!("../shaders/transmittance_lut.wgsl");
pub const MULTISCATTER_WGSL: &str = include_str!("../shaders/multiscatter_lut.wgsl");
pub const SKY_VIEW_WGSL: &str = include_str!("../shaders/sky_view_lut.wgsl");
pub const AERIAL_PERSPECTIVE_WGSL: &str = include_str!("../shaders/aerial_perspective.wgsl");
pub const SKY_RENDER_WGSL: &str = include_str!("../shaders/sky_render.wgsl");

/// Total uncompressed WGSL source size across all 6 shader files (bytes).
pub fn total_shader_source_bytes() -> usize {
    SKY_COMMON_WGSL.len()
        + TRANSMITTANCE_WGSL.len()
        + MULTISCATTER_WGSL.len()
        + SKY_VIEW_WGSL.len()
        + AERIAL_PERSPECTIVE_WGSL.len()
        + SKY_RENDER_WGSL.len()
}

/// Exact GPU resource and memory breakdown for a configured `QualityTier`.
#[derive(Clone, Copy, Debug)]
pub struct SkyMemoryReport {
    pub tier: QualityTier,
    pub transmittance_bytes: u64,
    pub multiscatter_bytes: u64,
    pub sky_view_bytes: u64,
    pub aerial_perspective_bytes: u64,
    pub uniform_buffer_bytes: u64,
    pub shader_source_bytes: u64,
    pub total_vram_bytes: u64,
}

/// CPU-side linear-space lighting snapshot for terrain/bird/water shaders that
/// do not sample the GPU Sky-View LUT directly.
#[derive(Clone, Copy, Debug)]
pub struct LightingSnapshot {
    pub sun_direction: Vec3,
    pub sun_color_linear: Vec3,
    pub sun_intensity: f32,
    pub sky_zenith_linear: Vec3,
    pub sky_horizon_linear: Vec3,
    pub exposure_ev100: f32,
    pub exposure_scale: f32,
}

impl LightingSnapshot {
    /// Analytical CPU approximation matching the physical solar state (linear RGB).
    pub fn from_solar(solar: &SolarState, exposure_scale: f32) -> Self {
        let elev = solar.sun_elevation_deg as f32;
        let sun_vis = ((elev + 2.0) / 14.0).clamp(0.0, 1.0);
        // Approximate optical airmass reddening near horizon (Kasten & Young 1989).
        let airmass = if elev > 0.0 {
            1.0 / (elev.to_radians().sin() + 0.50572 * (elev + 6.07995).powf(-1.6364))
        } else {
            38.0
        };
        // Exponential Rayleigh+Ozone transmittance approximation at sea level.
        let t_r = (-0.095 * airmass).exp();
        let t_g = (-0.195 * airmass).exp();
        let t_b = (-0.420 * airmass).exp();
        let sun_color_linear = Vec3::new(t_r, t_g, t_b).clamp(Vec3::ZERO, Vec3::ONE);
        let sun_intensity = 20.0 * sun_vis;

        let day = solar.day_factor;
        let twi = solar.twilight_factor;
        let sky_zenith_linear = Vec3::new(0.001, 0.002, 0.004)
            + Vec3::new(0.14, 0.30, 0.65) * day * 2.2
            + Vec3::new(0.05, 0.10, 0.24) * twi;
        let sky_horizon_linear = Vec3::new(0.002, 0.003, 0.005)
            + Vec3::new(0.52, 0.60, 0.70) * day * 1.6
            + Vec3::new(0.45, 0.22, 0.10) * twi;

        Self {
            sun_direction: solar.sun_dir,
            sun_color_linear,
            sun_intensity,
            sky_zenith_linear,
            sky_horizon_linear,
            exposure_ev100: solar.auto_ev100,
            exposure_scale,
        }
    }
}

/// Complete wgpu 31 physical sky & atmosphere renderer.
pub struct SkyAtmosphereRenderer {
    tier: QualityTier,
    params: AtmosphereParams,
    static_luts_valid: bool,

    uniform_buffer: wgpu::Buffer,
    lut_sampler: wgpu::Sampler,

    _transmittance_tex: wgpu::Texture,
    transmittance_view: wgpu::TextureView,
    _multiscatter_tex: wgpu::Texture,
    multiscatter_view: wgpu::TextureView,
    _sky_view_tex: wgpu::Texture,
    sky_view_view: wgpu::TextureView,
    _aerial_tex: wgpu::Texture,
    aerial_view: wgpu::TextureView,

    transmittance_pipeline: wgpu::RenderPipeline,
    transmittance_bg: wgpu::BindGroup,

    multiscatter_pipeline: wgpu::RenderPipeline,
    multiscatter_bg: wgpu::BindGroup,

    sky_view_pipeline: wgpu::RenderPipeline,
    sky_view_bg: wgpu::BindGroup,

    aerial_pipeline: wgpu::ComputePipeline,
    aerial_bg: wgpu::BindGroup,

    sky_render_pipeline: wgpu::RenderPipeline,
    sky_render_bg: wgpu::BindGroup,
}

impl SkyAtmosphereRenderer {
    pub fn new(
        device: &wgpu::Device,
        target_format: wgpu::TextureFormat,
        tier: QualityTier,
        params: AtmosphereParams,
    ) -> Self {
        let initial_uniform = SkyAtmosphereUniform {
            inv_view_proj: glam::Mat4::IDENTITY.to_cols_array_2d(),
            sun_dir_illuminance: [0.0, 0.5, 0.866, params.sun_illuminance],
            moon_dir_illuminance: [0.0, -0.5, -0.866, 0.001],
            camera_pos_alt_km: [0.0, 2.0, 0.0, 0.002],
            planet_params: [
                params.planet_radius_km,
                params.atmosphere_radius_km,
                params.rayleigh_scale_height_km,
                params.mie_scale_height_km,
            ],
            rayleigh_mie_scat: [
                params.rayleigh_scattering_per_km[0],
                params.rayleigh_scattering_per_km[1],
                params.rayleigh_scattering_per_km[2],
                params.mie_scattering_per_km,
            ],
            ozone_mie_abs: [
                params.ozone_absorption_per_km[0],
                params.ozone_absorption_per_km[1],
                params.ozone_absorption_per_km[2],
                params.mie_absorption_per_km,
            ],
            ground_albedo_g: [
                params.ground_albedo[0],
                params.ground_albedo[1],
                params.ground_albedo[2],
                params.mie_phase_g,
            ],
            cloud_params: [
                params.cloud_base_msl_m / 1000.0,
                params.cloud_top_msl_m / 1000.0,
                params.cloud_coverage,
                params.cloud_density,
            ],
            render_params: [1.0, 0.0, params.aerial_max_dist_km, 1.0],
            quality_params: [0, tier.sky_view_steps(), tier.cloud_steps(), tier.cloud_light_steps()],
            lut_dims: [tier.multiscatter_dirs(), tier.aerial_perspective_size().2, 1280, 720],
        };

        let uniform_buffer = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some("sky-atmosphere-uniform"),
            contents: bytemuck::bytes_of(&initial_uniform),
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
        });

        let lut_sampler = device.create_sampler(&wgpu::SamplerDescriptor {
            label: Some("sky-lut-linear-sampler"),
            address_mode_u: wgpu::AddressMode::ClampToEdge,
            address_mode_v: wgpu::AddressMode::ClampToEdge,
            address_mode_w: wgpu::AddressMode::ClampToEdge,
            mag_filter: wgpu::FilterMode::Linear,
            min_filter: wgpu::FilterMode::Linear,
            mipmap_filter: wgpu::MipmapFilterMode::Nearest,
            ..Default::default()
        });

        // Create LUT textures (Rgba16Float — linear HDR, zero 8-bit banding).
        let (tw, th) = tier.transmittance_size();
        let (transmittance_tex, transmittance_view) = create_lut_2d(device, "transmittance-lut", tw, th);

        let (mw, mh) = tier.multiscatter_size();
        let (multiscatter_tex, multiscatter_view) = create_lut_2d(device, "multiscatter-lut", mw, mh);

        let (sw, sh) = tier.sky_view_size();
        let (sky_view_tex, sky_view_view) = create_lut_2d(device, "sky-view-lut", sw, sh);

        let (aw, ah, ad) = tier.aerial_perspective_size();
        let aerial_tex = device.create_texture(&wgpu::TextureDescriptor {
            label: Some("aerial-perspective-3d-lut"),
            size: wgpu::Extent3d {
                width: aw,
                height: ah,
                depth_or_array_layers: ad,
            },
            mip_level_count: 1,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D3,
            format: wgpu::TextureFormat::Rgba16Float,
            usage: wgpu::TextureUsages::STORAGE_BINDING | wgpu::TextureUsages::TEXTURE_BINDING,
            view_formats: &[],
            texture_binding_view_dimension: None,
        });
        let aerial_view = aerial_tex.create_view(&wgpu::TextureViewDescriptor::default());

        // 1. Transmittance LUT pipeline
        let (transmittance_pipeline, transmittance_bg) = build_transmittance_pass(
            device,
            &uniform_buffer,
        );

        // 2. Multi-Scattering LUT pipeline
        let (multiscatter_pipeline, multiscatter_bg) = build_multiscatter_pass(
            device,
            &uniform_buffer,
            &transmittance_view,
            &lut_sampler,
        );

        // 3. Sky-View LUT pipeline
        let (sky_view_pipeline, sky_view_bg) = build_sky_view_pass(
            device,
            &uniform_buffer,
            &transmittance_view,
            &multiscatter_view,
            &lut_sampler,
        );

        // 4. Aerial Perspective 3D Compute pipeline
        let (aerial_pipeline, aerial_bg) = build_aerial_pass(
            device,
            &uniform_buffer,
            &transmittance_view,
            &multiscatter_view,
            &lut_sampler,
            &aerial_view,
        );

        // 5. Final Sky + Clouds + Tone-Map Render pipeline
        let (sky_render_pipeline, sky_render_bg) = build_sky_render_pass(
            device,
            target_format,
            &uniform_buffer,
            &transmittance_view,
            &multiscatter_view,
            &sky_view_view,
            &aerial_view,
            &lut_sampler,
        );

        Self {
            tier,
            params,
            static_luts_valid: false,
            uniform_buffer,
            lut_sampler,
            _transmittance_tex: transmittance_tex,
            transmittance_view,
            _multiscatter_tex: multiscatter_tex,
            multiscatter_view,
            _sky_view_tex: sky_view_tex,
            sky_view_view,
            _aerial_tex: aerial_tex,
            aerial_view,
            transmittance_pipeline,
            transmittance_bg,
            multiscatter_pipeline,
            multiscatter_bg,
            sky_view_pipeline,
            sky_view_bg,
            aerial_pipeline,
            aerial_bg,
            sky_render_pipeline,
            sky_render_bg,
        }
    }

    pub fn tier(&self) -> QualityTier {
        self.tier
    }

    pub fn params(&self) -> &AtmosphereParams {
        &self.params
    }

    pub fn invalidate_static_luts(&mut self) {
        self.static_luts_valid = false;
    }

    /// Expose LUT views for downstream consumers (Workstation 01 & 02).
    pub fn transmittance_view(&self) -> &wgpu::TextureView { &self.transmittance_view }
    pub fn multiscatter_view(&self) -> &wgpu::TextureView { &self.multiscatter_view }
    pub fn sky_view_view(&self) -> &wgpu::TextureView { &self.sky_view_view }
    pub fn aerial_perspective_view(&self) -> &wgpu::TextureView { &self.aerial_view }
    pub fn lut_sampler(&self) -> &wgpu::Sampler { &self.lut_sampler }
    pub fn uniform_buffer(&self) -> &wgpu::Buffer { &self.uniform_buffer }

    pub fn memory_report(&self) -> SkyMemoryReport {
        let bpp: u64 = 8;
        let (tw, th) = self.tier.transmittance_size();
        let (mw, mh) = self.tier.multiscatter_size();
        let (sw, sh) = self.tier.sky_view_size();
        let (aw, ah, ad) = self.tier.aerial_perspective_size();
        let transmittance_bytes = (tw * th) as u64 * bpp;
        let multiscatter_bytes = (mw * mh) as u64 * bpp;
        let sky_view_bytes = (sw * sh) as u64 * bpp;
        let aerial_perspective_bytes = (aw * ah * ad) as u64 * bpp;
        let uniform_buffer_bytes = SKY_UNIFORM_BYTES as u64;
        let total_vram_bytes = transmittance_bytes
            + multiscatter_bytes
            + sky_view_bytes
            + aerial_perspective_bytes
            + uniform_buffer_bytes;

        SkyMemoryReport {
            tier: self.tier,
            transmittance_bytes,
            multiscatter_bytes,
            sky_view_bytes,
            aerial_perspective_bytes,
            uniform_buffer_bytes,
            shader_source_bytes: total_shader_source_bytes() as u64,
            total_vram_bytes,
        }
    }

    /// Upload current uniform and run static precomputation passes if dirty.
    pub fn encode_static_luts(
        &mut self,
        encoder: &mut wgpu::CommandEncoder,
        queue: &wgpu::Queue,
        uniform: &SkyAtmosphereUniform,
    ) {
        queue.write_buffer(&self.uniform_buffer, 0, bytemuck::bytes_of(uniform));
        // Pass 1: Transmittance LUT
        run_fullscreen_pass(
            encoder,
            "transmittance-lut-pass",
            &self.transmittance_view,
            &self.transmittance_pipeline,
            &self.transmittance_bg,
        );
        // Pass 2: Multiple-Scattering LUT
        run_fullscreen_pass(
            encoder,
            "multiscatter-lut-pass",
            &self.multiscatter_view,
            &self.multiscatter_pipeline,
            &self.multiscatter_bg,
        );
        self.static_luts_valid = true;
    }

    /// Encode dynamic Sky-View + Aerial Perspective LUT updates.
    pub fn encode_dynamic_luts(
        &mut self,
        encoder: &mut wgpu::CommandEncoder,
        queue: &wgpu::Queue,
        uniform: &SkyAtmosphereUniform,
    ) {
        if !self.static_luts_valid {
            self.encode_static_luts(encoder, queue, uniform);
        } else {
            queue.write_buffer(&self.uniform_buffer, 0, bytemuck::bytes_of(uniform));
        }

        // Pass 3: Sky-View LUT
        run_fullscreen_pass(
            encoder,
            "sky-view-lut-pass",
            &self.sky_view_view,
            &self.sky_view_pipeline,
            &self.sky_view_bg,
        );

        // Pass 4: 3D Aerial Perspective LUT (compute)
        let (aw, ah, ad) = self.tier.aerial_perspective_size();
        let mut cpass = encoder.begin_compute_pass(&wgpu::ComputePassDescriptor {
            label: Some("aerial-perspective-compute-pass"),
            timestamp_writes: None,
        });
        cpass.set_pipeline(&self.aerial_pipeline);
        cpass.set_bind_group(0, &self.aerial_bg, &[]);
        cpass.dispatch_workgroups(aw.div_ceil(4), ah.div_ceil(4), ad.div_ceil(2));
    }

    /// Encode final fullscreen sky + cloud + tone-mapping pass into `target_view`.
    pub fn encode_sky_render(
        &self,
        encoder: &mut wgpu::CommandEncoder,
        target_view: &wgpu::TextureView,
    ) {
        run_fullscreen_pass(
            encoder,
            "sky-render-pass",
            target_view,
            &self.sky_render_pipeline,
            &self.sky_render_bg,
        );
    }

    /// Convenience: run dynamic LUTs + final sky render in one encoder.
    pub fn encode_full_frame(
        &mut self,
        encoder: &mut wgpu::CommandEncoder,
        queue: &wgpu::Queue,
        uniform: &SkyAtmosphereUniform,
        target_view: &wgpu::TextureView,
    ) {
        self.encode_dynamic_luts(encoder, queue, uniform);
        self.encode_sky_render(encoder, target_view);
    }
}

fn create_lut_2d(
    device: &wgpu::Device,
    label: &str,
    width: u32,
    height: u32,
) -> (wgpu::Texture, wgpu::TextureView) {
    let tex = device.create_texture(&wgpu::TextureDescriptor {
        label: Some(label),
        size: wgpu::Extent3d {
            width,
            height,
            depth_or_array_layers: 1,
        },
        mip_level_count: 1,
        sample_count: 1,
        dimension: wgpu::TextureDimension::D2,
        format: wgpu::TextureFormat::Rgba16Float,
        usage: wgpu::TextureUsages::RENDER_ATTACHMENT | wgpu::TextureUsages::TEXTURE_BINDING,
        view_formats: &[],
            texture_binding_view_dimension: None,
    });
    let view = tex.create_view(&wgpu::TextureViewDescriptor::default());
    (tex, view)
}

fn create_combined_shader(device: &wgpu::Device, label: &str, body: &str) -> wgpu::ShaderModule {
    let source = format!("{SKY_COMMON_WGSL}\n{body}");
    device.create_shader_module(wgpu::ShaderModuleDescriptor {
        label: Some(label),
        source: wgpu::ShaderSource::Wgsl(source.into()),
    })
}

fn run_fullscreen_pass(
    encoder: &mut wgpu::CommandEncoder,
    label: &str,
    target_view: &wgpu::TextureView,
    pipeline: &wgpu::RenderPipeline,
    bind_group: &wgpu::BindGroup,
) {
    let mut rpass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
        label: Some(label),
        color_attachments: &[Some(wgpu::RenderPassColorAttachment {
            view: target_view,
            depth_slice: None,
            resolve_target: None,
            ops: wgpu::Operations {
                load: wgpu::LoadOp::Clear(wgpu::Color::BLACK),
                store: wgpu::StoreOp::Store,
            },
        })],
        depth_stencil_attachment: None,
        timestamp_writes: None,
        occlusion_query_set: None,
        multiview_mask: None,
    });
    rpass.set_pipeline(pipeline);
    rpass.set_bind_group(0, bind_group, &[]);
    rpass.draw(0..3, 0..1);
}

fn create_fullscreen_pipeline(
    device: &wgpu::Device,
    label: &str,
    layout: &wgpu::PipelineLayout,
    shader: &wgpu::ShaderModule,
    frag_entry: &str,
    format: wgpu::TextureFormat,
) -> wgpu::RenderPipeline {
    device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
        label: Some(label),
        layout: Some(layout),
        vertex: wgpu::VertexState {
            module: shader,
            entry_point: Some("vs_fullscreen"),
            compilation_options: wgpu::PipelineCompilationOptions::default(),
            buffers: &[],
        },
        fragment: Some(wgpu::FragmentState {
            module: shader,
            entry_point: Some(frag_entry),
            compilation_options: wgpu::PipelineCompilationOptions::default(),
            targets: &[Some(wgpu::ColorTargetState {
                format,
                blend: None,
                write_mask: wgpu::ColorWrites::ALL,
            })],
        }),
        primitive: wgpu::PrimitiveState::default(),
        depth_stencil: None,
        multisample: wgpu::MultisampleState::default(),
        multiview_mask: None,
        cache: None,
    })
}

fn uniform_entry(binding: u32, visibility: wgpu::ShaderStages) -> wgpu::BindGroupLayoutEntry {
    wgpu::BindGroupLayoutEntry {
        binding,
        visibility,
        ty: wgpu::BindingType::Buffer {
            ty: wgpu::BufferBindingType::Uniform,
            has_dynamic_offset: false,
            min_binding_size: None,
        },
        count: None,
    }
}

fn tex2d_entry(binding: u32, visibility: wgpu::ShaderStages) -> wgpu::BindGroupLayoutEntry {
    wgpu::BindGroupLayoutEntry {
        binding,
        visibility,
        ty: wgpu::BindingType::Texture {
            sample_type: wgpu::TextureSampleType::Float { filterable: true },
            view_dimension: wgpu::TextureViewDimension::D2,
            multisampled: false,
        },
        count: None,
    }
}

fn tex3d_entry(binding: u32, visibility: wgpu::ShaderStages) -> wgpu::BindGroupLayoutEntry {
    wgpu::BindGroupLayoutEntry {
        binding,
        visibility,
        ty: wgpu::BindingType::Texture {
            sample_type: wgpu::TextureSampleType::Float { filterable: true },
            view_dimension: wgpu::TextureViewDimension::D3,
            multisampled: false,
        },
        count: None,
    }
}

fn sampler_entry(binding: u32, visibility: wgpu::ShaderStages) -> wgpu::BindGroupLayoutEntry {
    wgpu::BindGroupLayoutEntry {
        binding,
        visibility,
        ty: wgpu::BindingType::Sampler(wgpu::SamplerBindingType::Filtering),
        count: None,
    }
}

fn build_transmittance_pass(
    device: &wgpu::Device,
    uniform_buffer: &wgpu::Buffer,
) -> (wgpu::RenderPipeline, wgpu::BindGroup) {
    let bgl = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
        label: Some("transmittance-bgl"),
        entries: &[uniform_entry(0, wgpu::ShaderStages::FRAGMENT)],
    });
    let bg = device.create_bind_group(&wgpu::BindGroupDescriptor {
        label: Some("transmittance-bg"),
        layout: &bgl,
        entries: &[wgpu::BindGroupEntry {
            binding: 0,
            resource: uniform_buffer.as_entire_binding(),
        }],
    });
    let pl = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
        label: Some("transmittance-pl"),
        bind_group_layouts: &[Some(&bgl)],
        immediate_size: 0,
    });
    let shader = create_combined_shader(device, "transmittance-shader", TRANSMITTANCE_WGSL);
    let pipeline = create_fullscreen_pipeline(
        device,
        "transmittance-pipeline",
        &pl,
        &shader,
        "fs_transmittance",
        wgpu::TextureFormat::Rgba16Float,
    );
    (pipeline, bg)
}

fn build_multiscatter_pass(
    device: &wgpu::Device,
    uniform_buffer: &wgpu::Buffer,
    transmittance_view: &wgpu::TextureView,
    lut_sampler: &wgpu::Sampler,
) -> (wgpu::RenderPipeline, wgpu::BindGroup) {
    let bgl = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
        label: Some("multiscatter-bgl"),
        entries: &[
            uniform_entry(0, wgpu::ShaderStages::FRAGMENT),
            tex2d_entry(1, wgpu::ShaderStages::FRAGMENT),
            sampler_entry(2, wgpu::ShaderStages::FRAGMENT),
        ],
    });
    let bg = device.create_bind_group(&wgpu::BindGroupDescriptor {
        label: Some("multiscatter-bg"),
        layout: &bgl,
        entries: &[
            wgpu::BindGroupEntry { binding: 0, resource: uniform_buffer.as_entire_binding() },
            wgpu::BindGroupEntry { binding: 1, resource: wgpu::BindingResource::TextureView(transmittance_view) },
            wgpu::BindGroupEntry { binding: 2, resource: wgpu::BindingResource::Sampler(lut_sampler) },
        ],
    });
    let pl = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
        label: Some("multiscatter-pl"),
        bind_group_layouts: &[Some(&bgl)],
        immediate_size: 0,
    });
    let shader = create_combined_shader(device, "multiscatter-shader", MULTISCATTER_WGSL);
    let pipeline = create_fullscreen_pipeline(
        device,
        "multiscatter-pipeline",
        &pl,
        &shader,
        "fs_multiscatter",
        wgpu::TextureFormat::Rgba16Float,
    );
    (pipeline, bg)
}

fn build_sky_view_pass(
    device: &wgpu::Device,
    uniform_buffer: &wgpu::Buffer,
    transmittance_view: &wgpu::TextureView,
    multiscatter_view: &wgpu::TextureView,
    lut_sampler: &wgpu::Sampler,
) -> (wgpu::RenderPipeline, wgpu::BindGroup) {
    let bgl = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
        label: Some("sky-view-bgl"),
        entries: &[
            uniform_entry(0, wgpu::ShaderStages::FRAGMENT),
            tex2d_entry(1, wgpu::ShaderStages::FRAGMENT),
            tex2d_entry(2, wgpu::ShaderStages::FRAGMENT),
            sampler_entry(3, wgpu::ShaderStages::FRAGMENT),
        ],
    });
    let bg = device.create_bind_group(&wgpu::BindGroupDescriptor {
        label: Some("sky-view-bg"),
        layout: &bgl,
        entries: &[
            wgpu::BindGroupEntry { binding: 0, resource: uniform_buffer.as_entire_binding() },
            wgpu::BindGroupEntry { binding: 1, resource: wgpu::BindingResource::TextureView(transmittance_view) },
            wgpu::BindGroupEntry { binding: 2, resource: wgpu::BindingResource::TextureView(multiscatter_view) },
            wgpu::BindGroupEntry { binding: 3, resource: wgpu::BindingResource::Sampler(lut_sampler) },
        ],
    });
    let pl = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
        label: Some("sky-view-pl"),
        bind_group_layouts: &[Some(&bgl)],
        immediate_size: 0,
    });
    let shader = create_combined_shader(device, "sky-view-shader", SKY_VIEW_WGSL);
    let pipeline = create_fullscreen_pipeline(
        device,
        "sky-view-pipeline",
        &pl,
        &shader,
        "fs_sky_view",
        wgpu::TextureFormat::Rgba16Float,
    );
    (pipeline, bg)
}

fn build_aerial_pass(
    device: &wgpu::Device,
    uniform_buffer: &wgpu::Buffer,
    transmittance_view: &wgpu::TextureView,
    multiscatter_view: &wgpu::TextureView,
    lut_sampler: &wgpu::Sampler,
    aerial_view: &wgpu::TextureView,
) -> (wgpu::ComputePipeline, wgpu::BindGroup) {
    let bgl = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
        label: Some("aerial-bgl"),
        entries: &[
            uniform_entry(0, wgpu::ShaderStages::COMPUTE),
            tex2d_entry(1, wgpu::ShaderStages::COMPUTE),
            tex2d_entry(2, wgpu::ShaderStages::COMPUTE),
            sampler_entry(3, wgpu::ShaderStages::COMPUTE),
            wgpu::BindGroupLayoutEntry {
                binding: 4,
                visibility: wgpu::ShaderStages::COMPUTE,
                ty: wgpu::BindingType::StorageTexture {
                    access: wgpu::StorageTextureAccess::WriteOnly,
                    format: wgpu::TextureFormat::Rgba16Float,
                    view_dimension: wgpu::TextureViewDimension::D3,
                },
                count: None,
            },
        ],
    });
    let bg = device.create_bind_group(&wgpu::BindGroupDescriptor {
        label: Some("aerial-bg"),
        layout: &bgl,
        entries: &[
            wgpu::BindGroupEntry { binding: 0, resource: uniform_buffer.as_entire_binding() },
            wgpu::BindGroupEntry { binding: 1, resource: wgpu::BindingResource::TextureView(transmittance_view) },
            wgpu::BindGroupEntry { binding: 2, resource: wgpu::BindingResource::TextureView(multiscatter_view) },
            wgpu::BindGroupEntry { binding: 3, resource: wgpu::BindingResource::Sampler(lut_sampler) },
            wgpu::BindGroupEntry { binding: 4, resource: wgpu::BindingResource::TextureView(aerial_view) },
        ],
    });
    let pl = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
        label: Some("aerial-pl"),
        bind_group_layouts: &[Some(&bgl)],
        immediate_size: 0,
    });
    let shader = create_combined_shader(device, "aerial-shader", AERIAL_PERSPECTIVE_WGSL);
    let pipeline = device.create_compute_pipeline(&wgpu::ComputePipelineDescriptor {
        label: Some("aerial-pipeline"),
        layout: Some(&pl),
        module: &shader,
        entry_point: Some("cs_aerial_perspective"),
        compilation_options: wgpu::PipelineCompilationOptions::default(),
        cache: None,
    });
    (pipeline, bg)
}

#[allow(clippy::too_many_arguments)]
fn build_sky_render_pass(
    device: &wgpu::Device,
    target_format: wgpu::TextureFormat,
    uniform_buffer: &wgpu::Buffer,
    transmittance_view: &wgpu::TextureView,
    multiscatter_view: &wgpu::TextureView,
    sky_view_view: &wgpu::TextureView,
    aerial_view: &wgpu::TextureView,
    lut_sampler: &wgpu::Sampler,
) -> (wgpu::RenderPipeline, wgpu::BindGroup) {
    let bgl = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
        label: Some("sky-render-bgl"),
        entries: &[
            uniform_entry(0, wgpu::ShaderStages::FRAGMENT),
            tex2d_entry(1, wgpu::ShaderStages::FRAGMENT),
            tex2d_entry(2, wgpu::ShaderStages::FRAGMENT),
            tex2d_entry(3, wgpu::ShaderStages::FRAGMENT),
            tex3d_entry(4, wgpu::ShaderStages::FRAGMENT),
            sampler_entry(5, wgpu::ShaderStages::FRAGMENT),
        ],
    });
    let bg = device.create_bind_group(&wgpu::BindGroupDescriptor {
        label: Some("sky-render-bg"),
        layout: &bgl,
        entries: &[
            wgpu::BindGroupEntry { binding: 0, resource: uniform_buffer.as_entire_binding() },
            wgpu::BindGroupEntry { binding: 1, resource: wgpu::BindingResource::TextureView(transmittance_view) },
            wgpu::BindGroupEntry { binding: 2, resource: wgpu::BindingResource::TextureView(multiscatter_view) },
            wgpu::BindGroupEntry { binding: 3, resource: wgpu::BindingResource::TextureView(sky_view_view) },
            wgpu::BindGroupEntry { binding: 4, resource: wgpu::BindingResource::TextureView(aerial_view) },
            wgpu::BindGroupEntry { binding: 5, resource: wgpu::BindingResource::Sampler(lut_sampler) },
        ],
    });
    let pl = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
        label: Some("sky-render-pl"),
        bind_group_layouts: &[Some(&bgl)],
        immediate_size: 0,
    });
    let shader = create_combined_shader(device, "sky-render-shader", SKY_RENDER_WGSL);
    let pipeline = create_fullscreen_pipeline(
        device,
        "sky-render-pipeline",
        &pl,
        &shader,
        "fs_sky_render",
        target_format,
    );
    (pipeline, bg)
}
