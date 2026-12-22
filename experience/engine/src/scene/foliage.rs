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
        // Item 3: clump volume filled with alpha-shape leaf cards (diamond
        // quads) instead of a solid ellipsoid, so the crown silhouette has
        // gaps and a broken edge. Card normals bend outward from the crown
        // axis (spherical normal) for soft wrap lighting; aux=-1 marks
        // foliage for back-light translucency in the atmosphere shader.
        let cards = if near { 34 } else { 12 };
        let axis_point = Vec3::new(x, cy, z);
        for _ in 0..cards {
            let off = Vec3::new(
                (rng.next_f32() - 0.5) * 2.3 * radii.x,
                (rng.next_f32() - 0.5) * 2.0 * radii.y,
                (rng.next_f32() - 0.5) * 2.3 * radii.z,
            );
            let c = center + off;
            let theta = rng.next_f32() * std::f32::consts::TAU;
            let phi = rng.range(-0.9, 0.9);
            let u = Vec3::new(theta.cos(), phi, theta.sin()).normalize_or_zero();
            let v = Vec3::new(-theta.sin(), rng.range(-0.4, 0.4), theta.cos()).normalize_or_zero();
            let s = rng.range(0.09, 0.18);
            let normal = ((c - axis_point) + Vec3::Y * 0.6).normalize_or_zero();
            let col = scale_col(lerp3(col_low, col_high, rng.next_f32()), rng.range(0.72, 1.18));
            let a = c + u * s;
            let b = c + v * s * 0.55;
            let d = c - u * s;
            let e = c - v * s * 0.55;
            for p in [a, b, d, a, d, e] {
                out.push(Vertex::new(p.to_array(), normal.to_array(), col).with_aux(-1.0));
            }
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

    let start = out.len();
    for k in 0..tiers {
        let t = k as f32 / (tiers.max(1) - 1) as f32;
        let base_y = y + h * (0.035 + 0.725 * t);
        let ox = (rng.next_f32() - 0.5) * 0.5;
        let oz = (rng.next_f32() - 0.5) * 0.5;
        // Skirt radius shrinks layer by layer toward the tip; jitter keeps the
        // outline irregular instead of stacked coaxial cones.
        let r = (r_base * (1.0 - 0.78 * t) + 0.30) * rng.range(0.88, 1.12);
        let tier_h = h * (0.42 - 0.19 * t);
        let c_base = lerp3(base, tip, t * 0.6);
        let c_tip = lerp3(base, tip, 0.35 + 0.65 * t);
        // 每圈枝尖交错下垂，保留原三角形预算。
        let top = Vec3::new(x + ox, base_y + tier_h, z + oz);
        let phase = 2.4 * k as f32 + x;
        let branch = |i: u32| {
            let a = phase + (i % segs) as f32 * std::f32::consts::TAU / segs as f32;
            let spread = r * (0.93 + 0.28 * (a*3.0 + z).sin());
            Vec3::new(x + spread*a.cos(), base_y + r*0.31*(a*5.0).cos(), z + spread*a.sin())
        };
        for i in 0..segs {
            let a = branch(i);
            let b = branch(i+1);
            let n = (top-a).cross(b-a).normalize_or_zero().to_array();
            out.push(Vertex::new(a.to_array(),n,c_base));
            out.push(Vertex::new(top.to_array(),n,c_tip));
            out.push(Vertex::new(b.to_array(),n,c_base));
        }
    }
    // Item 3: bend cone normals outward + up (spherical wrap) and mark as
    // foliage (aux=-1) for back-light translucency.
    for v in out[start..].iter_mut() {
        let radial = Vec3::new(v.position[0] - x, 0.0, v.position[2] - z).normalize_or_zero();
        let n = Vec3::from_array(v.normal);
        v.normal = (n * 0.45 + radial * 0.75 + Vec3::Y * 0.45).normalize_or_zero().to_array();
        v.aux = -1.0;
    }
}

/// Far-row spruce impostor: two crossed silhouette triangles with a
/// base-to-tip colour gradient (item 3, replaces full cones in the last row).
fn spruce_impostor(out: &mut Vec<Vertex>, x: f32, z: f32, y: f32, h: f32, rng: &mut Lcg) {
    let r = rng.range(2.6, 3.4);
    let base = [0.085, 0.130, 0.150];
    let tip = [0.130, 0.180, 0.190];
    for ang in [0.0f32, std::f32::consts::FRAC_PI_2] {
        let (dx, dz) = (ang.cos(), ang.sin());
        let normal = Vec3::new(-dz, 0.35, dx).normalize_or_zero();
        let a = Vec3::new(x - dx * r, y, z - dz * r);
        let b = Vec3::new(x + dx * r, y, z + dz * r);
        let t = Vec3::new(x, y + h, z);
        let m0 = a.lerp(t, 0.45);
        let m1 = b.lerp(t, 0.45);
        let mid = lerp3(base, tip, 0.45);
        for (p, c) in [(a, base), (b, base), (m1, mid), (a, base), (m1, mid), (m0, mid), (m0, mid), (m1, mid), (t, tip)] {
            out.push(Vertex::new(p.to_array(), normal.to_array(), c).with_aux(-1.0));
        }
    }
}

/// Broadleaf in the right mixed belt: tapered birch/alder trunk + airy diamond
/// leaf-card clusters (replaces countable solid low-poly balls) with aux=-1
/// foliage translucency so sunlight filters naturally through the forest edge.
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
        Vec3::new(x, y + h * 0.56, z),
        0.15,
        0.065,
        [0.32, 0.29, 0.24],
        [0.52, 0.50, 0.44],
        5,
    );
    let clumps = 5 + (rng.next_f32() * 3.0) as u32;
    let autumn_roll = rng.next_f32();
    let (low, high) = if autumn_roll < 0.28 {
        // Golden autumn birch / aspen accent in the mixed belt
        ([0.28, 0.26, 0.08], [0.64, 0.52, 0.16])
    } else {
        ([0.15, 0.24, 0.09], [0.42, 0.52, 0.18])
    };
    for k in 0..clumps {
        let t = k as f32 / clumps.max(1) as f32;
        let ox = (rng.next_f32() - 0.5) * 2.2;
        let oz = (rng.next_f32() - 0.5) * 2.2;
        let cy = y + h * (0.50 + 0.44 * t) + (rng.next_f32() - 0.5) * 0.5;
        let rx = rng.range(0.75, 1.25);
        let center = Vec3::new(x + ox, cy, z + oz);
        let axis_pt = Vec3::new(x, cy, z);
        for _ in 0..14 {
            let off = Vec3::new(
                (rng.next_f32() - 0.5) * 2.1 * rx,
                (rng.next_f32() - 0.5) * 1.7 * rx,
                (rng.next_f32() - 0.5) * 2.1 * rx,
            );
            let c = center + off;
            let theta = rng.next_f32() * std::f32::consts::TAU;
            let phi = rng.range(-0.85, 0.85);
            let u = Vec3::new(theta.cos(), phi, theta.sin()).normalize_or_zero();
            let v = Vec3::new(-theta.sin(), rng.range(-0.4, 0.4), theta.cos()).normalize_or_zero();
            let s = rng.range(0.16, 0.28);
            let normal = ((c - axis_pt) + Vec3::Y * 0.65).normalize_or_zero();
            let col = scale_col(lerp3(low, high, rng.next_f32()), rng.range(0.76, 1.16));
            let a = c + u * s;
            let b = c + v * s * 0.58;
            let d = c - u * s;
            let e = c - v * s * 0.58;
            for p in [a, b, d, a, d, e] {
                out.push(Vertex::new(p.to_array(), normal.to_array(), col).with_aux(-1.0));
            }
        }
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
            // 林缘退让出谷仓和中间的草甸。
            let hollow = (-((x + 4.0) / 42.0).powi(2)).exp();
            let z = zc - 18.0 - hollow * 44.0 - rng.next_f32() * zspread;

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
            let h = rng.range(h_lo, h_hi) * wave * (0.82 - hollow * 0.27)
                * if dwarf { rng.range(0.55, 0.72) } else { 1.0 };

            // Right rear belt (x ≥ 24): mixed spruce + yellow-green broadleaf.
            // Left side (x < -18): pure dark spruce wall.
            let mixed = x >= 24.0;
            let broad_p = if mixed { 0.38 } else { 0.0 };
            if rng.next_f32() < broad_p {
                broadleaf(&mut out, x, z, y, h, &mut rng);
            } else if row_i == 3 {
                spruce_impostor(&mut out, x, z, y, h, &mut rng);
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

/// Forest canopy carpet draped over the DEM (item 3, replaces the vertical
/// ridge_strip paper strips): a grid whose height is the DEM sample plus a
/// deterministic crown-lump offset, coloured as mixed conifer canopy with
/// per-vertex variation. Beyond the DEM extent the sample clamps to the edge
/// row, so the carpet continues as a forested plain to the horizon; fog and
/// the cool far colours carry the atmospheric perspective.
fn canopy_mesh(out: &mut Vec<Vertex>, terrain: &Terrain) {
    let (x0, x1, z0, z1) = (-600.0f32, 900.0f32, -1500.0f32, -150.0f32);
    let (nx, nz) = (110u32, 46u32);
    let mut pts: Vec<(Vec3, [f32; 3])> = Vec::with_capacity(((nx + 1) * (nz + 1)) as usize);
    for j in 0..=nz {
        for i in 0..=nx {
            let x = x0 + (x1 - x0) * i as f32 / nx as f32;
            let z = z0 + (z1 - z0) * j as f32 / nz as f32;
            // Crown lumps: two deterministic sine octaves, 6-14 m of relief.
            let lump = 9.0 + 5.0 * (x * 0.11 + z * 0.07).sin() + 3.0 * (x * 0.031 - z * 0.043).sin();
            let y = terrain.sample_height(x, z) + lump;
            let vary = 0.5 + 0.5 * (x * 0.23 + z * 0.19).sin() * (x * 0.017 - z * 0.029).cos();
            let col = lerp3([0.10, 0.16, 0.15], [0.20, 0.27, 0.24], vary);
            pts.push((Vec3::new(x, y, z), col));
        }
    }
    let idx = |i: u32, j: u32| (j * (nx + 1) + i) as usize;
    for j in 0..nz {
        for i in 0..nx {
            let (a, ca) = pts[idx(i, j)];
            let (b, cb) = pts[idx(i + 1, j)];
            let (c, cc) = pts[idx(i, j + 1)];
            let (d, cd) = pts[idx(i + 1, j + 1)];
            let n = (b - a).cross(c - a).normalize_or_zero();
            let n = if n.y < 0.0 { -n } else { n };
            for (p, col) in [(a, ca), (c, cc), (b, cb), (b, cb), (c, cc), (d, cd)] {
                out.push(Vertex::new(p.to_array(), n.to_array(), col).with_aux(-1.0));
            }
        }
    }
}

pub fn build_far_hills(terrain: &Terrain) -> Vec<Vertex> {
    let mut out = Vec::new();
    canopy_mesh(&mut out, terrain);
    out
}
