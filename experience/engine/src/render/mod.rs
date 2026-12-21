//! WebGPU surface, depth and multi-pipeline scene renderer for the 3A pass.
//!
//! One bind group (group 0) carries the 96-byte `CameraUniform` and the 64-byte
//! `SceneUniform`; the uniform visibility includes VERTEX | FRAGMENT so the
//! fragment shaders can read sun direction, exposure, camera position and the
//! scene time/flow/wind parameters. Five small shader modules are drawn in one
//! render pass with a single clear: sky, real-DEM terrain, lake water, grass and
//! the generic lit prop/replay pipeline.
//!
//! Colors are display-referred approximations tuned by eye against real data
//! (visual parameters, not measured values). No sRGB transfer or tone mapping is
//! applied here; each shader applies lighting -> fog -> exposure -> clamp.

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

/// `SceneUniform` is 64 bytes: time/water/wind parameters used by water and grass.
#[repr(C)]
#[derive(Clone, Copy, Debug, Pod, Zeroable)]
pub struct SceneUniform {
    /// x: time seconds; y: water surface world y (m); z: flow speed (visual); w: wind strength (visual 0..1).
    pub time_params: [f32; 4],
    /// xy: unit water flow direction in world XZ (visual); zw: unit wind direction in world XZ (visual).
    pub flow_dir: [f32; 4],
    /// Reserved (0).
    pub extra: [f32; 4],
    /// Reserved (0).
    pub reserved: [f32; 4],
}

pub const CAMERA_UNIFORM_BYTES: usize = core::mem::size_of::<CameraUniform>();
pub const SCENE_UNIFORM_BYTES: usize = core::mem::size_of::<SceneUniform>();
const _: () = assert!(CAMERA_UNIFORM_BYTES == 96, "CameraUniform must be 96 bytes");
const _: () = assert!(SCENE_UNIFORM_BYTES == 64, "SceneUniform must be 64 bytes");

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
/// Layout is unchanged from M1.5: position / normal / color (36 bytes).
#[repr(C)]
#[derive(Clone, Copy, Debug, Pod, Zeroable)]
pub struct Vertex {
    pub position: [f32; 3],
    pub normal: [f32; 3],
    pub color: [f32; 3],
}

impl Vertex {
    pub const fn new(position: [f32; 3], normal: [f32; 3], color: [f32; 3]) -> Self {
        Self { position, normal, color }
    }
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
    camera_buffer: Buffer,
    scene_buffer: Buffer,
    camera_bind_group: BindGroup,
    _camera_layout: BindGroupLayout,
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
        let camera_bind_group = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("tidal-camera-bind-group"),
            layout: &camera_layout,
            entries: &[
                wgpu::BindGroupEntry { binding: 0, resource: camera_buffer.as_entire_binding() },
                wgpu::BindGroupEntry { binding: 1, resource: scene_buffer.as_entire_binding() },
            ],
        });
        let layout = device.create_pipeline_layout(&PipelineLayoutDescriptor {
            label: Some("tidal-scene-pipeline-layout"),
            bind_group_layouts: &[Some(&camera_layout)],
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
        Self {
            sky_pipeline,
            terrain_pipeline,
            water_pipeline,
            grass_pipeline,
            atmosphere_pipeline,
            emissive_pipeline,
            mist_pipeline,
            camera_buffer,
            scene_buffer,
            camera_bind_group,
            _camera_layout: camera_layout,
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
            extra: [0.0; 4],
            reserved: [0.0; 4],
        };
        queue.write_buffer(&self.camera_buffer, 0, bytemuck::bytes_of(&camera));
        queue.write_buffer(&self.scene_buffer, 0, bytemuck::bytes_of(&scene));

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
    const ATTRIBUTES: [VertexAttribute; 3] =
        wgpu::vertex_attr_array![0 => Float32x3, 1 => Float32x3, 2 => Float32x3];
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
    const ATTRIBUTES: [VertexAttribute; 3] =
        wgpu::vertex_attr_array![0 => Float32x3, 1 => Float32x3, 2 => Float32x3];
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
            targets: &[Some(ColorTargetState { format: color_format, blend: None, write_mask: ColorWrites::ALL })],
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