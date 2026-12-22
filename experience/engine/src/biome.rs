//! Multi-biome continuous world system (`BiomeId`, `BiomeUniform`, and
//! deterministic ecological-zone prop scattering).
//!
//! All colours, atmospheric parameters, and procedural placements here are
//! VISUAL / ECOLOGICAL PARAMETERS grounded in flyway habitat references
//! (01 Finland boreal wetland, 02 Kolguev Arctic tundra, 03 Adriatic karst
//! coast, 04 Levant Rift Valley, 05 Egypt Nile Delta & desert). Real DEM
//! elevations, shoreline geometry, and 3104 Movebank GPS data are never modified.

use bytemuck::{Pod, Zeroable};
use crate::render::srgb_to_linear;
use crate::terrain::Terrain;

/// Five primary flyway biomes matching `docs/ART_DIRECTION.md` (01-05).
#[repr(u32)]
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum BiomeId {
    Finland = 0,
    Tundra = 1,
    Adriatic = 2,
    Levant = 3,
    Egypt = 4,
}

impl BiomeId {
    pub const COUNT: usize = 5;

    pub const fn all() -> [BiomeId; 5] {
        [
            BiomeId::Finland,
            BiomeId::Tundra,
            BiomeId::Adriatic,
            BiomeId::Levant,
            BiomeId::Egypt,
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
        }
    }

    pub const fn label_zh(self) -> &'static str {
        match self {
            BiomeId::Finland => "01 芬兰湿地",
            BiomeId::Tundra => "02 北极苔原",
            BiomeId::Adriatic => "03 亚得里亚海",
            BiomeId::Levant => "04 黎凡特裂谷",
            BiomeId::Egypt => "05 埃及绿洲",
        }
    }

    pub const fn label_en(self) -> &'static str {
        match self {
            BiomeId::Finland => "North Karelia · Boreal Wetland",
            BiomeId::Tundra => "Kolguev Island · Arctic Tundra",
            BiomeId::Adriatic => "Dalmatian Coast · Karst & Sea",
            BiomeId::Levant => "Hula Rift Valley · Wadi & Marsh",
            BiomeId::Egypt => "Nile Delta · Oasis & Dunes",
        }
    }

    pub const fn coord_label(self) -> &'static str {
        match self {
            BiomeId::Finland => "62°19′ N · 30°14′ E",
            BiomeId::Tundra => "69°05′ N · 49°15′ E",
            BiomeId::Adriatic => "43°01′ N · 17°28′ E",
            BiomeId::Levant => "33°06′ N · 35°36′ E",
            BiomeId::Egypt => "31°02′ N · 32°10′ E",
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
}

pub const BIOME_UNIFORM_BYTES: usize = core::mem::size_of::<BiomeUniform>();
const _: () = assert!(BIOME_UNIFORM_BYTES == 144, "BiomeUniform must be 144 bytes");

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
        }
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
                let part = if i % 2 == 0 { "B02_TundraPermafrostPool" } else { "B01_TundraDwarfBirchLichen" };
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
                if i < 2 {
                    out.push(BiomePlacement {
                        source: BiomeAssetSource::HeroKit,
                        part: "B05_AdriaticStoneVilla",
                        x: ax,
                        z: az,
                        yaw_deg: if i == 0 { 22.0 } else { -35.0 },
                        scale: 0.95 + 0.12 * rand01(s + 1),
                        y_off: -0.05,
                        tint: [1.0, 1.0, 1.0],
                    });
                } else {
                    out.push(BiomePlacement {
                        source: BiomeAssetSource::HeroKit,
                        part: "B04_AdriaticOliveTerrace",
                        x: ax,
                        z: az,
                        yaw_deg: yaw,
                        scale: 1.05 + 0.2 * rand01(s + 1),
                        y_off: 0.0,
                        tint: [1.0, 1.0, 1.0],
                    });
                }
            }
            BiomeId::Levant => {
                out.push(BiomePlacement {
                    source: BiomeAssetSource::HeroKit,
                    part: "B06_LevantAcaciaWadi",
                    x: ax,
                    z: az,
                    yaw_deg: yaw,
                    scale: 1.05 + 0.28 * rand01(s + 1),
                    y_off: 0.0,
                    tint: [1.0, 1.0, 1.0],
                });
            }
            BiomeId::Egypt => {
                if i < 2 {
                    out.push(BiomePlacement {
                        source: BiomeAssetSource::HeroKit,
                        part: "B08_EgyptMudbrickHouse",
                        x: ax,
                        z: az,
                        yaw_deg: if i == 0 { 16.0 } else { -28.0 },
                        scale: 0.98 + 0.14 * rand01(s + 1),
                        y_off: -0.04,
                        tint: [1.0, 1.0, 1.0],
                    });
                } else {
                    out.push(BiomePlacement {
                        source: BiomeAssetSource::HeroKit,
                        part: "B07_EgyptDatePalm",
                        x: ax,
                        z: az,
                        yaw_deg: yaw,
                        scale: 1.05 + 0.25 * rand01(s + 1),
                        y_off: 0.0,
                        tint: [1.0, 1.0, 1.0],
                    });
                }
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

            // Thin density naturally so vistas stay open and organic
            if r_pick > 0.68 {
                continue;
            }

            let rock_part = rock_parts[(hash_u32(cell_seed + 37) as usize) % rock_parts.len()];

            let placement = match biome {
                BiomeId::Tundra => {
                    if haw < 2.2 && r_pick < 0.24 {
                        BiomePlacement {
                            source: BiomeAssetSource::HeroKit,
                            part: "B02_TundraPermafrostPool",
                            x, z, yaw_deg, scale: sc_var * 0.95, y_off: 0.03, tint: [1.0, 1.0, 1.0],
                        }
                    } else if slope > 0.0022 || r_pick > 0.48 {
                        BiomePlacement {
                            source: BiomeAssetSource::ReusedBoulders,
                            part: rock_part,
                            x, z, yaw_deg, scale: sc_var * 1.15, y_off: -0.05, tint: rock_tint,
                        }
                    } else if r_pick < 0.40 {
                        BiomePlacement {
                            source: BiomeAssetSource::HeroKit,
                            part: "B01_TundraDwarfBirchLichen",
                            x, z, yaw_deg, scale: sc_var * 1.10, y_off: 0.0, tint: [1.0, 1.0, 1.0],
                        }
                    } else {
                        BiomePlacement {
                            source: BiomeAssetSource::ReusedDeadSnag,
                            part: "M30_V3_FallenLog",
                            x, z, yaw_deg, scale: sc_var * 0.85, y_off: 0.0, tint: [0.88, 0.90, 0.92],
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
                    if haw < 2.4 && r_pick < 0.22 {
                        BiomePlacement {
                            source: BiomeAssetSource::ReusedMarshPools,
                            part: "M22_V3_PoolCluster",
                            x, z, yaw_deg, scale: sc_var * 0.92, y_off: 0.02, tint: [1.12, 1.02, 0.82],
                        }
                    } else if r_pick < 0.42 {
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
                            part: "M35_V2_BlueberryShrub",
                            x, z, yaw_deg, scale: sc_var * 1.05, y_off: 0.0, tint: [1.15, 0.95, 0.65],
                        }
                    }
                }
                BiomeId::Egypt => {
                    if haw < 5.5 && r_pick < 0.34 {
                        BiomePlacement {
                            source: BiomeAssetSource::HeroKit,
                            part: "B07_EgyptDatePalm",
                            x, z, yaw_deg, scale: sc_var * 1.12, y_off: 0.0, tint: [1.0, 1.0, 1.0],
                        }
                    } else if haw >= 3.0 && r_pick < 0.44 && (gx + gz).rem_euclid(4) == 0 {
                        BiomePlacement {
                            source: BiomeAssetSource::HeroKit,
                            part: "B08_EgyptMudbrickHouse",
                            x, z, yaw_deg, scale: 0.88 + 0.18 * rand01(cell_seed + 41), y_off: -0.04, tint: [1.0, 1.0, 1.0],
                        }
                    } else if r_pick < 0.56 {
                        BiomePlacement {
                            source: BiomeAssetSource::ReusedBoulders,
                            part: rock_part,
                            x, z, yaw_deg, scale: sc_var * 1.05, y_off: -0.06, tint: rock_tint,
                        }
                    } else {
                        BiomePlacement {
                            source: BiomeAssetSource::ReusedFernShrub,
                            part: "M35_V1_BrackenFern",
                            x, z, yaw_deg, scale: sc_var * 0.92, y_off: 0.0, tint: [1.18, 1.00, 0.62],
                        }
                    }
                }
                BiomeId::Finland => continue,
            };
            out.push(placement);
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn biome_uniform_layout_and_lerp() {
        assert_eq!(core::mem::size_of::<BiomeUniform>(), 144);
        let fin = BiomeUniform::for_biome(BiomeId::Finland);
        let egy = BiomeUniform::for_biome(BiomeId::Egypt);
        let mid = BiomeUniform::lerp(fin, egy, 0.5);
        assert!((mid.ground_main[0] - 0.5 * (fin.ground_main[0] + egy.ground_main[0])).abs() < 1e-6);
        assert!(egy.ground_main[0] > fin.ground_main[0] * 1.5);
        assert!(egy.ground_high[3] < fin.ground_high[3] * 0.3);
    }

    #[test]
    fn biome_slugs_and_indices_roundtrip() {
        for b in BiomeId::all() {
            assert_eq!(BiomeId::from_index(b.index() as u32), b);
            assert_eq!(BiomeId::from_slug(b.slug()), Some(b));
        }
        assert_eq!(BiomeId::from_slug("kolguev"), Some(BiomeId::Tundra));
        assert_eq!(BiomeId::from_slug("dalmatia"), Some(BiomeId::Adriatic));
        assert_eq!(BiomeId::from_slug("hula"), Some(BiomeId::Levant));
        assert_eq!(BiomeId::from_slug("nile"), Some(BiomeId::Egypt));
    }

    #[test]
    fn scatterer_is_deterministic_and_respects_water_and_spawn() {
        let terrain = Terrain::from_height_grid(
            crate::terrain::TileBounds { min_x: -200.0, max_x: 200.0, min_z: -200.0, max_z: 200.0 },
            crate::terrain::HeightGrid::new(9, vec![82.0; 81]).unwrap(),
        ).unwrap();
        let water_y = 79.3;
        for b in [BiomeId::Tundra, BiomeId::Adriatic, BiomeId::Levant, BiomeId::Egypt] {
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
