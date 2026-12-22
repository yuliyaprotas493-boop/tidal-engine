//! Visual terrain only; never source DEM or tracking height.
#[inline]
fn smoothstep(edge0: f32, edge1: f32, x: f32) -> f32 {
    let t = ((x - edge0) / (edge1 - edge0)).clamp(0.0, 1.0);
    t * t * (3.0 - 2.0 * t)
}

#[inline]
fn fract_gl(x: f32) -> f32 {
    x - x.floor()
}

#[inline]
fn vs_hash22(px: f32, py: f32) -> (f32, f32) {
    let mut p3x = fract_gl(px * 0.1031);
    let mut p3y = fract_gl(py * 0.1030);
    let mut p3z = fract_gl(px * 0.0973);
    let d = p3x * (p3y + 33.33) + p3y * (p3z + 33.33) + p3z * (p3x + 33.33);
    p3x += d;
    p3y += d;
    p3z += d;
    let hx = fract_gl((p3x + p3y) * p3z);
    let hy = fract_gl((p3x + p3z) * p3y);
    let ang = hx * 6.2831853 + hy * 1.7320508;
    (ang.cos(), ang.sin())
}

#[inline]
fn vs_gnoise(px: f32, py: f32) -> f32 {
    let ix = px.floor();
    let iy = py.floor();
    let fx = px - ix;
    let fy = py - iy;
    let ux = fx * fx * fx * (fx * (fx * 6.0 - 15.0) + 10.0);
    let uy = fy * fy * fy * (fy * (fy * 6.0 - 15.0) + 10.0);
    let (ax, ay) = vs_hash22(ix, iy);
    let (bx, by) = vs_hash22(ix + 1.0, iy);
    let (cx, cy) = vs_hash22(ix, iy + 1.0);
    let (dx, dy) = vs_hash22(ix + 1.0, iy + 1.0);
    let va = ax * fx + ay * fy;
    let vb = bx * (fx - 1.0) + by * fy;
    let vc = cx * fx + cy * (fy - 1.0);
    let vd = dx * (fx - 1.0) + dy * (fy - 1.0);
    let m0 = va + (vb - va) * ux;
    let m1 = vc + (vd - vc) * ux;
    (0.5 + 0.72 * (m0 + (m1 - m0) * uy)).clamp(0.0, 1.0)
}

/// CPU mirror of `outer_mountain_lift` in `terrain_material.wgsl` (V34 Monumental Barrier Massif).
/// Strictly 0.0 inside `r <= 740 m` (preserves 100% of surveyed Finland DEM core, barn, hide & shoreline)
/// and strictly 0.0 on water (`base_y <= 80.5 m`).
pub fn basis([x, base_y, z]: [f32; 3]) -> [f32; 3] {
    let r = (x * x + z * z).sqrt();
    let land_env = smoothstep(80.5, 85.0, base_y);
    let ring_in = smoothstep(740.0, 1420.0, r);
    let edge_r = x.abs().max(z.abs());
    let ring_out = 1.0 - smoothstep(3900.0, 4500.0, edge_r);
    let env = land_env * ring_in * ring_out;
    if env <= 0.0005 {
        return [0.0; 3];
    }

    // Domain-warped 3-octave ridged multifractal for sharp arêtes, cirques, and eroded gullies
    let w1 = vs_gnoise(x * 0.00052 + 4.1, z * 0.00052 - 7.3) - 0.5;
    let w2 = vs_gnoise(x * 0.00052 - 9.5, z * 0.00052 + 3.8) - 0.5;
    let pwx = x * 0.00088 + w1 * 1.55;
    let pwz = z * 0.00088 + w2 * 1.55;

    let r1 = 1.0 - (vs_gnoise(pwx, pwz) * 2.0 - 1.0).abs();
    let p2x = (0.80 * pwx + 0.60 * pwz) * 2.12 + 13.2;
    let p2z = (-0.60 * pwx + 0.80 * pwz) * 2.12 - 6.7;
    let r2 = 1.0 - (vs_gnoise(p2x, p2z) * 2.0 - 1.0).abs();
    let p3x = (0.80 * p2x + 0.60 * p2z) * 2.08 - 8.4;
    let p3z = (-0.60 * p2x + 0.80 * p2z) * 2.08 + 15.1;
    let r3 = 1.0 - (vs_gnoise(p3x, p3z) * 2.0 - 1.0).abs();
    let ridged = r1 * r1 * 0.56 + r2 * r2 * 0.29 + r3 * r3 * 0.15;

    // V34 Sculpted Pyramidal Hero Peaks + Sweeping Saddle Cols + Layered Foreground Foothills
    // Distinct triangular summits (not a flat wall) so birds face an unmistakable towering massif
    // that shrinks dramatically into a sculpted relief range as you climb to 1,500-2,400 m.
    let d_grand = (((x - 760.0) / 1080.0).powi(2) + ((z + 2520.0) / 960.0).powi(2)).sqrt();
    let d_west  = (((x + 1380.0) / 980.0).powi(2) + ((z + 2280.0) / 880.0).powi(2)).sqrt();
    let d_east  = (((x - 2450.0) / 960.0).powi(2) + ((z + 2750.0) / 920.0).powi(2)).sqrt();
    let d_south = (((x + 620.0) / 1150.0).powi(2) + ((z - 2650.0) / 980.0).powi(2)).sqrt();
    // Sharp pyramidal peak profiles: (1 - smoothstep) * exp(-d) creates concave alpine slopes & razor summits
    let p_grand = (-d_grand * 1.18).exp() * (1.0 - smoothstep(1.35, 2.35, d_grand));
    let p_west  = (-d_west  * 1.22).exp() * (1.0 - smoothstep(1.30, 2.25, d_west)) * 0.84;
    let p_east  = (-d_east  * 1.25).exp() * (1.0 - smoothstep(1.25, 2.20, d_east)) * 0.78;
    let p_south = (-d_south * 1.20).exp() * (1.0 - smoothstep(1.30, 2.25, d_south)) * 0.72;
    let peaks = p_grand.max(p_west).max(p_east).max(p_south);

    // Connecting high mountain spine & glacial pass saddle + foreground layered foothills for 3D parallax
    let spine_z = -2480.0 + (x * 0.00085).sin() * 280.0;
    let dz_spine = (z - spine_z) / 760.0;
    let pass_dx = (x + 280.0) / 460.0;
    let pass_cut = 1.0 - 0.56 * (-pass_dx * pass_dx).exp();
    let spine_col = (-dz_spine * dz_spine).exp() * smoothstep(0.0, -900.0, z) * pass_cut * 0.44;
    let foothill_band = (-((r - 1480.0) / 520.0).powi(2)).exp() * 0.28;
    let outer_ring = (-((r - 2850.0) / 780.0).powi(2)).exp() * 0.36;

    let mesa = (ridged * 4.0).floor() / 4.0 + smoothstep(0.0, 0.35, fract_gl(ridged * 4.0)) * 0.25;
    let dune_wave = (0.5 + 0.5 * (x * 0.0038 + z * 0.0024 + w1 * 4.2).sin()).powf(1.5);

    // Monumental biome-calibrated scale:
    // Finland ~1,080m Nordic massif, Alpine ~1,850m Matterhorn-class wall, Adriatic/Levant ~1,250m, Egypt ~850m
    // V35: Winding U-shaped glacial trough slicing through the migratory pass down to the plain
    let valley_cx = -280.0 + (z * 0.0014).sin() * 230.0 + (z * 0.0007).cos() * 90.0;
    let v_dx = (x - valley_cx).abs();
    let valley_u = smoothstep(135.0, 520.0, v_dx);
    let valley_env = smoothstep(0.0, -780.0, z);
    let valley_carve = 1.0 + ((0.16 + 0.84 * valley_u) - 1.0) * valley_env;

    let base_form = peaks.max(spine_col).max(outer_ring).max(foothill_band) * valley_carve;
    let form = base_form * env;
    [form * (0.56 + 0.64 * ridged), form * 0.64 * 0.42 * (mesa - ridged), dune_wave * env]
}

/// Same three material scalars as the vertex program. V36 glacier/massif geometry is illustrative.
#[inline]
pub fn lift(b: [f32; 3], fx: [f32; 4]) -> f32 {
    let amp = 620.0 + fx[2] * 760.0 + (fx[2] * fx[1]) * 580.0;
    let dy = (b[0] + b[1] * fx[0]) * amp + b[2] * 115.0 * fx[0];
    if dy > 0.01 { dy } else { 0.0 }
}
