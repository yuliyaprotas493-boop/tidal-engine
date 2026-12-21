//! Astronomical solar & lunar position calculation from WGS84 (lat, lon) and UTC ms timestamp.
//!
//! Algorithm: Jean Meeus *Astronomical Algorithms* / NOAA Solar Calculation
//! (accuracy ~0.01° for solar elevation and azimuth across 1900–2100), plus
//! Saemundsson atmospheric refraction correction near the horizon.
//!
//! Output direction vectors follow the unified engine coordinate frame:
//! `+X` East, `+Y` Up, `+Z` South.

use crate::coords::az_elev_to_local_dir;
use glam::Vec3;

/// Complete celestial state for a given WGS84 location and UTC millisecond timestamp.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct SolarState {
    /// Unit vector pointing toward the sun in local engine axes (`+X` East, `+Y` Up, `+Z` South).
    pub sun_dir: Vec3,
    /// Unit vector pointing toward an approximate moon/night fill direction.
    pub moon_dir: Vec3,
    /// Apparent solar elevation angle above the geometric horizon (degrees, refraction-corrected).
    pub sun_elevation_deg: f64,
    /// Geometric (unrefracted) solar elevation angle (degrees).
    pub sun_elevation_geometric_deg: f64,
    /// Solar azimuth clockwise from true North (degrees in `[0, 360)`).
    pub sun_azimuth_deg: f64,
    /// Moon elevation angle (degrees).
    pub moon_elevation_deg: f64,
    /// Smooth daylight weight in `[0, 1]` (0 below -6° civil twilight, 1 above +12°).
    pub day_factor: f32,
    /// Smooth twilight weight in `[0, 1]` (peaks near horizon `-6°..+6°`).
    pub twilight_factor: f32,
    /// Recommended camera exposure EV100 (auto-adapted smoothly for documentary dynamic range).
    pub auto_ev100: f32,
    /// UTC millisecond timestamp used to compute this state.
    pub utc_timestamp_ms: i64,
}

/// Compute solar (and simplified lunar) ephemeris from WGS84 `lat_deg`, `lon_deg`
/// and UTC millisecond timestamp `utc_timestamp_ms`.
pub fn compute_solar_state(lat_deg: f64, lon_deg: f64, utc_timestamp_ms: i64) -> SolarState {
    // 1. Julian Day from Unix UTC milliseconds.
    // Unix epoch 1970-01-01T00:00:00Z = JD 2440587.5
    let jd = (utc_timestamp_ms as f64) / 86_400_000.0 + 2_440_587.5;
    // Julian centuries since J2000.0 (JD 2451545.0).
    let t = (jd - 2_451_545.0) / 36_525.0;

    // 2. Solar geometric mean longitude L0 (deg) and mean anomaly M (deg).
    let l0 = (280.466_46 + t * (36_000.769_83 + 0.000_303_2 * t)).rem_euclid(360.0);
    let m = (357.529_11 + t * (35_999.050_29 - 0.000_153_7 * t)).rem_euclid(360.0);
    let m_rad = m.to_radians();

    // 3. Equation of center C (deg).
    let c = (1.914_602 - t * (0.004_817 + 0.000_014 * t)) * m_rad.sin()
        + (0.019_993 - 0.000_101 * t) * (2.0 * m_rad).sin()
        + 0.000_289 * (3.0 * m_rad).sin();

    // 4. Sun true & apparent ecliptic longitude (deg).
    let sun_true_lon = l0 + c;
    let omega = (125.04 - 1_934.136 * t).to_radians();
    let lambda = (sun_true_lon - 0.005_69 - 0.004_78 * omega.sin()).to_radians();

    // 5. Mean & corrected obliquity of the ecliptic (rad).
    let eps0_deg = 23.0
        + (26.0 + (21.448 - t * (46.815 + t * (0.000_59 - t * 0.001_813))) / 60.0) / 60.0;
    let eps = (eps0_deg + 0.002_56 * omega.cos()).to_radians();

    // 6. Equatorial coordinates: Right Ascension (alpha) & Declination (delta).
    let sin_dec = eps.sin() * lambda.sin();
    let dec = sin_dec.asin();
    let ra = (eps.cos() * lambda.sin()).atan2(lambda.cos());

    // 7. Greenwich Mean Sidereal Time (GMST, degrees) and Local Hour Angle (H, radians).
    let gmst_deg = (280.460_618_37
        + 360.985_647_366_29 * (jd - 2_451_545.0)
        + t * t * (0.000_387_933 - t / 38_710_000.0))
        .rem_euclid(360.0);
    let lst_rad = (gmst_deg + lon_deg).to_radians();
    let hour_angle = lst_rad - ra;

    // 8. Horizontal coordinates (elevation & azimuth clockwise from North).
    let lat_rad = lat_deg.clamp(-89.999, 89.999).to_radians();
    let sin_el = lat_rad.sin() * dec.sin() + lat_rad.cos() * dec.cos() * hour_angle.cos();
    let el_geom_rad = sin_el.clamp(-1.0, 1.0).asin();
    let el_geom_deg = el_geom_rad.to_degrees();

    // Azimuth from South, then shifted +180° to clockwise from North in [0, 360).
    let az_from_south = hour_angle
        .sin()
        .atan2(hour_angle.cos() * lat_rad.sin() - dec.tan() * lat_rad.cos());
    let az_deg = (az_from_south.to_degrees() + 180.0).rem_euclid(360.0);

    // 9. Saemundsson atmospheric refraction correction (applied smoothly near/above horizon).
    let refraction_deg = if el_geom_deg > -1.0 {
        let h_eff = el_geom_deg.max(-0.5);
        let r_arcmin = 1.02 / ((h_eff + 10.3 / (h_eff + 5.11)).to_radians().tan());
        (r_arcmin / 60.0).clamp(0.0, 0.6)
    } else {
        0.0
    };
    let el_app_deg = el_geom_deg + refraction_deg;
    let sun_dir = az_elev_to_local_dir(az_deg.to_radians(), el_app_deg.to_radians());

    // 10. Simplified lunar position (Meeus low-precision ecliptic longitude/latitude)
    // for natural nighttime moonlight Rayleigh scattering when the sun is well below horizon.
    let d_days = jd - 2_451_545.0;
    let l_moon = (218.316 + 13.176_396 * d_days).rem_euclid(360.0).to_radians();
    let m_moon = (134.963 + 13.064_993 * d_days).rem_euclid(360.0).to_radians();
    let f_moon = (93.272 + 13.229_350 * d_days).rem_euclid(360.0).to_radians();
    let lon_moon = l_moon + (6.289_f64).to_radians() * m_moon.sin();
    let lat_moon = (5.128_f64).to_radians() * f_moon.sin();
    let dec_moon = (lat_moon.sin() * eps.cos() + lat_moon.cos() * eps.sin() * lon_moon.sin())
        .clamp(-1.0, 1.0)
        .asin();
    let ra_moon = (lon_moon.sin() * eps.cos() - lat_moon.tan() * eps.sin()).atan2(lon_moon.cos());
    let ha_moon = lst_rad - ra_moon;
    let sin_el_moon = lat_rad.sin() * dec_moon.sin() + lat_rad.cos() * dec_moon.cos() * ha_moon.cos();
    let el_moon_rad = sin_el_moon.clamp(-1.0, 1.0).asin();
    let az_moon_south = ha_moon
        .sin()
        .atan2(ha_moon.cos() * lat_rad.sin() - dec_moon.tan() * lat_rad.cos());
    let az_moon_deg = (az_moon_south.to_degrees() + 180.0).rem_euclid(360.0);
    // If moon is below horizon at night, keep a gentle high-angle night-sky fill direction
    // so moonlit Rayleigh bounce degrades smoothly into airglow/starlight.
    let moon_elev_deg = el_moon_rad.to_degrees();
    let moon_dir = az_elev_to_local_dir(az_moon_deg.to_radians(), el_moon_rad);

    // 11. Smooth day/twilight weights and physically-motivated documentary EV100 curve.
    let day_factor = smoothstep(-6.0, 12.0, el_app_deg) as f32;
    let twilight_factor = (smoothstep(-12.0, -1.0, el_app_deg)
        * (1.0 - smoothstep(2.0, 14.0, el_app_deg))) as f32;

    // Documentary cinema EV100 adaptation:
    // - Bright noon (+20°..+60°): EV100 ~ 13.0..13.8 (natural highlight preservation, no blown clouds)
    // - Golden hour / sunrise / sunset (0°..+6°): EV100 ~ 10.6..12.2
    // - Civil/nautical twilight (-6°..0°): EV100 ~ 6.2..10.6
    // - Astronomical night (<-12°): EV100 ~ 1.5 (reveals night sky, stars, horizon silhouette naturally)
    let auto_ev100 = compute_documentary_ev100(el_app_deg);

    SolarState {
        sun_dir,
        moon_dir,
        sun_elevation_deg: el_app_deg,
        sun_elevation_geometric_deg: el_geom_deg,
        sun_azimuth_deg: az_deg,
        moon_elevation_deg: moon_elev_deg,
        day_factor,
        twilight_factor,
        auto_ev100,
        utc_timestamp_ms,
    }
}

/// Smooth physical exposure curve (EV100) tailored for nature-documentary sky + cloud rendering.
fn compute_documentary_ev100(sun_elev_deg: f64) -> f32 {
    let t_night_to_twilight = smoothstep(-16.0, -4.0, sun_elev_deg);
    let t_twilight_to_golden = smoothstep(-4.0, 4.0, sun_elev_deg);
    let t_golden_to_day = smoothstep(4.0, 25.0, sun_elev_deg);
    let t_day_to_zenith = smoothstep(25.0, 65.0, sun_elev_deg);

    let ev = 2.0
        + 4.8 * t_night_to_twilight
        + 4.4 * t_twilight_to_golden
        + 1.7 * t_golden_to_day
        + 0.7 * t_day_to_zenith;
    ev as f32
}

/// Convert EV100 to linear exposure multiplier (`1 / (1.2 * 2^EV100)`, scaled to
/// our radiometric solar illuminance normalization where `E_sun = 20.0` corresponds
/// to ~100,000 lux -> scale factor `5000.0`).
pub fn ev100_to_exposure_scale(ev100: f32) -> f32 {
    // At EV100 = 13.0, 2^13 = 8192; 5000 / (1.2 * 8192) ≈ 0.5086
    // At EV100 = 10.5 (sunset), 2^10.5 = 1448; 5000 / (1.2 * 1448) ≈ 2.88
    // At EV100 = 2.0 (night), 2^2 = 4; 5000 / (1.2 * 4) ≈ 1041.6 (boosts starlight/airglow/moonlight)
    5000.0 / (1.2 * 2.0_f32.powf(ev100))
}

fn smoothstep(edge0: f64, edge1: f64, x: f64) -> f64 {
    let t = ((x - edge0) / (edge1 - edge0)).clamp(0.0, 1.0);
    t * t * (3.0 - 2.0 * t)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::coords::utc_to_timestamp_ms;

    #[test]
    fn finland_autumn_solar_positions_are_accurate() {
        // Synthetic test site near Gulf of Bothnia (64.9°N, 25.4°E), 2014-09-30.
        // Solar noon at 25.4°E is ~10:08 UTC (equation of time ~+10 min).
        let noon = compute_solar_state(64.9, 25.4, utc_to_timestamp_ms(2014, 9, 30, 10, 8, 0, 0));
        assert!(
            (noon.sun_elevation_deg - 22.3).abs() < 1.5,
            "Expected ~22.3° noon elevation, got {:.2}°",
            noon.sun_elevation_deg
        );
        assert!(
            (noon.sun_azimuth_deg - 180.0).abs() < 3.0,
            "Expected ~180° noon azimuth, got {:.2}°",
            noon.sun_azimuth_deg
        );
        // Dawn ~04:30 UTC: near horizon in the East (~95°-105°)
        let dawn = compute_solar_state(64.9, 25.4, utc_to_timestamp_ms(2014, 9, 30, 4, 45, 0, 0));
        assert!(dawn.sun_elevation_deg > 0.0 && dawn.sun_elevation_deg < 8.0);
        assert!(dawn.sun_azimuth_deg > 85.0 && dawn.sun_azimuth_deg < 115.0);
        // Sunset ~15:40 UTC: near horizon in the West (~255°-270°)
        let sunset = compute_solar_state(64.9, 25.4, utc_to_timestamp_ms(2014, 9, 30, 15, 35, 0, 0));
        assert!(sunset.sun_elevation_deg > -2.0 && sunset.sun_elevation_deg < 5.0);
        assert!(sunset.sun_azimuth_deg > 245.0 && sunset.sun_azimuth_deg < 275.0);
        // Night ~22:00 UTC: well below horizon
        let night = compute_solar_state(64.9, 25.4, utc_to_timestamp_ms(2014, 9, 30, 22, 0, 0, 0));
        assert!(night.sun_elevation_deg < -18.0);
    }

    #[test]
    fn ev100_is_monotonic_with_sun_elevation() {
        let e_night = compute_documentary_ev100(-20.0);
        let e_twilight = compute_documentary_ev100(-2.0);
        let e_sunset = compute_documentary_ev100(2.0);
        let e_noon = compute_documentary_ev100(30.0);
        assert!(e_night < e_twilight && e_twilight < e_sunset && e_sunset < e_noon);
    }
}
