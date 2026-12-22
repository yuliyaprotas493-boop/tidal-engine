use glam::{Mat4, Vec3};
use wasm_bindgen::prelude::*;
use web_sys::HtmlCanvasElement;
use wgpu::{util::DeviceExt, *};

// Bloom and the final composite both consume the resolved RGB; low quality has no history.
struct PostSource {
    bloom: BindGroup,
    composite: BindGroup,
}

struct HistorySlot {
    color: TextureView,
    resolve: BindGroup,
    output: PostSource,
}

enum ResolveTargets {
    Direct(PostSource),
    Temporal([HistorySlot; 2]),
}

struct PostTargets {
    hdr: TextureView,
    depth: TextureView,
    resolve: ResolveTargets,
    bloom_a: TextureView,
    bloom_b: TextureView,
    bloom_h_group: BindGroup,
    bloom_v_group: BindGroup,
}

#[wasm_bindgen]
pub struct Atlas {
    device: Device,
    queue: Queue,
    surface: Surface<'static>,
    config: SurfaceConfiguration,
    scene_pipeline: RenderPipeline,
    scene_group: BindGroup,
    scene_uniform: Buffer,
    post_layout: BindGroupLayout,
    post_uniform: Buffer,
    post_sampler: Sampler,
    taa_pipeline: RenderPipeline,
    bloom_extract_pipeline: RenderPipeline,
    bloom_h_pipeline: RenderPipeline,
    bloom_v_pipeline: RenderPipeline,
    composite_pipeline: RenderPipeline,
    targets: PostTargets,
    indices: Buffer,
    count: u32,
    side: u32,
    indirect: bool,
    dem: TextureView,
    land: TextureView,
    // Temporal state for TAA reprojection
    frame_index: u32,
    history_idx: usize,
    prev_vp: Mat4,
    prev_eye: Vec3,
    prev_origin: (i32, i32),
    taa_reset: bool,
}

fn build_post_targets(
    device: &Device,
    layout: &BindGroupLayout,
    post_uniform: &Buffer,
    sampler: &Sampler,
    width: u32,
    height: u32,
    temporal: bool,
) -> PostTargets {
    let w = width.max(1);
    let h = height.max(1);
    let bw = (w / 2).max(1);
    let bh = (h / 2).max(1);

    let hdr_usage = TextureUsages::RENDER_ATTACHMENT | TextureUsages::TEXTURE_BINDING;
    let make_hdr = |tw, th| {
        device
            .create_texture(&texture(tw, th, TextureFormat::Rgba16Float, hdr_usage))
            .create_view(&Default::default())
    };
    let hdr = make_hdr(w, h);
    let bloom_a = make_hdr(bw, bh);
    let bloom_b = make_hdr(bw, bh);
    let depth = device
        .create_texture(&texture(
            w,
            h,
            TextureFormat::Depth32Float,
            TextureUsages::RENDER_ATTACHMENT | TextureUsages::TEXTURE_BINDING,
        ))
        .create_view(&Default::default());

    let make_group = |a: &TextureView, b: &TextureView| {
        device.create_bind_group(&BindGroupDescriptor {
            label: None,
            layout,
            entries: &[
                BindGroupEntry {
                    binding: 0,
                    resource: post_uniform.as_entire_binding(),
                },
                BindGroupEntry {
                    binding: 1,
                    resource: BindingResource::TextureView(a),
                },
                BindGroupEntry {
                    binding: 2,
                    resource: BindingResource::TextureView(b),
                },
                BindGroupEntry {
                    binding: 3,
                    resource: BindingResource::TextureView(&depth),
                },
                BindGroupEntry {
                    binding: 4,
                    resource: BindingResource::Sampler(sampler),
                },
            ],
        })
    };

    let output = |source: &TextureView| PostSource {
        bloom: make_group(source, &hdr),
        composite: make_group(source, &bloom_a),
    };
    let resolve = if temporal {
        let a = make_hdr(w, h);
        let b = make_hdr(w, h);
        let slot = |color: TextureView, resolve: BindGroup| HistorySlot {
            output: output(&color),
            color,
            resolve,
        };
        let write_a = make_group(&hdr, &b);
        let write_b = make_group(&hdr, &a);
        ResolveTargets::Temporal([slot(a, write_a), slot(b, write_b)])
    } else {
        ResolveTargets::Direct(output(&hdr))
    };
    let bloom_h_group = make_group(&bloom_a, &hdr);
    let bloom_v_group = make_group(&bloom_b, &hdr);

    PostTargets {
        hdr,
        depth,
        resolve,
        bloom_a,
        bloom_b,
        bloom_h_group,
        bloom_v_group,
    }
}

fn make_post_pipeline(
    device: &Device,
    layout: &PipelineLayout,
    shader: &ShaderModule,
    entry: &str,
    format: TextureFormat,
) -> RenderPipeline {
    device.create_render_pipeline(&RenderPipelineDescriptor {
        label: Some(entry),
        layout: Some(layout),
        vertex: VertexState {
            module: shader,
            entry_point: Some("vs_full"),
            compilation_options: Default::default(),
            buffers: &[],
        },
        primitive: Default::default(),
        depth_stencil: None,
        multisample: Default::default(),
        fragment: Some(FragmentState {
            module: shader,
            entry_point: Some(entry),
            compilation_options: Default::default(),
            targets: &[Some(ColorTargetState {
                format,
                blend: None,
                write_mask: ColorWrites::ALL,
            })],
        }),
        multiview_mask: None,
        cache: None,
    })
}

#[wasm_bindgen]
pub async fn open_atlas(
    canvas: HtmlCanvasElement,
    low: bool,
    horizon_bytes: &[u8],
    light_bytes: &[u8],
    bounce_bytes: &[u8],
    impostor_albedo_bytes: &[u8],
    impostor_normal_bytes: &[u8],
    ground_albedo_bytes: &[u8],
    ground_normal_bytes: &[u8],
    cloud_volume_bytes: &[u8],
) -> Result<Atlas, JsValue> {
    if horizon_bytes.len() != 320 * 320 * 4 {
        return Err("远景高程图长度异常".into());
    }
    if light_bytes.len() != 640 * 320 * 4 {
        return Err("地形遮光图长度异常".into());
    }
    if bounce_bytes.len() != 640 * 640 * 4 {
        return Err("漫反射反弹光图长度异常".into());
    }
    if impostor_albedo_bytes.len() != 2 * 1024 * 1024 * 4 || impostor_normal_bytes.len() != 2 * 1024 * 1024 * 4 {
        return Err("八面体林冠图集长度异常".into());
    }
    if ground_albedo_bytes.len() != 4 * 512 * 512 * 4 || ground_normal_bytes.len() != 4 * 512 * 512 * 4 {
        return Err("北欧PBR地表图集长度异常".into());
    }
    if cloud_volume_bytes.len() != 128 * 128 * 128 {
        return Err("三维体积云噪点图长度异常".into());
    }
    console_error_panic_hook::set_once();
    let mut instance_desc = wgpu::InstanceDescriptor::new_without_display_handle();
    instance_desc.backends = wgpu::Backends::BROWSER_WEBGPU;
    let instance = wgpu::Instance::new(instance_desc);
    let surface = instance
        .create_surface(wgpu::SurfaceTarget::Canvas(canvas.clone()))
        .map_err(|e| JsValue::from_str(&format!("create surface: {e}")))?;
    let adapter = instance
        .request_adapter(&wgpu::RequestAdapterOptions {
            power_preference: if low {
                wgpu::PowerPreference::LowPower
            } else {
                wgpu::PowerPreference::HighPerformance
            },
            compatible_surface: Some(&surface),
            force_fallback_adapter: false,
            apply_limit_buckets: true,
        })
        .await
        .map_err(|e| JsValue::from_str(&format!("request adapter: {e}")))?;

    let capabilities = surface.get_capabilities(&adapter);
    let format = capabilities
        .formats
        .first()
        .copied()
        .ok_or_else(|| JsValue::from_str("surface has no compatible color format"))?;
    let (device, queue) = adapter
        .request_device(&wgpu::DeviceDescriptor {
            label: Some("tidal-atlas-hdr-device"),
            required_features: wgpu::Features::empty(),
            required_limits: wgpu::Limits::downlevel_webgl2_defaults()
                .using_resolution(adapter.limits()),
            memory_hints: wgpu::MemoryHints::Performance,
            ..Default::default()
        })
        .await
        .map_err(|e| JsValue::from_str(&format!("request device: {e}")))?;

    let width = canvas.width().max(1);
    let height = canvas.height().max(1);
    let config = wgpu::SurfaceConfiguration {
        usage: wgpu::TextureUsages::RENDER_ATTACHMENT,
        format,
        color_space: wgpu::SurfaceColorSpace::Auto,
        width,
        height,
        present_mode: capabilities
            .present_modes
            .iter()
            .copied()
            .find(|m| *m == wgpu::PresentMode::Fifo)
            .or_else(|| capabilities.present_modes.first().copied())
            .ok_or_else(|| JsValue::from_str("surface has no present mode"))?,
        desired_maximum_frame_latency: 2,
        alpha_mode: capabilities
            .alpha_modes
            .first()
            .copied()
            .unwrap_or(wgpu::CompositeAlphaMode::Auto),
        view_formats: vec![],
    };
    surface.configure(&device, &config);

    let layer = |n, fmt| {
        device
            .create_texture(&texture(
                n,
                n,
                fmt,
                TextureUsages::TEXTURE_BINDING | TextureUsages::COPY_DST,
            ))
            .create_view(&Default::default())
    };
    let dem = layer(640, TextureFormat::R16Uint);
    let land = layer(2560, TextureFormat::R8Uint);

    let mut desc = texture(128, 128, TextureFormat::R8Unorm, TextureUsages::TEXTURE_BINDING);
    desc.dimension = TextureDimension::D3;
    desc.size.depth_or_array_layers = 128;
    let volume = device
        .create_texture_with_data(&queue, &desc, Default::default(), cloud_volume_bytes)
        .create_view(&Default::default());
    let horizon = device
        .create_texture_with_data(
            &queue,
            &texture(320, 320, TextureFormat::Rgba8Unorm, TextureUsages::TEXTURE_BINDING),
            Default::default(),
            horizon_bytes,
        )
        .create_view(&Default::default());
    let lighting = device
        .create_texture_with_data(
            &queue,
            &texture(640, 320, TextureFormat::Rgba8Unorm, TextureUsages::TEXTURE_BINDING),
            Default::default(),
            light_bytes,
        )
        .create_view(&Default::default());
    let bounce = device
        .create_texture_with_data(
            &queue,
            &texture(640, 640, TextureFormat::Rgba8Unorm, TextureUsages::TEXTURE_BINDING),
            Default::default(),
            bounce_bytes,
        )
        .create_view(&Default::default());
    let make_array = |w: u32, h: u32, layers: u32, fmt: TextureFormat, bytes: &[u8]| {
        let mut d = texture(w, h, fmt, TextureUsages::TEXTURE_BINDING);
        d.size.depth_or_array_layers = layers;
        device
            .create_texture_with_data(&queue, &d, Default::default(), bytes)
            .create_view(&TextureViewDescriptor {
                dimension: Some(TextureViewDimension::D2Array),
                ..Default::default()
            })
    };
    let impostor_albedo = make_array(1024, 1024, 2, TextureFormat::Rgba8UnormSrgb, impostor_albedo_bytes);
    let impostor_normal = make_array(1024, 1024, 2, TextureFormat::Rgba8Unorm, impostor_normal_bytes);
    let ground_albedo = make_array(512, 512, 4, TextureFormat::Rgba8UnormSrgb, ground_albedo_bytes);
    let ground_normal = make_array(512, 512, 4, TextureFormat::Rgba8Unorm, ground_normal_bytes);

    let sample = device.create_sampler(&SamplerDescriptor {
        address_mode_u: AddressMode::Repeat,
        address_mode_v: AddressMode::Repeat,
        address_mode_w: AddressMode::Repeat,
        mag_filter: FilterMode::Linear,
        min_filter: FilterMode::Linear,
        ..Default::default()
    });
    let post_sampler = device.create_sampler(&SamplerDescriptor {
        address_mode_u: AddressMode::ClampToEdge,
        address_mode_v: AddressMode::ClampToEdge,
        mag_filter: FilterMode::Linear,
        min_filter: FilterMode::Linear,
        ..Default::default()
    });

    let scene_uniform = device.create_buffer(&BufferDescriptor {
        label: Some("scene_uniform"),
        size: 176,
        usage: BufferUsages::UNIFORM | BufferUsages::COPY_DST,
        mapped_at_creation: false,
    });
    let post_uniform = device.create_buffer(&BufferDescriptor {
        label: Some("post_uniform"),
        size: 176,
        usage: BufferUsages::UNIFORM | BufferUsages::COPY_DST,
        mapped_at_creation: false,
    });

    let scene_shader = device.create_shader_module(ShaderModuleDescriptor {
        label: Some("区域地形HDR"),
        source: ShaderSource::Wgsl(include_str!("land.wgsl").into()),
    });
    let scene_pipeline = device.create_render_pipeline(&RenderPipelineDescriptor {
        label: Some("scene_hdr"),
        layout: None,
        vertex: VertexState {
            module: &scene_shader,
            entry_point: Some("vs"),
            compilation_options: Default::default(),
            buffers: &[],
        },
        primitive: Default::default(),
        depth_stencil: Some(DepthStencilState {
            format: TextureFormat::Depth32Float,
            depth_write_enabled: Some(true),
            depth_compare: Some(CompareFunction::LessEqual),
            stencil: Default::default(),
            bias: Default::default(),
        }),
        multisample: Default::default(),
        fragment: Some(FragmentState {
            module: &scene_shader,
            entry_point: Some("fs"),
            compilation_options: Default::default(),
            targets: &[Some(ColorTargetState {
                format: TextureFormat::Rgba16Float,
                blend: None,
                write_mask: ColorWrites::ALL,
            })],
        }),
        multiview_mask: None,
        cache: None,
    });

    let scene_group = device.create_bind_group(&BindGroupDescriptor {
        label: None,
        layout: &scene_pipeline.get_bind_group_layout(0),
        entries: &[
            BindGroupEntry { binding: 0, resource: scene_uniform.as_entire_binding() },
            BindGroupEntry { binding: 1, resource: BindingResource::TextureView(&dem) },
            BindGroupEntry { binding: 2, resource: BindingResource::TextureView(&land) },
            BindGroupEntry { binding: 3, resource: BindingResource::TextureView(&volume) },
            BindGroupEntry { binding: 4, resource: BindingResource::Sampler(&sample) },
            BindGroupEntry { binding: 5, resource: BindingResource::TextureView(&horizon) },
            BindGroupEntry { binding: 6, resource: BindingResource::TextureView(&lighting) },
            BindGroupEntry { binding: 7, resource: BindingResource::TextureView(&bounce) },
            BindGroupEntry { binding: 8, resource: BindingResource::TextureView(&impostor_albedo) },
            BindGroupEntry { binding: 9, resource: BindingResource::TextureView(&impostor_normal) },
            BindGroupEntry { binding: 10, resource: BindingResource::TextureView(&ground_albedo) },
            BindGroupEntry { binding: 11, resource: BindingResource::TextureView(&ground_normal) },
            BindGroupEntry { binding: 12, resource: BindingResource::Sampler(&post_sampler) },
        ],
    });

    let post_layout = device.create_bind_group_layout(&BindGroupLayoutDescriptor {
        label: Some("post_layout"),
        entries: &[
            BindGroupLayoutEntry {
                binding: 0,
                visibility: ShaderStages::FRAGMENT,
                ty: BindingType::Buffer {
                    ty: BufferBindingType::Uniform,
                    has_dynamic_offset: false,
                    min_binding_size: None,
                },
                count: None,
            },
            BindGroupLayoutEntry {
                binding: 1,
                visibility: ShaderStages::FRAGMENT,
                ty: BindingType::Texture {
                    sample_type: TextureSampleType::Float { filterable: true },
                    view_dimension: TextureViewDimension::D2,
                    multisampled: false,
                },
                count: None,
            },
            BindGroupLayoutEntry {
                binding: 2,
                visibility: ShaderStages::FRAGMENT,
                ty: BindingType::Texture {
                    sample_type: TextureSampleType::Float { filterable: true },
                    view_dimension: TextureViewDimension::D2,
                    multisampled: false,
                },
                count: None,
            },
            BindGroupLayoutEntry {
                binding: 3,
                visibility: ShaderStages::FRAGMENT,
                ty: BindingType::Texture {
                    sample_type: TextureSampleType::Depth,
                    view_dimension: TextureViewDimension::D2,
                    multisampled: false,
                },
                count: None,
            },
            BindGroupLayoutEntry {
                binding: 4,
                visibility: ShaderStages::FRAGMENT,
                ty: BindingType::Sampler(SamplerBindingType::Filtering),
                count: None,
            },
        ],
    });
    let post_pipeline_layout = device.create_pipeline_layout(&PipelineLayoutDescriptor {
        label: Some("post_pipeline_layout"),
        bind_group_layouts: &[Some(&post_layout)],
        immediate_size: 0,
    });
    let post_shader = device.create_shader_module(ShaderModuleDescriptor {
        label: Some("post_optics"),
        source: ShaderSource::Wgsl(include_str!("post.wgsl").into()),
    });

    let taa_pipeline = make_post_pipeline(
        &device,
        &post_pipeline_layout,
        &post_shader,
        "fs_taa",
        TextureFormat::Rgba16Float,
    );
    let bloom_extract_pipeline = make_post_pipeline(
        &device,
        &post_pipeline_layout,
        &post_shader,
        "fs_bloom_extract",
        TextureFormat::Rgba16Float,
    );
    let bloom_h_pipeline = make_post_pipeline(
        &device,
        &post_pipeline_layout,
        &post_shader,
        "fs_bloom_blur_h",
        TextureFormat::Rgba16Float,
    );
    let bloom_v_pipeline = make_post_pipeline(
        &device,
        &post_pipeline_layout,
        &post_shader,
        "fs_bloom_blur_v",
        TextureFormat::Rgba16Float,
    );
    let composite_pipeline = make_post_pipeline(
        &device,
        &post_pipeline_layout,
        &post_shader,
        "fs_composite",
        format,
    );

    let targets = build_post_targets(&device, &post_layout, &post_uniform, &post_sampler, width, height, !low);
    let (indices, count, side) = mesh(&device, low);

    Ok(Atlas {
        device,
        queue,
        surface,
        config,
        scene_pipeline,
        scene_group,
        scene_uniform,
        post_layout,
        post_uniform,
        post_sampler,
        taa_pipeline,
        bloom_extract_pipeline,
        bloom_h_pipeline,
        bloom_v_pipeline,
        composite_pipeline,
        targets,
        indices,
        count,
        side,
        indirect: true,
        dem,
        land,
        frame_index: 0,
        history_idx: 0,
        prev_vp: Mat4::IDENTITY,
        prev_eye: Vec3::ZERO,
        prev_origin: (0, 0),
        taa_reset: true,
    })
}

fn texture(
    width: u32,
    height: u32,
    format: TextureFormat,
    usage: TextureUsages,
) -> TextureDescriptor<'static> {
    TextureDescriptor {
        texture_binding_view_dimension: None,
        label: None,
        size: Extent3d {
            width,
            height,
            depth_or_array_layers: 1,
        },
        mip_level_count: 1,
        sample_count: 1,
        dimension: TextureDimension::D2,
        format,
        usage,
        view_formats: &[],
    }
}

#[wasm_bindgen]
impl Atlas {
    pub fn install(&self, x: u32, z: u32, data: &[u8]) -> Result<(), JsValue> {
        if x >= 8 || z >= 8 || data.len() != 460800 {
            return Err("瓦片格式异常".into());
        }
        let (height, land) = data.split_at(51200);
        for (view, n, stride, src) in [(&self.dem, 160, 320, height), (&self.land, 640, 640, land)]
        {
            self.queue.write_texture(
                TexelCopyTextureInfo {
                    texture: view.texture(),
                    mip_level: 0,
                    origin: Origin3d {
                        x: (x % 4) * n,
                        y: (z % 4) * n,
                        z: 0,
                    },
                    aspect: TextureAspect::All,
                },
                src,
                TexelCopyBufferLayout {
                    offset: 0,
                    bytes_per_row: Some(stride),
                    rows_per_image: None,
                },
                Extent3d {
                    width: n,
                    height: n,
                    depth_or_array_layers: 1,
                },
            );
        }
        Ok(())
    }

    pub fn quality(&mut self, low: bool) {
        if low != (self.side < 200) {
            (self.indices, self.count, self.side) = mesh(&self.device, low);
            self.taa_reset = true;
        }
    }

    pub fn resize(&mut self, width: u32, height: u32) {
        if width == 0 || height == 0 {
            return;
        }
        let temporal = self.side >= 200;
        if self.config.width != width || self.config.height != height {
            self.config.width = width;
            self.config.height = height;
            self.surface.configure(&self.device, &self.config);
        } else if temporal == matches!(self.targets.resolve, ResolveTargets::Temporal(_)) {
            // Keep the explicit resize history-reset contract without reallocating.
            self.taa_reset = true;
            return;
        }
        self.targets = build_post_targets(
            &self.device,
            &self.post_layout,
            &self.post_uniform,
            &self.post_sampler,
            width,
            height,
            temporal,
        );
        self.taa_reset = true;
    }

    pub fn bounce(&mut self, enabled: bool) {
        self.indirect = enabled;
        self.taa_reset = true;
    }

    pub fn draw(
        &mut self,
        x: f32,
        z: f32,
        h: f32,
        yaw: f32,
        pitch: f32,
        time: f32,
        sun: f32,
        ox: i32,
        oz: i32,
    ) -> Result<bool, JsValue> {
        // A quality switch may arrive with or without a subsequent resize.
        // Coalesce both changes before acquiring the surface frame.
        if (self.side >= 200) != matches!(self.targets.resolve, ResolveTargets::Temporal(_)) {
            self.resize(self.config.width, self.config.height);
        }
        let frame = match self.surface.get_current_texture() {
            CurrentSurfaceTexture::Success(f) | CurrentSurfaceTexture::Suboptimal(f) => f,
            CurrentSurfaceTexture::Lost | CurrentSurfaceTexture::Outdated => {
                self.surface.configure(&self.device, &self.config);
                self.taa_reset = true;
                return Ok(false);
            }
            CurrentSurfaceTexture::Validation => return Err("绘制验证失败".into()),
            _ => return Ok(false),
        };

        let eye = Vec3::new(x, h, z);
        let ray = Vec3::new(
            yaw.sin() * pitch.cos(),
            pitch.sin(),
            -yaw.cos() * pitch.cos(),
        );
        let view = Mat4::look_to_rh(Vec3::ZERO, ray, Vec3::Y);
        let proj = Mat4::perspective_rh(
            0.66 + 0.10 * ((950. - eye.y) / 650.).clamp(0., 1.),
            self.config.width as f32 / self.config.height as f32,
            5.,
            65000.,
        );
        let vp_unjittered = proj * view;

        // Halton(2,3) 8-sample sub-pixel TAA jitter on PC High mode
        let use_taa = self.side >= 200;
        let vp_jittered = if use_taa {
            const HALTON: [(f32, f32); 8] = [
                (0.0, 0.0),
                (-0.25, 0.166667),
                (0.25, -0.333333),
                (-0.375, -0.166667),
                (0.125, 0.333333),
                (-0.125, -0.444444),
                (0.375, -0.055556),
                (-0.4375, 0.277778),
            ];
            let (jx, jy) = HALTON[(self.frame_index as usize) & 7];
            let tx = (jx * 2.0) / self.config.width as f32;
            let ty = (jy * 2.0) / self.config.height as f32;
            Mat4::from_translation(Vec3::new(tx, ty, 0.0)) * vp_unjittered
        } else {
            vp_unjittered
        };

        let sdir = solar_direction_local(62.19979, 121.0, sun as f64);
        let mut data = [0f32; 44];
        data[..16].copy_from_slice(&vp_jittered.to_cols_array());
        data[16..32].copy_from_slice(&vp_jittered.inverse().to_cols_array());
        data[32..35].copy_from_slice(&eye.to_array());
        data[35..40].copy_from_slice(&[
            time,
            self.side as f32,
            if self.indirect { 1. } else { 0. },
            71.29892,
            sdir[0],
        ]);
        data[40] = ox as f32 * 160.;
        data[41] = oz as f32 * 160.;
        data[42] = sdir[1];
        data[43] = sdir[2];
        self.queue
            .write_buffer(&self.scene_uniform, 0, bytemuck::cast_slice(&data));

        // Reset TAA if origin shifted, camera teleported (> 400m), or Low mode
        let eye_delta = eye - self.prev_eye;
        let reset = self.taa_reset
            || !use_taa
            || (ox, oz) != self.prev_origin
            || eye_delta.length_squared() > 400.0 * 400.0;

        // Smooth documentary exposure adapted to solar elevation
        let day_t = ((sdir[1] + 0.14) / 0.34).clamp(0.0, 1.0);
        let exposure = 1.48 - 0.36 * day_t;
        let bloom_strength = if use_taa { 0.14 } else { 0.08 };
        let is_srgb = if matches!(self.config.format, TextureFormat::Bgra8UnormSrgb | TextureFormat::Rgba8UnormSrgb) { 1.0 } else { 0.0 };

        let mut post_data = [0f32; 44];
        post_data[..16].copy_from_slice(&vp_unjittered.inverse().to_cols_array());
        post_data[16..32].copy_from_slice(&self.prev_vp.to_cols_array());
        post_data[32..36].copy_from_slice(&[
            eye_delta.x,
            eye_delta.y,
            eye_delta.z,
            if reset { 1.0 } else { 0.0 },
        ]);
        post_data[36..40].copy_from_slice(&[
            self.config.width as f32,
            self.config.height as f32,
            1.0 / self.config.width as f32,
            1.0 / self.config.height as f32,
        ]);
        post_data[40..44].copy_from_slice(&[sdir[1], exposure, bloom_strength, is_srgb]);
        self.queue
            .write_buffer(&self.post_uniform, 0, bytemuck::cast_slice(&post_data));

        let curr_hist = self.history_idx;
        let target = frame.texture.create_view(&Default::default());
        let mut enc = self.device.create_command_encoder(&Default::default());

        // Pass 1: HDR Scene Render (Rgba16Float + Depth32Float)
        {
            let mut pass = enc.begin_render_pass(&RenderPassDescriptor {
                label: Some("scene_hdr_pass"),
                color_attachments: &[Some(RenderPassColorAttachment {
                    view: &self.targets.hdr,
                    depth_slice: None,
                    resolve_target: None,
                    ops: Operations {
                        load: LoadOp::Clear(Color::BLACK),
                        store: StoreOp::Store,
                    },
                })],
                depth_stencil_attachment: Some(RenderPassDepthStencilAttachment {
                    view: &self.targets.depth,
                    depth_ops: Some(Operations {
                        load: LoadOp::Clear(1.),
                        store: StoreOp::Store,
                    }),
                    stencil_ops: None,
                }),
                timestamp_writes: None,
                occlusion_query_set: None,
                multiview_mask: None,
            });
            pass.set_pipeline(&self.scene_pipeline);
            pass.set_bind_group(0, &self.scene_group, &[]);
            pass.set_index_buffer(self.indices.slice(..), IndexFormat::Uint32);
            pass.draw_indexed(0..self.count, 0, 0..1);
            if h < 2200.0 {
                let n = if self.side < 200 { 128 } else { 256 };
                pass.draw(0..6, 1..1 + n * n);
            }
        }

        // Helper for full-screen post passes
        let run_full = |enc: &mut CommandEncoder,
                        label: &str,
                        view: &TextureView,
                        pipeline: &RenderPipeline,
                        group: &BindGroup| {
            let mut pass = enc.begin_render_pass(&RenderPassDescriptor {
                label: Some(label),
                color_attachments: &[Some(RenderPassColorAttachment {
                    view,
                    depth_slice: None,
                    resolve_target: None,
                    ops: Operations {
                        load: LoadOp::DontCare(unsafe { LoadOpDontCare::enabled() }),
                        store: StoreOp::Store,
                    },
                })],
                depth_stencil_attachment: None,
                timestamp_writes: None,
                occlusion_query_set: None,
                multiview_mask: None,
            });
            pass.set_pipeline(pipeline);
            pass.set_bind_group(0, group, &[]);
            pass.draw(0..3, 0..1);
        };

        // In low mode the legacy TAA shader only copied HDR.rgb to an identical
        // Rgba16Float texture. Both downstream shaders sample RGB only.
        let source = match &self.targets.resolve {
            ResolveTargets::Direct(source) => source,
            ResolveTargets::Temporal(history) => {
                let slot = &history[curr_hist];
                run_full(&mut enc, "taa_pass", &slot.color, &self.taa_pipeline, &slot.resolve);
                &slot.output
            }
        };

        // Pass 3: Half-Res Physical Bloom (Extract -> H Blur -> V Blur)
        run_full(
            &mut enc,
            "bloom_extract",
            &self.targets.bloom_a,
            &self.bloom_extract_pipeline,
            &source.bloom,
        );
        run_full(
            &mut enc,
            "bloom_blur_h",
            &self.targets.bloom_b,
            &self.bloom_h_pipeline,
            &self.targets.bloom_h_group,
        );
        run_full(
            &mut enc,
            "bloom_blur_v",
            &self.targets.bloom_a,
            &self.bloom_v_pipeline,
            &self.targets.bloom_v_group,
        );

        // Pass 4: Cinema AgX Optical Composite -> Swapchain
        run_full(
            &mut enc,
            "composite_agx",
            &target,
            &self.composite_pipeline,
            &source.composite,
        );

        self.queue.submit(Some(enc.finish()));
        self.queue.present(frame);

        self.prev_vp = vp_unjittered;
        self.prev_eye = eye;
        self.prev_origin = (ox, oz);
        self.history_idx = 1 - curr_hist;
        self.frame_index = self.frame_index.wrapping_add(1);
        self.taa_reset = false;
        Ok(true)
    }
}

fn mesh(device: &Device, low: bool) -> (Buffer, u32, u32) {
    let side: u32 = if low { 144 } else { 256 };
    let mut grid = Vec::with_capacity((side * side * 6 + 3) as usize);
    grid.extend([0, 1, 2]);
    for y in 0..side {
        for x in 0..side {
            let a = 3 + y * (side + 1) + x;
            let b = a + side + 1;
            grid.extend([a, b, a + 1, a + 1, b, b + 1]);
        }
    }
    let count = grid.len() as u32;
    let indices = device.create_buffer_init(&util::BufferInitDescriptor {
        label: None,
        contents: bytemuck::cast_slice(&grid),
        usage: BufferUsages::INDEX,
    });
    (indices, count, side)
}

/// NOAA/Spencer 太阳方向计算：返回局部坐标系 [东(+X), 上(+Y), 南(+Z)] 单位向量。
fn solar_direction_local(lat_deg: f64, day_of_year: f64, local_solar_hour: f64) -> [f32; 3] {
    let gamma = 2.0 * std::f64::consts::PI / 365.0
        * (day_of_year - 1.0 + (local_solar_hour - 12.0) / 24.0);
    let decl = 0.006918
        - 0.399912 * gamma.cos()
        + 0.070257 * gamma.sin()
        - 0.006758 * (2.0 * gamma).cos()
        + 0.000907 * (2.0 * gamma).sin()
        - 0.002697 * (3.0 * gamma).cos()
        + 0.001480 * (3.0 * gamma).sin();
    let ha = (local_solar_hour - 12.0) * std::f64::consts::PI / 12.0;
    let (sl, cl) = lat_deg.to_radians().sin_cos();
    let (sd, cd) = decl.sin_cos();
    let (sh, ch) = ha.sin_cos();
    let east = -cd * sh;
    let up = sl * sd + cl * cd * ch;
    let south = sl * cd * ch - cl * sd;
    let len = (east * east + up * up + south * south).sqrt().max(1e-9);
    [(east / len) as f32, (up / len) as f32, (south / len) as f32]
}
