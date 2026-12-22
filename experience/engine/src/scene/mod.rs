//! Round 2 (m23) visual polish modules.
//!
//! Ownership is exclusive per file: each writer edits only the module it was
//! assigned (`ground.rs`, `geese.rs`, `foliage.rs`, `frame.rs`, `models.rs`) plus
//! its own shaders / scripts. `app.rs` is wired by the single integrator only.
//!
//! Everything here is VISUAL PARAMETER (geometry + vertex colour + baked AO),
//! never measured data. Real DEM elevations, lake shoreline and the 3104 track
//! are never touched by this module.
#![allow(dead_code)]

use glam::Vec3;

use crate::render::Vertex;
use crate::terrain::Terrain;

// ---- World constants mirrored from app.rs (single source of truth: app.rs) ----
/// Lake surface elevation (visual parameter, not a surveyed water level).
pub const WATER_LEVEL_M: f32 = 79.30;
/// Red barn anchor (ref 01: distant centre-right).
pub const BARN_X: f32 = 17.0;
pub const BARN_Z: f32 = -62.0;
/// Observation hide anchor (ref 01: camera sits inside the hide looking -Z).
pub const POST_X: f32 = -1.35;
pub const POST_Z: f32 = 1.15;
/// Default spawn camera XZ (eye at eye height above the DEM sample).
pub const CAMERA_START_X: f32 = 0.0;
pub const CAMERA_START_Z: f32 = 3.0;

pub mod foliage;
pub mod frame;
pub mod geese;
pub mod ground;
pub mod models;

// ---------------------------------------------------------------------------
// Generic mesh helpers (copied verbatim from app.rs; world-space triangle list
// with per-vertex colour and baked contact AO written into colour).
// ---------------------------------------------------------------------------

pub fn push_tri(out: &mut Vec<Vertex>, a: Vec3, b: Vec3, c: Vec3, normal: Vec3, color: [f32; 3]) {
    for p in [a, b, c] {
        out.push(Vertex::new(p.to_array(), normal.to_array(), color));
    }
}

pub fn face_col(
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
    let n = (b - a).cross(c - a).normalize_or_zero();
    out.push(Vertex::new(a.to_array(), n.to_array(), ca));
    out.push(Vertex::new(b.to_array(), n.to_array(), cb));
    out.push(Vertex::new(c.to_array(), n.to_array(), cc));
    out.push(Vertex::new(a.to_array(), n.to_array(), ca));
    out.push(Vertex::new(c.to_array(), n.to_array(), cc));
    out.push(Vertex::new(d.to_array(), n.to_array(), cd));
}

pub fn scale_col(c: [f32; 3], k: f32) -> [f32; 3] {
    [c[0] * k, c[1] * k, c[2] * k]
}

pub fn lerp3(a: [f32; 3], b: [f32; 3], t: f32) -> [f32; 3] {
    [
        a[0] + (b[0] - a[0]) * t,
        a[1] + (b[1] - a[1]) * t,
        a[2] + (b[2] - a[2]) * t,
    ]
}

/// Baked contact AO: darkens vertices near the ground contact line (visual).
pub fn ao_at(base: [f32; 3], y: f32, y0: f32, y1: f32) -> [f32; 3] {
    let t = ((y - y0) / (y1 - y0).max(1e-4)).clamp(0.0, 1.0);
    scale_col(base, 0.66 + 0.34 * t.sqrt())
}

pub fn cylinder_colored(
    out: &mut Vec<Vertex>,
    a: Vec3,
    b: Vec3,
    r_a: f32,
    r_b: f32,
    ca: [f32; 3],
    cb: [f32; 3],
    segments: u32,
) {
    let axis = (b - a).normalize_or_zero();
    let mut u = axis.cross(Vec3::Y).normalize_or_zero();
    if u.length_squared() < 0.1 {
        u = axis.cross(Vec3::X).normalize_or_zero();
    }
    let v = axis.cross(u).normalize_or_zero();
    for i in 0..segments {
        let t0 = i as f32 / segments as f32 * std::f32::consts::TAU;
        let t1 = (i + 1) as f32 / segments as f32 * std::f32::consts::TAU;
        let d0 = u * t0.cos() + v * t0.sin();
        let d1 = u * t1.cos() + v * t1.sin();
        let p0 = a + d0 * r_a;
        let p1 = a + d1 * r_a;
        let q0 = b + d0 * r_b;
        let q1 = b + d1 * r_b;
        out.push(Vertex::new(p0.to_array(), d0.to_array(), ca));
        out.push(Vertex::new(q0.to_array(), d0.to_array(), cb));
        out.push(Vertex::new(q1.to_array(), d1.to_array(), cb));
        out.push(Vertex::new(p0.to_array(), d0.to_array(), ca));
        out.push(Vertex::new(q1.to_array(), d1.to_array(), cb));
        out.push(Vertex::new(p1.to_array(), d1.to_array(), ca));
    }
}

pub fn cone_colored(
    out: &mut Vec<Vertex>,
    center: Vec3,
    radius: f32,
    height: f32,
    col_base: [f32; 3],
    col_tip: [f32; 3],
    segments: u32,
) {
    let top = center + Vec3::Y * height;
    for i in 0..segments {
        let a0 = i as f32 / segments as f32 * std::f32::consts::TAU;
        let a1 = (i + 1) as f32 / segments as f32 * std::f32::consts::TAU;
        let p = center + Vec3::new(a0.cos() * radius, 0.0, a0.sin() * radius);
        let q = center + Vec3::new(a1.cos() * radius, 0.0, a1.sin() * radius);
        let n = (q - p).cross(top - p).normalize_or_zero();
        out.push(Vertex::new(p.to_array(), n.to_array(), col_base));
        out.push(Vertex::new(top.to_array(), n.to_array(), col_tip));
        out.push(Vertex::new(q.to_array(), n.to_array(), col_base));
    }
}

pub fn ellipsoid_colored(
    out: &mut Vec<Vertex>,
    center: Vec3,
    radii: Vec3,
    col_low: [f32; 3],
    col_high: [f32; 3],
) {
    ellipsoid_colored_n(out, center, radii, col_low, col_high, 7, 10);
}

/// Cheaper ellipsoid (fewer rings/slices) for distant foliage clumps.
pub fn ellipsoid_lowpoly(
    out: &mut Vec<Vertex>,
    center: Vec3,
    radii: Vec3,
    col_low: [f32; 3],
    col_high: [f32; 3],
) {
    ellipsoid_colored_n(out, center, radii, col_low, col_high, 5, 8);
}

pub fn ellipsoid_colored_n(
    out: &mut Vec<Vertex>,
    center: Vec3,
    radii: Vec3,
    col_low: [f32; 3],
    col_high: [f32; 3],
    rings: u32,
    slices: u32,
) {
    if rings == 0 || slices == 0 {
        return;
    }
    let ring = |j: u32| {
        let p = -std::f32::consts::FRAC_PI_2 + j as f32 * std::f32::consts::PI / rings as f32;
        let y = center.y + radii.y * p.sin();
        // Shade the rounded world-space Y, exactly as for each original vertex.
        let t = ((y - center.y) / radii.y * 0.5 + 0.5).clamp(0.0, 1.0);
        let color = crate::render::srgb_to_linear(lerp3(col_low, col_high, t));
        (p.cos(), y, color)
    };
    let radii_sq = radii * radii;
    let vertex = |(cp, y, color): (f32, f32, [f32; 3]), ca: f32, sa: f32| {
        let p = Vec3::new(center.x + radii.x * cp * ca, y, center.z + radii.z * cp * sa);
        let n = ((p - center) / radii_sq).normalize_or_zero();
        Vertex::new_linear(p.to_array(), n.to_array(), color)
    };
    let mut lower = ring(0);
    for j in 0..rings {
        let upper = ring(j + 1);
        let mut a = vertex(lower, 1.0, 0.0);
        let mut d = vertex(upper, 1.0, 0.0);
        for i in 1..=slices {
            let az = i as f32 * std::f32::consts::TAU / slices as f32;
            let (ca, sa) = (az.cos(), az.sin());
            let b = vertex(lower, ca, sa);
            let c = vertex(upper, ca, sa);
            out.extend_from_slice(&[a, b, c, a, c, d]);
            (a, d) = (b, c);
        }
        lower = upper;
    }
}

/// Small deterministic LCG so scatter is reproducible without external crates.
pub struct Lcg(pub u32);
impl Lcg {
    pub fn next_f32(&mut self) -> f32 {
        self.0 = self.0.wrapping_mul(1664525).wrapping_add(1013904223);
        (self.0 >> 8) as f32 / (1u32 << 24) as f32
    }
    pub fn range(&mut self, lo: f32, hi: f32) -> f32 {
        lo + (hi - lo) * self.next_f32()
    }
}