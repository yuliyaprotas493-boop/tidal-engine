//! R2-W4 (m23): birch crown yellow-green layering + far forest / hill layers.
//! Owner: R2-W4 only. All geometry, vertex colours and scatter here are VISUAL
//! PARAMETERS (illustrative), never surveyed data. Real DEM elevations are only
//! sampled via `terrain.sample_height` for ground contact; no elevation data is
//! fabricated.

use super::*;

// ---------------------------------------------------------------------------
// Palette constants (visual parameters, albedo before the atmosphere pipeline).
// ---------------------------------------------------------------------------

/// Birch bark, pale grey-white (visual parameter).
const BIRCH_BARK: [f32; 3] = [0.78, 0.76, 0.68];
/// Dark bark scars / horizontal stripes (visual parameter).
const BIRCH_DARK: [f32; 3] = [0.10, 0.10, 0.10];
/// Dark grey-brown birch twigs (visual parameter).
const BIRCH_TWIG: [f32; 3] = [0.22, 0.20, 0.18];

/// Bright new-leaf yellow-green, outer/sunny crown (visual parameter,
/// desaturated/dimmed per R2-W4 feedback: soft spring yellow-green, not neon).
const BIRCH_HI: [f32; 3] = [0.58, 0.64, 0.26];
/// Yellow-green shade base for bright clumps (visual parameter).
const BIRCH_MID: [f32; 3] = [0.34, 0.42, 0.14];
/// Olive / deep green, inner/lower/shade crown (visual parameter).
const BIRCH_LO: [f32; 3] = [0.14, 0.22, 0.09];
/// Olive shade upper end (visual parameter).
const BIRCH_LO_HI: [f32; 3] = [0.24, 0.32, 0.13];
/// Dark gap clump, crown holes (visual parameter).
const BIRCH_GAP: [f32; 3] = [0.11, 0.17, 0.07];
/// Dimmer yellow-green for the far scattered birches (visual parameter).
const BIRCH_FAR_HI: [f32; 3] = [0.46, 0.52, 0.19];
const BIRCH_FAR_MID: [f32; 3] = [0.27, 0.34, 0.11];

// ---------------------------------------------------------------------------
// Birch helpers
// ---------------------------------------------------------------------------

/// Tapered birch trunk with alternating pale bark and dark stripe bands.
/// All dimensions are visual parameters.
fn birch_trunk(
    out: &mut Vec<Vertex>,
    base: Vec3,
    top: Vec3,
    r0: f32,
    r1: f32,
    rng: &mut Lcg,
) {
    let bands: [(f32, f32, bool); 6] = [
        (0.00, 0.18, false),
        (0.18, 0.30, true),
        (0.30, 0.48, false),
        (0.48, 0.58, true),
        (0.58, 0.76, false),
        (0.76, 1.00, true),
    ];
    for (t0, t1, dark) in bands {
        let a = base.lerp(top, t0);
        let b = base.lerp(top, t1);
        let ra = r0 + (r1 - r0) * t0;
        let rb = r0 + (r1 - r0) * t1;
        let c = if dark { BIRCH_DARK } else { scale_col(BIRCH_BARK, 0.88 + 0.18 * t1) };
        cylinder_colored(out, a, b, ra, rb, c, c, 7);
    }
    // A few short dark side scars on the pale lower trunk.
    for _ in 0..2 {
        let t = rng.range(0.12, 0.6);
        let p = base.lerp(top, t);
        let dir = Vec3::new(rng.range(-1.0, 1.0), 0.0, rng.range(-1.0, 1.0)).normalize_or_zero();
        cylinder_colored(out, p, p + dir * 0.16, r0 * 0.92, r0 * 0.88, BIRCH_DARK, BIRCH_DARK, 5);
    }
}

/// One birch crown: many small, slightly flattened clumps scattered inside an
/// upper-wide, lower-drooping spindle. Outer/top/sunny clumps are bright
/// yellow-green; inner/lower/shade clumps are olive; a few tiny bright young
/// leaves and dark gap clumps break the surface up. All proportions are visual
/// parameters.
fn birch_crown(
    out: &mut Vec<Vertex>,
    x: f32,
    z: f32,
    y: f32,
    h: f32,
    rng: &mut Lcg,
    clumps: u32,
    near: bool,
    dimmer: bool,
) {
    let crown_bottom = 0.45; // crown starts at 45% of trunk height (visual)
    let crown_top = 1.00;
    let radius = rng.range(1.8, 2.7); // crown radius 1.8–2.7 m (visual)

    let hi = if dimmer { BIRCH_FAR_HI } else { BIRCH_HI };
    let mid = if dimmer { BIRCH_FAR_MID } else { BIRCH_MID };

    for _k in 0..clumps {
        let v = rng.next_f32(); // 0 = crown bottom, 1 = crown top
        // Spindle profile: narrow below middle, widest around 0.55–0.7, tapering
        // toward the top, slightly drooping at the skirt.
        let prof = radius * (0.35 + 0.65 * v.sqrt()) * (1.0 - 0.30 * v);
        let ox = (rng.next_f32() - 0.5) * 2.0 * prof;
        let oz = (rng.next_f32() - 0.5) * 2.0 * prof;
        let cy = y + h * (crown_bottom + (crown_top - crown_bottom) * v) + (rng.next_f32() - 0.5) * 0.5;
        let q = (ox * ox + oz * oz).sqrt() / prof.max(1e-3); // 0 center, 1 rim

        // Small flattened overlapping leaf clump (rx 0.45–0.85 m), so the crown
        // reads as a fluffy spindle rather than countable round balls.
        let rx = rng.range(0.45, 0.85);
        let ry = rx * rng.range(0.72, 1.00); // flattened vertically
        let rz = rx * rng.range(0.78, 1.05);

        let roll = rng.next_f32();
        let (col_low, col_high, size) = if roll < 0.08 {
            // Dark gap clump: crown hole / shadow pocket inside the crown.
            (BIRCH_GAP, BIRCH_GAP, 0.72)
        } else if roll < 0.22 {
            // Tiny bright young leaf on the rim, translucent feel.
            (scale_col(hi, 0.80), hi, 0.60)
        } else if v < 0.30 || q < 0.38 {
            // Inner / lower / shaded olive (~30–40% of clumps).
            (BIRCH_LO, BIRCH_LO_HI, 1.0)
        } else {
            // Outer / sunny yellow-green (~60–70% of clumps).
            (mid, hi, 1.0)
        };

        let center = Vec3::new(x + ox, cy, z + oz);
        let radii = Vec3::new(rx * size, ry * size, rz * size);
        if near {
            ellipsoid_colored_n(out, center, radii, col_low, col_high, 6, 7);
        } else {
            ellipsoid_lowpoly(out, center, radii, col_low, col_high);
        }
    }
}

// ---------------------------------------------------------------------------
// A. Mid-distance birch cluster (reference: bright yellow-green clump left of
// the barn, plus scattered yellow-green dots in the right mixed belt).
// ---------------------------------------------------------------------------

pub fn build_birches(terrain: &Terrain) -> Vec<Vertex> {
    let mut out = Vec::new();
    let mut rng = Lcg(0xB17C_A0F3);

    // --- Near cluster: 12–16 trees, x ∈ [-16, +10], z ∈ [-56, -76] (visual).
    // Slightly extended toward the centre; 1–2 birches keep growing left/rear of
    // the barn, matching the reference. ---
    let near_count = 14u32;
    for i in 0..near_count {
        let x = rng.range(-16.0, 10.0);
        let z = rng.range(-76.0, -56.0);
        // Keep the barn footprint clear only right behind / in front of it;
        // trees beside the barn (left, or just rear) are retained.
        if (x - BARN_X).abs() < 9.0 && z > -74.0 {
            continue;
        }
        let y = terrain.sample_height(x, z);
        let h = rng.range(11.0, 17.0); // slender tall birch, 11–17 m (visual)
        let lean_a = (i as f32 * 2.399).sin() * 0.035;
        let lean_b = (i as f32 * 1.731).cos() * 0.035;
        let base = Vec3::new(x, y, z);
        let top = Vec3::new(x + lean_a * h, y + h, z + lean_b * h);

        let r0 = rng.range(0.14, 0.24); // trunk diameter 0.14–0.24 m (visual)
        birch_trunk(&mut out, base, top, r0, r0 * 0.45, &mut rng);

        // 2–4 thin side branches reaching into the crown.
        let branches = 2 + (rng.next_f32() * 3.0) as u32;
        for _ in 0..branches {
            let t = rng.range(0.55, 0.78);
            let p = base.lerp(top, t);
            let ang = rng.next_f32() * std::f32::consts::TAU;
            let len = rng.range(2.0, 3.5);
            let end = p + Vec3::new(ang.cos() * len, len * 0.55, ang.sin() * len);
            cylinder_colored(&mut out, p, end, r0 * 0.30, r0 * 0.14, BIRCH_TWIG, BIRCH_TWIG, 5);
        }

        // 32–40 small flattened clumps per near birch (36 mean).
        birch_crown(&mut out, x, z, y, h, &mut rng, 36, true, false);
    }

    // --- Far scatter: 5–8 trees in the right mixed belt, x ∈ [28, 80],
    // z ∈ [-70, -95], 9–13 m, dimmer yellow-green dots (visual). ---
    let far_count = 6u32;
    for _ in 0..far_count {
        let x = rng.range(28.0, 80.0);
        let z = rng.range(-95.0, -70.0);
        let y = terrain.sample_height(x, z);
        let h = rng.range(9.0, 13.0);
        let base = Vec3::new(x, y, z);
        let top = Vec3::new(x, y + h, z);
        let r0 = rng.range(0.12, 0.18);
        birch_trunk(&mut out, base, top, r0, r0 * 0.45, &mut rng);
        birch_crown(&mut out, x, z, y, h, &mut rng, 12, false, true);
    }

    out
}

// ---------------------------------------------------------------------------
// B. Treeline: layered spruce wall + right mixed belt (replaces the old
// "balls + cones in one tall near wall").
// ---------------------------------------------------------------------------

/// Spruce: 4–6 drooping cone tiers, each offset and with an irregular radius,
/// tapering to a point. Far rows use fewer tiers and segments. All visual.
fn spruce(
    out: &mut Vec<Vertex>,
    x: f32,
    z: f32,
    y: f32,
    h: f32,
    tiers: u32,
    segs: u32,
    cool: f32,
    rng: &mut Lcg,
) {
    let dark = [0.055, 0.120, 0.085];
    let lit = [0.110, 0.190, 0.120];
    // Far rows cooler (blue-grey green), wider skirts so the wall reads solid.
    let far = [0.100, 0.150, 0.180];
    let base = lerp3(dark, far, cool);
    let tip = lerp3(lit, far, cool);

    // Short dark trunk.
    cylinder_colored(
        out,
        Vec3::new(x, y, z),
        Vec3::new(x, y + h * 0.26, z),
        0.21,
        0.11,
        [0.20, 0.16, 0.12],
        [0.24, 0.19, 0.13],
        5,
    );

    // Bottom skirt radius: near row 2.6–3.6 m; the two far rows slightly wider
    // (3.0–3.8 m) so adjacent skirts interlock and only small gaps show.
    let r_base = if cool >= 0.25 {
        rng.range(3.0, 3.8)
    } else if tiers >= 6 {
        rng.range(3.0, 3.6)
    } else {
        rng.range(2.8, 3.3)
    };

    for k in 0..tiers {
        let t = k as f32 / (tiers.max(1) - 1) as f32;
        let base_y = y + h * (0.14 + 0.62 * t);
        let ox = (rng.next_f32() - 0.5) * 0.5;
        let oz = (rng.next_f32() - 0.5) * 0.5;
        // Skirt radius shrinks layer by layer toward the tip; jitter keeps the
        // outline irregular instead of stacked coaxial cones.
        let r = (r_base * (1.0 - 0.55 * t) + 0.30) * rng.range(0.88, 1.12);
        let tier_h = h * (0.30 - 0.09 * t);
        let c_base = lerp3(base, tip, t * 0.6);
        let c_tip = lerp3(base, tip, 0.35 + 0.65 * t);
        cone_colored(out, Vec3::new(x + ox, base_y, z + oz), r, tier_h, c_base, c_tip, segs);
    }
}

/// Broadleaf in the right mixed belt: thin trunk + a few flat yellow-green
/// clumps, dimmer than the birches because they sit farther away (visual).
fn broadleaf(
    out: &mut Vec<Vertex>,
    x: f32,
    z: f32,
    y: f32,
    h: f32,
    rng: &mut Lcg,
) {
    cylinder_colored(
        out,
        Vec3::new(x, y, z),
        Vec3::new(x, y + h * 0.55, z),
        0.15,
        0.07,
        [0.34, 0.30, 0.24],
        [0.40, 0.36, 0.28],
        5,
    );
    let clumps = 3 + (rng.next_f32() * 2.0) as u32; // 3–4 clumps (visual)
    let low = [0.24, 0.32, 0.12];
    let high = [0.50, 0.58, 0.22];
    for k in 0..clumps {
        let t = k as f32 / clumps.max(1) as f32;
        let ox = (rng.next_f32() - 0.5) * 1.8;
        let oz = (rng.next_f32() - 0.5) * 1.8;
        let cy = y + h * (0.58 + 0.38 * t) + (rng.next_f32() - 0.5) * 0.5;
        let rx = rng.range(0.9, 1.4);
        ellipsoid_lowpoly(
            out,
            Vec3::new(x + ox, cy, z + oz),
            Vec3::new(rx, rx * 0.85, rx),
            low,
            high,
        );
    }
}

pub fn build_treeline(terrain: &Terrain) -> Vec<Vertex> {
    let mut out = Vec::new();
    let mut rng = Lcg(0xF0E5_7A11);

    // Layered rows: farther away = taller, cooler, fewer cone tiers / segments.
    // Dense counts per R2-W4 feedback: near row 150–170, rows 2/3 130–150,
    // far row ~90; horizontal spacing ~2.2–2.8 m with jitter (visual).
    let rows: [(f32, f32, u32, u32, u32, f32, f32, f32); 4] = [
        // z_center, z_spread, count, tiers, segs, h_lo, h_hi, cool
        (-68.0, 6.0, 160, 6, 8, 12.0, 19.0, 0.00),
        (-88.0, 7.0, 140, 4, 7, 12.5, 20.0, 0.12),
        (-108.0, 8.0, 135, 3, 6, 13.0, 21.0, 0.30),
        (-128.0, 9.0, 90, 3, 5, 14.0, 22.0, 0.50),
    ];

    for (row_i, row) in rows.iter().enumerate() {
        let (zc, zspread, count, tiers, segs, h_lo, h_hi, cool) = *row;
        for i in 0..count {
            let u = i as f32 / (count - 1) as f32;
            // Even spacing base + ±1.1 m jitter (effective ~2.2–2.8 m spacing).
            let x = -170.0 + u * 340.0 + (rng.next_f32() - 0.5) * 2.2;
            let z = zc - rng.next_f32() * zspread;

            // Keep the barn silhouette clear: no trees within ~10 m behind / in
            // front of the barn footprint.
            if (x - BARN_X).abs() < 10.5 && z > -74.0 {
                continue;
            }

            // Gaps / dwarfs: only ~15–20% of positions, scattered singly so
            // gaps never form patches; most are short trees rather than holes.
            let gap_roll = rng.next_f32();
            if gap_roll < 0.05 {
                continue; // small true opening
            }
            let dwarf = gap_roll < 0.18; // ~13% short trees

            let y = terrain.sample_height(x, z) - 0.3;
            // Skyline undulation: a slow sinusoid plus random height variation.
            let wave = 1.0 + 0.16 * (x * 0.045 + row_i as f32 * 1.3).sin();
            let h = rng.range(h_lo, h_hi) * wave
                * if dwarf { rng.range(0.55, 0.72) } else { 1.0 };

            // Right rear belt (x ≥ 24): mixed spruce + yellow-green broadleaf.
            // Left side (x < -18): pure dark spruce wall.
            let mixed = x >= 24.0;
            let broad_p = if mixed { 0.38 } else { 0.0 };
            if rng.next_f32() < broad_p {
                broadleaf(&mut out, x, z, y, h, &mut rng);
            } else {
                spruce(&mut out, x, z, y, h, tiers, segs, cool, &mut rng);
            }
        }
    }

    out
}

// ---------------------------------------------------------------------------
// C. Far hills: two low-poly forest ridge strips behind the treeline, with
// baked atmospheric perspective colours (the fog alone is too weak at 1–2 km).
// ---------------------------------------------------------------------------

/// One ridge strip facing the camera. `relief` is ridge-top height above the
/// camera eye; the bottom edge is buried 30 m below the real DEM sample.
/// All colours and relief values are visual parameters.
fn ridge_strip(
    out: &mut Vec<Vertex>,
    terrain: &Terrain,
    x0: f32,
    x1: f32,
    stations: u32,
    z: f32,
    relief_base: f32,
    relief_amp: f32,
    phase: f32,
    col_low: [f32; 3],
    col_high: [f32; 3],
    ramp_left: bool,
    eye_y: f32,
) {
    let normal = Vec3::new(0.0, 0.12, 1.0).normalize_or_zero();

    let mut top_pts: Vec<(Vec3, [f32; 3])> = Vec::with_capacity(stations as usize);
    let mut bot_pts: Vec<(Vec3, [f32; 3])> = Vec::with_capacity(stations as usize);

    for i in 0..stations {
        let u = i as f32 / (stations - 1) as f32;
        let x = x0 + (x1 - x0) * u;

        // Deterministic ridge-line noise: two sine combinations (visual).
        let n = 0.5 + 0.5 * (x * 0.006 + phase).sin();
        let n2 = 0.5 + 0.5 * (x * 0.017 + phase * 1.7).sin();
        let mut relief = relief_base + relief_amp * n + relief_amp * 0.5 * n2;
        if ramp_left {
            // Left side stays low behind the dark spruce wall, rising eastward.
            let w = ((x + 200.0) / 200.0).clamp(0.25, 1.0);
            relief *= w;
        }
        let y_top = eye_y + relief;
        let y_base = terrain.sample_height(x, z) - 30.0;

        top_pts.push((Vec3::new(x, y_top, z), col_high));
        bot_pts.push((Vec3::new(x, y_base, z), col_low));
    }

    for i in 0..stations - 1 {
        let (b0, cb0) = bot_pts[i as usize];
        let (b1, _cb1) = bot_pts[i as usize + 1];
        let (t0, ct0) = top_pts[i as usize];
        let (t1, _ct1) = top_pts[i as usize + 1];
        let m0 = b0.lerp(t0, 0.55);
        let m1 = b1.lerp(t1, 0.55);
        let cm0 = lerp3(cb0, ct0, 0.55);

        // Lower quad: bottom -> middle.
        push_tri(out, b0, b1, m1, normal, cb0);
        push_tri(out, b0, m1, m0, normal, cm0);
        // Upper quad: middle -> ridge top.
        push_tri(out, m0, m1, t1, normal, cm0);
        push_tri(out, m0, t1, t0, normal, ct0);
    }
}

pub fn build_far_hills(terrain: &Terrain) -> Vec<Vertex> {
    let mut out = Vec::new();
    let eye_y = terrain.sample_height(CAMERA_START_X, CAMERA_START_Z) + 1.62;

    // Layer 1 (nearer ridge, z ≈ -1100): dark blue-green forest ridge.
    // Top relief eye + 70–150 m (visual).
    ridge_strip(
        &mut out,
        terrain,
        -200.0,
        1400.0,
        120,
        -1100.0,
        70.0,
        45.0,
        0.6,
        [0.13, 0.20, 0.20],
        [0.23, 0.31, 0.31],
        true,
        eye_y,
    );

    // Layer 2 (farther ridge, z ≈ -2200, more to the right): lower-saturation
    // blue-grey, atmospheric perspective baked into albedo (visual).
    ridge_strip(
        &mut out,
        terrain,
        -100.0,
        2600.0,
        120,
        -2200.0,
        160.0,
        70.0,
        2.1,
        [0.26, 0.34, 0.40],
        [0.36, 0.44, 0.52],
        true,
        eye_y,
    );

    out
}
