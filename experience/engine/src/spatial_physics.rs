//! Unified 3D spatial physics & aerodynamic flight/ground controller.
//!
//! Provides:
//! - Ground locomotion with velocity inertia, slope resistance, water wading drag,
//!   and structure AABB collision (Red Barn, hide perimeter).
//! - Aerodynamic bird flight (Goose / Hawk) with pitch-to-airspeed energy exchange,
//!   coordinated camera bank roll, wind drift, thermal updrafts, and ground-effect flare.
//!
//! Pure deterministic CPU math (no WebGPU/DOM deps), natively unit-tested.

use glam::Vec3;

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
pub fn outer_mountain_lift(x: f32, z: f32, base_y: f32, biome_fx: [f32; 4]) -> f32 {
    let r = (x * x + z * z).sqrt();
    let land_env = smoothstep(80.5, 85.0, base_y);
    let ring_in = smoothstep(740.0, 1420.0, r);
    let edge_r = x.abs().max(z.abs());
    let ring_out = 1.0 - smoothstep(3900.0, 4500.0, edge_r);
    let env = land_env * ring_in * ring_out;
    if env <= 0.0005 {
        return 0.0;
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

    let arid_w = biome_fx[0];
    let snow_w = biome_fx[1];
    let ridge_s = biome_fx[2];
    let mesa = (ridged * 4.0).floor() / 4.0 + smoothstep(0.0, 0.35, fract_gl(ridged * 4.0)) * 0.25;
    let detail = ridged + (mesa - ridged) * (arid_w * 0.42);
    let dune_wave = (0.5 + 0.5 * (x * 0.0038 + z * 0.0024 + w1 * 4.2).sin()).powf(1.5);

    // Monumental biome-calibrated scale:
    // Finland ~1,080m Nordic massif, Alpine ~1,850m Matterhorn-class wall, Adriatic/Levant ~1,250m, Egypt ~850m
    // V35: Winding U-shaped glacial trough slicing through the migratory pass down to the plain
    let valley_cx = -280.0 + (z * 0.0014).sin() * 230.0 + (z * 0.0007).cos() * 90.0;
    let v_dx = (x - valley_cx).abs();
    let valley_u = smoothstep(135.0, 520.0, v_dx);
    let valley_env = smoothstep(0.0, -780.0, z);
    let valley_carve = 1.0 + ((0.16 + 0.84 * valley_u) - 1.0) * valley_env;

    let hero_amp = 620.0 + ridge_s * 760.0 + (ridge_s * snow_w) * 580.0;
    let base_form = peaks.max(spine_col).max(outer_ring).max(foothill_band) * valley_carve;
    let lift = base_form * (0.56 + 0.64 * detail) * hero_amp + dune_wave * 115.0 * arid_w;
    lift * env
}

#[derive(Clone, Copy, Debug)]
pub struct StructureBox {
    pub cx: f32,
    pub cz: f32,
    pub half_x: f32,
    pub half_z: f32,
    pub top_y: f32,
}

#[derive(Clone, Copy, Debug, Default)]
pub struct SpatialInput {
    pub forward: f32,
    pub strafe: f32,
    pub turn: f32,
    pub vertical: f32,
    pub wind_xz: [f32; 2],
    pub wind_strength: f32,
    pub role: u8, // 0=observer, 1=goose, 2=hawk
    pub soaring: bool,
    pub flyway_cruise: bool,
    pub water_level_m: f32,
    pub eye_height_m: f32,
    pub world_half_m: f32,
}

#[derive(Clone, Copy, Debug)]
pub struct SpatialBody {
    pub position: Vec3,
    pub velocity: Vec3,
    pub yaw: f32,
    pub pitch: f32,
    pub roll: f32,
    pub soaring_alt_m: f32,
    pub airspeed_mps: f32,
    pub agl_m: f32,
    pub in_thermal: bool,
    pub wading: bool,
}

impl SpatialBody {
    pub fn new(position: Vec3, yaw: f32, pitch: f32) -> Self {
        Self {
            position,
            velocity: Vec3::ZERO,
            yaw,
            pitch,
            roll: 0.0,
            soaring_alt_m: 22.0,
            airspeed_mps: 0.0,
            agl_m: 1.62,
            in_thermal: false,
            wading: false,
        }
    }

    pub fn reset(&mut self, position: Vec3, yaw: f32, pitch: f32) {
        self.position = position;
        self.velocity = Vec3::ZERO;
        self.yaw = yaw;
        self.pitch = pitch;
        self.roll = 0.0;
        self.soaring_alt_m = 22.0;
        self.airspeed_mps = 0.0;
        self.agl_m = 1.62;
        self.in_thermal = false;
        self.wading = false;
    }

    /// Steps either ground locomotion or aerodynamic flight, enforcing 3D structure
    /// collision and terrain bounds.
    pub fn step<F: Fn(f32, f32) -> f32>(
        &mut self,
        dt_raw: f32,
        inp: SpatialInput,
        obstacles: &[StructureBox],
        ground_y: F,
    ) {
        let dt = dt_raw.clamp(0.0, 0.05);
        if dt <= 0.0 {
            return;
        }
        if inp.soaring {
            self.step_flight(dt, inp, obstacles, &ground_y);
        } else {
            self.step_ground(dt, inp, obstacles, &ground_y);
        }
    }

    fn step_ground<F: Fn(f32, f32) -> f32>(
        &mut self,
        dt: f32,
        inp: SpatialInput,
        obstacles: &[StructureBox],
        ground_y: &F,
    ) {
        self.yaw += inp.turn * dt * 1.55;
        let forward = Vec3::new(-self.yaw.sin(), 0.0, -self.yaw.cos());
        let right = Vec3::new(self.yaw.cos(), 0.0, -self.yaw.sin());
        let mut wish = forward * inp.forward + right * inp.strafe;
        if wish.length_squared() > 1.0 {
            wish = wish.normalize();
        }

        // Slope and wading resistance
        let g_here = ground_y(self.position.x, self.position.z);
        let probe_x = self.position.x + wish.x * 1.2;
        let probe_z = self.position.z + wish.z * 1.2;
        let slope = ((ground_y(probe_x, probe_z) - g_here) / 1.2).clamp(-0.6, 0.8);
        let slope_mult = if slope > 0.0 { (1.0 - slope * 0.55).max(0.45) } else { 1.0 };
        self.wading = g_here < inp.water_level_m + 0.15;
        let wade_mult = if self.wading { 0.58 } else { 1.0 };

        let max_speed = 5.4 * slope_mult * wade_mult;
        let target_vel = wish * max_speed;
        let accel = if wish.length_squared() > 0.01 { 9.5 } else { 11.0 };
        let k = 1.0 - (-dt * accel).exp();
        self.velocity.x += (target_vel.x - self.velocity.x) * k;
        self.velocity.z += (target_vel.z - self.velocity.z) * k;
        self.velocity.y = 0.0;

        let mut nx = (self.position.x + self.velocity.x * dt).clamp(-inp.world_half_m, inp.world_half_m);
        let mut nz = (self.position.z + self.velocity.z * dt).clamp(-inp.world_half_m, inp.world_half_m);

        // Prevent walking into deep lake water (>0.45 m deep)
        let ng = ground_y(nx, nz);
        if ng < inp.water_level_m - 0.45 && g_here >= inp.water_level_m - 0.45 {
            nx = self.position.x;
            nz = self.position.z;
            self.velocity = Vec3::ZERO;
        }

        // Resolve 3D horizontal AABB collisions against structures (e.g. Red Barn)
        let (rx, rz) = push_out_obstacles(nx, nz, self.position.y, 0.85, obstacles);
        let final_g = ground_y(rx, rz).max(inp.water_level_m - 0.35);
        let target_y = final_g + inp.eye_height_m;
        let smooth_y = self.position.y + (target_y - self.position.y) * (1.0 - (-dt * 12.0).exp());

        self.position = Vec3::new(rx, smooth_y, rz);
        self.roll *= (1.0 - dt * 8.0).max(0.0);
        self.airspeed_mps = self.velocity.x.hypot(self.velocity.z);
        self.agl_m = (self.position.y - final_g).max(0.0);
        self.in_thermal = false;
    }

    fn step_flight<F: Fn(f32, f32) -> f32>(
        &mut self,
        dt: f32,
        inp: SpatialInput,
        obstacles: &[StructureBox],
        ground_y: &F,
    ) {
        self.yaw += inp.turn * dt * 1.45;
        let cp = self.pitch.cos();
        let sp = self.pitch.sin();
        // MC-style 3D mouse-aim forward vector: wherever you aim (up or down), W flies there.
        let forward_3d = Vec3::new(-self.yaw.sin() * cp, sp, -self.yaw.cos() * cp);
        let right = Vec3::new(self.yaw.cos(), 0.0, -self.yaw.sin());
        let fwd_input = if inp.flyway_cruise && inp.forward.abs() < 0.05 { 0.42 } else { inp.forward };

        // V28: Visceral aerodynamic banking + gravity-assisted rapid dive & energy swoop
        let bank_input = (inp.strafe * 0.85 - inp.turn * 1.05).clamp(-1.0, 1.0);
        let target_roll = -bank_input * 0.34;
        self.roll += (target_roll - self.roll) * (1.0 - (-dt * 6.5).exp());

        // True gravity-assisted dive acceleration (up to 92 m/s stoop) & climb energy exchange
        let dive_ratio = (-self.pitch - 0.08).max(0.0);
        let climb_ratio = (self.pitch - 0.12).max(0.0);
        let dive_boost = dive_ratio * 58.0 + dive_ratio * dive_ratio * 24.0;
        let alt_scale = 1.0 + ((self.position.y - 160.0) / 1400.0).clamp(0.0, 0.90);
        let base_speed = (if inp.role == 2 { 32.0 } else { 26.0 }) * alt_scale;
        let desired_speed = (base_speed + dive_boost * alt_scale - climb_ratio * 4.0).clamp(16.0, 145.0);

        let wind_drift = Vec3::new(inp.wind_xz[0], 0.0, inp.wind_xz[1]) * (inp.wind_strength * 1.4);
        // Active gravity plunge vector when pitching steeply down even with light forward input
        let gravity_plunge = if self.pitch < -0.22 {
            Vec3::new(0.0, -((-self.pitch - 0.22) * 32.0), 0.0)
        } else {
            Vec3::ZERO
        };
        let target_vel = (forward_3d * fwd_input + right * inp.strafe) * desired_speed
            + wind_drift * 0.25
            + gravity_plunge;
        let k_vel = 1.0 - (-dt * 4.8).exp();
        self.velocity += (target_vel - self.velocity) * k_vel;

        // V28: Zero invisible walls — seamless wide-horizon toroidal wrap at ±78% of tile half-extent
        let wrap_half = (inp.world_half_m * 0.78).max(1200.0);
        let mut nx = self.position.x + self.velocity.x * dt;
        let mut nz = self.position.z + self.velocity.z * dt;
        if nx > wrap_half { nx -= wrap_half * 2.0; } else if nx < -wrap_half { nx += wrap_half * 2.0; }
        if nz > wrap_half { nz -= wrap_half * 2.0; } else if nz < -wrap_half { nz += wrap_half * 2.0; }
        if inp.flyway_cruise && (nx.abs() > 420.0 || nz < -450.0 || nz > 260.0) {
            nx = 0.0;
            nz = 24.0;
        }

        // V36: Real orographic ridge-lift (wind deflected upward by 3D mountain slopes) + thermal pockets
        let g_here = ground_y(nx, nz).max(inp.water_level_m);
        let agl_est = (self.position.y - g_here).max(0.0);
        let slope_eps = 28.0;
        let gx = (ground_y(nx + slope_eps, nz) - ground_y(nx - slope_eps, nz)) / (2.0 * slope_eps);
        let gz = (ground_y(nx, nz + slope_eps) - ground_y(nx, nz - slope_eps)) / (2.0 * slope_eps);
        let wlen = (inp.wind_xz[0] * inp.wind_xz[0] + inp.wind_xz[1] * inp.wind_xz[1]).sqrt().max(0.001);
        let wind_into_slope = (gx * inp.wind_xz[0] + gz * inp.wind_xz[1]) / wlen;
        let ridge_alt_env = 1.0 - smoothstep(120.0, 420.0, agl_est);
        let ridge_lift = if wind_into_slope > 0.06 {
            (wind_into_slope * 26.0 * inp.wind_strength.max(0.5) * ridge_alt_env).min(24.0)
        } else {
            0.0
        };
        // Subtle mountain-wave wing rock on high leeward ridges
        if wind_into_slope < -0.15 && g_here > 320.0 && agl_est < 320.0 {
            let wave_phase = (nx * 0.015 + nz * 0.015).sin();
            self.roll = (self.roll + wave_phase * 0.032 * dt * 8.0).clamp(-0.48, 0.48);
        }

        let thermal_wave = ((nx * 0.035).sin() * (nz * 0.035).cos()).max(0.0);
        let thermal_lift = if thermal_wave > 0.60 { (thermal_wave - 0.60) * 14.0 } else { 0.0 };
        let total_updraft = thermal_lift + ridge_lift;
        self.in_thermal = total_updraft > 0.25;

        // V34/V36: Vertical motion follows 3D aim ray + Space/Shift climb/dive + orographic ridge-lift (ceiling 2600 m)
        let vertical_vel = self.velocity.y + inp.vertical * (30.0 * alt_scale) + total_updraft;
        let (rx, rz) = push_out_obstacles(nx, nz, self.position.y + vertical_vel * dt, 1.4, obstacles);
        let final_g = ground_y(rx, rz).max(inp.water_level_m);
        let next_y = (self.position.y + vertical_vel * dt).clamp(final_g + 1.8, final_g + 2600.0);

        self.position = Vec3::new(rx, next_y, rz);
        self.soaring_alt_m = (self.position.y - final_g).clamp(1.8, 2600.0);
        self.airspeed_mps = self.velocity.length();
        self.agl_m = self.soaring_alt_m;
        self.wading = false;
    }

    /// Computes camera up vector tilted by aerodynamic bank `roll`.
    #[inline]
    pub fn camera_up(&self) -> Vec3 {
        if self.roll.abs() < 1e-4 {
            return Vec3::Y;
        }
        let right = Vec3::new(self.yaw.cos(), 0.0, -self.yaw.sin());
        (Vec3::Y * self.roll.cos() + right * self.roll.sin()).normalize_or_zero()
    }
}

fn push_out_obstacles(x: f32, z: f32, y: f32, radius: f32, obstacles: &[StructureBox]) -> (f32, f32) {
    let mut rx = x;
    let mut rz = z;
    for b in obstacles {
        if y > b.top_y + 1.0 {
            continue;
        }
        let dx = rx - b.cx;
        let dz = rz - b.cz;
        let ox = (b.half_x + radius) - dx.abs();
        let oz = (b.half_z + radius) - dz.abs();
        if ox > 0.0 && oz > 0.0 {
            if ox < oz {
                rx += if dx >= 0.0 { ox } else { -ox };
            } else {
                rz += if dz >= 0.0 { oz } else { -oz };
            }
        }
    }
    (rx, rz)
}


/// V53: Advance Afro-Palearctic migration latitude continuously from free-soaring
/// north/south displacement (`+Z` = south, `-Z` = north).
/// 380 m of southward flight advances 1.0° of latitude (~20.5 km full flyway).
pub fn advance_latitude_from_dz(lat_deg: f32, dz_m: f32) -> f32 {
    const METERS_PER_DEGREE_LAT: f32 = 380.0;
    (lat_deg - dz_m / METERS_PER_DEGREE_LAT).clamp(15.2, 69.08)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn flat_ground(_x: f32, _z: f32) -> f32 {
        80.5
    }

    #[test]
    fn ground_walk_collides_with_barn_structure() {
        let barn = [StructureBox { cx: 17.0, cz: -62.0, half_x: 7.4, half_z: 3.2, top_y: 90.0 }];
        let mut body = SpatialBody::new(Vec3::new(17.0, 82.12, -57.0), 0.0, 0.0);
        let inp = SpatialInput {
            forward: 1.0,
            water_level_m: 79.3,
            eye_height_m: 1.62,
            world_half_m: 4000.0,
            ..Default::default()
        };
        for _ in 0..80 {
            body.step(0.03, inp, &barn, flat_ground);
        }
        // Must stay pushed outside barn south wall (-62 + 3.2 + 0.85 = -57.95)
        assert!(body.position.z >= -58.0, "clipped into barn: z={}", body.position.z);
    }

    #[test]
    fn flight_dive_boosts_airspeed_and_banks_on_turn() {
        let mut body = SpatialBody::new(Vec3::new(0.0, 105.0, 0.0), 0.0, -0.45);
        let inp = SpatialInput {
            forward: 1.0,
            turn: 1.0,
            role: 2,
            soaring: true,
            water_level_m: 79.3,
            eye_height_m: 1.62,
            world_half_m: 4000.0,
            ..Default::default()
        };
        for _ in 0..60 {
            body.step(0.03, inp, &[], flat_ground);
        }
        assert!(body.airspeed_mps > 28.0, "dive should accelerate airspeed: {}", body.airspeed_mps);
        assert!(body.roll.abs() > 0.12, "turn should produce aerodynamic bank roll: {}", body.roll);
    }

    #[test]
    fn outer_mountain_lift_zero_inside_core_and_on_water() {
        let alpine_fx = [0.0, 0.85, 0.95, 0.0];
        assert_eq!(outer_mountain_lift(0.0, 0.0, 95.0, alpine_fx), 0.0);
        assert_eq!(outer_mountain_lift(510.0, 510.0, 110.0, alpine_fx), 0.0);
        assert_eq!(outer_mountain_lift(2400.0, -1800.0, 79.3, alpine_fx), 0.0);
    }

    #[test]
    fn outer_mountain_lift_raises_alpine_peaks_and_flight_clears_them() {
        let alpine_fx = [0.0, 0.85, 0.95, 0.0];
        let mut max_lift = 0.0_f32;
        let mut peak_xz = (2200.0_f32, 0.0_f32);
        for ix in -8..=8 {
            for iz in -8..=8 {
                let x = ix as f32 * 350.0;
                let z = iz as f32 * 350.0;
                let lift = outer_mountain_lift(x, z, 95.0, alpine_fx);
                if lift > max_lift {
                    max_lift = lift;
                    peak_xz = (x, z);
                }
            }
        }
        assert!(max_lift > 180.0, "Alpine outer peaks should rise >180m, got {}", max_lift);

        let ground = |x: f32, z: f32| 95.0 + outer_mountain_lift(x, z, 95.0, alpine_fx);
        let peak_y = ground(peak_xz.0, peak_xz.1);
        let mut body = SpatialBody::new(Vec3::new(peak_xz.0, peak_y - 30.0, peak_xz.1), 0.0, -0.3);
        let inp = SpatialInput {
            forward: 1.0,
            role: 2,
            soaring: true,
            water_level_m: 79.3,
            eye_height_m: 1.62,
            world_half_m: 4500.0,
            ..Default::default()
        };
        for _ in 0..30 {
            body.step(0.03, inp, &[], ground);
        }
        let g_after = ground(body.position.x, body.position.z);
        assert!(body.position.y >= g_after + 1.5, "flight clipped mountain: y={} ground={}", body.position.y, g_after);
    }

    #[test]
    fn flight_catches_orographic_ridge_lift_on_windward_mountain_slope() {
        // Synthetic steep windward mountain face rising in +X direction (wind blowing +X)
        let slope_ground = |x: f32, _z: f32| 100.0 + (x.max(0.0) * 0.45);
        let mut body = SpatialBody::new(Vec3::new(300.0, slope_ground(300.0, 0.0) + 45.0, 0.0), 0.0, 0.0);
        let start_y = body.position.y;
        let inp = SpatialInput {
            forward: 0.5,
            wind_xz: [1.0, 0.0],
            wind_strength: 0.85,
            role: 1,
            soaring: true,
            water_level_m: 79.3,
            eye_height_m: 1.62,
            world_half_m: 4500.0,
            ..Default::default()
        };
        for _ in 0..40 {
            body.step(0.03, inp, &[], slope_ground);
        }
        assert!(body.in_thermal, "windward mountain slope should trigger orographic ridge lift");
        assert!(body.position.y > start_y + 4.0, "ridge lift should climb bird: start={} end={}", start_y, body.position.y);
    }
    #[test]
    fn real_flight_latitude_advances_south_and_reverses_north_with_clamps() {
        let s1 = advance_latitude_from_dz(62.2, 380.0);
        assert!((s1 - 61.2).abs() < 1e-4, "flying 380m south should drop lat by 1 deg, got {s1}");
        let n1 = advance_latitude_from_dz(61.2, -380.0);
        assert!((n1 - 62.2).abs() < 1e-4, "flying 380m north should raise lat by 1 deg, got {n1}");
        assert_eq!(advance_latitude_from_dz(15.5, 5000.0), 15.2);
        assert_eq!(advance_latitude_from_dz(68.9, -5000.0), 69.08);
    }
}
