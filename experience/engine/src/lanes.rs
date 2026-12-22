//! Doubao lanes 7-12 (M21-M38): runtime GLB loading + world placement.
//! Every placement names a Blender rough-model GLB under ../assets/models/ and a
//! variant mesh node inside it. Files are fetched once (HTTP), parsed by glb.rs
//! and baked into world-space vertex buffers. A failed fetch only drops its own
//! placements and is reported through `LaneMeshes::report`.
use crate::glb::parse_glb;
use crate::render::Vertex;
use crate::terrain::Terrain;
use std::collections::HashMap;
use wasm_bindgen::JsCast;
use wasm_bindgen_futures::JsFuture;

#[derive(Clone, Copy, PartialEq, Eq)]
pub enum Bucket {
    Day,
    Mist,
    NightDome,
    NightProp,
}

pub struct Placement {
    pub lane: u8,
    pub item: &'static str,
    pub model: &'static str,
    pub part: &'static str,
    pub bucket: Bucket,
    pub x: f32,
    pub z: f32,
    pub yaw: f32,
    pub scale: f32,
    pub y_off: f32,
}

/// Indexed triangle list. Indices keep the source triangle and provoking-vertex order.
#[derive(Default)]
pub struct BiomeGeometry {
    pub vertices: Vec<Vertex>,
    pub indices: Vec<u32>,
}

/// Weld only bit-identical attributes within one asset part, before placing it
/// many times. Seams, hard normals, signed zero, foliage and UVs stay distinct.
fn index_part(vertices: &[Vertex]) -> BiomeGeometry {
    let mut by_bits = HashMap::new();
    let mut result = BiomeGeometry { vertices: Vec::new(), indices: Vec::with_capacity(vertices.len()) };
    for v in vertices {
        let key: [u32; 12] = bytemuck::cast(*v);
        let index = by_bits.entry(key).or_insert_with(|| {
            let n = u32::try_from(result.vertices.len()).expect("part exceeds u32 index space");
            result.vertices.push(*v);
            n
        });
        result.indices.push(*index);
    }
    result
}

pub struct LaneMeshes {
    pub day: Vec<Vertex>,
    pub biome_day: [BiomeGeometry; crate::biome::BiomeId::COUNT],
    pub mist: Vec<Vertex>,
    pub night_dome: Vec<Vertex>,
    pub night_props: Vec<Vertex>,
    pub report: String,
}

const M21: &str = "粗模_M21_LakeReedShore_LOD0.glb";
const M22: &str = "粗模_M22_MarshPools_LOD0.glb";
const M23: &str = "粗模_M23_BoardwalkBridge_LOD0.glb";
const M24: &str = "粗模_M24_WhiteRowboat_LOD0.glb";
const M25: &str = "粗模_M25_RedSauna_LOD0.glb";
const M26: &str = "粗模_M26_PastureFence_LOD0.glb";
const M27: &str = "粗模_M27_RoundHayBale_LOD0.glb";
const M28: &str = "粗模_M28_RedTractor_LOD0.glb";
const M29: &str = "粗模_M29_GlacialBoulders_LOD0.glb";
const M30: &str = "粗模_M30_DeadSnag_LOD0.glb";
const M32: &str = "粗模_M32_NightSkyDome_LOD0.glb";
const M33: &str = "粗模_M33_MistBands_LOD0.glb";
const M34: &str = "Field_M34_WildflowerPatch_LOD0.glb.b64";
const M35: &str = "粗模_M35_FernShrub_LOD0.glb";
const M36: &str = "粗模_M36_InfoBoardSign_LOD0.glb";
const M37: &str = "粗模_M37_PowerPoleLine_LOD0.glb";
const M38: &str = "粗模_M38_SwanCraneWader_LOD0.glb";
const M02: &str = "粗模_M02_WhiteFrontedGoose_LOD0.glb";
const BIOME_HERO_KIT: &str = "biome_hero_kit_LOD0.glb";

macro_rules! pl {
    ($lane:expr, $item:expr, $model:expr, $part:expr, $bucket:expr, $x:expr, $z:expr, $yaw:expr, $scale:expr, $yoff:expr) => {
        Placement { lane: $lane, item: $item, model: $model, part: $part, bucket: $bucket, x: $x, z: $z, yaw: $yaw, scale: $scale, y_off: $yoff }
    };
}

use Bucket::{Day, Mist, NightDome, NightProp};

/// Single-writer placement table for m24 (lanes 7-12). x right(+E), z toward camera(+S); camera looks -Z.
pub const PLACEMENTS: &[Placement] = &[
    // ---- lane 7 湖泊芦苇岸: M21 bay + M24 rowboat + M38 swans/wader ----
    pl!(7, "M21", M21, "M21_V1_ReedBay", Day, -14.5, -26.5, 0.0, 0.80, 0.08),
    pl!(7, "M24", M24, "M24_V1_Moored", Day, -8.4, -25.3, 25.0, 0.90, 0.11),
    pl!(7, "M38", M38, "M38_V1_WhooperSwan", Day, -13.0, -26.6, 55.0, 1.0, 0.15),
    pl!(7, "M38", M38, "M38_V1_WhooperSwan", Day, -17.6, -28.4, -115.0, 0.95, 0.15),
    pl!(7, "M38", M38, "M38_V3_WaderDunlin", Day, -11.2, -22.9, 30.0, 1.15, 0.03),
    pl!(7, "M38", M38, "M38_V3_WaderDunlin", Day, -10.2, -23.7, -60.0, 1.10, 0.03),
    // ---- lane 8 沼泽水洼木栈桥: M22 pools + M23 causeway bridge + crane ----
    pl!(8, "M22", M22, "M22_V1_ThreePools", Day, -12.9, -12.5, -20.0, 1.0, 0.03),
    pl!(8, "M22", M22, "M22_V3_PoolCluster", Day, 7.8, -19.5, 20.0, 1.0, 0.03),
    pl!(8, "M23", M23, "M23_V1_CausewayBridge", Day, -12.6, -11.8, -30.0, 0.85, 0.06),
    pl!(8, "M38", M38, "M38_V2_CommonCrane", Day, -6.8, -15.8, 140.0, 0.95, 0.0),
    pl!(8, "M38", M38, "M38_V2_CommonCrane", Day, 9.8, -20.6, 205.0, 0.90, 0.0),
    // ---- lane 9 红小屋 sauna 篱笆草捆: M25 + M26 + M27 ----
    pl!(9, "M25", M25, "M25_V1_ClassicPorch", Day, 21.5, -37.5, -18.0, 1.0, 0.0),
    pl!(9, "M26", M26, "M26_V1_RailFence", Day, -18.0, -21.5, 6.0, 1.0, 0.0),
    pl!(9, "M26", M26, "M26_V2_BrokenLeaning", Day, 12.0, -24.0, -14.0, 1.0, 0.0),
    pl!(9, "M27", M27, "M27_V1_WhiteWrapped", Day, 17.0, -30.2, 20.0, 1.15, 0.02),
    pl!(9, "M27", M27, "M27_V1_WhiteWrapped", Day, 18.7, -31.5, -15.0, 1.15, 0.02),
    pl!(9, "M27", M27, "M27_V2_GreenWrapped", Day, 13.6, -30.9, 42.0, 1.10, 0.02),
    pl!(9, "M27", M27, "M27_V3_OpenHay", Day, 24.6, -41.0, 70.0, 1.15, 0.02),
    pl!(9, "M27", M27, "M27_V1_WhiteWrapped", Day, 10.2, -26.2, 5.0, 1.0, 0.02),
    // ---- lane 10 拖拉机漂砾枯立木: M28 + M29 + M30 (curated natural glacial erratics & perimeter snags) ----
    pl!(10, "M28", M28, "M28_V1_VintageRed", Day, -2.9, -19.6, 118.0, 1.12, 0.02),
    pl!(10, "M29", M29, "M29_V05_GiantErratic", Day, -24.5, -34.0, 25.0, 0.72, -0.08),
    pl!(10, "M29", M29, "M29_V04_BigErratic", Day, 2.2, -16.8, 60.0, 0.52, -0.06),
    pl!(10, "M29", M29, "M29_V03_LongGlacial", Day, 6.4, -23.2, -30.0, 0.76, -0.08),
    pl!(10, "M29", M29, "M29_V07_FlatSlab", Day, 13.8, -27.4, 10.0, 0.85, -0.06),
    pl!(10, "M29", M29, "M29_V09_MossyTwin", Day, 26.8, -31.0, 45.0, 0.88, -0.06),
    pl!(10, "M29", M29, "M29_V06_SplitRock", Day, -22.5, -41.0, 80.0, 0.92, -0.08),
    pl!(10, "M29", M29, "M29_V02_MediumRound", Day, -9.8, -28.5, 0.0, 0.82, -0.06),
    pl!(10, "M29", M29, "M29_V08_TallStone", Day, 21.2, -23.6, 15.0, 0.82, -0.06),
    pl!(10, "M29", M29, "M29_V01_SmallRound", Day, -7.6, -10.2, 0.0, 0.95, -0.04),
    pl!(10, "M29", M29, "M29_V10_PebbleCluster", Day, 3.6, -10.8, 40.0, 0.95, -0.04),
    pl!(10, "M30", M30, "M30_V1_StandingSnag", Day, 33.5, -46.0, 30.0, 0.98, -0.12),
    pl!(10, "M30", M30, "M30_V2_TallBrokenSnag", Day, -28.5, -46.5, 200.0, 1.05, -0.12),
    pl!(10, "M30", M30, "M30_V3_FallenLog", Day, 28.2, -33.4, 70.0, 1.05, -0.04),
    pl!(10, "M30", M30, "M30_V3_FallenLog", Day, -16.8, -32.0, 18.0, 0.95, -0.04),
    // ---- lane 12 野花蕨信息牌电线杆 (day part): M34 + M35 + M36 + M37 ----
    pl!(12, "M34", M34, "M34_V1_LupinePurple", Day, -5.7, -3.5, 20.0, 1.25, 0.0),
    pl!(12, "M34", M34, "M34_V1_LupinePurple", Day, -7.4, -9.0, 100.0, 1.3, 0.0),
    pl!(12, "M34", M34, "M34_V2_DaisyWhite", Day, 5.0, -3.8, 60.0, 1.3, 0.0),
    pl!(12, "M34", M34, "M34_V2_DaisyWhite", Day, 6.9, -9.6, 0.0, 1.25, 0.0),
    pl!(12, "M34", M34, "M34_V4_MixedPatch", Day, -2.8, -9.5, 30.0, 1.35, 0.0),
    pl!(12, "M34", M34, "M34_V4_MixedPatch", Day, 8.8, -5.0, 15.0, 1.2, 0.0),
    pl!(12, "M34", M34, "M34_V4_MixedPatch", Day, -9.9, -4.2, 70.0, 1.2, 0.0),
    pl!(12, "M34", M34, "M34_V4_MixedPatch", Day, 2.2, -16.9, 75.0, 1.3, 0.0),
    pl!(12, "M34", M34, "M34_V3_ButtercupYellow", Day, -4.4, -3.6, 10.0, 1.3, 0.0),
    pl!(12, "M34", M34, "M34_V3_ButtercupYellow", Day, 7.7, -8.0, 50.0, 1.2, 0.0),
    pl!(12, "M34", M34, "M34_V3_ButtercupYellow", Day, -6.5, -11.0, 80.0, 1.3, 0.0),
    pl!(12, "M34", M34, "M34_V3_ButtercupYellow", Day, 11.6, -8.6, 0.0, 1.3, 0.0),
    pl!(12, "M35", M35, "M35_V1_FernRosette", Day, -1.9, -13.2, 0.0, 1.2, 0.0),
    pl!(12, "M35", M35, "M35_V1_FernRosette", Day, 9.6, -11.4, 40.0, 1.25, 0.0),
    pl!(12, "M35", M35, "M35_V1_FernRosette", Day, -13.0, -9.8, 80.0, 1.3, 0.0),
    pl!(12, "M35", M35, "M35_V1_FernRosette", Day, 15.6, -13.6, 120.0, 1.3, 0.0),
    pl!(12, "M35", M35, "M35_V2_FernClump", Day, 5.8, -15.6, 40.0, 1.25, 0.0),
    pl!(12, "M35", M35, "M35_V2_FernClump", Day, -16.2, -16.6, 10.0, 1.3, 0.0),
    pl!(12, "M35", M35, "M35_V3_BlueberryShrub", Day, 12.3, -15.4, 20.0, 1.3, 0.0),
    pl!(12, "M35", M35, "M35_V3_BlueberryShrub", Day, 17.4, -19.6, 65.0, 1.35, 0.0),
    pl!(12, "M36", M36, "M36_V1_DoublePostInfoBoard", Day, 3.6, -12.9, -12.0, 1.0, 0.0),
    pl!(12, "M36", M36, "M36_V2_ArrowSignpost", Day, -1.6, -9.8, 15.0, 1.0, 0.0),
    pl!(12, "M37", M37, "M37_V2_PoleSpan", Day, 27.9, -31.2, 68.1, 1.0, -0.2),
    pl!(12, "M37", M37, "M37_V2_PoleSpan", Day, 33.7, -45.6, 68.1, 1.0, -0.2),
    pl!(12, "M37", M37, "M37_V1_SinglePole", Day, -30.5, -33.0, 0.0, 0.9, -0.2),
    // ---- V16 Vignette A: Eastern Lakeshore Sauna, Viewing Pier & Boat Dock (x 22..44, z -12..22) ----
    pl!(9,  "M25", M25, "M25_V1_ClassicPorch", Day, 33.5, -4.5, -112.0, 1.0, 0.0),
    pl!(9,  "M25", M25, "M25_V2_WeatheredShed", Day, 38.0, -11.5, -96.0, 0.95, 0.0),
    pl!(8,  "M23", M23, "M23_V2_ViewingPier", Day, 27.0, 2.5, -162.0, 0.95, 0.04),
    pl!(7,  "M24", M24, "M24_V1_Moored", Day, 23.5, 4.8, -42.0, 0.95, 0.08),
    pl!(7,  "M24", M24, "M24_V2_Beached", Day, 28.5, -1.2, 68.0, 0.95, 0.02),
    pl!(7,  "M21", M21, "M21_V2_ReedPoint", Day, 21.0, 13.5, 118.0, 0.85, 0.06),
    pl!(10, "M29", M29, "M29_V04_BigErratic", Day, 31.0, 7.2, 35.0, 1.15, 0.0),
    pl!(10, "M29", M29, "M29_V09_MossyTwin", Day, 35.5, 3.0, 140.0, 1.10, 0.0),
    pl!(12, "M36", M36, "M36_V2_ArrowSignpost", Day, 28.8, -7.8, -45.0, 1.0, 0.0),
    // ---- V16 Vignette B: Southwestern Pastoral Farmstead & Tractor Meadow (x -44..-12, z 12..36) ----
    pl!(10, "M28", M28, "M28_V2_CabTractor", Day, -27.5, 22.0, 42.0, 1.08, 0.02),
    pl!(9,  "M25", M25, "M25_V2_WeatheredShed", Day, -41.5, 17.0, 18.0, 0.95, 0.0),
    pl!(9,  "M26", M26, "M26_V1_RailFence", Day, -24.0, 14.5, 12.0, 1.0, 0.0),
    pl!(9,  "M26", M26, "M26_V3_WireFence", Day, -14.5, 28.5, -24.0, 1.0, 0.0),
    pl!(9,  "M27", M27, "M27_V1_WhiteWrapped", Day, -22.5, 25.5, 35.0, 1.15, 0.02),
    pl!(9,  "M27", M27, "M27_V2_GreenWrapped", Day, -20.2, 27.2, -25.0, 1.12, 0.02),
    pl!(9,  "M27", M27, "M27_V3_OpenHay", Day, -31.0, 30.5, 62.0, 1.15, 0.02),
    pl!(12, "M36", M36, "M36_V1_DoublePostInfoBoard", Day, -18.5, 16.5, 155.0, 1.0, 0.0),
    // ---- V16 Vignette C: Western Wetland Boardwalk & Silver Kelo Deadwood Bog (x -46..-20, z -54..-22) ----
    pl!(8,  "M23", M23, "M23_V1_CausewayBridge", Day, -31.0, -28.0, 18.0, 0.90, 0.05),
    pl!(8,  "M23", M23, "M23_V2_ViewingPier", Day, -38.5, -24.0, 165.0, 0.90, 0.05),
    pl!(10, "M30", M30, "M30_V2_TallBrokenSnag", Day, -42.0, -34.0, 85.0, 1.10, -0.1),
    pl!(10, "M30", M30, "M30_V3_FallenLog", Day, -35.0, -18.5, -35.0, 1.15, 0.0),
    pl!(10, "M29", M29, "M29_V06_SplitRock", Day, -39.5, -14.0, 50.0, 1.30, 0.0),
    pl!(12, "M35", M35, "M35_V1_FernRosette", Day, -33.5, -20.0, 20.0, 1.35, 0.0),
    pl!(12, "M35", M35, "M35_V2_FernClump", Day, -36.0, -21.5, 110.0, 1.40, 0.0),
    pl!(12, "M35", M35, "M35_V3_BlueberryShrub", Day, -41.0, -26.0, 65.0, 1.35, 0.0),
    pl!(12, "M36", M36, "M36_V3_MilePost", Day, -26.0, -26.5, 0.0, 1.0, 0.0),
    // ---- V16 Vignette D: Far-East Pine Ridge Glacial Outcrop & Back Pasture (x 38..62, z -58..-26) ----
    pl!(10, "M29", M29, "M29_V05_GiantErratic", Day, 44.5, -38.0, 15.0, 1.25, 0.0),
    pl!(10, "M29", M29, "M29_V07_FlatSlab", Day, 48.0, -35.0, 95.0, 1.30, 0.0),
    pl!(10, "M30", M30, "M30_V1_StandingSnag", Day, 51.0, -48.0, 130.0, 1.05, -0.1),
    pl!(10, "M30", M30, "M30_V3_FallenLog", Day, 42.0, -45.5, 40.0, 1.20, 0.0),
    pl!(9,  "M26", M26, "M26_V2_BrokenLeaning", Day, 39.0, -32.0, 52.0, 1.0, 0.0),
    pl!(9,  "M27", M27, "M27_V3_OpenHay", Day, 35.5, -28.0, -40.0, 1.10, 0.02),
    pl!(12, "M35", M35, "M35_V2_FernClump", Day, 45.5, -40.0, 80.0, 1.40, 0.0),
    // ---- V17 Ecological Zonation Reuse: Ostrobothnia Marsh Pools, Wildflower Drifts & Rural Powerline ----
    // Zone 1: Damp peat marsh pool chains near west wetland & east lake cove
    pl!(8,  "M22", M22, "M22_V2_FenChain", Day, -27.5, -24.5, 22.0, 0.95, 0.02),
    pl!(8,  "M22", M22, "M22_V3_PoolCluster", Day, 19.5, 4.5, -35.0, 0.95, 0.02),
    pl!(8,  "M22", M22, "M22_V1_ThreePools", Day, -18.0, 8.0, 14.0, 0.90, 0.02),
    // Zone 2: Golden marsh marigolds (Caltha palustris) & Ostrobothnia meadowsweet along pool rims & boardwalks
    pl!(12, "M34", M34, "M34_V3_ButtercupYellow", Day, -23.0, -22.0, 35.0, 1.35, 0.0),
    pl!(12, "M34", M34, "M34_V3_ButtercupYellow", Day, -29.5, -25.8, 110.0, 1.30, 0.0),
    pl!(12, "M34", M34, "M34_V3_ButtercupYellow", Day, 17.5, 5.2, 65.0, 1.35, 0.0),
    pl!(12, "M34", M34, "M34_V2_DaisyWhite", Day, 23.0, 1.5, 25.0, 1.35, 0.0),
    pl!(12, "M34", M34, "M34_V2_DaisyWhite", Day, -19.5, 13.8, 80.0, 1.40, 0.0),
    pl!(12, "M34", M34, "M34_V1_LupinePurple", Day, -26.0, 16.0, 45.0, 1.35, 0.0),
    pl!(12, "M34", M34, "M34_V1_LupinePurple", Day, 31.2, -7.2, 135.0, 1.30, 0.0),
    pl!(12, "M34", M34, "M34_V4_MixedPatch", Day, -15.5, 9.5, 15.0, 1.35, 0.0),
    pl!(12, "M34", M34, "M34_V4_MixedPatch", Day, 27.5, -10.5, 90.0, 1.30, 0.0),
    pl!(12, "M34", M34, "M34_V4_MixedPatch", Day, -32.0, 18.0, 55.0, 1.35, 0.0),
    // Zone 3: Continuous Finnish rural timber powerline along eastern farm corridor
    pl!(12, "M37", M37, "M37_V2_PoleSpan", Day, 39.5, -16.5, 68.1, 1.0, -0.2),
    pl!(12, "M37", M37, "M37_V1_SinglePole", Day, -40.5, 12.0, 15.0, 0.95, -0.2),
    // ---- lane 11 夜飞星空晨雾: M32 dome + M33 mist banks + M02 night-flight geese ----
    pl!(11, "M32", M32, "M32_V1_StarDome", NightDome, 0.0, -24.0, 0.0, 1.0, 2.0),
    pl!(11, "M33", M33, "M33_V1_RiverMistBand", Mist, -10.5, -14.5, -12.0, 0.95, 0.35),
    pl!(11, "M33", M33, "M33_V3_LakeMistLow", Mist, -15.2, -25.6, 5.0, 1.05, 0.25),
    pl!(11, "M33", M33, "M33_V2_MeadowMistSheets", Mist, 3.0, -8.8, 8.0, 0.9, 0.30),
    pl!(11, "M33", M33, "M33_V1_RiverMistBand", Mist, 12.2, -26.2, 18.0, 1.1, 0.45),
    pl!(11, "M33", M33, "M33_V2_MeadowMistSheets", Mist, -4.5, -33.5, -6.0, 1.5, 0.55),
    pl!(11, "M33", M33, "M33_V3_LakeMistLow", Mist, 17.5, -43.0, -20.0, 1.5, 0.45),
    pl!(11, "M33", M33, "M33_V1_RiverMistBand", Mist, 21.5, -15.0, 30.0, 0.8, 0.30),
    pl!(11, "M33", M33, "M33_V2_MeadowMistSheets", Mist, -21.0, -29.0, 14.0, 1.2, 0.40),
    pl!(11, "M02", M02, "WhiteFrontedGoose_LOD0", NightProp, -3.2, -31.0, 76.0, 2.9, 14.6),
    pl!(11, "M02", M02, "WhiteFrontedGoose_LOD0", NightProp, -0.2, -30.4, 74.0, 2.8, 15.8),
    pl!(11, "M02", M02, "WhiteFrontedGoose_LOD0", NightProp, 2.4, -30.9, 78.0, 2.7, 14.2),
    pl!(11, "M02", M02, "WhiteFrontedGoose_LOD0", NightProp, -5.9, -30.2, 72.0, 2.6, 13.4),
    pl!(11, "M02", M02, "WhiteFrontedGoose_LOD0", NightProp, -3.6, -42.5, 74.0, 3.2, 21.0),
    pl!(11, "M02", M02, "WhiteFrontedGoose_LOD0", NightProp, -1.0, -42.0, 76.0, 3.2, 21.6),
    pl!(11, "M02", M02, "WhiteFrontedGoose_LOD0", NightProp, 1.8, -42.6, 75.0, 3.0, 20.6),
];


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
    let resp_val = JsFuture::from(promise).await.map_err(|e| format!("fetch rejected: {e:?}"))?;
    let resp: web_sys::Response = resp_val.dyn_into().map_err(|_| "fetch: not a Response".to_string())?;
    if !resp.ok() {
        return Err(format!("HTTP {}", resp.status()));
    }
    let ab = resp.array_buffer().map_err(|e| format!("array_buffer: {e:?}"))?;
    let buf = JsFuture::from(ab).await.map_err(|e| format!("array_buffer rejected: {e:?}"))?;
    let bytes = js_sys::Uint8Array::new(&buf).to_vec();
    if url.ends_with(".b64") { decode_b64(&bytes) } else { Ok(bytes) }
}

fn rot_y(x: f32, z: f32, cos_t: f32, sin_t: f32) -> (f32, f32) {
    (x * cos_t + z * sin_t, -x * sin_t + z * cos_t)
}

pub struct PendingLaneFetches {
    items: Vec<(&'static str, String, Result<js_sys::Promise, String>)>,
}

/// Start fetching all lane GLB models immediately in parallel.
pub fn start_lane_fetches() -> PendingLaneFetches {
    let mut models: Vec<(&'static str, &'static str)> = Vec::new();
    for p in PLACEMENTS.iter().filter(|p| p.lane == 11 || matches!(p.item, "M22" | "M26" | "M27" | "M29" | "M30" | "M34" | "M35")) {
        if !models.iter().any(|(m, _)| *m == p.model) {
            models.push((p.model, "../assets/models/lanes7_12"));
        }
    }
    // Single-fetch modular hero kit shared across Tundra / Adriatic / Levant / Egypt
    models.push((BIOME_HERO_KIT, "../assets/models"));
    let win = web_sys::window();
    let mut items = Vec::with_capacity(models.len());
    for (model, dir) in models {
        let url = format!("{dir}/{model}");
        let pr = win.as_ref().map(|w| w.fetch_with_str(&url)).ok_or_else(|| "no window".to_string());
        items.push((model, url, pr));
    }
    PendingLaneFetches { items }
}

/// Finish awaiting + parsing the pre-started lane GLB models and bake world-space meshes.
pub async fn finish_lane_meshes(pending: PendingLaneFetches, terrain: &Terrain) -> LaneMeshes {
    let mut parsed: HashMap<&'static str, Vec<crate::glb::GlbPart>> = HashMap::new();
    let mut loaded_info: Vec<String> = Vec::new();
    let mut errors: Vec<String> = Vec::new();
    for (model, url, pr) in pending.items {
        let res = match pr { Ok(p) => finish_fetch_bytes(&url, p).await, Err(e) => Err(e) };
        match res {
            Ok(bytes) => {
                let nbytes = bytes.len();
                match parse_glb(&bytes) {
                    Ok(parts) => {
                        let names: Vec<String> = parts.iter().map(|p| format!("{}:{}v", p.name, p.vertices.len() / 3)).collect();
                        loaded_info.push(format!("\"{model}\":{{\"bytes\":{nbytes},\"parts\":[{}]}}", names.iter().map(|n| format!("\"{n}\"")).collect::<Vec<_>>().join(",")));
                        parsed.insert(model, parts);
                    }
                    Err(e) => errors.push(format!("{model}: {e}")),
                }
            }
            Err(e) => errors.push(format!("{model}: {e}")),
        }
    }
    let mut out = LaneMeshes { day: Vec::new(), biome_day: std::array::from_fn(|_| BiomeGeometry::default()), mist: Vec::new(), night_dome: Vec::new(), night_props: Vec::new(), report: String::new() };
    let mut used: Vec<usize> = Vec::new();
    let mut missing_parts: Vec<String> = Vec::new();
    let mut lane_tris = [0usize; 13];
    for p in PLACEMENTS.iter().filter(|p| p.lane == 11 || matches!(p.item, "M26" | "M27" | "M29" | "M30" | "M34" | "M35")) {
        let parts = match parsed.get(p.model) { Some(v) => v, None => continue };
        let part = match parts.iter().find(|g| g.name == p.part) {
            Some(g) if !g.vertices.is_empty() => g,
            _ => { missing_parts.push(format!("{}/{}", p.model, p.part)); continue; }
        };
        let th = p.yaw.to_radians();
        let (sin_t, cos_t) = th.sin_cos();
        let ground_y = terrain.sample_height(p.x, p.z);
        let gy = ground_y + p.y_off;
        let dst = match p.bucket {
            Bucket::Day => &mut out.day,
            Bucket::Mist => &mut out.mist,
            Bucket::NightDome => &mut out.night_dome,
            Bucket::NightProp => &mut out.night_props,
        };
        let base = dst.len();
        dst.extend(part.vertices.iter().map(|v| {
            let (sx, sz) = (v.position[0] * p.scale, v.position[2] * p.scale);
            let (rx, rz) = rot_y(sx, sz, cos_t, sin_t);
            let (nx, nz) = rot_y(v.normal[0], v.normal[2], cos_t, sin_t);
            let wy = gy + v.position[1] * p.scale;
            let aux = if v.aux < 0.0 {
                v.aux
            } else if p.bucket == Bucket::Day {
                (wy - ground_y).max(0.0)
            } else {
                8.0
            };
            Vertex::new_linear(
                [p.x + rx, wy, p.z + rz],
                [nx, v.normal[1], nz],
                v.color,
            ).with_aux(aux).with_uv(v.uv)
        }));
        let tris = (dst.len() - base) / 3;
        lane_tris[p.lane as usize] += tris;
        used.push(tris);
    }
    let mut indexed_parts = HashMap::new();
    // V19: Bake deterministic ecological-zone meshes for all non-Finland flyway biomes (1..=7)
    for b in crate::biome::BiomeId::all().into_iter().filter(|&b| b != crate::biome::BiomeId::Finland) {
        let placements = crate::biome::scatter_biome_props(b, terrain, 79.30);
        let dst = &mut out.biome_day[b.index()];
        for bp in placements {
            let model_key = match bp.source {
                crate::biome::BiomeAssetSource::HeroKit => BIOME_HERO_KIT,
                crate::biome::BiomeAssetSource::ReusedBoulders => M29,
                crate::biome::BiomeAssetSource::ReusedMarshPools => M22,
                crate::biome::BiomeAssetSource::ReusedDeadSnag => M30,
                crate::biome::BiomeAssetSource::ReusedFernShrub => M35,
                crate::biome::BiomeAssetSource::ReusedWildflowers => M34,
            };
            let Some(parts) = parsed.get(model_key) else { continue };
            let Some(part) = parts.iter().find(|g| g.name == bp.part && !g.vertices.is_empty()) else { continue };
            let part = indexed_parts.entry((model_key, bp.part)).or_insert_with(|| index_part(&part.vertices));
            let offset = u32::try_from(dst.vertices.len()).expect("biome exceeds u32 index space");
            dst.indices.extend(part.indices.iter().map(|&i| offset + i));
            let th = bp.yaw_deg.to_radians();
            let (sin_t, cos_t) = th.sin_cos();
            let ground_y = terrain.sample_height(bp.x, bp.z);
            let gy = ground_y + bp.y_off;
            dst.vertices.extend(part.vertices.iter().map(|v| {
                let (sx, sz) = (v.position[0] * bp.scale, v.position[2] * bp.scale);
                let (rx, rz) = rot_y(sx, sz, cos_t, sin_t);
                let (nx, nz) = rot_y(v.normal[0], v.normal[2], cos_t, sin_t);
                let c = [
                    (v.color[0] * bp.tint[0]).clamp(0.0, 2.0),
                    (v.color[1] * bp.tint[1]).clamp(0.0, 2.0),
                    (v.color[2] * bp.tint[2]).clamp(0.0, 2.0),
                ];
                let wy = gy + v.position[1] * bp.scale;
                let aux = if v.aux < 0.0 { v.aux } else { (wy - ground_y).max(0.0) };
                Vertex::new_linear(
                    [bp.x + rx, wy, bp.z + rz],
                    [nx, v.normal[1], nz],
                    c,
                ).with_aux(aux).with_uv(v.uv)
            }));
        }
    }
    out.report = format!(
        "{{\"placements\":{},\"day_tris\":{},\"mist_tris\":{},\"night_dome_tris\":{},\"night_prop_tris\":{},\"lane_tris\":{{\"7\":{},\"8\":{},\"9\":{},\"10\":{},\"11\":{},\"12\":{}}},\"models\":{{{}}},\"errors\":[{}]}}",
        used.len(), out.day.len() / 3, out.mist.len() / 3, out.night_dome.len() / 3, out.night_props.len() / 3,
        lane_tris[7], lane_tris[8], lane_tris[9], lane_tris[10], lane_tris[11], lane_tris[12],
        loaded_info.join(","),
        errors.iter().chain(missing_parts.iter()).map(|e| format!("\"{}\"", e.replace('"', "'"))).collect::<Vec<_>>().join(",")
    );
    out
}
#[cfg(test)]
mod biome_mesh_tests {
    use super::*;

    #[test]
    fn welding_preserves_triangle_order_and_every_attribute_bit() {
        let a = Vertex::new_linear([1.0, 0.0, -1.0], [0.0, 1.0, 0.0], [0.5; 3]);
        let mut seam = a;
        seam.uv[0] = 0.25;
        let mut marker = a;
        marker.aux = -1.0;
        let mut signed_zero = a;
        signed_zero.position[1] = -0.0;
        let mut hard_edge = a;
        hard_edge.normal[1] = -1.0;
        let mut other_color = a;
        other_color.color[0] = 0.25;
        let original = [a, seam, marker, a, signed_zero, hard_edge, seam, a, other_color];
        let packed = index_part(&original);
        assert_eq!(packed.vertices.len(), 6);
        let expanded: Vec<_> = packed.indices.iter().map(|&i| packed.vertices[i as usize]).collect();
        assert_eq!(bytemuck::cast_slice::<Vertex, u8>(&expanded), bytemuck::cast_slice::<Vertex, u8>(&original));
        assert!(index_part(&[]).indices.is_empty());
    }
}
