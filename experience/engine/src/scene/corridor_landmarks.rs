//! V53: Corridor-wide procedural 3D landmarks & biome ecosystems (all 8 Afro-Palearctic biomes).
//!
//! Populates the outer flight corridor (`r = 135 m .. 2,500 m`) beyond the Finland
//! reference-photo core so real long-distance southward/northward flight crosses
//! unmistakable 3D architectural landmarks, coastal structures, and biome-native
//! forest/oasis/savanna canopies. Foliage vertices carry `aux = -1.0` to inherit
//! V49 living canopy wind sway, dappled crown light, and nocturnal moon/aurora bounce.

use glam::Vec3;

use crate::biome::{BiomeId, BiomeUniform};
use crate::render::Vertex;
use crate::scene::{
    cone_colored, cylinder_colored, ellipsoid_lowpoly, face_col, scale_col, Lcg, WATER_LEVEL_M,
};
use crate::spatial_physics::outer_mountain_lift;
use crate::terrain::Terrain;

fn sample_world_y(terrain: &Terrain, x: f32, z: f32, biome_fx: [f32; 4]) -> f32 {
    let base = terrain.sample_height(x, z);
    base + outer_mountain_lift(x, z, base, biome_fx)
}

fn mark_foliage_since(out: &mut [Vertex], start: usize) {
    for v in &mut out[start..] {
        v.aux = -1.0;
    }
}

fn push_box_rotated(
    out: &mut Vec<Vertex>,
    center_base: Vec3,
    hx: f32,
    hy: f32,
    hz: f32,
    yaw: f32,
    wall_col: [f32; 3],
    roof_col: [f32; 3],
) {
    let (s, c) = yaw.sin_cos();
    let xf = |lx: f32, ly: f32, lz: f32| {
        center_base + Vec3::new(lx * c - lz * s, ly, lx * s + lz * c)
    };
    let b0 = xf(-hx, 0.0, -hz);
    let b1 = xf(hx, 0.0, -hz);
    let b2 = xf(hx, 0.0, hz);
    let b3 = xf(-hx, 0.0, hz);
    let t0 = xf(-hx, hy, -hz);
    let t1 = xf(hx, hy, -hz);
    let t2 = xf(hx, hy, hz);
    let t3 = xf(-hx, hy, hz);
    let lo = scale_col(wall_col, 0.72);
    let hi = wall_col;
    face_col(out, b0, b1, t1, t0, lo, lo, hi, hi);
    face_col(out, b1, b2, t2, t1, lo, lo, hi, hi);
    face_col(out, b2, b3, t3, t2, lo, lo, hi, hi);
    face_col(out, b3, b0, t0, t3, lo, lo, hi, hi);
    face_col(out, t0, t1, t2, t3, roof_col, roof_col, roof_col, roof_col);
}

fn push_gable_house(
    out: &mut Vec<Vertex>,
    base: Vec3,
    hx: f32,
    wall_h: f32,
    hz: f32,
    ridge_h: f32,
    yaw: f32,
    wall_col: [f32; 3],
    roof_col: [f32; 3],
) {
    push_box_rotated(out, base, hx, wall_h, hz, yaw, wall_col, wall_col);
    let (s, c) = yaw.sin_cos();
    let xf = |lx: f32, ly: f32, lz: f32| base + Vec3::new(lx * c - lz * s, ly, lx * s + lz * c);
    let e_ov = 0.45;
    let e0 = xf(-hx - e_ov, wall_h - 0.15, -hz - e_ov);
    let e1 = xf(hx + e_ov, wall_h - 0.15, -hz - e_ov);
    let e2 = xf(hx + e_ov, wall_h - 0.15, hz + e_ov);
    let e3 = xf(-hx - e_ov, wall_h - 0.15, hz + e_ov);
    let r0 = xf(0.0, wall_h + ridge_h, -hz - e_ov);
    let r1 = xf(0.0, wall_h + ridge_h, hz + e_ov);
    let r_dark = scale_col(roof_col, 0.80);
    face_col(out, e0, r0, r1, e3, r_dark, roof_col, roof_col, r_dark);
    face_col(out, r0, e1, e2, r1, roof_col, r_dark, r_dark, roof_col);
    // Gable end triangles
    let g0 = xf(-hx, wall_h, -hz);
    let g1 = xf(hx, wall_h, -hz);
    let gt0 = xf(0.0, wall_h + ridge_h, -hz);
    let n_front = (g1 - g0).cross(gt0 - g0).normalize_or_zero();
    for p in [g0, g1, gt0] {
        out.push(Vertex::new(p.to_array(), n_front.to_array(), wall_col));
    }
    let g2 = xf(hx, wall_h, hz);
    let g3 = xf(-hx, wall_h, hz);
    let gt1 = xf(0.0, wall_h + ridge_h, hz);
    let n_back = (g3 - g2).cross(gt1 - g2).normalize_or_zero();
    for p in [g2, g3, gt1] {
        out.push(Vertex::new(p.to_array(), n_back.to_array(), wall_col));
    }
}

fn push_spruce(out: &mut Vec<Vertex>, base: Vec3, height: f32, radius: f32, needle_col: [f32; 3]) {
    let trunk_h = height * 0.28;
    cylinder_colored(
        out,
        base - Vec3::Y * 0.35,
        base + Vec3::Y * trunk_h,
        radius * 0.15,
        radius * 0.08,
        [0.18, 0.13, 0.09],
        [0.24, 0.17, 0.12],
        5,
    );
    let start = out.len();
    let tiers = 3;
    for t in 0..tiers {
        let f = t as f32 / tiers as f32;
        let y = base.y + trunk_h * 0.72 + f * height * 0.56;
        let r = radius * (1.0 - f * 0.56);
        let h = height * (0.42 - f * 0.06);
        let c_lo = scale_col(needle_col, 0.72 + f * 0.14);
        let c_hi = scale_col(needle_col, 1.05 + f * 0.12);
        cone_colored(out, Vec3::new(base.x, y, base.z), r, h, c_lo, c_hi, 6);
    }
    mark_foliage_since(out, start);
}

fn push_birch(out: &mut Vec<Vertex>, base: Vec3, height: f32, radius: f32, gold_autumn: bool) {
    cylinder_colored(
        out,
        base - Vec3::Y * 0.3,
        base + Vec3::Y * (height * 0.62),
        radius * 0.12,
        radius * 0.06,
        [0.64, 0.62, 0.58],
        [0.84, 0.82, 0.78],
        5,
    );
    let start = out.len();
    let (c_lo, c_hi) = if gold_autumn {
        ([0.46, 0.31, 0.09], [0.78, 0.56, 0.15])
    } else {
        ([0.16, 0.28, 0.12], [0.34, 0.48, 0.20])
    };
    ellipsoid_lowpoly(
        out,
        base + Vec3::Y * (height * 0.72),
        Vec3::new(radius, height * 0.32, radius * 0.92),
        c_lo,
        c_hi,
    );
    mark_foliage_since(out, start);
}

fn push_date_palm(out: &mut Vec<Vertex>, base: Vec3, height: f32, lean_dir: Vec3) {
    let segs = 4;
    let mut prev = base - Vec3::Y * 0.3;
    for s in 1..=segs {
        let f = s as f32 / segs as f32;
        let next = base + Vec3::Y * (height * f) + lean_dir * (height * 0.18 * f * f);
        cylinder_colored(
            out,
            prev,
            next,
            0.34 * (1.0 - f * 0.35),
            0.30 * (1.0 - f * 0.35),
            [0.32, 0.24, 0.16],
            [0.42, 0.33, 0.22],
            5,
        );
        prev = next;
    }
    let start = out.len();
    for i in 0..7 {
        let ang = i as f32 * std::f32::consts::TAU / 7.0;
        let dir = Vec3::new(ang.cos(), 0.22, ang.sin()).normalize();
        let mid = prev + dir * (height * 0.24) + Vec3::Y * 0.4;
        let tip = prev + dir * (height * 0.44) - Vec3::Y * 0.65;
        let side = Vec3::new(-ang.sin(), 0.0, ang.cos()) * (height * 0.075);
        face_col(
            out,
            prev - side * 0.4,
            prev + side * 0.4,
            mid + side,
            mid - side,
            [0.16, 0.30, 0.10],
            [0.16, 0.30, 0.10],
            [0.28, 0.44, 0.14],
            [0.28, 0.44, 0.14],
        );
        face_col(
            out,
            mid - side,
            mid + side,
            tip + side * 0.15,
            tip - side * 0.15,
            [0.28, 0.44, 0.14],
            [0.28, 0.44, 0.14],
            [0.34, 0.46, 0.16],
            [0.34, 0.46, 0.16],
        );
    }
    mark_foliage_since(out, start);
}

fn push_umbrella_acacia(out: &mut Vec<Vertex>, base: Vec3, height: f32, canopy_r: f32) {
    let fork = base + Vec3::Y * (height * 0.56);
    cylinder_colored(
        out,
        base - Vec3::Y * 0.3,
        fork,
        0.38,
        0.24,
        [0.22, 0.16, 0.11],
        [0.28, 0.21, 0.14],
        5,
    );
    for i in 0..3 {
        let a = i as f32 * std::f32::consts::TAU / 3.0 + 0.4;
        let tip = base + Vec3::new(a.cos() * canopy_r * 0.52, height * 0.84, a.sin() * canopy_r * 0.52);
        cylinder_colored(out, fork, tip, 0.18, 0.10, [0.26, 0.20, 0.13], [0.24, 0.19, 0.12], 4);
    }
    let start = out.len();
    ellipsoid_lowpoly(
        out,
        base + Vec3::Y * (height * 0.90),
        Vec3::new(canopy_r, height * 0.15, canopy_r * 0.88),
        [0.18, 0.24, 0.10],
        [0.34, 0.38, 0.16],
    );
    mark_foliage_since(out, start);
}

fn push_lighthouse(out: &mut Vec<Vertex>, base: Vec3, height: f32, striped_red: bool) {
    let bands = 4;
    for b in 0..bands {
        let f0 = b as f32 / bands as f32;
        let f1 = (b + 1) as f32 / bands as f32;
        let col = if striped_red && b % 2 == 1 {
            [0.72, 0.14, 0.11]
        } else {
            [0.88, 0.87, 0.83]
        };
        cylinder_colored(
            out,
            base + Vec3::Y * (height * f0),
            base + Vec3::Y * (height * f1),
            3.6 * (1.0 - f0 * 0.38),
            3.6 * (1.0 - f1 * 0.38),
            scale_col(col, 0.92),
            col,
            8,
        );
    }
    // Gallery deck + lantern dome
    let top = base + Vec3::Y * height;
    cylinder_colored(out, top, top + Vec3::Y * 0.9, 2.75, 2.75, [0.22, 0.24, 0.26], [0.28, 0.30, 0.32], 8);
    cylinder_colored(out, top + Vec3::Y * 0.9, top + Vec3::Y * 3.2, 1.85, 1.85, [0.95, 0.88, 0.62], [0.98, 0.92, 0.72], 8);
    cone_colored(out, top + Vec3::Y * 3.2, 2.15, 2.2, [0.22, 0.14, 0.12], [0.16, 0.10, 0.09], 8);
}

/// Build corridor-wide 3D landmarks & biome ecosystems (`r = 135..2450 m`) for `biome`.
pub fn build_corridor_landmarks(biome: BiomeId, terrain: &Terrain) -> Vec<Vertex> {
    let mut out = Vec::with_capacity(14_000);
    let bfx = BiomeUniform::for_biome(biome).biome_fx;
    let mut rng = Lcg((biome.index() as u32 + 1).wrapping_mul(0x51f1_5e7d) ^ 0x2026_0053);

    match biome {
        BiomeId::Finland => {
            // Corridor-wide Nordic spruce & autumn-birch groves outside the 140m reference core
            for _ in 0..170 {
                let r = rng.range(145.0, 1750.0);
                let ang = rng.range(0.0, std::f32::consts::TAU);
                let x = ang.cos() * r;
                let z = ang.sin() * r;
                let y = sample_world_y(terrain, x, z, bfx);
                if y < WATER_LEVEL_M + 0.65 || y > 260.0 { continue; }
                let h = rng.range(10.5, 22.0);
                if rng.next_f32() < 0.68 {
                    push_spruce(&mut out, Vec3::new(x, y, z), h, h * 0.27, [0.09, 0.19, 0.10]);
                } else {
                    push_birch(&mut out, Vec3::new(x, y, z), h * 0.92, h * 0.28, rng.next_f32() < 0.42);
                }
            }
            // Lakeside red Nordic timber boathouses + wooden jetties along distant shore benches
            for (x, z, yaw) in [(260.0f32, -310.0f32, 0.45f32), (-420.0, -540.0, 2.1), (590.0, 410.0, -1.1)] {
                let y = sample_world_y(terrain, x, z, bfx);
                if y >= WATER_LEVEL_M + 0.2 && y < 130.0 {
                    push_gable_house(&mut out, Vec3::new(x, y - 0.3, z), 5.2, 4.4, 7.6, 3.2, yaw, [0.56, 0.14, 0.10], [0.22, 0.21, 0.20]);
                    push_box_rotated(&mut out, Vec3::new(x + 9.0, y - 0.6, z + 3.0), 1.6, 1.0, 9.0, yaw, [0.34, 0.25, 0.17], [0.42, 0.32, 0.22]);
                }
            }
        }
        BiomeId::Tundra => {
            // Polar research station cluster on elevated stilts + weather mast
            for (x, z, yaw) in [(240.0f32, -260.0f32, 0.3f32), (262.0, -248.0, 0.3), (-520.0, -680.0, 1.4)] {
                let y = sample_world_y(terrain, x, z, bfx);
                if y >= WATER_LEVEL_M + 0.5 && y < 180.0 {
                    push_box_rotated(&mut out, Vec3::new(x, y + 1.2, z), 5.8, 3.8, 4.2, yaw, [0.76, 0.34, 0.12], [0.28, 0.32, 0.36]);
                    for sx in [-4.5f32, 4.5] {
                        for sz in [-3.0f32, 3.0] {
                            cylinder_colored(&mut out, Vec3::new(x + sx, y - 0.4, z + sz), Vec3::new(x + sx, y + 1.3, z + sz), 0.24, 0.24, [0.26, 0.28, 0.30], [0.34, 0.36, 0.38], 4);
                        }
                    }
                    cylinder_colored(&mut out, Vec3::new(x + 8.0, y, z), Vec3::new(x + 8.0, y + 16.0, z), 0.20, 0.08, [0.74, 0.76, 0.78], [0.82, 0.22, 0.18], 5);
                }
            }
            // Sculpted glacial pressure-ridge icebergs & tundra boulders across corridor
            for _ in 0..85 {
                let r = rng.range(140.0, 2100.0);
                let ang = rng.range(0.0, std::f32::consts::TAU);
                let x = ang.cos() * r;
                let z = ang.sin() * r;
                let y = sample_world_y(terrain, x, z, bfx);
                let h = rng.range(6.0, 24.0);
                let rad = rng.range(5.0, 16.0);
                if y <= WATER_LEVEL_M + 1.2 {
                    cone_colored(&mut out, Vec3::new(x, WATER_LEVEL_M - 0.8, z), rad, h, [0.46, 0.74, 0.88], [0.92, 0.96, 1.0], 5);
                } else if y < 220.0 {
                    cone_colored(&mut out, Vec3::new(x, y - 0.5, z), rad * 0.7, h * 0.55, [0.32, 0.36, 0.40], [0.80, 0.86, 0.92], 5);
                }
            }
        }
        BiomeId::Wadden => {
            // Iconic red-white striped North Sea coastal lighthouses on outer shoals
            for (x, z) in [(320.0f32, -480.0f32), (-780.0, 520.0)] {
                let y = sample_world_y(terrain, x, z, bfx).max(WATER_LEVEL_M - 0.2);
                push_lighthouse(&mut out, Vec3::new(x, y - 0.4, z), 26.0, true);
                push_gable_house(&mut out, Vec3::new(x + 9.5, y - 0.3, z + 3.0), 4.6, 3.8, 6.2, 2.8, 0.4, [0.76, 0.74, 0.70], [0.58, 0.20, 0.14]);
            }
            // Long rows of wooden tidal brushwood groynes (防波木桩堤) across mudflats
            for row in 0..9 {
                let z0 = -700.0 + row as f32 * 185.0;
                let x0 = -520.0 + (row % 3) as f32 * 390.0;
                for p in 0..14 {
                    let px = x0 + p as f32 * 11.5;
                    if px * px + z0 * z0 < 155.0 * 155.0 { continue; }
                    let py = sample_world_y(terrain, px, z0, bfx).max(WATER_LEVEL_M - 0.5);
                    cylinder_colored(&mut out, Vec3::new(px, py - 0.6, z0), Vec3::new(px, py + 2.4, z0), 0.28, 0.24, [0.22, 0.17, 0.12], [0.36, 0.29, 0.21], 4);
                }
            }
        }
        BiomeId::Alpine => {
            // Steep-roofed alpine timber chalets & stone refuge huts on valley benches
            for (x, z, yaw) in [(240.0f32, -380.0f32, 0.5f32), (-380.0, -640.0, -0.7), (640.0, -820.0, 1.1), (-560.0, 320.0, 2.2)] {
                let y = sample_world_y(terrain, x, z, bfx);
                if y > WATER_LEVEL_M + 1.0 && y < 380.0 {
                    push_gable_house(&mut out, Vec3::new(x, y - 0.5, z), 6.2, 5.0, 8.8, 4.2, yaw, [0.46, 0.31, 0.19], [0.36, 0.34, 0.33]);
                }
            }
            // Dense narrow-spire alpine larch & spruce stands climbing foothills
            for _ in 0..190 {
                let r = rng.range(135.0, 1950.0);
                let ang = rng.range(0.0, std::f32::consts::TAU);
                let x = ang.cos() * r;
                let z = ang.sin() * r;
                let y = sample_world_y(terrain, x, z, bfx);
                if y < WATER_LEVEL_M + 1.0 || y > 340.0 { continue; }
                let h = rng.range(12.0, 25.0);
                let larch = rng.next_f32() < 0.28;
                let col = if larch { [0.58, 0.40, 0.11] } else { [0.08, 0.18, 0.11] };
                push_spruce(&mut out, Vec3::new(x, y, z), h, h * 0.21, col);
            }
        }
        BiomeId::Adriatic => {
            // Mediterranean stone coastal watchtower & terracotta-roof village cluster
            for (x, z) in [(310.0f32, -410.0f32), (-620.0, -490.0)] {
                let y = sample_world_y(terrain, x, z, bfx).max(WATER_LEVEL_M + 0.5);
                push_lighthouse(&mut out, Vec3::new(x, y - 0.4, z), 21.0, false);
                for (dx, dz, yaw) in [(11.0f32, 4.0f32, 0.2f32), (-10.0, 8.0, -0.5), (5.0, -12.0, 1.3)] {
                    let hy = sample_world_y(terrain, x + dx, z + dz, bfx).max(WATER_LEVEL_M + 0.4);
                    push_gable_house(&mut out, Vec3::new(x + dx, hy - 0.4, z + dz), 4.8, 4.6, 5.8, 2.2, yaw, [0.84, 0.80, 0.72], [0.68, 0.28, 0.16]);
                }
            }
            // Slender Italian cypresses & umbrella coastal pines
            for _ in 0..145 {
                let r = rng.range(135.0, 1850.0);
                let ang = rng.range(0.0, std::f32::consts::TAU);
                let x = ang.cos() * r;
                let z = ang.sin() * r;
                let y = sample_world_y(terrain, x, z, bfx);
                if y < WATER_LEVEL_M + 0.8 || y > 260.0 { continue; }
                let h = rng.range(11.0, 21.0);
                if rng.next_f32() < 0.58 {
                    push_spruce(&mut out, Vec3::new(x, y, z), h, h * 0.14, [0.10, 0.20, 0.10]);
                } else {
                    push_umbrella_acacia(&mut out, Vec3::new(x, y, z), h * 0.85, h * 0.36);
                }
            }
        }
        BiomeId::Levant => {
            // Flat-roofed ochre limestone hillside villages & stone terrace walls
            for (cx, cz) in [(280.0f32, -360.0f32), (-540.0, -580.0), (520.0, 480.0)] {
                let base_y = sample_world_y(terrain, cx, cz, bfx);
                if base_y < WATER_LEVEL_M + 1.0 || base_y > 320.0 { continue; }
                for (dx, dz, w, h, yaw) in [(0.0f32, 0.0f32, 5.5f32, 5.2f32, 0.2f32), (11.5, 4.0, 4.5, 4.2, 0.3), (-9.0, 7.0, 6.2, 6.4, -0.15)] {
                    let hy = sample_world_y(terrain, cx + dx, cz + dz, bfx);
                    push_box_rotated(&mut out, Vec3::new(cx + dx, hy - 0.5, cz + dz), w, h, w * 0.85, yaw, [0.76, 0.67, 0.52], [0.68, 0.60, 0.46]);
                }
            }
            // Gnarled olive & Lebanon cedar groves along dry limestone ridges
            for _ in 0..125 {
                let r = rng.range(140.0, 1850.0);
                let ang = rng.range(0.0, std::f32::consts::TAU);
                let x = ang.cos() * r;
                let z = ang.sin() * r;
                let y = sample_world_y(terrain, x, z, bfx);
                if y < WATER_LEVEL_M + 1.0 || y > 290.0 { continue; }
                let h = rng.range(7.5, 15.0);
                push_umbrella_acacia(&mut out, Vec3::new(x, y, z), h, h * 0.42);
            }
        }
        BiomeId::Egypt => {
            // Monumental sandstone temple pylons & obelisk ruins on desert bluffs
            for (x, z, yaw) in [(320.0f32, -460.0f32, 0.25f32), (-640.0, 380.0, -0.4)] {
                let y = sample_world_y(terrain, x, z, bfx).max(WATER_LEVEL_M + 1.0);
                push_box_rotated(&mut out, Vec3::new(x - 8.0, y - 0.5, z), 5.2, 16.0, 3.2, yaw, [0.76, 0.62, 0.42], [0.82, 0.68, 0.48]);
                push_box_rotated(&mut out, Vec3::new(x + 8.0, y - 0.5, z), 5.2, 16.0, 3.2, yaw, [0.76, 0.62, 0.42], [0.82, 0.68, 0.48]);
                // Twin sandstone obelisk
                cylinder_colored(&mut out, Vec3::new(x + 18.0, y - 0.4, z + 6.0), Vec3::new(x + 18.0, y + 22.0, z + 6.0), 1.6, 0.9, [0.74, 0.58, 0.38], [0.84, 0.70, 0.50], 4);
                cone_colored(&mut out, Vec3::new(x + 18.0, y + 22.0, z + 6.0), 0.92, 2.4, [0.84, 0.70, 0.50], [0.94, 0.80, 0.54], 4);
            }
            // Date-palm oasis groves lining the Nile/wetland corridor
            for _ in 0..135 {
                let r = rng.range(135.0, 1750.0);
                let ang = rng.range(0.0, std::f32::consts::TAU);
                let x = ang.cos() * r;
                let z = ang.sin() * r;
                let y = sample_world_y(terrain, x, z, bfx);
                if y < WATER_LEVEL_M + 0.3 || y > 135.0 { continue; }
                let h = rng.range(11.0, 20.0);
                let lean = Vec3::new(rng.range(-1.0, 1.0), 0.0, rng.range(-1.0, 1.0)).normalize_or_zero();
                push_date_palm(&mut out, Vec3::new(x, y, z), h, lean);
            }
        }
        BiomeId::Sahel => {
            // Iconic flat-topped umbrella acacias & red-clay termite mounds across savanna
            for _ in 0..130 {
                let r = rng.range(135.0, 1900.0);
                let ang = rng.range(0.0, std::f32::consts::TAU);
                let x = ang.cos() * r;
                let z = ang.sin() * r;
                let y = sample_world_y(terrain, x, z, bfx);
                if y < WATER_LEVEL_M + 0.5 || y > 210.0 { continue; }
                if rng.next_f32() < 0.72 {
                    let h = rng.range(8.5, 16.5);
                    push_umbrella_acacia(&mut out, Vec3::new(x, y, z), h, h * 0.62);
                } else {
                    // Sculptural terracotta termite mound spire
                    let mh = rng.range(4.2, 9.5);
                    cone_colored(&mut out, Vec3::new(x, y - 0.3, z), mh * 0.42, mh, [0.56, 0.28, 0.14], [0.68, 0.36, 0.18], 6);
                }
            }
            // Round savanna thatched huts clustered near seasonal waterholes
            for (cx, cz) in [(250.0f32, -320.0f32), (-460.0, 410.0)] {
                let y = sample_world_y(terrain, cx, cz, bfx);
                if y < WATER_LEVEL_M + 0.6 || y > 160.0 { continue; }
                for (dx, dz) in [(0.0f32, 0.0f32), (10.5, 5.5), (-8.5, 8.0)] {
                    let hy = sample_world_y(terrain, cx + dx, cz + dz, bfx);
                    cylinder_colored(&mut out, Vec3::new(cx + dx, hy - 0.3, cz + dz), Vec3::new(cx + dx, hy + 3.2, cz + dz), 3.4, 3.3, [0.62, 0.44, 0.28], [0.68, 0.50, 0.34], 7);
                    cone_colored(&mut out, Vec3::new(cx + dx, hy + 3.1, cz + dz), 4.1, 3.0, [0.54, 0.44, 0.24], [0.46, 0.36, 0.18], 7);
                }
            }
        }
    }

    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::terrain::{HeightGrid, TileBounds};

    #[test]
    fn all_eight_biomes_generate_finite_corridor_landmarks_outside_spawn_pad() {
        let bounds = TileBounds { min_x: -4563.13, max_x: 4563.13, min_z: -4563.13, max_z: 4563.13 };
        let grid = HeightGrid::new(9, vec![86.0; 81]).unwrap();
        let terrain = Terrain::from_height_grid(bounds, grid).unwrap();
        for b in BiomeId::flyway_north_to_south() {
            let verts = build_corridor_landmarks(b, &terrain);
            assert!(verts.len() > 600, "biome {:?} should generate rich 3D corridor landmarks", b);
            let mut max_r = 0.0f32;
            for v in &verts {
                assert!(v.position.iter().all(|c| c.is_finite()), "non-finite vertex in {:?}", b);
                let r = (v.position[0] * v.position[0] + v.position[2] * v.position[2]).sqrt();
                assert!(r > 95.0, "corridor landmark in {:?} intruded into spawn pad (r={r})", b);
                max_r = max_r.max(r);
            }
            assert!(max_r > 400.0, "biome {:?} landmarks must span the outer flight corridor (max_r={max_r})", b);
        }
    }
}
