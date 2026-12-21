//! R2-W1 (m23): foreground drainage ditch + mud ruts + meadow grass texture.
//!
//! Owner: R2-W1 only. Replaces the pre-m23 stub.
//!
//! All blade heights/widths, colours, densities, widths and offsets below are
//! VISUAL PARAMETERS (geometry + vertex colour + baked AO), never measured
//! data. Real DEM elevations come from `terrain.sample_height(x, z)` and are
//! never modified.

use super::*;

// ---- 视觉参数：细草叶尺度（米，非实测） ----
/// 鲜草叶高区间（6–22 cm）。
const GRASS_H_LO: f32 = 0.06;
const GRASS_H_HI: f32 = 0.22;
/// 草叶宽区间（视觉细条，实际再取窄）。
const GRASS_W_LO: f32 = 0.040;
const GRASS_W_HI: f32 = 0.100;
/// 一丛草叶数区间（5–8 片）。
const BLADES_PER_TUFT_LO: u32 = 8;
const BLADES_PER_TUFT_HI: u32 = 12;
/// 枯黄草叶占比（18–22%，视觉参数）。
const STRAW_FRACTION: f32 = 0.20;

// ---- 视觉参数：近景高草簇（0–6 m 草丛剪影） ----
const HCLUMP_COUNT: u32 = 260;       // 高草簇数量（视觉参数）
const HCLUMP_BLADES_LO: u32 = 7;     // 每簇叶数下限
const HCLUMP_BLADES_HI: u32 = 10;    // 每簇叶数上限
const HCLUMP_H_LO: f32 = 0.25;       // 高草簇叶高下限（米）
const HCLUMP_H_HI: f32 = 0.50;      // 高草簇叶高上限（米）

// ---- 视觉参数：排水沟 / 泥辙带状位置（与 terrain_material.wgsl 协调） ----
/// 排水沟中心线（沿 x 延伸，微弯）。
pub(crate) fn ditch_center_z(x: f32) -> f32 {
    -5.35 + (x * 0.24).sin() * 2.35
}
/// 拖拉机泥辙中心线（微弯、略斜，x ≈ -30..+38）。
fn rut_center_z(x: f32) -> f32 {
    -11.5 + (x * 0.045).sin() * 1.3
}
/// 草甸让位：排水沟岸带（|dz| < 此值不铺矮草）。
const DITCH_GRASS_CLEAR_M: f32 = 1.35;
/// 草甸让位：泥辙带（|dz| < 此值只留泥与少量草墩）。
const RUT_GRASS_CLEAR_M: f32 = 1.15;

const UP: [f32; 3] = [0.0, 1.0, 0.0];

/// 推一片三段弯折草叶（5 个三角形，item 3）：根部深绿 → 叶尖黄绿，
/// 法线取叶面法线与 UP 混合，aux 为根 0 → 尖 1 的渐变因子。
fn push_blade(
    out: &mut Vec<Vertex>,
    x: f32,
    z: f32,
    ground: f32,
    h: f32,
    w: f32,
    lean: f32,
    dir: (f32, f32),
    base: [f32; 3],
    tip: [f32; 3],
) {
    let (dx, dz) = dir;
    let (sx, sz) = (-dz, dx); // 垂直于倒伏方向的叶宽方向
    // Meadow4 geometry budget (far single triangle, near quad+tip) with
    // item-3 blended normal and root-to-tip aux gradient retained.
    let n = Vec3::new(sx, 0.0, sz) * 0.45 + Vec3::Y * 0.85;
    let normal = n.normalize_or_zero().to_array();
    let width = w * 0.63;
    let root = |side: f32| Vertex::new(
        [x + side*sx*width, ground - 0.004, z + side*sz*width], normal, base).with_aux(0.0);
    let end = Vertex::new([x + dx*lean, ground+h, z + dz*lean], normal, tip).with_aux(1.0);
    if x*x + (z-3.0).powi(2) > 121.0 {
        out.extend_from_slice(&[root(-1.), root(1.), end]);
        return;
    }
    let mid = |side: f32| Vertex::new(
        [x + dx*lean*0.23 + side*sx*width*0.68, ground+h*0.62,
         z + dz*lean*0.23 + side*sz*width*0.68],
        normal, lerp3(base,tip,0.46)).with_aux(0.62);
    let (a,b,c,d) = (root(-1.),root(1.),mid(-1.),mid(1.));
    out.extend_from_slice(&[a,b,c, c,b,d, c,d,end]);
}

/// 推一片单三角形弯折草茎（芦苇 / 枯草 / 新芽），基部深色 → 尖端麦色。
fn push_bent_stem(
    out: &mut Vec<Vertex>,
    x: f32,
    z: f32,
    ground: f32,
    h: f32,
    w: f32,
    lean: f32,
    lean_dir: (f32, f32),
    base: [f32; 3],
    tip: [f32; 3],
) {
    let (dx, dz) = lean_dir;
    let (sx, sz) = (-dz, dx);
    out.push(Vertex::new([x - sx * w, ground, z - sz * w], UP, base));
    out.push(Vertex::new([x + sx * w, ground, z + sz * w], UP, base));
    out.push(Vertex::new([x + dx * lean, ground + h, z + dz * lean * 0.6], UP, tip));
}

fn blade_colors(straw: bool, shade: f32) -> ([f32; 3], [f32; 3]) {
    if straw {
        (
            scale_col([0.16, 0.14, 0.07], shade),
            scale_col([0.52, 0.45, 0.24], shade),
        )
    } else {
        (
            scale_col([0.10, 0.20, 0.08], shade),
            scale_col([0.50, 0.62, 0.24], shade),
        )
    }
}

// ===========================================================================
// 草甸细草（替换旧大三角锥草丛）
// ===========================================================================

/// Grass blade mesh: dense near the start camera, thinning out to ~40 m; the
/// ditch bank, mud rut, water, barn and observation post are kept clear.
pub fn build_grass(terrain: &Terrain) -> (Vec<Vertex>, usize) {
    let mut out = Vec::new();
    let mut rng = Lcg(0x9E37_79B9);

    // 确定性候选采样（固定种子 LCG，无时间随机）。
    let max_candidates = 9500u32;
    for _ in 0..max_candidates {
        // 圆盘散布：偏相机起点；0–14 m 最密，14–25 m 中等，25–35 m 稀。
        let u = rng.next_f32();
        let r = if u < 0.72 {
            0.45 + 11.55 * (u / 0.72).sqrt()
        } else {
            12.0 + 28.0 * ((u - 0.72) / 0.28).powf(1.6)
        };
        let theta = rng.next_f32() * std::f32::consts::TAU;
        let x = r * theta.cos();
        let z = 3.0 + r * theta.sin();
        if x.abs() < 2.95 && (0.48..5.0).contains(&z) {
            continue;
        }

        // 相机眼前 0.45 m 内不铺，避免近裁剪面穿插。
        if (x - CAMERA_START_X).hypot(z - CAMERA_START_Z) < 0.45 {
            continue;
        }
        // 谷仓脚印 / 观测掩体底座让位。
        if (x - BARN_X).abs() < 6.2 && (z - BARN_Z).abs() < 4.6 {
            continue;
        }
        if (x - POST_X).hypot(z - POST_Z) < 0.9 {
            continue;
        }
        let ground = terrain.sample_height(x, z);
        // 水域让位。
        if ground < WATER_LEVEL_M + 0.15 {
            continue;
        }
        // 排水沟岸带：只留稀疏高草（矮草不铺）。
        if (z - ditch_center_z(x)).abs() < DITCH_GRASS_CLEAR_M {
            continue;
        }
        // 拖拉机泥辙带：只留泥与少量草墩。
        if (z - rut_center_z(x)).abs() < RUT_GRASS_CLEAR_M {
            continue;
        }

        // 距离档密度接受率（视觉参数）：近处 1.0，中 0.55，远 0.15，最外 0.06。
        let accept = if r < 14.0 {
            1.0
        } else if r < 25.0 {
            0.55
        } else if r < 35.0 {
            0.15
        } else {
            0.06
        };
        if rng.next_f32() > accept {
            continue;
        }

        let blades = BLADES_PER_TUFT_LO + (rng.next_f32() * (BLADES_PER_TUFT_HI - BLADES_PER_TUFT_LO + 1) as f32) as u32;
        let straw = rng.next_f32() < STRAW_FRACTION;
        for _ in 0..blades {
            let ang = rng.next_f32() * std::f32::consts::TAU;
            let dir = (ang.cos(), ang.sin());
            let h = if straw {
                0.10 + (GRASS_H_HI - 0.10) * rng.next_f32()
            } else {
                GRASS_H_LO + (GRASS_H_HI - GRASS_H_LO) * rng.next_f32()
            };
            let w = GRASS_W_LO + (GRASS_W_HI - GRASS_W_LO) * rng.next_f32();
            let lean = h * (0.34 + 0.59 * rng.next_f32());
            let shade = 0.88 + 0.30 * rng.next_f32();
            let (base, tip) = blade_colors(straw, shade);
            let spread = h * 0.27;
            push_blade(&mut out, x + dir.0*spread, z + dir.1*spread, ground, h, w, lean, dir, base, tip);
        }
    }

    // ---- 近景高草簇（0–6 m）：画面底部 / 右下的草丛剪影，略弯垂 ----
    for _ in 0..HCLUMP_COUNT {
        let r = 6.0 * rng.next_f32().sqrt();
        let theta = rng.next_f32() * std::f32::consts::TAU;
        let x = r * theta.cos();
        let z = 3.0 + r * theta.sin();
        if x.abs() < 2.95 && (0.48..5.0).contains(&z) {
            continue;
        }
        // 相机眼前 0.6 m 内不铺。
        if (x - CAMERA_START_X).hypot(z - CAMERA_START_Z) < 0.60 {
            continue;
        }
        if (x - POST_X).hypot(z - POST_Z) < 0.9 {
            continue;
        }
        let ground = terrain.sample_height(x, z);
        if ground < WATER_LEVEL_M + 0.15 {
            continue;
        }
        if (z - ditch_center_z(x)).abs() < DITCH_GRASS_CLEAR_M {
            continue;
        }
        if (z - rut_center_z(x)).abs() < RUT_GRASS_CLEAR_M {
            continue;
        }
        let blades = HCLUMP_BLADES_LO + (rng.next_f32() * 4.0) as u32;
        let straw = rng.next_f32() < 0.15;
        for _ in 0..blades {
            let ang = rng.next_f32() * std::f32::consts::TAU;
            let dir = (ang.cos(), ang.sin());
            let h = HCLUMP_H_LO + (HCLUMP_H_HI - HCLUMP_H_LO) * rng.next_f32();
            let w = 0.010 + 0.012 * rng.next_f32();
            // 高草略弯垂：倒伏量更大。
            let lean = h * (0.35 + 0.25 * rng.next_f32());
            let shade = 0.88 + 0.28 * rng.next_f32();
            let (base, tip) = blade_colors(straw, shade);
            let spread = h * 0.27;
            push_blade(&mut out, x + dir.0*spread, z + dir.1*spread, ground, h, w, lean, dir, base, tip);
        }
    }

    let triangles = out.len() / 3;
    (out, triangles)
}

// ===========================================================================
// 前景补充几何：排水沟水面/湿泥条带 + 沟岸芦苇/新芽 + 泥辙/水洼 + 散落稻草
// 视野范围 x ∈ [-32, 42]，z ∈ [-17, -3]；高程全部取自 terrain.sample_height。
// ===========================================================================

/// Extra foreground geometry (ditch water/reeds, mud ruts/puddles, litter).
pub fn build_ground_extra(terrain: &Terrain) -> Vec<Vertex> {
    let mut out = Vec::new();
    let mut rng = Lcg(0x5eed_2026);

    // 沟面由地形着色器绘制，芦苇与水面共用中心线。
    // ---- 2. 沟岸芦苇成簇：每处 3–5 片叶，集中在 |dz| < 1.6 两岸带 ----
    let reed_clumps: u32 = 780;
    for i in 0..reed_clumps {
        let x = -30.0 + rng.next_f32() * 68.0;
        let side = if i % 2 == 0 { -1.0 } else { 1.0 };
        let cz = ditch_center_z(x);
        let z = cz + side * (0.78 + rng.next_f32() * 0.65);
        let ground = terrain.sample_height(x, z);
        let leaves = 3 + (rng.next_f32() * 3.0) as u32; // 3–5 片叶/簇
        for _ in 0..leaves {
            let shoot = rng.next_f32() < 0.25; // 25% 鲜绿新芽
            let h = if shoot {
                0.20 + 0.25 * rng.next_f32() // 新芽 0.20–0.45 m
            } else {
                0.50 + 0.50 * rng.next_f32() // 枯黄芦苇 0.50–1.00 m
            };
            let w = 0.012 + 0.010 * rng.next_f32();
            let lean = (rng.next_f32() - 0.5) * 0.35;
            let ang = rng.next_f32() * std::f32::consts::TAU;
            let (base, tip) = if shoot {
                ([0.10, 0.22, 0.09], [0.36, 0.52, 0.17])
            } else {
                ([0.18, 0.13, 0.08], [0.58, 0.48, 0.28])
            };
            push_bent_stem(&mut out, x, z, ground, h, w, lean, (ang.cos(), ang.sin()), base, tip);
        }
    }

    // 泥辙与积水由地形材质按同一中心线生成。
    // ---- 5. 泥辙两侧干土块 / 倒伏稻草（细条状浅黄三角片，高 2–4 cm） ----
    let litter_count: u32 = 240;
    for _ in 0..litter_count {
        let x = -30.0 + rng.next_f32() * 68.0;
        let near_ditch = rng.next_f32() < 0.5;
        let cz = if near_ditch { ditch_center_z(x) } else { rut_center_z(x) };
        let z = cz + (rng.next_f32() - 0.5) * 2.4;
        let ground = terrain.sample_height(x, z);
        let ang = rng.next_f32() * std::f32::consts::TAU;
        let len = 0.02 + 0.02 * rng.next_f32();
        let w = 0.006 + 0.006 * rng.next_f32();
        let dx = ang.cos();
        let dz = ang.sin();
        let sx = -dz;
        let sz = dx;
        let col = scale_col([0.52, 0.44, 0.24], 0.80 + 0.40 * rng.next_f32());
        out.push(Vertex::new([x - sx * w, ground + 0.015, z - sz * w], UP, col));
        out.push(Vertex::new([x + sx * w, ground + 0.015, z + sz * w], UP, col));
        out.push(Vertex::new([x + dx * len, ground + 0.015, z + dz * len], UP, col));
    }

    // ---- 6. 泥辙两侧少量草墩（3 片短草，避免辙内铺泥） ----
    let tuft_count: u32 = 140;
    for _ in 0..tuft_count {
        let x = -30.0 + rng.next_f32() * 68.0;
        let side = if rng.next_f32() < 0.5 { -1.0 } else { 1.0 };
        let z = rut_center_z(x) + side * (1.10 + rng.next_f32() * 1.40);
        let ground = terrain.sample_height(x, z);
        if ground < WATER_LEVEL_M + 0.15 {
            continue;
        }
        for _ in 0..3u32 {
            let ang = rng.next_f32() * std::f32::consts::TAU;
            let h = 0.08 + 0.10 * rng.next_f32();
            let w = 0.010 + 0.010 * rng.next_f32();
            let lean = h * 0.30;
            let shade = 0.88 + 0.30 * rng.next_f32();
            let base = scale_col([0.10, 0.20, 0.08], shade);
            let tip = scale_col([0.50, 0.62, 0.24], shade);
            push_blade(&mut out, x, z, ground, h, w, lean, (ang.cos(), ang.sin()), base, tip);
        }
    }

    out
}
