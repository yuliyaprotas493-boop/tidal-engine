//! WebGPU surface, depth and multi-pipeline scene renderer for the 3A pass.
//!
//! One bind group (group 0) carries the 96-byte `CameraUniform` and the 64-byte
//! `SceneUniform`; the uniform visibility includes VERTEX | FRAGMENT so the
//! fragment shaders can read sun direction, exposure, camera position and the
//! scene time/flow/wind parameters. Five small shader modules are drawn in one
//! render pass with a single clear: sky, real-DEM terrain, lake water, grass and
//! the generic lit prop/replay pipeline.
//!
//! Linear pipeline: procedural vertex colours are authored in sRGB and
//! converted to linear when meshes are built; GLB colours stay linear.
//! Shaders light and fog in linear space, then apply exposure + ACES tone
//! mapping once, plus sRGB encoding when the surface format is not sRGB
//! (hardware encodes otherwise). Sun colour/intensity, ambient and fog all
//! arrive via SceneUniform from light::EnvironmentLighting.

use bytemuck::{Pod, Zeroable};
use wgpu::util::DeviceExt;
use wgpu::{
    BindGroup, BindGroupLayout, BindGroupLayoutEntry, BindingType, Buffer, BufferBindingType,
    BufferUsages, Color, ColorTargetState, ColorWrites, CommandEncoder, CompareFunction,
    CurrentSurfaceTexture, DepthBiasState, DepthStencilState, Device, FragmentState, FrontFace,
    LoadOp, MultisampleState, Operations, PipelineLayoutDescriptor, PolygonMode,
    PrimitiveState, PrimitiveTopology, RenderPassColorAttachment,
    RenderPassDepthStencilAttachment, RenderPassDescriptor, RenderPipeline,
    RenderPipelineDescriptor, ShaderModuleDescriptor, ShaderSource, ShaderStages, StoreOp, Surface,
    SurfaceConfiguration, Texture, TextureDescriptor, TextureDimension, TextureFormat,
    TextureUsages, TextureView, TextureViewDescriptor, VertexAttribute, VertexBufferLayout,
    VertexState, VertexStepMode,
};

const DEPTH_FORMAT: TextureFormat = TextureFormat::Depth32Float;

const SKY_WGSL: &str = include_str!("../shaders/sky.wgsl");
const TERRAIN_WGSL: &str = include_str!("../shaders/terrain_material.wgsl");
const WATER_WGSL: &str = include_str!("../shaders/water.wgsl");
const GRASS_WGSL: &str = include_str!("../shaders/grass.wgsl");
const ATMOSPHERE_WGSL: &str = include_str!("../shaders/atmosphere.wgsl");
const NIGHT_LANES_WGSL: &str = include_str!("../shaders/night_lanes.wgsl");
const SHADOW_WGSL: &str = include_str!("../shaders/shadow.wgsl");
const SHADOW_MAP_SIZE: u32 = 2048;

/// `CameraUniform` is 96 bytes: view_proj (64) + sun_exposure (16) + camera_position (16).
/// Field order and layout must match the WGSL declaration in every shader file.
#[repr(C)]
#[derive(Clone, Copy, Debug, Pod, Zeroable)]
pub struct CameraUniform {
    pub view_proj: [[f32; 4]; 4],
    /// xyz: unit direction toward the sun (world space); w: exposure multiplier.
    pub sun_exposure: [f32; 4],
    /// xyz: world-space camera position (metres); w: reserved (0.0).
    pub camera_position: [f32; 4],
}

/// `SceneUniform` is 160 bytes: scene time/flow, sun, ambient, fog and the
/// shadow light matrix (identity until the shadow pass lands).
#[repr(C)]
#[derive(Clone, Copy, Debug, Pod, Zeroable)]
pub struct SceneUniform {
    /// x: time seconds; y: water surface world y (m); z: flow speed; w: wind strength.
    pub time_params: [f32; 4],
    /// xy: unit water flow direction in world XZ; zw: unit wind direction in world XZ.
    pub flow_dir: [f32; 4],
    /// rgb: linear sun colour; w: sun intensity.
    pub sun_color_intensity: [f32; 4],
    /// rgb: linear ambient (sky) fill; w: occlusion enabled (1 = shadows/AO on).
    pub ambient_occlusion: [f32; 4],
    /// rgb: linear fog colour; w: fog density per metre.
    pub fog_color_density: [f32; 4],
    /// x: fog start m; y: fog height falloff /m; z: fog base m; w: 1 if the
    /// shader must sRGB-encode (non-sRGB surface), else 0 (hardware encodes).
    pub fog_params: [f32; 4],
    /// World -> shadow clip matrix (identity until the shadow pass lands).
    pub light_view_proj: [[f32; 4]; 4],
}

pub const CAMERA_UNIFORM_BYTES: usize = core::mem::size_of::<CameraUniform>();
pub const SCENE_UNIFORM_BYTES: usize = core::mem::size_of::<SceneUniform>();
const _: () = assert!(CAMERA_UNIFORM_BYTES == 96, "CameraUniform must be 96 bytes");
const _: () = assert!(SCENE_UNIFORM_BYTES == 160, "SceneUniform must be 160 bytes");

/// What the frame loop should do after acquiring a surface texture.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum SurfaceAction {
    /// Render and present normally.
    Render,
    /// Render this frame, then reconfigure the surface.
    RenderThenReconfigure,
    /// Skip this frame and attempt again on the next animation frame.
    Skip,
    /// Reconfigure before attempting another frame.
    Reconfigure,
    /// Recreate the surface from its canvas, then configure it.
    RecreateSurface,
    /// Skip this frame and inspect the validation error.
    InspectValidation,
}

/// Classify wgpu 31's non-throwing surface acquisition result.
pub fn surface_action(result: &CurrentSurfaceTexture) -> SurfaceAction {
    match result {
        CurrentSurfaceTexture::Success(_) => SurfaceAction::Render,
        CurrentSurfaceTexture::Suboptimal(_) => SurfaceAction::RenderThenReconfigure,
        CurrentSurfaceTexture::Timeout | CurrentSurfaceTexture::Occluded => SurfaceAction::Skip,
        CurrentSurfaceTexture::Outdated => SurfaceAction::Reconfigure,
        CurrentSurfaceTexture::Lost => SurfaceAction::RecreateSurface,
        CurrentSurfaceTexture::Validation => SurfaceAction::InspectValidation,
    }
}

/// Render-target state for a single-sample surface.
pub struct RenderState {
    config: SurfaceConfiguration,
    _depth: Texture,
    depth_view: TextureView,
}

impl RenderState {
    /// Configure a surface and create its matching depth attachment.
    /// The caller must drop acquired surface textures before reconfiguration.
    pub fn new(device: &Device, surface: &Surface<'_>, mut config: SurfaceConfiguration) -> Self {
        config.width = config.width.max(1);
        config.height = config.height.max(1);
        surface.configure(device, &config);
        let (depth, depth_view) = create_depth(device, config.width, config.height);
        Self { config, _depth: depth, depth_view }
    }

    /// Update the swapchain and depth attachment after a non-zero resize.
    /// Returns false for minimized or unchanged canvases.
    pub fn resize(
        &mut self,
        device: &Device,
        surface: &Surface<'_>,
        width: u32,
        height: u32,
    ) -> bool {
        if width == 0 || height == 0 || (self.config.width == width && self.config.height == height) {
            return false;
        }
        self.config.width = width;
        self.config.height = height;
        surface.configure(device, &self.config);
        let (depth, depth_view) = create_depth(device, width, height);
        self._depth = depth;
        self.depth_view = depth_view;
        true
    }

    pub fn config(&self) -> &SurfaceConfiguration { &self.config }
    pub fn depth_view(&self) -> &TextureView { &self.depth_view }

    /// Encode a color and depth clear pass. Useful for backend smoke checks.
    pub fn encode_clear_pass(
        &self,
        encoder: &mut CommandEncoder,
        color_view: &TextureView,
        clear_color: Color,
    ) {
        let color_attachments = [Some(RenderPassColorAttachment {
            view: color_view,
            depth_slice: None,
            resolve_target: None,
            ops: Operations { load: LoadOp::Clear(clear_color), store: StoreOp::Store },
        })];
        let _pass = encoder.begin_render_pass(&RenderPassDescriptor {
            label: Some("tidal-engine-clear-pass"),
            color_attachments: &color_attachments,
            depth_stencil_attachment: Some(RenderPassDepthStencilAttachment {
                view: &self.depth_view,
                depth_ops: Some(Operations { load: LoadOp::Clear(1.0), store: StoreOp::Store }),
                stencil_ops: None,
            }),
            timestamp_writes: None,
            occlusion_query_set: None,
            multiview_mask: None,
        });
    }
}

/// One interleaved, lit triangle-list vertex in world-space metres.
/// Layout: position / normal / linear color / aux (40 bytes). `aux` carries
/// per-vertex data for later passes (grass tip factor, ground-contact height).
#[repr(C)]
#[derive(Clone, Copy, Debug, Pod, Zeroable)]
pub struct Vertex {
    pub position: [f32; 3],
    pub normal: [f32; 3],
    pub color: [f32; 3],
    pub aux: f32,
}

pub fn srgb_to_linear(c: [f32; 3]) -> [f32; 3] {
    core::array::from_fn(|i| {
        let v = c[i].clamp(0.0, 1.0);
        if v <= 0.04045 { v / 12.92 } else { ((v + 0.055) / 1.055).powf(2.4) }
    })
}

impl Vertex {
    /// Procedural palette colours are authored in sRGB; convert to linear.
    pub fn new(position: [f32; 3], normal: [f32; 3], color_srgb: [f32; 3]) -> Self {
        Self { position, normal, color: srgb_to_linear(color_srgb), aux: 0.0 }
    }
    /// GLB baseColorFactor / COLOR_0 are already linear; keep as-is. Also for
    /// non-colour payloads packed in color (water depth01).
    pub fn new_linear(position: [f32; 3], normal: [f32; 3], color_linear: [f32; 3]) -> Self {
        Self { position, normal, color: color_linear, aux: 0.0 }
    }
    pub fn with_aux(mut self, aux: f32) -> Self { self.aux = aux; self }
}

/// GPU-resident triangle list. Only the dedicated replay actor is writable.
pub struct SceneMesh {
    buffer: Buffer,
    vertex_count: u32,
}

impl SceneMesh {
    pub fn new(device: &Device, vertices: &[Vertex]) -> Result<Self, &'static str> {
        Self::upload(device, vertices, BufferUsages::VERTEX)
    }

    pub(crate) fn new_dynamic(device: &Device, vertices: &[Vertex]) -> Result<Self, &'static str> {
        Self::upload(device, vertices, BufferUsages::VERTEX | BufferUsages::COPY_DST)
    }

    fn upload(device: &Device, vertices: &[Vertex], usage: BufferUsages) -> Result<Self, &'static str> {
        if vertices.len() < 3 || vertices.len() % 3 != 0 {
            return Err("triangle-list mesh must contain a non-zero multiple of three vertices");
        }
        let buffer = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some("tidal-scene-vertices"),
            contents: bytemuck::cast_slice(vertices),
            usage,
        });
        Ok(Self { buffer, vertex_count: vertices.len() as u32 })
    }

    pub(crate) fn update_dynamic(&self, queue: &wgpu::Queue, vertices: &[Vertex]) {
        debug_assert_eq!(vertices.len(), self.vertex_count as usize);
        queue.write_buffer(&self.buffer, 0, bytemuck::cast_slice(vertices));
    }

    pub fn vertex_count(&self) -> u32 { self.vertex_count }
}

/// Per-frame camera / light / scene-time parameters written to the GPU uniforms.
#[derive(Clone, Copy, Debug)]
pub struct FrameParams {
    pub view_proj: glam::Mat4,
    /// World-space camera position in metres.
    pub camera_position: glam::Vec3,
    /// Unit direction from the scene toward the sun.
    pub sun_direction: glam::Vec3,
    /// Fixed exposure multiplier (visual parameter).
    pub exposure: f32,
    /// Monotonic animation time in seconds.
    pub time_seconds: f32,
    /// Water surface world y in metres (horizontal lake plane, visual level).
    pub water_level_m: f32,
    /// Water ripple advection speed (visual, m/s).
    pub flow_speed: f32,
    /// Grass wind strength (visual 0..1; 0 freezes wind sway).
    pub wind_strength: f32,
    /// Unit water flow direction in world XZ (visual, from DEM steepest descent).
    pub flow_dir: [f32; 2],
    /// Unit wind direction in world XZ (visual).
    pub wind_dir: [f32; 2],
    pub sun_color: [f32; 3],
    pub sun_intensity: f32,
    pub ambient: [f32; 3],
    pub fog_color: [f32; 3],
    pub fog_density: f32,
    pub fog_start_m: f32,
    pub fog_falloff: f32,
    pub occlusion_enabled: bool,
    pub light_view_proj: glam::Mat4,
    pub clear_color: Color,
}

/// Meshes drawn in one pass, grouped by pipeline. All meshes are in world space.
pub struct SceneMeshes<'a> {
    pub sky: &'a SceneMesh,
    pub terrain: &'a SceneMesh,
    pub water: Option<&'a SceneMesh>,
    pub grass: Option<&'a SceneMesh>,
    pub props: &'a [&'a SceneMesh],
    /// m24 lanes 7-12: unlit night sky dome (M32), drawn right after the day sky.
    pub emissive: Option<&'a SceneMesh>,
    /// m24 lanes 7-12: alpha-blended mist sheets (M33), drawn last.
    pub mist: Option<&'a SceneMesh>,
}

struct DepthMode {
    write: bool,
    compare: CompareFunction,
    bias: DepthBiasState,
}

/// Five-pipeline scene renderer sharing one camera/scene bind group.
pub struct SceneRenderer {
    sky_pipeline: RenderPipeline,
    terrain_pipeline: RenderPipeline,
    water_pipeline: RenderPipeline,
    grass_pipeline: RenderPipeline,
    atmosphere_pipeline: RenderPipeline,
    // m24 lanes 7-12 (Doubao): unlit emissive dome + alpha-blended mist.
    emissive_pipeline: RenderPipeline,
    mist_pipeline: RenderPipeline,
    shadow_pipeline: RenderPipeline,
    _shadow_texture: Texture,
    shadow_view: TextureView,
    camera_buffer: Buffer,
    scene_buffer: Buffer,
    camera_bind_group: BindGroup,
    shadow_bind_group: BindGroup,
    _camera_layout: BindGroupLayout,
    shader_srgb_encode: bool,
}

impl SceneRenderer {
    pub fn new(device: &Device, color_format: TextureFormat) -> Self {
        let camera_layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("tidal-camera-layout"),
            entries: &[
                BindGroupLayoutEntry {
                    binding: 0,
                    visibility: ShaderStages::VERTEX | ShaderStages::FRAGMENT,
                    ty: BindingType::Buffer {
                        ty: BufferBindingType::Uniform,
                        has_dynamic_offset: false,
                        min_binding_size: None,
                    },
                    count: None,
                },
                BindGroupLayoutEntry {
                    binding: 1,
                    visibility: ShaderStages::VERTEX | ShaderStages::FRAGMENT,
                    ty: BindingType::Buffer {
                        ty: BufferBindingType::Uniform,
                        has_dynamic_offset: false,
                        min_binding_size: None,
                    },
                    count: None,
                },
            ],
        });
        let camera_buffer = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("tidal-camera-uniform"),
            size: CAMERA_UNIFORM_BYTES as u64,
            usage: BufferUsages::UNIFORM | BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let scene_buffer = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("tidal-scene-uniform"),
            size: SCENE_UNIFORM_BYTES as u64,
            usage: BufferUsages::UNIFORM | BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let shadow_texture = device.create_texture(&TextureDescriptor {
            label: Some("tidal-sun-shadow-map"),
            size: wgpu::Extent3d { width: SHADOW_MAP_SIZE, height: SHADOW_MAP_SIZE, depth_or_array_layers: 1 },
            mip_level_count: 1,
            sample_count: 1,
            dimension: TextureDimension::D2,
            format: DEPTH_FORMAT,
            usage: TextureUsages::RENDER_ATTACHMENT | TextureUsages::TEXTURE_BINDING,
            texture_binding_view_dimension: None,
            view_formats: &[],
        });
        let shadow_view = shadow_texture.create_view(&TextureViewDescriptor::default());
        let shadow_sampler = device.create_sampler(&wgpu::SamplerDescriptor {
            label: Some("tidal-sun-shadow-sampler"),
            mag_filter: wgpu::FilterMode::Linear,
            min_filter: wgpu::FilterMode::Linear,
            compare: Some(CompareFunction::LessEqual),
            ..Default::default()
        });
        let camera_bind_group = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("tidal-camera-bind-group"),
            layout: &camera_layout,
            entries: &[
                wgpu::BindGroupEntry { binding: 0, resource: camera_buffer.as_entire_binding() },
                wgpu::BindGroupEntry { binding: 1, resource: scene_buffer.as_entire_binding() },
            ],
        });
        let shadow_layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("tidal-shadow-layout"),
            entries: &[
                BindGroupLayoutEntry {
                    binding: 0,
                    visibility: ShaderStages::FRAGMENT,
                    ty: BindingType::Texture {
                        sample_type: wgpu::TextureSampleType::Depth,
                        view_dimension: wgpu::TextureViewDimension::D2,
                        multisampled: false,
                    },
                    count: None,
                },
                BindGroupLayoutEntry {
                    binding: 1,
                    visibility: ShaderStages::FRAGMENT,
                    ty: BindingType::Sampler(wgpu::SamplerBindingType::Comparison),
                    count: None,
                },
            ],
        });
        let shadow_bind_group = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("tidal-shadow-bind-group"),
            layout: &shadow_layout,
            entries: &[
                wgpu::BindGroupEntry { binding: 0, resource: wgpu::BindingResource::TextureView(&shadow_view) },
                wgpu::BindGroupEntry { binding: 1, resource: wgpu::BindingResource::Sampler(&shadow_sampler) },
            ],
        });
        let layout = device.create_pipeline_layout(&PipelineLayoutDescriptor {
            label: Some("tidal-scene-pipeline-layout"),
            bind_group_layouts: &[Some(&camera_layout), Some(&shadow_layout)],
            immediate_size: 0,
        });
        let sky_pipeline = create_pipeline(
            device, &layout, color_format, "tidal-sky-pipeline", "sky.wgsl", SKY_WGSL,
            DepthMode { write: false, compare: CompareFunction::Always, bias: DepthBiasState::default() },
        );
        let terrain_pipeline = create_pipeline(
            device, &layout, color_format, "tidal-terrain-pipeline", "terrain_material.wgsl", TERRAIN_WGSL,
            DepthMode { write: true, compare: CompareFunction::LessEqual, bias: DepthBiasState::default() },
        );
        // Small constant depth bias pushes the lake plane slightly behind terrain at
        // equal depth to damp z-fighting along the real-DEM shoreline.
        let water_pipeline = create_pipeline(
            device, &layout, color_format, "tidal-water-pipeline", "water.wgsl", WATER_WGSL,
            DepthMode {
                write: true,
                compare: CompareFunction::LessEqual,
                bias: DepthBiasState { constant: 4, slope_scale: 2.0, clamp: 0.0 },
            },
        );
        let grass_pipeline = create_pipeline(
            device, &layout, color_format, "tidal-grass-pipeline", "grass.wgsl", GRASS_WGSL,
            DepthMode { write: true, compare: CompareFunction::LessEqual, bias: DepthBiasState::default() },
        );
        let atmosphere_pipeline = create_pipeline(
            device, &layout, color_format, "tidal-atmosphere-pipeline", "atmosphere.wgsl", ATMOSPHERE_WGSL,
            DepthMode { write: true, compare: CompareFunction::LessEqual, bias: DepthBiasState::default() },
        );
        // m24 lanes 7-12: night dome (opaque emissive, no depth write) + mist (alpha blend, no depth write).
        let emissive_pipeline = create_blend_pipeline(
            device, &layout, color_format, "tidal-emissive-pipeline", "night_lanes.wgsl", NIGHT_LANES_WGSL,
            DepthMode { write: false, compare: CompareFunction::Less, bias: DepthBiasState::default() },
            "fs_emissive",
        );
        let mist_pipeline = create_blend_pipeline(
            device, &layout, color_format, "tidal-mist-pipeline", "night_lanes.wgsl", NIGHT_LANES_WGSL,
            DepthMode { write: false, compare: CompareFunction::Less, bias: DepthBiasState::default() },
            "fs_mist",
        );
        let shadow_only_layout = device.create_pipeline_layout(&PipelineLayoutDescriptor {
            label: Some("tidal-shadow-pipeline-layout"),
            bind_group_layouts: &[Some(&camera_layout)],
            immediate_size: 0,
        });
        let shadow_pipeline = create_shadow_pipeline(device, &shadow_only_layout);
        Self {
            sky_pipeline,
            terrain_pipeline,
            water_pipeline,
            grass_pipeline,
            atmosphere_pipeline,
            emissive_pipeline,
            mist_pipeline,
            shadow_pipeline,
            _shadow_texture: shadow_texture,
            shadow_view,
            camera_buffer,
            scene_buffer,
            camera_bind_group,
            shadow_bind_group,
            _camera_layout: camera_layout,
            shader_srgb_encode: !matches!(
                color_format,
                TextureFormat::Bgra8UnormSrgb | TextureFormat::Rgba8UnormSrgb
            ),
        }
    }

    /// Draw the full scene in one render pass with a single clear.
    pub fn draw_scene(
        &self,
        queue: &wgpu::Queue,
        encoder: &mut CommandEncoder,
        state: &RenderState,
        color_view: &TextureView,
        meshes: &SceneMeshes<'_>,
        params: &FrameParams,
    ) {
        let camera = CameraUniform {
            view_proj: params.view_proj.to_cols_array_2d(),
            sun_exposure: [
                params.sun_direction.x,
                params.sun_direction.y,
                params.sun_direction.z,
                params.exposure,
            ],
            camera_position: [
                params.camera_position.x,
                params.camera_position.y,
                params.camera_position.z,
                0.0,
            ],
        };
        let scene = SceneUniform {
            time_params: [
                params.time_seconds,
                params.water_level_m,
                params.flow_speed,
                params.wind_strength,
            ],
            flow_dir: [
                params.flow_dir[0],
                params.flow_dir[1],
                params.wind_dir[0],
                params.wind_dir[1],
            ],
            sun_color_intensity: [params.sun_color[0], params.sun_color[1], params.sun_color[2], params.sun_intensity],
            ambient_occlusion: [params.ambient[0], params.ambient[1], params.ambient[2], if params.occlusion_enabled { 1.0 } else { 0.0 }],
            fog_color_density: [params.fog_color[0], params.fog_color[1], params.fog_color[2], params.fog_density],
            fog_params: [params.fog_start_m, params.fog_falloff, 79.30, if self.shader_srgb_encode { 1.0 } else { 0.0 }],
            light_view_proj: params.light_view_proj.to_cols_array_2d(),
        };
        queue.write_buffer(&self.camera_buffer, 0, bytemuck::bytes_of(&camera));
        queue.write_buffer(&self.scene_buffer, 0, bytemuck::bytes_of(&scene));

        if params.occlusion_enabled {
            let mut shadow_pass = encoder.begin_render_pass(&RenderPassDescriptor {
                label: Some("tidal-sun-shadow-pass"),
                color_attachments: &[],
                depth_stencil_attachment: Some(RenderPassDepthStencilAttachment {
                    view: &self.shadow_view,
                    depth_ops: Some(Operations { load: LoadOp::Clear(1.0), store: StoreOp::Store }),
                    stencil_ops: None,
                }),
                timestamp_writes: None,
                occlusion_query_set: None,
                multiview_mask: None,
            });
            shadow_pass.set_bind_group(0, &self.camera_bind_group, &[]);
            shadow_pass.set_pipeline(&self.shadow_pipeline);
            // Grass receives shadows but does not cast: 400k+ blade triangles
            // in the depth pass buy only noise at 2048 texels over 300 m.
            for mesh in meshes.props {
                shadow_pass.set_vertex_buffer(0, mesh.buffer.slice(..));
                shadow_pass.draw(0..mesh.vertex_count, 0..1);
            }
        }

        if params.occlusion_enabled {
            let mut shadow_pass = encoder.begin_render_pass(&RenderPassDescriptor {
                label: Some("tidal-sun-shadow-pass"),
                color_attachments: &[],
                depth_stencil_attachment: Some(RenderPassDepthStencilAttachment {
                    view: &self.shadow_view,
                    depth_ops: Some(Operations { load: LoadOp::Clear(1.0), store: StoreOp::Store }),
                    stencil_ops: None,
                }),
                timestamp_writes: None,
                occlusion_query_set: None,
                multiview_mask: None,
            });
            shadow_pass.set_bind_group(0, &self.camera_bind_group, &[]);
            shadow_pass.set_pipeline(&self.shadow_pipeline);
            // Grass receives shadows but does not cast: 400k+ blade triangles
            // in the depth pass buy only noise at 2048 texels over 300 m.
            for mesh in meshes.props {
                shadow_pass.set_vertex_buffer(0, mesh.buffer.slice(..));
                shadow_pass.draw(0..mesh.vertex_count, 0..1);
            }
        }

        let color_attachments = [Some(RenderPassColorAttachment {
            view: color_view,
            depth_slice: None,
            resolve_target: None,
            ops: Operations { load: LoadOp::Clear(params.clear_color), store: StoreOp::Store },
        })];
        let mut pass = encoder.begin_render_pass(&RenderPassDescriptor {
            label: Some("tidal-scene-pass"),
            color_attachments: &color_attachments,
            depth_stencil_attachment: Some(RenderPassDepthStencilAttachment {
                view: state.depth_view(),
                depth_ops: Some(Operations { load: LoadOp::Clear(1.0), store: StoreOp::Store }),
                stencil_ops: None,
            }),
            timestamp_writes: None,
            occlusion_query_set: None,
            multiview_mask: None,
        });
        pass.set_bind_group(0, &self.camera_bind_group, &[]);
        pass.set_bind_group(1, &self.shadow_bind_group, &[]);

        pass.set_pipeline(&self.sky_pipeline);
        pass.set_vertex_buffer(0, meshes.sky.buffer.slice(..));
        pass.draw(0..meshes.sky.vertex_count, 0..1);

        // m24: unlit night dome above the day sky, before terrain writes depth.
        if let Some(em) = meshes.emissive {
            pass.set_pipeline(&self.emissive_pipeline);
            pass.set_vertex_buffer(0, em.buffer.slice(..));
            pass.draw(0..em.vertex_count, 0..1);
        }

        pass.set_pipeline(&self.terrain_pipeline);
        pass.set_vertex_buffer(0, meshes.terrain.buffer.slice(..));
        pass.draw(0..meshes.terrain.vertex_count, 0..1);

        if let Some(water) = meshes.water {
            pass.set_pipeline(&self.water_pipeline);
            pass.set_vertex_buffer(0, water.buffer.slice(..));
            pass.draw(0..water.vertex_count, 0..1);
        }
        if let Some(grass) = meshes.grass {
            pass.set_pipeline(&self.grass_pipeline);
            pass.set_vertex_buffer(0, grass.buffer.slice(..));
            pass.draw(0..grass.vertex_count, 0..1);
        }
        pass.set_pipeline(&self.atmosphere_pipeline);
        for mesh in meshes.props {
            pass.set_vertex_buffer(0, mesh.buffer.slice(..));
            pass.draw(0..mesh.vertex_count, 0..1);
        }
        // m24: alpha-blended mist sheets last (no depth write).
        if let Some(mist) = meshes.mist {
            pass.set_pipeline(&self.mist_pipeline);
            pass.set_vertex_buffer(0, mist.buffer.slice(..));
            pass.draw(0..mist.vertex_count, 0..1);
        }
    }
}

/// Alpha-blended, depth-write-off variant of `create_pipeline` with a custom fragment entry point.
fn create_blend_pipeline(
    device: &Device,
    layout: &wgpu::PipelineLayout,
    color_format: TextureFormat,
    label: &str,
    shader_label: &str,
    source: &'static str,
    depth: DepthMode,
    fs_entry: &'static str,
) -> RenderPipeline {
    let shader = device.create_shader_module(ShaderModuleDescriptor {
        label: Some(shader_label),
        source: ShaderSource::Wgsl(source.into()),
    });
    const ATTRIBUTES: [VertexAttribute; 4] =
        wgpu::vertex_attr_array![0 => Float32x3, 1 => Float32x3, 2 => Float32x3, 3 => Float32];
    device.create_render_pipeline(&RenderPipelineDescriptor {
        label: Some(label),
        layout: Some(layout),
        vertex: VertexState {
            module: &shader,
            entry_point: Some("vs_main"),
            compilation_options: Default::default(),
            buffers: &[Some(VertexBufferLayout {
                array_stride: core::mem::size_of::<Vertex>() as u64,
                step_mode: VertexStepMode::Vertex,
                attributes: &ATTRIBUTES,
            })],
        },
        primitive: PrimitiveState {
            topology: PrimitiveTopology::TriangleList,
            strip_index_format: None,
            front_face: FrontFace::Ccw,
            cull_mode: None,
            unclipped_depth: false,
            polygon_mode: PolygonMode::Fill,
            conservative: false,
        },
        depth_stencil: Some(DepthStencilState {
            format: DEPTH_FORMAT,
            depth_write_enabled: Some(depth.write),
            depth_compare: Some(depth.compare),
            stencil: Default::default(),
            bias: depth.bias,
        }),
        multisample: MultisampleState::default(),
        fragment: Some(FragmentState {
            module: &shader,
            entry_point: Some(fs_entry),
            compilation_options: Default::default(),
            targets: &[Some(ColorTargetState {
                format: color_format,
                blend: Some(wgpu::BlendState::ALPHA_BLENDING),
                write_mask: ColorWrites::ALL,
            })],
        }),
        multiview_mask: None,
        cache: None,
    })
}

fn create_pipeline(
    device: &Device,
    layout: &wgpu::PipelineLayout,
    color_format: TextureFormat,
    label: &str,
    shader_label: &str,
    source: &'static str,
    depth: DepthMode,
) -> RenderPipeline {
    let shader = device.create_shader_module(ShaderModuleDescriptor {
        label: Some(shader_label),
        source: ShaderSource::Wgsl(source.into()),
    });
    const ATTRIBUTES: [VertexAttribute; 4] =
        wgpu::vertex_attr_array![0 => Float32x3, 1 => Float32x3, 2 => Float32x3, 3 => Float32];
    device.create_render_pipeline(&RenderPipelineDescriptor {
        label: Some(label),
        layout: Some(layout),
        vertex: VertexState {
            module: &shader,
            entry_point: Some("vs_main"),
            compilation_options: Default::default(),
            buffers: &[Some(VertexBufferLayout {
                array_stride: core::mem::size_of::<Vertex>() as u64,
                step_mode: VertexStepMode::Vertex,
                attributes: &ATTRIBUTES,
            })],
        },
        primitive: PrimitiveState {
            topology: PrimitiveTopology::TriangleList,
            strip_index_format: None,
            front_face: FrontFace::Ccw,
            cull_mode: None,
            unclipped_depth: false,
            polygon_mode: PolygonMode::Fill,
            conservative: false,
        },
        depth_stencil: Some(DepthStencilState {
            format: DEPTH_FORMAT,
            depth_write_enabled: Some(depth.write),
            depth_compare: Some(depth.compare),
            stencil: Default::default(),
            bias: depth.bias,
        }),
        multisample: MultisampleState::default(),
        fragment: Some(FragmentState {
            module: &shader,
            entry_point: Some("fs_main"),
            compilation_options: Default::default(),
            targets: &[Some(ColorTargetState { format: color_format,
                blend: (shader_label == "atmosphere.wgsl").then_some(wgpu::BlendState::ALPHA_BLENDING),
                write_mask: ColorWrites::ALL })],
        }),
        multiview_mask: None,
        cache: None,
    })
}

fn create_depth(device: &Device, width: u32, height: u32) -> (Texture, TextureView) {
    let texture = device.create_texture(&TextureDescriptor {
        label: Some("tidal-engine-depth"),
        size: wgpu::Extent3d { width, height, depth_or_array_layers: 1 },
        mip_level_count: 1,
        sample_count: 1,
        dimension: TextureDimension::D2,
        format: DEPTH_FORMAT,
        usage: TextureUsages::RENDER_ATTACHMENT,
        texture_binding_view_dimension: None,
        view_formats: &[],
    });
    let view = texture.create_view(&TextureViewDescriptor::default());
    (texture, view)
}
fn create_shadow_pipeline(device: &Device, layout: &wgpu::PipelineLayout) -> RenderPipeline {
    let shader = device.create_shader_module(ShaderModuleDescriptor {
        label: Some("shadow.wgsl"),
        source: ShaderSource::Wgsl(SHADOW_WGSL.into()),
    });
    const ATTRIBUTES: [VertexAttribute; 4] =
        wgpu::vertex_attr_array![0 => Float32x3, 1 => Float32x3, 2 => Float32x3, 3 => Float32];
    device.create_render_pipeline(&RenderPipelineDescriptor {
        label: Some("tidal-sun-shadow-pipeline"),
        layout: Some(layout),
        vertex: VertexState {
            module: &shader,
            entry_point: Some("vs_main"),
            compilation_options: Default::default(),
            buffers: &[Some(VertexBufferLayout {
                array_stride: core::mem::size_of::<Vertex>() as u64,
                step_mode: VertexStepMode::Vertex,
                attributes: &ATTRIBUTES,
            })],
        },
        primitive: PrimitiveState {
            topology: PrimitiveTopology::TriangleList,
            strip_index_format: None,
            front_face: FrontFace::Ccw,
            cull_mode: None,
            unclipped_depth: false,
            polygon_mode: PolygonMode::Fill,
            conservative: false,
        },
        depth_stencil: Some(DepthStencilState {
            format: DEPTH_FORMAT,
            depth_write_enabled: Some(true),
            depth_compare: Some(CompareFunction::LessEqual),
            stencil: Default::default(),
            bias: DepthBiasState { constant: 2, slope_scale: 2.0, clamp: 0.0 },
        }),
        multisample: MultisampleState::default(),
        fragment: None,
        multiview_mask: None,
        cache: None,
    })
}
