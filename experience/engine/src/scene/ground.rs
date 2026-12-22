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
/// 鲜草叶高区间（8–28 cm，分层草甸：矮苔草 + 中高羊茅 + 抽穗草茎）。
const GRASS_H_LO: f32 = 0.08;
const GRASS_H_HI: f32 = 0.28;
/// 草叶真实纤细半宽（原 0.04–0.10 m 导致近景变宽扁塑料三角片；现收窄至 7–22 mm）。
const GRASS_W_LO: f32 = 0.007;
const GRASS_W_HI: f32 = 0.022;
/// 一丛草叶数区间（10–15 片纤细交错草丝，形成真实簇状草丛而非大三角块）。
const BLADES_PER_TUFT_LO: u32 = 10;
const BLADES_PER_TUFT_HI: u32 = 15;
/// 秋季枯金草丝占比（14%，点缀而不喧宾夺主）。
const STRAW_FRACTION: f32 = 0.14;

// ---- 视觉参数：近景高草簇（0–8 m 纤细高草与麦穗剪影） ----
const HCLUMP_COUNT: u32 = 340;
const HCLUMP_BLADES_LO: u32 = 9;
const HCLUMP_BLADES_HI: u32 = 13;
const HCLUMP_H_LO: f32 = 0.26;
const HCLUMP_H_HI: f32 = 0.56;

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
const DITCH_GRASS_CLEAR_M: f32 = 1.25;
/// 草甸让位：泥辙带（|dz| < 此值只留泥与少量草墩）。
const RUT_GRASS_CLEAR_M: f32 = 1.08;

const UP: [f32; 3] = [0.0, 1.0, 0.0];

/// 推一片纤细弧形弯折草叶：近景 14m 内采用三节自然抛物线垂弯（根→腰→颈→针尖），
/// 中远景退化为细长单叶，彻底消除宽扁锯齿大三角块。
#[allow(clippy::too_many_arguments)]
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
    let (sx, sz) = (-dz, dx);
    let n_base = (Vec3::new(sx * 0.42 - dx * 0.18, 0.88, sz * 0.42 - dz * 0.18)).normalize_or_zero().to_array();
    let n_mid  = (Vec3::new(sx * 0.30 + dx * 0.26, 0.91, sz * 0.30 + dz * 0.26)).normalize_or_zero().to_array();
    let n_tip  = (Vec3::new(dx * 0.52, 0.85, dz * 0.52)).normalize_or_zero().to_array();

    let dist2 = x * x + (z - 3.0).powi(2);
    // 远距像素宽度保底，防止远处亚像素闪烁同时绝不在近处变粗
    let dist_boost = (dist2.sqrt() * 0.00045).clamp(0.0, 0.012);
    let width = w + dist_boost;

    let root = |side: f32| {
        let n_r = (Vec3::from_array(n_base) + Vec3::new(sx * side * 0.28, 0.0, sz * side * 0.28))
            .normalize_or_zero()
            .to_array();
        Vertex::new(
            [x + side * sx * width, ground - 0.006, z + side * sz * width],
            n_r,
            base,
        )
        .with_aux(0.0)
    };
    let end = Vertex::new(
        [x + dx * lean, ground + h * 0.95, z + dz * lean],
        n_tip,
        tip,
    )
    .with_aux(1.0);

    if dist2 > 210.0 {
        out.extend_from_slice(&[root(-1.0), root(1.0), end]);
        return;
    }

    let mid_c = lerp3(base, tip, 0.44);
    let mid = |side: f32| {
        let n_m = (Vec3::from_array(n_mid) + Vec3::new(sx * side * 0.22, 0.0, sz * side * 0.22))
            .normalize_or_zero()
            .to_array();
        Vertex::new(
            [
                x + dx * lean * 0.28 + side * sx * width * 0.64,
                ground + h * 0.48,
                z + dz * lean * 0.28 + side * sz * width * 0.64,
            ],
            n_m,
            mid_c,
        )
        .with_aux(0.48)
    };

    if dist2 > 56.0 {
        let (a, b, c, d) = (root(-1.0), root(1.0), mid(-1.0), mid(1.0));
        out.extend_from_slice(&[a, b, c, c, b, d, c, d, end]);
        return;
    }

    // 7.5 m 超近景：多加一节高腰弧度，让前景草丝呈现真实垂弧与针尖收束
    let upper_c = lerp3(base, tip, 0.78);
    let upper = |side: f32| {
        Vertex::new(
            [
                x + dx * lean * 0.64 + side * sx * width * 0.30,
                ground + h * 0.79,
                z + dz * lean * 0.64 + side * sz * width * 0.30,
            ],
            n_tip,
            upper_c,
        )
        .with_aux(0.79)
    };
    let (a, b, c, d, e, f) = (root(-1.0), root(1.0), mid(-1.0), mid(1.0), upper(-1.0), upper(1.0));
    out.extend_from_slice(&[a, b, c, c, b, d, c, d, e, e, d, f, e, f, end]);
}

/// 推一株近景抽穗草（细茎 + 顶端麦芒小穗），点缀在草丛间极大提升真实野地层次感。
fn push_seed_culm(
    out: &mut Vec<Vertex>,
    x: f32,
    z: f32,
    ground: f32,
    h: f32,
    lean: f32,
    dir: (f32, f32),
    shade: f32,
) {
    let stem_base = scale_col([0.08, 0.16, 0.05], shade);
    let stem_tip  = scale_col([0.38, 0.42, 0.18], shade);
    push_blade(out, x, z, ground, h, 0.0055, lean, dir, stem_base, stem_tip);
    // 顶端梭形小草穗（2 片交叉微型菱形穗头）
    let (dx, dz) = dir;
    let (sx, sz) = (-dz, dx);
    let hx = x + dx * lean * 0.92;
    let hz = z + dz * lean * 0.92;
    let hy = ground + h * 0.88;
    let tx = x + dx * lean * 1.08;
    let tz = z + dz * lean * 1.08;
    let ty = ground + h * 1.03;
    let mx = (hx + tx) * 0.5;
    let mz = (hz + tz) * 0.5;
    let my = (hy + ty) * 0.5;
    let plume_lo = scale_col([0.44, 0.37, 0.19], shade);
    let plume_hi = scale_col([0.68, 0.58, 0.33], shade);
    let r = 0.013;
    for (ax, az) in [(sx, sz), (dx * 0.5 + sx * 0.5, dz * 0.5 + sz * 0.5)] {
        let n = [ax * 0.35, 0.92, az * 0.35];
        let p_bot = Vertex::new([hx, hy, hz], n, plume_lo).with_aux(0.88);
        let p_l   = Vertex::new([mx - ax * r, my, mz - az * r], n, plume_hi).with_aux(0.95);
        let p_r   = Vertex::new([mx + ax * r, my, mz + az * r], n, plume_hi).with_aux(0.95);
        let p_top = Vertex::new([tx, ty, tz], n, plume_hi).with_aux(1.0);
        out.extend_from_slice(&[p_bot, p_r, p_top, p_bot, p_top, p_l]);
    }
}

/// 推一片两段弧形芦苇 / 苔草叶（替代旧直板单三角），岸带芦苇拥有自然外撇垂叶。
#[allow(clippy::too_many_arguments)]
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
    let n0 = Vec3::new(sx * 0.45, 0.86, sz * 0.45).normalize_or_zero().to_array();
    let n1 = Vec3::new(dx * 0.42, 0.88, dz * 0.42).normalize_or_zero().to_array();
    let mid_c = lerp3(base, tip, 0.52);
    let a = Vertex::new([x - sx * w, ground - 0.01, z - sz * w], n0, base).with_aux(0.05);
    let b = Vertex::new([x + sx * w, ground - 0.01, z + sz * w], n0, base).with_aux(0.05);
    let c = Vertex::new(
        [x + dx * lean * 0.34 - sx * w * 0.62, ground + h * 0.56, z + dz * lean * 0.34 - sz * w * 0.62],
        n0,
        mid_c,
    )
    .with_aux(0.35);
    let d = Vertex::new(
        [x + dx * lean * 0.34 + sx * w * 0.62, ground + h * 0.56, z + dz * lean * 0.34 + sz * w * 0.62],
        n0,
        mid_c,
    )
    .with_aux(0.35);
    let e = Vertex::new([x + dx * lean, ground + h * 0.94, z + dz * lean], n1, tip).with_aux(0.75);
    out.extend_from_slice(&[a, b, c, c, b, d, c, d, e]);
}

fn blade_colors(straw: bool, species: u32, shade: f32) -> ([f32; 3], [f32; 3]) {
    if straw {
        (
            scale_col([0.13, 0.12, 0.05], shade),
            scale_col([0.48, 0.40, 0.20], shade),
        )
    } else {
        match species % 3 {
            // 浓郁北欧湿地苔草（深翠根 → 鲜橄榄绿尖）
            0 => (
                scale_col([0.05, 0.13, 0.04], shade),
                scale_col([0.24, 0.39, 0.12], shade),
            ),
            // 阳光草甸羊茅（暗森绿根 → 嫩黄绿尖）
            1 => (
                scale_col([0.07, 0.16, 0.05], shade),
                scale_col([0.33, 0.46, 0.15], shade),
            ),
            // 冷调泥炭灯心草（墨青绿根 → 灰绿尖）
            _ => (
                scale_col([0.05, 0.12, 0.06], shade),
                scale_col([0.21, 0.34, 0.14], shade),
            ),
        }
    }
}

// ===========================================================================
// 草甸细草（替换旧宽扁三角锥草丛）
// ===========================================================================

/// Grass blade mesh: dense near the start camera, thinning out to ~42 m; the
/// ditch bank, mud rut, water, barn and observation post are kept clear.
pub fn build_grass(terrain: &Terrain) -> (Vec<Vertex>, usize) {
    let mut out = Vec::new();
    let mut rng = Lcg(0x9E37_79B9);

    let max_candidates = 13_800u32;
    for idx in 0..max_candidates {
        let u = rng.next_f32();
        let r = if u < 0.62 {
            0.45 + 12.2 * (u / 0.62).sqrt()
        } else {
            12.65 + 31.0 * ((u - 0.62) / 0.38).powf(1.32)
        };
        let theta = rng.next_f32() * std::f32::consts::TAU;
        let x = r * theta.cos();
        let z = 3.0 + r * theta.sin();
        if x.abs() < 2.95 && (0.48..5.0).contains(&z) {
            continue;
        }
        if (x - CAMERA_START_X).hypot(z - CAMERA_START_Z) < 0.45 {
            continue;
        }
        if (x - BARN_X).abs() < 6.2 && (z - BARN_Z).abs() < 4.6 {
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

        let accept = if r < 14.5 {
            1.0
        } else if r < 27.0 {
            0.78
        } else if r < 38.0 {
            0.34
        } else {
            0.14
        };
        if rng.next_f32() > accept {
            continue;
        }

        // 自然斑块高度调制：模拟真实草甸的高低起伏草团（tussock hummocks）
        let patch = 0.78 + 0.48 * ((x * 0.42 + z * 0.37).sin() * (x * 0.19 - z * 0.29).cos() * 0.5 + 0.5);
        let blades = BLADES_PER_TUFT_LO
            + (rng.next_f32() * (BLADES_PER_TUFT_HI - BLADES_PER_TUFT_LO + 1) as f32) as u32;
        let tuft_straw = rng.next_f32() < STRAW_FRACTION;
        let species = idx.wrapping_mul(7) + (rng.next_f32() * 3.0) as u32;

        for b_i in 0..blades {
            let ang = rng.next_f32() * std::f32::consts::TAU;
            let dir = (ang.cos(), ang.sin());
            let straw = tuft_straw && (b_i % 2 == 0);
            let h_raw = if straw {
                0.12 + (GRASS_H_HI - 0.10) * rng.next_f32()
            } else {
                GRASS_H_LO + (GRASS_H_HI - GRASS_H_LO) * rng.next_f32()
            };
            let h = h_raw * patch;
            let w = GRASS_W_LO + (GRASS_W_HI - GRASS_W_LO) * rng.next_f32();
            let lean = h * (0.30 + 0.56 * rng.next_f32());
            let shade = 0.82 + 0.34 * rng.next_f32();
            let (base, tip) = blade_colors(straw, species + b_i, shade);
            let spread = 0.04 + h * 0.46 * rng.next_f32();
            push_blade(&mut out, x + dir.0 * spread, z + dir.1 * spread, ground, h, w, lean, dir, base, tip);
        }

        // 近景 11 m 内约 14% 的草簇长出纤细抽穗草茎，打破单调齐平感
        if r < 11.0 && idx % 7 == 0 {
            let ang = rng.next_f32() * std::f32::consts::TAU;
            let h_culm = (0.28 + 0.20 * rng.next_f32()) * patch;
            let lean = h_culm * (0.26 + 0.30 * rng.next_f32());
            push_seed_culm(&mut out, x, z, ground, h_culm, lean, (ang.cos(), ang.sin()), 0.90 + 0.22 * rng.next_f32());
        }
    }

    // ---- 近景高草簇（0–7.5 m）：掩体窗前纤细错落的高羊茅与草穗剪影 ----
    for i in 0..HCLUMP_COUNT {
        let r = 7.5 * rng.next_f32().sqrt();
        let theta = rng.next_f32() * std::f32::consts::TAU;
        let x = r * theta.cos();
        let z = 3.0 + r * theta.sin();
        if x.abs() < 2.95 && (0.48..5.0).contains(&z) {
            continue;
        }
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
        let blades = HCLUMP_BLADES_LO + (rng.next_f32() * (HCLUMP_BLADES_HI - HCLUMP_BLADES_LO + 1) as f32) as u32;
        let straw = rng.next_f32() < 0.16;
        for b_i in 0..blades {
            let ang = rng.next_f32() * std::f32::consts::TAU;
            let dir = (ang.cos(), ang.sin());
            let h = HCLUMP_H_LO + (HCLUMP_H_HI - HCLUMP_H_LO) * rng.next_f32();
            let w = 0.0065 + 0.0095 * rng.next_f32();
            let lean = h * (0.34 + 0.30 * rng.next_f32());
            let shade = 0.84 + 0.30 * rng.next_f32();
            let (base, tip) = blade_colors(straw && b_i % 2 == 0, i + b_i, shade);
            let spread = 0.02 + h * 0.18 * rng.next_f32();
            push_blade(&mut out, x + dir.0 * spread, z + dir.1 * spread, ground, h, w, lean, dir, base, tip);
        }
        if i % 3 == 0 {
            let ang = rng.next_f32() * std::f32::consts::TAU;
            let h_culm = 0.38 + 0.24 * rng.next_f32();
            push_seed_culm(&mut out, x, z, ground, h_culm, h_culm * 0.32, (ang.cos(), ang.sin()), 0.94);
        }
    }

    let triangles = out.len() / 3;
    (out, triangles)
}

// ===========================================================================
// 前景补充几何：排水沟岸带芦苇簇 + 香蒲棒 (Typha) + 泥辙干草屑 + 草墩
// ===========================================================================

/// Extra foreground geometry (ditch reeds + cattails, mud-rut litter & tussocks).
pub fn build_ground_extra(terrain: &Terrain) -> Vec<Vertex> {
    let mut out = Vec::new();
    let mut rng = Lcg(0x5eed_2026);

    // ---- 1. 沟岸芦苇与香蒲成簇：集中在 |dz| ∈ [0.68, 1.55] 两岸湿泥边缘 ----
    let reed_clumps: u32 = 820;
    for i in 0..reed_clumps {
        let x = -31.0 + rng.next_f32() * 70.0;
        // 避开右侧木栈板桥口
        if (6.0..12.0).contains(&x) {
            continue;
        }
        let side = if i % 2 == 0 { -1.0 } else { 1.0 };
        let cz = ditch_center_z(x);
        let z = cz + side * (0.68 + rng.next_f32() * 0.78);
        let ground = terrain.sample_height(x, z);
        let leaves = 4 + (rng.next_f32() * 3.0) as u32;
        for l_i in 0..leaves {
            let shoot = rng.next_f32() < 0.38;
            let h = if shoot {
                0.24 + 0.30 * rng.next_f32()
            } else {
                0.48 + 0.54 * rng.next_f32()
            };
            let w = 0.008 + 0.008 * rng.next_f32();
            let lean = (0.14 + 0.28 * rng.next_f32()) * h;
            let ang = rng.next_f32() * std::f32::consts::TAU;
            let (base, tip) = if shoot {
                ([0.06, 0.16, 0.05], [0.26, 0.42, 0.13])
            } else {
                ([0.14, 0.11, 0.06], [0.50, 0.41, 0.23])
            };
            let ox = (l_i as f32 * 1.9).cos() * 0.04;
            let oz = (l_i as f32 * 2.7).sin() * 0.04;
            push_bent_stem(&mut out, x + ox, z + oz, ground, h, w, lean, (ang.cos(), ang.sin()), base, tip);
        }
        // 每 9 簇点缀一株真实香蒲（深褐绒棒 + 细顶芒），立刻提升湿地岸线辨识度
        if i % 9 == 0 {
            let h_cat = 0.72 + 0.32 * rng.next_f32();
            let tilt_x = (rng.next_f32() - 0.5) * 0.14;
            let tilt_z = (rng.next_f32() - 0.5) * 0.14;
            let p0 = Vec3::new(x, ground - 0.02, z);
            let p1 = Vec3::new(x + tilt_x, ground + h_cat, z + tilt_z);
            cylinder_colored(&mut out, p0, p1, 0.007, 0.0045, [0.12, 0.18, 0.07], [0.32, 0.36, 0.16], 5);
            let head_a = p0.lerp(p1, 0.74);
            let head_b = p0.lerp(p1, 0.91);
            cylinder_colored(&mut out, head_a, head_b, 0.017, 0.015, [0.18, 0.10, 0.06], [0.24, 0.14, 0.08], 6);
        }
    }

    // ---- 2. 泥辙两侧散落干草茎与苔藓小块 ----
    let litter_count: u32 = 220;
    for _ in 0..litter_count {
        let x = -30.0 + rng.next_f32() * 68.0;
        let near_ditch = rng.next_f32() < 0.5;
        let cz = if near_ditch { ditch_center_z(x) } else { rut_center_z(x) };
        let z = cz + (rng.next_f32() - 0.5) * 2.4;
        let ground = terrain.sample_height(x, z);
        let ang = rng.next_f32() * std::f32::consts::TAU;
        let len = 0.03 + 0.04 * rng.next_f32();
        let w = 0.004 + 0.004 * rng.next_f32();
        let (dx, dz) = (ang.cos(), ang.sin());
        let (sx, sz) = (-dz, dx);
        let col = scale_col([0.44, 0.37, 0.20], 0.78 + 0.36 * rng.next_f32());
        out.push(Vertex::new([x - sx * w, ground + 0.010, z - sz * w], UP, col).with_aux(0.05));
        out.push(Vertex::new([x + sx * w, ground + 0.010, z + sz * w], UP, col).with_aux(0.05));
        out.push(Vertex::new([x + dx * len, ground + 0.014, z + dz * len], UP, col).with_aux(0.08));
    }

    // ---- 3. 泥辙两侧纤细野草墩 ----
    let tuft_count: u32 = 160;
    for t_i in 0..tuft_count {
        let x = -30.0 + rng.next_f32() * 68.0;
        let side = if rng.next_f32() < 0.5 { -1.0 } else { 1.0 };
        let z = rut_center_z(x) + side * (1.05 + rng.next_f32() * 1.35);
        let ground = terrain.sample_height(x, z);
        if ground < WATER_LEVEL_M + 0.15 {
            continue;
        }
        for b_i in 0..5u32 {
            let ang = rng.next_f32() * std::f32::consts::TAU;
            let h = 0.09 + 0.13 * rng.next_f32();
            let w = 0.007 + 0.008 * rng.next_f32();
            let lean = h * 0.34;
            let shade = 0.84 + 0.30 * rng.next_f32();
            let (base, tip) = blade_colors(false, t_i + b_i, shade);
            push_blade(&mut out, x, z, ground, h, w, lean, (ang.cos(), ang.sin()), base, tip);
        }
    }

    out
}
