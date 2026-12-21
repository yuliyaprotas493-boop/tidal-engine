//! Coordinate, height, and time conventions for Workstation 03 (`tidal-sky`).
//!
//! Strictly adheres to the 《潮汐重影》 Multi-Workstation Unified Convention:
//! - Geographic coordinates: WGS84 (`f64`, degrees).
//! - Time: UTC millisecond timestamp (`i64`, milliseconds since 1970-01-01T00:00:00Z).
//! - Distance: metres (`m`); speed: metres per second (`m/s`).
//! - Global coordinates: `f64` double precision; local render coordinates: `f32`.
//! - Local coordinate axes: `+X` East, `+Y` Up, `+Z` South (right-handed).
//! - Heights: explicitly separates ellipsoidal height (WGS84), mean sea level
//!   altitude (MSL / orthometric), and above-ground-level height (AGL).

use glam::{DVec3, Vec3};

/// WGS84 semi-major axis in metres.
pub const WGS84_A_M: f64 = 6_378_137.0;
/// WGS84 flattening.
pub const WGS84_F: f64 = 1.0 / 298.257_223_563;
/// WGS84 first eccentricity squared.
pub const WGS84_E2: f64 = WGS84_F * (2.0 - WGS84_F);

/// Explicit separation of vertical height datums (metres, `f64`).
///
/// Prevents conflating GPS ellipsoidal height with MSL or AGL height.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct HeightSample {
    /// Height above the WGS84 reference ellipsoid (metres). Raw GPS/Movebank altitude.
    pub ellipsoidal_height_m: f64,
    /// Height above Mean Sea Level / geoid (metres). Used for atmospheric pressure/density.
    pub altitude_msl_m: f64,
    /// Height above local terrain/water surface (metres). Used for ground clearance & low-layer fog.
    pub altitude_agl_m: f64,
}

impl HeightSample {
    /// Construct from known MSL altitude, ground elevation (MSL), and geoid undulation `N`.
    /// `ellipsoidal_height_m = altitude_msl_m + geoid_undulation_m`.
    /// `altitude_agl_m = altitude_msl_m - ground_elevation_msl_m`.
    pub fn from_msl(altitude_msl_m: f64, ground_elevation_msl_m: f64, geoid_undulation_m: f64) -> Self {
        Self {
            ellipsoidal_height_m: altitude_msl_m + geoid_undulation_m,
            altitude_msl_m,
            altitude_agl_m: altitude_msl_m - ground_elevation_msl_m,
        }
    }

    /// Atmospheric evaluation altitude in kilometres above sea level, clamped to `[0.0, 99.0]`.
    pub fn atmosphere_altitude_km(&self) -> f32 {
        (self.altitude_msl_m.max(0.0) / 1000.0).min(99.0) as f32
    }
}

/// WGS84 geographic coordinate with explicit height separation.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Wgs84Position {
    /// Geodetic latitude in degrees (`[-90.0, 90.0]`, positive North).
    pub lat_deg: f64,
    /// Geodetic longitude in degrees (`[-180.0, 180.0]`, positive East).
    pub lon_deg: f64,
    /// Explicitly separated vertical heights (metres).
    pub height: HeightSample,
}

impl Wgs84Position {
    /// Convert WGS84 geodetic coordinates to Earth-Centered Earth-Fixed (ECEF, metres, `f64`).
    pub fn to_ecef_m(&self) -> DVec3 {
        let lat = self.lat_deg.to_radians();
        let lon = self.lon_deg.to_radians();
        let sin_lat = lat.sin();
        let cos_lat = lat.cos();
        let n = WGS84_A_M / (1.0 - WGS84_E2 * sin_lat * sin_lat).sqrt();
        let h = self.height.ellipsoidal_height_m;
        DVec3::new(
            (n + h) * cos_lat * lon.cos(),
            (n + h) * cos_lat * lon.sin(),
            (n * (1.0 - WGS84_E2) + h) * sin_lat,
        )
    }

    /// Convert a global WGS84 position into local rendering coordinates (`f32`, metres)
    /// relative to a double-precision `origin`, using the unified engine axes:
    /// `+X` East, `+Y` Up, `+Z` South.
    pub fn to_local_eus_m(&self, origin: &Wgs84Position) -> Vec3 {
        let delta = self.to_ecef_m() - origin.to_ecef_m();
        let lat = origin.lat_deg.to_radians();
        let lon = origin.lon_deg.to_radians();
        let sin_lat = lat.sin();
        let cos_lat = lat.cos();
        let sin_lon = lon.sin();
        let cos_lon = lon.cos();

        let east = -sin_lon * delta.x + cos_lon * delta.y;
        let north = -sin_lat * cos_lon * delta.x - sin_lat * sin_lon * delta.y + cos_lat * delta.z;
        let up = cos_lat * cos_lon * delta.x + cos_lat * sin_lon * delta.y + sin_lat * delta.z;

        // Unified local axes: +X East, +Y Up, +Z South (-North).
        Vec3::new(east as f32, up as f32, (-north) as f32)
    }
}

/// Convert astronomical azimuth (clockwise from North, radians) and elevation
/// (above horizon, radians) into the unified local direction vector
/// (`+X` East, `+Y` Up, `+Z` South).
pub fn az_elev_to_local_dir(azimuth_rad: f64, elevation_rad: f64) -> Vec3 {
    let cos_el = elevation_rad.cos();
    let east = cos_el * azimuth_rad.sin();
    let up = elevation_rad.sin();
    let south = -cos_el * azimuth_rad.cos();
    Vec3::new(east as f32, up as f32, south as f32).normalize()
}

/// Helper to convert UTC calendar date/time into UTC millisecond timestamp (`i64`).
/// Uses Howard Hinnant's civil-from-days algorithm (valid for all proleptic Gregorian dates).
pub fn utc_to_timestamp_ms(
    year: i32,
    month: u32,
    day: u32,
    hour: u32,
    minute: u32,
    second: u32,
    millis: u32,
) -> i64 {
    let y = year as i64 - if month <= 2 { 1 } else { 0 };
    let era = if y >= 0 { y } else { y - 399 } / 400;
    let yoe = (y - era * 400) as u64;
    let m = month as u64;
    let d = day as u64;
    let doy = (153 * (if m > 2 { m - 3 } else { m + 9 }) + 2) / 5 + d - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    let days_since_epoch = era * 146_097 + doe as i64 - 719_468;
    let secs = days_since_epoch * 86_400
        + hour as i64 * 3_600
        + minute as i64 * 60
        + second as i64;
    secs * 1_000 + millis as i64
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn height_separation_is_explicit() {
        // E.g. Finland geoid undulation ~+20 m, terrain at 15 m MSL, bird at 115 m MSL.
        let h = HeightSample::from_msl(115.0, 15.0, 20.0);
        assert!((h.altitude_msl_m - 115.0).abs() < 1e-9);
        assert!((h.altitude_agl_m - 100.0).abs() < 1e-9);
        assert!((h.ellipsoidal_height_m - 135.0).abs() < 1e-9);
    }

    #[test]
    fn az_elev_matches_engine_axes() {
        // North (az=0) -> -Z
        let n = az_elev_to_local_dir(0.0, 0.0);
        assert!(n.z < -0.999 && n.x.abs() < 1e-5 && n.y.abs() < 1e-5);
        // East (az=90) -> +X
        let e = az_elev_to_local_dir(std::f64::consts::FRAC_PI_2, 0.0);
        assert!(e.x > 0.999 && n.y.abs() < 1e-5);
        // South (az=180) -> +Z
        let s = az_elev_to_local_dir(std::f64::consts::PI, 0.0);
        assert!(s.z > 0.999);
    }

    #[test]
    fn utc_epoch_and_known_date() {
        assert_eq!(utc_to_timestamp_ms(1970, 1, 1, 0, 0, 0, 0), 0);
        // 2014-09-30T12:00:00Z = 1412078400000 ms
        assert_eq!(
            utc_to_timestamp_ms(2014, 9, 30, 12, 0, 0, 0),
            1_412_078_400_000
        );
    }
}
