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

/// M20 DuckboardTrail: short plank walkway crossing the ditch on the right.
fn build_duckboard(out: &mut Vec<Vertex>, terrain: &Terrain) {
    let a = Vec3::new(6.5, 0.0, -4.5);
    let b = Vec3::new(11.5, 0.0, -8.0);
    let path = b - a;
    let yaw = path.x.atan2(path.z); // path angle around Y
    let n_planks = 14u32;
    for k in 0..n_planks {
        let t = k as f32 / (n_planks - 1) as f32;
        let cx = a.x + path.x * t;
        let cz = a.z + path.z * t;
        let gy = terrain.sample_height(cx, cz);
        let col = if k % 3 == 0 { DECK_WORN } else { DECK_GREY };
        push_box(
            out,
            Vec3::new(cx, gy + 0.16, cz),
            Vec3::new(0.55, 1.02, 0.07),
            yaw,
            col,
        );
    }
    // two longitudinal runners under the planks
    let mid = (a + b) / 2.0;
    let len = path.length();
    for side in [-0.36f32, 0.36] {
        let offset = Vec3::new(-path.z, 0.0, path.x).normalize() * side;
        push_box(
            out,
            Vec3::new(mid.x + offset.x, terrain.sample_height(mid.x + offset.x, mid.z + offset.z) + 0.07,
                      mid.z + offset.z),
            Vec3::new(len, 0.12, 0.10),
            yaw,
            TIMBER_WET,
        );
    }
}

/// M15 CottonGrassTuft: small white-cotton grass tufts along the ditch banks.
fn build_cotton_tufts(out: &mut Vec<Vertex>, terrain: &Terrain) {
    let mut rng = Lcg(0x1515_0002);
    for _ in 0..10 {
        let x = -10.0 + rng.next_f32() * 22.0;
        let z = -7.0 - rng.next_f32() * 7.0;
        let gy = terrain.sample_height(x, z);
        // ground skirt
        ellipsoid_lowpoly(
            out,
            Vec3::new(x, gy + 0.02, z),
            Vec3::new(0.11, 0.09, 0.05),
            GRASS_OLIVE,
            GRASS_MID,
        );
        // blades + cotton heads
        for _ in 0..4 {
            let ang = rng.next_f32() * std::f32::consts::TAU;
            let rad = rng.range(0.02, 0.09);
            let bx = x + ang.cos() * rad;
            let bz = z + ang.sin() * rad;
            let h = rng.range(0.35, 0.62);
            let lean = rng.range(0.02, 0.10);
            let tx = bx + ang.cos() * lean;
            let tz = bz + ang.sin() * lean;
            let base = Vec3::new(bx, gy, bz);
            let tip = Vec3::new(tx, gy + h, tz);
            let side = Vec3::new(-ang.sin(), 0.0, ang.cos()) * 0.02;
            push_tri(out, base - side, base + side, tip, Vec3::Y, REED_GREEN);
            // cotton head: small tapered cone
            cylinder_colored(
                out,
                tip,
                tip + Vec3::new(0.0, 0.07, 0.0),
                0.04,
                0.005,
                COTTON_WHITE,
                COTTON_WHITE,
                5,
            );
        }
    }
}

/// M14 PeatBogTile: low mottled peat/moss patch on the right-rear meadow edge.
fn build_bog_tile(out: &mut Vec<Vertex>, terrain: &Terrain) {
    let cx = 24.0;
    let cz = -42.0;
    let half = 7.0;
    let n = 10;
    let mut heights = [[0.0f32; 11]; 11];
    for i in 0..=n {
        for j in 0..=n {
            let x = cx - half + 2.0 * half * i as f32 / n as f32;
            let z = cz - half + 2.0 * half * j as f32 / n as f32;
            let gy = terrain.sample_height(x, z);
            heights[i][j] = gy + 0.05 + 0.18 * n2(x, z, 14);
        }
    }
    for i in 0..n {
        for j in 0..n {
            let x0 = cx - half + 2.0 * half * i as f32 / n as f32;
            let x1 = cx - half + 2.0 * half * (i + 1) as f32 / n as f32;
            let z0 = cz - half + 2.0 * half * j as f32 / n as f32;
            let z1 = cz - half + 2.0 * half * (j + 1) as f32 / n as f32;
            let t = n2(x0, z0, 15);
            let col = if t < 0.25 { PEAT_DARK } else if t < 0.55 { MOSS_GREEN }
                else if t < 0.8 { GRASS_OLIVE } else { MOSS_GOLD };
            let p0 = Vec3::new(x0, heights[i][j], z0);
            let p1 = Vec3::new(x1, heights[i + 1][j], z0);
            let p2 = Vec3::new(x1, heights[i + 1][j + 1], z1);
            let p3 = Vec3::new(x0, heights[i][j + 1], z1);
            push_top_quad(out, p0, p1, p2, p3, col, col, col, col);
        }
    }
}

/// Entry point wired by `app.rs` (build_props).
pub fn build_models_m11_m20(terrain: &Terrain) -> Vec<Vertex> {
    let mut out = Vec::new();
    // M17 foreground ditch (banks + water), M18 mid-ground rut road,
    // M20 right-side duckboard, M15 cotton-grass tufts, M14 bog tile.
    build_ditch(&mut out, terrain);
    build_rut_road(&mut out, terrain);
    build_duckboard(&mut out, terrain);
    build_cotton_tufts(&mut out, terrain);
    build_bog_tile(&mut out, terrain);
    out
}
