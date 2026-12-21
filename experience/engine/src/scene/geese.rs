//! R2-W2 (m23): white-fronted goose (greater white-fronted goose) body refinement
//! plus a spread-out flock across the meadow.
//!
//! Owner: R2-W2 only. All sizes, colours and scatter ranges below are
//! **visual parameters** (geometry + vertex colour + baked AO), never measured
//! data. Real DEM elevations, lake shoreline and the 3104 track are untouched.
//!
//! Layout vs ref `01-Finland.png`:
//! - Near group: 5 medium birds on the foreground slope (mostly upright, not
//!   giant close-ups blocking the lens).
//! - Mid group: 10 birds split between the empty left and right meadows.
//! - Far group: 13 low-poly birds across the far meadow, a few near the barn.
//! - 3 dark chevrons flying high in the right sky.

use super::*;
use crate::render::Vertex;
use crate::terrain::Terrain;
use glam::Vec3;

// ---------------------------------------------------------------------------
// Visual palette (albedo; rendered with hemisphere ambient + sun ndotl).
// ---------------------------------------------------------------------------

/// Back / shoulder top grey-brown (darker, never near-white).
const BACK_TOP: [f32; 3] = [0.40, 0.38, 0.34];
/// Back flank / shaded side grey-brown.
const BACK_DARK: [f32; 3] = [0.26, 0.25, 0.23];
/// Belly / breast pale grey-white (lower sides only).
const BELLY: [f32; 3] = [0.62, 0.61, 0.57];
/// Folded wing: darker feather centre.
const WING_D: [f32; 3] = [0.30, 0.29, 0.27];
/// Folded wing: lighter feather centre.
const WING_T: [f32; 3] = [0.42, 0.40, 0.36];
/// Pale feather edge along the wing trailing edge.
const WING_EDGE: [f32; 3] = [0.55, 0.54, 0.50];
/// Neck / crown dark brown-black.
const NECK: [f32; 3] = [0.06, 0.06, 0.065];
const NECK_HI: [f32; 3] = [0.09, 0.09, 0.09];
/// Short thick bill, pink-orange.
const BILL: [f32; 3] = [0.80, 0.44, 0.21];
/// Legs / webbed feet orange-yellow.
const LEG: [f32; 3] = [0.62, 0.34, 0.12];
/// White forehead patch, cheek patch, rump and undertail coverts.
const WHITE: [f32; 3] = [0.86, 0.85, 0.80];
/// Black tail tip.
const TAIL: [f32; 3] = [0.13, 0.13, 0.12];
/// Baked contact shadow under the body.
const SHADOW: [f32; 3] = [0.18, 0.17, 0.15];

/// Pose of a standing bird.
#[derive(Clone, Copy)]
enum Pose {
    /// Head lowered to the grass, neck curved forward-down.
    Graze,
    /// Alert upright, neck near-vertical, head level.
    Upright,
    /// Walking: neck stretched forward, one leg ahead.
    Walk,
}

/// Mesh detail tier (driven by distance to camera).
#[derive(Clone, Copy, PartialEq)]
enum Detail {
    High,
    Mid,
    Far,
}

/// Draw one goose in local space: body faces +X, feet on local y = 0.
fn draw_goose(
    out: &mut Vec<Vertex>,
    x: f32,
    z: f32,
    yaw: f32,
    gy: f32,
    sc: f32,
    pose: Pose,
    detail: Detail,
    tint: f32,
) {
    let (sy, cy) = (yaw.sin(), yaw.cos());
    let rot = |lx: f32, ly: f32, lz: f32| {
        Vec3::new(
            x + (lx * cy - lz * sy) * sc,
            gy + ly * sc,
            z + (lx * sy + lz * cy) * sc,
        )
    };
    let col = |base: [f32; 3]| scale_col(base, tint);

    // ---- Neck / head local centreline (visual proportions) -----------------
    // Neck ≈ 0.40 m long; on the upright pose 55–65% of it stands above the
    // back. 3-segment smooth taper with a gentle S-curve, not a thick black
    // cylinder and not a swan neck.
    let (n0, n1, n2, head) = match pose {
        Pose::Upright => (
            (0.20f32, 0.46f32, 0.0f32),
            (0.22, 0.60, 0.0),
            (0.23, 0.74, 0.0),
            (0.24, 0.86, 0.0),
        ),
        Pose::Graze => (
            (0.20, 0.44, 0.0),
            (0.32, 0.37, 0.0),
            (0.42, 0.22, 0.0),
            (0.44, 0.12, 0.0),
        ),
        Pose::Walk => (
            (0.20, 0.45, 0.0),
            (0.30, 0.52, 0.0),
            (0.38, 0.56, 0.0),
            (0.42, 0.55, 0.0),
        ),
    };

    // ---- Body --------------------------------------------------------------
    let (rings_body, slices_body) = match detail {
        Detail::High => (9u32, 12u32),
        Detail::Mid => (7, 10),
        Detail::Far => (5, 8),
    };
    // Main spindle torso: long and flattened (not a round ball), pale belly
    // below, dark grey-brown back on top.
    ellipsoid_colored_n(
        out,
        rot(0.00, 0.33, 0.0),
        Vec3::new(0.36, 0.15, 0.14) * sc,
        col(BELLY),
        col(BACK_TOP),
        rings_body,
        slices_body,
    );

    if detail != Detail::Far {
        // Breast / shoulder coverts (smaller second volume over the front).
        let (rings_b, slices_b) = match detail {
            Detail::High => (7u32, 10u32),
            _ => (5, 8),
        };
        ellipsoid_colored_n(
            out,
            rot(0.19, 0.34, 0.0),
            Vec3::new(0.16, 0.13, 0.125) * sc,
            col(BELLY),
            col(BACK_DARK),
            rings_b,
            slices_b,
        );
        // White rump / uppertail coverts.
        ellipsoid_colored_n(
            out,
            rot(-0.30, 0.40, 0.0),
            Vec3::new(0.09, 0.05, 0.10) * sc,
            col(WHITE),
            col(WHITE),
            5,
            8,
        );
        // Undertail white block.
        ellipsoid_colored_n(
            out,
            rot(-0.25, 0.26, 0.0),
            Vec3::new(0.12, 0.08, 0.105) * sc,
            col(WHITE),
            col(WHITE),
            5,
            8,
        );
        // Black tail tip wedge.
        ellipsoid_colored_n(
            out,
            rot(-0.34, 0.34, 0.0),
            Vec3::new(0.11, 0.07, 0.115) * sc,
            col(TAIL),
            col(TAIL),
            5,
            8,
        );
        // Folded wings: flat dark grey-brown ellipsoids hugging each flank.
        let (rings_w, slices_w) = match detail {
            Detail::High => (7u32, 10u32),
            _ => (5, 8),
        };
        for side in [-1.0f32, 1.0] {
            ellipsoid_colored_n(
                out,
                rot(-0.05, 0.35, side * 0.125),
                Vec3::new(0.28, 0.085, 0.045) * sc,
                col(WING_D),
                col(WING_T),
                rings_w,
                slices_w,
            );
            // Pale feather edge along the trailing (rear) edge of the wing.
            ellipsoid_colored_n(
                out,
                rot(-0.24, 0.34, side * 0.125),
                Vec3::new(0.08, 0.055, 0.03) * sc,
                col(WING_EDGE),
                col(WING_EDGE),
                4,
                6,
            );
        }
        // Contact shadow disc.
        ellipsoid_lowpoly(
            out,
            rot(0.0, 0.015, 0.0),
            Vec3::new(0.30, 0.012, 0.14) * sc,
            col(SHADOW),
            col(SHADOW),
        );
    }

    // ---- Neck: smooth tapered segments ------------------------------------
    let seg = match detail {
        Detail::High => 8u32,
        Detail::Mid => 6,
        Detail::Far => 4,
    };
    let radii = [0.060f32, 0.050, 0.042];
    if detail == Detail::Far {
        // Far: two segments only.
        cylinder_colored(
            out,
            rot(n0.0, n0.1, n0.2),
            rot(n2.0, n2.1, n2.2),
            radii[0] * sc,
            radii[1] * sc,
            col(NECK),
            col(NECK_HI),
            seg,
        );
        cylinder_colored(
            out,
            rot(n2.0, n2.1, n2.2),
            rot(head.0, head.1, head.2),
            radii[1] * sc,
            radii[2] * sc,
            col(NECK),
            col(NECK_HI),
            seg,
        );
    } else {
        cylinder_colored(
            out,
            rot(n0.0, n0.1, n0.2),
            rot(n1.0, n1.1, n1.2),
            radii[0] * sc,
            radii[1] * sc,
            col(NECK),
            col(NECK_HI),
            seg,
        );
        cylinder_colored(
            out,
            rot(n1.0, n1.1, n1.2),
            rot(n2.0, n2.1, n2.2),
            radii[1] * sc,
            radii[2] * sc,
            col(NECK),
            col(NECK_HI),
            seg,
        );
        cylinder_colored(
            out,
            rot(n2.0, n2.1, n2.2),
            rot(head.0, head.1, head.2),
            radii[2] * sc,
            radii[2] * 0.92 * sc,
            col(NECK),
            col(NECK_HI),
            seg,
        );
    }

    // ---- Head: dark crown/nape --------------------------------------------
    let (rings_h, slices_h) = match detail {
        Detail::High => (7u32, 10u32),
        Detail::Mid => (5, 8),
        Detail::Far => (4, 6),
    };
    ellipsoid_colored_n(
        out,
        rot(head.0, head.1, head.2),
        Vec3::new(0.075, 0.062, 0.058) * sc,
        col(NECK),
        col(NECK_HI),
        rings_h,
        slices_h,
    );

    if detail != Detail::Far {
        // White forehead patch at the bill base (key white-fronted mark).
        ellipsoid_colored_n(
            out,
            rot(head.0 + 0.03, head.1 + 0.028, 0.0),
            Vec3::new(0.042, 0.028, 0.042) * sc,
            col(WHITE),
            col(WHITE),
            5,
            8,
        );
        // Small white cheek patches on both sides.
        for side in [-1.0f32, 1.0] {
            ellipsoid_colored_n(
                out,
                rot(head.0 + 0.005, head.1 - 0.012, side * 0.043),
                Vec3::new(0.038, 0.032, 0.022) * sc,
                col(WHITE),
                col(WHITE),
                5,
                6,
            );
        }
    }

    // ---- Short thick bill, pink-orange ------------------------------------
    let bill_dy = match pose {
        Pose::Graze => -0.015f32,
        _ => -0.005,
    };
    let bill_base = rot(head.0 + 0.05, head.1 + bill_dy, 0.0);
    let bill_tip = rot(head.0 + 0.115, head.1 + bill_dy - 0.015, 0.0);
    let bill_seg = match detail {
        Detail::High => 6u32,
        Detail::Mid => 5,
        Detail::Far => 4,
    };
    cylinder_colored(
        out,
        bill_base,
        bill_tip,
        0.028 * sc,
        0.012 * sc,
        col(BILL),
        col(BILL),
        bill_seg,
    );

    // ---- Legs: short orange, with webbed foot for high/mid detail ----------
    let leg_seg = match detail {
        Detail::High => 6u32,
        Detail::Mid => 5,
        Detail::Far => 4,
    };
    let feet: [(f32, f32); 2] = match pose {
        Pose::Walk => [(0.13, 0.07), (-0.10, -0.07)],
        _ => [(0.02, 0.07), (0.02, -0.07)],
    };
    for (fx, fz) in feet {
        let hip = rot(0.02, 0.24, fz);
        let foot = rot(fx, 0.02, fz);
        cylinder_colored(
            out,
            hip,
            foot,
            0.016 * sc,
            0.013 * sc,
            col(LEG),
            col(LEG),
            leg_seg,
        );
        if detail != Detail::Far {
            // Webbed foot: small flat quad under the ankle.
            let p0 = rot(fx - 0.03, 0.012, fz - 0.045);
            let p1 = rot(fx + 0.05, 0.012, fz - 0.045);
            let p2 = rot(fx + 0.05, 0.012, fz + 0.045);
            let p3 = rot(fx - 0.03, 0.012, fz + 0.045);
            let lc = scale_col(LEG, 0.85);
            face_col(out, p0, p1, p2, p3, lc, lc, lc, lc);
        }
    }
}

/// One flying bird: small dark body + spread V wings (ref 01: top-right sky).
fn draw_flyer(out: &mut Vec<Vertex>, c: Vec3, span: f32, tint: f32) {
    let dark = scale_col([0.10, 0.11, 0.12], tint);
    ellipsoid_lowpoly(
        out,
        c,
        Vec3::new(0.10, 0.05, 0.06),
        dark,
        dark,
    );
    for side in [-1.0f32, 1.0] {
        cylinder_colored(
            out,
            c,
            c + Vec3::new(side * span, 0.28, 0.15),
            0.05,
            0.02,
            dark,
            dark,
            4,
        );
    }
}

/// Main flock builder.
pub fn build_geese(terrain: &Terrain) -> Vec<Vertex> {
    let mut out = Vec::new();
    let mut rng = Lcg(0x6E23_CE55);

    // ---- Near group: 5 birds on the foreground grassy slope ----------------
    // z ≈ -9..-11.5, x ∈ [-2, +8], sc 0.92–1.00; 3 upright + 1 walk + 1 graze
    // so the slender black neck, small head, white forehead and orange bill
    // clear the grass tips. Kept off the mud-rut centreline band.
    let near: [(f32, f32, f32, f32, Pose, Detail); 5] = [
        (-1.6, -9.4, 0.60, 0.96, Pose::Upright, Detail::High),
        (0.8, -10.3, -0.30, 0.98, Pose::Upright, Detail::High),
        (3.4, -9.5, 0.15, 0.94, Pose::Upright, Detail::High),
        (5.8, -10.0, -0.70, 0.92, Pose::Walk, Detail::High),
        (7.4, -9.6, 0.90, 0.95, Pose::Graze, Detail::High),
    ];
    for (gx, gz, gyaw, gsc, pose, detail) in near {
        let gy = terrain.sample_height(gx, gz);
        let tint = rng.range(0.94, 1.06);
        draw_goose(&mut out, gx, gz, gyaw, gy, gsc, pose, detail, tint);
    }

    // ---- Avoidance helpers (do not collide with real-world extras) ---------
    let in_road = |x: f32, z: f32| {
        // Gravel road: centreline x ≈ 14 + (2 - z)/70 * 10, half-width 1.6.
        let xc = 14.0 + (2.0 - z) / 70.0 * 10.0;
        z > -68.0 && (x - xc).abs() < 2.3
    };
    let in_silage = |x: f32, z: f32| x > 8.0 && x < 30.0 && z < -22.0 && z > -50.0 && (x - 19.0).abs() < 4.0;
    let in_fence = |x: f32, z: f32| {
        if x < -28.0 || x > 6.0 || z > -18.0 || z < -28.0 {
            return false;
        }
        let z_line = -18.0 - (x + 28.0) * 10.0 / 34.0;
        (z - z_line).abs() < 1.0
    };
    let in_tower = |x: f32, z: f32| ((x + 34.0).powi(2) + (z + 52.0).powi(2)).sqrt() < 3.5;
    let blocked = |x: f32, z: f32| in_road(x, z) || in_silage(x, z) || in_fence(x, z) || in_tower(x, z);

    // ---- Mid group: 10 birds, split into the empty left meadow and the right
    // meadow, clear of the parallel-workflow equipment in the central band.
    // Fixed pose mix: 4 upright, 2 walk, 4 graze; sc 0.90–1.00.
    let mid_poses: [Pose; 10] = [
        Pose::Upright, Pose::Graze, Pose::Upright, Pose::Walk, Pose::Graze,
        Pose::Upright, Pose::Graze, Pose::Walk, Pose::Upright, Pose::Graze,
    ];
    let mut placed = 0u32;
    let mut attempts = 0u32;
    while placed < 10 && attempts < 120 {
        attempts += 1;
        // Alternate between left zone A and right zone B.
        let (x, z) = if placed % 3 != 2 {
            (rng.range(-18.0, 4.0), rng.range(-44.0, -30.0))
        } else {
            (rng.range(32.0, 40.0), rng.range(-44.0, -30.0))
        };
        if blocked(x, z) {
            continue;
        }
        let gy = terrain.sample_height(x, z);
        let yaw = rng.next_f32() * std::f32::consts::TAU;
        let sc = rng.range(0.90, 1.00);
        let tint = rng.range(0.92, 1.04);
        draw_goose(&mut out, x, z, yaw, gy, sc, mid_poses[placed as usize], Detail::Mid, tint);
        placed += 1;
    }

    // ---- Far group: 13 birds, far meadow, low-poly ------------------------
    // z ≈ -30..-56, x ∈ [-32, +40], sc 0.90. Low detail only; brightness is
    // pulled down and the torso stays long (shared body proportions).
    placed = 0;
    attempts = 0;
    while placed < 13 && attempts < 100 {
        attempts += 1;
        let x = rng.range(-32.0, 40.0);
        let z = rng.range(-56.0, -30.0);
        if blocked(x, z) {
            continue;
        }
        // Keep clear of the barn footprint (17, -62), roughly 6 m wide.
        if (x - 17.0).abs() < 3.5 && (z + 62.0).abs() < 4.0 {
            continue;
        }
        let gy = terrain.sample_height(x, z);
        let yaw = rng.next_f32() * std::f32::consts::TAU;
        let pose = if rng.next_f32() < 0.75 { Pose::Graze } else { Pose::Upright };
        let tint = rng.range(0.80, 0.90);
        draw_goose(&mut out, x, z, yaw, gy, 0.90, pose, Detail::Far, tint);
        placed += 1;
    }

    // ---- 3 flying birds high in the right sky (ref 01 top-right) ----------
    let gy_ref = terrain.sample_height(30.0, -80.0);
    let flyers = [
        (34.0, 26.0, -95.0, 0.90f32),
        (38.0, 27.5, -98.0, 1.00),
        (42.0, 29.0, -101.0, 1.05),
    ];
    for (fx, fy, fz, span) in flyers {
        draw_flyer(&mut out, Vec3::new(fx, gy_ref + fy, fz), span, rng.range(0.95, 1.05));
    }

    out
}
