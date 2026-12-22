//! Unified 6-phase bird flock lifecycle state machine:
//! CruiseFlight -> SeekWetland -> Landing -> Foraging -> Alert -> CollectiveTakeoff -> CruiseFlight.
//!
//! Pure deterministic CPU simulation (no WebGPU/DOM dependencies) so it can be
//! unit-tested natively with `cargo test` and driven every frame in `app.rs`.

use glam::Vec3;
use std::f32::consts::{PI, TAU};

pub const FLOCK_SIZE: usize = 8;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum LifecyclePhase {
    CruiseFlight,
    SeekWetland,
    Landing,
    Foraging,
    Alert,
    CollectiveTakeoff,
}

impl LifecyclePhase {
    pub fn slug(self) -> &'static str {
        match self {
            Self::CruiseFlight => "cruise_flight",
            Self::SeekWetland => "seek_wetland",
            Self::Landing => "landing",
            Self::Foraging => "foraging",
            Self::Alert => "alert",
            Self::CollectiveTakeoff => "collective_takeoff",
        }
    }

    pub fn label_zh(self) -> &'static str {
        match self {
            Self::CruiseFlight => "巡航结队",
            Self::SeekWetland => "搜寻湿地",
            Self::Landing => "错峰降落",
            Self::Foraging => "湿地觅食",
            Self::Alert => "群体警戒",
            Self::CollectiveTakeoff => "集体起飞",
        }
    }
}

#[derive(Debug, Clone, Copy)]
pub struct BirdInstanceState {
    pub position: Vec3,
    pub yaw: f32,
    pub pitch: f32,
    pub bank: f32,
    /// 0..1 continuous wingbeat phase (independent visual clock).
    pub wing_phase: f32,
    /// 1.0 = full flight wingspread, 0.0 = folded wings on ground.
    pub wing_spread: f32,
    /// 0.0 = neutral, >0 = head dipped foraging, <0 = neck raised alert.
    pub head_dip: f32,
    pub grounded: bool,
    pub sentinel: bool,
}

#[derive(Debug, Clone)]
struct BirdAgent {
    position: Vec3,
    velocity: Vec3,
    yaw: f32,
    pitch: f32,
    bank: f32,
    wing_phase: f32,
    wing_spread: f32,
    head_dip: f32,
    grounded: bool,
    /// Stagger delay (s) for landing / alert / takeoff cascades.
    stagger_s: f32,
    /// Individual ground forage spot offset relative to wetland center.
    spot_offset: [f32; 2],
    /// Local foraging wander timer.
    forage_timer: f32,
    /// Whether this bird is currently pecking (true) or looking up (false).
    pecking: bool,
    /// Takeoff launched flag.
    launched: bool,
}

#[derive(Debug, Clone)]
pub struct RaptorAgent {
    pub position: Vec3,
    pub yaw: f32,
    pub angle: f32,
    pub swooping: bool,
    pub swoop_timer: f32,
}

pub struct FlockLifecycle {
    phase: LifecyclePhase,
    phase_time: f32,
    total_time: f32,
    cruise_angle: f32,
    wetland_target: [f32; 3],
    threat_pos: Option<[f32; 2]>,
    alert_reason_external: bool,
    alert_cause: &'static str,
    flock_energy: f32,
    raptor: RaptorAgent,
    agents: Vec<BirdAgent>,
    water_level_m: f32,
}

impl FlockLifecycle {
    /// Creates an 8-bird flock starting in CruiseFlight over the scene.
    pub fn new(water_level_m: f32, initial_ground_y: f32) -> Self {
        let base_y = initial_ground_y.max(water_level_m) + 21.0;
        let mut agents = Vec::with_capacity(FLOCK_SIZE);
        for i in 0..FLOCK_SIZE {
            let side = if i % 2 == 0 { -1.0 } else { 1.0 };
            let rank = ((i + 1) / 2) as f32;
            let local_x = if i == 0 { 0.0 } else { side * (2.6 + rank * 2.1) };
            let local_z = rank * 2.4;
            let spot_angle = (i as f32 / FLOCK_SIZE as f32) * TAU + 0.35;
            let spot_r = if i == 0 { 1.2 } else { 2.8 + (i % 3) as f32 * 1.9 };
            agents.push(BirdAgent {
                position: Vec3::new(-18.0 + local_x, base_y + (i as f32 % 3.0) * 0.45, -36.0 + local_z),
                velocity: Vec3::new(0.0, 0.0, -11.5),
                yaw: PI,
                pitch: 0.0,
                bank: 0.0,
                wing_phase: (i as f32 * 0.17).rem_euclid(1.0),
                wing_spread: 1.0,
                head_dip: 0.0,
                grounded: false,
                stagger_s: i as f32 * 0.28,
                spot_offset: [spot_angle.cos() * spot_r, spot_angle.sin() * spot_r],
                forage_timer: (i as f32) * 1.13,
                pecking: i % 2 == 0,
                launched: false,
            });
        }
        Self {
            phase: LifecyclePhase::CruiseFlight,
            phase_time: 0.0,
            total_time: 0.0,
            cruise_angle: 0.0,
            wetland_target: [8.0, initial_ground_y.max(water_level_m) + 0.4, -28.0],
            threat_pos: None,
            alert_reason_external: false,
            alert_cause: "none",
            flock_energy: 0.72,
            raptor: RaptorAgent {
                position: Vec3::new(34.0, base_y + 14.0, -48.0),
                yaw: 0.0,
                angle: 0.6,
                swooping: false,
                swoop_timer: 0.0,
            },
            agents,
            water_level_m,
        }
    }

    pub fn raptor(&self) -> &RaptorAgent {
        &self.raptor
    }

    pub fn flock_energy(&self) -> f32 {
        self.flock_energy
    }

    pub fn phase(&self) -> LifecyclePhase {
        self.phase
    }

    pub fn phase_time(&self) -> f32 {
        self.phase_time
    }

    pub fn wetland_target(&self) -> [f32; 3] {
        self.wetland_target
    }

    pub fn grounded_count(&self) -> usize {
        self.agents.iter().filter(|a| a.grounded).count()
    }

    /// Manually or proximity-triggered disturbance (e.g. observer approaching or button click).
    pub fn trigger_disturbance(&mut self, source_xz: [f32; 2]) {
        self.threat_pos = Some(source_xz);
        match self.phase {
            LifecyclePhase::Foraging | LifecyclePhase::Landing => {
                self.phase = LifecyclePhase::Alert;
                self.phase_time = 0.0;
                self.alert_reason_external = true;
            }
            LifecyclePhase::Alert => {
                // Sustained disturbance accelerates takeoff.
                if self.phase_time > 0.8 {
                    self.enter_takeoff();
                }
            }
            _ => {}
        }
    }

    /// Force transition to the next phase (useful for interactive demo controls).
    pub fn advance_phase<F: Fn(f32, f32) -> f32>(&mut self, ground_y: F) {
        match self.phase {
            LifecyclePhase::CruiseFlight => {
                self.wetland_target = self.find_best_wetland(&ground_y);
                self.phase = LifecyclePhase::SeekWetland;
                self.phase_time = 0.0;
            }
            LifecyclePhase::SeekWetland => {
                self.phase = LifecyclePhase::Landing;
                self.phase_time = 0.0;
            }
            LifecyclePhase::Landing => {
                for a in &mut self.agents {
                    let gx = self.wetland_target[0] + a.spot_offset[0];
                    let gz = self.wetland_target[2] + a.spot_offset[1];
                    let gy = ground_y(gx, gz).max(self.water_level_m + 0.05);
                    a.position = Vec3::new(gx, gy, gz);
                    a.velocity = Vec3::ZERO;
                    a.grounded = true;
                    a.wing_spread = 0.0;
                    a.bank = 0.0;
                    a.pitch = 0.0;
                }
                self.phase = LifecyclePhase::Foraging;
                self.phase_time = 0.0;
            }
            LifecyclePhase::Foraging => {
                self.phase = LifecyclePhase::Alert;
                self.phase_time = 0.0;
                self.alert_reason_external = false;
            }
            LifecyclePhase::Alert => self.enter_takeoff(),
            LifecyclePhase::CollectiveTakeoff => {
                for a in &mut self.agents {
                    a.grounded = false;
                    a.wing_spread = 1.0;
                    a.position.y = a.position.y.max(self.water_level_m + 18.0);
                }
                self.phase = LifecyclePhase::CruiseFlight;
                self.phase_time = 0.0;
            }
        }
    }

    fn enter_takeoff(&mut self) {
        self.phase = LifecyclePhase::CollectiveTakeoff;
        self.phase_time = 0.0;
        for (i, a) in self.agents.iter_mut().enumerate() {
            a.launched = false;
            a.stagger_s = (i as f32) * 0.14;
        }
    }

    /// Scans the nearby terrain around the observation meadow for the most
    /// suitable flat wetland/shoreline landing patch (just above water level).
    pub fn find_best_wetland<F: Fn(f32, f32) -> f32>(&self, ground_y: &F) -> [f32; 3] {
        let mut best_score = f32::NEG_INFINITY;
        let mut best = [6.0_f32, ground_y(6.0, -30.0).max(self.water_level_m + 0.2), -30.0_f32];
        // Search visible meadow & shoreline corridor in front of the hide.
        for ix in -6..=6 {
            for iz in -8..=-2 {
                let x = ix as f32 * 8.0;
                let z = iz as f32 * 8.0;
                // Keep clear of the hide (0, 3) and barn (~-24, -18).
                if (x * x + (z - 3.0) * (z - 3.0)) < 18.0 * 18.0 {
                    continue;
                }
                let h = ground_y(x, z);
                let above_water = h - self.water_level_m;
                if !(0.08..=4.5).contains(&above_water) {
                    continue;
                }
                let hx = (ground_y(x + 3.0, z) - ground_y(x - 3.0, z)).abs() / 6.0;
                let hz = (ground_y(x, z + 3.0) - ground_y(x, z - 3.0)).abs() / 6.0;
                let slope = (hx * hx + hz * hz).sqrt();
                // Prefer gentle wetland edge ~0.4-1.6 m above water, well framed from hide.
                let wetness_score = 1.0 - ((above_water - 0.85).abs() / 2.5).min(1.0);
                let flatness_score = (1.0 - slope * 6.0).clamp(0.0, 1.0);
                let visibility_score = 1.0 - (((x - 4.0).hypot(z + 34.0)) / 70.0).min(1.0);
                let score = wetness_score * 2.2 + flatness_score * 1.6 + visibility_score;
                if score > best_score {
                    best_score = score;
                    best = [x, h.max(self.water_level_m + 0.08), z];
                }
            }
        }
        best
    }

    /// Advances the entire flock + patrolling raptor predator by `dt` seconds.
    /// `observer_xz`: current camera/player XZ position.
    pub fn step<F: Fn(f32, f32) -> f32>(&mut self, dt_raw: f32, observer_xz: [f32; 2], ground_y: F) {
        let dt = dt_raw.clamp(0.0, 0.05);
        if dt <= 0.0 {
            return;
        }
        self.total_time += dt;
        self.phase_time += dt;

        // Update patrolling rough-legged hawk predator (thermal soaring + periodic wetland swoop).
        self.raptor.angle = (self.raptor.angle + dt * 0.22).rem_euclid(TAU);
        self.raptor.swoop_timer += dt;
        let swoop_cycle = self.raptor.swoop_timer.rem_euclid(26.0);
        self.raptor.swooping = swoop_cycle > 18.0 && swoop_cycle < 23.0;
        let r_target_x = if self.raptor.swooping {
            self.wetland_target[0] + self.raptor.angle.cos() * 14.0
        } else {
            16.0 + self.raptor.angle.cos() * 48.0
        };
        let r_target_z = if self.raptor.swooping {
            self.wetland_target[2] + self.raptor.angle.sin() * 14.0
        } else {
            -42.0 + self.raptor.angle.sin() * 36.0
        };
        let r_ground = ground_y(r_target_x, r_target_z).max(self.water_level_m);
        let r_target_y = r_ground + if self.raptor.swooping { 11.0 } else { 32.0 + (self.raptor.angle * 2.0).sin() * 4.0 };
        let r_target = Vec3::new(r_target_x, r_target_y, r_target_z);
        let r_diff = r_target - self.raptor.position;
        if r_diff.length_squared() > 0.01 {
            let step_v = r_diff.normalize() * if self.raptor.swooping { 16.5 } else { 11.0 };
            self.raptor.position += step_v * dt;
            self.raptor.yaw = lerp_angle(self.raptor.yaw, step_v.x.atan2(step_v.z), 1.0 - (-dt * 4.0).exp());
        }

        // Flock energy cycle: flight drains energy, foraging restores it.
        match self.phase {
            LifecyclePhase::Foraging => self.flock_energy = (self.flock_energy + dt * 0.045).min(1.0),
            LifecyclePhase::CruiseFlight | LifecyclePhase::SeekWetland => {
                self.flock_energy = (self.flock_energy - dt * 0.014).max(0.15);
            }
            LifecyclePhase::CollectiveTakeoff => {
                self.flock_energy = (self.flock_energy - dt * 0.032).max(0.15);
            }
            _ => {}
        }

        // Proximity disturbance during Foraging: observer OR swooping raptor predator.
        if self.phase == LifecyclePhase::Foraging {
            let d_obs = (observer_xz[0] - self.wetland_target[0])
                .hypot(observer_xz[1] - self.wetland_target[2]);
            let d_raptor = (self.raptor.position.x - self.wetland_target[0])
                .hypot(self.raptor.position.z - self.wetland_target[2]);
            let raptor_alt = self.raptor.position.y - self.wetland_target[1];
            if d_obs < 13.5 {
                self.alert_cause = "observer";
                self.trigger_disturbance(observer_xz);
            } else if self.raptor.swooping && d_raptor < 22.0 && raptor_alt < 16.0 {
                self.alert_cause = "raptor";
                self.trigger_disturbance([self.raptor.position.x, self.raptor.position.z]);
            }
        }

        match self.phase {
            LifecyclePhase::CruiseFlight => self.step_cruise(dt, &ground_y),
            LifecyclePhase::SeekWetland => self.step_seek_wetland(dt, &ground_y),
            LifecyclePhase::Landing => self.step_landing(dt, &ground_y),
            LifecyclePhase::Foraging => self.step_foraging(dt, &ground_y),
            LifecyclePhase::Alert => self.step_alert(dt),
            LifecyclePhase::CollectiveTakeoff => self.step_takeoff(dt, &ground_y),
        }
    }

    fn step_cruise<F: Fn(f32, f32) -> f32>(&mut self, dt: f32, ground_y: &F) {
        self.cruise_angle = (self.cruise_angle + dt * 0.24).rem_euclid(TAU);
        let center_x = 4.0;
        let center_z = -38.0;
        let rx = 38.0;
        let rz = 26.0;
        let lead_x = center_x + self.cruise_angle.cos() * rx;
        let lead_z = center_z + self.cruise_angle.sin() * rz;
        let g = ground_y(lead_x, lead_z).max(self.water_level_m);
        let lead_y = g + 21.0 + (self.cruise_angle * 2.0).sin() * 2.0;
        let lead_target = Vec3::new(lead_x, lead_y, lead_z);

        self.steer_formation(dt, lead_target, 12.5, 1.35, ground_y);

        if self.phase_time >= 14.0 {
            self.wetland_target = self.find_best_wetland(ground_y);
            self.phase = LifecyclePhase::SeekWetland;
            self.phase_time = 0.0;
        }
    }

    fn step_seek_wetland<F: Fn(f32, f32) -> f32>(&mut self, dt: f32, ground_y: &F) {
        let progress = (self.phase_time / 9.0).clamp(0.0, 1.0);
        let orbit_r = 24.0 * (1.0 - progress * 0.65);
        self.cruise_angle = (self.cruise_angle + dt * 0.52).rem_euclid(TAU);
        let tx = self.wetland_target[0] + self.cruise_angle.cos() * orbit_r;
        let tz = self.wetland_target[2] + self.cruise_angle.sin() * orbit_r;
        let ty = self.wetland_target[1] + 15.0 * (1.0 - progress * 0.62) + 4.5;
        self.steer_formation(dt, Vec3::new(tx, ty, tz), 10.2 - progress * 2.0, 1.20, ground_y);

        if self.phase_time >= 9.0 {
            self.phase = LifecyclePhase::Landing;
            self.phase_time = 0.0;
            for (i, a) in self.agents.iter_mut().enumerate() {
                a.stagger_s = i as f32 * 0.32;
            }
        }
    }

    fn step_landing<F: Fn(f32, f32) -> f32>(&mut self, dt: f32, ground_y: &F) {
        let mut all_grounded = true;
        for a in &mut self.agents {
            let gx = self.wetland_target[0] + a.spot_offset[0];
            let gz = self.wetland_target[2] + a.spot_offset[1];
            let gy = ground_y(gx, gz).max(self.water_level_m + 0.06);
            let target = Vec3::new(gx, gy, gz);

            if a.grounded {
                a.position = target;
                a.wing_spread = (a.wing_spread - dt * 2.6).max(0.0);
                a.pitch *= (1.0 - dt * 6.0).max(0.0);
                a.bank *= (1.0 - dt * 6.0).max(0.0);
                continue;
            }

            all_grounded = false;
            let active_t = (self.phase_time - a.stagger_s).max(0.0);
            let to_spot = target - a.position;
            let horiz = Vec3::new(to_spot.x, 0.0, to_spot.z);
            let dist_h = horiz.length();
            let alt = (a.position.y - gy).max(0.0);

            if dist_h < 0.85 && alt < 0.35 && active_t > 0.3 {
                a.grounded = true;
                a.position = target;
                a.velocity = Vec3::ZERO;
                a.bank = 0.0;
                continue;
            }

            let speed = (dist_h * 0.9 + 2.2).clamp(2.4, 9.0);
            let desired_dir = if dist_h > 0.05 { horiz / dist_h } else { Vec3::new(a.yaw.sin(), 0.0, a.yaw.cos()) };
            let sink = if active_t > 0.0 { (-alt * 0.85 - 0.9).clamp(-4.2, -0.6) } else { -0.25 };
            let desired_vel = Vec3::new(desired_dir.x * speed, sink, desired_dir.z * speed);
            a.velocity = a.velocity.lerp(desired_vel, 1.0 - (-dt * 3.8).exp());
            a.position += a.velocity * dt;
            if a.position.y < gy {
                a.position.y = gy;
            }
            let target_yaw = desired_dir.x.atan2(desired_dir.z);
            a.yaw = lerp_angle(a.yaw, target_yaw, 1.0 - (-dt * 4.5).exp());
            // Braking flare nose-up as bird approaches touchdown.
            let flare = (1.0 - (alt / 6.0).clamp(0.0, 1.0)) * 0.32;
            a.pitch = a.pitch + (flare - a.pitch) * (1.0 - (-dt * 5.0).exp());
            a.bank *= (1.0 - dt * 4.0).max(0.0);
            a.wing_spread = 1.0;
            // Faster braking wingbeats near ground.
            let beat_hz = 1.45 + flare * 1.4;
            a.wing_phase = (a.wing_phase + dt * beat_hz).rem_euclid(1.0);
            a.head_dip = 0.0;
        }

        if all_grounded || self.phase_time >= 11.0 {
            for a in &mut self.agents {
                let gx = self.wetland_target[0] + a.spot_offset[0];
                let gz = self.wetland_target[2] + a.spot_offset[1];
                let gy = ground_y(gx, gz).max(self.water_level_m + 0.06);
                a.position = Vec3::new(gx, gy, gz);
                a.grounded = true;
                a.wing_spread = 0.0;
                a.bank = 0.0;
                a.pitch = 0.0;
            }
            self.phase = LifecyclePhase::Foraging;
            self.phase_time = 0.0;
        }
    }

    fn step_foraging<F: Fn(f32, f32) -> f32>(&mut self, dt: f32, ground_y: &F) {
        let sentinel_idx = ((self.total_time / 4.2) as usize) % self.agents.len();
        for (i, a) in self.agents.iter_mut().enumerate() {
            a.grounded = true;
            a.wing_spread = (a.wing_spread - dt * 3.0).max(0.0);
            a.bank = 0.0;
            a.forage_timer += dt;
            let is_sentinel = i == sentinel_idx;

            if is_sentinel {
                // Sentinel stands tall and scans the horizon.
                a.pecking = false;
                let target_dip = -0.22;
                a.head_dip += (target_dip - a.head_dip) * (1.0 - (-dt * 5.0).exp());
                a.yaw += (self.total_time * 0.9 + i as f32).sin() * dt * 0.55;
                a.pitch *= (1.0 - dt * 5.0).max(0.0);
            } else {
                // Alternate between pecking/grazing and taking slow steps.
                let cycle = a.forage_timer.rem_euclid(5.2);
                a.pecking = cycle < 3.4;
                if a.pecking {
                    let peck_bob = (self.total_time * 3.8 + i as f32 * 1.7).sin() * 0.12;
                    let target_dip = 0.72 + peck_bob;
                    a.head_dip += (target_dip - a.head_dip) * (1.0 - (-dt * 6.0).exp());
                    a.pitch += (-0.18 - a.pitch) * (1.0 - (-dt * 5.0).exp());
                } else {
                    a.head_dip += (0.05 - a.head_dip) * (1.0 - (-dt * 5.0).exp());
                    a.pitch *= (1.0 - dt * 5.0).max(0.0);
                    let wander_angle = (a.forage_timer * 0.7 + i as f32 * 2.1).sin() * PI;
                    let step_dir = Vec3::new(wander_angle.sin(), 0.0, wander_angle.cos());
                    let next = a.position + step_dir * (0.45 * dt);
                    // Keep within 7.5 m of wetland center.
                    let dx = next.x - self.wetland_target[0];
                    let dz = next.z - self.wetland_target[2];
                    if dx.hypot(dz) < 7.5 {
                        a.position.x = next.x;
                        a.position.z = next.z;
                    }
                    a.yaw = lerp_angle(a.yaw, wander_angle, 1.0 - (-dt * 3.0).exp());
                }
            }
            a.position.y = ground_y(a.position.x, a.position.z).max(self.water_level_m + 0.06);
        }

        // Natural cycle transitions to Alert after 14s of foraging.
        if self.phase_time >= 14.0 {
            self.phase = LifecyclePhase::Alert;
            self.phase_time = 0.0;
            self.alert_reason_external = false;
        }
    }

    fn step_alert(&mut self, dt: f32) {
        let threat = self.threat_pos.unwrap_or([0.0, 3.0]);
        for (i, a) in self.agents.iter_mut().enumerate() {
            let react_delay = (i as f32) * 0.06;
            if self.phase_time < react_delay {
                continue;
            }
            // All birds snap heads up and orient away from / perpendicular to threat.
            let target_dip = -0.38;
            a.head_dip += (target_dip - a.head_dip) * (1.0 - (-dt * 11.0).exp());
            a.pitch += (0.08 - a.pitch) * (1.0 - (-dt * 8.0).exp());
            let away_x = a.position.x - threat[0];
            let away_z = a.position.z - threat[1];
            if away_x.hypot(away_z) > 0.1 {
                let escape_yaw = away_x.atan2(away_z);
                a.yaw = lerp_angle(a.yaw, escape_yaw, 1.0 - (-dt * 7.5).exp());
            }
            // Pre-takeoff wing twitch readiness.
            a.wing_spread = (a.wing_spread + dt * 0.45).min(0.28);
        }

        let alert_duration = if self.alert_reason_external { 1.8 } else { 2.6 };
        if self.phase_time >= alert_duration {
            self.enter_takeoff();
        }
    }

    fn step_takeoff<F: Fn(f32, f32) -> f32>(&mut self, dt: f32, ground_y: &F) {
        let mut all_high = true;
        let escape_dir = if let Some(t) = self.threat_pos {
            let dx = self.wetland_target[0] - t[0];
            let dz = self.wetland_target[2] - t[1];
            let len = dx.hypot(dz).max(0.001);
            Vec3::new(dx / len, 0.0, dz / len)
        } else {
            Vec3::new(-0.35, 0.0, -0.94).normalize()
        };

        for (i, a) in self.agents.iter_mut().enumerate() {
            if self.phase_time < a.stagger_s {
                all_high = false;
                a.wing_spread = (a.wing_spread + dt * 2.5).min(0.8);
                continue;
            }
            a.launched = true;
            a.grounded = false;
            a.wing_spread = (a.wing_spread + dt * 4.5).min(1.0);
            a.head_dip *= (1.0 - dt * 8.0).max(0.0);

            let side = if i % 2 == 0 { -1.0 } else { 1.0 };
            let rank = ((i + 1) / 2) as f32;
            let spread_dir = (escape_dir + Vec3::new(-escape_dir.z, 0.0, escape_dir.x) * (side * 0.14 * rank)).normalize();
            let desired_vel = Vec3::new(spread_dir.x * 11.5, 4.4, spread_dir.z * 11.5);
            a.velocity = a.velocity.lerp(desired_vel, 1.0 - (-dt * 3.2).exp());
            a.position += a.velocity * dt;

            let target_yaw = a.velocity.x.atan2(a.velocity.z);
            a.yaw = lerp_angle(a.yaw, target_yaw, 1.0 - (-dt * 5.0).exp());
            a.pitch += (0.24 - a.pitch) * (1.0 - (-dt * 4.5).exp());
            a.wing_phase = (a.wing_phase + dt * 1.95).rem_euclid(1.0);

            let gy = ground_y(a.position.x, a.position.z).max(self.water_level_m);
            if a.position.y - gy < 17.5 {
                all_high = false;
            }
        }

        if all_high || self.phase_time >= 7.5 {
            self.phase = LifecyclePhase::CruiseFlight;
            self.phase_time = 0.0;
            self.threat_pos = None;
            self.alert_reason_external = false;
        }
    }

    fn steer_formation<F: Fn(f32, f32) -> f32>(
        &mut self,
        dt: f32,
        lead_target: Vec3,
        cruise_speed: f32,
        beat_hz: f32,
        ground_y: &F,
    ) {
        // Leader steers toward lead_target; followers track V-formation slots behind leader.
        let lead_pos = self.agents[0].position;
        let to_target = lead_target - lead_pos;
        let lead_dir = if to_target.length_squared() > 1e-4 {
            to_target.normalize()
        } else {
            Vec3::new(0.0, 0.0, -1.0)
        };
        let lead_yaw = lead_dir.x.atan2(lead_dir.z);
        let right = Vec3::new(lead_yaw.cos(), 0.0, -lead_yaw.sin());
        let forward = Vec3::new(lead_yaw.sin(), 0.0, lead_yaw.cos());

        for i in 0..self.agents.len() {
            let slot_target = if i == 0 {
                lead_target
            } else {
                let side = if i % 2 == 0 { -1.0 } else { 1.0 };
                let rank = ((i + 1) / 2) as f32;
                lead_pos + right * (side * (2.6 + rank * 2.1)) - forward * (rank * 2.5)
                    + Vec3::Y * ((i as f32 % 3.0 - 1.0) * 0.4)
            };

            let a = &mut self.agents[i];
            a.grounded = false;
            a.wing_spread = (a.wing_spread + dt * 4.0).min(1.0);
            a.head_dip *= (1.0 - dt * 6.0).max(0.0);

            let diff = slot_target - a.position;
            let desired_vel = if diff.length_squared() > 0.25 {
                diff.normalize() * cruise_speed
            } else {
                forward * cruise_speed
            };
            a.velocity = a.velocity.lerp(desired_vel, 1.0 - (-dt * 2.6).exp());
            a.position += a.velocity * dt;

            let floor_y = ground_y(a.position.x, a.position.z).max(self.water_level_m) + 4.5;
            if a.position.y < floor_y {
                a.position.y = floor_y;
            }

            let target_yaw = a.velocity.x.atan2(a.velocity.z);
            let yaw_err = angle_diff(a.yaw, target_yaw);
            a.yaw = lerp_angle(a.yaw, target_yaw, 1.0 - (-dt * 4.2).exp());
            let target_bank = (-yaw_err * 0.9).clamp(-0.34, 0.34);
            a.bank += (target_bank - a.bank) * (1.0 - (-dt * 4.5).exp());
            let target_pitch = (a.velocity.y / cruise_speed.max(1.0)).clamp(-0.25, 0.25);
            a.pitch += (target_pitch - a.pitch) * (1.0 - (-dt * 4.0).exp());
            a.wing_phase = (a.wing_phase + dt * beat_hz).rem_euclid(1.0);
        }
    }

    #[inline]
    pub fn instances(&self) -> [BirdInstanceState; FLOCK_SIZE] {
        let sentinel_idx = ((self.total_time / 4.2) as usize) % self.agents.len();
        core::array::from_fn(|i| {
            let a = &self.agents[i];
            BirdInstanceState {
                position: a.position,
                yaw: a.yaw,
                pitch: a.pitch,
                bank: a.bank,
                wing_phase: a.wing_phase,
                wing_spread: a.wing_spread,
                head_dip: a.head_dip,
                grounded: a.grounded,
                sentinel: self.phase == LifecyclePhase::Foraging && i == sentinel_idx,
            }
        })
    }

    pub fn snapshot_json(&self) -> String {
        let grounded = self.grounded_count();
        let airborne = self.agents.len() - grounded;
        format!(
            "{{\"phase\":\"{}\",\"label_zh\":\"{}\",\"phase_time_s\":{:.2},\"flock_size\":{},\"airborne\":{},\"grounded\":{},\"energy\":{:.2},\"alert_cause\":\"{}\",\"raptor_swooping\":{},\"wetland_xz\":[{:.1},{:.1}]}}",
            self.phase.slug(),
            self.phase.label_zh(),
            self.phase_time,
            self.agents.len(),
            airborne,
            grounded,
            self.flock_energy,
            self.alert_cause,
            self.raptor.swooping,
            self.wetland_target[0],
            self.wetland_target[2],
        )
    }

    pub fn radar_json(&self, player_xz: [f32; 2], player_yaw: f32, role_slug: &str, player_stamina: f32) -> String {
        let mut birds_buf = String::with_capacity(256);
        birds_buf.push('[');
        for (i, a) in self.agents.iter().enumerate() {
            if i > 0 { birds_buf.push(','); }
            birds_buf.push_str(&format!(
                "[{:.1},{:.1},{}]",
                a.position.x,
                a.position.z,
                if a.grounded { 1 } else { 0 }
            ));
        }
        birds_buf.push(']');
        format!(
            "{{\"phase\":\"{}\",\"label_zh\":\"{}\",\"energy\":{:.2},\"alert_cause\":\"{}\",\"player\":[{:.1},{:.1},{:.3}],\"role\":\"{}\",\"stamina\":{:.2},\"wetland\":[{:.1},{:.1}],\"raptor\":[{:.1},{:.1},{}],\"birds\":{}}}",
            self.phase.slug(),
            self.phase.label_zh(),
            self.flock_energy,
            self.alert_cause,
            player_xz[0],
            player_xz[1],
            player_yaw,
            role_slug,
            player_stamina,
            self.wetland_target[0],
            self.wetland_target[2],
            self.raptor.position.x,
            self.raptor.position.z,
            if self.raptor.swooping { 1 } else { 0 },
            birds_buf,
        )
    }
}

fn angle_diff(from: f32, to: f32) -> f32 {
    (to - from + PI).rem_euclid(TAU) - PI
}

fn lerp_angle(from: f32, to: f32, t: f32) -> f32 {
    from + angle_diff(from, to) * t.clamp(0.0, 1.0)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn flat_wetland_ground(x: f32, z: f32) -> f32 {
        // Gentle bowl with a wet meadow shelf around (8, -32) at 80.1 m (water = 79.3 m).
        let d = (x - 8.0).hypot(z + 32.0);
        79.3 + 0.75 + (d * 0.04).min(6.0)
    }

    #[test]
    fn full_six_phase_lifecycle_completes_cleanly() {
        let mut flock = FlockLifecycle::new(79.3, 80.2);
        assert_eq!(flock.phase(), LifecyclePhase::CruiseFlight);

        let mut visited = vec![flock.phase()];
        // Simulate up to 65 seconds at 30 Hz with observer staying far away.
        for _ in 0..(65 * 30) {
            flock.step(1.0 / 30.0, [0.0, 3.0], flat_wetland_ground);
            let p = flock.phase();
            if *visited.last().unwrap() != p {
                visited.push(p);
            }
            if visited.len() >= 7 {
                break;
            }
        }

        assert_eq!(
            visited,
            vec![
                LifecyclePhase::CruiseFlight,
                LifecyclePhase::SeekWetland,
                LifecyclePhase::Landing,
                LifecyclePhase::Foraging,
                LifecyclePhase::Alert,
                LifecyclePhase::CollectiveTakeoff,
                LifecyclePhase::CruiseFlight,
            ]
        );
    }

    #[test]
    fn landing_grounds_all_birds_and_folds_wings() {
        let mut flock = FlockLifecycle::new(79.3, 80.2);
        flock.advance_phase(flat_wetland_ground); // SeekWetland
        flock.advance_phase(flat_wetland_ground); // Landing
        for _ in 0..(12 * 30) {
            flock.step(1.0 / 30.0, [0.0, 3.0], flat_wetland_ground);
            if flock.phase() == LifecyclePhase::Foraging {
                break;
            }
        }
        assert_eq!(flock.phase(), LifecyclePhase::Foraging);
        assert_eq!(flock.grounded_count(), FLOCK_SIZE);
        for b in flock.instances() {
            assert!(b.grounded);
            assert!(b.wing_spread <= 0.05);
            let gy = flat_wetland_ground(b.position.x, b.position.z);
            assert!((b.position.y - gy).abs() < 0.25);
        }
    }

    #[test]
    fn proximity_disturbance_triggers_alert_then_takeoff() {
        let mut flock = FlockLifecycle::new(79.3, 80.2);
        flock.advance_phase(flat_wetland_ground); // SeekWetland
        flock.advance_phase(flat_wetland_ground); // Landing
        flock.advance_phase(flat_wetland_ground); // Foraging
        assert_eq!(flock.phase(), LifecyclePhase::Foraging);

        let w = flock.wetland_target();
        // Observer walks close to the foraging flock.
        flock.step(1.0 / 30.0, [w[0] + 4.0, w[2] + 4.0], flat_wetland_ground);
        assert_eq!(flock.phase(), LifecyclePhase::Alert);

        for _ in 0..(3 * 30) {
            flock.step(1.0 / 30.0, [w[0] + 4.0, w[2] + 4.0], flat_wetland_ground);
            if flock.phase() == LifecyclePhase::CollectiveTakeoff {
                break;
            }
        }
        assert_eq!(flock.phase(), LifecyclePhase::CollectiveTakeoff);
    }
}
