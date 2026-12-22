use std::cell::RefCell;
use wasm_bindgen::{prelude::*, JsCast};
use wasm_bindgen::closure::Closure;
use web_sys::HtmlCanvasElement;
use glam::{Mat4, Quat, Vec3};
use crate::light::EnvironmentLighting;
use crate::render::{FrameParams, RenderState, SceneMesh, SceneMeshes, SceneRenderer, Vertex};
use crate::replay::replay_follow::{FollowCamera, FollowCameraConfig, FollowPose, ReplayLayout};
use crate::replay::{ReplaySample, Track};
use crate::terrain::{HeightGrid, Terrain, TileBounds};
use crate::models_m01_m10::{ModelFlags, ModelLodGpu};

// ---------------------------------------------------------------------------
// Real data constants (never fabricated; see experience/docs/00-contract.md).
// ---------------------------------------------------------------------------

/// Real Terrain Tiles terrarium crop 10/598/284 (0,42) 129x129, raw metres.
const HEIGHT_BYTES: &[u8] = include_bytes!("../../data/terrain/finland-129x129.f32");
const DEM_SIDE: u32 = 129;
const TILE_EXTENT_M: f32 = 9_126.2617;
const TILE_HALF_M: f32 = TILE_EXTENT_M * 0.5;
const DEM_SPACING_M: f32 = TILE_EXTENT_M / 128.0;

/// Martini RTIN error threshold for the rendered terrain mesh (metres).
const DEM_ERROR_M: f32 = 2.0;
/// Horizontal eye height above the sampled ground (metres).
const EYE_HEIGHT_M: f32 = 1.62;
/// Default look pitch (radians). Ref 01-Finland puts the far meadow horizon at
/// 32% of frame height; with the 68 deg vertical FOV that is
/// atan((0.5-0.32)*2*tan(34deg)) = 0.2383 rad downward.
const DEFAULT_PITCH_RAD: f32 = -0.2383;
/// Lake surface elevation: VISUAL PARAMETER (not a surveyed water level).
/// The plane is horizontal at world y = 79.30 m; the shoreline is the real-DEM
/// intersection with this plane (cells below 79.30 are ~10% of the tile).
const WATER_LEVEL_M: f32 = 79.30;
/// Normalisation for the water mesh depth proxy written to vertex color.r.
const WATER_DEPTH_SCALE_M: f32 = 0.50;
/// Flow direction for the ripple normal advection: VISUAL PARAMETER derived
/// from the real DEM steepest-descent path from tile centre (64,64) to the lake.
const FLOW_DIR: [f32; 2] = [0.3707, 0.9287];
/// Wind direction in world XZ: VISUAL PARAMETER (toward north-east).
const WIND_DIR: [f32; 2] = [0.60, -0.80];
/// Default visual animation parameters (degrade switches set these to 0).
const DEFAULT_FLOW_SPEED: f32 = 1.2;
const DEFAULT_WIND_STRENGTH: f32 = 0.6;
/// 3104 illustrative replay projection: real track span compressed to 220 m,
/// anchored over the real-DEM lake. y is a fixed display offset, never altitude.
const REPLAY_SPAN_M: f32 = 220.0;
const REPLAY_Y_OFFSET_M: f32 = 18.0;
const REPLAY_ANCHOR_XZ: [f32; 2] = [1620.0, 950.0];

const SKY_RADIUS_M: f32 = 14_000.0;
const SKY_TOP_M: f32 = 4_500.0;
const SCENE_CLEAR: wgpu::Color = wgpu::Color { r: 0.50, g: 0.58, b: 0.64, a: 1.0 };

thread_local! {
    static ENGINE: RefCell<Option<Engine>> = const { RefCell::new(None) };
    static RAF: RefCell<Option<Closure<dyn FnMut(f64)>>> = const { RefCell::new(None) };
}

struct Engine {
    _instance: wgpu::Instance,
    surface: wgpu::Surface<'static>,
    device: wgpu::Device,
    queue: wgpu::Queue,
    state: RenderState,
    renderer: SceneRenderer,
    sky_mesh: SceneMesh,
    terrain_mesh: SceneMesh,
    water_mesh: Option<SceneMesh>,
    grass_mesh: Option<SceneMesh>,
    prop_meshes: Vec<SceneMesh>,
    biome_meshes: [Option<SceneMesh>; crate::biome::BiomeId::COUNT],
    active_biome: crate::biome::BiomeId,
    biome_from: crate::biome::BiomeId,
    biome_blend_t: f32,
    biome_auto_advance: bool,
    flyway_lat_deg: f32,
    // m24 lanes 7-12 (Doubao): GLB rough-model meshes fetched in start().
    lane_night_meshes: Vec<SceneMesh>,
    lane_dome_mesh: Option<SceneMesh>,
    lane_mist_mesh: Option<SceneMesh>,
    night: f32,
    mist_on: bool,
    present_enabled: bool,
    occlusion_enabled: bool,
    lanes_report: String,
    // m25: M01-M10 GLB rough models with per-placement LOD0/LOD1 selection.
    model_lods: Vec<ModelLodGpu>,
    model_load_report: String,
    model_last_lod0: usize,
    model_last_lod1: usize,
    model_last_tris: usize,
    replay: Option<LoadedReplay>,
    replay_reverse: bool,
    last_replay_frame_utc_ms: Option<i64>,
    replay_bird: Option<ReplayBird>,
    replay_bird_loading: bool,
    replay_bird_visible: bool,
    replay_motion_playing: bool,
    replay_motion_enabled: bool,
    replay_follow: bool,
    replay_auto: bool,
    replay_utc_ms: i64,
    follow_cam: FollowCamera,
    follow_pose: Option<FollowPose>,
    terrain: Terrain,
    position: Vec3,
    yaw: f32,
    pitch: f32,
    scope: bool,
    forward: f32,
    strafe: f32,
    turn: f32,
    soaring_mode: bool,
    soaring_alt_m: f32,
    fly_vertical: f32,
    flyway_cruise: bool,
    sun_phase: f32,
    flow_speed: f32,
    wind_strength: f32,
    last_time: f64,
    last_render_time: f64,
    frame_count: u64,
    last_surface_status: &'static str,
    info: String,
    // Real measured scene counts (reported by metrics_json).
    terrain_triangles: usize,
    water_triangles: usize,
    grass_triangles: usize,
    prop_triangles: usize,
    total_vertices: u32,
    flock_lifecycle: crate::flock_lifecycle::FlockLifecycle,
    live_flock_mesh: Option<LiveFlockMesh>,
    use_real_sky_utc: bool,
    sky_utc_ms: i64,
    world_origin: crate::world_state::FloatingOrigin,
    player_role: u8, // 0=observer, 1=goose, 2=hawk
    player_stamina: f32,
    microclimate: crate::microclimate::Microclimate,
    spatial: crate::spatial_physics::SpatialBody,
}

/// Existing M02 LOD1 and six-joint glTF clips, independent of GPS sampling.
struct ReplayBird {
    mesh: SceneMesh,
    local: Vec<Vertex>,
    world: Vec<Vertex>,
    rig: Option<crate::glb::BirdRig>,
    last_transform: Option<(Vec3, f32, f32, Option<f32>)>,
    yaw: Option<f32>,
    bank: f32,
    phase: f32,
    max_deformation_m: f32,
}

impl ReplayBird {
    fn new(device: &wgpu::Device, (mut local,rig): (Vec<Vertex>,Option<crate::glb::BirdRig>)) -> Result<Self, &'static str> {
        for v in local.iter_mut() { v.aux = 10.0; }
        let mesh = SceneMesh::new_dynamic(device, &local)?;
        let world = local.clone();
        Ok(Self { mesh, local, world, rig, last_transform: None, yaw: None, bank: 0.0,
            phase: 0.0, max_deformation_m: 0.0 })
    }

    fn place(&mut self, queue: &wgpu::Queue, position: Vec3, heading: Option<Vec3>,
        visual_dt: f32, snap: bool, enabled: bool)
    {
        let dt=visual_dt.clamp(0.0,0.05);
        let target=heading.filter(|h|h.length_squared()>1e-9).map(|h|h.x.atan2(h.z))
            .or(self.yaw).unwrap_or(std::f32::consts::PI);
        let yaw=if snap {target} else {self.yaw.unwrap_or(target)};
        let error=(target-yaw+std::f32::consts::PI).rem_euclid(std::f32::consts::TAU)-std::f32::consts::PI;
        let yaw=yaw+error*(1.0-(-dt/0.26).exp());
        self.yaw=Some(yaw);
        let target_bank=(-error*0.65).clamp(-0.15,0.15);
        self.bank=if snap {0.0} else { self.bank+(target_bank-self.bank)*(1.0-(-dt/0.22).exp()) };
        let active_clip=enabled && self.rig.is_some();
        if active_clip {
            // Aero-pose phase follows the visible wall clock, not the
            // shorter damping step and never the historic replay rate.
            self.phase = (self.phase + visual_dt.clamp(0.0, 0.25) * 1.15).rem_euclid(1.0);
        }
        let bank=if active_clip {self.bank} else {0.0};
        let phase=active_clip.then_some(self.phase);
        let key=(position,yaw,bank,phase);
        if self.last_transform==Some(key) {return;}
        self.last_transform=Some(key);
        let skin=phase.and_then(|p|self.rig.as_ref().map(|rig|rig.matrices(p,(bank/0.15).clamp(-1.0,1.0))));
        // Authoring forward Blender -Y -> glTF +Z. 2x model scale was already
        // used in the compressed preview; this is not surveyed scale/height.
        let rotation=Quat::from_rotation_y(yaw)*Quat::from_rotation_z(bank);
        let mut max_delta=0.0_f32;
        for (i,(world,local)) in self.world.iter_mut().zip(&self.local).enumerate() {
            let base=Vec3::from_array(local.position);
            let norm=Vec3::from_array(local.normal);
            let (p,n)=if let (Some(rig),Some(skin))=(&self.rig,&skin) {rig.deform(skin,i,base,norm)} else {(base,norm)};
            max_delta=max_delta.max(p.distance(base));
            world.position=(position+rotation*(p*2.0)).to_array();
            world.normal=(rotation*n).to_array();
        }
        self.max_deformation_m=max_delta;
        self.mesh.update_dynamic(queue,&self.world);
    }
}

/// Single-draw-call dynamic skinned mesh for the 8-bird lifecycle flock.
/// Reuses M02 LOD1 + 6-joint BirdRig in flight and smoothly folds wings / dips
/// head when grounded for foraging and alert poses.
struct LiveFlockMesh {
    mesh: SceneMesh,
    local: Vec<Vertex>,
    world: Vec<Vertex>,
    rig: Option<crate::glb::BirdRig>,
}

impl LiveFlockMesh {
    fn new(device: &wgpu::Device, (local, rig): (Vec<Vertex>, Option<crate::glb::BirdRig>)) -> Result<Self, &'static str> {
        let total = local.len() * crate::flock_lifecycle::FLOCK_SIZE;
        let mut world = Vec::with_capacity(total);
        for _ in 0..crate::flock_lifecycle::FLOCK_SIZE {
            world.extend_from_slice(&local);
        }
        let mesh = SceneMesh::new_dynamic(device, &world)?;
        Ok(Self { mesh, local, world, rig })
    }

    fn update(&mut self, queue: &wgpu::Queue, birds: &[crate::flock_lifecycle::BirdInstanceState], terrain: &Terrain) {
        let per_bird = self.local.len();
        for (bi, bird) in birds.iter().enumerate() {
            let offset = bi * per_bird;
            if offset + per_bird > self.world.len() { break; }
            let skin = if bird.wing_spread > 0.08 {
                self.rig.as_ref().map(|rig| {
                    rig.matrices(bird.wing_phase, (bird.bank / 0.34).clamp(-1.0, 1.0))
                })
            } else {
                None
            };
            let rot = Quat::from_rotation_y(bird.yaw)
                * Quat::from_rotation_x(-bird.pitch)
                * Quat::from_rotation_z(bird.bank);
            let scale = 1.45_f32;
            let ground_y = terrain.sample_height(bird.position.x, bird.position.z);
            for (i, local) in self.local.iter().enumerate() {
                let base = Vec3::from_array(local.position);
                let norm = Vec3::from_array(local.normal);
                let (mut p, n) = if let (Some(rig), Some(skin)) = (&self.rig, &skin) {
                    let (dp, dn) = rig.deform(skin, i, base, norm);
                    (base.lerp(dp, bird.wing_spread), norm.lerp(dn, bird.wing_spread).normalize_or_zero())
                } else {
                    (base, norm)
                };
                // Fold wings smoothly against torso when grounded/landing.
                let fold = 1.0 - bird.wing_spread;
                if fold > 0.01 && p.x.abs() > 0.11 {
                    let sign = p.x.signum();
                    let span = (p.x.abs() - 0.11).max(0.0);
                    p.x = sign * (0.11 + span * (1.0 - fold * 0.82));
                    p.z -= span * fold * 0.42;
                    p.y += span * fold * 0.08;
                }
                // Head/neck dip for foraging or neck raise for alert.
                if bird.head_dip.abs() > 0.01 && p.z > 0.10 {
                    let neck_t = ((p.z - 0.10) / 0.35).clamp(0.0, 1.0);
                    p.y -= bird.head_dip * neck_t * 0.24;
                    p.z += bird.head_dip.abs() * neck_t * 0.05;
                }
                let lift_y = if bird.grounded { 0.34 } else { 0.0 };
                let wp = bird.position + Vec3::Y * lift_y + rot * (p * scale);
                let dst = &mut self.world[offset + i];
                dst.position = wp.to_array();
                dst.normal = (rot * n).normalize_or_zero().to_array();
                dst.color = local.color;
                dst.aux = if bird.grounded { (wp.y - ground_y).max(0.0) } else { 8.0 };
                dst.uv = local.uv;
            }
        }
        self.mesh.update_dynamic(queue, &self.world);
    }
}

struct LoadedReplay {
    track: Track,
    layout: ReplayLayout,
    mesh: Option<SceneMesh>,
    triangles: usize,
    distance_km: f64,
}

#[wasm_bindgen]
pub async fn start(canvas: HtmlCanvasElement) -> Result<(), JsValue> {
    start_inner(canvas, true).await
}

/// Acceptance start: same scene/camera, but never acquires or presents the
/// surface. Headless SwiftShader destroys the device on first swapchain
/// present (shared-image backing failure); offscreen snapshot_rgba() is the
/// evidence path there. Normal pages use start().
#[wasm_bindgen]
pub async fn start_snapshot(canvas: HtmlCanvasElement) -> Result<(), JsValue> {
    start_inner(canvas, false).await
}

async fn start_inner(canvas: HtmlCanvasElement, present_enabled: bool) -> Result<(), JsValue> {
    console_error_panic_hook::set_once();
    let mut instance_desc = wgpu::InstanceDescriptor::new_without_display_handle();
    instance_desc.backends = wgpu::Backends::BROWSER_WEBGPU;
    let instance = wgpu::Instance::new(instance_desc);
    let surface = instance
        .create_surface(wgpu::SurfaceTarget::Canvas(canvas.clone()))
        .map_err(|e| JsValue::from_str(&format!("create surface: {e}")))?;
    let adapter = instance
        .request_adapter(&wgpu::RequestAdapterOptions {
            power_preference: wgpu::PowerPreference::LowPower,
            compatible_surface: Some(&surface),
            force_fallback_adapter: false,
            apply_limit_buckets: true,
        })
        .await
        .map_err(|e| JsValue::from_str(&format!("request adapter: {e}")))?;
    let info = adapter.get_info();
    let capabilities = surface.get_capabilities(&adapter);
    // Prefer an sRGB surface so the hardware performs the final sRGB encode
    // after ACES tone mapping in the shaders (linear pipeline, item 1).
    let format = capabilities.formats.iter().copied()
        .find(|f| matches!(f, wgpu::TextureFormat::Bgra8UnormSrgb | wgpu::TextureFormat::Rgba8UnormSrgb))
        .or_else(|| capabilities.formats.first().copied())
        .ok_or_else(|| JsValue::from_str("surface has no compatible color format"))?;
    let (device, queue) = adapter
        .request_device(&wgpu::DeviceDescriptor {
            label: Some("tidal-engine-web-device"),
            required_features: wgpu::Features::empty(),
            required_limits: wgpu::Limits::downlevel_webgl2_defaults()
                .using_resolution(adapter.limits()),
            memory_hints: wgpu::MemoryHints::MemoryUsage,
            ..Default::default()
        })
        .await
        .map_err(|e| JsValue::from_str(&format!("request device: {e}")))?;
    device.on_uncaptured_error(std::sync::Arc::new(|e: wgpu::Error| {
        web_sys::console::error_1(&JsValue::from_str(&format!("wgpu uncaptured: {e}")));
    }));
    device.set_device_lost_callback(|reason, msg| {
        web_sys::console::error_1(&JsValue::from_str(&format!("wgpu device lost: {reason:?} {msg}")));
    });
    canvas.set_width(1280);
    canvas.set_height(720);
    let width = canvas.width().max(1);
    let height = canvas.height().max(1);
    let config = wgpu::SurfaceConfiguration {
        usage: wgpu::TextureUsages::RENDER_ATTACHMENT,
        format,
        color_space: wgpu::SurfaceColorSpace::Auto,
        width,
        height,
        present_mode: capabilities.present_modes.iter().copied()
            .find(|m| *m == wgpu::PresentMode::Fifo)
            .or_else(|| capabilities.present_modes.first().copied())
            .ok_or_else(|| JsValue::from_str("surface has no present mode"))?,
        desired_maximum_frame_latency: 2,
        alpha_mode: capabilities.alpha_modes.first().copied()
            .unwrap_or(wgpu::CompositeAlphaMode::Auto),
        view_formats: vec![],
    };
    let state = RenderState::new(&device, &surface, config);
    let mut renderer = SceneRenderer::new(&device, format);

    // ---- Real DEM terrain (raw f32 heights, never modified) ------------------
    let mut terrain = load_real_terrain();
    let (terrain_vertices, terrain_triangles) = build_terrain_mesh(&terrain);
    let terrain_mesh = SceneMesh::new(&device, &terrain_vertices)
        .map_err(|e| JsValue::from_str(&format!("terrain ({} verts): {e}", terrain_vertices.len())))?;

    let (sky_vertices, _) = build_sky_dome();
    let sky_mesh = SceneMesh::new(&device, &sky_vertices)
        .map_err(|e| JsValue::from_str(e))?;

    let (water_vertices, water_triangles) = build_water_mesh(&terrain);
    let water_mesh = if water_vertices.is_empty() {
        None
    } else {
        Some(SceneMesh::new(&device, &water_vertices).map_err(|e| JsValue::from_str(&format!("water ({} verts): {e}", water_vertices.len())))?)
    };

    terrain.bind_surface(terrain_vertices.chunks_exact(3)
        .map(|t| [t[0].position,t[1].position,t[2].position]));
    let (grass_vertices, grass_triangles) = crate::scene::ground::build_grass(&terrain);
    let grass_mesh = if grass_vertices.is_empty() {
        None
    } else {
        Some(SceneMesh::new(&device, &grass_vertices)
            .map_err(|e| JsValue::from_str(&format!("grass ({} verts): {e}", grass_vertices.len())))?)
    };

    // ---- Parallel startup burst: fire PBR atlas, lanes, and M01-M10 fetches concurrently ----
    let pending_atlas = crate::models_m01_m10::start_pbr_atlas_fetch();
    let pending_lanes = crate::lanes::start_lane_fetches();
    let model_bundle = crate::models_m01_m10::load_model_bundle(&terrain).await;
    if let Some(pa) = pending_atlas {
        if let Some((aw, ah, alb, det)) = crate::models_m01_m10::finish_pbr_atlas_fetch(pa).await {
            renderer.upload_pbr_atlas(&device, &queue, aw, ah, &alb, &det);
        }
    }
    let model_flags = model_bundle.flags;
    let model_load_report = model_bundle.load_report;
    let mut model_lods: Vec<ModelLodGpu> = Vec::new();
    for mut p in model_bundle.placements {
        apply_ground_aux(&mut p.lod0, &terrain);
        apply_ground_aux(&mut p.lod1, &terrain);
        if let Ok(m) = ModelLodGpu::upload(&device, p) {
            model_lods.push(m);
        }
    }

    let mut prop_triangles = 0usize;
    let mut prop_meshes = Vec::new();
    for (gi, mut group) in build_props(&terrain, &model_flags).into_iter().enumerate() {
        apply_ground_aux(&mut group, &terrain);
        if group.is_empty() { continue; } // e.g. an optional round-2 group that produced nothing
        prop_triangles += group.len() / 3;
        prop_meshes.push(SceneMesh::new(&device, &group)
            .map_err(|e| JsValue::from_str(&format!("prop group {gi} ({} verts): {e}", group.len())))?);
    }

    // ---- m24 lanes 7-12 (Doubao): Blender rough-model GLBs fetched from ../assets/models ----
    let mut lane_meshes = crate::lanes::finish_lane_meshes(pending_lanes, &terrain).await;
    apply_ground_aux(&mut lane_meshes.day, &terrain);
    apply_ground_aux(&mut lane_meshes.night_props, &terrain);
    let mut lane_night_meshes = Vec::new();
    if !lane_meshes.day.is_empty() {
        prop_triangles += lane_meshes.day.len() / 3;
        prop_meshes.push(SceneMesh::new(&device, &lane_meshes.day)
            .map_err(|e| JsValue::from_str(&format!("lanes.day ({} verts): {e}", lane_meshes.day.len())))?);
    }
    let mut biome_meshes: [Option<SceneMesh>; crate::biome::BiomeId::COUNT] = std::array::from_fn(|_| None);
    for bi in 0..crate::biome::BiomeId::COUNT {
        let biome = crate::biome::BiomeId::from_index(bi as u32);
        let mut mesh = std::mem::take(&mut lane_meshes.biome_day[bi]);
        let mut corridor = crate::scene::corridor_landmarks::build_corridor_landmarks(biome, &terrain);
        let biome_fx = crate::biome::BiomeUniform::for_biome(biome).biome_fx;
        // Finland has only the procedural corridor. Keep its original buffer and draw.
        if mesh.indices.is_empty() {
            if !corridor.is_empty() {
                apply_ground_aux_with_lift(&mut corridor, &terrain, biome_fx);
                biome_meshes[bi] = Some(SceneMesh::new(&device, &corridor)
                    .map_err(|e| JsValue::from_str(e))?);
            }
            continue;
        }
        // Preserve the newer corridor triangles after the exact-attribute indexed props:
        // no extra draw call, no change to primitive order, no second full-region hash pass.
        let first = u32::try_from(mesh.vertices.len()).map_err(|_| JsValue::from_str("biome vertex overflow"))?;
        let added = u32::try_from(corridor.len()).map_err(|_| JsValue::from_str("corridor vertex overflow"))?;
        let end = first.checked_add(added).ok_or_else(|| JsValue::from_str("biome vertex overflow"))?;
        mesh.indices.extend(first..end);
        mesh.vertices.append(&mut corridor);
        apply_ground_aux_with_lift(&mut mesh.vertices, &terrain, biome_fx);
        biome_meshes[bi] = Some(SceneMesh::new_indexed(&device, &mesh.vertices, &mesh.indices)
            .map_err(|e| JsValue::from_str(e))?);
    }
    if !lane_meshes.night_props.is_empty() {
        lane_night_meshes.push(SceneMesh::new(&device, &lane_meshes.night_props)
            .map_err(|e| JsValue::from_str(&format!("lanes.night_props ({} verts): {e}", lane_meshes.night_props.len())))?);
    }
    let lane_dome_mesh = if lane_meshes.night_dome.is_empty() { None } else { Some(SceneMesh::new(&device, &lane_meshes.night_dome).map_err(|e| JsValue::from_str(&format!("lanes.night_dome ({} verts): {e}", lane_meshes.night_dome.len())))?) };
    let lane_mist_mesh = if lane_meshes.mist.is_empty() { None } else { Some(SceneMesh::new(&device, &lane_meshes.mist).map_err(|e| JsValue::from_str(&format!("lanes.mist ({} verts): {e}", lane_meshes.mist.len())))?) };

    // No historic playback until a local Fig1 file explicitly passes validation.
    let total_vertices = sky_mesh.vertex_count()
        + terrain_mesh.vertex_count()
        + water_mesh.as_ref().map_or(0, |m| m.vertex_count())
        + grass_mesh.as_ref().map_or(0, |m| m.vertex_count())
        + prop_meshes.iter().map(|m| m.vertex_count()).sum::<u32>()
        + lane_night_meshes.iter().map(|m| m.vertex_count()).sum::<u32>()
        + lane_dome_mesh.as_ref().map_or(0, |m| m.vertex_count())
        + lane_mist_mesh.as_ref().map_or(0, |m| m.vertex_count())
        + model_lods.iter().map(|m| m.lod0.vertex_count() + m.lod1.vertex_count()).sum::<u32>();

    let ground = terrain.sample_height(0.0, 3.0);
    let engine = Engine {
        _instance: instance,
        surface,
        device,
        queue,
        state,
        renderer,
        sky_mesh,
        terrain_mesh,
        water_mesh,
        grass_mesh,
        prop_meshes,
        biome_meshes,
        active_biome: crate::biome::BiomeId::Finland,
        biome_from: crate::biome::BiomeId::Finland,
        biome_blend_t: 1.0,
        biome_auto_advance: true,
        flyway_lat_deg: crate::biome::BiomeId::Finland.latitude_deg(),
        lane_night_meshes,
        lane_dome_mesh,
        lane_mist_mesh,
        night: 0.0,
        mist_on: false,
        present_enabled,
        occlusion_enabled: true,
        lanes_report: lane_meshes.report,
        model_lods,
        model_load_report,
        model_last_lod0: 0,
        model_last_lod1: 0,
        model_last_tris: 0,
        replay_utc_ms: 0,
        replay: None,
        replay_reverse: false,
        last_replay_frame_utc_ms: None,
        replay_bird: None,
        replay_bird_loading: false,
        replay_bird_visible: false,
        replay_motion_playing: false,
        replay_motion_enabled: true,
        replay_follow: false,
        replay_auto: false,
        follow_cam: FollowCamera::new(FollowCameraConfig { trailing_distance_m: 10.5, side_offset_m: 3.3, height_m: 3.0,
            look_ahead_m: 1.8, damping_seconds: 0.32, ..FollowCameraConfig::default() }),
        follow_pose: None,
        terrain,
        position: Vec3::new(0.0, ground + EYE_HEIGHT_M, 3.0),
        yaw: 0.0,
        pitch: DEFAULT_PITCH_RAD,
        scope: false,
        forward: 0.0,
        strafe: 0.0,
        turn: 0.0,
        soaring_mode: false,
        soaring_alt_m: 22.0,
        fly_vertical: 0.0,
        flyway_cruise: false,
        sun_phase: 0.36,
        flow_speed: DEFAULT_FLOW_SPEED,
        wind_strength: DEFAULT_WIND_STRENGTH,
        last_time: 0.0,
        last_render_time: 0.0,
        frame_count: 0,
        last_surface_status: "Starting",
        info: format!("{} / {:?}", info.name, info.backend),
        terrain_triangles,
        water_triangles,
        grass_triangles,
        prop_triangles,
        total_vertices,
        flock_lifecycle: crate::flock_lifecycle::FlockLifecycle::new(WATER_LEVEL_M, ground),
        live_flock_mesh: None,
        use_real_sky_utc: false,
        sky_utc_ms: 1_412_096_406_000, // 2014-09-30 17:00:06 UTC (3104 start)
        world_origin: crate::world_state::FloatingOrigin::new(
            crate::world_state::GeoCoord { lat_deg: 62.199788, lon_deg: 30.322952 },
            Some(ground as f64),
        ),
        player_role: 0,
        player_stamina: 1.0,
        microclimate: crate::microclimate::Microclimate::new(),
        spatial: crate::spatial_physics::SpatialBody::new(
            Vec3::new(0.0, ground + EYE_HEIGHT_M, 3.0),
            0.0,
            DEFAULT_PITCH_RAD,
        ),
    };
    ENGINE.with(|slot| *slot.borrow_mut() = Some(engine));
    wasm_bindgen_futures::spawn_local(async {
        if let Ok(asset) = crate::models_m01_m10::load_replay_bird_lod1().await {
            ENGINE.with(|slot| {
                if let Some(e) = slot.borrow_mut().as_mut() {
                    e.live_flock_mesh = LiveFlockMesh::new(&e.device, asset).ok();
                }
            });
        }
    });
    install_frame_loop();
    Ok(())
}

#[wasm_bindgen]
pub fn flight_telemetry_json() -> String {
    ENGINE.with(|slot| {
        let binding = slot.borrow();
        let Some(e) = binding.as_ref() else { return "{}".into(); };
        format!(
            "{{\"airspeed_mps\":{:.1},\"agl_m\":{:.1},\"roll_deg\":{:.1},\"in_thermal\":{},\"wading\":{},\"soaring\":{}}}",
            e.spatial.airspeed_mps,
            e.spatial.agl_m,
            e.spatial.roll.to_degrees(),
            e.spatial.in_thermal,
            e.spatial.wading,
            e.soaring_mode,
        )
    })
}

#[wasm_bindgen]
pub fn cycle_weather() -> String {
    ENGINE.with(|slot| {
        if let Some(e) = slot.borrow_mut().as_mut() {
            e.microclimate.cycle_next();
            e.microclimate.to_json()
        } else {
            "{}".into()
        }
    })
}

#[wasm_bindgen]
pub fn weather_json() -> String {
    ENGINE.with(|slot| {
        let binding = slot.borrow();
        binding.as_ref().map(|e| e.microclimate.to_json()).unwrap_or_else(|| "{}".into())
    })
}

/// Switch playable role: 0 = Observer (ground), 1 = White-Fronted Goose, 2 = Rough-Legged Hawk.
#[wasm_bindgen]
pub fn set_player_role(role: u8) {
    ENGINE.with(|slot| {
        if let Some(e) = slot.borrow_mut().as_mut() {
            e.player_role = role.min(2);
            e.player_stamina = 1.0;
            let ground = e.terrain.sample_height(e.position.x, e.position.z).max(WATER_LEVEL_M);
            match e.player_role {
                0 => {
                    e.soaring_mode = false;
                    e.flyway_cruise = false;
                    e.position.y = ground + EYE_HEIGHT_M;
                }
                1 => {
                    e.soaring_mode = true;
                    e.scope = false;
                    e.soaring_alt_m = 18.0;
                    e.position.y = ground + 18.0;
                    if e.pitch > -0.05 { e.pitch = -0.18; }
                }
                _ => {
                    e.soaring_mode = true;
                    e.scope = false;
                    e.soaring_alt_m = 36.0;
                    e.position.y = ground + 36.0;
                    if e.pitch > -0.10 { e.pitch = -0.28; }
                }
            }
        }
    });
}

#[wasm_bindgen]
pub fn ecology_radar_json() -> String {
    ENGINE.with(|slot| {
        let binding = slot.borrow();
        let Some(e) = binding.as_ref() else { return "{}".into(); };
        let role_slug = match e.player_role {
            1 => "goose",
            2 => "hawk",
            _ => "observer",
        };
        e.flock_lifecycle.radar_json(
            [e.position.x, e.position.z],
            e.yaw,
            role_slug,
            e.player_stamina,
        )
    })
}

#[wasm_bindgen]
pub fn flock_lifecycle_json() -> String {
    ENGINE.with(|slot| {
        slot.borrow()
            .as_ref()
            .map(|e| e.flock_lifecycle.snapshot_json())
            .unwrap_or_else(|| "{}".into())
    })
}

#[wasm_bindgen]
pub fn flock_disturb() {
    ENGINE.with(|slot| {
        if let Some(e) = slot.borrow_mut().as_mut() {
            e.flock_lifecycle.trigger_disturbance([e.position.x, e.position.z]);
        }
    });
}

#[wasm_bindgen]
pub fn flock_next_phase() -> String {
    ENGINE.with(|slot| {
        if let Some(e) = slot.borrow_mut().as_mut() {
            let terrain = &e.terrain;
            e.flock_lifecycle.advance_phase(|x, z| terrain.sample_height(x, z));
            e.flock_lifecycle.snapshot_json()
        } else {
            "{}".into()
        }
    })
}

#[wasm_bindgen]
pub fn backend_name() -> String {
    ENGINE.with(|slot| slot.borrow().as_ref().map(|e| e.info.clone()).unwrap_or_else(|| "wgpu / starting".into()))
}

#[wasm_bindgen]
pub fn set_input(forward: f32, strafe: f32, turn: f32) {
    ENGINE.with(|slot| if let Some(e) = slot.borrow_mut().as_mut() {
        e.forward = forward.clamp(-1.0, 1.0);
        e.strafe = strafe.clamp(-1.0, 1.0);
        e.turn = turn.clamp(-1.0, 1.0);
    });
}

#[wasm_bindgen]
pub fn set_fly_vertical(v: f32) {
    ENGINE.with(|slot| if let Some(e) = slot.borrow_mut().as_mut() {
        e.fly_vertical = v.clamp(-1.0, 1.0);
    });
}

#[wasm_bindgen]
pub fn set_soaring_mode(on: bool) {
    ENGINE.with(|slot| if let Some(e) = slot.borrow_mut().as_mut() {
        e.soaring_mode = on;
        if !on {
            e.flyway_cruise = false;
            let ground = e.terrain.sample_height(e.position.x, e.position.z);
            e.position.y = ground + EYE_HEIGHT_M;
        } else {
            e.soaring_alt_m = e.soaring_alt_m.clamp(8.0, 120.0);
            let ground = e.terrain.sample_height(e.position.x, e.position.z);
            e.position.y = ground + e.soaring_alt_m;
            if e.pitch > -0.10 { e.pitch = -0.22; }
        }
    });
}

#[wasm_bindgen]
pub fn set_flyway_cruise(on: bool) {
    ENGINE.with(|slot| if let Some(e) = slot.borrow_mut().as_mut() {
        e.flyway_cruise = on;
        if on {
            e.soaring_mode = true;
            if e.soaring_alt_m < 18.0 { e.soaring_alt_m = 26.0; }
            e.pitch = -0.24;
        }
    });
}

#[wasm_bindgen]
pub fn set_resolution(width: u32, height: u32) {
    if let Some(canvas) = web_sys::window().and_then(|w| w.document()).and_then(|d| d.get_element_by_id("scene")).and_then(|e| e.dyn_into::<HtmlCanvasElement>().ok()) {
        canvas.set_width(width.clamp(320, 2560));
        canvas.set_height(height.clamp(240, 1440));
    }
}

// 望远镜只改变视角，保留相机位置和轨迹时钟。
#[wasm_bindgen]
pub fn set_scope(on: bool) {
    ENGINE.with(|slot| if let Some(e) = slot.borrow_mut().as_mut() {
        e.scope = on;
    });
}

#[wasm_bindgen]
pub fn reset_view() {
    ENGINE.with(|slot| if let Some(e) = slot.borrow_mut().as_mut() {
        e.soaring_mode = false; e.flyway_cruise = false; e.soaring_alt_m = 22.0; e.position = Vec3::new(0.0, e.terrain.sample_height(0.0, 3.0) + EYE_HEIGHT_M, 3.0);
        e.yaw = 0.0;
        e.pitch = DEFAULT_PITCH_RAD;
        e.forward = 0.0;
        e.strafe = 0.0;
        e.turn = 0.0;
        e.follow_pose = None;
        e.replay_follow = false;
        e.replay_auto = false;
        e.replay_motion_playing = false;
    });
}

#[wasm_bindgen]
pub fn set_sun_phase(phase: f32) {
    ENGINE.with(|slot| if let Some(e) = slot.borrow_mut().as_mut() {
        e.use_real_sky_utc = false;
        e.sun_phase = phase.clamp(0.0, 1.0);
    });
}

/// Enable real NOAA solar position & lighting driven by UTC milliseconds + current latitude/longitude.
#[wasm_bindgen]
pub fn set_sky_utc_ms(utc_ms: f64) {
    if !utc_ms.is_finite() { return; }
    ENGINE.with(|slot| if let Some(e) = slot.borrow_mut().as_mut() {
        e.use_real_sky_utc = true;
        e.sky_utc_ms = utc_ms.round() as i64;
    });
}

/// Single-writer V1 WorldState JSON snapshot (unknown values stay null, never fabricated).
#[wasm_bindgen]
pub fn world_state_json() -> String {
    ENGINE.with(|slot| {
        let binding = slot.borrow();
        let Some(e) = binding.as_ref() else { return "{}".into(); };
        let (utc_ms, geo, ellip_h) = if e.replay_follow {
            if let Some(r) = &e.replay {
                match r.track.sample(e.replay_utc_ms) {
                    crate::replay::ReplaySample::Observed(f) => (
                        e.replay_utc_ms,
                        crate::world_state::GeoCoord { lat_deg: f.lat_deg, lon_deg: f.lon_deg },
                        f.height_m,
                    ),
                    crate::replay::ReplaySample::Estimated { lat_deg, lon_deg, height_m, .. } => (
                        e.replay_utc_ms,
                        crate::world_state::GeoCoord { lat_deg, lon_deg },
                        height_m,
                    ),
                    crate::replay::ReplaySample::NoData { .. } => (e.replay_utc_ms, e.world_origin.anchor, None),
                }
            } else {
                (e.sky_utc_ms, e.world_origin.anchor, None)
            }
        } else {
            (
                e.sky_utc_ms,
                crate::world_state::GeoCoord {
                    lat_deg: e.flyway_lat_deg as f64,
                    lon_deg: 30.322952,
                },
                None,
            )
        };
        let sun = crate::sky_lighting::lighting_snapshot(geo.lat_deg, geo.lon_deg, utc_ms).map(|l| {
            crate::world_state::SunState {
                direction_local: l.direction_local,
                elevation_rad: l.elevation_rad,
                azimuth_rad: l.azimuth_rad,
                is_night: l.is_night,
            }
        });
        let ws = crate::world_state::WorldState {
            schema_version: 1,
            frame_seq: e.frame_count,
            utc_ms,
            subject_id: if e.replay_follow { "3104" } else { "observer" },
            subject: crate::world_state::BodyState {
                geo,
                height: crate::world_state::HeightSample {
                    ellipsoidal_m: ellip_h,
                    orthometric_m: None,
                    agl_m: None,
                },
                velocity_local_mps: None,
            },
            camera_geo: geo,
            camera_yaw_rad: e.yaw as f64,
            camera_pitch_rad: e.pitch as f64,
            camera_velocity_local_mps: None,
            sun,
            env: crate::world_state::EnvironmentState::default(),
            origin: e.world_origin,
            motion: crate::world_state::MotionState {
                phase: e.replay_bird.as_ref().map(|b| b.phase as f64),
                utc_ms: e.replay_follow.then_some(e.replay_utc_ms),
                bird_pos_local: e.follow_pose.map(|p| [p.target.x as f64, p.target.y as f64, p.target.z as f64]),
            },
        };
        ws.to_json()
    })
}

#[wasm_bindgen]
pub fn set_biome(index: u32) {
    let target = crate::biome::BiomeId::from_index(index);
    ENGINE.with(|slot| if let Some(e) = slot.borrow_mut().as_mut() {
        if e.active_biome != target || !e.biome_auto_advance {
            e.biome_from = e.active_biome;
            e.active_biome = target;
            e.biome_blend_t = 0.0;
            e.biome_auto_advance = true;
            e.flyway_lat_deg = target.latitude_deg();
        }
    });
}

#[wasm_bindgen]
pub fn set_biome_by_name(name: &str) -> bool {
    if let Some(target) = crate::biome::BiomeId::from_slug(name) {
        set_biome(target.index() as u32);
        true
    } else {
        false
    }
}

#[wasm_bindgen]
pub fn set_biome_blend(a: u32, b: u32, t: f32) {
    ENGINE.with(|slot| if let Some(e) = slot.borrow_mut().as_mut() {
        e.biome_from = crate::biome::BiomeId::from_index(a);
        e.active_biome = crate::biome::BiomeId::from_index(b);
        e.biome_blend_t = t.clamp(0.0, 1.0);
        e.biome_auto_advance = false;
    });
}

/// Continuously morph terrain, water, sky, grass, atmosphere, and ecological props
/// along the Afro-Palearctic flyway latitude (`70.0°N → 15.0°N`).
#[wasm_bindgen]
pub fn set_flyway_latitude(lat_deg: f32) -> String {
    let lat = lat_deg.clamp(14.0, 72.0);
    let (north, south, t, _) = crate::biome::BiomeUniform::from_latitude_deg(lat as f64);
    ENGINE.with(|slot| if let Some(e) = slot.borrow_mut().as_mut() {
        e.biome_from = north;
        e.active_biome = south;
        e.biome_blend_t = t;
        e.biome_auto_advance = false;
        e.flyway_lat_deg = lat;
    });
    let dom = if t < 0.5 { north } else { south };
    format!(
        "{{\"lat_deg\":{:.2},\"north_id\":{},\"south_id\":{},\"north_zh\":\"{}\",\"south_zh\":\"{}\",\"dominant_id\":{},\"blend_t\":{:.3}}}",
        lat, north.index(), south.index(), north.label_zh(), south.label_zh(), dom.index(), t
    )
}

#[wasm_bindgen]
pub fn active_biome_json() -> String {
    ENGINE.with(|slot| {
        if let Some(e) = slot.borrow().as_ref() {
            let b = if e.biome_auto_advance || e.biome_blend_t >= 0.5 { e.active_biome } else { e.biome_from };
            format!(
                "{{\"id\":{},\"slug\":\"{}\",\"label_zh\":\"{}\",\"label_en\":\"{}\",\"coord\":\"{}\",\"lat_deg\":{:.2},\"blend_t\":{:.3}}}",
                b.index(), b.slug(), b.label_zh(), b.label_en(), b.coord_label(), e.flyway_lat_deg, e.biome_blend_t
            )
        } else {
            "{}".into()
        }
    })
}

#[wasm_bindgen]
pub fn set_replay_follow(on: bool) {
    ENGINE.with(|slot| if let Some(e) = slot.borrow_mut().as_mut() {
        let on = on && e.replay.is_some();
        if on != e.replay_follow {
            e.follow_cam.reset();
            e.follow_pose = None;
            e.last_replay_frame_utc_ms = None;
            e.replay_follow = on;
            if !on { e.replay_motion_playing = false; }
            if on {
                e.forward = 0.0;
                e.strafe = 0.0;
                e.turn = 0.0;
            }
        }
    });
}

/// Load from a browser-local file only. No network, cache, log or disk export.
#[wasm_bindgen]
pub fn set_replay_track_json(payload: &str) -> Result<(), JsValue> {
    let track = Track::from_local_fig1_json(payload).map_err(JsValue::from_str)?;
    let load_bird = ENGINE.with(|slot| {
        let mut slot = slot.borrow_mut();
        let e = slot.as_mut().ok_or_else(|| JsValue::from_str("renderer is not ready"))?;
        let anchor_y = e.terrain.source_height(REPLAY_ANCHOR_XZ[0], REPLAY_ANCHOR_XZ[1]) + REPLAY_Y_OFFSET_M;
        let layout = ReplayLayout::new(&track, REPLAY_SPAN_M, anchor_y, REPLAY_ANCHOR_XZ);
        let (vertices, triangles) = build_replay_scene(&track, &layout);
        let mesh = if vertices.is_empty() { None } else {
            Some(SceneMesh::new(&e.device, &vertices)
                .map_err(|_| JsValue::from_str("could not prepare replay geometry"))?)
        };
        let distance_km = track.distance_km();
        e.replay_utc_ms = track.start_utc_ms();
        e.replay = Some(LoadedReplay { track, layout, mesh, triangles, distance_km });
        e.replay_reverse = false;
        e.replay_auto = false;
        e.last_replay_frame_utc_ms = None;
        e.follow_cam.reset();
        e.follow_pose = None;
        e.replay_bird_visible = false;
        e.replay_motion_playing = false;
        let load_bird = e.replay_bird.is_none() && !e.replay_bird_loading;
        if load_bird { e.replay_bird_loading = true; }
        Ok::<_, JsValue>(load_bird)
    })?;
    if load_bird {
        wasm_bindgen_futures::spawn_local(async {
            let asset = crate::models_m01_m10::load_replay_bird_lod1().await;
            ENGINE.with(|slot| if let Some(e) = slot.borrow_mut().as_mut() {
                e.replay_bird_loading = false;
                if e.replay.is_some() {
                    e.replay_bird = asset.ok().and_then(|v| ReplayBird::new(&e.device, v).ok());
                }
            });
        });
    }
    Ok(())
}

#[wasm_bindgen]
pub fn clear_replay_track() {
    reset_view();
    ENGINE.with(|slot| if let Some(e) = slot.borrow_mut().as_mut() {
        e.replay = None;
        e.replay_bird = None;
        e.replay_bird_visible = false;
        e.replay_utc_ms = 0;
        e.replay_reverse = false;
        e.last_replay_frame_utc_ms = None;
        e.follow_cam.reset();
    });
}

fn set_replay_clock(utc_ms: f64, seek: bool) {
    ENGINE.with(|slot| if let Some(e) = slot.borrow_mut().as_mut() {
        if let Some(replay) = &e.replay {
            if !utc_ms.is_finite() { return; }
            e.replay_utc_ms = (utc_ms.round() as i64)
                .clamp(replay.track.start_utc_ms(), replay.track.end_utc_ms());
            e.replay_auto = false;
            if seek { e.last_replay_frame_utc_ms = None; }
        }
    });
}

/// Wall-clock progression only; use seek_replay_time for user scrubs.
#[wasm_bindgen]
pub fn set_replay_time(utc_ms: f64) { set_replay_clock(utc_ms, false); }

#[wasm_bindgen]
pub fn seek_replay_time(utc_ms: f64) { set_replay_clock(utc_ms, true); }

#[wasm_bindgen]
pub fn set_replay_direction(reverse: bool) {
    ENGINE.with(|slot| if let Some(e) = slot.borrow_mut().as_mut() {
        // Rewinding is a clock operation; neither the bird nor camera should
        // abruptly turn their forward axis around as the user toggles it.
        e.replay_reverse = reverse;
    });
}

/// Visual animation uses the active rendered wall clock, never the GPS rate.
#[wasm_bindgen]
pub fn set_replay_motion_playing(playing: bool) {
    ENGINE.with(|slot| if let Some(e) = slot.borrow_mut().as_mut() {
        e.replay_motion_playing = playing && e.replay.is_some() && e.replay_follow;
    });
}

/// A/B gate: false keeps the previous rigid bind-pose bird on the same camera.
#[wasm_bindgen]
pub fn set_replay_motion_enabled(enabled: bool) {
    ENGINE.with(|slot| if let Some(e) = slot.borrow_mut().as_mut() {
        e.replay_motion_enabled = enabled;
    });
}

/// Optional engine-only 60x playback; web timeline remains the sole clock
/// when calling set_replay_time or seek_replay_time.
#[wasm_bindgen]
pub fn set_replay_auto(on: bool) {
    ENGINE.with(|slot| if let Some(e) = slot.borrow_mut().as_mut() {
        e.replay_auto = on && e.replay.is_some();
    });
}

type ReplayReadout = (&'static str, Option<f64>, Option<f64>, Option<f64>);

fn replay_readout(sample: Option<ReplaySample>) -> ReplayReadout {
    match sample {
        Some(ReplaySample::Observed(f)) => ("observed", Some(f.lat_deg), Some(f.lon_deg), f.height_m),
        Some(ReplaySample::Estimated { lat_deg, lon_deg, .. }) => ("estimated", Some(lat_deg), Some(lon_deg), None),
        Some(ReplaySample::NoData { .. }) => ("nodata", None, None, None),
        None => ("unavailable", None, None, None),
    }
}

#[wasm_bindgen]
pub fn replay_snapshot_json() -> String {
    ENGINE.with(|slot| {
        let slot = slot.borrow();
        let Some(e) = slot.as_ref() else {
            return r#"{"loaded":false,"state":"unavailable"}"#.into();
        };
        let Some(r) = e.replay.as_ref() else {
            return r#"{"loaded":false,"state":"unavailable"}"#.into();
        };
        let (state, lat, lon, height) = replay_readout(Some(r.track.sample(e.replay_utc_ms)));
        serde_json::json!({
            "loaded": true, "utc_ms": e.replay_utc_ms, "state": state,
            "lat": lat, "lon": lon, "height_m": height,
            "fixes": r.track.fixes().len(), "distance_km": r.distance_km,
            "start_utc_ms": r.track.start_utc_ms(), "end_utc_ms": r.track.end_utc_ms(),
            "following": e.replay_follow,
            "bird_mesh_ready": e.replay_bird.is_some(),
            "bird_mesh_loading": e.replay_bird_loading,
            "bird_visible": e.replay_follow && e.replay_bird_visible && state != "nodata",
            "bird_triangles": e.replay_bird.as_ref().map_or(0, |bird| bird.mesh.vertex_count() / 3),
            "motion_enabled": e.replay_motion_enabled,
            "motion_playing": (e.replay_motion_playing || e.replay_auto) && e.replay_follow && state != "nodata",
            "motion_ready": e.replay_bird.as_ref().is_some_and(|bird|bird.rig.is_some()),
            "motion_phase": e.replay_bird.as_ref().map(|bird|bird.phase),
            "motion_max_vertex_delta_m": e.replay_bird.as_ref().map(|bird|bird.max_deformation_m),
            "bird_heading_rad": e.replay_bird.as_ref().and_then(|bird|bird.yaw),
            "bird_bank_rad": e.replay_bird.as_ref().and_then(|bird|bird.last_transform.map(|key|key.2)),
        }).to_string()
    })
}

/// Debug/evidence helper: set walk camera yaw & pitch in radians.
#[wasm_bindgen]
pub fn set_look(yaw: f32, pitch: f32) {
    ENGINE.with(|slot| if let Some(e) = slot.borrow_mut().as_mut() {
        e.follow_pose = None;
        e.replay_follow = false;
        e.yaw = yaw;
        e.pitch = pitch.clamp(-1.4, 1.4);
    });
}

/// Debug/evidence helper: teleport the walk camera to world (x, z) at eye height.
#[wasm_bindgen]
pub fn set_camera(x: f32, z: f32) {
    ENGINE.with(|slot| if let Some(e) = slot.borrow_mut().as_mut() {
        let cx = x.clamp(-TILE_HALF_M + 1.0, TILE_HALF_M - 1.0);
        let cz = z.clamp(-TILE_HALF_M + 1.0, TILE_HALF_M - 1.0);
        e.follow_pose = None;
        e.replay_follow = false;
        e.position = Vec3::new(cx, e.terrain.sample_height(cx, cz) + EYE_HEIGHT_M, cz);
    });
}

/// Low-preset degrade switch (visual switches, not quality claims):
/// low=true freezes grass wind sway and lake ripple advection; low=false restores.
#[wasm_bindgen]
pub fn set_quality(low: bool) {
    ENGINE.with(|slot| if let Some(e) = slot.borrow_mut().as_mut() {
        e.flow_speed = if low { 0.0 } else { DEFAULT_FLOW_SPEED };
        e.wind_strength = if low { 0.0 } else { DEFAULT_WIND_STRENGTH };
    });
}

#[wasm_bindgen]
pub fn set_night(on: bool) {
    ENGINE.with(|slot| if let Some(e) = slot.borrow_mut().as_mut() { e.night = if on { 1.0 } else { 0.0 }; });
}

#[wasm_bindgen]
pub fn set_mist(on: bool) {
    ENGINE.with(|slot| if let Some(e) = slot.borrow_mut().as_mut() { e.mist_on = on; });
}

/// G key: toggle sun shadows + ground-contact occlusion together.
#[wasm_bindgen]
pub fn set_occlusion(on: bool) {
    ENGINE.with(|slot| if let Some(e) = slot.borrow_mut().as_mut() { e.occlusion_enabled = on; });
}

/// m24 lanes 7-12 load report (JSON): placements, per-lane triangles, fetched models, errors.
#[wasm_bindgen]
pub fn lanes_report() -> String {
    ENGINE.with(|slot| slot.borrow().as_ref().map(|e| e.lanes_report.clone()).unwrap_or_else(|| "{}".into()))
}

/// m25: M01-M10 load / LOD report (JSON): per-item placements, triangles, active
/// LOD counts at the current camera, load errors, and the M02 static-pose note.
#[wasm_bindgen]
pub fn models_report() -> String {
    ENGINE.with(|slot| slot.borrow().as_ref().map(|e| {
        let mut per = Vec::new();
        for item in ["M01", "M02", "M03", "M04", "M05", "M06", "M07", "M08", "M09", "M10"] {
            let list: Vec<&ModelLodGpu> = e.model_lods.iter().filter(|m| m.item == item).collect();
            if list.is_empty() { continue; }
            let mut l0 = 0usize;
            let mut l1 = 0usize;
            let mut act0 = 0usize;
            let mut act1 = 0usize;
            for m in &list {
                l0 += m.lod0_tris;
                l1 += m.lod1_tris;
                if m.choose(e.position).1 { act1 += 1; } else { act0 += 1; }
            }
            let c = list[0].center;
            per.push(format!(
                "\"{}\":{{\"placements\":{},\"lod0_tris_sum\":{},\"lod1_tris_sum\":{},\"active_lod0\":{},\"active_lod1\":{},\"threshold_m\":{:.1},\"first_center\":[{:.2},{:.2},{:.2}]}}",
                item, list.len(), l0, l1, act0, act1, list[0].lod_threshold_m(), c.x, c.y, c.z
            ));
        }
        let lod0_all: usize = e.model_lods.iter().map(|m| m.lod0_tris).sum();
        let lod1_all: usize = e.model_lods.iter().map(|m| m.lod1_tris).sum();
        format!(
            "{{\"static_anim_note\":\"M02 static bind pose only; Flap/Glide/Turn skinned animations NOT connected\",\"placements\":{},\"active_lod0\":{},\"active_lod1\":{},\"active_tris\":{},\"lod0_tris_all\":{},\"lod1_tris_all\":{},\"per_item\":{{{}}},\"load\":{}}}",
            e.model_lods.len(), e.model_last_lod0, e.model_last_lod1, e.model_last_tris,
            lod0_all, lod1_all, per.join(","), e.model_load_report
        )
    }).unwrap_or_else(|| "{}".into()))
}


/// Acceptance snapshot: render the current scene offscreen (same size/format
/// as the surface) and return tightly packed RGBA8 bytes, row-major top-down.
/// Headless WebGPU canvas capture returns blank, so evidence screenshots use
/// this readback instead. Does not alter the presented frame.
#[wasm_bindgen]
pub async fn snapshot_rgba() -> Result<Vec<u8>, JsValue> {
    let (buffer, _texture, scope, queue, width, height, padded_row, bgra, fmt_dbg) = ENGINE.with(|slot| {
        let mut slot = slot.borrow_mut();
        let e = slot.as_mut().ok_or_else(|| JsValue::from_str("engine not started"))?;
        let width = e.state.config().width.max(1);
        let height = e.state.config().height.max(1);
        let format = e.state.config().format;
        let texture = e.device.create_texture(&wgpu::TextureDescriptor {
            label: Some("tidal-snapshot"),
            size: wgpu::Extent3d { width, height, depth_or_array_layers: 1 },
            mip_level_count: 1,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format,
            usage: wgpu::TextureUsages::RENDER_ATTACHMENT | wgpu::TextureUsages::COPY_SRC,
            texture_binding_view_dimension: None,
            view_formats: &[],
        });
        let view = texture.create_view(&wgpu::TextureViewDescriptor::default());
        let scope = e.device.push_error_scope(wgpu::ErrorFilter::Validation);
        let time_s = e.last_render_time / 1000.0;
        e.render_to(&view, time_s);
        let padded_row = (width * 4).div_ceil(256) * 256;
        let buffer = e.device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("tidal-snapshot-readback"),
            size: (padded_row * height) as u64,
            usage: wgpu::BufferUsages::COPY_DST | wgpu::BufferUsages::MAP_READ,
            mapped_at_creation: false,
        });
        let mut encoder = e.device.create_command_encoder(&wgpu::CommandEncoderDescriptor { label: Some("tidal-snapshot-copy") });
        encoder.copy_texture_to_buffer(
            wgpu::TexelCopyTextureInfo { texture: &texture, mip_level: 0, origin: wgpu::Origin3d::ZERO, aspect: wgpu::TextureAspect::All },
            wgpu::TexelCopyBufferInfo { buffer: &buffer, layout: wgpu::TexelCopyBufferLayout { offset: 0, bytes_per_row: Some(padded_row), rows_per_image: Some(height) } },
            wgpu::Extent3d { width, height, depth_or_array_layers: 1 },
        );
        e.queue.submit(Some(encoder.finish()));
        let bgra = matches!(format, wgpu::TextureFormat::Bgra8Unorm | wgpu::TextureFormat::Bgra8UnormSrgb);
        Ok::<_, JsValue>((buffer, texture, scope, e.queue.clone(), width, height, padded_row, bgra, format!("{format:?}")))
    })?;
    if let Some(err) = scope.pop().await {
        return Err(JsValue::from_str(&format!("snapshot validation: {err}")));
    }
    let done = js_sys::Promise::new(&mut |resolve, _reject| {
        let resolve = resolve.clone();
        queue.on_submitted_work_done(move || {
            let _ = resolve.call0(&JsValue::NULL);
        });
    });
    let _ = wasm_bindgen_futures::JsFuture::from(done).await;
    let slice = buffer.slice(..);
    let promise = js_sys::Promise::new(&mut |resolve, _reject| {
        let resolve = resolve.clone();
        slice.map_async(wgpu::MapMode::Read, move |result| {
            let msg = match result { Ok(()) => "ok".to_string(), Err(e) => format!("{e:?}") };
            let _ = resolve.call1(&JsValue::NULL, &JsValue::from_str(&msg));
        });
    });
    let ok = wasm_bindgen_futures::JsFuture::from(promise).await?;
    if ok.as_string().as_deref() != Some("ok") {
        return Err(JsValue::from_str(&format!("snapshot map failed: {:?} fmt={fmt_dbg} {width}x{height} row={padded_row}", ok.as_string())));
    }
    let data = slice.get_mapped_range().map_err(|e| JsValue::from_str(&format!("snapshot range: {e:?}")))?;
    let mut out = Vec::with_capacity((width * height * 4) as usize);
    for row in 0..height {
        let start = (row * padded_row) as usize;
        let line = &data[start..start + (width * 4) as usize];
        if bgra {
            for px in line.chunks_exact(4) { out.extend_from_slice(&[px[2], px[1], px[0], px[3]]); }
        } else {
            out.extend_from_slice(line);
        }
    }
    drop(data);
    buffer.unmap();
    Ok(out)
}

#[wasm_bindgen]
pub fn metrics_json() -> String {
    ENGINE.with(|slot| slot.borrow().as_ref().map(|e| {
        let (state, _, _, height) = replay_readout(e.replay.as_ref().map(|r| r.track.sample(e.replay_utc_ms)));
        let alt = match height {
            Some(v) => format!("{v:.1}"),
            None => "null".to_string(),
        };
        format!(
            "{{\"backend\":\"{}\",\"status\":\"{}\",\"width\":{},\"height\":{},\"vertices\":{},\"frames\":{},\"x\":{:.3},\"y\":{:.3},\"z\":{:.3},\"yaw\":{:.4},\"pitch\":{:.4},\"sun_phase\":{:.3},\"exposure\":{:.2},\"water_level\":{:.2},\"flow_speed\":{:.2},\"wind_strength\":{:.2},\"terrain_triangles\":{},\"water_triangles\":{},\"grass_triangles\":{},\"prop_triangles\":{},\"replay_triangles\":{},\"replay_loaded\":{},\"replay_follow\":{},\"replay_auto\":{},\"replay_utc_ms\":{},\"replay_state\":\"{}\",\"replay_altitude_m\":{},\"replay_fixes\":{},\"replay_span_m\":{:.1},\"replay_y_offset_m\":{:.1},\"dem_samples\":{},\"dem_min_m\":78.78125,\"dem_max_m\":161.1953125,\"model_placements\":{},\"model_triangles\":{},\"model_lod0_active\":{},\"model_lod1_active\":{},\"prop_triangles_total\":{}}}",
            e.info.replace('"', "\\\""), e.last_surface_status, e.state.config().width, e.state.config().height,
            e.total_vertices + e.replay.as_ref().and_then(|r| r.mesh.as_ref()).map_or(0, |m| m.vertex_count()), e.frame_count, e.position.x, e.position.y, e.position.z,
            e.yaw, e.pitch, e.sun_phase, 1.0, WATER_LEVEL_M, e.flow_speed, e.wind_strength,
            e.terrain_triangles, e.water_triangles, e.grass_triangles, e.prop_triangles, e.replay.as_ref().map_or(0, |r| r.triangles),
            e.replay.is_some(), e.replay_follow, e.replay_auto, e.replay_utc_ms, state, alt, e.replay.as_ref().map_or(0, |r| r.track.fixes().len()),
            REPLAY_SPAN_M, REPLAY_Y_OFFSET_M, DEM_SIDE * DEM_SIDE,
            e.model_lods.len(), e.model_last_tris, e.model_last_lod0, e.model_last_lod1,
            e.prop_triangles + e.model_last_tris
        )
    }).unwrap_or_else(|| "{}".into()))
}

fn install_frame_loop() {
    let callback = Closure::wrap(Box::new(move |now: f64| {
        // 伴飞覆盖观测站时，保留场景并暂停绘制。
        let covered = web_sys::window()
            .and_then(|w| w.document())
            .and_then(|d| d.get_element_by_id("journey"))
            .is_some_and(|dialog| dialog.has_attribute("open"));
        ENGINE.with(|slot| if let Some(engine) = slot.borrow_mut().as_mut() {
            if covered { engine.last_time = 0.0; } else { engine.frame(now); }
        });
        schedule_frame();
    }) as Box<dyn FnMut(f64)>);
    RAF.with(|slot| *slot.borrow_mut() = Some(callback));
    schedule_frame();
}

fn schedule_frame() {
    if let Some(window) = web_sys::window() {
        RAF.with(|slot| if let Some(callback) = slot.borrow().as_ref() {
            let _ = window.request_animation_frame(callback.as_ref().unchecked_ref());
        });
    }
}

impl Engine {
    fn frame(&mut self, now: f64) {
        let dt = if self.last_time == 0.0 { 0.0 } else { ((now - self.last_time) / 1000.0).clamp(0.0, 0.25) as f32 };
        self.last_time = now;
        // Render every animation frame (no artificial FPS cap; R1 M-3): a fixed
        // cap would make the 720p FPS reading equal to the cap, not GPU headroom.
        let frame_dt = ((now - self.last_render_time) / 1000.0).clamp(0.0, 0.25) as f32;
        self.last_render_time = now;

        self.replay_bird_visible = false;
        if let (true, Some(r)) = (self.replay_follow, self.replay.as_ref()) {
            if self.replay_auto {
                let step = (frame_dt.max(dt) * 60_000.0) as i64;
                self.replay_utc_ms += if self.replay_reverse { -step } else { step };
                if self.replay_utc_ms > r.track.end_utc_ms() {
                    self.replay_utc_ms = r.track.start_utc_ms();
                    self.last_replay_frame_utc_ms = None;
                } else if self.replay_utc_ms < r.track.start_utc_ms() {
                    self.replay_utc_ms = r.track.end_utc_ms();
                    self.last_replay_frame_utc_ms = None;
                }
            }
            let t = self.replay_utc_ms;
            let (_, lat, lon, _) = replay_readout(Some(r.track.sample(t)));
            if let (Some(lat), Some(lon)) = (lat, lon) {
                let bird = r.layout.scene_pos(lat, lon);
                let heading = r.track.heading_fix_pair(t, false).map(|(a, b)|
                    r.layout.scene_pos(b.lat_deg, b.lon_deg) - r.layout.scene_pos(a.lat_deg, a.lon_deg));
                let moving=self.replay_motion_playing || self.replay_auto;
                let snap=self.last_replay_frame_utc_ms.is_none_or(|prev|r.track.crosses_gap(prev,t));
                // Seeks and re-entry after a gap update transforms but do not
                // consume a wingbeat step. Hidden tab deltas are bounded.
                let active_dt=if moving && !snap {dt} else {0.0};
                if let Some(actor) = self.replay_bird.as_mut() {
                    actor.place(&self.queue,bird,heading,active_dt,snap,self.replay_motion_enabled);
                    self.replay_bird_visible = true;
                }
                // Keep world +Y as the camera's up; bird roll never tilts view.
                let pose = self.follow_cam.update_route_pose(bird, heading, snap, active_dt);
                self.position = pose.position;
                let d = (pose.target - pose.position).normalize_or_zero();
                self.yaw = (-d.x).atan2(-d.z);
                self.pitch = d.y.clamp(-1.0, 1.0).asin();
                self.follow_pose = Some(pose);
                self.last_replay_frame_utc_ms = Some(t);
            } else {
                // Missing interval: hold the last rendered pose, clear all
                // damping history and never synthesize a bird position.
                self.last_replay_frame_utc_ms = None;
                self.follow_cam.reset();
            }
        } else {
            if self.soaring_mode && self.flyway_cruise {
                // Auto-glide latitude smoothly north-to-south across all 8 biomes (69.1°N -> 15.2°N)
                let mut next_lat = self.flyway_lat_deg - dt * 1.35;
                if next_lat < 15.2 { next_lat = 69.08; }
                let (north, south, t, _) = crate::biome::BiomeUniform::from_latitude_deg(next_lat as f64);
                self.biome_from = north;
                self.active_biome = south;
                self.biome_blend_t = t;
                self.biome_auto_advance = false;
                self.flyway_lat_deg = next_lat;
            }
            // Keep spatial body synced with external look/teleport/role setters
            self.spatial.position = self.position;
            self.spatial.yaw = self.yaw;
            self.spatial.pitch = self.pitch;
            self.spatial.soaring_alt_m = self.soaring_alt_m;
            let barn_obstacles = [
                crate::spatial_physics::StructureBox { cx: 17.0, cz: -62.0, half_x: 7.4, half_z: 3.2, top_y: 92.0 },
                crate::spatial_physics::StructureBox { cx: -24.0, cz: -39.5, half_x: 2.2, half_z: 2.0, top_y: 88.0 },
                crate::spatial_physics::StructureBox { cx: -33.0, cz: -51.0, half_x: 2.4, half_z: 2.4, top_y: 94.0 },
            ];
            let inp = crate::spatial_physics::SpatialInput {
                forward: self.forward,
                strafe: self.strafe,
                turn: self.turn,
                vertical: self.fly_vertical,
                wind_xz: WIND_DIR,
                wind_strength: self.wind_strength,
                role: self.player_role,
                soaring: self.soaring_mode,
                flyway_cruise: self.flyway_cruise,
                water_level_m: WATER_LEVEL_M,
                eye_height_m: EYE_HEIGHT_M,
                world_half_m: TILE_HALF_M,
            };
            let terrain = &self.terrain;
            let active_biome_fx = crate::biome::BiomeUniform::lerp(
                crate::biome::BiomeUniform::for_biome(self.biome_from),
                crate::biome::BiomeUniform::for_biome(self.active_biome),
                self.biome_blend_t,
            ).biome_fx;
            self.spatial.step(dt, inp, &barn_obstacles, |x, z| {
                let base_y = terrain.sample_height(x, z);
                base_y + crate::spatial_physics::outer_mountain_lift(x, z, base_y, active_biome_fx)
            });
            self.position = self.spatial.position;
            self.yaw = self.spatial.yaw;
            self.soaring_alt_m = self.spatial.soaring_alt_m;
            // V53: Real-flight latitude progression during free soaring (+Z = south, -Z = north).
            // Uses velocity * dt so toroidal boundary wraps never create false latitude jumps.
            if self.soaring_mode && !self.flyway_cruise {
                let dz = self.spatial.velocity.z * dt;
                if dz.abs() > 1e-4 {
                    let next_lat = crate::spatial_physics::advance_latitude_from_dz(self.flyway_lat_deg, dz);
                    let (north, south, t, _) = crate::biome::BiomeUniform::from_latitude_deg(next_lat as f64);
                    self.biome_from = north;
                    self.active_biome = south;
                    self.biome_blend_t = t;
                    self.biome_auto_advance = false;
                    self.flyway_lat_deg = next_lat;
                }
            }
            if self.spatial.in_thermal {
                self.player_stamina = (self.player_stamina + dt * 0.22).min(1.0);
            }
        }

        if !self.present_enabled {
            return;
        }
        let w = canvas_dimension("scene", true);
        let h = canvas_dimension("scene", false);
        let _ = self.state.resize(&self.device, &self.surface, w, h);
        match self.surface.get_current_texture() {
            wgpu::CurrentSurfaceTexture::Success(frame) => { self.last_surface_status = "Success"; self.draw_frame(frame, false, now / 1000.0); }
            wgpu::CurrentSurfaceTexture::Suboptimal(frame) => { self.last_surface_status = "Suboptimal"; self.draw_frame(frame, true, now / 1000.0); }
            wgpu::CurrentSurfaceTexture::Outdated => { self.last_surface_status = "Outdated"; self.surface.configure(&self.device, self.state.config()); }
            wgpu::CurrentSurfaceTexture::Lost => { self.last_surface_status = "Lost"; self.surface.configure(&self.device, self.state.config()); }
            wgpu::CurrentSurfaceTexture::Timeout => { self.last_surface_status = "Timeout"; }
            wgpu::CurrentSurfaceTexture::Occluded => { self.last_surface_status = "Occluded"; }
            wgpu::CurrentSurfaceTexture::Validation => { self.last_surface_status = "Validation"; }
        }
    }

    fn draw_frame(&mut self, frame: wgpu::SurfaceTexture, reconfigure: bool, time_s: f64) {
        let output = frame.texture.create_view(&wgpu::TextureViewDescriptor::default());
        self.render_to(&output, time_s);
        self.queue.present(frame);
        if reconfigure { self.surface.configure(&self.device, self.state.config()); }
    }

    /// Render the current scene into any color view with the surface size/format.
    /// Shared by the present path and the offscreen acceptance snapshot.
    fn render_to(&mut self, output: &wgpu::TextureView, time_s: f64) {
        let width = self.state.config().width.max(1) as f32;
        let height = self.state.config().height.max(1) as f32;
        // Unified sun direction / exposure: real NOAA UTC sky when in 3104 replay or UTC mode,
        // otherwise art-control sun_phase slider.
        let mut env = EnvironmentLighting::for_phase(self.sun_phase, 1.0);
        let mut night_factor = self.night;
        let real_sky_sample = if self.replay_follow {
            self.replay.as_ref().and_then(|r| match r.track.sample(self.replay_utc_ms) {
                crate::replay::ReplaySample::Observed(f) => {
                    crate::sky_lighting::lighting_snapshot(f.lat_deg, f.lon_deg, self.replay_utc_ms)
                }
                crate::replay::ReplaySample::Estimated { lat_deg, lon_deg, .. } => {
                    crate::sky_lighting::lighting_snapshot(lat_deg, lon_deg, self.replay_utc_ms)
                }
                crate::replay::ReplaySample::NoData { .. } => None,
            })
        } else if self.use_real_sky_utc {
            crate::sky_lighting::lighting_snapshot(self.flyway_lat_deg as f64, 30.322952, self.sky_utc_ms)
        } else {
            None
        };
        if let Some(sky) = real_sky_sample {
            let elev_deg = sky.elevation_rad.to_degrees() as f32;
            let day_t = ((elev_deg + 4.0) / 38.0).clamp(0.0, 1.0);
            env.sun_direction = [
                sky.direction_local[0] as f32,
                (sky.direction_local[1] as f32).max(0.03),
                sky.direction_local[2] as f32,
            ];
            env.sun_color_linear = [
                1.0,
                0.52 + 0.40 * day_t,
                0.28 + 0.56 * day_t,
            ];
            env.sun_intensity = if sky.is_night { 0.0 } else { 0.18 + 2.35 * day_t.powf(1.15) };
            env.ambient_linear = [
                sky.ambient_rgb[0] as f32,
                sky.ambient_rgb[1] as f32,
                sky.ambient_rgb[2] as f32,
            ];
            env.fog_color_linear = [
                sky.fog_rgb[0] as f32,
                sky.fog_rgb[1] as f32,
                sky.fog_rgb[2] as f32,
            ];
            env.exposure = sky.exposure as f32;
            night_factor = (sky.twilight as f32).max(self.night);
        }
        let sun_dir = Vec3::from_array(env.sun_direction).normalize_or_zero();
        let target = self.position + Vec3::new(-self.yaw.sin() * self.pitch.cos(), self.pitch.sin(), -self.yaw.cos() * self.pitch.cos());
        let cam_up = if self.soaring_mode { self.spatial.camera_up() } else { Vec3::Y };
        let view = match self.follow_pose {
            Some(pose) if self.replay_follow => Mat4::look_at_rh(pose.position, pose.target, Vec3::Y),
            _ => Mat4::look_at_rh(self.position, target, cam_up),
        };
        let zoom = if self.scope && !self.replay_follow { 3.0 } else { 1.0 };
        // V28: Dynamic aerodynamic FOV widens smoothly during high-speed dives & swoops (68° -> 88°)
        let speed_fov_deg = if self.soaring_mode && !self.replay_follow && !self.scope {
            let sp_t = ((self.spatial.airspeed_mps - 22.0) / 62.0).clamp(0.0, 1.0);
            34.0 + sp_t * 10.0
        } else {
            34.0
        };
        let fov = 2.0 * (speed_fov_deg.to_radians().tan() / zoom).atan();
        // Higher near plane improves Depth32Float far-field precision by up to 8.5x, eliminating distant Z-fighting.
        let near_m = if self.soaring_mode { 0.85 } else { 0.25 };
        let projection = Mat4::perspective_rh(fov, width / height, near_m, 20_000.0);
        let view_proj = projection * view;
        let dt_step = (self.last_time - self.last_render_time).clamp(0.0, 0.05) as f32;
        let step_dt = if dt_step > 0.0001 { dt_step } else { 1.0 / 60.0 };
        let dom_biome_now = if self.biome_auto_advance || self.biome_blend_t >= 0.5 {
            self.active_biome
        } else {
            self.biome_from
        };
        if !self.replay_follow {
            self.microclimate.set_biome(dom_biome_now);
            self.microclimate.step(step_dt);
            self.wind_strength = self.microclimate.wind_strength();
            self.flow_speed = self.microclimate.flow_speed();
            self.mist_on = self.microclimate.mist_active();
        }
        let mut biome_u = {
            if self.biome_auto_advance && self.biome_blend_t < 1.0 {
                self.biome_blend_t = (self.biome_blend_t + 0.06).min(1.0);
            }
            crate::biome::BiomeUniform::lerp(
                crate::biome::BiomeUniform::for_biome(self.biome_from),
                crate::biome::BiomeUniform::for_biome(self.active_biome),
                self.biome_blend_t,
            )
        };
        let (mc_sun_att, mc_fog_mult, mc_fog_start, mc_fog_falloff, mc_fog_tint, mc_precip) = if !self.replay_follow {
            self.microclimate.apply_to_biome(&mut biome_u);
            (
                self.microclimate.sun_attenuation(),
                self.microclimate.fog_density_mult(),
                self.microclimate.fog_start_m(),
                self.microclimate.fog_height_falloff(),
                self.microclimate.fog_tint(),
                self.microclimate.precip_signed(),
            )
        } else {
            (1.0, 1.0, env.fog_start_m, env.fog_height_falloff_per_m, [1.0, 1.0, 1.0], 0.0)
        };
        let weather_fog_col = [
            (env.fog_color_linear[0] * mc_fog_tint[0]).clamp(0.02, 1.2),
            (env.fog_color_linear[1] * mc_fog_tint[1]).clamp(0.02, 1.2),
            (env.fog_color_linear[2] * mc_fog_tint[2]).clamp(0.02, 1.2),
        ];
        let mut encoder = self.device.create_command_encoder(&wgpu::CommandEncoderDescriptor { label: Some("tidal-frame") });
        let params = FrameParams {
            view_proj,
            camera_position: self.position,
            sun_direction: sun_dir,
            exposure: (env.exposure * (1.0 - 0.72 * night_factor)).clamp(0.0, 4.0),
            time_seconds: (time_s % 4096.0) as f32,
            water_level_m: WATER_LEVEL_M,
            flow_speed: self.flow_speed,
            wind_strength: self.wind_strength,
            flow_dir: FLOW_DIR,
            wind_dir: WIND_DIR,
            sun_color: env.sun_color_linear,
            sun_intensity: env.sun_intensity * mc_sun_att,
            ambient: env.ambient_linear,
            fog_color: weather_fog_col,
            fog_density: env.fog_density_per_m * mc_fog_mult,
            fog_start_m: mc_fog_start,
            fog_falloff: mc_fog_falloff,
            occlusion_enabled: self.occlusion_enabled,
            light_view_proj: light_view_proj(self.position, sun_dir),
            clear_color: SCENE_CLEAR,
            biome: biome_u,
            precip_signed: mc_precip,
        };
        // Field mode: real DEM terrain + lake + grass + field props.
        // 3104 mode: lake + sky + compressed track only (field props belong to a
        // different geographic place and are hidden to avoid mixing scenes).
        let mut props: Vec<&SceneMesh> = Vec::with_capacity(self.prop_meshes.len() + usize::from(self.replay.is_some()) + self.lane_night_meshes.len() + self.model_lods.len());
        let mut model_lod0 = 0usize;
        let mut model_lod1 = 0usize;
        let mut model_tris = 0usize;
        if !self.replay_follow {
            let obs_xz = [self.position.x, self.position.z];
            // Harsh storm/snow encourages cruising birds to seek wetland shelter earlier.
            if self.microclimate.encourages_shelter()
                && self.flock_lifecycle.phase() == crate::flock_lifecycle::LifecyclePhase::CruiseFlight
                && self.flock_lifecycle.phase_time() > 6.0
            {
                let terrain = &self.terrain;
                self.flock_lifecycle.advance_phase(|x, z| terrain.sample_height(x, z));
            }
            // Role stamina dynamics: climbing/sprinting drains stamina, gliding/ground restores it.
            if self.player_role == 0 {
                self.player_stamina = 1.0;
            } else if self.fly_vertical > 0.1 || self.forward.abs() > 0.85 {
                let drain = if self.player_role == 2 { 0.05 } else { 0.08 };
                self.player_stamina = (self.player_stamina - step_dt * drain).max(0.05);
            } else {
                let regen = if self.soaring_alt_m < 10.0 { 0.16 } else { 0.07 };
                self.player_stamina = (self.player_stamina + step_dt * regen).min(1.0);
            }
            // Playing as Hawk swooping low near the wetland directly flushes the flock.
            if self.player_role == 2 && self.soaring_alt_m < 26.0 {
                let w = self.flock_lifecycle.wetland_target();
                if (self.position.x - w[0]).hypot(self.position.z - w[2]) < 26.0 {
                    self.flock_lifecycle.trigger_disturbance(obs_xz);
                }
            }
            let terrain = &self.terrain;
            self.flock_lifecycle.step(step_dt, obs_xz, |x, z| terrain.sample_height(x, z));
            if let Some(flock_mesh) = &mut self.live_flock_mesh {
                let instances = self.flock_lifecycle.instances();
                flock_mesh.update(&self.queue, &instances, &self.terrain);
            }
        }
        if self.replay_follow {
            if let Some(m) = self.replay.as_ref().and_then(|r| r.mesh.as_ref()) { props.push(m); }
            if self.replay_bird_visible {
                if let Some(bird) = &self.replay_bird { props.push(&bird.mesh); }
            }
        } else if (if self.biome_auto_advance || self.biome_blend_t >= 0.5 { self.active_biome } else { self.biome_from }) == crate::biome::BiomeId::Finland {
            let frustum = crate::culling::Frustum::from_view_proj(view_proj);
            for m in &self.prop_meshes { props.push(m); }
            // V53: outer-corridor Nordic forest + lakeside boathouses beyond the 140m reference core.
            if let Some(bm) = &self.biome_meshes[0] { props.push(bm); }
            // m25: M01-M10 GLB models, frustum-culled + per-placement near=LOD0 / far=LOD1.
            for m in &self.model_lods {
                if !frustum.intersects_sphere(m.center, 18.0) { continue; }
                let (mesh, used_lod1) = m.choose(self.position);
                if used_lod1 { model_lod1 += 1; model_tris += m.lod1_tris; }
                else { model_lod0 += 1; model_tris += m.lod0_tris; }
                props.push(mesh);
            }
            if let Some(flock_mesh) = &self.live_flock_mesh { props.push(&flock_mesh.mesh); }
            // m24 lane 11: night-flight goose silhouettes only after dark.
            if self.night > 0.5 { for m in &self.lane_night_meshes { props.push(m); } }
        } else {
            let dom_biome = if self.biome_auto_advance || self.biome_blend_t >= 0.5 { self.active_biome } else { self.biome_from };
            if let Some(bm) = &self.biome_meshes[dom_biome.index()] {
                props.push(bm);
            }
            if let Some(flock_mesh) = &self.live_flock_mesh { props.push(&flock_mesh.mesh); }
        }
        let lane_emissive = if self.night > 0.5 { self.lane_dome_mesh.as_ref() } else { None };
        let lane_mist = if self.mist_on && !self.replay_follow { self.lane_mist_mesh.as_ref() } else { None };
        let meshes = SceneMeshes {
            sky: &self.sky_mesh,
            terrain: &self.terrain_mesh,
            water: self.water_mesh.as_ref(),
            grass: if self.replay_follow { None } else { self.grass_mesh.as_ref() },
            props: &props,
            emissive: lane_emissive,
            mist: lane_mist,
        };
        self.renderer.draw_scene(&self.queue, &mut encoder, &self.state, output, &meshes, &params);
        self.queue.submit(Some(encoder.finish()));
        self.frame_count += 1;
        self.model_last_lod0 = model_lod0;
        self.model_last_lod1 = model_lod1;
        self.model_last_tris = model_tris;
    }
}

/// Record height above ground (m) in vertex aux for ground-contact AO.
/// Grass keeps its tip factor in aux instead (separate pipeline).
fn apply_ground_aux(vertices: &mut [Vertex], terrain: &Terrain) {
    for v in vertices.iter_mut() {
        if v.aux < 0.0 { continue; } // foliage marker (translucency), keep
        let ground = terrain.sample_height(v.position[0], v.position[2]);
        v.aux = (v.position[1] - ground).max(0.0);
    }
}

/// Ground-contact AO helper for outer-corridor biome meshes that sit on lifted mountain terrain.
fn apply_ground_aux_with_lift(vertices: &mut [Vertex], terrain: &Terrain, biome_fx: [f32; 4]) {
    for v in vertices.iter_mut() {
        if v.aux < 0.0 { continue; } // foliage marker (translucency + V49 wind sway), keep
        let base_y = terrain.sample_height(v.position[0], v.position[2]);
        let ground = base_y + crate::spatial_physics::outer_mountain_lift(v.position[0], v.position[2], base_y, biome_fx);
        v.aux = (v.position[1] - ground).max(0.0);
    }
}

/// Sun shadow matrix: orthographic box (300 m across) centred on the camera,
/// snapped to shadow texels so edges do not shimmer while walking.
fn light_view_proj(camera: Vec3, sun_dir: Vec3) -> Mat4 {
    let half = 150.0f32;
    let eye = camera + sun_dir * 250.0;
    let view = Mat4::look_at_rh(eye, camera, Vec3::Y);
    let texel = (half * 2.0) / 2048.0;
    let centre_light = view.transform_point3(camera);
    let snapped = Vec3::new(
        (centre_light.x / texel).round() * texel,
        (centre_light.y / texel).round() * texel,
        centre_light.z,
    );
    let offset = snapped - centre_light;
    let proj = Mat4::orthographic_rh(-half, half, -half, half, 20.0, 520.0);
    proj * Mat4::from_translation(Vec3::new(offset.x, offset.y, 0.0)) * view
}

fn canvas_dimension(id: &str, horizontal: bool) -> u32 {
    web_sys::window()
        .and_then(|w| w.document())
        .and_then(|d| d.get_element_by_id(id))
        .and_then(|e| e.dyn_into::<HtmlCanvasElement>().ok())
        .map(|c| if horizontal { c.width() } else { c.height() })
        .unwrap_or(1)
        .max(1)
}

// ---------------------------------------------------------------------------
// Real DEM terrain
// ---------------------------------------------------------------------------

fn tile_bounds() -> TileBounds {
    TileBounds { min_x: -TILE_HALF_M, max_x: TILE_HALF_M, min_z: -TILE_HALF_M, max_z: TILE_HALF_M }
}

fn load_real_terrain() -> Terrain {
    let grid = HeightGrid::from_le_bytes(DEM_SIDE, HEIGHT_BYTES)
        .expect("bundled real DEM grid must be valid");
    Terrain::from_height_grid(tile_bounds(), grid)
        .expect("real DEM tile bounds must be valid")
}

/// Martini RTIN mesh (2.0 m error threshold) using real DEM vertex positions and
/// raw elevations, expanded to a flat triangle list with area-weighted smooth
/// normals. Vertex color is neutral [1,1,1]: shading is fully procedural.
fn build_terrain_mesh(terrain: &Terrain) -> (Vec<Vertex>, usize) {
    // V34: Full 128x128 regular grid (32,768 tris, exact 129x129 real DEM alignment)
    // Ensures dense 71 m vertex resolution across the full 9.1 km tile so outer 3D mountain
    // massifs, arêtes, cliffs, and migratory passes have crisp physical geometry (no RTIN starvation).
    let grid = terrain.mesh(tile_bounds(), 192);
    let vertex_count = grid.vertices.len();
    let mut normals = vec![Vec3::ZERO; vertex_count];
    for tri in grid.indices.chunks_exact(3) {
        let a = Vec3::from_array(grid.vertices[tri[0] as usize]);
        let b = Vec3::from_array(grid.vertices[tri[1] as usize]);
        let c = Vec3::from_array(grid.vertices[tri[2] as usize]);
        let n = (b - a).cross(c - a);
        for &i in tri { normals[i as usize] += n; }
    }
    for n in normals.iter_mut() {
        let mut v = n.normalize_or_zero();
        if v.y < 0.0 { v = -v; }
        *n = v;
    }
    let mut out = Vec::with_capacity(grid.indices.len());
    for tri in grid.indices.chunks_exact(3) {
        for &i in tri {
            let p = grid.vertices[i as usize];
            out.push(Vertex::new(p, normals[i as usize].to_array(), [1.0, 1.0, 1.0]));
        }
    }
    (out, grid.indices.len() / 3)
}

// ---------------------------------------------------------------------------
// Sky dome (world-space geometry; color computed in sky.wgsl)
// ---------------------------------------------------------------------------

fn build_sky_dome() -> (Vec<Vertex>, usize) {
    let around = 36u32;
    let rings = 16u32;
    let radius = SKY_RADIUS_M;
    let top = SKY_TOP_M;
    let mut out = Vec::with_capacity((around * rings * 6) as usize);
    let point = |a: f32, t: f32| Vec3::new(radius * a.cos() * t.cos(), top * a.sin(), radius * a.cos() * t.sin());
    for r in 0..rings {
        let a0 = (r as f32 / rings as f32) * std::f32::consts::FRAC_PI_2;
        let a1 = ((r + 1) as f32 / rings as f32) * std::f32::consts::FRAC_PI_2;
        for i in 0..around {
            let t0 = i as f32 / around as f32 * std::f32::consts::TAU;
            let t1 = (i + 1) as f32 / around as f32 * std::f32::consts::TAU;
            let p00 = point(a0, t0);
            let p01 = point(a0, t1);
            let p10 = point(a1, t0);
            let p11 = point(a1, t1);
            // Winding faces inward (seen from inside the dome); cull_mode is None.
            push_tri(&mut out, p00, p01, p10, Vec3::Y, [0.42, 0.54, 0.55]);
            push_tri(&mut out, p01, p11, p10, Vec3::Y, [0.42, 0.54, 0.55]);
        }
    }
    let triangles = out.len() / 3;
    (out, triangles)
}

// ---------------------------------------------------------------------------
// Lake plane mesh (horizontal at WATER_LEVEL_M; shoreline = terrain intersection)
// ---------------------------------------------------------------------------

fn build_water_mesh(terrain: &Terrain) -> (Vec<Vertex>, usize) {
    let side = DEM_SIDE as usize;
    let half = TILE_HALF_M;
    let step = DEM_SPACING_M;
    let mut out = Vec::new();
    let depth01 = |h: f32| -> f32 {
        if h >= WATER_LEVEL_M { 0.0 } else { ((WATER_LEVEL_M - h) / WATER_DEPTH_SCALE_M).clamp(0.0, 1.0) }
    };
    let n = Vec3::Y.to_array();
    // Sample each grid point once, retaining only two adjacent rows.
    let coord = |i: usize| -half + i as f32 * step;
    let sample_row = |z: f32, row: &mut [f32]| {
        for (c, h) in row.iter_mut().enumerate() {
            *h = terrain.sample_height(coord(c), z);
        }
    };
    let mut heights = [[0.0_f32; DEM_SIDE as usize]; 2];
    sample_row(coord(0), &mut heights[0]);
    for r in 0..side - 1 {
        let north = r & 1;
        let south = north ^ 1;
        sample_row(coord(r + 1), &mut heights[south]);
        for c in 0..side - 1 {
            let x0 = -half + c as f32 * step;
            let x1 = -half + (c + 1) as f32 * step;
            let z0 = -half + r as f32 * step;
            let z1 = -half + (r + 1) as f32 * step;
            let h00 = heights[north][c];
            let h10 = heights[north][c + 1];
            let h01 = heights[south][c];
            let h11 = heights[south][c + 1];
            if h00.min(h10).min(h01).min(h11) > WATER_LEVEL_M + 0.05 { continue; }
            let col = |h: f32| { let d = depth01(h); [d, d, d] };
            let p00 = Vec3::new(x0, WATER_LEVEL_M, z0);
            let p10 = Vec3::new(x1, WATER_LEVEL_M, z0);
            let p01 = Vec3::new(x0, WATER_LEVEL_M, z1);
            let p11 = Vec3::new(x1, WATER_LEVEL_M, z1);
            out.push(Vertex::new_linear(p00.to_array(), n, col(h00)));
            out.push(Vertex::new_linear(p10.to_array(), n, col(h10)));
            out.push(Vertex::new_linear(p01.to_array(), n, col(h01)));
            out.push(Vertex::new_linear(p10.to_array(), n, col(h10)));
            out.push(Vertex::new_linear(p11.to_array(), n, col(h11)));
            out.push(Vertex::new_linear(p01.to_array(), n, col(h01)));
        }
    }
    let triangles = out.len() / 3;
    (out, triangles)
}

// ---------------------------------------------------------------------------
// Generic mesh helpers (world-space, per-vertex color, baked AO via color)
// ---------------------------------------------------------------------------

fn push_tri(out: &mut Vec<Vertex>, a: Vec3, b: Vec3, c: Vec3, normal: Vec3, color: [f32; 3]) {
    for p in [a, b, c] { out.push(Vertex::new(p.to_array(), normal.to_array(), color)); }
}

fn face_col(out: &mut Vec<Vertex>, a: Vec3, b: Vec3, c: Vec3, d: Vec3,
            ca: [f32; 3], cb: [f32; 3], cc: [f32; 3], cd: [f32; 3]) {
    let n = (b - a).cross(c - a).normalize_or_zero();
    out.push(Vertex::new(a.to_array(), n.to_array(), ca));
    out.push(Vertex::new(b.to_array(), n.to_array(), cb));
    out.push(Vertex::new(c.to_array(), n.to_array(), cc));
    out.push(Vertex::new(a.to_array(), n.to_array(), ca));
    out.push(Vertex::new(c.to_array(), n.to_array(), cc));
    out.push(Vertex::new(d.to_array(), n.to_array(), cd));
}

fn scale_col(c: [f32; 3], k: f32) -> [f32; 3] { [c[0] * k, c[1] * k, c[2] * k] }

/// Baked contact AO: darkens vertices near the ground contact line (visual).
fn ao_at(base: [f32; 3], y: f32, y0: f32, y1: f32) -> [f32; 3] {
    let t = ((y - y0) / (y1 - y0).max(1e-4)).clamp(0.0, 1.0);
    scale_col(base, 0.66 + 0.34 * t.sqrt())
}

fn cylinder_colored(out: &mut Vec<Vertex>, a: Vec3, b: Vec3, r_a: f32, r_b: f32,
                    ca: [f32; 3], cb: [f32; 3], segments: u32) {
    let axis = (b - a).normalize_or_zero();
    let mut u = axis.cross(Vec3::Y).normalize_or_zero();
    if u.length_squared() < 0.1 { u = axis.cross(Vec3::X).normalize_or_zero(); }
    let v = axis.cross(u).normalize_or_zero();
    for i in 0..segments {
        let t0 = i as f32 / segments as f32 * std::f32::consts::TAU;
        let t1 = (i + 1) as f32 / segments as f32 * std::f32::consts::TAU;
        let d0 = u * t0.cos() + v * t0.sin();
        let d1 = u * t1.cos() + v * t1.sin();
        let p0 = a + d0 * r_a; let p1 = a + d1 * r_a;
        let q0 = b + d0 * r_b; let q1 = b + d1 * r_b;
        out.push(Vertex::new(p0.to_array(), d0.to_array(), ca));
        out.push(Vertex::new(q0.to_array(), d0.to_array(), cb));
        out.push(Vertex::new(q1.to_array(), d1.to_array(), cb));
        out.push(Vertex::new(p0.to_array(), d0.to_array(), ca));
        out.push(Vertex::new(q1.to_array(), d1.to_array(), cb));
        out.push(Vertex::new(p1.to_array(), d1.to_array(), ca));
    }
}

fn cone_colored(out: &mut Vec<Vertex>, center: Vec3, radius: f32, height: f32,
                col_base: [f32; 3], col_tip: [f32; 3], segments: u32) {
    let top = center + Vec3::Y * height;
    for i in 0..segments {
        let a0 = i as f32 / segments as f32 * std::f32::consts::TAU;
        let a1 = (i + 1) as f32 / segments as f32 * std::f32::consts::TAU;
        let p = center + Vec3::new(a0.cos() * radius, 0.0, a0.sin() * radius);
        let q = center + Vec3::new(a1.cos() * radius, 0.0, a1.sin() * radius);
        let n = (q - p).cross(top - p).normalize_or_zero();
        out.push(Vertex::new(p.to_array(), n.to_array(), col_base));
        out.push(Vertex::new(top.to_array(), n.to_array(), col_tip));
        out.push(Vertex::new(q.to_array(), n.to_array(), col_base));
    }
}

fn ellipsoid_colored(out: &mut Vec<Vertex>, center: Vec3, radii: Vec3,
                     col_low: [f32; 3], col_high: [f32; 3]) {
    ellipsoid_colored_n(out, center, radii, col_low, col_high, 7, 10);
}

/// Cheaper ellipsoid (fewer rings/slices) for distant foliage clumps.
fn ellipsoid_lowpoly(out: &mut Vec<Vertex>, center: Vec3, radii: Vec3,
                     col_low: [f32; 3], col_high: [f32; 3]) {
    ellipsoid_colored_n(out, center, radii, col_low, col_high, 5, 8);
}

fn ellipsoid_colored_n(out: &mut Vec<Vertex>, center: Vec3, radii: Vec3,
                       col_low: [f32; 3], col_high: [f32; 3], rings: u32, slices: u32) {
    for j in 0..rings {
        let p0 = -std::f32::consts::FRAC_PI_2 + j as f32 * std::f32::consts::PI / rings as f32;
        let p1 = -std::f32::consts::FRAC_PI_2 + (j + 1) as f32 * std::f32::consts::PI / rings as f32;
        for i in 0..slices {
            let a0 = i as f32 * std::f32::consts::TAU / slices as f32;
            let a1 = (i + 1) as f32 * std::f32::consts::TAU / slices as f32;
            let pt = |p: f32, a: f32| center + Vec3::new(radii.x * p.cos() * a.cos(), radii.y * p.sin(), radii.z * p.cos() * a.sin());
            let a = pt(p0, a0);
            let b = pt(p0, a1);
            let c = pt(p1, a1);
            let d = pt(p1, a0);
            let nrm = |p: Vec3| Vec3::new((p.x-center.x)/(radii.x*radii.x),(p.y-center.y)/(radii.y*radii.y),(p.z-center.z)/(radii.z*radii.z)).normalize_or_zero();
            let shade = |p: Vec3| {
                let t = ((p.y - center.y) / radii.y * 0.5 + 0.5).clamp(0.0, 1.0);
                [
                    col_low[0] + (col_high[0] - col_low[0]) * t,
                    col_low[1] + (col_high[1] - col_low[1]) * t,
                    col_low[2] + (col_high[2] - col_low[2]) * t,
                ]
            };
            for p in [a,b,c,a,c,d] { out.push(Vertex::new(p.to_array(), nrm(p).to_array(), shade(p))); }
        }
    }
}

/// Small deterministic LCG so scatter is reproducible without external crates.
struct Lcg(u32);
impl Lcg {
    fn next_f32(&mut self) -> f32 {
        self.0 = self.0.wrapping_mul(1664525).wrapping_add(1013904223);
        (self.0 >> 8) as f32 / (1u32 << 24) as f32
    }
}

// ---------------------------------------------------------------------------
// Props: barn, birches, observation post, geese (real metres, terrain-following)
// ---------------------------------------------------------------------------

const BARN_X: f32 = 17.0; // ref 01: barn distant centre-right
const BARN_Z: f32 = -62.0;
const POST_X: f32 = -1.35;
const POST_Z: f32 = 1.15;

/// m23 round-2 wiring (single writer = integrator). Every round-2 module lives
/// in `crate::scene::*`; the pre-m23 builders below are kept as fallback until
/// each owner's module replaces them.
///
/// m25: `flags` reports which M01-M10 GLB assets loaded + baked this session.
/// A loaded asset replaces its procedural counterpart; a failed asset keeps the
/// procedural fallback so the field never renders empty or black.
fn build_props(terrain: &Terrain, flags: &ModelFlags) -> Vec<Vec<Vertex>> {
    let mut groups: Vec<Vec<Vertex>> = Vec::with_capacity(9);
    groups.push(if flags.m04 { Vec::new() } else { build_barn(terrain) });
    groups.push(if flags.m07 { Vec::new() } else { crate::scene::foliage::build_birches(terrain) });
    groups.push(crate::scene::ground::build_ground_extra(terrain));
    groups.push(crate::scene::frame::build_observation_post(terrain));
    groups.push(if flags.m01 { Vec::new() } else { crate::scene::geese::build_geese(terrain) });
    groups.push(crate::scene::foliage::build_treeline(terrain));
    groups.push(crate::scene::foliage::build_far_hills(terrain));
    groups.push(crate::scene::models::build_models_m11_m20(terrain));
    groups.push(build_real_world_extras(terrain, flags.m06));
    groups
}

/// Long timber barn: falu-red vertical plank wall (long side toward the hide),
/// white trim (corner boards, eave fascia, door + window frames) and a grey
/// metal gable roof, with baked contact AO near the ground line.
fn build_barn(terrain: &Terrain) -> Vec<Vertex> {
    let mut out = Vec::new();
    let cx = BARN_X;
    let cz = BARN_Z;
    let hw = 8.0f32;   // half length along x (long red board wall)
    let hd = 3.3f32;   // half depth (z)
    let wall_h = 4.0f32;
    let gy = terrain.sample_height(cx - hw, cz - hd)
        .min(terrain.sample_height(cx + hw, cz - hd))
        .min(terrain.sample_height(cx - hw, cz + hd))
        .min(terrain.sample_height(cx + hw, cz + hd))
        .min(terrain.sample_height(cx, cz));
    let y0 = gy - 0.45;
    let y1 = gy + wall_h;
    let base = [0.50, 0.20, 0.13]; // falu-red board wall, ref 01

    let mut rng = Lcg(0x51A2_77C3);
    // Four walls from vertical board strips (slight per-board tint). Corner
    // order (p0b, p1b, p1t, p0t) gives outward normal = along x up.
    let wall = |out: &mut Vec<Vertex>, origin: Vec3, along: Vec3, length: f32, strips: u32, seed: &mut Lcg| {
        for s in 0..strips {
            let t0 = s as f32 / strips as f32;
            let t1 = (s + 1) as f32 / strips as f32;
            let tint = 0.86 + 0.20 * seed.next_f32();
            let groove = if s % 5 == 4 { 0.86 } else { 1.0 };
            let c = scale_col(base, tint * groove);
            let p0 = origin + along * t0 * length;
            let p1 = origin + along * t1 * length;
            face_col(out,
                Vec3::new(p0.x, y0, p0.z), Vec3::new(p1.x, y0, p1.z),
                Vec3::new(p1.x, y1, p1.z), Vec3::new(p0.x, y1, p0.z),
                ao_at(c, y0, y0, y1), ao_at(c, y0, y0, y1),
                ao_at(c, y1, y0, y1), ao_at(c, y1, y0, y1));
        }
    };
    // +Z wall (long side facing the hide), -Z wall, +X gable end, -X gable end.
    wall(&mut out, Vec3::new(cx - hw, 0.0, cz + hd), Vec3::X, 2.0 * hw, 40, &mut rng);
    wall(&mut out, Vec3::new(cx + hw, 0.0, cz - hd), -Vec3::X, 2.0 * hw, 40, &mut rng);
    wall(&mut out, Vec3::new(cx + hw, 0.0, cz - hd), -Vec3::Z, 2.0 * hd, 18, &mut rng);
    wall(&mut out, Vec3::new(cx - hw, 0.0, cz + hd), Vec3::Z, 2.0 * hd, 18, &mut rng);

    // White trim boards on the long wall: corner boards + eave fascia.
    let white = [0.86, 0.85, 0.80];
    let dzf = cz + hd + 0.035;
    for bx in [cx - hw + 0.11, cx + hw - 0.11] {
        face_col(&mut out,
            Vec3::new(bx - 0.11, y0, dzf), Vec3::new(bx + 0.11, y0, dzf),
            Vec3::new(bx + 0.11, y1, dzf), Vec3::new(bx - 0.11, y1, dzf),
            white, white, white, white);
    }
    face_col(&mut out,
        Vec3::new(cx - hw - 0.02, gy + 3.60, dzf), Vec3::new(cx + hw + 0.02, gy + 3.60, dzf),
        Vec3::new(cx + hw + 0.02, gy + 3.86, dzf), Vec3::new(cx - hw - 0.02, gy + 3.86, dzf),
        white, white, white, white);
    // Dark door in a white frame.
    let door = [0.13, 0.09, 0.075];
    let (dcx, dw, dh) = (cx - 0.6f32, 1.15f32, 2.45f32);
    let door_base = y0 + 0.25;
    face_col(&mut out,
        Vec3::new(dcx - dw - 0.16, door_base, dzf), Vec3::new(dcx + dw + 0.16, door_base, dzf),
        Vec3::new(dcx + dw + 0.16, door_base + dh + 0.16, dzf), Vec3::new(dcx - dw - 0.16, door_base + dh + 0.16, dzf),
        white, white, white, white);
    let dzg = cz + hd + 0.055;
    face_col(&mut out,
        Vec3::new(dcx - dw, door_base, dzg), Vec3::new(dcx + dw, door_base, dzg),
        Vec3::new(dcx + dw, door_base + dh, dzg), Vec3::new(dcx - dw, door_base + dh, dzg),
        ao_at(door, y0, y0, y1), ao_at(door, y0, y0, y1), door, door);
    // Small white-framed windows along the long wall.
    let glass = [0.24, 0.28, 0.30];
    for wx in [cx - 5.2f32, cx + 2.3, cx + 5.3] {
        face_col(&mut out,
            Vec3::new(wx - 0.62, gy + 1.85, dzf), Vec3::new(wx + 0.62, gy + 1.85, dzf),
            Vec3::new(wx + 0.62, gy + 2.70, dzf), Vec3::new(wx - 0.62, gy + 2.70, dzf),
            white, white, white, white);
        face_col(&mut out,
            Vec3::new(wx - 0.44, gy + 2.02, dzg), Vec3::new(wx + 0.44, gy + 2.02, dzg),
            Vec3::new(wx + 0.44, gy + 2.54, dzg), Vec3::new(wx - 0.44, gy + 2.54, dzg),
            glass, glass, glass, glass);
    }

    // Gable triangles (at x = cx ± hw) closing the roof.
    let ridge_y = gy + 6.20;
    let eave_y = gy + 3.86;
    let eave = hd + 0.55;
    for sx in [cx - hw, cx + hw] {
        let n = Vec3::X;
        let c = scale_col(base, 0.86);
        out.push(Vertex::new([sx, y1, cz - hd], n.to_array(), c));
        out.push(Vertex::new([sx, y1, cz + hd], n.to_array(), c));
        out.push(Vertex::new([sx, ridge_y, cz], n.to_array(), c));
    }
    // Roof planes (two slopes along X, overhanging eaves).
    let roof = [0.47, 0.49, 0.50]; // grey metal roof, ref 01
    let rx0 = cx - hw - 0.55;
    let rx1 = cx + hw + 0.55;
    let r0 = Vec3::new(rx0, ridge_y, cz);
    let r1 = Vec3::new(rx1, ridge_y, cz);
    let f0 = Vec3::new(rx0, eave_y, cz - eave);
    let f1 = Vec3::new(rx1, eave_y, cz - eave);
    let b0 = Vec3::new(rx0, eave_y, cz + eave);
    let b1 = Vec3::new(rx1, eave_y, cz + eave);
    face_col(&mut out, f0, r0, r1, f1, scale_col(roof, 1.08), roof, roof, scale_col(roof, 1.08));
    face_col(&mut out, r0, b0, b1, r1, roof, scale_col(roof, 1.08), scale_col(roof, 1.08), roof);
    out
}

/// Pale birches: tapered trunks with stacked light/dark bark rings (vertex
/// colours, no textures), small stable tilt (< 4 deg, a visual parameter) and a
/// two-tone canopy cone.
pub(crate) fn build_birches(terrain: &Terrain) -> Vec<Vertex> {
    let mut out = Vec::new();
    let mut seed = 42u32;
    let bark_light = [0.80, 0.78, 0.70];
    let bark_dark = [0.22, 0.24, 0.22];
    let leaf_base = [0.17, 0.25, 0.11];
    let leaf_tip = [0.44, 0.50, 0.21]; // May yellow-green birch
    for i in 0..34u32 {
        seed = seed.wrapping_mul(1664525).wrapping_add(1013904223);
        let side = if i % 2 == 0 { -1.0 } else { 1.0 };
        let x = side * (24.0 + (seed % 2000) as f32 / 100.0);
        seed = seed.wrapping_mul(1664525).wrapping_add(1013904223);
        let z = -16.0 - (seed % 4200) as f32 / 100.0;
        let y = terrain.sample_height(x, z);
        let h = 5.0 + (seed % 320) as f32 / 100.0;
        // Small stable lean (visual parameter, < 4 degrees).
        let lean_a = (i as f32 * 2.399).sin() * 0.035;
        let lean_b = (i as f32 * 1.731).cos() * 0.035;
        let base = Vec3::new(x, y, z);
        let top = Vec3::new(x + lean_a * h, y + h, z + lean_b * h);
        // Stacked trunk sections: light bark with three dark rings.
        let bands: [(f32, f32, bool); 7] = [
            (0.00, 0.14, false), (0.14, 0.22, true), (0.22, 0.38, false),
            (0.38, 0.46, true), (0.46, 0.62, false), (0.62, 0.70, true), (0.70, 1.0, false),
        ];
        for (t0, t1, dark) in bands {
            let a = base.lerp(top, t0);
            let b = base.lerp(top, t1);
            let ra = 0.19 - 0.08 * t0;
            let rb = 0.19 - 0.08 * t1;
            let c = if dark { bark_dark } else { scale_col(bark_light, 0.86 + 0.22 * t1) };
            cylinder_colored(&mut out, a, b, ra, rb, c, c, 7);
        }
        // Ragged layered birch crown (no lollipop balls): 8 small, vertically
        // stretched clumps overlapping from 0.42h to ~1.0h with lateral scatter.
        let mut crng = Lcg(0x9E37_0000u32 ^ i.wrapping_mul(2654435761).wrapping_add(0x1234));
        let crown0 = base.lerp(top, 0.42);
        for k in 0..8u32 {
            let t = k as f32 / 7.0;
            let rad = 1.0 - 0.42 * t;
            let ox = (crng.next_f32() - 0.5) * 1.7 * rad;
            let oz = (crng.next_f32() - 0.5) * 1.7 * rad;
            let cy = crown0.y + h * (0.03 + 0.56 * t) + (crng.next_f32() - 0.5) * 0.5;
            let rx = 0.55 + 0.38 * crng.next_f32();
            ellipsoid_colored(&mut out, Vec3::new(x + ox, cy, z + oz),
                Vec3::new(rx * rad + 0.22, rx * 1.55 * rad + 0.30, rx * rad + 0.22),
                leaf_base, leaf_tip);
        }
    }
    out
}

/// Observation hide foreground (ref 01): narrow weathered timber frame (sill,
/// posts, red-ochre inner edge strip, iron latch), table + thermos + notebook,
/// and the spotting scope on its tripod placed where the opening reveals it.
pub(crate) fn build_observation_post(terrain: &Terrain) -> Vec<Vertex> {
    let mut out = Vec::new();
    let x = POST_X;
    let z = POST_Z;
    let y = terrain.sample_height(x, z);

    // ---- Spotting scope on tripod (ref lower-left): short dark legs, olive
    // tube with sunshade + eyepiece, aimed right-forward toward the geese.
    let leg_col = [0.055, 0.06, 0.065];
    let leg_top = Vec3::new(x - 0.01, y + 0.47, z - 0.05);
    let feet = [(-0.42f32, 0.28f32), (0.40, 0.30), (-0.03, -0.44)];
    for (fx, fz) in feet {
        cylinder_colored(&mut out, leg_top, Vec3::new(x + fx, y - 0.02, z + fz),
                         0.026, 0.016, leg_col, [0.10, 0.10, 0.11], 7);
    }
    // Spreader brace between the three legs at 1/3 height.
    for i in 0..3usize {
        let (ax, az) = feet[i];
        let (bx, bz) = feet[(i + 1) % 3];
        cylinder_colored(&mut out,
            Vec3::new(x + ax * 0.62, y + 0.15, z + az * 0.62),
            Vec3::new(x + bx * 0.62, y + 0.15, z + bz * 0.62),
            0.010, 0.010, leg_col, leg_col, 4);
    }
    // Tripod head + mount.
    cylinder_colored(&mut out, leg_top, leg_top + Vec3::new(0.0, 0.11, 0.03), 0.055, 0.042,
                     [0.08, 0.085, 0.09], [0.12, 0.125, 0.13], 8);
    // Scope tube: eyepiece (near left) -> objective (far right, into the field).
    let ep = Vec3::new(x - 0.21, y + 0.58, z + 0.17);
    let obj = Vec3::new(x + 0.21, y + 0.70, z - 0.31);
    let axis = (obj - ep).normalize_or_zero();
    cylinder_colored(&mut out, ep + axis * 0.10, obj - axis * 0.05, 0.070, 0.082,
                     [0.17, 0.21, 0.17], [0.24, 0.30, 0.23], 14);
    // Objective hood (sunshade) + eyepiece barrel and eyecup.
    cylinder_colored(&mut out, obj - axis * 0.05, obj + axis * 0.13, 0.090, 0.094,
                     [0.14, 0.18, 0.14], [0.18, 0.23, 0.18], 14);
    cylinder_colored(&mut out, ep - axis * 0.06, ep + axis * 0.10, 0.040, 0.048,
                     [0.07, 0.075, 0.075], [0.10, 0.11, 0.11], 10);
    // Focus collar ring.
    cylinder_colored(&mut out, ep + axis * 0.30, ep + axis * 0.36, 0.078, 0.078,
                     [0.10, 0.105, 0.10], [0.10, 0.105, 0.10], 12);

    // ---- Hide timber frame: 3-plank posts pushed outward (opening ~80% width)
    let gy = terrain.sample_height(0.0, 0.5);
    let mut srng = Lcg(0x5EED_0001);
    let post_c = [0.31, 0.25, 0.19];
    for fx in [-2.75f32, 2.75] {
        for sidx in 0..3 {
            let px = fx + (sidx as f32 - 1.0) * 0.24;
            let tint = 0.80 + 0.34 * srng.next_f32();
            let c = scale_col(post_c, tint);
            face_col(&mut out,
                Vec3::new(px-0.115, gy-0.3, 0.55), Vec3::new(px+0.115, gy-0.3, 0.55),
                Vec3::new(px+0.115, gy+3.1, 0.55), Vec3::new(px-0.115, gy+3.1, 0.55),
                ao_at(c,gy-0.3,gy-0.3,gy+3.1), ao_at(c,gy-0.3,gy-0.3,gy+3.1), c, c);
        }
    }
    // Red-ochre peeled paint strip on the inner edge of the left post (ref 01).
    face_col(&mut out,
        Vec3::new(-2.39, gy-0.3, 0.56), Vec3::new(-2.25, gy-0.3, 0.56),
        Vec3::new(-2.25, gy+3.1, 0.56), Vec3::new(-2.39, gy+3.1, 0.56),
        [0.46,0.17,0.11],[0.40,0.15,0.10],[0.44,0.18,0.12],[0.40,0.16,0.11]);
    // Top beam + bottom sill (weathered planks horizontal) spanning the posts.
    for (by, bh) in [(gy+3.05, 0.34f32), (gy-0.28, 0.30)] {
        for sidx in 0..18 {
            let px = -3.15 + sidx as f32 * 0.35;
            let tint = 0.80 + 0.32 * srng.next_f32();
            let c = scale_col([0.34, 0.26, 0.19], tint);
            face_col(&mut out,
                Vec3::new(px, by, 0.55), Vec3::new(px, by+bh, 0.55),
                Vec3::new(px+0.34, by+bh, 0.55), Vec3::new(px+0.34, by, 0.55),
                c, scale_col(c,1.08), scale_col(c,1.08), c);
        }
    }
    // Iron latch on the inner face of the left post.
    cylinder_colored(&mut out, Vec3::new(-2.34, gy+1.52, 0.60), Vec3::new(-2.17, gy+1.46, 0.67),
                     0.032, 0.026, [0.12,0.11,0.11],[0.16,0.15,0.15], 8);
    cylinder_colored(&mut out, Vec3::new(-2.36, gy+1.40, 0.60), Vec3::new(-2.36, gy+1.63, 0.60),
                     0.035, 0.035, [0.13,0.12,0.12],[0.15,0.14,0.14], 8);
    // Table left foreground + thermos + notebook (ref bottom-left)
    let ty = gy + 0.62;
    face_col(&mut out,
        Vec3::new(-2.5, ty, 1.15), Vec3::new(-2.5, ty, 0.35),
        Vec3::new(-1.45, ty, 0.35), Vec3::new(-1.45, ty, 1.15),
        [0.38,0.28,0.18],[0.42,0.31,0.20],[0.42,0.31,0.20],[0.38,0.28,0.18]);
    cylinder_colored(&mut out, Vec3::new(-2.28, ty, 0.95), Vec3::new(-2.28, ty+0.30, 0.95),
                     0.075, 0.070, [0.62,0.64,0.66],[0.72,0.74,0.76], 16);
    cylinder_colored(&mut out, Vec3::new(-2.28, ty+0.30, 0.95), Vec3::new(-2.28, ty+0.36, 0.95),
                     0.072, 0.060, [0.45,0.47,0.49],[0.55,0.57,0.59], 16);
    face_col(&mut out,
        Vec3::new(-2.05, ty+0.015, 1.02), Vec3::new(-2.05, ty+0.015, 0.72),
        Vec3::new(-1.72, ty+0.015, 0.72), Vec3::new(-1.72, ty+0.015, 1.02),
        [0.20,0.26,0.18],[0.23,0.30,0.20],[0.23,0.30,0.20],[0.20,0.26,0.18]);
    out
}

/// Barnacle geese (ref 01): black neck, white cheek patch, grey barred body,
/// pale belly. Foreground individuals stand upright just beyond the mud track;
/// the rest of the ~40-bird flock grazes/scatters across the meadow.
pub(crate) fn build_geese(terrain: &Terrain) -> Vec<Vertex> {
    let mut out = Vec::new();
    let mut rng = Lcg(0xB17A_C1E5);
    let draw_goose = |out: &mut Vec<Vertex>, x: f32, z: f32, yaw: f32, gy: f32, sc: f32, grazing: bool| {
        let y = gy + 0.42 * sc;
        let (sy, cy) = (yaw.sin(), yaw.cos());
        let rot = |lx: f32, ly: f32, lz: f32| Vec3::new(x + (lx * cy - lz * sy) * sc, y + ly * sc, z + (lx * sy + lz * cy) * sc);
        // Legs + feet shadow blob
        for lz in [-0.09f32, 0.09] {
            cylinder_colored(out, rot(0.0, -0.18, lz), rot(0.02, -0.42, lz),
                             0.022 * sc, 0.018 * sc, [0.10,0.10,0.10], [0.12,0.12,0.12], 5);
        }
        // Body: pale belly to grey barred back (two stacked ellipsoids)
        ellipsoid_colored(out, rot(0.0,0.0,0.0), Vec3::new(0.46,0.27,0.24) * sc,
                          [0.80,0.79,0.74], [0.42,0.44,0.43]);
        ellipsoid_colored(out, rot(-0.04,0.13,0.0), Vec3::new(0.42,0.20,0.22) * sc,
                          [0.38,0.40,0.39], [0.30,0.32,0.31]);
        // Folded wings both sides, barred pale edge
        for lz in [-0.20f32, 0.20] {
            ellipsoid_colored(out, rot(-0.08,0.10,lz), Vec3::new(0.36,0.13,0.07) * sc,
                              [0.52,0.54,0.52], [0.34,0.36,0.35]);
        }
        // Tail, black with pale fringe
        ellipsoid_colored(out, rot(-0.48,0.08,0.0), Vec3::new(0.20,0.09,0.13) * sc,
                          [0.12,0.12,0.12], [0.20,0.20,0.19]);
        // Black neck: standing = upright column, grazing = lowered to the grass.
        let (h0, n1, n2, head, hlx, hly) = if grazing {
            (rot(0.30,0.02,0.0), rot(0.42,0.10,0.0), rot(0.58,-0.16,0.0), rot(0.66,-0.30,0.0), 0.66f32, -0.30f32)
        } else {
            (rot(0.30,0.04,0.0), rot(0.34,0.24,0.0), rot(0.36,0.44,0.0), rot(0.37,0.60,0.0), 0.37f32, 0.60f32)
        };
        cylinder_colored(out, h0, n1, 0.085 * sc, 0.068 * sc, [0.06,0.06,0.06], [0.07,0.07,0.07], 8);
        cylinder_colored(out, n1, n2, 0.068 * sc, 0.052 * sc, [0.06,0.06,0.06], [0.07,0.07,0.07], 8);
        cylinder_colored(out, n2, head, 0.052 * sc, 0.045 * sc, [0.06,0.06,0.06], [0.07,0.07,0.07], 8);
        // Head: dark crown/nape, pale face.
        ellipsoid_colored(out, head, Vec3::new(0.125,0.105,0.10) * sc,
                          [0.90,0.89,0.85], [0.13,0.13,0.13]);
        // White cheek patches on both sides of the face.
        for s in [-1.0f32, 1.0] {
            ellipsoid_colored(out, rot(hlx + 0.015, hly - 0.012, s * 0.070),
                              Vec3::new(0.062,0.058,0.040) * sc,
                              [0.93,0.92,0.88], [0.90,0.89,0.85]);
        }
        // Bill
        let (bx, by) = if grazing { (0.10f32, -0.14f32) } else { (0.16, -0.02) };
        let bill_end = rot(hlx + bx, hly + by, 0.0);
        cylinder_colored(out, head, bill_end, 0.038 * sc, 0.012 * sc, [0.06,0.06,0.06], [0.08,0.08,0.08], 6);
    };

    // Foreground individuals (ref 01): large, standing upright beyond the track.
    let fg: [(f32, f32, f32, bool); 7] = [
        (1.05, -13.7, 0.55, true),
        (3.85, -14.9, -0.35, true),
        (-1.15, -14.2, 0.95, false),
        (5.90, -15.6, 0.25, true),
        (2.45, -16.6, 1.45, true),
        (7.60, -13.6, -0.65, false),
        (-2.75, -13.5, 0.30, true),
    ];
    for (fx, fz, fyaw, standing) in fg {
        let gy = terrain.sample_height(fx, fz);
        draw_goose(&mut out, fx, fz, fyaw, gy, 1.30, !standing);
    }
    // m22: near-bank foreground individuals between the camera and the ditch
    // (ref 01 has 3-4 large birds in the lower-centre/right of the frame).
    for (fx, fz, fyaw, standing, fsc) in [
        (2.75, -4.35, -0.55, false, 1.35),
        (0.55, -4.70, 0.40, true, 1.30),
        (5.20, -5.20, -0.20, true, 1.30),
    ] {
        let gy = terrain.sample_height(fx, fz);
        draw_goose(&mut out, fx, fz, fyaw, gy, fsc, !standing);
    }
    // Rest of the flock (40 birds total like ref 01).
    for i in 0..33u32 {
        let (x, z) = if i < 9 {
            (2.0 + rng.next_f32() * 20.0, -16.0 - rng.next_f32() * 10.0)
        } else {
            (-28.0 + rng.next_f32() * 58.0, -17.0 - rng.next_f32() * 27.0)
        };
        let gy = terrain.sample_height(x, z);
        let yaw = rng.next_f32() * std::f32::consts::TAU;
        let grazing = i % 3 != 0;
        draw_goose(&mut out, x, z, yaw, gy, 1.0, grazing);
    }
    // Three distant birds in sky (ref top-right), simple dark chevrons.
    let gy = terrain.sample_height(30.0, -80.0);
    for (bx, by, bz) in [(34.0,26.0,-95.0),(38.0,27.5,-98.0),(42.0,29.0,-101.0)] {
        let c = Vec3::new(bx, gy + by, bz);
        for sgn in [-1.0f32, 1.0] {
            cylinder_colored(&mut out, c, c + Vec3::new(sgn*0.9, 0.28, 0.15),
                             0.05, 0.02, [0.10,0.11,0.12],[0.10,0.11,0.12], 4);
        }
    }
    out
}

/// Dense mixed forest horizon (ref 01): layered spruce wall + ragged yellow-green
/// birch crowns (no lollipop spheres), four rows rising away from the meadow.
pub(crate) fn build_treeline(terrain: &Terrain) -> Vec<Vertex> {
    let mut out = Vec::new();
    let mut rng = Lcg(0xF0E5_7A11);
    let rows = 4u32;
    let count = 230u32;
    for row in 0..rows {
        for i in 0..count {
            let x = -132.0 + (i as f32 / (count - 1) as f32) * 264.0 + (rng.next_f32() - 0.5) * 2.6;
            let z = -64.0 - row as f32 * 15.0 - rng.next_f32() * 8.0;
            let y = terrain.sample_height(x, z) - 0.3;
            let h = (10.5 + rng.next_f32() * 7.5) * (1.0 + row as f32 * 0.09);
            // Birch stands cluster in the front rows / clearings; spruce fills behind.
            let edge = 0.5 + 0.5 * (x * 0.045 + row as f32 * 0.9).sin();
            let birch_p = (0.42 - 0.09 * row as f32) * (0.55 + 0.9 * edge);
            if rng.next_f32() < birch_p {
                cylinder_colored(&mut out, Vec3::new(x, y, z), Vec3::new(x, y + h * 0.55, z),
                                 0.17, 0.075, [0.80, 0.78, 0.70], [0.86, 0.84, 0.76], 5);
                let clumps = 4u32;
                for k in 0..clumps {
                    let t = k as f32 / (clumps - 1) as f32;
                    let rad = 1.0 - 0.38 * t;
                    let cx2 = x + (rng.next_f32() - 0.5) * 1.8 * rad;
                    let cz2 = z + (rng.next_f32() - 0.5) * 1.8 * rad;
                    let cy2 = y + h * (0.58 + 0.40 * t) + (rng.next_f32() - 0.5) * 0.6;
                    let rx = (0.85 + 0.45 * rng.next_f32()) * rad;
                    ellipsoid_lowpoly(&mut out, Vec3::new(cx2, cy2, cz2),
                        Vec3::new(rx, rx * 1.55 + 0.3, rx),
                        [0.17, 0.26, 0.11], [0.46, 0.52, 0.22]);
                }
            } else {
                cylinder_colored(&mut out, Vec3::new(x, y, z), Vec3::new(x, y + h * 0.26, z),
                                 0.21, 0.12, [0.22, 0.17, 0.12], [0.26, 0.20, 0.14], 5);
                // 5 ragged cone tiers, slightly offset, tapering to the tip.
                let tiers = 5u32;
                for k in 0..tiers {
                    let t = k as f32 / (tiers - 1) as f32;
                    let base_y = y + h * (0.16 + 0.60 * t);
                    let ox = (rng.next_f32() - 0.5) * 0.5;
                    let oz = (rng.next_f32() - 0.5) * 0.5;
                    let r = (2.5 * (1.0 - 0.62 * t) + 0.35) * (0.85 + rng.next_f32() * 0.3);
                    cone_colored(&mut out, Vec3::new(x + ox, base_y, z + oz), r, h * (0.34 - 0.10 * t),
                                 [0.045, 0.10, 0.07], [0.10, 0.20, 0.13], 8);
                }
            }
        }
    }
    out
}

// ---------------------------------------------------------------------------
// Grass (LOD by distance: dense near the start camera, sparser to 45 m, none beyond)
// ---------------------------------------------------------------------------

pub(crate) fn build_grass(terrain: &Terrain) -> (Vec<Vertex>, usize) {
    let mut out = Vec::new();
    let mut rng = Lcg(0x9E37_79B9);
    let tuft_count = 5200u32; // m22: lower + sparser so ditch / ruts / geese read
    let mut placed = 0u32;
    for _ in 0..tuft_count {
        // Disk scatter biased toward the camera start; no inner clearing ring (spawn nest fix).
        let u = rng.next_f32();
        let r = 0.12 + 44.88 * u.powf(1.7);
        let theta = rng.next_f32() * std::f32::consts::TAU;
        let x = r * theta.cos();
        let z = 3.0 + r * theta.sin();
        // Keep the barn footprint and the post base clear.
        if (x - BARN_X).abs() < 6.2 && (z - BARN_Z).abs() < 4.6 { continue; }
        if (x - POST_X).hypot(z - POST_Z) < 0.9 { continue; }
        let ground = terrain.sample_height(x, z);
        if ground < WATER_LEVEL_M + 0.15 { continue; }
        if (z + 6.2).abs() < 1.0 || (z + 11.5).abs() < 1.3 { continue; } // keep ditch/track clear, ref 01
        let shade = 0.84 + 0.34 * rng.next_f32();
        for b in 0..3u32 {
            let ang = placed as f32 * 2.399 + b as f32 * 2.094;
            let dx = ang.cos();
            let dz = ang.sin();
            let sx = -dz;
            let sz = dx;
            let w = 0.040 + 0.028 * rng.next_f32();
            let h = (0.10 + 0.13 * rng.next_f32()) * (0.85 + 0.0015 * r.min(40.0));
            let lean = 0.10 * h;
            let straw = if rng.next_f32() < 0.38 { 1.0 } else { 0.0 };
            let base_c = [(0.11 + 0.20 * straw) * shade, (0.22 + 0.13 * straw) * shade, 0.09 * shade];
            let tip_c = [(0.36 + 0.24 * straw) * shade, 0.56 * shade, 0.20 * shade];
            let p0 = Vec3::new(x - sx * w, ground + 0.01, z - sz * w);
            let p1 = Vec3::new(x + sx * w, ground + 0.01, z + sz * w);
            let tip = Vec3::new(x + dx * lean, ground + h, z + dz * lean);
            let n = Vec3::Y.to_array();
            out.push(Vertex::new(p0.to_array(), n, base_c));
            out.push(Vertex::new(p1.to_array(), n, base_c));
            out.push(Vertex::new(tip.to_array(), n, tip_c));
        }
        placed += 1;
    }

    // Spawn-point ground detail: short trampled grass + muddy patches fill the
    // former 1.2 m clearing disk so the feet read as meadow, not a nest ring.
    for _ in 0..900u32 {
        let r = 2.4 * rng.next_f32().sqrt();
        let theta = rng.next_f32() * std::f32::consts::TAU;
        let x = r * theta.cos();
        let z = 3.0 + r * theta.sin();
        let ground = terrain.sample_height(x, z);
        let shade = 0.78 + 0.36 * rng.next_f32();
        for b in 0..3u32 {
            let ang = rng.next_f32() * std::f32::consts::TAU + b as f32 * 2.094;
            let (dx, dz) = (ang.cos(), ang.sin());
            let w = 0.045 + 0.03 * rng.next_f32();
            let h = 0.08 + 0.15 * rng.next_f32();
            let straw = if rng.next_f32() < 0.45 { 1.0 } else { 0.0 };
            let base_c = [(0.13 + 0.18 * straw) * shade, (0.20 + 0.11 * straw) * shade, 0.09 * shade];
            let tip_c = [(0.32 + 0.24 * straw) * shade, 0.48 * shade, 0.18 * shade];
            let n = Vec3::Y.to_array();
            out.push(Vertex::new([x - dz * w, ground + 0.01, z + dx * w], n, base_c));
            out.push(Vertex::new([x + dz * w, ground + 0.01, z - dx * w], n, base_c));
            out.push(Vertex::new([x + dx * h * 0.35, ground + h, z + dz * h * 0.35], n, tip_c));
        }
    }
    for _ in 0..70u32 {
        let r = 2.2 * rng.next_f32().sqrt();
        let theta = rng.next_f32() * std::f32::consts::TAU;
        let (cx, cz) = (r * theta.cos(), 3.0 + r * theta.sin());
        let lift = 0.006 + 0.006 * rng.next_f32();
        let ground = terrain.sample_height(cx, cz) + lift;
        let rad = 0.10 + 0.20 * rng.next_f32();
        let mud = [0.30 + 0.10 * rng.next_f32(), 0.25 + 0.07 * rng.next_f32(), 0.16];
        let n = Vec3::Y.to_array();
        for k in 0..6u32 {
            let a0 = k as f32 * std::f32::consts::TAU / 6.0;
            let a1 = (k + 1) as f32 * std::f32::consts::TAU / 6.0;
            let (x0, z0) = (cx + a0.cos() * rad, cz + a0.sin() * rad * 0.7);
            let (x1, z1) = (cx + a1.cos() * rad, cz + a1.sin() * rad * 0.7);
            out.push(Vertex::new([cx, ground, cz], n, mud));
            out.push(Vertex::new([x1, terrain.sample_height(x1, z1) + lift, z1], n, mud));
            out.push(Vertex::new([x0, terrain.sample_height(x0, z0) + lift, z0], n, mud));
        }
    }
    // Dry reed bank along foreground ditch z~-6.2 (ref): sparser + shorter,
    // kept on the two banks so the water strip itself stays visible.
    for i in 0..800u32 {
        let x = -30.0 + rng.next_f32() * 60.0;
        let side = if i % 2 == 0 { -1.0 } else { 1.0 };
        let z = -6.2 + side * (1.02 + rng.next_f32() * 0.55) + (x * 0.06).sin() * 0.4;
        let ground = terrain.sample_height(x, z);
        let h = 0.28 + rng.next_f32() * 0.42;
        let lean = (rng.next_f32() - 0.5) * 0.35;
        let w = 0.028 + rng.next_f32() * 0.02;
        let straw = 0.75 + rng.next_f32() * 0.45;
        let base_c = [0.42*straw, 0.34*straw, 0.18*straw];
        let tip_c = [0.66*straw, 0.55*straw, 0.30*straw];
        let n = Vec3::Y.to_array();
        out.push(Vertex::new([x-w, ground, z], n, base_c));
        out.push(Vertex::new([x+w, ground, z], n, base_c));
        out.push(Vertex::new([x+lean, ground+h, z+lean*0.4], n, tip_c));
    }
    let triangles = out.len() / 3;
    (out, triangles)
}

// ---------------------------------------------------------------------------
// 3104 replay geometry (illustrative compressed projection; gaps never bridged)
// ---------------------------------------------------------------------------

/// Real-world extras (autumn migration, North Karelia): weathered split-rail
/// pasture fence, contoured twin-track farm lane with centre grass crown,
/// boardwalk with timber stringers, signpost with pitched hood, and concrete culvert.
fn build_real_world_extras(terrain: &Terrain, skip_tower: bool) -> Vec<Vertex> {
    let mut out = Vec::new();
    let mut rng = Lcg(0x5eed_2026);
    let wood = [0.30, 0.23, 0.16];
    let grey_wood = [0.42, 0.39, 0.34];
    let moss_base = [0.16, 0.22, 0.11];

    // 1. Weathered Finnish split-rail fence: slightly leaning cedar posts with mossy bases, bevelled top & twin split rails.
    for i in 0..18 {
        let t = i as f32 / 17.0;
        let x = -28.0 + t * 34.0;
        let z = -18.0 - t * 10.0;
        let y = terrain.sample_height(x, z);
        let lean_x = (rng.next_f32() - 0.5) * 0.10;
        let lean_z = (rng.next_f32() - 0.5) * 0.08;
        cylinder_colored(
            &mut out,
            Vec3::new(x, y - 0.08, z),
            Vec3::new(x + lean_x * 0.3, y + 0.24, z + lean_z * 0.3),
            0.062,
            0.056,
            moss_base,
            wood,
            6,
        );
        cylinder_colored(
            &mut out,
            Vec3::new(x + lean_x * 0.3, y + 0.24, z + lean_z * 0.3),
            Vec3::new(x + lean_x, y + 1.06, z + lean_z),
            0.056,
            0.044,
            wood,
            grey_wood,
            6,
        );
        if i < 17 {
            let t2 = (i + 1) as f32 / 17.0;
            let x2 = -28.0 + t2 * 34.0;
            let z2 = -18.0 - t2 * 10.0;
            let y2 = terrain.sample_height(x2, z2);
            for (ri, h) in [0.44f32, 0.80].iter().enumerate() {
                let sag = if (i + ri) % 3 == 0 { -0.03 } else { 0.02 };
                let xm = (x + x2) * 0.5;
                let zm = (z + z2) * 0.5;
                let ym = (y + y2) * 0.5 + h + sag;
                cylinder_colored(&mut out, Vec3::new(x, y + h, z), Vec3::new(xm, ym, zm), 0.033, 0.031, grey_wood, wood, 5);
                cylinder_colored(&mut out, Vec3::new(xm, ym, zm), Vec3::new(x2, y2 + h + 0.03, z2), 0.031, 0.033, wood, grey_wood, 5);
            }
        }
    }

    // 2. Contoured twin-track Nordic farm road (replaces flat single grey strip):
    //    weathered outer shoulders -> crushed granite wheel tracks -> raised mossy grass crown in centre.
    let road_prof: [(f32, f32, [f32; 3]); 7] = [
        (-1.68, 0.005, [0.24, 0.27, 0.16]), // outer grass verge
        (-1.12, 0.024, [0.39, 0.36, 0.31]), // left gravel track
        (-0.46, 0.022, [0.36, 0.33, 0.28]), // inner track edge
        ( 0.00, 0.038, [0.25, 0.30, 0.16]), // raised centre grass strip
        ( 0.46, 0.022, [0.36, 0.33, 0.28]), // inner track edge
        ( 1.12, 0.024, [0.39, 0.36, 0.31]), // right gravel track
        ( 1.68, 0.005, [0.24, 0.27, 0.16]), // outer grass verge
    ];
    for i in 0..28 {
        let t0 = i as f32 / 28.0;
        let t1 = (i + 1) as f32 / 28.0;
        let curve0 = (t0 * 5.2).sin() * 0.65;
        let curve1 = (t1 * 5.2).sin() * 0.65;
        let (x0, z0) = (14.0 + t0 * 10.0 + curve0, 2.0 - t0 * 70.0);
        let (x1, z1) = (14.0 + t1 * 10.0 + curve1, 2.0 - t1 * 70.0);
        let shade0 = 0.92 + 0.14 * (i as f32 * 1.7).sin();
        let shade1 = 0.92 + 0.14 * ((i + 1) as f32 * 1.7).sin();
        for k in 0..(road_prof.len() - 1) {
            let (ox_a, hy_a, ca) = road_prof[k];
            let (ox_b, hy_b, cb) = road_prof[k + 1];
            let p0 = Vec3::new(x0 + ox_a, terrain.sample_height(x0 + ox_a, z0) + hy_a, z0);
            let p1 = Vec3::new(x0 + ox_b, terrain.sample_height(x0 + ox_b, z0) + hy_b, z0);
            let p2 = Vec3::new(x1 + ox_b, terrain.sample_height(x1 + ox_b, z1) + hy_b, z1);
            let p3 = Vec3::new(x1 + ox_a, terrain.sample_height(x1 + ox_a, z1) + hy_a, z1);
            face_col(
                &mut out,
                p0, p1, p2, p3,
                scale_col(ca, shade0),
                scale_col(cb, shade0),
                scale_col(cb, shade1),
                scale_col(ca, shade1),
            );
        }
    }

    // 3. Bird tower fallback (only if M06 GLB failed).
    if !skip_tower {
        let (tx, tz) = (-34.0f32, -52.0f32);
        let ty = terrain.sample_height(tx, tz);
        for (dx, dz) in [(-1.2, -1.2), (1.2, -1.2), (-1.2, 1.2), (1.2, 1.2)] {
            cylinder_colored(&mut out, Vec3::new(tx + dx, ty - 0.2, tz + dz), Vec3::new(tx + dx * 0.8, ty + 5.2, tz + dz * 0.8), 0.09, 0.08, wood, wood, 6);
        }
        face_col(&mut out, Vec3::new(tx - 1.7, ty + 5.2, tz - 1.5), Vec3::new(tx + 1.7, ty + 5.2, tz - 1.5),
            Vec3::new(tx + 1.7, ty + 7.0, tz - 1.5), Vec3::new(tx - 1.7, ty + 7.0, tz - 1.5), wood, wood, grey_wood, grey_wood);
        cone_colored(&mut out, Vec3::new(tx, ty + 7.0, tz), 2.4, 1.1, [0.30, 0.28, 0.26], [0.38, 0.36, 0.34], 4);
    }

    // 4. Foreground left duckboard trail (2 parallel split-pine planks + dark wet sleepers underneath) & nature-reserve sign.
    let (sx, sz) = (-6.5f32, -4.0f32);
    let sy = terrain.sample_height(sx, sz);
    cylinder_colored(&mut out, Vec3::new(sx, sy - 0.05, sz), Vec3::new(sx, sy + 1.62, sz), 0.048, 0.042, moss_base, wood, 6);
    // Wooden sign frame + blue-green reserve plaque + small pitched rain cap
    face_col(&mut out, Vec3::new(sx - 0.03, sy + 1.20, sz - 0.02), Vec3::new(sx + 0.82, sy + 1.20, sz - 0.02),
        Vec3::new(sx + 0.82, sy + 1.54, sz - 0.02), Vec3::new(sx - 0.03, sy + 1.54, sz - 0.02), wood, wood, grey_wood, grey_wood);
    face_col(&mut out, Vec3::new(sx + 0.02, sy + 1.24, sz + 0.005), Vec3::new(sx + 0.77, sy + 1.24, sz + 0.005),
        Vec3::new(sx + 0.77, sy + 1.50, sz + 0.005), Vec3::new(sx + 0.02, sy + 1.50, sz + 0.005),
        [0.13, 0.25, 0.34], [0.13, 0.25, 0.34], [0.17, 0.31, 0.42], [0.17, 0.31, 0.42]);
    face_col(&mut out, Vec3::new(sx - 0.06, sy + 1.55, sz + 0.08), Vec3::new(sx + 0.85, sy + 1.55, sz + 0.08),
        Vec3::new(sx + 0.85, sy + 1.59, sz - 0.08), Vec3::new(sx - 0.06, sy + 1.59, sz - 0.08), grey_wood, grey_wood, wood, wood);

    // Split-plank Finnish duckboard (pitkospuut): two narrow weathered planks side-by-side on cross-sleepers
    for i in 0..14 {
        let z = 1.4 - i as f32 * 0.56;
        let x = -5.2 + (i as f32 * 0.35).sin() * 0.12;
        let gy = terrain.sample_height(x, z);
        if i % 2 == 0 {
            cylinder_colored(&mut out, Vec3::new(x - 0.38, gy + 0.05, z - 0.24), Vec3::new(x + 0.38, gy + 0.05, z - 0.24),
                0.045, 0.045, [0.20, 0.17, 0.14], [0.24, 0.20, 0.16], 5);
        }
        for side in [-0.15f32, 0.15] {
            let c0 = scale_col(grey_wood, 0.90 + 0.18 * ((i as f32 * 2.3 + side).sin() * 0.5 + 0.5));
            let c1 = scale_col(wood, 0.92 + 0.14 * ((i as f32 * 1.7 - side).cos() * 0.5 + 0.5));
            let px = x + side;
            let py = gy + 0.11;
            // Top plank face + side thickness lip
            face_col(&mut out, Vec3::new(px - 0.11, py, z), Vec3::new(px + 0.11, py, z),
                Vec3::new(px + 0.11, py, z - 0.53), Vec3::new(px - 0.11, py, z - 0.53), c0, c0, c1, c1);
            face_col(&mut out, Vec3::new(px + 0.11, py - 0.035, z), Vec3::new(px + 0.11, py - 0.035, z - 0.53),
                Vec3::new(px + 0.11, py, z - 0.53), Vec3::new(px + 0.11, py, z), wood, wood, c0, c0);
        }
    }

    // Concrete ditch culvert under farm road with dark hollow end openings & mossy stone headwall
    let cul_y0 = terrain.sample_height(15.2, -12.0) + 0.14;
    let cul_y1 = terrain.sample_height(18.4, -12.0) + 0.14;
    cylinder_colored(&mut out, Vec3::new(15.1, cul_y0, -12.0), Vec3::new(18.5, cul_y1, -12.0),
        0.26, 0.26, [0.36, 0.37, 0.36], [0.30, 0.31, 0.30], 12);
    cylinder_colored(&mut out, Vec3::new(15.08, cul_y0, -12.0), Vec3::new(15.12, cul_y0, -12.0),
        0.21, 0.21, [0.05, 0.06, 0.06], [0.05, 0.06, 0.06], 10);
    out
}


fn build_replay_scene(track: &Track, layout: &ReplayLayout) -> (Vec<Vertex>, usize) {
    let mut out = Vec::new();
    let fixes = track.fixes();
    let line = [0.98, 0.72, 0.25];
    for segment in ReplayLayout::segments(track) {
        for pair in segment.windows(2) {
            let a = &fixes[pair[0]];
            let b = &fixes[pair[1]];
            let pa = layout.scene_pos(a.lat_deg, a.lon_deg);
            let pb = layout.scene_pos(b.lat_deg, b.lon_deg);
            // Fine guide below the actor. The recorded fixes stay on the
            // timeline/map; large beads would obscure the real 3D model.
            let offset = Vec3::Y * 0.55;
            cylinder_colored(&mut out, pa-offset, pb-offset, 0.045, 0.045, line, line, 6);
        }
    }
    let triangles = out.len() / 3;
    (out, triangles)
}

#[wasm_bindgen]
pub fn martini_benchmark_json() -> String {
    const EXTENT_M: f32 = 9_126.2617;
    let bounds = TileBounds { min_x: 0.0, max_x: EXTENT_M, min_z: 0.0, max_z: EXTENT_M };
    let grid = HeightGrid::from_le_bytes(129, HEIGHT_BYTES)
        .expect("bundled real DEM grid must be valid");
    let sample_count = (grid.size() * grid.size()) as usize;
    let rtin = crate::terrain::MartiniRtin::new(grid);
    let entries = [0.0_f32, 0.5, 1.0, 2.0, 5.0, 10.0]
        .into_iter()
        .map(|threshold| {
            let mesh = rtin.generate(bounds, threshold);
            let error = rtin.measure_error(&mesh);
            format!(
                r#"{{"threshold_m":{:.1},"triangles":{},"sample_count":{},"p95_abs_m":{:.3},"max_abs_m":{:.3},"xy_index_bytes":{},"full_position_index_bytes":{}}}"#,
                threshold,
                mesh.triangle_count(),
                error.sample_count,
                error.p95_abs_m,
                error.max_abs_m,
                mesh.vertex_and_index_bytes(),
                mesh.position_and_index_bytes(),
            )
        })
        .collect::<Vec<_>>()
        .join(",");
    format!(
        r#"{{"grid_side":129,"full_regular_grid_triangles":32768,"sample_count":{},"spacing_m":71.29892,"extent_m":{:.4},"entries":[{}]}}"#,
        sample_count, EXTENT_M, entries
    )
}