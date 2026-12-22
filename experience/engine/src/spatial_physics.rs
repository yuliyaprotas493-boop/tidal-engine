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

#[cfg(test)]
fn outer_mountain_lift(x: f32, z: f32, base_y: f32, fx: [f32; 4]) -> f32 {
    crate::terrain::relief::lift(crate::terrain::relief::basis([x, base_y, z]), fx)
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
    /// collision and terrain bounds. The terrain sampler must be stable during this step.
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

        // Reuse only the last sample within this step. Most collision resolutions
        // leave X/Z unchanged; while stationary all four reads may coincide.
        let mut last = None;
        let mut ground_y = |x: f32, z: f32| {
            let key = [x.to_bits(), z.to_bits()];
            if let Some((prev, y)) = last {
                if prev == key { return y; }
            }
            let y = ground_y(x, z);
            last = Some((key, y));
            y
        };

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

        self.position = Vec3::new(rx, smooth_y.max(final_g + inp.eye_height_m.min(0.60)), rz);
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
        // V36 already sampled this point for ridge lift. Reuse the identical
        // surface unless collision resolution actually moved the body.
        let final_g = if rx.to_bits() == nx.to_bits() && rz.to_bits() == nz.to_bits() {
            g_here
        } else { ground_y(rx, rz).max(inp.water_level_m) };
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

#[cfg(test)]
mod tests {
    use super::*;

    fn flat_ground(_x: f32, _z: f32) -> f32 {
        80.5
    }


    #[test]
    fn repeated_ground_queries_are_local_to_one_tick_and_collision_position() {
        use std::cell::Cell;
        let reads = Cell::new(0);
        let level = Cell::new(5.0);
        let sample = |x: f32, z: f32| {
            reads.set(reads.get() + 1);
            level.get() + x + z
        };
        let mut body = SpatialBody::new(Vec3::new(2.0, 7.0, 2.0), 0.0, 0.0);
        let inp = SpatialInput { water_level_m: -20.0, world_half_m: 128.0, ..Default::default() };
        body.step(0.02, inp, &[], sample);
        assert_eq!(reads.get(), 1);
        level.set(8.0); // A new tick may use a different terrain surface.
        body.step(0.02, inp, &[], sample);
        assert_eq!(reads.get(), 2);
        let obstacle = [StructureBox { cx: 2.0, cz: 2.0, half_x: 3.0, half_z: 1.0, top_y: 50.0 }];
        body.step(0.02, inp, &obstacle, sample);
        assert_eq!(reads.get(), 4); // The pushed-out position must be looked up again.
        assert!(body.position.z > 3.0);
        let flight = SpatialInput { soaring: true, ..inp };
        body.step(0.02, flight, &obstacle, sample);
        assert_eq!(reads.get(), 10); // Five ridge probes plus displaced final position.
        body.step(0.02, flight, &[], sample);
        assert_eq!(reads.get(), 15); // No collision: reuse the center ridge probe.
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
}
