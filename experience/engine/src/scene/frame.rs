//! R2-W5 (m23): left hide frame — weathered wood-grain door planks, peeled
//! red-ochre edge strip, grey door stile, right red-weathered column, bottom
//! sill log, wooden table with stainless thermos and olive notebook, spotting
//! scope on tripod.
//!
//! All geometry dimensions, colours and AO amounts are VISUAL PARAMETERS
//! (geometry + vertex colour + baked AO); real DEM elevations, the lake shoreline
//! and the 3104 track are never touched by this module. Deterministic: fixed LCG
//! seed, no global mutable state.

use super::*;
use glam::Vec3;

const TAU: f32 = std::f32::consts::TAU;

// ---------------------------------------------------------------------------
// Palette (visual parameters, linear-ish albedo)
// ---------------------------------------------------------------------------

/// Weathered grey-brown old door wood (darkened per m23 review).
const WOOD_GREY: [f32; 3] = [0.33, 0.28, 0.23];
/// Darker shadowed edge / gap wood.
const WOOD_GREY_DARK: [f32; 3] = [0.24, 0.20, 0.16];
/// Red-ochre weathered paint on the right column.
const WOOD_RED: [f32; 3] = [0.50, 0.14, 0.09];
/// Door-edge peeled red (slightly brighter than column red).
const DOOR_RED: [f32; 3] = [0.52, 0.15, 0.10];
/// Exposed grey wood where paint has peeled (darkened per review).
const WOOD_PEEL: [f32; 3] = [0.34, 0.29, 0.24];
/// Rusty iron (latch, ring, hinge).
const IRON_RUST: [f32; 3] = [0.30, 0.18, 0.11];
/// Dark iron (hinge pin, scope mount).
const IRON_DARK: [f32; 3] = [0.12, 0.10, 0.09];
/// Warm brown tabletop wood (lifted per review).
const TABLE_WOOD: [f32; 3] = [0.60, 0.46, 0.30];
/// Olive green cloth notebook cover.
const NOTE_OLIVE: [f32; 3] = [0.30, 0.38, 0.20];
/// Exposed beige page edges.
const NOTE_PAGE: [f32; 3] = [0.76, 0.72, 0.60];
/// Scope tube olive-green / grey-green (lifted ~10% per review).
const SCOPE_GREEN: [f32; 3] = [0.20, 0.25, 0.19];
const SCOPE_GREEN_HI: [f32; 3] = [0.26, 0.32, 0.23];
/// Tripod leg black.
const LEG_BLACK: [f32; 3] = [0.055, 0.06, 0.065];

// ---------------------------------------------------------------------------
// Local private helpers (not exported; shared helpers live in mod.rs)
// ---------------------------------------------------------------------------

/// Axis-aligned quad facing +Z (door / strip / stile / crack faces).
fn quad_z(
    out: &mut Vec<Vertex>,
    x0: f32,
    x1: f32,
    y0: f32,
    y1: f32,
    z: f32,
    c: [f32; 3],
) {
    face_col(
        out,
        Vec3::new(x0, y0, z),
        Vec3::new(x1, y0, z),
        Vec3::new(x1, y1, z),
        Vec3::new(x0, y1, z),
        c,
        c,
        c,
        c,
    );
}

/// Rotate a local (lx, ly, lz) offset around Y by yaw, around centre `c`.
fn rot_pt(c: Vec3, lx: f32, ly: f32, lz: f32, yaw: f32) -> Vec3 {
    let (s, co) = (yaw.sin(), yaw.cos());
    Vec3::new(c.x + lx * co - lz * s, c.y + ly, c.z + lx * s + lz * co)
}

/// Cylinder whose per-segment colour is produced by a closure over the segment
/// angle (used for the thermos vertical metal highlight stripes).
fn cyl_striped(
    out: &mut Vec<Vertex>,
    a: Vec3,
    b: Vec3,
    r_a: f32,
    r_b: f32,
    segments: u32,
    mut col: impl FnMut(f32, f32) -> [f32; 3],
) {
    let axis = (b - a).normalize_or_zero();
    let mut u = axis.cross(Vec3::Y).normalize_or_zero();
    if u.length_squared() < 0.1 {
        u = axis.cross(Vec3::X).normalize_or_zero();
    }
    let v = axis.cross(u).normalize_or_zero();
    for i in 0..segments {
        let t0 = i as f32 / segments as f32 * TAU;
        let t1 = (i + 1) as f32 / segments as f32 * TAU;
        let d0 = u * t0.cos() + v * t0.sin();
        let d1 = u * t1.cos() + v * t1.sin();
        let p0 = a + d0 * r_a;
        let p1 = a + d1 * r_a;
        let q0 = b + d0 * r_b;
        let q1 = b + d1 * r_b;
        let c0 = col(t0, 0.0);
        let c1 = col(t1, 1.0);
        out.push(Vertex::new(p0.to_array(), d0.to_array(), c0));
        out.push(Vertex::new(q0.to_array(), d0.to_array(), c1));
        out.push(Vertex::new(q1.to_array(), d1.to_array(), c1));
        out.push(Vertex::new(p0.to_array(), d0.to_array(), c0));
        out.push(Vertex::new(q1.to_array(), d1.to_array(), c1));
        out.push(Vertex::new(p1.to_array(), d1.to_array(), c0));
    }
}

// ---------------------------------------------------------------------------
// Main builder
// ---------------------------------------------------------------------------

/// Observation hide foreground (ref 01-Finland.png): frame timbers, sill log,
/// table + thermos + notebook, spotting scope on tripod.
pub fn build_observation_post(terrain: &Terrain) -> Vec<Vertex> {
    let mut out = Vec::new();
    // Ground datum at the hide (visual parameter; real DEM sample, never edited).
    let gy = terrain.sample_height(0.0, 0.5);
    let mut rng = Lcg(0xF00D_23A5);

    // 独立地板：带木板接缝暗槽与两侧门框墙根接触阴影（AO），消除平面贴图感。
    for i in 0..16 {
        let z = 0.79 + i as f32 * 0.25;
        let y = gy + 0.085;
        let c_mid = scale_col(WOOD_GREY, 0.42 + 0.07 * (i as f32 * 31.3).sin());
        let c_edge = scale_col(c_mid, 0.62);
        face_col(&mut out, Vec3::new(-2.8, y, z), Vec3::new(-2.8, y, z + 0.238),
            Vec3::new(-1.5, y, z + 0.238), Vec3::new(-1.5, y, z), c_edge, c_edge, c_mid, c_mid);
        face_col(&mut out, Vec3::new(-1.5, y, z), Vec3::new(-1.5, y, z + 0.238),
            Vec3::new(1.5, y, z + 0.238), Vec3::new(1.5, y, z), c_mid, c_mid, c_mid, c_mid);
        face_col(&mut out, Vec3::new(1.5, y, z), Vec3::new(1.5, y, z + 0.238),
            Vec3::new(2.7, y, z + 0.238), Vec3::new(2.7, y, z), c_mid, c_mid, c_edge, c_edge);
        // Dark bevel groove between floor planks
        let cg = [0.07, 0.06, 0.05];
        face_col(&mut out, Vec3::new(-2.8, y - 0.002, z + 0.238), Vec3::new(-2.8, y - 0.002, z + 0.250),
            Vec3::new(2.7, y - 0.002, z + 0.250), Vec3::new(2.7, y - 0.002, z + 0.238), cg, cg, cg, cg);
    }
    build_left_door(&mut out, gy, &mut rng);
    build_right_column(&mut out, gy, &mut rng);
    build_sill_log(&mut out, gy, &mut rng);
    build_table(&mut out, gy, &mut rng);
    build_thermos(&mut out, gy);
    build_notebook(&mut out, gy);
    build_tripod_scope(&mut out, gy);

    out
}

// ---------------------------------------------------------------------------
// 1) Left weathered door planks + peeled red edge + grey stile + rusty latch
// ---------------------------------------------------------------------------

fn build_left_door(out: &mut Vec<Vertex>, gy: f32, rng: &mut Lcg) {
    let door_z = 0.62;
    let bot = gy - 0.35;
    let top = gy + 2.90;

    // Five vertical wide planks, slightly staggered in height (visual param).
    let plank_w: [f32; 5] = [0.162, 0.154, 0.166, 0.158, 0.160];
    let mut px = -2.86;

    for &w in &plank_w {
        let plank_top = top + rng.range(-0.02, 0.02);
        let base = scale_col(WOOD_GREY, rng.range(0.92, 1.08));
        let c_bot = ao_at(base, bot, bot, plank_top);

        // Front face; bottom 0.3 m baked wet-dark gradient.
        face_col(
            out,
            Vec3::new(px, bot, door_z),
            Vec3::new(px + w, bot, door_z),
            Vec3::new(px + w, plank_top, door_z),
            Vec3::new(px, plank_top, door_z),
            c_bot,
            c_bot,
            base,
            base,
        );

        // Shadow gap strip along the right edge of each plank.
        quad_z(out, px + w - 0.005, px + w, bot, plank_top, door_z + 0.001, WOOD_GREY_DARK);

        // Vertical grain strips: pale weathering and dark grooves alternating.
        let n_strip = 4 + (rng.next_f32() * 3.0) as u32;
        for _ in 0..n_strip {
            let sw = rng.range(0.012, 0.030);
            let sx = px + rng.range(0.02, (w - 0.02 - sw).max(0.02));
            let sl = rng.range(0.40, 1.20);
            let sy = rng.range(bot + 0.15, (plank_top - 0.15 - sl).max(bot + 0.2));
            let light = rng.next_f32() > 0.5;
            let c = if light {
                scale_col(base, rng.range(1.05, 1.15))
            } else {
                scale_col(base, rng.range(0.82, 0.92))
            };
            quad_z(out, sx, sx + sw, sy, sy + sl, door_z + 0.004, c);
        }

        // Knots: dark elliptical centre with a slightly lighter ring.
        let n_knot = 1 + (rng.next_f32() > 0.60) as u32;
        for _ in 0..n_knot {
            let kx = px + rng.range(0.04, (w - 0.04).max(0.05));
            let ky = rng.range(bot + 0.40, plank_top - 0.40);
            let kr = rng.range(0.020, 0.032);
            quad_z(
                out,
                kx - kr,
                kx + kr,
                ky - kr * 0.7,
                ky + kr * 0.7,
                door_z + 0.005,
                scale_col(base, 0.95),
            );
            quad_z(
                out,
                kx - kr * 0.6,
                kx + kr * 0.6,
                ky - kr * 0.45,
                ky + kr * 0.45,
                door_z + 0.006,
                [0.25, 0.20, 0.15],
            );
        }

        // Dry cracks: thin vertical / slightly slanted dark lines.
        for _ in 0..2 {
            let cx = px + rng.range(0.02, (w - 0.12).max(0.03));
            let cy = rng.range(bot + 0.30, plank_top - 0.30);
            let cl = rng.range(0.08, 0.18);
            quad_z(out, cx, cx + 0.004, cy, cy + cl, door_z + 0.005, [0.22, 0.18, 0.14]);
        }

        px += w + 0.006;
    }

    // Peeled red-ochre edge strip: stacked short bands alternating red paint
    // and exposed grey wood, with irregular horizontal offsets.
    let rx0 = -2.035;
    let rx1 = -1.955;
    let bands = 16;
    let band_h = (top - bot) / bands as f32;
    for i in 0..bands {
        let y0 = bot + i as f32 * band_h;
        let y1 = y0 + band_h - 0.008;
        let peeled = rng.next_f32() < 0.30;
        let c = if peeled {
            WOOD_PEEL
        } else {
            scale_col(DOOR_RED, rng.range(0.92, 1.06))
        };
        let off = rng.range(-0.006, 0.006);
        quad_z(out, rx0 + off, rx1 + off, y0, y1, door_z + 0.006, c);
    }

    // Weathered grey-brown door stile beside the red strip.
    let sx0 = -1.935;
    let sx1 = -1.860;
    let stile_base = scale_col([0.42, 0.36, 0.28], rng.range(0.92, 1.08));
    let stile_bot = ao_at(stile_base, bot, bot, top);
    face_col(
        out,
        Vec3::new(sx0, bot, door_z - 0.02),
        Vec3::new(sx1, bot, door_z - 0.02),
        Vec3::new(sx1, top, door_z - 0.02),
        Vec3::new(sx0, top, door_z - 0.02),
        stile_bot,
        stile_bot,
        stile_base,
        stile_base,
    );
    for _ in 0..3 {
        let sw = rng.range(0.014, 0.028);
        let sx = sx0 + rng.range(0.01, (sx1 - sx0 - 0.01 - sw).max(0.01));
        quad_z(
            out,
            sx,
            sx + sw,
            bot + 0.10,
            top - 0.10,
            door_z - 0.016,
            scale_col(stile_base, rng.range(0.78, 1.12)),
        );
    }

    // Rusty latch on the right portion of the door (ref: height ~30-40% of
    // frame). Backplate + hanging ring + mounting nose + screw heads.
    let lx = -2.14;
    let ly = gy + 1.30;
    let lz = door_z + 0.012;
    let plate_w = 0.14;
    let plate_h = 0.28;
    // Front plate face.
    quad_z(
        out,
        lx - plate_w / 2.0,
        lx + plate_w / 2.0,
        ly - plate_h / 2.0,
        ly + plate_h / 2.0,
        lz + 0.025,
        IRON_RUST,
    );
    // Plate side edges (darker rust).
    quad_z(
        out,
        lx - plate_w / 2.0,
        lx - plate_w / 2.0 + 0.005,
        ly - plate_h / 2.0,
        ly + plate_h / 2.0,
        lz + 0.012,
        scale_col(IRON_RUST, 0.75),
    );
    quad_z(
        out,
        lx + plate_w / 2.0 - 0.005,
        lx + plate_w / 2.0,
        ly - plate_h / 2.0,
        ly + plate_h / 2.0,
        lz + 0.012,
        scale_col(IRON_RUST, 0.75),
    );

    // Hanging ring: 8 short cylinders around a circle lying in the door plane.
    let ring_c = Vec3::new(lx, ly - 0.03, lz + 0.035);
    let ring_r = 0.070;
    let tube = 0.012;
    for k in 0..8 {
        let a0 = k as f32 / 8.0 * TAU;
        let a1 = (k + 1) as f32 / 8.0 * TAU;
        let p0 = ring_c + Vec3::new(a0.cos() * ring_r, a0.sin() * ring_r, 0.0);
        let p1 = ring_c + Vec3::new(a1.cos() * ring_r, a1.sin() * ring_r, 0.0);
        cylinder_colored(
            out,
            p0,
            p1,
            tube,
            tube,
            IRON_RUST,
            scale_col(IRON_RUST, 0.80),
            5,
        );
    }
    // Mounting nose between plate and ring top.
    cylinder_colored(
        out,
        Vec3::new(lx, ly + 0.05, lz + 0.02),
        Vec3::new(lx, ly + 0.02, lz + 0.055),
        0.016,
        0.016,
        IRON_RUST,
        scale_col(IRON_RUST, 0.85),
        6,
    );
    // Screw heads on the plate corners.
    for (sx, sy) in [(lx - 0.05, ly + 0.10), (lx + 0.05, ly - 0.10)] {
        cylinder_colored(
            out,
            Vec3::new(sx, sy, lz + 0.025),
            Vec3::new(sx, sy, lz + 0.038),
            0.012,
            0.012,
            [0.14, 0.12, 0.11],
            [0.18, 0.15, 0.13],
            6,
        );
    }
}

// ---------------------------------------------------------------------------
// 2) Right red-weathered column (ref: far-right frame edge)
// ---------------------------------------------------------------------------

fn build_right_column(out: &mut Vec<Vertex>, gy: f32, rng: &mut Lcg) {
    let bot = gy - 0.35;
    let top = gy + 2.90;
    let z_front = 0.66;
    let z_back = 0.58;

    let col_x: [f32; 2] = [2.46, 2.625];
    for &cx in &col_x {
        let w = 0.155;
        let base = scale_col(WOOD_RED, rng.range(0.90, 1.08));
        let c_bot = ao_at(base, bot, bot, top);

        // Front face (facing camera).
        face_col(
            out,
            Vec3::new(cx, bot, z_front),
            Vec3::new(cx + w, bot, z_front),
            Vec3::new(cx + w, top, z_front),
            Vec3::new(cx, top, z_front),
            c_bot,
            c_bot,
            base,
            base,
        );

        // Inner side face (toward opening) slightly brighter.
        let inner = scale_col(base, 1.10);
        face_col(
            out,
            Vec3::new(cx, bot, z_back),
            Vec3::new(cx, bot, z_front),
            Vec3::new(cx, top, z_front),
            Vec3::new(cx, top, z_back),
            inner,
            inner,
            scale_col(inner, 0.96),
            scale_col(inner, 0.96),
        );

        // Peeled patches: few narrow bands, biased to edges and the
        // middle-lower section; red paint stays the dominant tone.
        let n_band = 5;
        for _ in 0..n_band {
            let bw = rng.range(0.006, 0.018);
            // Edge-biased horizontal placement.
            let bx = if rng.next_f32() < 0.5 {
                cx + rng.range(0.005, 0.02)
            } else {
                cx + w - 0.02 - bw + rng.range(0.0, 0.015)
            };
            let peeled = rng.next_f32() < 0.17;
            let c = if peeled {
                scale_col(WOOD_PEEL, rng.range(0.92, 1.06))
            } else {
                scale_col(base, rng.range(0.90, 1.08))
            };
            // Keep the top ~0.6 m mostly solid red.
            let y0 = bot + rng.range(0.10, 0.30);
            let y1 = top - rng.range(0.55, 0.80);
            quad_z(out, bx, bx + bw, y0, y1, z_front + 0.004, c);
        }
    }

    // Dark iron hinge / latch on the inner face, upper half.
    let hx = 2.46;
    let hy = gy + 1.30;
    face_col(
        out,
        Vec3::new(hx, hy - 0.10, z_back),
        Vec3::new(hx, hy - 0.10, z_front),
        Vec3::new(hx, hy + 0.10, z_front),
        Vec3::new(hx, hy + 0.10, z_back),
        IRON_DARK,
        IRON_DARK,
        scale_col(IRON_DARK, 1.15),
        scale_col(IRON_DARK, 1.15),
    );
    cylinder_colored(
        out,
        Vec3::new(hx - 0.015, hy - 0.12, z_front - 0.02),
        Vec3::new(hx - 0.015, hy + 0.12, z_front - 0.02),
        0.016,
        0.016,
        IRON_DARK,
        scale_col(IRON_DARK, 1.2),
        6,
    );
}

// ---------------------------------------------------------------------------
// 3) Bottom sill log spanning the opening
// ---------------------------------------------------------------------------

fn build_sill_log(out: &mut Vec<Vertex>, gy: f32, rng: &mut Lcg) {
    let log_a = Vec3::new(-1.86, gy + 0.06, 0.80);
    let log_b = Vec3::new(2.30, gy + 0.06, 0.80);
    let seg = 18;
    let r = 0.125;

    // Segmented horizontal log; per-segment grey-brown variation, top brighter.
    for i in 0..seg {
        let t0 = i as f32 / seg as f32;
        let t1 = (i + 1) as f32 / seg as f32;
        let ca = scale_col([0.38, 0.31, 0.24], rng.range(0.88, 1.12));
        let cb = scale_col([0.38, 0.31, 0.24], rng.range(0.88, 1.12));
        cylinder_colored(
            out,
            log_a.lerp(log_b, t0),
            log_a.lerp(log_b, t1),
            r,
            r,
            ca,
            cb,
            9,
        );
    }

    // Exposed end-grain discs (approximate annual-ring tone).
    cylinder_colored(
        out,
        log_a - Vec3::X * 0.004,
        log_a + Vec3::X * 0.004,
        r * 0.92,
        r * 0.92,
        [0.33, 0.27, 0.20],
        [0.33, 0.27, 0.20],
        9,
    );
    cylinder_colored(
        out,
        log_b - Vec3::X * 0.004,
        log_b + Vec3::X * 0.004,
        r * 0.92,
        r * 0.92,
        [0.33, 0.27, 0.20],
        [0.33, 0.27, 0.20],
        9,
    );

    // Longitudinal cracks on the upper-front quadrant.
    for _ in 0..3 {
        let cx = rng.range(-1.60, 2.00);
        let cl = rng.range(0.15, 0.35);
        let cy = gy + 0.06 + rng.range(0.03, 0.07);
        let cz = 0.80 + rng.range(0.09, 0.115);
        face_col(
            out,
            Vec3::new(cx, cy, cz),
            Vec3::new(cx + cl, cy, cz),
            Vec3::new(cx + cl, cy - 0.012, cz),
            Vec3::new(cx, cy - 0.012, cz),
            [0.24, 0.19, 0.14],
            [0.24, 0.19, 0.14],
            [0.22, 0.17, 0.13],
            [0.22, 0.17, 0.13],
        );
    }
}

// ---------------------------------------------------------------------------
// 4) Wooden tabletop (lower-left)
// ---------------------------------------------------------------------------

fn build_table(out: &mut Vec<Vertex>, gy: f32, rng: &mut Lcg) {
    let tx0 = -2.82;
    let tx1 = -1.62;
    let tz0 = 0.72;
    let tz1 = 1.28;
    let ty = gy + 0.10;
    let thick = 0.045;

    // Top slab: top face, front edge slightly brighter.
    face_col(
        out,
        Vec3::new(tx0, ty, tz0),
        Vec3::new(tx1, ty, tz0),
        Vec3::new(tx1, ty, tz1),
        Vec3::new(tx0, ty, tz1),
        scale_col(TABLE_WOOD, 1.02),
        scale_col(TABLE_WOOD, 1.02),
        scale_col(TABLE_WOOD, 1.10),
        scale_col(TABLE_WOOD, 1.10),
    );
    // Front apron face.
    face_col(
        out,
        Vec3::new(tx0, ty - thick, tz1),
        Vec3::new(tx1, ty - thick, tz1),
        Vec3::new(tx1, ty, tz1),
        Vec3::new(tx0, ty, tz1),
        scale_col(TABLE_WOOD, 0.82),
        scale_col(TABLE_WOOD, 0.82),
        scale_col(TABLE_WOOD, 0.95),
        scale_col(TABLE_WOOD, 0.95),
    );
    // Side apron faces (left / right).
    for sx in [tx0, tx1] {
        face_col(
            out,
            Vec3::new(sx, ty - thick, tz0),
            Vec3::new(sx, ty - thick, tz1),
            Vec3::new(sx, ty, tz1),
            Vec3::new(sx, ty, tz0),
            scale_col(TABLE_WOOD, 0.80),
            scale_col(TABLE_WOOD, 0.80),
            scale_col(TABLE_WOOD, 0.92),
            scale_col(TABLE_WOOD, 0.92),
        );
    }

    // Grain strips laid along X on the top face.
    for _ in 0..5 {
        let sz = tz0 + rng.range(0.02, tz1 - tz0 - 0.02);
        let sl = rng.range(0.25, 0.55);
        let sx = rng.range(tx0 + 0.02, (tx1 - tx0 - 0.02 - sl).max(tx0 + 0.05));
        let c = scale_col(TABLE_WOOD, rng.range(0.78, 1.14));
        face_col(
            out,
            Vec3::new(sx, ty + 0.002, sz),
            Vec3::new(sx + sl, ty + 0.002, sz),
            Vec3::new(sx + sl, ty + 0.002, sz + 0.012),
            Vec3::new(sx, ty + 0.002, sz + 0.012),
            c,
            c,
            scale_col(c, 1.06),
            scale_col(c, 1.06),
        );
    }

    // Two legs / supports (mostly cropped by the frame, kept for grounding).
    for lx in [-2.70, -1.90] {
        let lz = 1.12;
        let leg_top = ty - thick;
        let leg_bot = gy - 0.30;
        face_col(
            out,
            Vec3::new(lx - 0.035, leg_bot, lz - 0.045),
            Vec3::new(lx + 0.035, leg_bot, lz - 0.045),
            Vec3::new(lx + 0.035, leg_top, lz - 0.045),
            Vec3::new(lx - 0.035, leg_top, lz - 0.045),
            scale_col(TABLE_WOOD, 0.70),
            scale_col(TABLE_WOOD, 0.70),
            scale_col(TABLE_WOOD, 0.88),
            scale_col(TABLE_WOOD, 0.88),
        );
    }
}

// ---------------------------------------------------------------------------
// 5) Stainless thermos (vertical metal highlight stripes, no GGX in shader)
// ---------------------------------------------------------------------------

fn build_thermos(out: &mut Vec<Vertex>, gy: f32) {
    let th_x = -2.10;
    let th_z = 1.08;
    let th_y = gy + 0.10;
    let body_h = 0.28;
    let body_top = th_y + body_h;

    // Lighting direction for brushed stainless steel: continuous specular lobe (no harsh 3-band facets).
    let light = Vec3::new(-0.32, 0.44, 0.84).normalize();
    let stripe = |ang: f32, _t: f32| -> [f32; 3] {
        let n = Vec3::new(ang.cos(), 0.0, ang.sin());
        let w = n.dot(light).max(0.0);
        let spec = w.powf(4.2) * 0.54 + w * 0.28;
        let base = 0.24 + spec;
        [base * 0.96, base * 0.99, (base * 1.03).min(0.96)]
    };

    // Table contact shadow ring under thermos
    cylinder_colored(
        out,
        Vec3::new(th_x, th_y + 0.001, th_z),
        Vec3::new(th_x, th_y + 0.003, th_z),
        0.072,
        0.064,
        [0.14, 0.11, 0.08],
        [0.18, 0.14, 0.10],
        18,
    );

    // Main body (32 smooth segments).
    cyl_striped(
        out,
        Vec3::new(th_x, th_y, th_z),
        Vec3::new(th_x, body_top, th_z),
        0.060,
        0.060,
        32,
        stripe,
    );
    // Matte charcoal rubber grip sleeve around mid-body.
    cylinder_colored(
        out,
        Vec3::new(th_x, th_y + 0.09, th_z),
        Vec3::new(th_x, th_y + 0.18, th_z),
        0.0615,
        0.0615,
        [0.13, 0.14, 0.15],
        [0.16, 0.17, 0.18],
        24,
    );
    // Shoulder taper.
    cyl_striped(
        out,
        Vec3::new(th_x, body_top, th_z),
        Vec3::new(th_x, body_top + 0.045, th_z),
        0.060,
        0.045,
        24,
        |ang, _| stripe(ang, 0.0),
    );
    // Stainless drinking-cup lid + dark seal seam.
    cylinder_colored(
        out,
        Vec3::new(th_x, body_top + 0.043, th_z),
        Vec3::new(th_x, body_top + 0.048, th_z),
        0.0465,
        0.0465,
        [0.10, 0.11, 0.12],
        [0.10, 0.11, 0.12],
        20,
    );
    cyl_striped(
        out,
        Vec3::new(th_x, body_top + 0.048, th_z),
        Vec3::new(th_x, body_top + 0.086, th_z),
        0.046,
        0.043,
        24,
        |ang, _| stripe(ang, 0.0),
    );
    // Top cap disk.
    cylinder_colored(
        out,
        Vec3::new(th_x, body_top + 0.086, th_z),
        Vec3::new(th_x, body_top + 0.092, th_z),
        0.042,
        0.004,
        [0.42, 0.44, 0.47],
        [0.52, 0.55, 0.58],
        20,
    );
    // Bottom bumper ring.
    cylinder_colored(
        out,
        Vec3::new(th_x, th_y - 0.002, th_z),
        Vec3::new(th_x, th_y + 0.016, th_z),
        0.061,
        0.061,
        [0.16, 0.17, 0.19],
        [0.20, 0.22, 0.24],
        20,
    );
}

// ---------------------------------------------------------------------------
// 6) Olive notebook, closed, slightly rotated on the table
// ---------------------------------------------------------------------------

fn build_notebook(out: &mut Vec<Vertex>, gy: f32) {
    let nb_c = Vec3::new(-1.75, gy + 0.10 + 0.0125, 1.12);
    let yaw = 12.0f32.to_radians();
    let nw = 0.24;
    let nd = 0.17;
    let nh = 0.025;

    // Top cover face.
    let p00 = rot_pt(nb_c, -nw / 2.0, nh / 2.0, -nd / 2.0, yaw);
    let p10 = rot_pt(nb_c, nw / 2.0, nh / 2.0, -nd / 2.0, yaw);
    let p11 = rot_pt(nb_c, nw / 2.0, nh / 2.0, nd / 2.0, yaw);
    let p01 = rot_pt(nb_c, -nw / 2.0, nh / 2.0, nd / 2.0, yaw);
    face_col(
        out,
        p00,
        p10,
        p11,
        p01,
        NOTE_OLIVE,
        scale_col(NOTE_OLIVE, 1.15),
        scale_col(NOTE_OLIVE, 1.15),
        NOTE_OLIVE,
    );

    // Spine strip along local -X, darker.
    let s00 = rot_pt(nb_c, -nw / 2.0, -nh / 2.0, -nd / 2.0, yaw);
    let s10 = rot_pt(nb_c, -nw / 2.0, nh / 2.0, -nd / 2.0, yaw);
    let s11 = rot_pt(nb_c, -nw / 2.0, nh / 2.0, nd / 2.0, yaw);
    let s01 = rot_pt(nb_c, -nw / 2.0, -nh / 2.0, nd / 2.0, yaw);
    face_col(
        out,
        s00,
        s10,
        s11,
        s01,
        [0.16, 0.21, 0.11],
        [0.16, 0.21, 0.11],
        [0.16, 0.21, 0.11],
        [0.16, 0.21, 0.11],
    );

    // Fore-edge page layers on local +Z side (3 thin beige strips).
    for k in 0..3 {
        let y0 = -nh / 2.0 + k as f32 * nh / 3.0;
        let y1 = -nh / 2.0 + (k + 1) as f32 * nh / 3.0 - 0.002;
        let e00 = rot_pt(nb_c, -nw / 2.0, y0, nd / 2.0, yaw);
        let e10 = rot_pt(nb_c, nw / 2.0, y0, nd / 2.0, yaw);
        let e11 = rot_pt(nb_c, nw / 2.0, y1, nd / 2.0, yaw);
        let e01 = rot_pt(nb_c, -nw / 2.0, y1, nd / 2.0, yaw);
        let page_c = scale_col(NOTE_PAGE, 0.94 + 0.06 * k as f32);
        face_col(out, e00, e10, e11, e01, page_c, page_c, page_c, page_c);
    }

    // Elastic band + brass pencil lying beside field notebook.
    let b00 = rot_pt(nb_c, -0.016, nh / 2.0 + 0.001, -nd / 2.0, yaw);
    let b10 = rot_pt(nb_c, 0.016, nh / 2.0 + 0.001, -nd / 2.0, yaw);
    let b11 = rot_pt(nb_c, 0.016, nh / 2.0 + 0.001, nd / 2.0, yaw);
    let b01 = rot_pt(nb_c, -0.016, nh / 2.0 + 0.001, nd / 2.0, yaw);
    face_col(out, b00, b10, b11, b01, [0.12, 0.16, 0.08], [0.12, 0.16, 0.08], [0.12, 0.16, 0.08], [0.12, 0.16, 0.08]);

    let pen_a = rot_pt(nb_c, -0.08, -nh / 2.0 + 0.006, nd / 2.0 + 0.026, yaw);
    let pen_b = rot_pt(nb_c,  0.07, -nh / 2.0 + 0.006, nd / 2.0 + 0.032, yaw);
    let pen_t = rot_pt(nb_c,  0.088, -nh / 2.0 + 0.006, nd / 2.0 + 0.033, yaw);
    cylinder_colored(out, pen_a, pen_b, 0.0042, 0.0042, [0.72, 0.52, 0.16], [0.76, 0.56, 0.18], 6);
    cylinder_colored(out, pen_b, pen_t, 0.0042, 0.0008, [0.74, 0.64, 0.46], [0.12, 0.12, 0.12], 6);
}

// ---------------------------------------------------------------------------
// 7) Spotting scope on tripod (ref lower-left, angled 45° Swarovski/Kowa style)
// ---------------------------------------------------------------------------

fn build_tripod_scope(out: &mut Vec<Vertex>, gy: f32) {
    let head = Vec3::new(-1.55, gy + 0.46, 0.95);

    let feet = [
        Vec3::new(-2.05, gy - 0.28, 1.25),
        Vec3::new(-1.15, gy - 0.28, 1.15),
        Vec3::new(-1.55, gy - 0.28, 0.55),
    ];
    for foot in &feet {
        let knee = head.lerp(*foot, 0.55);
        cylinder_colored(out, head, knee, 0.022, 0.019, LEG_BLACK, [0.11, 0.11, 0.12], 10);
        // Flip-lock collar on each carbon leg
        cylinder_colored(out, knee - Vec3::Y * 0.015, knee + Vec3::Y * 0.015, 0.023, 0.023, [0.15, 0.16, 0.17], [0.18, 0.19, 0.20], 10);
        cylinder_colored(out, knee, *foot, 0.018, 0.013, LEG_BLACK, [0.09, 0.09, 0.10], 10);
    }

    for i in 0..3usize {
        let a = head.lerp(feet[i], 0.38);
        let b = head.lerp(feet[(i + 1) % 3], 0.38);
        cylinder_colored(out, a, b, 0.009, 0.009, LEG_BLACK, LEG_BLACK, 6);
    }

    // Center column + fluid pan-tilt head.
    cylinder_colored(out, head - Vec3::Y * 0.06, head + Vec3::Y * 0.06, 0.028, 0.025, [0.08, 0.085, 0.09], [0.13, 0.135, 0.14], 12);
    let hb = head + Vec3::Y * 0.08;
    cylinder_colored(out, hb - Vec3::Y * 0.03, hb + Vec3::Y * 0.035, 0.040, 0.038, [0.09, 0.095, 0.10], [0.14, 0.145, 0.15], 12);
    // Pan handle with foam grip.
    let ph_mid = hb + Vec3::new(0.11, -0.04, 0.04);
    let ph_end = hb + Vec3::new(0.19, -0.075, 0.075);
    cylinder_colored(out, hb + Vec3::new(0.03, 0.0, -0.01), ph_mid, 0.009, 0.009, [0.16, 0.17, 0.18], [0.16, 0.17, 0.18], 8);
    cylinder_colored(out, ph_mid, ph_end, 0.014, 0.013, [0.06, 0.06, 0.065], [0.08, 0.08, 0.085], 10);

    // Scope optical axis: angled 45° eyepiece + 20-segment precision armoured barrel + multi-coated objective glass.
    let prism = Vec3::new(-1.84, gy + 0.65, 0.96);
    let obj = Vec3::new(-1.35, gy + 0.74, 0.54);
    let axis = (obj - prism).normalize_or_zero();
    let ep_dir = (Vec3::new(-0.36, 0.62, 0.42)).normalize();
    let ep = prism + ep_dir * 0.14;

    // Angled prism housing + zoom eyepiece
    cylinder_colored(out, prism - axis * 0.04, prism + axis * 0.05, 0.048, 0.052, SCOPE_GREEN, SCOPE_GREEN_HI, 18);
    cylinder_colored(out, prism + Vec3::Y * 0.01, ep - ep_dir * 0.03, 0.038, 0.035, [0.11, 0.12, 0.12], [0.15, 0.16, 0.16], 16);
    cylinder_colored(out, ep - ep_dir * 0.03, ep + ep_dir * 0.025, 0.036, 0.034, [0.06, 0.06, 0.065], [0.08, 0.08, 0.085], 16);

    // Silver-knurled helical focus ring.
    cylinder_colored(out, prism + axis * 0.05, prism + axis * 0.11, 0.054, 0.054, [0.22, 0.23, 0.23], [0.28, 0.29, 0.29], 20);
    // Main armoured magnesium barrel (20 segments for clean circular silhouette).
    cylinder_colored(out, prism + axis * 0.11, obj - axis * 0.09, 0.053, 0.064, SCOPE_GREEN, SCOPE_GREEN_HI, 20);
    for t in [0.38f32, 0.74] {
        let a = prism + axis * 0.11 + (obj - prism - axis * 0.20) * t;
        cylinder_colored(out, a - axis * 0.009, a + axis * 0.009, 0.056 + 0.006 * t, 0.056 + 0.006 * t, [0.10, 0.12, 0.10], [0.12, 0.14, 0.12], 20);
    }
    // Retractable matte-black sunshade hood + recessed emerald-sapphire multi-coated objective lens!
    cylinder_colored(out, obj - axis * 0.09, obj + axis * 0.08, 0.068, 0.071, [0.11, 0.15, 0.12], [0.14, 0.18, 0.14], 20);
    cylinder_colored(out, obj + axis * 0.075, obj + axis * 0.082, 0.070, 0.063, [0.05, 0.05, 0.055], [0.05, 0.05, 0.055], 20);
    cylinder_colored(out, obj + axis * 0.052, obj + axis * 0.056, 0.062, 0.002, [0.07, 0.24, 0.28], [0.18, 0.48, 0.56], 20);

    // Arca-Swiss mounting foot tying barrel collar to tripod head.
    let mount = prism.lerp(obj, 0.44);
    cylinder_colored(out, hb + Vec3::Y * 0.02, mount - Vec3::Y * 0.03, 0.021, 0.017, IRON_DARK, [0.18, 0.18, 0.19], 10);
}
