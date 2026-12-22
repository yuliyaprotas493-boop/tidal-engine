//! M01-M10 rough models loaded from Blender GLB files (`../assets/models/`).
//!
//! Single writer: M01-M10 integration only. The m24 lane table lives in
//! `lanes.rs` and the m23 procedural modules live under `src/scene/`; this
//! module is additive and never rewrites those files.
//!
//! Runtime model:
//!   * fetch + parse LOD0 and LOD1 GLB for every enabled asset (via `glb.rs`),
//!   * bake each placement into two world-space triangle buffers (metres, +Y up),
//!   * the renderer picks LOD0 when the camera is near the placement and LOD1
//!     when it is far (`ModelLodGpu::choose`), so both GPU buffers stay resident.
//!   * failed assets leave their flag false and the app keeps the procedural
//!     fallback for that asset instead of drawing an empty / black frame.
//!
//! M02 is loaded as the static bind-pose mesh only. Its `Flap / Glide / Turn`
//! skinned animations stay in the GLB and are NOT played in the main scene.

use crate::glb::parse_glb;
use crate::render::{SceneMesh, Vertex};
use crate::terrain::Terrain;
use glam::Vec3;
use std::collections::HashMap;
use wasm_bindgen::JsCast;
use wasm_bindgen_futures::JsFuture;

/// 1 = visual gate: M01 Standing only + M04 barn + M07 birches.
/// 2 = full batch: all M01-M10 placements (M02 static pose only).
pub const STAGE: u8 = 3;

/// Default LOD switch distance; individual assets override it in `lod_threshold_m`.
pub const LOD_DIST_DEFAULT_M: f32 = 95.0;

const FILES: [(&str, &str, &str); 10] = [
    ("M01", "Field_M01_BarnacleGoose_LOD0.glb.b64", "Field_M01_BarnacleGoose_LOD1.glb.b64"),
    ("M02", "粗模_M02_WhiteFrontedGoose_LOD0.glb", "粗模_M02_WhiteFrontedGoose_LOD1.glb"),
    ("M03", "粗模_M03_GooseFlock_LOD0.glb", "粗模_M03_GooseFlock_LOD1.glb"),
    ("M04", "粗模_M04_RedBarn_LOD0.glb", "粗模_M04_RedBarn_LOD1.glb"),
    ("M05", "粗模_M05_ObservationShedScope_LOD0.glb", "粗模_M05_ObservationShedScope_LOD1.glb"),
    ("M06", "粗模_M06_BirdwatchingTower_LOD0.glb", "粗模_M06_BirdwatchingTower_LOD1.glb"),
    ("M07", "粗模_M07_Birch_LOD0.glb", "粗模_M07_Birch_LOD1.glb"),
    ("M08", "粗模_M08_ScotsPine_LOD0.glb", "粗模_M08_ScotsPine_LOD1.glb"),
    ("M09", "粗模_M09_NorwaySpruce_LOD0.glb", "粗模_M09_NorwaySpruce_LOD1.glb"),
    ("M10", "粗模_M10_AlderWillowShrub_LOD0.glb", "粗模_M10_AlderWillowShrub_LOD1.glb"),
];

/// Which assets loaded + baked successfully; used by app.rs for fallbacks.
#[derive(Clone, Copy, Default)]
pub struct ModelFlags {
    pub m01: bool,
    pub m02: bool,
    pub m03: bool,
    pub m04: bool,
    pub m05: bool,
    pub m06: bool,
    pub m07: bool,
    pub m08: bool,
    pub m09: bool,
    pub m10: bool,
}

impl ModelFlags {
    fn set(&mut self, item: &str) {
        match item {
            "M01" => self.m01 = true,
            "M02" => self.m02 = true,
            "M03" => self.m03 = true,
            "M04" => self.m04 = true,
            "M05" => self.m05 = true,
            "M06" => self.m06 = true,
            "M07" => self.m07 = true,
            "M08" => self.m08 = true,
            "M09" => self.m09 = true,
            "M10" => self.m10 = true,
            _ => {}
        }
    }
}

struct ParsedAsset {
    lod0: HashMap<String, Vec<Vertex>>,
    lod1: HashMap<String, Vec<Vertex>>,
    trans0: HashMap<String, [f32; 3]>,
    trans1: HashMap<String, [f32; 3]>,
}

struct Spec {
    item: &'static str,
    part: &'static str,
    x: f32,
    z: f32,
    yaw_deg: f32,
    scale: f32,
    y_off: f32,
    ground_anchor: bool,
    use_node_translation: bool,
}

impl Spec {
    fn ground(item: &'static str, part: &'static str, x: f32, z: f32, yaw_deg: f32, scale: f32, y_off: f32) -> Self {
        Self { item, part, x, z, yaw_deg, scale, y_off, ground_anchor: true, use_node_translation: false }
    }
    fn flying(item: &'static str, part: &'static str, x: f32, z: f32, yaw_deg: f32, scale: f32, altitude: f32) -> Self {
        Self { item, part, x, z, yaw_deg, scale, y_off: altitude, ground_anchor: false, use_node_translation: false }
    }
    fn flock(item: &'static str, x: f32, z: f32, yaw_deg: f32, scale: f32, altitude: f32) -> Self {
        Self { item, part: "", x, z, yaw_deg, scale, y_off: altitude, ground_anchor: false, use_node_translation: true }
    }
}

/// World-space triangle buffers for one placement at both LOD levels.
pub struct ModelPlacementVerts {
    pub item: &'static str,
    pub part: &'static str,
    pub center: Vec3,
    pub lod0: Vec<Vertex>,
    pub lod1: Vec<Vertex>,
}

pub struct ModelBundle {
    pub flags: ModelFlags,
    pub placements: Vec<ModelPlacementVerts>,
    pub load_report: String,
}

/// GPU-resident LOD pair for one placement.
pub struct ModelLodGpu {
    pub item: &'static str,
    pub part: String,
    pub center: Vec3,
    pub lod0: SceneMesh,
    pub lod1: SceneMesh,
    pub lod0_tris: usize,
    pub lod1_tris: usize,
}

impl ModelLodGpu {
    pub fn upload(device: &wgpu::Device, p: ModelPlacementVerts) -> Result<Self, &'static str> {
        let lod0_tris = p.lod0.len() / 3;
        let lod1_tris = p.lod1.len() / 3;
        let lod0 = SceneMesh::new(device, &p.lod0)?;
        let lod1 = SceneMesh::new(device, &p.lod1)?;
        Ok(Self { item: p.item, part: p.part.to_string(), center: p.center, lod0, lod1, lod0_tris, lod1_tris })
    }

    /// Per-asset LOD switch distance in metres (visual parameter).
    pub fn lod_threshold_m(&self) -> f32 {
        match self.item {
            "M01" => 42.0,  // small birds: near meadow LOD0, far field LOD1
            "M02" => 70.0,
            "M03" => 90.0,  // 40-bird formation stays LOD0 from the hide
            "M04" => 115.0, // barn landmark at z=-62
            "M05" => 90.0,
            "M06" => 115.0,
            _ => LOD_DIST_DEFAULT_M,
        }
    }

    /// Returns (mesh, used_lod1) for the current camera position.
    pub fn choose(&self, camera: Vec3) -> (&SceneMesh, bool) {
        if camera.distance(self.center) <= self.lod_threshold_m() {
            (&self.lod0, false)
        } else {
            (&self.lod1, true)
        }
    }
}

fn push_m07_specs(v: &mut Vec<Spec>) {
    // Near yellow-green birch cluster left of the barn (ref 01: x -14..+7,
    // z -56..-76, 12-18 m tall). Five distinct variants, varied yaw/scale.
    let near: [(&'static str, f32, f32, f32, f32); 16] = [
        ("Birch_V1_TallSlim", -12.5, -58.5, 20.0, 1.05),
        ("Birch_V4_BroadCrown", -9.2, -62.0, 140.0, 1.00),
        ("Birch_V2_TwinStem", -6.0, -57.0, 65.0, 1.02),
        ("Birch_V5_CurvedSparse", -3.4, -64.5, 210.0, 1.00),
        ("Birch_V4_BroadCrown", -0.8, -59.8, 300.0, 0.98),
        ("Birch_V1_TallSlim", 1.6, -68.0, 90.0, 1.04),
        ("Birch_V3_Leaning", 4.8, -63.0, 170.0, 1.00),
        ("Birch_V5_CurvedSparse", -11.5, -69.0, 40.0, 1.02),
        ("Birch_V2_TwinStem", -7.6, -71.5, 250.0, 1.00),
        ("Birch_V3_Leaning", -2.2, -73.0, 120.0, 1.02),
        ("Birch_V4_BroadCrown", 3.2, -74.5, 15.0, 0.98),
        ("Birch_V3_Leaning", -13.0, -64.0, 200.0, 0.98),
        ("Birch_V2_TwinStem", 6.0, -69.5, 75.0, 1.00),
        ("Birch_V1_TallSlim", -5.0, -66.5, 320.0, 0.97),
        ("Birch_V5_CurvedSparse", 0.8, -63.5, 260.0, 1.03),
        ("Birch_V4_BroadCrown", -10.0, -75.0, 110.0, 1.00),
    ];
    for (part, x, z, yaw, scale) in near {
        v.push(Spec::ground("M07", part, x * 1.2 - 14.0, z - 17.0, yaw, scale * 0.72, -0.08));
    }
    // Far scatter in the right mixed belt (x 28..80, z -70..-95): LOD1 by distance.
    let far: [(&'static str, f32, f32, f32, f32); 6] = [
        ("Birch_V1_TallSlim", 30.0, -74.0, 35.0, 0.92),
        ("Birch_V2_TwinStem", 40.5, -77.5, 155.0, 0.90),
        ("Birch_V3_Leaning", 50.0, -73.5, 260.0, 0.92),
        ("Birch_V4_BroadCrown", 61.0, -78.0, 80.0, 0.88),
        ("Birch_V5_CurvedSparse", 70.5, -82.0, 190.0, 0.90),
        ("Birch_V1_TallSlim", 35.0, -90.0, 300.0, 0.92),
    ];
    for (part, x, z, yaw, scale) in far {
        v.push(Spec::ground("M07", part, x * 1.2 - 14.0, z - 17.0, yaw, scale * 0.72, -0.08));
    }
}

fn build_specs() -> Vec<Spec> {
    let mut v: Vec<Spec> = Vec::new();

    if STAGE == 1 {
        // ---- Stage 1 visual gate: M01 Standing + M04 barn + M07 birches ----
        // M01 hero standing bird left of centre, side profile facing +X (yaw 95 deg).
        v.push(Spec::ground("M01", "BarnacleGoose_Standing", -2.0, -9.8, 95.0, 1.26, 0.0));
        // M04 red barn at the existing barn anchor; long wall faces +Z (camera).
        v.push(Spec::ground("M04", "RedBarn_V1_Intact", 17.0, -62.0, 0.0, 1.0, -0.25));
        return v;
    }

    // ---- M01 barnacle geese on the meadow (ref 01: ~30 standing / grazing) ----
    // Near group (4): z -9.6..-11.4, scale 1.18-1.26 so the 0.6-0.7 m bird reads
    // at the 68 deg vertical FOV.
    let m01_near: [(&'static str, f32, f32, f32, f32); 4] = [
        ("BarnacleGoose_Standing", -2.0, -9.8, 95.0, 1.26),
        ("BarnacleGoose_Foraging", 1.4, -10.9, 60.0, 1.22),
        ("BarnacleGoose_Foraging", 4.6, -9.6, -55.0, 1.20),
        ("BarnacleGoose_Alert", 7.2, -11.4, 80.0, 1.18),
    ];
    for (part, x, z, yaw, scale) in m01_near {
        v.push(Spec::ground("M01", part, x, z, yaw, scale, 0.0));
    }
    // Mid group (10): z -16..-29, mixed poses, avoiding road / fence / bales / barn.
    let m01_mid: [(&'static str, f32, f32, f32, f32); 10] = [
        ("BarnacleGoose_Foraging", 2.8, -16.0, 20.0, 1.08),
        ("BarnacleGoose_Foraging", -4.2, -17.4, 110.0, 1.06),
        ("BarnacleGoose_Standing", 6.4, -18.6, 85.0, 1.10),
        ("BarnacleGoose_Foraging", 10.2, -19.8, -30.0, 1.05),
        ("BarnacleGoose_Foraging", -8.5, -21.0, 65.0, 1.04),
        ("BarnacleGoose_Alert", 0.8, -22.5, 95.0, 1.08),
        ("BarnacleGoose_Foraging", 14.0, -24.2, 75.0, 1.03),
        ("BarnacleGoose_Foraging", 5.4, -25.8, -80.0, 1.04),
        ("BarnacleGoose_Standing", -1.8, -27.6, 100.0, 1.06),
        ("BarnacleGoose_Foraging", 25.0, -29.0, 40.0, 1.02),
    ];
    for (part, x, z, yaw, scale) in m01_mid {
        v.push(Spec::ground("M01", part, x, z, yaw, scale, 0.0));
    }
    // Far group (15): z -31..-54, mostly grazing, sparse against the meadow.
    let m01_far: [(&'static str, f32, f32, f32, f32); 15] = [
        ("BarnacleGoose_Foraging", -14.5, -31.5, 30.0, 1.00),
        ("BarnacleGoose_Foraging", -6.0, -33.8, 115.0, 1.00),
        ("BarnacleGoose_Standing", 3.2, -35.0, 60.0, 1.00),
        ("BarnacleGoose_Foraging", 11.8, -34.6, -45.0, 1.00),
        ("BarnacleGoose_Foraging", -21.0, -36.5, 70.0, 0.98),
        ("BarnacleGoose_Alert", -11.2, -39.0, 100.0, 0.98),
        ("BarnacleGoose_Foraging", 0.4, -41.2, 85.0, 1.00),
        ("BarnacleGoose_Foraging", 8.2, -42.8, 20.0, 1.00),
        ("BarnacleGoose_Standing", 24.8, -39.5, 110.0, 0.98),
        ("BarnacleGoose_Foraging", 31.0, -43.0, 55.0, 0.98),
        ("BarnacleGoose_Foraging", -26.0, -45.0, 10.0, 0.96),
        ("BarnacleGoose_Foraging", 4.2, -49.5, 120.0, 0.98),
        ("BarnacleGoose_Foraging", -4.8, -52.0, 70.0, 0.96),
        ("BarnacleGoose_Foraging", 10.5, -53.5, 35.0, 0.96),
        ("BarnacleGoose_Standing", 33.5, -52.0, 90.0, 0.96),
    ];
    for (part, x, z, yaw, scale) in m01_far {
        v.push(Spec::ground("M01", part, x, z, yaw, scale, 0.0));
    }

    // 草甸只用白颊黑雁（动态6阶段活雁群独立驱动），同时复用已建模的观鸟棚/塔与北欧松云杉林。
    if STAGE == 3 {
        v.push(Spec::ground("M04", "RedBarn_V1_Intact", 17.0, -62.0, 0.0, 1.0, -0.25));
        v.push(Spec::ground("M05", "ObservationShedScope_LOD0", -24.0, -39.5, 29.5, 1.0, -0.05));
        v.push(Spec::ground("M06", "BirdwatchingTower_LOD0", -33.0, -51.0, 25.0, 1.0, -0.10));
        push_m07_specs(&mut v);
        // Curated reusable Scots pines (right mixed belt) & Norway spruces (left conifer wall)
        let m08_curated: [(&'static str, f32, f32, f32, f32); 6] = [
            ("ScotsPine_V1_YoungStraight", 28.5, -68.5, 10.0, 0.95),
            ("ScotsPine_V4_OldBroad", 35.0, -72.0, 130.0, 0.92),
            ("ScotsPine_V2_LeaningWindswept", 42.2, -69.2, 220.0, 0.96),
            ("ScotsPine_V5_TallFlatTop", 49.5, -73.5, 45.0, 0.90),
            ("ScotsPine_V3_ForkedCrown", 31.5, -80.0, 150.0, 0.90),
            ("ScotsPine_V4_OldBroad", 56.0, -78.0, 280.0, 0.88),
        ];
        for (part, x, z, yaw, scale) in m08_curated {
            v.push(Spec::ground("M08", part, x, z, yaw, scale, -0.10));
        }
        let m09_curated: [(&'static str, f32, f32, f32, f32); 6] = [
            ("NorwaySpruce_V1_ClassicCone", -22.0, -67.5, 0.0, 0.88),
            ("NorwaySpruce_V2_TallDense", -29.5, -70.0, 70.0, 0.86),
            ("NorwaySpruce_V5_GiantSpire", -37.0, -67.0, 120.0, 0.84),
            ("NorwaySpruce_V4_OldWide", -45.5, -71.5, 30.0, 0.86),
            ("NorwaySpruce_V3_NarrowSparse", -32.5, -79.0, 15.0, 0.86),
            ("NorwaySpruce_V5_GiantSpire", -48.0, -81.0, 55.0, 0.82),
        ];
        for (part, x, z, yaw, scale) in m09_curated {
            v.push(Spec::ground("M09", part, x, z, yaw, scale, -0.12));
        }
        return v;
    }

    // ---- M02 white-fronted goose: static bind pose only in the day sky ----
    v.push(Spec::flying("M02", "WhiteFrontedGoose_LOD0", 28.0, -50.0, -98.0, 1.00, 21.5));
    v.push(Spec::flying("M02", "WhiteFrontedGoose_LOD0", 33.0, -56.0, -96.0, 1.00, 23.5));
    v.push(Spec::flying("M02", "WhiteFrontedGoose_LOD0", 25.0, -62.0, -100.0, 0.95, 20.0));

    // ---- M03 40-bird formation (GLB node translations carry the V formation) ----
    // Root x=-5, z=-48; node translations span x +-29 m, z -20..+14 m, y 13.5..18.6 m.
    v.push(Spec::flock("M03", -5.0, -48.0, 0.0, 1.0, 0.0));

    // ---- M04 red barn (intact variant) ----
    v.push(Spec::ground("M04", "RedBarn_V1_Intact", 17.0, -62.0, 0.0, 1.0, -0.25));

    // ---- M05 observation shed + spotting scope: exterior hide left-mid field ----
    v.push(Spec::ground("M05", "ObservationShedScope_LOD0", -24.0, -39.5, 29.5, 1.0, -0.05));

    // ---- M06 birdwatching tower: replaces the old procedural tower at (-34,-52) ----
    v.push(Spec::ground("M06", "BirdwatchingTower_LOD0", -33.0, -51.0, 25.0, 1.0, -0.10));

    // V16: Re-enable V14 PBR M07 birches (curved alpha-cutout branch cards +
    // peeling silver-birch bark) and add multi-biome groves across the flight corridor.
    push_m07_specs(&mut v);
    let m07_extra: [(&'static str, f32, f32, f32, f32); 14] = [
        // Western birch-bog margin (breaks up homogeneous spruce wall)
        ("Birch_V1_TallSlim", -42.0, -24.0, 30.0, 0.86),
        ("Birch_V4_BroadCrown", -48.5, -16.0, 145.0, 0.88),
        ("Birch_V2_TwinStem", -38.0, -8.5, 220.0, 0.84),
        ("Birch_V5_CurvedSparse", -45.0, 4.0, 80.0, 0.85),
        ("Birch_V3_Leaning", -34.0, 14.5, 310.0, 0.82),
        // Southern farmstead birch windbreak
        ("Birch_V4_BroadCrown", -44.0, 28.0, 110.0, 0.90),
        ("Birch_V1_TallSlim", -26.0, 34.0, 195.0, 0.88),
        ("Birch_V2_TwinStem", -12.0, 38.0, 45.0, 0.85),
        // Eastern lakeshore sunlit birches (near sauna & dock)
        ("Birch_V3_Leaning", 29.0, -14.0, 265.0, 0.84),
        ("Birch_V1_TallSlim", 36.5, -6.0, 15.0, 0.88),
        ("Birch_V5_CurvedSparse", 34.0, 6.5, 130.0, 0.82),
        ("Birch_V4_BroadCrown", 42.0, -28.0, 70.0, 0.90),
        // Northern distant mixed canopy breaks
        ("Birch_V2_TwinStem", 12.0, -92.0, 180.0, 0.86),
        ("Birch_V4_BroadCrown", -14.0, -96.0, 50.0, 0.88),
    ];
    for (part, x, z, yaw, scale) in m07_extra {
        v.push(Spec::ground("M07", part, x, z, yaw, scale, -0.08));
    }

    // ---- Secondary farmstead & lakeside observation landmarks across flight corridor ----
    v.push(Spec::ground("M04", "RedBarn_V1_Intact", -36.0, 25.0, 28.0, 0.94, -0.22));
    v.push(Spec::ground("M05", "ObservationShedScope_LOD0", 24.5, 11.5, -142.0, 0.96, -0.05));
    v.push(Spec::ground("M06", "BirdwatchingTower_LOD0", 41.0, -24.0, -68.0, 0.95, -0.10));

    // ---- M08 Scots pines: right mixed belt, orange upper trunks + umbrella crowns ----
    let m08: [(&'static str, f32, f32, f32, f32); 13] = [
        ("ScotsPine_V1_YoungStraight", 28.5, -68.5, 10.0, 0.95),
        ("ScotsPine_V4_OldBroad", 33.0, -72.0, 130.0, 0.92),
        ("ScotsPine_V2_LeaningWindswept", 38.2, -69.2, 220.0, 0.96),
        ("ScotsPine_V5_TallFlatTop", 43.5, -73.5, 45.0, 0.90),
        ("ScotsPine_V3_ForkedCrown", 49.0, -70.5, 170.0, 0.94),
        ("ScotsPine_V4_OldBroad", 55.0, -76.0, 280.0, 0.90),
        ("ScotsPine_V5_TallFlatTop", 31.5, -79.0, 95.0, 0.90),
        ("ScotsPine_V1_YoungStraight", 41.0, -81.0, 310.0, 0.92),
        ("ScotsPine_V2_LeaningWindswept", 60.0, -72.0, 60.0, 0.90),
        ("ScotsPine_V3_ForkedCrown", 24.0, -80.0, 150.0, 0.90),
        ("ScotsPine_V2_LeaningWindswept", 46.0, -102.0, 25.0, 0.86),
        ("ScotsPine_V4_OldBroad", 58.0, -98.0, 190.0, 0.84),
        ("ScotsPine_V1_YoungStraight", 68.0, -90.0, 290.0, 0.86),
    ];
    for (part, x, z, yaw, scale) in m08 {
        v.push(Spec::ground("M08", part, x, z, yaw, scale, -0.10));
    }

    // ---- M09 Norway spruces: dark conical wall on the left, 4 back-row LOD1 ----
    let m09: [(&'static str, f32, f32, f32, f32); 16] = [
        ("NorwaySpruce_V1_ClassicCone", -22.0, -67.5, 0.0, 0.88),
        ("NorwaySpruce_V2_TallDense", -27.5, -70.0, 70.0, 0.86),
        ("NorwaySpruce_V5_GiantSpire", -33.0, -67.0, 120.0, 0.84),
        ("NorwaySpruce_V4_OldWide", -38.5, -71.5, 30.0, 0.86),
        ("NorwaySpruce_V3_NarrowSparse", -44.0, -68.5, 200.0, 0.88),
        ("NorwaySpruce_V5_GiantSpire", -49.5, -72.5, 260.0, 0.85),
        ("NorwaySpruce_V1_ClassicCone", -55.0, -69.5, 90.0, 0.86),
        ("NorwaySpruce_V2_TallDense", -61.0, -73.0, 150.0, 0.84),
        ("NorwaySpruce_V3_NarrowSparse", -30.5, -78.0, 15.0, 0.86),
        ("NorwaySpruce_V4_OldWide", -40.0, -80.0, 240.0, 0.84),
        ("NorwaySpruce_V5_GiantSpire", -50.0, -81.0, 55.0, 0.82),
        ("NorwaySpruce_V2_TallDense", -20.5, -74.5, 110.0, 0.85),
        ("NorwaySpruce_V3_NarrowSparse", -60.0, -83.0, 300.0, 0.80),
        ("NorwaySpruce_V4_OldWide", -47.0, -90.0, 180.0, 0.82),
        ("NorwaySpruce_V5_GiantSpire", -35.0, -89.0, 25.0, 0.82),
        ("NorwaySpruce_V1_ClassicCone", -25.0, -86.0, 210.0, 0.84),
    ];
    for (part, x, z, yaw, scale) in m09 {
        v.push(Spec::ground("M09", part, x, z, yaw, scale, -0.12));
    }

    // ---- M10 grey alder / willow shrubs along field edges + ditch run ----
    let m10: [(&'static str, f32, f32, f32, f32); 13] = [
        ("AlderWillowShrub_V1_GreyAlderClump", -16.5, -27.5, 25.0, 1.00),
        ("AlderWillowShrub_V2_UprightWillow", -23.0, -31.0, 130.0, 1.05),
        ("AlderWillowShrub_V3_LowDenseShrub", -28.5, -35.5, 70.0, 1.15),
        ("AlderWillowShrub_V3_LowDenseShrub", -11.5, -23.5, 200.0, 1.10),
        ("AlderWillowShrub_V1_GreyAlderClump", 26.5, -35.5, 260.0, 0.95),
        ("AlderWillowShrub_V2_UprightWillow", 31.0, -40.0, 15.0, 0.95),
        ("AlderWillowShrub_V3_LowDenseShrub", 35.5, -36.0, 100.0, 1.05),
        ("AlderWillowShrub_V2_UprightWillow", -18.5, -46.0, 310.0, 1.00),
        // Eastern lakeshore & southern ditch willow thickets
        ("AlderWillowShrub_V1_GreyAlderClump", 22.0, 6.5, 45.0, 1.05),
        ("AlderWillowShrub_V3_LowDenseShrub", 18.5, 15.0, 160.0, 1.10),
        ("AlderWillowShrub_V2_UprightWillow", 31.0, 19.5, 290.0, 1.00),
        ("AlderWillowShrub_V1_GreyAlderClump", -24.0, 16.0, 85.0, 1.00),
        ("AlderWillowShrub_V3_LowDenseShrub", -32.0, -14.0, 210.0, 1.12),
    ];
    // Additional Scots pine dry-ridge clusters (south-west & far-east)
    let m08_ridge: [(&'static str, f32, f32, f32, f32); 8] = [
        ("ScotsPine_V4_OldBroad", 48.0, -44.0, 40.0, 0.92),
        ("ScotsPine_V2_LeaningWindswept", 54.0, -34.0, 160.0, 0.90),
        ("ScotsPine_V5_TallFlatTop", 45.0, -16.0, 250.0, 0.88),
        ("ScotsPine_V1_YoungStraight", 52.0, -8.0, 85.0, 0.90),
        ("ScotsPine_V3_ForkedCrown", -48.0, 12.0, 115.0, 0.92),
        ("ScotsPine_V4_OldBroad", -52.0, 30.0, 230.0, 0.90),
        ("ScotsPine_V2_LeaningWindswept", -22.0, 42.0, 305.0, 0.88),
        ("ScotsPine_V5_TallFlatTop", 8.0, 40.0, 20.0, 0.86),
    ];
    for (part, x, z, yaw, scale) in m08_ridge {
        v.push(Spec::ground("M08", part, x, z, yaw, scale, -0.10));
    }
    // Additional Norway spruce shelterbelts (far-west & north-east)
    let m09_belt: [(&'static str, f32, f32, f32, f32); 6] = [
        ("NorwaySpruce_V2_TallDense", -54.0, -42.0, 60.0, 0.86),
        ("NorwaySpruce_V5_GiantSpire", -58.0, -28.0, 140.0, 0.84),
        ("NorwaySpruce_V4_OldWide", -52.0, -4.0, 215.0, 0.85),
        ("NorwaySpruce_V1_ClassicCone", 46.0, -56.0, 95.0, 0.86),
        ("NorwaySpruce_V3_NarrowSparse", 58.0, -52.0, 185.0, 0.84),
        ("NorwaySpruce_V5_GiantSpire", -8.0, 44.0, 310.0, 0.82),
    ];
    for (part, x, z, yaw, scale) in m09_belt {
        v.push(Spec::ground("M09", part, x, z, yaw, scale, -0.12));
    }
    for (part, x, z, yaw, scale) in m10 {
        v.push(Spec::ground("M10", part, x * 1.2 - 14.0, z - 17.0, yaw, scale * 0.72, -0.08));
    }

    v
}


fn decode_b64(data: &[u8]) -> Result<Vec<u8>, String> {
    let mut table = [255u8; 256];
    for (i, c) in b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/".iter().enumerate() {
        table[*c as usize] = i as u8;
    }
    let clean: Vec<u8> = data.iter().copied().filter(|b| !b.is_ascii_whitespace()).collect();
    let mut out = Vec::with_capacity(clean.len() * 3 / 4);
    for chunk in clean.chunks(4) {
        if chunk.len() < 2 { return Err("bad base64".into()); }
        let mut vals = [0u8; 4]; let mut pad = 0;
        for (i, b) in chunk.iter().enumerate() {
            if *b == b'=' { pad += 1; } else {
                let v = table[*b as usize];
                if v == 255 { return Err("bad base64".into()); }
                vals[i] = v;
            }
        }
        let n = ((vals[0] as u32) << 18) | ((vals[1] as u32) << 12) | ((vals[2] as u32) << 6) | vals[3] as u32;
        out.push((n >> 16) as u8);
        if pad < 2 { out.push((n >> 8) as u8); }
        if pad < 1 { out.push(n as u8); }
    }
    Ok(out)
}

async fn finish_fetch_bytes(url: &str, promise: js_sys::Promise) -> Result<Vec<u8>, String> {
    let resp_val = JsFuture::from(promise)
        .await
        .map_err(|e| format!("fetch rejected: {e:?}"))?;
    let resp: web_sys::Response = resp_val.dyn_into().map_err(|_| "fetch: not a Response".to_string())?;
    if !resp.ok() {
        return Err(format!("HTTP {}", resp.status()));
    }
    let ab = resp.array_buffer().map_err(|e| format!("array_buffer: {e:?}"))?;
    let buf = JsFuture::from(ab).await.map_err(|e| format!("array_buffer rejected: {e:?}"))?;
    let bytes = js_sys::Uint8Array::new(&buf).to_vec();
    if url.ends_with(".b64") { decode_b64(&bytes) } else { Ok(bytes) }
}

async fn fetch_bytes(url: &str) -> Result<Vec<u8>, String> {
    let window = web_sys::window().ok_or_else(|| "no window".to_string())?;
    finish_fetch_bytes(url, window.fetch_with_str(url)).await
}

/// Already-authored M02 bind-pose mesh. Stage 1 doesn't prefetch M02, so
/// request only its LOD1 on the first successful local trail import. This URL
/// contains no private input and loading is independent from track data.
pub(crate) async fn load_replay_bird_lod1() -> Result<(Vec<Vertex>, Option<crate::glb::BirdRig>), String> {
    let name = FILES.iter().find(|(item, _, _)| *item == "M02")
        .map(|(_, _, lod1)| *lod1).ok_or("M02 table missing")?;
    let bytes = fetch_bytes(&format!("../assets/models/{name}")).await?;
    let mut parts = to_map(&bytes)?;
    let vertices = parts.remove("WhiteFrontedGoose_LOD1").ok_or("M02 LOD1 node missing")?;
    if vertices.len() > 6_000 || vertices.len() % 3 != 0 ||
       vertices.iter().any(|v| !Vec3::from_array(v.position).is_finite() ||
        !Vec3::from_array(v.normal).is_finite() || !Vec3::from_array(v.color).is_finite()) {
        return Err("invalid M02 LOD1 geometry".into());
    }
    // If a deployment replaces M02 with an unsupported/invalid skin, the
    // verified static asset still follows the track; never invent wingbeats.
    let rig = crate::glb::BirdRig::read(&bytes,vertices.len()).ok();
    Ok((vertices,rig))
}

/// Read per-node `translation` from the GLB JSON chunk (needed for M03, whose
/// 40 nodes share 3 meshes and carry the V-formation offsets).
fn node_translations(bytes: &[u8]) -> HashMap<String, [f32; 3]> {
    let mut out = HashMap::new();
    if bytes.len() < 20 {
        return out;
    }
    let mut off = 12usize;
    while off + 8 <= bytes.len() {
        let clen = u32::from_le_bytes([bytes[off], bytes[off + 1], bytes[off + 2], bytes[off + 3]]) as usize;
        let ctype = &bytes[off + 4..off + 8];
        let start = off + 8;
        let end = (start + clen).min(bytes.len());
        if ctype == b"JSON" {
            if let Ok(json) = serde_json::from_slice::<serde_json::Value>(&bytes[start..end]) {
                if let Some(nodes) = json["nodes"].as_array() {
                    for n in nodes {
                        if let (Some(name), Some(a)) = (n["name"].as_str(), n["translation"].as_array()) {
                            if a.len() >= 3 {
                                let t = [
                                    a[0].as_f64().unwrap_or(0.0) as f32,
                                    a[1].as_f64().unwrap_or(0.0) as f32,
                                    a[2].as_f64().unwrap_or(0.0) as f32,
                                ];
                                out.insert(name.to_string(), t);
                            }
                        }
                    }
                }
            }
            break;
        }
        off = end + ((4 - (clen % 4)) % 4);
    }
    out
}

fn to_map(bytes: &[u8]) -> Result<HashMap<String, Vec<Vertex>>, String> {
    let parts = parse_glb(bytes)?;
    let mut map = HashMap::new();
    for p in parts {
        if !p.vertices.is_empty() {
            map.insert(p.name, p.vertices);
        }
    }
    Ok(map)
}

/// Bake one placement at the requested LOD into a world-space triangle list.
fn bake_lod(asset: &ParsedAsset, lod: u8, spec: &Spec, terrain: &Terrain) -> Option<Vec<Vertex>> {
    let map = if lod == 0 { &asset.lod0 } else { &asset.lod1 };
    let trans = if spec.use_node_translation {
        Some(if lod == 0 { &asset.trans0 } else { &asset.trans1 })
    } else {
        None
    };
    let mut selected: Vec<(&str, [f32; 3], &Vec<Vertex>)> = Vec::new();
    if spec.item == "M03" {
        let mut names: Vec<&String> = map.keys().filter(|k| k.starts_with("Goose_")).collect();
        names.sort();
        for name in names {
            let t = trans.and_then(|m| m.get(name)).copied().unwrap_or([0.0; 3]);
            if let Some(verts) = map.get(name.as_str()) {
                selected.push((name.as_str(), t, verts));
            }
        }
    } else {
        // Most variant nodes share a name across LODs. The tower, hide and M02
        // instead author distinct _LOD0/_LOD1 node names in the two files.
        let verts = map.get(spec.part).or_else(|| {
            if lod != 1 { return None; }
            let stem = spec.part.strip_suffix("_LOD0")?;
            map.get(&format!("{stem}_LOD1"))
        })?;
        selected.push((spec.part, [0.0; 3], verts));
    }
    if selected.is_empty() {
        return None;
    }
    let mut min_y = f32::INFINITY;
    for (_, t, verts) in &selected {
        for v in verts.iter() {
            let y = v.position[1] + t[1];
            if y < min_y {
                min_y = y;
            }
        }
    }
    if !min_y.is_finite() {
        return None;
    }
    let gy = terrain.sample_height(spec.x, spec.z) + spec.y_off;
    let base_y = if spec.ground_anchor { gy - min_y * spec.scale } else { gy };
    let (s, c) = spec.yaw_deg.to_radians().sin_cos();
    let total: usize = selected.iter().map(|(_, _, v)| v.len()).sum();
    // Six contact-shadow vertices are appended after grounding. Reserve them
    // now: growing a full mesh just for the shadow would reallocate each LOD.
    let mut out = Vec::with_capacity(total + if spec.item == "M01" { 6 } else { 0 });
    for (_, t, verts) in &selected {
        for v in verts.iter() {
            let lx = v.position[0] + t[0];
            let ly = v.position[1] + t[1];
            let lz = v.position[2] + t[2];
            let rx = lx * c + lz * s;
            let rz = -lx * s + lz * c;
            let wx = spec.x + rx * spec.scale;
            let wy = base_y + ly * spec.scale;
            let wz = spec.z + rz * spec.scale;
            let nx = v.normal[0] * c + v.normal[2] * s;
            let ny = v.normal[1];
            let nz = -v.normal[0] * s + v.normal[2] * c;
            let nl = (nx * nx + ny * ny + nz * nz).sqrt();
            let inv = if nl > 1e-6 { 1.0 / nl } else { 0.0 };
            // 白桦冠层按世界坐标扰动，保持共享顶点一致，树干不变。
            let mut point = [wx, wy, wz];
            let mut tint = v.color;
            if v.uv[0] < 0.0 && spec.item == "M07" && wy > gy + 3.0 && tint[1] > tint[2] * 1.4 {
                let gust = (wx * 7.2 + wy * 3.1 + wz * 1.77).sin();
                point[0] += 0.52 * gust;
                point[1] += 0.44 * (wy * 5.7 - wx * 6.3).cos();
                point[2] += 0.45 * (wz * 4.1 + wy * 6.1).sin();
                tint = [0.16 + 0.08*gust, 0.24 + 0.09*gust, 0.096 + 0.03*gust];
            }
            out.push(Vertex::new_linear(point, [nx * inv, ny * inv, nz * inv], tint).with_aux(v.aux).with_uv(v.uv));
        }
    }
    Some(out)
}

// 地面阴影与鸟共用绘制批次。负红色通道保留给专用材质。
fn ground_bird_pair(lod0: &mut Vec<Vertex>, lod1: &mut Vec<Vertex>, spec: &Spec, terrain: &Terrain) -> Option<f32> {
    let y = terrain.mesh_y(spec.x, spec.z)?;
    let (sin, cos) = spec.yaw_deg.to_radians().sin_cos();
    // A single footprint in world coordinates, shared by both LODs.
    let corners = [(-1., -1.), (-1., 1.), (1., 1.), (1., -1.)].map(|(u, v)| {
        let a = u * 0.24 * spec.scale;
        let b = v * 0.43 * spec.scale;
        let x = spec.x + a * cos + b * sin;
        let z = spec.z - a * sin + b * cos;
        let h = terrain.mesh_y(x, z).unwrap_or(y);
        Vertex::new_linear([x, h + 0.006, z], [0., 1., 0.], [-2., u, v])
    });
    let [a, b, c, d] = corners;
    for verts in [lod0, lod1] {
        // The two meshes can have different minima; do not share this shift.
        let bottom = verts.iter().map(|v| v.position[1]).fold(f32::INFINITY, f32::min);
        let shift = y - bottom;
        for v in verts.iter_mut() { v.position[1] += shift; }
        verts.extend_from_slice(&[a, b, c, a, c, d]);
    }
    Some(y - terrain.source_height(spec.x, spec.z))
}

/// Fetch + parse + bake every placement for the current stage.
pub async fn load_model_bundle(terrain: &Terrain) -> ModelBundle {
    let specs = build_specs();
    let mut needed: Vec<&'static str> = Vec::new();
    for s in &specs {
        if !needed.contains(&s.item) {
            needed.push(s.item);
        }
    }
    let mut assets: HashMap<&'static str, ParsedAsset> = HashMap::new();
    let mut infos: Vec<String> = Vec::new();
    let mut errors: Vec<String> = Vec::new();
    // Fire ALL M01-M10 LOD0/LOD1 HTTP fetches concurrently (HTTP/2 multiplexed burst).
    let win = web_sys::window();
    let mut pending: Vec<(&'static str, String, String, Result<js_sys::Promise, String>, Result<js_sys::Promise, String>)> = Vec::with_capacity(FILES.len());
    for (item, f0, f1) in FILES {
        if !needed.contains(&item) {
            continue;
        }
        let url0 = format!("../assets/models/{f0}");
        let url1 = format!("../assets/models/{f1}");
        let p0 = win.as_ref().map(|w| w.fetch_with_str(&url0)).ok_or_else(|| "no window".to_string());
        let p1 = win.as_ref().map(|w| w.fetch_with_str(&url1)).ok_or_else(|| "no window".to_string());
        pending.push((item, url0, url1, p0, p1));
    }
    for (item, url0, url1, p0, p1) in pending {
        let r0 = match p0 { Ok(pr) => finish_fetch_bytes(&url0, pr).await, Err(e) => Err(e) };
        let r1 = match p1 { Ok(pr) => finish_fetch_bytes(&url1, pr).await, Err(e) => Err(e) };
        match (r0, r1) {
            (Ok(b0), Ok(b1)) => match (to_map(&b0), to_map(&b1)) {
                (Ok(lod0), Ok(lod1)) => {
                    let trans0 = if item == "M03" { node_translations(&b0) } else { HashMap::new() };
                    let trans1 = if item == "M03" { node_translations(&b1) } else { HashMap::new() };
                    infos.push(format!(
                        "{{\"item\":\"{item}\",\"ok\":true,\"lod0_bytes\":{},\"lod1_bytes\":{},\"lod0_nodes\":{},\"lod1_nodes\":{}}}",
                        b0.len(), b1.len(), lod0.len(), lod1.len()
                    ));
                    assets.insert(item, ParsedAsset { lod0, lod1, trans0, trans1 });
                }
                (e0, e1) => {
                    let msg = format!("{item}: parse failed LOD0={:?} LOD1={:?}", e0.err(), e1.err());
                    infos.push(format!("{{\"item\":\"{item}\",\"ok\":false}}"));
                    errors.push(msg);
                }
            },
            (r0, r1) => {
                let msg = format!("{item}: fetch failed LOD0={:?} LOD1={:?}", r0.err(), r1.err());
                infos.push(format!("{{\"item\":\"{item}\",\"ok\":false}}"));
                errors.push(msg);
            }
        }
    }

    let mut flags = ModelFlags::default();
    let mut placements: Vec<ModelPlacementVerts> = Vec::new();
    let mut offsets = Vec::new();
    for spec in &specs {
        let asset = match assets.get(spec.item) {
            Some(a) => a,
            None => continue,
        };
        let mut v0 = match bake_lod(asset, 0, spec, terrain) {
            Some(v) if !v.is_empty() => v,
            _ => {
                errors.push(format!("{}: bake LOD0 failed for part {}", spec.item, spec.part));
                continue;
            }
        };
        let mut v1 = match bake_lod(asset, 1, spec, terrain) {
            Some(v) if !v.is_empty() => v,
            _ => {
                errors.push(format!("{}: bake LOD1 failed for part {}", spec.item, spec.part));
                continue;
            }
        };
        if spec.item == "M01" {
            if let Some(dy) = ground_bird_pair(&mut v0, &mut v1, spec, terrain) {
                offsets.push([spec.x, spec.z, dy]);
            } else {
                errors.push(format!("M01 无地面 {},{}",spec.x,spec.z));
            }
        }
        let mut lo = Vec3::splat(f32::INFINITY);
        let mut hi = Vec3::splat(f32::NEG_INFINITY);
        for v in &v0 {
            let p = Vec3::from_array(v.position);
            lo = lo.min(p);
            hi = hi.max(p);
        }
        let center = (lo + hi) * 0.5;
        flags.set(spec.item);
        placements.push(ModelPlacementVerts { item: spec.item, part: spec.part, center, lod0: v0, lod1: v1 });
    }

    let err_json: Vec<String> = errors.iter().map(|e| format!("\"{}\"", e.replace('"', "'").replace('\n', " "))).collect();
    let load_report = format!(
        "{{\"bird_x_z_shift_m\":{:?},\"stage\":{},\"lod_dist_default_m\":{:.1},\"models\":[{}],\"errors\":[{}],\"m02_animation\":\"not connected (static bind pose only)\"}}",
        offsets, STAGE,
        LOD_DIST_DEFAULT_M,
        infos.join(","),
        err_json.join(",")
    );
    ModelBundle { flags, placements, load_report }
}
pub struct PendingPbrAtlas {
    alb: js_sys::Promise,
    det: js_sys::Promise,
}

/// Start fetching both Nordic PBR atlas PNGs immediately without awaiting.
pub fn start_pbr_atlas_fetch() -> Option<PendingPbrAtlas> {
    let win = web_sys::window()?;
    Some(PendingPbrAtlas {
        alb: win.fetch_with_str("../assets/models/scene_pbr_atlas_albedo.png"),
        det: win.fetch_with_str("../assets/models/scene_pbr_atlas_detail.png"),
    })
}

/// Finish decoding the pre-started Nordic PBR foliage & surface atlas PNGs.
pub async fn finish_pbr_atlas_fetch(pending: PendingPbrAtlas) -> Option<(u32, u32, Vec<u8>, Vec<u8>)> {
    let (w, h, alb) = finish_png_rgba(pending.alb).await?;
    let (w2, h2, det) = finish_png_rgba(pending.det).await?;
    if w == w2 && h == h2 { Some((w, h, alb, det)) } else { None }
}

async fn finish_png_rgba(promise: js_sys::Promise) -> Option<(u32, u32, Vec<u8>)> {
    let win = web_sys::window()?;
    let resp_val = JsFuture::from(promise).await.ok()?;
    let resp: web_sys::Response = resp_val.dyn_into().ok()?;
    if !resp.ok() { return None; }
    let blob_val = JsFuture::from(resp.blob().ok()?).await.ok()?;
    let blob: web_sys::Blob = blob_val.dyn_into().ok()?;
    let bmp_val = JsFuture::from(win.create_image_bitmap_with_blob(&blob).ok()?).await.ok()?;
    let bmp: web_sys::ImageBitmap = bmp_val.dyn_into().ok()?;
    let w = bmp.width();
    let h = bmp.height();
    let doc = win.document()?;
    let canvas: web_sys::HtmlCanvasElement = doc.create_element("canvas").ok()?.dyn_into().ok()?;
    canvas.set_width(w);
    canvas.set_height(h);
    let ctx: web_sys::CanvasRenderingContext2d = canvas.get_context("2d").ok()??.dyn_into().ok()?;
    ctx.draw_image_with_image_bitmap(&bmp, 0.0, 0.0).ok()?;
    let img_data = ctx.get_image_data(0.0, 0.0, w as f64, h as f64).ok()?;
    Some((w, h, img_data.data().0))
}

#[cfg(test)]
mod contact_tests {
    use super::*;

    #[test]
    fn both_lods_share_the_footprint_not_their_mesh_minimum() {
        let mut terrain = Terrain::finland_sample(42);
        terrain.bind_surface([[[-3., 1., -3.], [4., 4., -3.], [0., 2., 6.]]].into_iter());
        let spec = Spec::ground("M01", "BarnacleGoose_Standing", 0., 0., 35., 1.2, 0.);
        let vertex = |y| Vertex::new([0., y, 0.], [0., 1., 0.], [1.; 3]);
        let mut near = vec![vertex(-2.), vertex(1.)];
        let mut far = vec![vertex(1.), vertex(5.)];
        let height = terrain.mesh_y(0., 0.).unwrap();
        assert_eq!(ground_bird_pair(&mut near, &mut far, &spec, &terrain), Some(height - terrain.source_height(0., 0.)));
        for (mesh, min_y) in [(&near, -2.), (&far, 1.)] {
            assert_eq!(mesh.len(), 8);
            assert_eq!(mesh[0].position[1], min_y + (height - min_y));
        }
        for (a, b) in near[2..].iter().zip(&far[2..]) {
            assert_eq!(bytemuck::bytes_of(a), bytemuck::bytes_of(b));
            assert_eq!(a.color[0], -2., "shadow material sentinel must survive colour conversion");
            let [x, y, z] = a.position;
            assert_eq!(y, terrain.mesh_y(x, z).unwrap() + 0.006);
        }
        // An unbound terrain must leave both LODs untouched.
        assert!(ground_bird_pair(&mut near, &mut far, &spec, &Terrain::finland_sample(42)).is_none());
        assert_eq!((near.len(), far.len()), (8, 8));
    }
}
