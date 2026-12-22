//! R2-W6 (m23): M11–M20 rough-model white geometry placed in the field scene.
//!
//! Owner: R2-W6 only. Replaces the pre-m23 stub.
//!
//! All colours, sizes, offsets, densities and scatter seeds below are VISUAL
//! PARAMETERS (geometry + vertex colour + baked AO), never measured survey data.
//! Real DEM elevations come from `terrain.sample_height(x, z)` and are never
//! modified. M11 MixedForestBelt, M12 MeadowGrassTuft and M13 ReedsCattail are
//! already represented by the engine treeline / grass / bank-reed builders, so
//! this module does NOT duplicate them.

use super::*;

// ---- 视觉参数：配色（albedo，sRGB 近似，非实测） ----
const GRASS_OLIVE: [f32; 3] = [0.42, 0.45, 0.25];
const GRASS_MID: [f32; 3] = [0.40, 0.52, 0.23];
const MUD_WET: [f32; 3] = [0.27, 0.22, 0.15];
const MUD_DARK: [f32; 3] = [0.18, 0.14, 0.09];
const WATER_DITCH: [f32; 3] = [0.20, 0.26, 0.24];
const PUDDLE: [f32; 3] = [0.35, 0.42, 0.39];
const REED_GREEN: [f32; 3] = [0.35, 0.44, 0.22];
const COTTON_WHITE: [f32; 3] = [0.85, 0.84, 0.78];
const DECK_GREY: [f32; 3] = [0.48, 0.45, 0.39];
const DECK_WORN: [f32; 3] = [0.60, 0.57, 0.52];
const TIMBER_WET: [f32; 3] = [0.34, 0.31, 0.28];
const PEAT_DARK: [f32; 3] = [0.17, 0.14, 0.11];
const MOSS_GREEN: [f32; 3] = [0.33, 0.41, 0.23];
const MOSS_GOLD: [f32; 3] = [0.60, 0.54, 0.29];
const UP: Vec3 = Vec3::Y;

/// Ground-facing quad: two triangles with an explicit up normal (visual).
fn push_top_quad(
    out: &mut Vec<Vertex>,
    a: Vec3,
    b: Vec3,
    c: Vec3,
    d: Vec3,
    ca: [f32; 3],
    cb: [f32; 3],
    cc: [f32; 3],
    cd: [f32; 3],
) {
    push_tri(out, a, b, c, UP, ca);
    push_tri(out, a, c, d, UP, cd);
    let _ = (cb, cc);
}

/// Deterministic 2-D pseudo noise in [0, 1) (visual parameter, fixed seed).
fn n2(x: f32, z: f32, seed: u32) -> f32 {
    let v = (x * 12.9898 + z * 78.233 + seed as f32 * 37.719).sin() * 43758.5453;
    v - v.floor()
}

/// Push an axis-aligned (yaw-rotated) box, 12 triangles, per-face normal.
fn push_box(
    out: &mut Vec<Vertex>,
    center: Vec3,
    size: Vec3,
    yaw: f32,
    col: [f32; 3],
) {
    let (sy, cy) = (yaw.sin(), yaw.cos());
    let hx = size.x / 2.0;
    let hy = size.y / 2.0;
    let hz = size.z / 2.0;
    let local = [
        (-hx, -hy, -hz), (hx, -hy, -hz), (hx, hy, -hz), (-hx, hy, -hz),
        (-hx, -hy, hz), (hx, -hy, hz), (hx, hy, hz), (-hx, hy, hz),
    ];
    let mut pts = [Vec3::ZERO; 8];
    for (i, (lx, ly, lz)) in local.iter().enumerate() {
        pts[i] = center + Vec3::new(
            lx * cy - ly * sy,
            *lz,
            lx * sy + ly * cy,
        );
    }
    let faces: [(usize, usize, usize, usize); 6] = [
        (0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4),
        (2, 3, 7, 6), (0, 4, 7, 3), (1, 2, 6, 5),
    ];
    for (a, b, c, d) in faces {
        face_col(out, pts[a], pts[b], pts[c], pts[d], col, col, col, col);
    }
}

/// Ribbon along X at fixed z0; profile entries are (lateral offset, rel height, colour).
fn build_ribbon(
    out: &mut Vec<Vertex>,
    terrain: &Terrain,
    x0: f32,
    x1: f32,
    z0: f32,
    profile: &[(f32, f32, [f32; 3])],
    n: u32,
) {
    for i in 0..n {
        let xa = x0 + (x1 - x0) * i as f32 / n as f32;
        let xb = x0 + (x1 - x0) * (i + 1) as f32 / n as f32;
        let ga = terrain.sample_height(xa, z0);
        let gb = terrain.sample_height(xb, z0);
        for k in 0..profile.len() - 1 {
            let (ya, ha, ca) = profile[k];
            let (yb, hb, cb) = profile[k + 1];
            let p0 = Vec3::new(xa, ga + ha, z0 + ya);
            let p1 = Vec3::new(xb, gb + ha, z0 + ya);
            let p2 = Vec3::new(xb, gb + hb, z0 + yb);
            let p3 = Vec3::new(xa, ga + hb, z0 + yb);
            push_top_quad(out, p0, p1, p2, p3, ca, cb, cb, ca);
        }
    }
}

/// M17 ForegroundDitch: sloped banks + dark water channel across the foreground.
fn build_ditch(out: &mut Vec<Vertex>, terrain: &Terrain) {
    let profile = [
        (-2.40, 0.00, GRASS_OLIVE),
        (-1.50, -0.22, GRASS_MID),
        (-0.70, -0.80, MUD_WET),
        (0.70, -0.80, MUD_WET),
        (1.50, -0.22, GRASS_MID),
        (2.40, 0.00, GRASS_OLIVE),
    ];
    build_ribbon(out, terrain, -30.0, 30.0, -6.2, &profile, 30);
    // water ribbon inside the channel
    for i in 0..30 {
        let xa = -30.0 + 60.0 * i as f32 / 30.0;
        let xb = -30.0 + 60.0 * (i + 1) as f32 / 30.0;
        let ga = terrain.sample_height(xa, -6.2);
        let gb = terrain.sample_height(xb, -6.2);
        let p0 = Vec3::new(xa, ga - 0.50, -6.2 - 0.55);
        let p1 = Vec3::new(xb, gb - 0.50, -6.2 - 0.55);
        let p2 = Vec3::new(xb, gb - 0.50, -6.2 + 0.55);
        let p3 = Vec3::new(xa, ga - 0.50, -6.2 + 0.55);
        push_top_quad(out, p0, p1, p2, p3, WATER_DITCH, WATER_DITCH, WATER_DITCH, WATER_DITCH);
    }
}

/// M18 MuddyRutRoad: twin dark ruts with a grass centre, mid-ground meadow track.
fn build_rut_road(out: &mut Vec<Vertex>, terrain: &Terrain) {
    let profile = [
        (-2.40, 0.02, GRASS_MID),
        (-1.10, -0.08, MUD_DARK),
        (-0.50, 0.00, GRASS_OLIVE),
        (0.50, 0.00, GRASS_OLIVE),
        (1.10, -0.08, MUD_DARK),
        (2.40, 0.02, GRASS_MID),
    ];
    build_ribbon(out, terrain, -25.0, 25.0, -11.5, &profile, 26);
    // shallow puddles sitting in the ruts
    let mut rng = Lcg(0x1818_0001);
    for _ in 0..4 {
        let x = -22.0 + rng.next_f32() * 44.0;
        let side = if rng.next_f32() < 0.5 { -1.0 } else { 1.0 };
        let z = -11.5 + side * rng.range(0.45, 0.6);
        let gy = terrain.sample_height(x, z);
        let r = rng.range(0.25, 0.5);
        ellipsoid_lowpoly(
            out,
            Vec3::new(x, gy - 0.06, z),
            Vec3::new(r, r * 0.5, 0.02),
            PUDDLE,
            PUDDLE,
        );
    }
}

/// M20 DuckboardTrail: weathered plank footbridge arching over the ditch on the right with rustic timber handrail.
fn build_duckboard(out: &mut Vec<Vertex>, terrain: &Terrain) {
    let a = Vec3::new(6.5, 0.0, -4.5);
    let b = Vec3::new(11.5, 0.0, -8.0);
    let path = b - a;
    let yaw = path.x.atan2(path.z);
    let perp = Vec3::new(-path.z, 0.0, path.x).normalize();
    let n_planks = 18u32;
    for k in 0..n_planks {
        let t = k as f32 / (n_planks - 1) as f32;
        let arch = (t * std::f32::consts::PI).sin() * 0.14;
        let cx = a.x + path.x * t;
        let cz = a.z + path.z * t;
        let gy = terrain.sample_height(cx, cz);
        let col = if k % 4 == 0 {
            DECK_WORN
        } else if k % 2 == 0 {
            DECK_GREY
        } else {
            scale_col(DECK_GREY, 0.90)
        };
        push_box(
            out,
            Vec3::new(cx, gy + 0.13 + arch, cz),
            Vec3::new(0.28, 0.96, 0.055),
            yaw + ((k as f32 * 2.1).sin() * 0.025),
            col,
        );
    }
    // Two longitudinal stringer beams under the planks
    let mid = (a + b) * 0.5;
    let len = path.length();
    for side in [-0.34f32, 0.34] {
        let offset = perp * side;
        let py = terrain.sample_height(mid.x + offset.x, mid.z + offset.z) + 0.12;
        push_box(
            out,
            Vec3::new(mid.x + offset.x, py, mid.z + offset.z),
            Vec3::new(len, 0.10, 0.09),
            yaw,
            TIMBER_WET,
        );
    }
    // Single rustic single-side handrail (3 posts + top rail) so the footbridge reads like a real reserve crossing
    let rail_off = perp * 0.44;
    let mut post_tops = [Vec3::ZERO; 3];
    for (pi, &pt) in [0.08f32, 0.50, 0.92].iter().enumerate() {
        let arch = (pt * std::f32::consts::PI).sin() * 0.14;
        let px = a.x + path.x * pt + rail_off.x;
        let pz = a.z + path.z * pt + rail_off.z;
        let gy = terrain.sample_height(px, pz);
        let top = Vec3::new(px, gy + 0.86 + arch, pz);
        post_tops[pi] = top;
        cylinder_colored(out, Vec3::new(px, gy - 0.05, pz), top, 0.036, 0.032, TIMBER_WET, DECK_GREY, 6);
    }
    cylinder_colored(out, post_tops[0], post_tops[1], 0.028, 0.028, DECK_GREY, DECK_WORN, 6);
    cylinder_colored(out, post_tops[1], post_tops[2], 0.028, 0.028, DECK_WORN, DECK_GREY, 6);
}

/// M15 CottonGrassTuft (Eriophorum vaginatum): slender sedge stems + fluffy white nodding cotton plumes along wet banks.
fn build_cotton_tufts(out: &mut Vec<Vertex>, terrain: &Terrain) {
    let mut rng = Lcg(0x1515_0002);
    for _ in 0..24 {
        let x = -18.0 + rng.next_f32() * 38.0;
        let side = if rng.next_f32() < 0.5 { -1.0 } else { 1.0 };
        let cz = crate::scene::ground::ditch_center_z(x);
        let z = cz + side * (0.95 + rng.next_f32() * 2.6);
        if (5.8..12.2).contains(&x) && z > -9.0 && z < -3.8 {
            continue;
        }
        let gy = terrain.sample_height(x, z);
        // Slender basal sedge blades
        for _ in 0..6 {
            let ang = rng.next_f32() * std::f32::consts::TAU;
            let h = rng.range(0.14, 0.28);
            let lean = h * rng.range(0.35, 0.65);
            let base = Vec3::new(x, gy - 0.005, z);
            let tip = Vec3::new(x + ang.cos() * lean, gy + h, z + ang.sin() * lean);
            let s = Vec3::new(-ang.sin(), 0.0, ang.cos()) * 0.007;
            let n = Vec3::new(ang.cos() * 0.35, 0.92, ang.sin() * 0.35);
            push_tri(out, base - s, base + s, tip, n, [0.12, 0.22, 0.09]);
        }
        // 3–5 tall nodding culms topped with multi-petal fluffy white cotton plumes
        let stems = 3 + (rng.next_f32() * 3.0) as u32;
        for _ in 0..stems {
            let ang = rng.next_f32() * std::f32::consts::TAU;
            let rad = rng.range(0.01, 0.07);
            let bx = x + ang.cos() * rad;
            let bz = z + ang.sin() * rad;
            let h = rng.range(0.32, 0.56);
            let lean = rng.range(0.05, 0.15);
            let tx = bx + ang.cos() * lean;
            let tz = bz + ang.sin() * lean;
            let base = Vec3::new(bx, gy, bz);
            let mid = Vec3::new(bx + ang.cos() * lean * 0.42, gy + h * 0.58, bz + ang.sin() * lean * 0.42);
            let tip = Vec3::new(tx, gy + h, tz);
            cylinder_colored(out, base, mid, 0.0045, 0.0035, [0.10, 0.19, 0.08], REED_GREEN, 4);
            cylinder_colored(out, mid, tip, 0.0035, 0.0025, REED_GREEN, [0.38, 0.44, 0.22], 4);

            // Nodding white cotton puff: dark bract calyx + 3 intersecting soft white silk tufts
            let nod = Vec3::new(ang.cos() * 0.022, 0.028, ang.sin() * 0.022);
            let puff_c = tip + nod * 0.55;
            cylinder_colored(out, tip - Vec3::Y * 0.006, tip + nod * 0.22, 0.007, 0.011, [0.20, 0.16, 0.11], [0.28, 0.23, 0.16], 5);
            ellipsoid_lowpoly(
                out,
                puff_c,
                Vec3::new(0.024, 0.028, 0.022),
                [0.74, 0.73, 0.68],
                [0.95, 0.94, 0.90],
            );
        }
    }
}

/// M14 PeatBogHummocks: organic low sphagnum-moss cushions scattered in damp hollows (replaces sharp square 10x10 tile).
fn build_bog_tile(out: &mut Vec<Vertex>, terrain: &Terrain) {
    let mut rng = Lcg(0x1414_77A1);
    for _ in 0..22 {
        let angle = rng.next_f32() * std::f32::consts::TAU;
        let dist = rng.next_f32().sqrt() * 8.5;
        let x = 23.5 + angle.cos() * dist;
        let z = -40.5 + angle.sin() * dist * 0.75;
        let gy = terrain.sample_height(x, z);
        let rx = rng.range(0.32, 0.78);
        let rz = rx * rng.range(0.75, 1.25);
        let ry = rng.range(0.06, 0.15);
        let t = rng.next_f32();
        let (lo, hi) = if t < 0.35 {
            (PEAT_DARK, MOSS_GREEN)
        } else if t < 0.75 {
            ([0.18, 0.25, 0.12], MOSS_GOLD)
        } else {
            ([0.24, 0.20, 0.11], [0.46, 0.36, 0.18])
        };
        ellipsoid_lowpoly(out, Vec3::new(x, gy + ry * 0.25, z), Vec3::new(rx, ry, rz), lo, hi);
    }
}

/// Entry point wired by `app.rs` (build_props).
pub fn build_models_m11_m20(terrain: &Terrain) -> Vec<Vertex> {
    let mut out = Vec::new();
    build_duckboard(&mut out, terrain);
    build_cotton_tufts(&mut out, terrain);
    build_bog_tile(&mut out, terrain);
    out
}
