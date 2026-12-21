//! 03 sky: CPU LightingSnapshot replacing the sun_phase slider.
//! Pure function of real lat/lon + UTC (NOAA fractional-year approximation,
//! ~0.01 rad class accuracy; not an ephemeris). Axis: [east, up, south],
//! azimuth from north clockwise. Colour temperature / fog colour are an
//! ARTISTIC mapping of solar elevation, explicitly not measurements.
//! Integration (single writer): app.rs sun_phase field/set_sun_phase and
//! EnvironmentLighting::for_phase(sun_phase,..) call site switch to
//! lighting_snapshot(subject_geo, utc_ms); slider kept only as a debug
//! override that must be labelled as such in UI, never as real time.

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct CpuLighting {
    pub elevation_rad: f64,
    pub azimuth_rad: f64, // from north, clockwise, [0, 2pi)
    pub direction_local: [f64; 3], // toward sun [east, up, south], unit
    pub is_night: bool,            // elevation < -0.1047 rad (-6 deg, civil twilight end)
    pub twilight: f64,             // 0 day .. 1 deep night (artistic ramp)
    pub color_temp_k: f64,         // artistic mapping, see header
    pub fog_rgb: [f64; 3],         // artistic mapping, linear-ish 0..1
    pub ambient_rgb: [f64; 3],
    pub exposure: f64,
}

fn day_of_year_and_hour(utc_ms: i64) -> (f64, f64) {
    // Civil-from-days (Howard Hinnant algorithm), no chrono dependency.
    let days = utc_ms.div_euclid(86_400_000);
    let ms_day = utc_ms.rem_euclid(86_400_000) as f64;
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z.rem_euclid(146_097);
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let y = yoe + era * 400;
    let doy_era = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy_era + 2) / 153;
    let d = doy_era - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let year = if m <= 2 { y + 1 } else { y };
    let leap = (year % 4 == 0 && year % 100 != 0) || year % 400 == 0;
    const CUM: [i64; 12] = [0,31,59,90,120,151,181,212,243,273,304,334];
    let mut doy = CUM[(m - 1) as usize] + d;
    if leap && m > 2 { doy += 1; }
    (doy as f64, ms_day / 3_600_000.0)
}

/// None on non-finite / out-of-range input — never a fabricated noon.
pub fn lighting_snapshot(lat_deg: f64, lon_deg: f64, utc_ms: i64) -> Option<CpuLighting> {
    if !lat_deg.is_finite() || !lon_deg.is_finite() || lat_deg.abs() > 90.0 { return None; }
    let lon = {
        let mut l = lon_deg % 360.0;
        if l > 180.0 { l -= 360.0; } if l <= -180.0 { l += 360.0; } l
    };
    let (doy, hour_utc) = day_of_year_and_hour(utc_ms);
    let gamma = 2.0 * std::f64::consts::PI / 365.0 * (doy - 1.0 + (hour_utc - 12.0) / 24.0);
    let eqtime_min = 229.18 * (0.000_075 + 0.001_868 * gamma.cos() - 0.032_077 * gamma.sin()
        - 0.014_615 * (2.0 * gamma).cos() - 0.040_849 * (2.0 * gamma).sin());
    let decl = 0.006_918 - 0.399_912 * gamma.cos() + 0.070_257 * gamma.sin()
        - 0.006_758 * (2.0 * gamma).cos() + 0.000_907 * (2.0 * gamma).sin()
        - 0.002_697 * (3.0 * gamma).cos() + 0.001_48 * (3.0 * gamma).sin();
    // True solar time (minutes), timezone = UTC so offset is longitude only.
    let tst = (hour_utc * 60.0 + eqtime_min + 4.0 * lon).rem_euclid(1440.0);
    let mut ha_deg = tst / 4.0 - 180.0; // hour angle, negative morning
    if ha_deg < -180.0 { ha_deg += 360.0; }
    let ha = ha_deg.to_radians();
    let lat = lat_deg.to_radians();
    let cos_zen = (lat.sin() * decl.sin() + lat.cos() * decl.cos() * ha.cos()).clamp(-1.0, 1.0);
    let elevation = std::f64::consts::FRAC_PI_2 - cos_zen.acos();
    // Azimuth from north clockwise (NOAA); atan2 form is stable at noon.
    let az = (ha.sin()).atan2(ha.cos() * lat.sin() - decl.tan() * lat.cos())
        + std::f64::consts::PI;
    let azimuth = az.rem_euclid(2.0 * std::f64::consts::PI);
    let (se, ce) = (elevation.sin(), elevation.cos());
    let direction_local = [ce * azimuth.sin(), se, -ce * azimuth.cos()];
    let elev_deg = elevation.to_degrees();
    let twilight = ((6.0 - elev_deg) / 18.0).clamp(0.0, 1.0); // 0 at +6deg, 1 at -12deg
    let dawn = (-(elev_deg.abs()) / 6.0).exp(); // peaks at horizon
    let lerp = |a: f64, b: f64, t: f64| a + (b - a) * t;
    let fog_rgb = [
        lerp(lerp(0.62, 0.85, dawn), 0.03, twilight),
        lerp(lerp(0.70, 0.55, dawn), 0.04, twilight),
        lerp(lerp(0.82, 0.38, dawn), 0.09, twilight),
    ];
    Some(CpuLighting {
        elevation_rad: elevation,
        azimuth_rad: azimuth,
        direction_local,
        is_night: elev_deg < -6.0,
        twilight,
        color_temp_k: lerp(1800.0, 6500.0, ((elev_deg + 2.0) / 42.0).clamp(0.0, 1.0)),
        fog_rgb,
        ambient_rgb: [fog_rgb[0] * 0.55, fog_rgb[1] * 0.55, fog_rgb[2] * 0.6],
        exposure: lerp(1.15, 0.55, twilight),
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    fn ms(y: i64, mo: i64, d: i64, h: i64) -> i64 {
        // days-from-civil inverse, test-only
        let y2 = if mo <= 2 { y - 1 } else { y };
        let era = y2.div_euclid(400);
        let yoe = y2.rem_euclid(400);
        let mp = if mo > 2 { mo - 3 } else { mo + 9 };
        let doy = (153 * mp + 2) / 5 + d - 1;
        let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
        (era * 146_097 + doe - 719_468) * 86_400_000 + h * 3_600_000
    }
    #[test]
    fn equator_equinox_noon_high_midnight_night() {
        let noon = lighting_snapshot(0.0, 0.0, ms(2026, 3, 20, 12)).unwrap();
        assert!(noon.elevation_rad.to_degrees() > 80.0, "{}", noon.elevation_rad.to_degrees());
        assert!(!noon.is_night);
        let mid = lighting_snapshot(0.0, 0.0, ms(2026, 3, 20, 0)).unwrap();
        assert!(mid.elevation_rad < -1.2 && mid.is_night);
    }
    #[test]
    fn helsinki_summer_vs_winter_noon() {
        let summer = lighting_snapshot(60.17, 24.94, ms(2026, 6, 21, 10)).unwrap();
        let winter = lighting_snapshot(60.17, 24.94, ms(2026, 12, 21, 10)).unwrap();
        assert!(summer.elevation_rad.to_degrees() > 45.0);
        assert!(winter.elevation_rad.to_degrees() < 12.0);
        assert!(winter.elevation_rad < summer.elevation_rad);
    }
    #[test]
    fn morning_east_afternoon_west_and_unit_dir() {
        let am = lighting_snapshot(60.17, 24.94, ms(2026, 6, 21, 4)).unwrap();
        let pm = lighting_snapshot(60.17, 24.94, ms(2026, 6, 21, 16)).unwrap();
        assert!(am.direction_local[0] > 0.3, "morning sun in east: {:?}", am.direction_local);
        assert!(pm.direction_local[0] < -0.3, "afternoon sun in west: {:?}", pm.direction_local);
        let n: f64 = am.direction_local.iter().map(|v| v * v).sum::<f64>().sqrt();
        assert!((n - 1.0).abs() < 1e-9);
        // noon sun in northern hemisphere is to the south => +south component
        let noon = lighting_snapshot(60.17, 24.94, ms(2026, 6, 21, 10)).unwrap();
        assert!(noon.direction_local[2] > 0.3);
    }
    #[test]
    fn invalid_is_none_and_lon_wraps() {
        assert!(lighting_snapshot(f64::NAN, 0.0, 0).is_none());
        assert!(lighting_snapshot(91.0, 0.0, 0).is_none());
        let a = lighting_snapshot(10.0, 190.0, ms(2026, 3, 20, 12)).unwrap();
        let b = lighting_snapshot(10.0, -170.0, ms(2026, 3, 20, 12)).unwrap();
        assert!((a.elevation_rad - b.elevation_rad).abs() < 1e-12);
    }
}
