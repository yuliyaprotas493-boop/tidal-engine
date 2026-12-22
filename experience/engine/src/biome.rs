//! Multi-biome continuous world system (`BiomeId`, `BiomeUniform`, continuous
//! latitude auto-blending across the 8-biome Afro-Palearctic flyway, and
//! deterministic ecological-zone prop scattering).
//!
//! All colours, atmospheric parameters, and procedural placements here are
//! VISUAL / ECOLOGICAL PARAMETERS grounded in real flyway habitat references
//! (01 Finland boreal wetland, 02 Kolguev Arctic tundra, 03 Adriatic karst
//! coast, 04 Levant Rift Valley, 05 Egypt Nile Delta & desert, 06 Wadden Sea
//! tidal mudflats, 07 European Alpine migration pass, 08 Sahel Inner Niger
//! Delta floodplain). Real DEM elevations, shoreline geometry, and 3104
//! Movebank GPS data are never modified.

use bytemuck::{Pod, Zeroable};
use crate::render::srgb_to_linear;
use crate::terrain::Terrain;

/// Eight flyway biomes covering the full Afro-Palearctic migration corridor
/// (`70°N → 15°N`), matching `docs/ART_DIRECTION.md` and `docs/WORLD_STATE.md`.
#[repr(u32)]
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum BiomeId {
    Finland = 0,
    Tundra = 1,
    Adriatic = 2,
    Levant = 3,
    Egypt = 4,
    Wadden = 5,
    Alpine = 6,
    Sahel = 7,
}

impl BiomeId {
    pub const COUNT: usize = 8;

    pub const fn all() -> [BiomeId; Self::COUNT] {
        [
            BiomeId::Finland,
            BiomeId::Tundra,
            BiomeId::Adriatic,
            BiomeId::Levant,
            BiomeId::Egypt,
            BiomeId::Wadden,
            BiomeId::Alpine,
            BiomeId::Sahel,
        ]
    }

    /// North-to-south geographic flyway order (`69.1°N → 15.2°N`) for continuous
    /// latitudinal morphing during flight or latitude scrubbing.
    pub const fn flyway_north_to_south() -> [BiomeId; Self::COUNT] {
        [
            BiomeId::Tundra,   // 69.1°N Kolguev Island
            BiomeId::Finland,  // 62.3°N North Karelia / Liminka Bay
            BiomeId::Wadden,   // 53.4°N Wadden Sea Tidal Mudflats
            BiomeId::Alpine,   // 46.5°N European Alpine Pass
            BiomeId::Adriatic, // 43.0°N Dalmatian Karst Coast
            BiomeId::Levant,   // 33.1°N Hula Rift Valley
            BiomeId::Egypt,    // 31.0°N Nile Delta & Desert
            BiomeId::Sahel,    // 15.2°N Inner Niger Delta (Sahel)
        ]
    }

    pub const fn index(self) -> usize {
        self as usize
    }

    pub const fn from_index(idx: u32) -> Self {
        match idx {
            1 => BiomeId::Tundra,
            2 => BiomeId::Adriatic,
            3 => BiomeId::Levant,
            4 => BiomeId::Egypt,
            5 => BiomeId::Wadden,
            6 => BiomeId::Alpine,
            7 => BiomeId::Sahel,
            _ => BiomeId::Finland,
        }
    }

    pub fn from_slug(s: &str) -> Option<Self> {
        match s.trim().to_ascii_lowercase().as_str() {
            "0" | "01" | "finland" | "boreal" | "karelia" => Some(BiomeId::Finland),
            "1" | "02" | "tundra" | "arctic" | "kolguev" => Some(BiomeId::Tundra),
            "2" | "03" | "adriatic" | "dalmatia" | "karst" | "mediterranean" => Some(BiomeId::Adriatic),
            "3" | "04" | "levant" | "hula" | "rift" => Some(BiomeId::Levant),
            "4" | "05" | "egypt" | "nile" | "desert" | "manzala" => Some(BiomeId::Egypt),
            "5" | "06" | "wadden" | "mudflats" | "northsea" | "tidal" => Some(BiomeId::Wadden),
            "6" | "07" | "alpine" | "alps" | "pass" | "mountain" => Some(BiomeId::Alpine),
            "7" | "08" | "sahel" | "savanna" | "niger" | "mali" => Some(BiomeId::Sahel),
            _ => None,
        }
    }

    pub const fn slug(self) -> &'static str {
        match self {
            BiomeId::Finland => "finland",
            BiomeId::Tundra => "tundra",
            BiomeId::Adriatic => "adriatic",
            BiomeId::Levant => "levant",
            BiomeId::Egypt => "egypt",
            BiomeId::Wadden => "wadden",
            BiomeId::Alpine => "alpine",
            BiomeId::Sahel => "sahel",
        }
    }

    pub const fn latitude_deg(self) -> f32 {
        match self {
            BiomeId::Tundra => 69.08,
            BiomeId::Finland => 62.32,
            BiomeId::Wadden => 53.40,
            BiomeId::Alpine => 46.50,
            BiomeId::Adriatic => 43.02,
            BiomeId::Levant => 33.10,
            BiomeId::Egypt => 31.03,
            BiomeId::Sahel => 15.20,
        }
    }

    pub const fn label_zh(self) -> &'static str {
        match self {
            BiomeId::Finland => "01 芬兰湿地",
            BiomeId::Tundra => "02 北极苔原",
            BiomeId::Adriatic => "03 亚得里亚海",
            BiomeId::Levant => "04 黎凡特裂谷",
            BiomeId::Egypt => "05 埃及绿洲",
            BiomeId::Wadden => "06 瓦登海滩涂",
            BiomeId::Alpine => "07 阿尔卑斯山口",
            BiomeId::Sahel => "08 萨赫勒洪泛湿地",
        }
    }

    pub const fn label_en(self) -> &'static str {
        match self {
            BiomeId::Finland => "North Karelia · Boreal Wetland",
            BiomeId::Tundra => "Kolguev Island · Arctic Tundra",
            BiomeId::Adriatic => "Dalmatian Coast · Karst & Sea",
            BiomeId::Levant => "Hula Rift Valley · Wadi & Marsh",
            BiomeId::Egypt => "Nile Delta · Oasis & Dunes",
            BiomeId::Wadden => "Wadden Sea · Tidal Mudflats",
            BiomeId::Alpine => "European Alps · Migration Pass",
            BiomeId::Sahel => "Inner Niger Delta · Sahel Savanna",
        }
    }

    pub const fn coord_label(self) -> &'static str {
        match self {
            BiomeId::Finland => "62°19′ N · 30°14′ E",
            BiomeId::Tundra => "69°05′ N · 49°15′ E",
            BiomeId::Adriatic => "43°01′ N · 17°28′ E",
            BiomeId::Levant => "33°06′ N · 35°36′ E",
            BiomeId::Egypt => "31°02′ N · 32°10′ E",
            BiomeId::Wadden => "53°24′ N · 5°48′ E",
            BiomeId::Alpine => "46°30′ N · 9°48′ E",
            BiomeId::Sahel => "15°12′ N · 4°06′ W",
        }
    }

    /// Multiplicative tint applied when reusing shared rocks (`M29`) across biomes.
    pub const fn reused_rock_tint_linear(self) -> [f32; 3] {
        match self {
            BiomeId::Finland => [1.00, 1.00, 1.00],
            BiomeId::Tundra => [0.78, 0.84, 0.86],
            BiomeId::Adriatic => [1.28, 1.25, 1.18],
            BiomeId::Levant => [1.14, 0.98, 0.78],
            BiomeId::Egypt => [1.22, 1.02, 0.72],
            BiomeId::Wadden => [0.76, 0.78, 0.75],
            BiomeId::Alpine => [0.92, 0.96, 1.04],
            BiomeId::Sahel => [1.20, 0.94, 0.68],
        }
    }
}

/// GPU uniform driving all five shaders (`@group(0) @binding(2)`).
/// 144 bytes = 9 × `vec4<f32>`. All RGB channels are linear space.
#[repr(C)]
#[derive(Clone, Copy, Debug, Pod, Zeroable)]
pub struct BiomeUniform {
    /// rgb: wet/lowland/oasis ground albedo; w: wetness strength (0..1)
    pub ground_low: [f32; 4],
    /// rgb: primary meadow/lichen/maquis/sand albedo; w: micro-grain amplitude
    pub ground_main: [f32; 4],
    /// rgb: slope rock/karst/permafrost/sandstone albedo; w: rock exposure bias
    pub ground_slope: [f32; 4],
    /// rgb: shallow shore / highland highlight albedo; w: grass blade height scale
    pub ground_high: [f32; 4],
    /// rgb: shallow water linear tint; w: wave choppiness multiplier
    pub water_shallow: [f32; 4],
    /// rgb: deep water linear tint; w: shore forest reflection strength
    pub water_deep: [f32; 4],
    /// rgb: horizon sky linear color; w: cloud coverage threshold shift
    pub sky_horizon: [f32; 4],
    /// rgb: zenith sky linear color; w: fog/haze density multiplier
    pub sky_zenith: [f32; 4],
    /// rgb: ground-bounce ambient multiplier; w: sun warmth tint (-0.2..+0.3)
    pub bounce_and_tint: [f32; 4],
    /// V27 physical-world complexity channels (smoothly interpolated across latitudes):
    /// x: arid_salt_pan (0..1: dry sabkha cracks, Nile oasis knife-edge, Sahel braided delta, aeolian glint)
    /// y: ice_aurora    (0..1: Arctic drift-ice floes, Alpine glacial shelf, snow diamond glint, aurora)
    /// z: horizon_ridge (0..1: distant 30-80km horizon mountain/mesa/headland silhouette & strata scale)
    /// w: water_clarity (-1..+1: -1 dendritic Wadden mudflat/marsh tannin, +1 Adriatic crystal caustics)
    pub biome_fx: [f32; 4],
}

pub const BIOME_UNIFORM_BYTES: usize = core::mem::size_of::<BiomeUniform>();
const _: () = assert!(BIOME_UNIFORM_BYTES == 160, "BiomeUniform must be 160 bytes");

fn lin4(srgb: [f32; 3], w: f32) -> [f32; 4] {
    let l = srgb_to_linear(srgb);
    [l[0], l[1], l[2], w]
}

fn lerp4(a: [f32; 4], b: [f32; 4], t: f32) -> [f32; 4] {
    let u = 1.0 - t;
    [
        a[0] * u + b[0] * t,
        a[1] * u + b[1] * t,
        a[2] * u + b[2] * t,
        a[3] * u + b[3] * t,
    ]
}

impl Default for BiomeUniform {
    fn default() -> Self {
        Self::for_biome(BiomeId::Finland)
    }
}

impl BiomeUniform {
    /// Calibrated linear palette & optical profile for each flyway biome.
    pub fn for_biome(id: BiomeId) -> Self {
        match id {
            // 01 Finland: Liminka Bay / North Karelia boreal wetland & meadow
            BiomeId::Finland => Self {
                ground_low: [0.150, 0.175, 0.120, 1.00],
                ground_main: [0.315, 0.355, 0.155, 1.00],
                ground_slope: [0.330, 0.325, 0.295, 0.00],
                ground_high: [0.360, 0.375, 0.290, 1.00],
                water_shallow: lin4([0.22, 0.27, 0.18], 1.00),
                water_deep: lin4([0.05, 0.08, 0.11], 0.65),
                sky_horizon: lin4([0.68, 0.77, 0.86], 0.00),
                sky_zenith: lin4([0.15, 0.31, 0.58], 1.00),
                bounce_and_tint: [0.48, 0.51, 0.35, 0.00],
                biome_fx: [0.00, 0.22, 0.42, 0.05],
            },
            // 02 Arctic Tundra: Kolguev Island permafrost moss-lichen & icy ponds
            BiomeId::Tundra => Self {
                ground_low: [0.135, 0.145, 0.125, 0.92],
                ground_main: [0.275, 0.265, 0.175, 1.15],
                ground_slope: [0.295, 0.315, 0.320, 0.18],
                ground_high: [0.395, 0.405, 0.355, 0.46],
                water_shallow: lin4([0.19, 0.27, 0.32], 1.18),
                water_deep: lin4([0.05, 0.09, 0.14], 0.22),
                sky_horizon: lin4([0.64, 0.72, 0.80], -0.05),
                sky_zenith: lin4([0.18, 0.28, 0.44], 1.24),
                bounce_and_tint: [0.44, 0.46, 0.42, -0.10],
                biome_fx: [0.00, 0.95, 0.38, -0.20],
            },
            // 03 Adriatic Coast: Dalmatian karst limestone, cypress/olive & turquoise sea
            BiomeId::Adriatic => Self {
                ground_low: [0.455, 0.435, 0.375, 0.42],
                ground_main: [0.355, 0.340, 0.215, 1.05],
                ground_slope: [0.585, 0.565, 0.510, 0.36],
                ground_high: [0.640, 0.615, 0.555, 0.52],
                water_shallow: lin4([0.14, 0.56, 0.58], 1.22),
                water_deep: lin4([0.03, 0.17, 0.32], 0.16),
                sky_horizon: lin4([0.74, 0.85, 0.95], 0.14),
                sky_zenith: lin4([0.10, 0.30, 0.68], 0.55),
                bounce_and_tint: [0.60, 0.58, 0.48, 0.12],
                biome_fx: [0.08, 0.00, 0.78, 1.00],
            },
            // 04 Levant Rift Valley: Hula marsh + ochre wadi limestone & dry maquis
            BiomeId::Levant => Self {
                ground_low: [0.220, 0.245, 0.145, 0.58],
                ground_main: [0.475, 0.375, 0.225, 1.18],
                ground_slope: [0.545, 0.445, 0.315, 0.30],
                ground_high: [0.610, 0.505, 0.355, 0.34],
                water_shallow: lin4([0.24, 0.38, 0.30], 0.78),
                water_deep: lin4([0.07, 0.15, 0.17], 0.35),
                sky_horizon: lin4([0.85, 0.79, 0.71], 0.18),
                sky_zenith: lin4([0.20, 0.39, 0.66], 0.96),
                bounce_and_tint: [0.64, 0.52, 0.36, 0.18],
                biome_fx: [0.45, 0.00, 0.72, -0.42],
            },
            // 05 Egypt Nile Delta & Desert: golden sand dunes, date palm oasis & silty lagoon
            BiomeId::Egypt => Self {
                ground_low: [0.285, 0.290, 0.165, 0.32],
                ground_main: [0.655, 0.515, 0.305, 1.25],
                ground_slope: [0.605, 0.465, 0.285, 0.22],
                ground_high: [0.735, 0.595, 0.375, 0.14],
                water_shallow: lin4([0.25, 0.42, 0.34], 0.85),
                water_deep: lin4([0.06, 0.16, 0.18], 0.20),
                sky_horizon: lin4([0.90, 0.82, 0.69], 0.26),
                sky_zenith: lin4([0.22, 0.44, 0.70], 1.42),
                bounce_and_tint: [0.72, 0.58, 0.38, 0.24],
                biome_fx: [0.95, 0.00, 0.62, 0.20],
            },
            // 06 Wadden Sea: UNESCO intertidal mudflats, saltmarsh cordgrass & North Sea mist
            BiomeId::Wadden => Self {
                ground_low: [0.165, 0.145, 0.118, 1.00],
                ground_main: [0.285, 0.305, 0.185, 1.12],
                ground_slope: [0.290, 0.285, 0.265, 0.14],
                ground_high: [0.455, 0.440, 0.365, 0.68],
                water_shallow: lin4([0.20, 0.33, 0.32], 1.32),
                water_deep: lin4([0.05, 0.11, 0.16], 0.30),
                sky_horizon: lin4([0.72, 0.79, 0.85], -0.06),
                sky_zenith: lin4([0.16, 0.32, 0.56], 1.18),
                bounce_and_tint: [0.50, 0.52, 0.46, -0.04],
                biome_fx: [0.18, 0.05, 0.14, -0.88],
            },
            // 07 European Alps: high-altitude autumn larch treeline, granite scree & glacial tarn
            BiomeId::Alpine => Self {
                ground_low: [0.175, 0.200, 0.155, 0.85],
                ground_main: [0.355, 0.330, 0.175, 1.08],
                ground_slope: [0.465, 0.480, 0.510, 0.42],
                ground_high: [0.760, 0.790, 0.830, 0.48],
                water_shallow: lin4([0.14, 0.44, 0.48], 1.15),
                water_deep: lin4([0.03, 0.12, 0.24], 0.38),
                sky_horizon: lin4([0.74, 0.84, 0.94], 0.08),
                sky_zenith: lin4([0.09, 0.24, 0.62], 0.62),
                bounce_and_tint: [0.54, 0.58, 0.58, -0.06],
                biome_fx: [0.00, 0.80, 1.00, 0.74],
            },
            // 08 Sahel Savanna Wetland: Inner Niger Delta seasonal floodplain, ochre savanna & Harmattan haze
            BiomeId::Sahel => Self {
                ground_low: [0.245, 0.255, 0.140, 0.76],
                ground_main: [0.575, 0.425, 0.235, 1.24],
                ground_slope: [0.580, 0.390, 0.245, 0.28],
                ground_high: [0.705, 0.560, 0.355, 0.28],
                water_shallow: lin4([0.32, 0.38, 0.26], 0.72),
                water_deep: lin4([0.10, 0.16, 0.14], 0.26),
                sky_horizon: lin4([0.92, 0.80, 0.64], 0.22),
                sky_zenith: lin4([0.24, 0.44, 0.68], 1.50),
                bounce_and_tint: [0.70, 0.54, 0.34, 0.26],
                biome_fx: [0.68, 0.00, 0.32, -0.68],
            },
        }
    }

    /// Smoothly interpolate between two biome profiles (t in 0..=1) for continuous flight.
    pub fn lerp(a: Self, b: Self, t: f32) -> Self {
        let t = t.clamp(0.0, 1.0);
        Self {
            ground_low: lerp4(a.ground_low, b.ground_low, t),
            ground_main: lerp4(a.ground_main, b.ground_main, t),
            ground_slope: lerp4(a.ground_slope, b.ground_slope, t),
            ground_high: lerp4(a.ground_high, b.ground_high, t),
            water_shallow: lerp4(a.water_shallow, b.water_shallow, t),
            water_deep: lerp4(a.water_deep, b.water_deep, t),
            sky_horizon: lerp4(a.sky_horizon, b.sky_horizon, t),
            sky_zenith: lerp4(a.sky_zenith, b.sky_zenith, t),
            bounce_and_tint: lerp4(a.bounce_and_tint, b.bounce_and_tint, t),
            biome_fx: lerp4(a.biome_fx, b.biome_fx, t),
        }
    }

    /// Continuous latitude-driven biome auto-blending across the 8-biome flyway
    /// (`69.1°N Tundra → 15.2°N Sahel`). Returns `(north_biome, south_biome, blend_t, uniform)`.
    pub fn from_latitude_deg(lat_deg: f64) -> (BiomeId, BiomeId, f32, Self) {
        let order = BiomeId::flyway_north_to_south();
        let lat = lat_deg as f32;
        if lat >= order[0].latitude_deg() {
            let b = order[0];
            return (b, b, 0.0, Self::for_biome(b));
        }
        let last = order[order.len() - 1];
        if lat <= last.latitude_deg() {
            return (last, last, 0.0, Self::for_biome(last));
        }
        for pair in order.windows(2) {
            let north = pair[0];
            let south = pair[1];
            let hi = north.latitude_deg();
            let lo = south.latitude_deg();
            if lat <= hi && lat >= lo {
                let span = (hi - lo).max(1e-4);
                let t = ((hi - lat) / span).clamp(0.0, 1.0);
                let u = Self::lerp(Self::for_biome(north), Self::for_biome(south), t);
                return (north, south, t, u);
            }
        }
        (BiomeId::Finland, BiomeId::Finland, 0.0, Self::for_biome(BiomeId::Finland))
    }
}

/// Source model key for procedural biome scattering (either the shared hero kit
/// or reused V14-V17 natural assets).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum BiomeAssetSource {
    HeroKit,
    ReusedBoulders,
    ReusedMarshPools,
    ReusedDeadSnag,
    ReusedFernShrub,
    ReusedWildflowers,
}

#[derive(Clone, Copy, Debug)]
pub struct BiomePlacement {
    pub source: BiomeAssetSource,
    pub part: &'static str,
    pub x: f32,
    pub z: f32,
    pub yaw_deg: f32,
    pub scale: f32,
    pub y_off: f32,
    pub tint: [f32; 3],
}

fn hash_u32(mut x: u32) -> u32 {
    x ^= x >> 16;
    x = x.wrapping_mul(0x7feb_352d);
    x ^= x >> 15;
    x = x.wrapping_mul(0x846c_a68b);
    x ^= x >> 16;
    x
}

fn rand01(seed: u32) -> f32 {
    (hash_u32(seed) & 0x00ff_ffff) as f32 / 16_777_216.0
}

/// Estimate local slope proxy (`1 - normal.y`) from real DEM height samples.
fn sample_slope(terrain: &Terrain, x: f32, z: f32) -> f32 {
    let eps = 2.0f32;
    let hx = terrain.sample_height(x + eps, z) - terrain.sample_height(x - eps, z);
    let hz = terrain.sample_height(x, z + eps) - terrain.sample_height(x, z - eps);
    let dx = hx / (2.0 * eps);
    let dz = hz / (2.0 * eps);
    let ny = 1.0 / (1.0 + dx * dx + dz * dz).sqrt();
    (1.0 - ny).clamp(0.0, 1.0)
}

/// Deterministic ecological-zone prop scatterer driven by real DEM elevation,
/// slope, and height-above-water (`water_level_m`).
pub fn scatter_biome_props(
    biome: BiomeId,
    terrain: &Terrain,
    water_level_m: f32,
) -> Vec<BiomePlacement> {
    if biome == BiomeId::Finland {
        return Vec::new();
    }
    let mut out = Vec::with_capacity(96);
    let rock_tint = biome.reused_rock_tint_linear();
    let base_seed = (biome.index() as u32 + 1).wrapping_mul(0x9e37_79b9);

    // 1. Focal architectural / ecological anchors placed on validated dry terrain
    let anchor_slots: &[(f32, f32)] = &[
        (-16.0, -24.0),
        (19.5, -31.0),
        (-34.0, -44.0),
        (32.0, -48.0),
    ];
    for (i, &(ax, az)) in anchor_slots.iter().enumerate() {
        let y = terrain.sample_height(ax, az);
        if y < water_level_m + 0.35 {
            continue;
        }
        let s = base_seed.wrapping_add((i as u32).wrapping_mul(7919));
        let yaw = rand01(s) * 360.0;
        match biome {
            BiomeId::Tundra => {
                let part = match i {
                    0 => "B02_TundraPermafrostPool",
                    1 => "B14_ArcticDriftwoodIce",
                    2 => "B01_TundraDwarfBirchLichen",
                    _ => "B22_TundraReindeerHerdAntlers",
                };
                out.push(BiomePlacement {
                    source: BiomeAssetSource::HeroKit,
                    part,
                    x: ax,
                    z: az,
                    yaw_deg: yaw,
                    scale: 1.05 + 0.25 * rand01(s + 1),
                    y_off: 0.02,
                    tint: [1.0, 1.0, 1.0],
                });
            }
            BiomeId::Adriatic => {
                let (part, yaw_use, y_off) = match i {
                    0 => ("B05_AdriaticStoneVilla", 22.0, -0.05),
                    1 => ("B17_AdriaticHarborPierBoat", -24.0, 0.0),
                    2 => ("B04_AdriaticOliveTerrace", yaw, 0.0),
                    _ => ("B23_AdriaticLimestoneChapelArch", -35.0, -0.04),
                };
                out.push(BiomePlacement {
                    source: BiomeAssetSource::HeroKit,
                    part,
                    x: ax,
                    z: az,
                    yaw_deg: yaw_use,
                    scale: 0.98 + 0.16 * rand01(s + 1),
                    y_off,
                    tint: [1.0, 1.0, 1.0],
                });
            }
            BiomeId::Levant => {
                let part = match i {
                    0 => "B18_LevantPapyrusStorkMarsh",
                    1 => "B06_LevantAcaciaWadi",
                    2 => "B23_AdriaticLimestoneChapelArch",
                    _ => "B24_EgyptOasisWellShaduf",
                };
                out.push(BiomePlacement {
                    source: BiomeAssetSource::HeroKit,
                    part,
                    x: ax,
                    z: az,
                    yaw_deg: yaw,
                    scale: 1.05 + 0.24 * rand01(s + 1),
                    y_off: 0.0,
                    tint: [1.0, 1.0, 1.0],
                });
            }
            BiomeId::Egypt => {
                let (part, yaw_use, y_off) = match i {
                    0 => ("B08_EgyptMudbrickHouse", 16.0, -0.04),
                    1 => ("B13_NileFeluccaBoat", -28.0, 0.02),
                    2 => ("B07_EgyptDatePalm", yaw, 0.0),
                    _ => ("B24_EgyptOasisWellShaduf", -22.0, -0.02),
                };
                out.push(BiomePlacement {
                    source: BiomeAssetSource::HeroKit,
                    part,
                    x: ax,
                    z: az,
                    yaw_deg: yaw_use,
                    scale: 0.98 + 0.16 * rand01(s + 1),
                    y_off,
                    tint: [1.0, 1.0, 1.0],
                });
            }
            BiomeId::Wadden => {
                let (part, yaw_use, y_off) = match i {
                    0 => ("B10_WaddenWindmillShed", 18.0, -0.04),
                    1 => ("B21_FinlandBoardwalkWatchtower", -22.0, 0.0),
                    2 => ("B15_WaddenSaltmarshFlock", yaw, 0.0),
                    _ => ("B09_WaddenGroynesDike", yaw, 0.0),
                };
                out.push(BiomePlacement {
                    source: BiomeAssetSource::HeroKit,
                    part,
                    x: ax,
                    z: az,
                    yaw_deg: yaw_use,
                    scale: 0.98 + 0.18 * rand01(s + 1),
                    y_off,
                    tint: [1.0, 1.0, 1.0],
                });
            }
            BiomeId::Alpine => {
                let part = match i {
                    0 | 2 => "B25_AlpineValaisStadelBarn",
                    1 => "B16_AlpineIbexStoneCairn",
                    _ => "B11_AlpineCragLarch",
                };
                out.push(BiomePlacement {
                    source: BiomeAssetSource::HeroKit,
                    part,
                    x: ax,
                    z: az,
                    yaw_deg: yaw,
                    scale: 1.04 + 0.22 * rand01(s + 1),
                    y_off: -0.03,
                    tint: [1.0, 1.0, 1.0],
                });
            }
            BiomeId::Sahel => {
                let part = match i {
                    0 | 2 => "B12_SahelBaobab",
                    1 => "B26_SahelFloodplainHeronPirogue",
                    _ => "B24_EgyptOasisWellShaduf",
                };
                out.push(BiomePlacement {
                    source: BiomeAssetSource::HeroKit,
                    part,
                    x: ax,
                    z: az,
                    yaw_deg: yaw,
                    scale: 1.04 + 0.22 * rand01(s + 1),
                    y_off: 0.0,
                    tint: [1.0, 1.0, 1.0],
                });
            }
            BiomeId::Finland => {}
        }
    }

    // 2. Ecological grid-jitter scatter over the visible flight corridor
    let rock_parts = [
        "M29_V05_GiantErratic",
        "M29_V04_BigErratic",
        "M29_V07_FlatSlab",
        "M29_V06_SplitRock",
        "M29_V02_MediumRound",
    ];
    let step = 11.5f32;
    for gx in -6i32..=6 {
        for gz in -7i32..=2 {
            let cell_seed = base_seed
                .wrapping_add(((gx + 32) as u32).wrapping_mul(374_761_393))
                .wrapping_add(((gz + 32) as u32).wrapping_mul(668_265_263));
            let jx = (rand01(cell_seed + 11) - 0.5) * step * 0.78;
            let jz = (rand01(cell_seed + 17) - 0.5) * step * 0.78;
            let x = gx as f32 * step + jx;
            let z = gz as f32 * step + jz;

            // Keep spawn camera pad (0, 3) clear so view is never obstructed
            let dx_cam = x;
            let dz_cam = z - 3.0;
            if dx_cam * dx_cam + dz_cam * dz_cam < 56.0 {
                continue;
            }
            let y = terrain.sample_height(x, z);
            let haw = y - water_level_m;
            if haw < 0.08 {
                continue;
            }
            let slope = sample_slope(terrain, x, z);
            let r_pick = rand01(cell_seed + 23);
            let yaw_deg = rand01(cell_seed + 29) * 360.0;
            let sc_var = 0.82 + 0.42 * rand01(cell_seed + 31);

            // V24/V25: Organic multi-scale ecological patch clustering (groves + open breathing vistas)
            let grove_wave = 0.5
                + 0.30 * (x * 0.065 + (biome.index() as f32) * 1.3).sin() * (z * 0.058 - 0.7).cos()
                + 0.20 * ((x * 0.032 - z * 0.041) + 2.1).cos();
            let shore_bonus = if haw < 2.8 { 0.16 } else { 0.0 };
            let local_thresh = (0.42 + grove_wave * 0.36 + shore_bonus).clamp(0.28, 0.82);
            if r_pick > local_thresh {
                continue;
            }

            let rock_part = rock_parts[(hash_u32(cell_seed + 37) as usize) % rock_parts.len()];

            let placement = match biome {
                BiomeId::Tundra => {
                    if haw < 2.2 && r_pick < 0.22 {
                        BiomePlacement {
                            source: BiomeAssetSource::HeroKit,
                            part: "B02_TundraPermafrostPool",
                            x, z, yaw_deg, scale: sc_var * 0.95, y_off: 0.03, tint: [1.0, 1.0, 1.0],
                        }
                    } else if haw < 3.5 && r_pick < 0.32 {
                        BiomePlacement {
                            source: BiomeAssetSource::HeroKit,
                            part: "B14_ArcticDriftwoodIce",
                            x, z, yaw_deg, scale: sc_var * 0.96, y_off: 0.0, tint: [1.0, 1.0, 1.0],
                        }
                    } else if r_pick < 0.40 {
                        BiomePlacement {
                            source: BiomeAssetSource::HeroKit,
                            part: "B22_TundraReindeerHerdAntlers",
                            x, z, yaw_deg, scale: sc_var * 0.98, y_off: 0.0, tint: [1.0, 1.0, 1.0],
                        }
                    } else if slope > 0.0022 || r_pick > 0.50 {
                        BiomePlacement {
                            source: BiomeAssetSource::ReusedBoulders,
                            part: rock_part,
                            x, z, yaw_deg, scale: sc_var * 1.15, y_off: -0.05, tint: rock_tint,
                        }
                    } else {
                        BiomePlacement {
                            source: BiomeAssetSource::HeroKit,
                            part: "B01_TundraDwarfBirchLichen",
                            x, z, yaw_deg, scale: sc_var * 1.10, y_off: 0.0, tint: [1.0, 1.0, 1.0],
                        }
                    }
                }
                BiomeId::Adriatic => {
                    if slope > 0.0028 || r_pick > 0.50 {
                        BiomePlacement {
                            source: BiomeAssetSource::ReusedBoulders,
                            part: rock_part,
                            x, z, yaw_deg, scale: sc_var * 1.10, y_off: -0.04, tint: rock_tint,
                        }
                    } else if r_pick < 0.26 {
                        BiomePlacement {
                            source: BiomeAssetSource::HeroKit,
                            part: "B03_AdriaticCypress",
                            x, z, yaw_deg, scale: sc_var * 1.12, y_off: 0.0, tint: [1.0, 1.0, 1.0],
                        }
                    } else if r_pick < 0.44 {
                        BiomePlacement {
                            source: BiomeAssetSource::HeroKit,
                            part: "B04_AdriaticOliveTerrace",
                            x, z, yaw_deg, scale: sc_var * 1.02, y_off: 0.0, tint: [1.0, 1.0, 1.0],
                        }
                    } else {
                        BiomePlacement {
                            source: BiomeAssetSource::ReusedWildflowers,
                            part: "M34_V3_ButtercupYellow",
                            x, z, yaw_deg, scale: sc_var * 1.15, y_off: 0.0, tint: [1.05, 0.96, 0.80],
                        }
                    }
                }
                BiomeId::Levant => {
                    if haw < 3.0 && r_pick < 0.24 {
                        BiomePlacement {
                            source: BiomeAssetSource::HeroKit,
                            part: "B18_LevantPapyrusStorkMarsh",
                            x, z, yaw_deg, scale: sc_var * 1.02, y_off: 0.01, tint: [1.0, 1.0, 1.0],
                        }
                    } else if r_pick < 0.34 {
                        BiomePlacement {
                            source: BiomeAssetSource::HeroKit,
                            part: "B20_EgyptDesertDuneShrubs",
                            x, z, yaw_deg, scale: sc_var * 0.96, y_off: -0.02, tint: [0.95, 0.94, 0.92],
                        }
                    } else if r_pick < 0.48 {
                        BiomePlacement {
                            source: BiomeAssetSource::HeroKit,
                            part: "B06_LevantAcaciaWadi",
                            x, z, yaw_deg, scale: sc_var * 1.08, y_off: 0.0, tint: [1.0, 1.0, 1.0],
                        }
                    } else if r_pick < 0.58 {
                        BiomePlacement {
                            source: BiomeAssetSource::ReusedBoulders,
                            part: rock_part,
                            x, z, yaw_deg, scale: sc_var * 1.12, y_off: -0.04, tint: rock_tint,
                        }
                    } else {
                        BiomePlacement {
                            source: BiomeAssetSource::ReusedFernShrub,
                            part: "M35_V3_BlueberryShrub",
                            x, z, yaw_deg, scale: sc_var * 1.05, y_off: 0.0, tint: [1.15, 0.95, 0.65],
                        }
                    }
                }
                BiomeId::Egypt => {
                    if haw < 5.5 && r_pick < 0.28 {
                        BiomePlacement {
                            source: BiomeAssetSource::HeroKit,
                            part: "B07_EgyptDatePalm",
                            x, z, yaw_deg, scale: sc_var * 1.12, y_off: 0.0, tint: [1.0, 1.0, 1.0],
                        }
                    } else if r_pick < 0.40 {
                        BiomePlacement {
                            source: BiomeAssetSource::HeroKit,
                            part: "B20_EgyptDesertDuneShrubs",
                            x, z, yaw_deg, scale: sc_var * 1.06, y_off: -0.02, tint: [1.0, 1.0, 1.0],
                        }
                    } else if haw < 2.6 && r_pick < 0.46 && (gx + gz).rem_euclid(5) == 0 {
                        BiomePlacement {
                            source: BiomeAssetSource::HeroKit,
                            part: "B13_NileFeluccaBoat",
                            x, z, yaw_deg, scale: 0.92 + 0.16 * rand01(cell_seed + 41), y_off: 0.02, tint: [1.0, 1.0, 1.0],
                        }
                    } else if haw >= 3.0 && r_pick < 0.48 && (gx + gz).rem_euclid(4) == 0 {
                        BiomePlacement {
                            source: BiomeAssetSource::HeroKit,
                            part: "B08_EgyptMudbrickHouse",
                            x, z, yaw_deg, scale: 0.88 + 0.18 * rand01(cell_seed + 41), y_off: -0.04, tint: [1.0, 1.0, 1.0],
                        }
                    } else if r_pick < 0.58 {
                        BiomePlacement {
                            source: BiomeAssetSource::ReusedBoulders,
                            part: rock_part,
                            x, z, yaw_deg, scale: sc_var * 1.05, y_off: -0.06, tint: rock_tint,
                        }
                    } else {
                        BiomePlacement {
                            source: BiomeAssetSource::ReusedFernShrub,
                            part: "M35_V1_FernRosette",
                            x, z, yaw_deg, scale: sc_var * 0.92, y_off: 0.0, tint: [1.18, 1.00, 0.62],
                        }
                    }
                }
                BiomeId::Wadden => {
                    if haw < 2.4 && r_pick < 0.24 {
                        BiomePlacement {
                            source: BiomeAssetSource::HeroKit,
                            part: "B09_WaddenGroynesDike",
                            x, z, yaw_deg: (gx as f32 * 12.0).rem_euclid(360.0), scale: sc_var * 1.04, y_off: 0.0, tint: [1.0, 1.0, 1.0],
                        }
                    } else if haw < 3.4 && r_pick < 0.42 {
                        BiomePlacement {
                            source: BiomeAssetSource::HeroKit,
                            part: "B15_WaddenSaltmarshFlock",
                            x, z, yaw_deg, scale: sc_var * 1.05, y_off: 0.01, tint: [1.0, 1.0, 1.0],
                        }
                    } else if haw < 4.0 && r_pick < 0.50 {
                        BiomePlacement {
                            source: BiomeAssetSource::ReusedMarshPools,
                            part: "M22_V2_FenChain",
                            x, z, yaw_deg, scale: sc_var * 0.95, y_off: 0.02, tint: [0.84, 0.88, 0.84],
                        }
                    } else if r_pick < 0.58 {
                        BiomePlacement {
                            source: BiomeAssetSource::ReusedBoulders,
                            part: rock_part,
                            x, z, yaw_deg, scale: sc_var * 0.98, y_off: -0.05, tint: rock_tint,
                        }
                    } else {
                        BiomePlacement {
                            source: BiomeAssetSource::ReusedFernShrub,
                            part: "M35_V2_FernClump",
                            x, z, yaw_deg, scale: sc_var * 0.95, y_off: 0.0, tint: [0.85, 0.92, 0.72],
                        }
                    }
                }
                BiomeId::Alpine => {
                    if r_pick < 0.30 {
                        BiomePlacement {
                            source: BiomeAssetSource::HeroKit,
                            part: "B11_AlpineCragLarch",
                            x, z, yaw_deg, scale: sc_var * 1.08, y_off: -0.04, tint: [1.0, 1.0, 1.0],
                        }
                    } else if r_pick < 0.42 {
                        BiomePlacement {
                            source: BiomeAssetSource::HeroKit,
                            part: "B16_AlpineIbexStoneCairn",
                            x, z, yaw_deg, scale: sc_var * 1.02, y_off: -0.02, tint: [1.0, 1.0, 1.0],
                        }
                    } else if slope > 0.0020 || r_pick < 0.54 {
                        BiomePlacement {
                            source: BiomeAssetSource::ReusedBoulders,
                            part: rock_part,
                            x, z, yaw_deg, scale: sc_var * 1.22, y_off: -0.05, tint: rock_tint,
                        }
                    } else if r_pick < 0.60 {
                        BiomePlacement {
                            source: BiomeAssetSource::ReusedDeadSnag,
                            part: "M30_V1_StandingSnag",
                            x, z, yaw_deg, scale: sc_var * 0.90, y_off: -0.08, tint: [0.90, 0.92, 0.95],
                        }
                    } else {
                        BiomePlacement {
                            source: BiomeAssetSource::ReusedFernShrub,
                            part: "M35_V3_BlueberryShrub",
                            x, z, yaw_deg, scale: sc_var * 1.05, y_off: 0.0, tint: [1.10, 0.88, 0.52],
                        }
                    }
                }
                BiomeId::Sahel => {
                    if r_pick < 0.22 {
                        BiomePlacement {
                            source: BiomeAssetSource::HeroKit,
                            part: "B12_SahelBaobab",
                            x, z, yaw_deg, scale: sc_var * 1.06, y_off: 0.0, tint: [1.0, 1.0, 1.0],
                        }
                    } else if r_pick < 0.36 {
                        BiomePlacement {
                            source: BiomeAssetSource::HeroKit,
                            part: "B19_SahelTermiteMoundGrass",
                            x, z, yaw_deg, scale: sc_var * 1.05, y_off: -0.02, tint: [1.0, 1.0, 1.0],
                        }
                    } else if haw < 3.0 && r_pick < 0.44 {
                        BiomePlacement {
                            source: BiomeAssetSource::HeroKit,
                            part: "B26_SahelFloodplainHeronPirogue",
                            x, z, yaw_deg, scale: sc_var * 0.98, y_off: 0.01, tint: [1.0, 1.0, 1.0],
                        }
                    } else if haw < 3.4 && r_pick < 0.50 {
                        BiomePlacement {
                            source: BiomeAssetSource::HeroKit,
                            part: "B18_LevantPapyrusStorkMarsh",
                            x, z, yaw_deg, scale: sc_var * 0.98, y_off: 0.01, tint: [1.08, 0.98, 0.84],
                        }
                    } else if r_pick < 0.56 {
                        BiomePlacement {
                            source: BiomeAssetSource::HeroKit,
                            part: "B06_LevantAcaciaWadi",
                            x, z, yaw_deg, scale: sc_var * 1.04, y_off: 0.0, tint: [1.06, 0.96, 0.84],
                        }
                    } else if haw < 2.6 && r_pick < 0.54 {
                        BiomePlacement {
                            source: BiomeAssetSource::ReusedMarshPools,
                            part: "M22_V3_PoolCluster",
                            x, z, yaw_deg, scale: sc_var * 0.95, y_off: 0.02, tint: [1.16, 1.00, 0.72],
                        }
                    } else {
                        BiomePlacement {
                            source: BiomeAssetSource::ReusedBoulders,
                            part: rock_part,
                            x, z, yaw_deg, scale: sc_var * 1.05, y_off: -0.05, tint: rock_tint,
                        }
                    }
                }
                BiomeId::Finland => continue,
            };
            out.push(placement);

            // V24/V25: Natural companion sub-cluster (hero trees/crags/ruins spawn 1-2 understory/rock companions)
            if placement.source == BiomeAssetSource::HeroKit && rand01(cell_seed + 41) < 0.48 {
                let comp_ang = rand01(cell_seed + 43) * std::f32::consts::TAU;
                let comp_rad = 2.4 + rand01(cell_seed + 47) * 2.5;
                let cx = x + comp_ang.cos() * comp_rad;
                let cz = z + comp_ang.sin() * comp_rad;
                let cy = terrain.sample_height(cx, cz);
                let d2_c = cx * cx + (cz - 3.0) * (cz - 3.0);
                if cy >= water_level_m + 0.12 && d2_c >= 56.0 {
                    let (c_src, c_part, c_tint) = if matches!(biome, BiomeId::Egypt | BiomeId::Sahel | BiomeId::Alpine) {
                        (BiomeAssetSource::ReusedBoulders, rock_part, rock_tint)
                    } else if rand01(cell_seed + 53) < 0.55 {
                        (BiomeAssetSource::ReusedFernShrub, "M35_V3_BlueberryShrub", [1.02, 0.94, 0.72])
                    } else {
                        (BiomeAssetSource::ReusedBoulders, rock_part, rock_tint)
                    };
                    out.push(BiomePlacement {
                        source: c_src,
                        part: c_part,
                        x: cx,
                        z: cz,
                        yaw_deg: rand01(cell_seed + 59) * 360.0,
                        scale: sc_var * (0.48 + 0.28 * rand01(cell_seed + 61)),
                        y_off: -0.04,
                        tint: c_tint,
                    });
                }
            }
        }
    }

    // 3. V23: Outer Horizon Landform Ring (78-155 m) for dramatic bird's-eye soaring depth
    let ring_count = 20u32;
    for ri in 0..ring_count {
        let rs = base_seed.wrapping_add(ri.wrapping_mul(104_729).wrapping_add(55_109));
        let ang = (ri as f32 / ring_count as f32) * std::f32::consts::TAU + (rand01(rs + 1) - 0.5) * 0.24;
        let rad = 78.0 + rand01(rs + 2) * 76.0;
        let x = ang.cos() * rad;
        let z = ang.sin() * rad - 18.0;
        let y = terrain.sample_height(x, z);
        if y < water_level_m + 0.25 {
            continue;
        }
        let yaw_deg = rand01(rs + 3) * 360.0;
        let scale = 1.25 + rand01(rs + 4) * 0.55;
        let pick = ri % 4;
        let part = match biome {
            BiomeId::Tundra => match pick {
                0 | 2 => "B32_TundraPingosIceLedge",
                1 => "B27_AlpineGlacialMoraineRidge",
                _ => "B14_ArcticDriftwoodIce",
            },
            BiomeId::Wadden => match pick {
                0 | 2 => "B29_WaddenTidalCreekSluice",
                1 => "B10_WaddenWindmillShed",
                _ => "B21_FinlandBoardwalkWatchtower",
            },
            BiomeId::Alpine => match pick {
                0 | 2 => "B27_AlpineGlacialMoraineRidge",
                1 => "B25_AlpineValaisStadelBarn",
                _ => "B11_AlpineCragLarch",
            },
            BiomeId::Adriatic => match pick {
                0 | 2 => "B28_AdriaticKarstSeaCliffArch",
                1 => "B03_AdriaticCypress",
                _ => "B23_AdriaticLimestoneChapelArch",
            },
            BiomeId::Levant => match pick {
                0 | 2 => "B30_EgyptRedSeaCoralHeadland",
                1 => "B28_AdriaticKarstSeaCliffArch",
                _ => "B06_LevantAcaciaWadi",
            },
            BiomeId::Egypt => match pick {
                0 | 2 => "B30_EgyptRedSeaCoralHeadland",
                1 => "B20_EgyptDesertDuneShrubs",
                _ => "B07_EgyptDatePalm",
            },
            BiomeId::Sahel => match pick {
                0 | 2 => "B31_SahelInselbergGraniteKopje",
                1 => "B12_SahelBaobab",
                _ => "B19_SahelTermiteMoundGrass",
            },
            BiomeId::Finland => continue,
        };
        out.push(BiomePlacement {
            source: BiomeAssetSource::HeroKit,
            part,
            x,
            z,
            yaw_deg,
            scale,
            y_off: -0.06,
            tint: [1.0, 1.0, 1.0],
        });
    }

    // 4. V28: Vast Mid-to-Far 3D Spatial Flight Belt (165-820 m, 96 hero landforms & groves)
    // Gives unmistakable 3D vertical parallax when soaring, banking & diving across all 8 biomes.
    let far_count = 96u32;
    for fi in 0..far_count {
        let fs = base_seed.wrapping_add(fi.wrapping_mul(193_496_63).wrapping_add(81_919));
        let ang = (fi as f32 / far_count as f32) * std::f32::consts::TAU * 3.0 + (rand01(fs + 1) - 0.5) * 0.32;
        let rad = 165.0 + rand01(fs + 2).powf(0.85) * 655.0;
        let x = ang.cos() * rad;
        let z = ang.sin() * rad - 20.0;
        let y = terrain.sample_height(x, z);
        if y < water_level_m + 0.30 {
            continue;
        }
        let yaw_deg = rand01(fs + 3) * 360.0;
        let scale = 1.85 + rand01(fs + 4) * 1.65;
        let pick = fi % 4;
        let part = match biome {
            BiomeId::Finland => match pick {
                0 | 2 => "B11_AlpineCragLarch",
                1 => "B27_AlpineGlacialMoraineRidge",
                _ => "B21_FinlandBoardwalkWatchtower",
            },
            BiomeId::Tundra => match pick {
                0 | 2 => "B32_TundraPingosIceLedge",
                1 => "B27_AlpineGlacialMoraineRidge",
                _ => "B14_ArcticDriftwoodIce",
            },
            BiomeId::Wadden => match pick {
                0 | 2 => "B29_WaddenTidalCreekSluice",
                1 => "B09_WaddenGroynesDike",
                _ => "B10_WaddenWindmillShed",
            },
            BiomeId::Alpine => match pick {
                0 | 2 => "B27_AlpineGlacialMoraineRidge",
                1 => "B11_AlpineCragLarch",
                _ => "B25_AlpineValaisStadelBarn",
            },
            BiomeId::Adriatic => match pick {
                0 | 2 => "B28_AdriaticKarstSeaCliffArch",
                1 => "B03_AdriaticCypress",
                _ => "B04_AdriaticOliveTerrace",
            },
            BiomeId::Levant => match pick {
                0 | 2 => "B30_EgyptRedSeaCoralHeadland",
                1 => "B06_LevantAcaciaWadi",
                _ => "B28_AdriaticKarstSeaCliffArch",
            },
            BiomeId::Egypt => match pick {
                0 | 2 => "B30_EgyptRedSeaCoralHeadland",
                1 => "B07_EgyptDatePalm",
                _ => "B20_EgyptDesertDuneShrubs",
            },
            BiomeId::Sahel => match pick {
                0 | 2 => "B31_SahelInselbergGraniteKopje",
                1 => "B12_SahelBaobab",
                _ => "B19_SahelTermiteMoundGrass",
            },
        };
        out.push(BiomePlacement {
            source: BiomeAssetSource::HeroKit,
            part,
            x,
            z,
            yaw_deg,
            scale,
            y_off: -0.25,
            tint: [1.0, 1.0, 1.0],
        });
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn biome_uniform_layout_and_lerp() {
        assert_eq!(core::mem::size_of::<BiomeUniform>(), 160);
        assert!(BiomeUniform::for_biome(BiomeId::Egypt).biome_fx[0] > 0.9);
        assert!(BiomeUniform::for_biome(BiomeId::Tundra).biome_fx[1] > 0.9);
        assert!(BiomeUniform::for_biome(BiomeId::Alpine).biome_fx[2] > 0.95);
        assert!(BiomeUniform::for_biome(BiomeId::Adriatic).biome_fx[3] > 0.9);
        let fin = BiomeUniform::for_biome(BiomeId::Finland);
        let egy = BiomeUniform::for_biome(BiomeId::Egypt);
        let mid = BiomeUniform::lerp(fin, egy, 0.5);
        assert!((mid.ground_main[0] - 0.5 * (fin.ground_main[0] + egy.ground_main[0])).abs() < 1e-6);
        assert!(egy.ground_main[0] > fin.ground_main[0] * 1.5);
        assert!(egy.ground_high[3] < fin.ground_high[3] * 0.3);
    }

    #[test]
    fn biome_slugs_and_indices_roundtrip() {
        assert_eq!(BiomeId::all().len(), 8);
        for b in BiomeId::all() {
            assert_eq!(BiomeId::from_index(b.index() as u32), b);
            assert_eq!(BiomeId::from_slug(b.slug()), Some(b));
        }
        assert_eq!(BiomeId::from_slug("kolguev"), Some(BiomeId::Tundra));
        assert_eq!(BiomeId::from_slug("dalmatia"), Some(BiomeId::Adriatic));
        assert_eq!(BiomeId::from_slug("hula"), Some(BiomeId::Levant));
        assert_eq!(BiomeId::from_slug("nile"), Some(BiomeId::Egypt));
        assert_eq!(BiomeId::from_slug("mudflats"), Some(BiomeId::Wadden));
        assert_eq!(BiomeId::from_slug("alps"), Some(BiomeId::Alpine));
        assert_eq!(BiomeId::from_slug("savanna"), Some(BiomeId::Sahel));
    }

    #[test]
    fn latitude_blending_is_monotonic_north_to_south() {
        let order = BiomeId::flyway_north_to_south();
        for w in order.windows(2) {
            assert!(w[0].latitude_deg() > w[1].latitude_deg(), "flyway latitudes must strictly descend north-to-south");
        }
        let (n1, s1, t1, _) = BiomeUniform::from_latitude_deg(72.0);
        assert_eq!((n1, s1), (BiomeId::Tundra, BiomeId::Tundra));
        assert_eq!(t1, 0.0);

        let (n2, s2, t2, u2) = BiomeUniform::from_latitude_deg(50.0);
        assert_eq!((n2, s2), (BiomeId::Wadden, BiomeId::Alpine));
        assert!(t2 > 0.4 && t2 < 0.6);
        assert!(u2.ground_high[0] > BiomeUniform::for_biome(BiomeId::Wadden).ground_high[0]);
        assert!(u2.ground_high[0] < BiomeUniform::for_biome(BiomeId::Alpine).ground_high[0]);

        let (n3, s3, t3, _) = BiomeUniform::from_latitude_deg(12.0);
        assert_eq!((n3, s3), (BiomeId::Sahel, BiomeId::Sahel));
        assert_eq!(t3, 0.0);
    }

    #[test]
    fn scatterer_is_deterministic_and_respects_water_and_spawn() {
        let terrain = Terrain::from_height_grid(
            crate::terrain::TileBounds { min_x: -200.0, max_x: 200.0, min_z: -200.0, max_z: 200.0 },
            crate::terrain::HeightGrid::new(9, vec![82.0; 81]).unwrap(),
        ).unwrap();
        let water_y = 79.3;
        for b in BiomeId::all().into_iter().filter(|&b| b != BiomeId::Finland) {
            let p1 = scatter_biome_props(b, &terrain, water_y);
            let p2 = scatter_biome_props(b, &terrain, water_y);
            assert_eq!(p1.len(), p2.len());
            assert!(p1.len() >= 25, "biome {:?} should scatter rich ecological density", b);
            for item in &p1 {
                let d2 = item.x * item.x + (item.z - 3.0) * (item.z - 3.0);
                assert!(d2 >= 50.0 || item.z < -10.0, "must keep spawn pad clear");
            }
        }
    }
}
