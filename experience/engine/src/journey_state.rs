//! 01 flight + 10 UI: journey state machine, camera anti-jitter, time sync.
//! Chain: Globe -> Select(subject) -> Follow -> Arrived -> Science -> Globe.
//! 3104 is the first case, not the only subject: Select carries any id,
//! V1 only promises the 3104 chain end to end. Illegal transitions are
//! rejected with zero side effects. Frame-time display must use measured
//! values; None means "not measured yet", never the 720p30 target.

#[derive(Clone, Debug, PartialEq)]
pub enum Stage { Globe, Select, Follow, Arrived, Science }

#[derive(Clone, Debug, PartialEq)]
pub enum Event {
    OpenSelect,
    ChooseSubject(String),
    StartFollow,
    Arrive,
    OpenScience,
    ReturnGlobe,
}

#[derive(Clone, Debug)]
pub struct Journey {
    pub stage: Stage,
    pub subject_id: Option<String>, // retained across ReturnGlobe
    pub utc_ms: Option<i64>,        // last accepted snapshot time
    pub playback_rate: f64,
    pub measured_frame_ms: Option<f64>,
    pub last_reject: Option<&'static str>,
}

impl Default for Journey {
    fn default() -> Self {
        Self { stage: Stage::Globe, subject_id: None, utc_ms: None,
               playback_rate: 1.0, measured_frame_ms: None, last_reject: None }
    }
}

impl Journey {
    pub fn apply(&mut self, ev: Event) -> Result<(), &'static str> {
        let next = match (&self.stage, &ev) {
            (Stage::Globe, Event::OpenSelect) => Stage::Select,
            (Stage::Select, Event::ChooseSubject(id)) if !id.is_empty() => {
                self.subject_id = Some(id.clone()); Stage::Select
            }
            (Stage::Select, Event::StartFollow) if self.subject_id.is_some() => Stage::Follow,
            (Stage::Follow, Event::Arrive) => Stage::Arrived,
            (Stage::Arrived, Event::OpenScience) => Stage::Science,
            (Stage::Follow | Stage::Arrived | Stage::Science | Stage::Select,
             Event::ReturnGlobe) => Stage::Globe,
            _ => { self.last_reject = Some("illegal transition"); return Err("illegal transition"); }
        };
        self.stage = next; self.last_reject = None; Ok(())
    }
    /// Accept a snapshot time only if monotonic (rate-scaled). Returns drift
    /// vs expectation in ms; caller flags |drift| > 250 ms as time desync.
    pub fn accept_time(&mut self, utc_ms: i64, wall_dt_ms: f64) -> Option<f64> {
        if !wall_dt_ms.is_finite() || wall_dt_ms < 0.0
            || !self.playback_rate.is_finite() || self.playback_rate <= 0.0 {
            self.last_reject = Some("invalid dt/rate"); return None;
        }
        let drift = self.utc_ms.map(|prev| {
            utc_ms.saturating_sub(prev) as f64 - wall_dt_ms * self.playback_rate
        });
        if let Some(prev) = self.utc_ms {
            if utc_ms < prev { self.last_reject = Some("utc went backwards"); return drift; }
        }
        self.utc_ms = Some(utc_ms); self.last_reject = None; drift
    }
}

/// Arrival with hysteresis + dwell so a single noisy fix cannot trigger it.
pub struct ArrivalDetector { pub radius_m: f64, pub dwell_s: f64, inside_s: f64 }
impl ArrivalDetector {
    pub fn new(radius_m: f64, dwell_s: f64) -> Self { Self { radius_m, dwell_s, inside_s: 0.0 } }
    pub fn reset(&mut self) { self.inside_s = 0.0; }
    pub fn update(&mut self, dist_m: Option<f64>, dt_s: f64) -> bool {
        if !(self.radius_m > 0.0) || !(self.dwell_s > 0.0) { return false; }
        let dt = if dt_s.is_finite() { dt_s.clamp(0.0, 0.25) } else { 0.0 };
        match dist_m {
            Some(d) if d.is_finite() && d >= 0.0 && d <= self.radius_m => {
                self.inside_s += dt;
            }
            Some(d) if d.is_finite() && d > self.radius_m * 1.5 => self.inside_s = 0.0,
            _ => {} // unknown / hysteresis band: hold, never fabricate arrival
        }
        self.inside_s >= self.dwell_s
    }
}

pub fn wrap_pi(a: f64) -> f64 {
    if !a.is_finite() { return 0.0; } // never loop/propagate NaN into the camera
    (a + std::f64::consts::PI).rem_euclid(2.0 * std::f64::consts::PI)
        - std::f64::consts::PI
}

/// Third-person follow smoothing: shortest-arc yaw, dt clamped so a hitch
/// cannot teleport the camera; exponential (frame-rate independent) blend.
#[derive(Clone, Copy, Debug)]
pub struct FollowPose { pub pos: [f64; 3], pub yaw_rad: f64, pub pitch_rad: f64 }
pub fn smooth_follow(cur: FollowPose, target: FollowPose, dt_s: f64, tau_s: f64) -> FollowPose {
    let dt = if dt_s.is_finite() { dt_s.clamp(0.0, 0.1) } else { 0.0 };
    let k = 1.0 - (-dt / tau_s.max(0.01)).exp();
    FollowPose {
        pos: [0, 1, 2].map(|i| cur.pos[i] + (target.pos[i] - cur.pos[i]) * k),
        yaw_rad: cur.yaw_rad + wrap_pi(target.yaw_rad - cur.yaw_rad) * k,
        pitch_rad: cur.pitch_rad + (target.pitch_rad - cur.pitch_rad) * k,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn full_chain_and_illegal_rejected() {
        let mut j = Journey::default();
        assert!(j.apply(Event::StartFollow).is_err()); // globe cannot follow
        j.apply(Event::OpenSelect).unwrap();
        assert!(j.apply(Event::StartFollow).is_err()); // no subject yet
        j.apply(Event::ChooseSubject("3104".into())).unwrap();
        j.apply(Event::StartFollow).unwrap();
        assert!(j.apply(Event::OpenScience).is_err()); // must arrive first
        j.apply(Event::Arrive).unwrap();
        j.apply(Event::OpenScience).unwrap();
        j.apply(Event::ReturnGlobe).unwrap();
        assert_eq!(j.subject_id.as_deref(), Some("3104")); // selection retained
        assert!(j.measured_frame_ms.is_none()); // target never shown as measured
    }
    #[test]
    fn time_monotonic_and_drift() {
        let mut j = Journey::default();
        assert_eq!(j.accept_time(1000, 33.0), None);
        let drift = j.accept_time(1033, 33.0).unwrap();
        assert!(drift.abs() < 1.0);
        j.accept_time(500, 33.0); // backwards: rejected, state kept
        assert_eq!(j.utc_ms, Some(1033));
    }
    #[test]
    fn arrival_needs_dwell_and_known_distance() {
        let mut a = ArrivalDetector::new(500.0, 2.0);
        assert!(!a.update(None, 1.0));       // unknown never arrives
        assert!(!a.update(Some(100.0), 0.1)); // dt clamped, no instant dwell
        for _ in 0..30 { a.update(Some(100.0), 0.1); }
        assert!(a.update(Some(100.0), 0.1));
        let mut b = ArrivalDetector::new(500.0, 0.5);
        for _ in 0..10 { b.update(Some(100.0), 0.1); }
        b.update(Some(5000.0), 0.1); // left hysteresis band: reset
        assert!(!b.update(Some(100.0), 0.1));
    }
    #[test]
    fn wrap_and_arrival_guards() {
        assert_eq!(wrap_pi(f64::INFINITY), 0.0);
        assert!((wrap_pi(100.0) - wrap_pi(100.0 - 32.0*std::f64::consts::PI)).abs() < 1e-9);
        let mut bad = ArrivalDetector::new(0.0, 0.0);
        assert!(!bad.update(None, 1.0)); // zero dwell must not trigger on unknown
        let mut a = ArrivalDetector::new(500.0, 0.2);
        assert!(!a.update(Some(-5.0), 0.1)); // negative distance ignored
        assert!(!a.update(Some(10.0), f64::NAN)); // NaN dt adds nothing
        a.reset(); assert!(!a.update(Some(10.0), 0.1));
    }
    #[test]
    fn yaw_shortest_arc_no_spin() {
        let cur = FollowPose { pos: [0.0; 3], yaw_rad: 3.10, pitch_rad: 0.0 };
        let tgt = FollowPose { pos: [10.0, 0.0, 0.0], yaw_rad: -3.10, pitch_rad: 0.0 };
        let out = smooth_follow(cur, tgt, 0.033, 0.25);
        // moves across +pi the short way, not back through 0
        assert!(out.yaw_rad > 3.10, "{}", out.yaw_rad);
        let hitch = smooth_follow(cur, tgt, 5.0, 0.25); // dt clamp: no teleport
        assert!(hitch.pos[0] < 5.0);
        assert_eq!(smooth_follow(cur, tgt, f64::NAN, 0.25).pos, [0.0; 3]);
    }
}
