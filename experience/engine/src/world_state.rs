//! V1 unified world state (00 single-writer seam).
//! One snapshot per frame is the ONLY source terrain/sky/audio/UI consume.
//! Unknown values stay `None` — never filled with fixed defaults.
//! Coordinates: +X east, +Y up, +Z south. Angles rad, distances m, time UTC ms.
//! 3104 is an individual greater white-fronted goose (first case, not the only one).
//! Science scope = 6 species; experience scope = 9 species. Never mix the counts.
//! V1 performance target: 720p30. Eight scenes are first samples, not the full chain.

pub const V1_WIDTH: u32 = 1280;
pub const V1_HEIGHT: u32 = 720;
pub const V1_TARGET_FPS: u32 = 30;
pub const SCIENCE_SPECIES: u32 = 6;
pub const EXPERIENCE_SPECIES: u32 = 9;
/// Re-anchor when the subject drifts this far from the floating origin (m).
pub const REANCHOR_THRESHOLD_M: f64 = 2_000.0;

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct GeoCoord { pub lat_deg: f64, pub lon_deg: f64 }

/// Height with explicit datum. 3104 fixes carry ellipsoidal height only;
/// orthometric / AGL stay None until a geoid model + terrain sample exist.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct HeightSample {
    pub ellipsoidal_m: Option<f64>,
    pub orthometric_m: Option<f64>,
    pub agl_m: Option<f64>,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct BodyState {
    pub geo: Option<GeoCoord>, // None when a replay sample is missing.
    pub height: HeightSample,
    /// Local velocity m/s [east, up, south]; None when not derivable (no zero-velocity faking).
    pub velocity_local_mps: Option<[f64; 3]>,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct SunState {
    pub direction_local: [f64; 3], // unit vector toward sun, [east, up, south]
    pub elevation_rad: f64,
    pub azimuth_rad: f64,
    pub is_night: bool,
}

/// Environment distances/covers: all optional, sourced from terrain sampling.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct EnvironmentState {
    pub wind_speed_mps: Option<f64>,
    pub forest_cover: Option<f64>, // 0..=1
    pub grass_cover: Option<f64>,
    pub stream_dist_m: Option<f64>,
    pub lake_dist_m: Option<f64>,
    pub ground_orthometric_m: Option<f64>,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct WorldState {
    pub schema_version: u32, // =1
    pub frame_seq: u64,
    pub utc_ms: i64,
    pub subject_id: &'static str, // e.g. "3104"
    pub subject: BodyState,
    pub camera_geo: Option<GeoCoord>, // A compressed display-camera offset is not a GPS fix.
    pub camera_yaw_rad: f64,
    pub camera_pitch_rad: f64,
    pub camera_velocity_local_mps: Option<[f64; 3]>,
    pub sun: Option<SunState>, // None until sky CPU snapshot is wired
    pub env: EnvironmentState,
    pub origin: FloatingOrigin,
    pub motion: MotionState,
}

/// Floating origin: render positions are f32 offsets from a geo anchor,
/// so an ~860 km route never accumulates f32 jitter. Re-anchor moves the
/// anchor; every mesh/camera/bird recomputes local pos from geo in one frame.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct FloatingOrigin { pub anchor: GeoCoord, pub anchor_orthometric_m: Option<f64>, pub epoch: u64 }

const EARTH_R_M: f64 = 6_371_008.8;

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct LocalPos { pub east_m: f64, pub up_m: Option<f64>, pub south_m: f64 }

/// Wingbeat motion snapshot (JS audio consumes phase/utc/bird_pos_local).
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct MotionState {
    pub phase: Option<f64>,
    pub utc_ms: Option<i64>,
    pub bird_pos_local: Option<[f64; 3]>, // None until renderer supplies it; JS must not fabricate
}

impl FloatingOrigin {
    pub fn new(anchor: GeoCoord, anchor_orthometric_m: Option<f64>) -> Self {
        Self { anchor, anchor_orthometric_m, epoch: 0 }
    }
    /// Geo -> local render offset [east, up, south] metres (f64; cast to f32 at upload).
    /// Up is None unless both heights are known (3104 has ellipsoidal
    /// only — never invent orthometric height, not even a 0.0 placeholder).
    pub fn to_local(&self, geo: GeoCoord, orthometric_m: Option<f64>) -> LocalPos {
        let lat0 = self.anchor.lat_deg.to_radians();
        let d_lat = (geo.lat_deg - self.anchor.lat_deg).to_radians();
        let d_lon = wrap_lon_deg(geo.lon_deg - self.anchor.lon_deg).unwrap_or(0.0).to_radians();
        LocalPos {
            east_m: d_lon * EARTH_R_M * lat0.cos(),
            up_m: match (orthometric_m, self.anchor_orthometric_m) {
                (Some(h), Some(a)) => Some(h - a), _ => None },
            south_m: -d_lat * EARTH_R_M,
        }
    }
    pub fn needs_reanchor(&self, geo: GeoCoord) -> bool {
        let l = self.to_local(geo, None);
        (l.east_m * l.east_m + l.south_m * l.south_m).sqrt() > REANCHOR_THRESHOLD_M
    }
    /// Re-anchor: callers MUST recompute every local position from geo
    /// via to_local afterwards. Subtracting a precomputed shift is wrong:
    /// the longitude scale (cos lat) changes with the anchor (~metre jump
    /// at 62N over a 5 km shift).
    pub fn reanchor(&mut self, geo: GeoCoord, orthometric_m: Option<f64>) {
        self.epoch += 1; // JS watches origin_epoch change -> reset() diff history
        self.anchor = geo;
        self.anchor_orthometric_m = orthometric_m;
    }
}

pub fn wrap_lon_deg(mut lon: f64) -> Option<f64> {
    if !lon.is_finite() { return None; }
    while lon > 180.0 { lon -= 360.0; }
    while lon <= -180.0 { lon += 360.0; }
    Some(lon)
}

/// Camera forward, single definition shared by render and Web Audio listener.
/// (-sin(yaw)cos(pitch), sin(pitch), -cos(yaw)cos(pitch)) — the audio mirror
/// bug was +sin(yaw) in JS; JS must import this convention, not re-derive it.
pub fn camera_forward(yaw_rad: f64, pitch_rad: f64) -> [f64; 3] {
    let cp = pitch_rad.cos();
    [-yaw_rad.sin() * cp, pitch_rad.sin(), -yaw_rad.cos() * cp]
}

/// Finite-difference velocity; None on non-positive dt or missing sample.
pub fn diff_velocity_local(prev: [f64; 3], cur: [f64; 3], dt_s: f64) -> Option<[f64; 3]> {
    if !(dt_s > 0.0) || !dt_s.is_finite() { return None; }
    let v = [(cur[0]-prev[0])/dt_s, (cur[1]-prev[1])/dt_s, (cur[2]-prev[2])/dt_s];
    if v.iter().all(|x| x.is_finite()) { Some(v) } else { None }
}

fn opt_f(v: Option<f64>) -> String { v.map(|x| format!("{x}")).unwrap_or_else(|| "null".into()) }
fn opt_v(v: Option<[f64; 3]>) -> String {
    v.map(|a| format!("[{},{},{}]", a[0], a[1], a[2])).unwrap_or_else(|| "null".into()) }

impl WorldState {
    /// Frozen JSON contract (docs/WORLD_STATE.md). Unknown = null, never defaulted.
    pub fn to_json(&self) -> String {
        let sun = match self.sun {
            Some(s) => format!(
                "{{\"direction_local\":[{},{},{}],\"elevation_rad\":{},\"azimuth_rad\":{},\"is_night\":{}}}",
                s.direction_local[0], s.direction_local[1], s.direction_local[2],
                s.elevation_rad, s.azimuth_rad, s.is_night),
            None => "null".into(),
        };
        format!(
            "{{\"schema_version\":{},\"frame_seq\":{},\"utc_ms\":{},\"subject_id\":\"{}\",             \"subject\":{{\"lat_deg\":{},\"lon_deg\":{},\"height\":{{\"ellipsoidal_m\":{},\"orthometric_m\":{},\"agl_m\":{}}},\"velocity_local_mps\":{}}},             \"camera\":{{\"yaw_rad\":{},\"pitch_rad\":{},\"velocity_local_mps\":{}}},\"sun\":{},             \"env\":{{\"wind_speed_mps\":{},\"forest_cover\":{},\"grass_cover\":{},\"stream_dist_m\":{},\"lake_dist_m\":{},\"ground_orthometric_m\":{}}},             \"motion\":{{\"phase\":{},\"utc_ms\":{},\"bird_pos_local\":{}}},\"origin_epoch\":{},\"camera_geo\":{{\"lat_deg\":{},\"lon_deg\":{}}}}}",
            self.schema_version, self.frame_seq, self.utc_ms, self.subject_id,
            opt_f(self.subject.geo.map(|g| g.lat_deg)), opt_f(self.subject.geo.map(|g| g.lon_deg)),
            opt_f(self.subject.height.ellipsoidal_m), opt_f(self.subject.height.orthometric_m),
            opt_f(self.subject.height.agl_m), opt_v(self.subject.velocity_local_mps),
            self.camera_yaw_rad, self.camera_pitch_rad, opt_v(self.camera_velocity_local_mps),
            sun,
            opt_f(self.env.wind_speed_mps), opt_f(self.env.forest_cover), opt_f(self.env.grass_cover),
            opt_f(self.env.stream_dist_m), opt_f(self.env.lake_dist_m), opt_f(self.env.ground_orthometric_m),
            opt_f(self.motion.phase),
            self.motion.utc_ms.map(|v| v.to_string()).unwrap_or_else(|| "null".into()),
            opt_v(self.motion.bird_pos_local), self.origin.epoch,
            opt_f(self.camera_geo.map(|g| g.lat_deg)), opt_f(self.camera_geo.map(|g| g.lon_deg)))
    }
}

/// Terrain seam (02): async tile fetch yields immutable snapshots;
/// the render thread only consumes finished snapshots (no zero-copy claims,
/// no command buffers over postMessage). Missing tile = explicit None.
#[derive(Clone, Debug, PartialEq)]
pub struct TerrainSnapshot {
    pub tile_id: String,
    pub center: GeoCoord,
    pub ground_orthometric_m: Option<f64>,
    pub water_mask: Option<f64>, // 0..=1
    pub forest_cover: Option<f64>,
    pub fetched_utc_ms: i64,
}

#[derive(Clone, Debug, PartialEq)]
pub struct FlightLookahead {
    pub utc_ms: i64,
    pub current: GeoCoord,
    pub velocity_local_mps: Option<[f64; 3]>,
    pub future_waypoints: Vec<GeoCoord>,
}

/// Sky seam (03): CPU lighting snapshot first (replaces sun_phase slider);
/// HDR LUT pass is a later, separately-approved step.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct LightingSnapshot {
    pub sun: SunState,
    pub exposure: f64,
    pub fog_density: f64,
    pub ambient_rgb: [f64; 3],
}

/// Water seam (07): pure function of WorldState + lighting; no GPU state,
/// no coupling to science (09). Output feeds the fragment shader uniforms.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct WaterParams {
    pub fresnel_f0: f64, // physical constant for water, not an env measurement
    pub roughness: Option<f64>, // None when wind unknown — shader uses its documented fallback, flagged
    pub sky_reflect_rgb: Option<[f64; 3]>, // None until sky LightingSnapshot wired
    pub lake_dist_m: Option<f64>,
}

pub fn water_params(env: &EnvironmentState, lighting: Option<LightingSnapshot>) -> WaterParams {
    WaterParams {
        fresnel_f0: 0.02,
        roughness: env.wind_speed_mps.map(|w| (0.05 + w * 0.02).clamp(0.05, 0.6)),
        sky_reflect_rgb: lighting.map(|l| l.ambient_rgb),
        lake_dist_m: env.lake_dist_m,
    }
}

/// Science seam (09): CPU-only counting/dedup verdicts. No GPU buffers.
/// Conclusion stays "false-prosperity unconfirmed" unless evidence changes.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ScienceVerdict { Confirmed, Unconfirmed }

/// 09 contract (CPU only; there is no GPU buffer to delete — the earlier
/// station draft inventing one is superseded by this). Input: deduplicated
/// observation counts for the SCIENCE 6 species. Output verdict + reason.
/// Experience 9-species counts must never enter this struct.
#[derive(Clone, Debug, PartialEq)]
pub struct ScienceInput {
    pub species_scope: u32, // must == SCIENCE_SPECIES (6)
    pub tracks: u64,
    pub detections: u64,
    pub in_circle: u64,
}
#[derive(Clone, Debug, PartialEq)]
pub struct ScienceOutput {
    pub verdict: ScienceVerdict,
    pub reason: &'static str,
}
pub fn science_verdict(input: &ScienceInput) -> ScienceOutput {
    if input.species_scope != SCIENCE_SPECIES {
        return ScienceOutput { verdict: ScienceVerdict::Unconfirmed,
            reason: "scope mismatch: science is 6 species, experience 9 must not mix" };
    }
    // Current evidence: false-prosperity unconfirmed, no cross-species robust window.
    ScienceOutput { verdict: ScienceVerdict::Unconfirmed,
        reason: "false-prosperity unconfirmed on current evidence" }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn origin_local_axes() {
        let o = FloatingOrigin::new(GeoCoord{lat_deg:62.0,lon_deg:30.0}, Some(100.0));
        let east = o.to_local(GeoCoord{lat_deg:62.0,lon_deg:30.01}, Some(110.0));
        assert!(east.east_m > 500.0 && east.up_m == Some(10.0) && east.south_m.abs() < 1.0);
        let north = o.to_local(GeoCoord{lat_deg:62.01,lon_deg:30.0}, Some(100.0));
        assert!(north.south_m < -1000.0); // north is -Z (south positive)
    }
    #[test]
    fn reanchor_shift_consistent() {
        let mut o = FloatingOrigin::new(GeoCoord{lat_deg:62.0,lon_deg:30.0}, None);
        let far = GeoCoord{lat_deg:62.05,lon_deg:30.0};
        assert!(o.needs_reanchor(far));
        o.reanchor(far, None); // height unknown stays unknown, no invented orthometric
        assert_eq!(o.to_local(far, None), LocalPos{east_m:0.0, up_m:None, south_m:0.0});
    }
    #[test]
    fn forward_not_mirrored() {
        // yaw=+90deg must face -X (west) under the shared convention.
        let f = camera_forward(std::f64::consts::FRAC_PI_2, 0.0);
        assert!(f[0] < -0.99 && f[2].abs() < 1e-9);
    }
    #[test]
    fn velocity_none_on_bad_dt() {
        assert_eq!(diff_velocity_local([0.0;3],[1.0;3],0.0), None);
        assert_eq!(diff_velocity_local([0.0;3],[2.0,0.0,0.0],2.0), Some([1.0,0.0,0.0]));
    }
    #[test]
    fn unknown_env_stays_none() {
        let e = EnvironmentState::default();
        assert!(e.forest_cover.is_none() && e.lake_dist_m.is_none());
        let w = water_params(&e, None);
        assert!(w.lake_dist_m.is_none() && w.roughness.is_none() && w.sky_reflect_rgb.is_none());
        let bad = ScienceInput{species_scope:9,tracks:0,detections:0,in_circle:0};
        assert_eq!(science_verdict(&bad).verdict, ScienceVerdict::Unconfirmed);
    }
    #[test]
    fn lon_wrap() { assert_eq!(wrap_lon_deg(190.0), Some(-170.0)); assert_eq!(wrap_lon_deg(-190.0), Some(170.0)); assert_eq!(wrap_lon_deg(f64::INFINITY), None); }
}
