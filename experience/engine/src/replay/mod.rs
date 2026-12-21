//! Historical UTC replay for the independently located 3104 goose record.
//!
//! The primary source is the 23-fix, approximately 30-minute CSV. The bundled
//! 12-fix JSON is retained as a separately named hourly downsample; the two
//! distance totals are never combined.

pub mod replay_follow;

pub use replay_follow::{
    FollowCamera, FollowCameraConfig, FollowPose, EndPolicy, ReplayLayout, Timeline,
};

use serde_json::Value;

// Public repository build: the tracked-bird trajectory dataset is private and
// is NOT bundled here. The placeholders below are clearly synthetic (epoch+1 s,
// null island, 2 fixes) so the field renderer still boots without any real
// tracking data; replace them with your own CSV / JSON to enable replay.
const FULL_3104_CSV: &str = "\
timestamp_utc,lat,lon,height_above_ellipsoid_m,heading_deg,dist_from_prev_km,derived_speed_kmh
1970-01-01 00:00:01.000,0.0000000,0.0000000,,0,,
1970-01-01 00:00:02.000,0.0001000,0.0001000,,0,,
";
const HOURLY_3104_JSON: &str = "[]";

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct GeoFix {
    pub utc_ms: i64,
    pub lat_deg: f64,
    pub lon_deg: f64,
    pub height_m: Option<f64>,
    /// The 23-fix CSV does not include original event IDs, so this stays None.
    pub event_id: Option<u64>,
    pub gap_before: bool,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum ReplaySample {
    /// Recorded fix. No interpolation or inferred height was applied.
    Observed(GeoFix),
    /// Great-circle position between adjacent recorded fixes.
    Estimated {
        utc_ms: i64,
        lat_deg: f64,
        lon_deg: f64,
        height_m: Option<f64>,
        from_event: Option<u64>,
        to_event: Option<u64>,
    },
    /// The requested instant lies in a declared data gap; never bridge it.
    NoData { utc_ms: i64 },
}

#[derive(Clone, Debug)]
pub struct Track {
    fixes: Vec<GeoFix>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Direction {
    Forward,
    Reverse,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct ReplayCursor {
    utc_ms: i64,
    direction: Direction,
}

impl GeoFix {
    fn from_json_row(row: &Value) -> Result<Self, String> {
        let a = row.as_array().ok_or("fix row must be an array")?;
        if a.len() != 6 {
            return Err("fix row must have six columns".into());
        }
        let number = |i: usize| {
            a[i].as_f64()
                .ok_or_else(|| format!("invalid numeric column {i}"))
        };
        let utc_ms = number(0)? as i64;
        let lat_deg = number(1)?;
        let lon_deg = number(2)?;
        let height_m = if a[3].is_null() {
            None
        } else {
            Some(number(3)?)
        };
        let event_id = Some(a[4].as_u64().ok_or("invalid event id")?);
        let gap_before = a[5].as_bool().ok_or("invalid gap flag")?;
        Self::checked(utc_ms, lat_deg, lon_deg, height_m, event_id, gap_before)
    }

    fn checked(
        utc_ms: i64,
        lat_deg: f64,
        lon_deg: f64,
        height_m: Option<f64>,
        event_id: Option<u64>,
        gap_before: bool,
    ) -> Result<Self, String> {
        if !utc_ms.is_positive() {
            return Err("fix UTC timestamp must be positive".into());
        }
        if !(-90.0..=90.0).contains(&lat_deg) || !(-180.0..=180.0).contains(&lon_deg) {
            return Err("coordinate outside geographic bounds".into());
        }
        Ok(Self {
            utc_ms,
            lat_deg,
            lon_deg,
            height_m,
            event_id,
            gap_before,
        })
    }
}

impl Track {
    pub fn from_json(json: &str) -> Result<Self, String> {
        let rows: Value = serde_json::from_str(json).map_err(|e| e.to_string())?;
        let fixes = rows
            .as_array()
            .ok_or("track must be an array")?
            .iter()
            .map(GeoFix::from_json_row)
            .collect::<Result<Vec<_>, _>>()?;
        Self::validated(fixes)
    }

    /// Parse the supplied 23-fix UTC CSV. Its source has no event ID column.
    pub fn from_csv(csv: &str) -> Result<Self, String> {
        let mut lines = csv.lines();
        let header = lines.next().ok_or("CSV is empty")?;
        if header.trim() != "timestamp_utc,lat,lon,height_above_ellipsoid_m,heading_deg,dist_from_prev_km,derived_speed_kmh" {
            return Err("unexpected 3104 CSV header".into());
        }
        let mut fixes = Vec::new();
        let mut previous_utc = None;
        for (line_index, line) in lines.enumerate() {
            if line.trim().is_empty() {
                continue;
            }
            let cols: Vec<_> = line.split(',').collect();
            if cols.len() != 7 {
                return Err(format!("CSV row {} must have seven columns", line_index + 2));
            }
            let utc_ms = parse_utc_ms(cols[0])?;
            let parse_num = |index: usize, name: &str| {
                cols[index]
                    .parse::<f64>()
                    .map_err(|e| format!("CSV row {} invalid {name}: {e}", line_index + 2))
            };
            let lat = parse_num(1, "latitude")?;
            let lon = parse_num(2, "longitude")?;
            let height = if cols[3].trim().is_empty() {
                None
            } else {
                Some(parse_num(3, "height")?)
            };
            let gap_before = previous_utc
                .is_some_and(|before: i64| utc_ms - before > 90 * 60 * 1000);
            fixes.push(GeoFix::checked(
                utc_ms, lat, lon, height, None, gap_before,
            )?);
            previous_utc = Some(utc_ms);
        }
        Self::validated(fixes)
    }

    fn validated(fixes: Vec<GeoFix>) -> Result<Self, String> {
        if fixes.len() < 2 {
            return Err("track needs at least two fixes".into());
        }
        if fixes.windows(2).any(|w| w[0].utc_ms >= w[1].utc_ms) {
            return Err("fix UTC timestamps must be strictly increasing".into());
        }
        Ok(Self { fixes })
    }

    pub fn fixes(&self) -> &[GeoFix] {
        &self.fixes
    }
    pub fn start_utc_ms(&self) -> i64 {
        self.fixes[0].utc_ms
    }
    pub fn end_utc_ms(&self) -> i64 {
        self.fixes[self.fixes.len() - 1].utc_ms
    }

    /// Sum spherical segment lengths, excluding edges marked as gaps.
    pub fn distance_km(&self) -> f64 {
        self.fixes
            .windows(2)
            .filter(|w| !w[1].gap_before)
            .map(|w| {
                haversine_km(w[0].lat_deg, w[0].lon_deg, w[1].lat_deg, w[1].lon_deg)
            })
            .sum()
    }

    /// Return measured fixes at their timestamps and great-circle estimates between them.
    /// Height is preserved only at observed fixes; no vertical interpolation is implied.
    pub fn sample(&self, utc_ms: i64) -> ReplaySample {
        let t = utc_ms.clamp(self.start_utc_ms(), self.end_utc_ms());
        match self.fixes.binary_search_by_key(&t, |f| f.utc_ms) {
            Ok(i) => ReplaySample::Observed(self.fixes[i]),
            Err(0) => ReplaySample::Observed(self.fixes[0]),
            Err(i) if i >= self.fixes.len() => {
                ReplaySample::Observed(self.fixes[self.fixes.len() - 1])
            }
            Err(i) => {
                let a = self.fixes[i - 1];
                let b = self.fixes[i];
                if b.gap_before {
                    return ReplaySample::NoData { utc_ms: t };
                }
                let fraction = (t - a.utc_ms) as f64 / (b.utc_ms - a.utc_ms) as f64;
                let (lat_deg, lon_deg) =
                    great_circle(a.lat_deg, a.lon_deg, b.lat_deg, b.lon_deg, fraction);
                ReplaySample::Estimated {
                    utc_ms: t,
                    lat_deg,
                    lon_deg,
                    height_m: None,
                    from_event: a.event_id,
                    to_event: b.event_id,
                }
            }
        }
    }
}

impl ReplayCursor {
    pub fn new(track: &Track) -> Self {
        Self {
            utc_ms: track.start_utc_ms(),
            direction: Direction::Forward,
        }
    }
    pub fn at(track: &Track, utc_ms: i64, direction: Direction) -> Self {
        Self {
            utc_ms: utc_ms.clamp(track.start_utc_ms(), track.end_utc_ms()),
            direction,
        }
    }
    pub fn utc_ms(self) -> i64 {
        self.utc_ms
    }
    pub fn direction(self) -> Direction {
        self.direction
    }
    pub fn seek(&mut self, track: &Track, utc_ms: i64) {
        self.utc_ms = utc_ms.clamp(track.start_utc_ms(), track.end_utc_ms());
    }
    /// Advance by wall-clock milliseconds multiplied by playback rate. Endpoints clamp.
    pub fn advance(&mut self, track: &Track, elapsed_ms: i64, rate: f64) {
        let sign = match self.direction {
            Direction::Forward => 1.0,
            Direction::Reverse => -1.0,
        };
        let signed = elapsed_ms.max(0) as f64 * rate.abs() * sign;
        self.utc_ms = (self.utc_ms as f64 + signed)
            .round()
            .clamp(track.start_utc_ms() as f64, track.end_utc_ms() as f64)
            as i64;
    }
    pub fn sample(self, track: &Track) -> ReplaySample {
        track.sample(self.utc_ms)
    }
}

/// Bundled real 3104 data: 23 fixes at approximately 30-minute sampling.
pub fn load_3104_full() -> Result<Track, String> {
    Track::from_csv(FULL_3104_CSV)
}

/// Separate 12-fix hourly sample; its distance is 858.24 km.
pub fn load_3104_hourly() -> Result<Track, String> {
    Track::from_json(HOURLY_3104_JSON)
}

pub const DISTANCE_NOTE: &str = "Main report: about 860 km (23 fixes, ~30-minute sampling, 860.14 km). The separate 12-fix hourly downsample is 858.24 km; the 1.90 km difference is chord cutting from downsampling.";

fn parse_utc_ms(input: &str) -> Result<i64, String> {
    let (date, time) = input
        .trim()
        .split_once(' ')
        .ok_or("CSV timestamp must contain UTC date and time")?;
    let mut date_parts = date.split('-');
    let year = date_parts
        .next()
        .ok_or("missing UTC year")?
        .parse::<i32>()
        .map_err(|e| e.to_string())?;
    let month = date_parts
        .next()
        .ok_or("missing UTC month")?
        .parse::<u32>()
        .map_err(|e| e.to_string())?;
    let day = date_parts
        .next()
        .ok_or("missing UTC day")?
        .parse::<u32>()
        .map_err(|e| e.to_string())?;
    if date_parts.next().is_some() || !(1..=12).contains(&month) || !(1..=31).contains(&day) {
        return Err("invalid UTC date".into());
    }
    let mut time_parts = time.split(':');
    let hour = time_parts
        .next()
        .ok_or("missing UTC hour")?
        .parse::<i64>()
        .map_err(|e| e.to_string())?;
    let minute = time_parts
        .next()
        .ok_or("missing UTC minute")?
        .parse::<i64>()
        .map_err(|e| e.to_string())?;
    let sec_field = time_parts.next().ok_or("missing UTC second")?;
    if time_parts.next().is_some() || !(0..24).contains(&hour) || !(0..60).contains(&minute) {
        return Err("invalid UTC time".into());
    }
    let (seconds, fraction) = sec_field.split_once('.').unwrap_or((sec_field, ""));
    let seconds = seconds.parse::<i64>().map_err(|e| e.to_string())?;
    if !(0..60).contains(&seconds) || !fraction.bytes().all(|b| b.is_ascii_digit()) {
        return Err("invalid UTC second or millisecond".into());
    }
    let millis = if fraction.is_empty() {
        0
    } else {
        let three = format!("{fraction:0<3}");
        three[..3].parse::<i64>().map_err(|e| e.to_string())?
    };
    let days = days_from_civil(year, month, day);
    Ok(days * 86_400_000 + hour * 3_600_000 + minute * 60_000 + seconds * 1_000 + millis)
}

// Proleptic Gregorian calendar to Unix epoch day count.
fn days_from_civil(year: i32, month: u32, day: u32) -> i64 {
    let y = year - i32::from(month <= 2);
    let era = if y >= 0 { y } else { y - 399 } / 400;
    let year_of_era = y - era * 400;
    let month_prime = month as i32 + if month > 2 { -3 } else { 9 };
    let day_of_year = (153 * month_prime + 2) / 5 + day as i32 - 1;
    let day_of_era = year_of_era * 365 + year_of_era / 4 - year_of_era / 100 + day_of_year;
    (era * 146_097 + day_of_era - 719_468) as i64
}

fn haversine_km(lat1: f64, lon1: f64, lat2: f64, lon2: f64) -> f64 {
    let (p1, p2) = (lat1.to_radians(), lat2.to_radians());
    let (dp, dl) = ((lat2 - lat1).to_radians(), (lon2 - lon1).to_radians());
    12_742.0176
        * ((dp / 2.).sin().powi(2) + p1.cos() * p2.cos() * (dl / 2.).sin().powi(2))
            .sqrt()
            .asin()
}

fn great_circle(lat1: f64, lon1: f64, lat2: f64, lon2: f64, fraction: f64) -> (f64, f64) {
    let (p1, l1, p2, l2) = (
        lat1.to_radians(),
        lon1.to_radians(),
        lat2.to_radians(),
        lon2.to_radians(),
    );
    let va = [p1.cos() * l1.cos(), p1.cos() * l1.sin(), p1.sin()];
    let vb = [p2.cos() * l2.cos(), p2.cos() * l2.sin(), p2.sin()];
    let omega = (va[0] * vb[0] + va[1] * vb[1] + va[2] * vb[2])
        .clamp(-1., 1.)
        .acos();
    let (sa, sb) = if omega.abs() < 1e-12 {
        (1. - fraction, fraction)
    } else {
        (
            ((1. - fraction) * omega).sin() / omega.sin(),
            (fraction * omega).sin() / omega.sin(),
        )
    };
    let v = [
        sa * va[0] + sb * vb[0],
        sa * va[1] + sb * vb[1],
        sa * va[2] + sb * vb[2],
    ];
    (
        v[2].atan2(v[0].hypot(v[1])).to_degrees(),
        v[1].atan2(v[0]).to_degrees(),
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn full_3104_has_real_23_fix_utc_endpoints_and_distance() {
        let track = load_3104_full().unwrap();
        assert_eq!(track.fixes().len(), 23);
        assert_eq!(track.start_utc_ms(), 1_412_096_406_000);
        assert_eq!(track.end_utc_ms(), 1_412_136_006_000);
        assert!((track.distance_km() - 860.14).abs() < 0.01);
        assert!(track.fixes().iter().all(|fix| fix.event_id.is_none()));
        assert!(matches!(
            track.sample(track.start_utc_ms()),
            ReplaySample::Observed(fix) if fix.lat_deg == 58.4596648
        ));
        assert!(matches!(
            track.sample(track.end_utc_ms()),
            ReplaySample::Observed(fix) if fix.lon_deg == 18.9780539
        ));
    }

    #[test]
    fn hourly_downsample_is_separate_and_matches_every_second_full_fix() {
        let full = load_3104_full().unwrap();
        let hourly = load_3104_hourly().unwrap();
        assert_eq!(hourly.fixes().len(), 12);
        assert!((hourly.distance_km() - 858.24).abs() < 0.01);
        for (i, downsampled) in hourly.fixes().iter().enumerate() {
            let source = full.fixes()[i * 2];
            assert_eq!(source.utc_ms, downsampled.utc_ms);
            assert_eq!(source.lat_deg, downsampled.lat_deg);
            assert_eq!(source.lon_deg, downsampled.lon_deg);
            assert_eq!(source.height_m, downsampled.height_m);
        }
        assert!((full.distance_km() - hourly.distance_km() - 1.90).abs() < 0.02);
    }

    #[test]
    fn cursor_seeks_clamps_and_reverses_without_changing_track() {
        let track = load_3104_full().unwrap();
        let mut cursor = ReplayCursor::new(&track);
        cursor.advance(&track, 1_800_000, 1.0);
        assert_eq!(cursor.utc_ms(), track.fixes()[1].utc_ms);
        cursor.seek(&track, track.end_utc_ms() + 100);
        assert_eq!(cursor.utc_ms(), track.end_utc_ms());
        cursor.advance(&track, 1_800_000, 1.0);
        assert_eq!(cursor.utc_ms(), track.end_utc_ms());
        cursor = ReplayCursor::at(&track, track.end_utc_ms(), Direction::Reverse);
        cursor.advance(&track, 1_800_000, 2.0);
        assert_eq!(cursor.utc_ms(), track.fixes()[track.fixes().len() - 2].utc_ms);
        cursor.seek(&track, track.start_utc_ms());
        cursor.advance(&track, 1, 2.0);
        assert_eq!(cursor.utc_ms(), track.start_utc_ms());
        assert_eq!(track.fixes().len(), 23);
    }

    #[test]
    fn gap_is_not_interpolated_and_missing_height_stays_missing() {
        let json = r#"[[1000,0,0,null,1,false],[3601000,0,10,20,2,true]]"#;
        let track = Track::from_json(json).unwrap();
        assert!(matches!(
            track.sample(1_801_000),
            ReplaySample::NoData { .. }
        ));
        assert!(track.distance_km().abs() < 1e-9);
        assert!(matches!(
            track.sample(1000),
            ReplaySample::Observed(fix) if fix.height_m.is_none()
        ));
    }

    #[test]
    fn ordinary_segment_is_spherical_estimate_without_vertical_guess() {
        let track =
            Track::from_json(r#"[[1000,0,0,100,1,false],[3601000,0,10,200,2,false]]"#).unwrap();
        assert!(matches!(
            track.sample(1_801_000),
            ReplaySample::Estimated { lat_deg, lon_deg, height_m: None, from_event: Some(1), to_event: Some(2), .. }
                if lat_deg.abs() < 1e-8 && (lon_deg - 5.0).abs() < 1e-8
        ));
    }

    #[test]
    fn csv_parser_uses_utc_milliseconds_and_detects_declared_long_gap() {
        assert_eq!(
            parse_utc_ms("2014-09-30 17:00:06.000").unwrap(),
            1_412_096_406_000
        );
        let track = Track::from_csv(
            "timestamp_utc,lat,lon,height_above_ellipsoid_m,heading_deg,dist_from_prev_km,derived_speed_kmh\n\
             2014-09-30 17:00:06.000,58,29,,0,,\n\
             2014-09-30 19:00:06.000,57,28,100,0,0,0\n",
        )
        .unwrap();
        assert!(track.fixes()[1].gap_before);
        assert!(matches!(
            track.sample(track.fixes()[0].utc_ms + 3_600_000),
            ReplaySample::NoData { .. }
        ));
    }
}
