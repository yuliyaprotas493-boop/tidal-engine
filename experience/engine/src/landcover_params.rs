//! 06 vegetation / 07 water: parameter seams driven by real geography.
//! Inputs are WorldState env values (covers/distances from terrain/landcover
//! sampling along the actual route). Unknown stays None and yields zero
//! instances with an explicit `unknown` flag — eight sample scenes and any
//! Finland template must never fill in for missing real data. Densities are
//! derived from measured cover, not fixed constants. Budgets are V1 720p30
//! planning caps, not measured performance.

#[derive(Clone, Copy, Debug, Default)]
pub struct EnvInput {
    pub forest_cover: Option<f64>, // 0..=1 measured
    pub grass_cover: Option<f64>,
    pub farmland_cover: Option<f64>,
    pub lake_dist_m: Option<f64>,
    pub stream_dist_m: Option<f64>,
    pub wind_speed_mps: Option<f64>,
    pub sun_elevation_rad: Option<f64>,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct LandcoverParams {
    pub tree_density: Option<f64>,     // instances per 100 m^2 at LOD0
    pub grass_density: Option<f64>,
    pub farmland_density: Option<f64>,
    pub water_roughness: Option<f64>,
    pub water_sun_spec: Option<f64>,
    pub lod: u8,          // 0 near .. 3 far, from camera distance
    pub instance_cap: u32, // 720p30 planning cap for this LOD band
    pub unknown: bool,     // true when any driving input was missing
}

pub fn lod_for_distance(dist_m: f64) -> u8 {
    if !dist_m.is_finite() || dist_m < 0.0 { return 3; }
    if dist_m < 400.0 { 0 } else if dist_m < 1_500.0 { 1 }
    else if dist_m < 5_000.0 { 2 } else { 3 }
}
fn cap(lod: u8) -> u32 { [24_000, 12_000, 4_000, 0][lod as usize] }
fn cover(v: Option<f64>) -> Option<f64> {
    v.filter(|x| x.is_finite()).map(|x| x.clamp(0.0, 1.0))
}

pub fn landcover_params(env: &EnvInput, camera_dist_m: f64) -> LandcoverParams {
    let lod = lod_for_distance(camera_dist_m);
    let forest = cover(env.forest_cover);
    let farm = cover(env.farmland_cover);
    let valid_dist = |d: Option<f64>| d.filter(|x| x.is_finite() && *x >= 0.0);
    let near_water = match (valid_dist(env.lake_dist_m), valid_dist(env.stream_dist_m)) {
        (Some(a), Some(b)) => Some(a.min(b)),
        (Some(a), None) => Some(a),
        (None, Some(b)) => Some(b),
        (None, None) => None,
    };
    // Water shading only where water is actually near; roughness needs wind,
    // sun spec needs sun elevation. Missing driver -> None, shader must
    // flag its fallback instead of silently using a fixed value.
    let water_roughness = match (near_water, env.wind_speed_mps) {
        (Some(d), Some(w)) if d < 2_000.0 && w.is_finite() && w >= 0.0 =>
            Some((0.04 + w * 0.018).clamp(0.04, 0.55)),
        _ => None,
    };
    let water_sun_spec = match (near_water, env.sun_elevation_rad) {
        (Some(d), Some(e)) if d < 2_000.0 && e.is_finite() =>
            Some((e.sin().max(0.0)).powf(0.7)),
        _ => None,
    };
    let grass = cover(env.grass_cover);
    let unknown = forest.is_none() || farm.is_none() || grass.is_none()
        || near_water.is_none()
        || (near_water.is_some() && (water_roughness.is_none() || water_sun_spec.is_none()));
    LandcoverParams {
        tree_density: forest.map(|f| f * 9.0),       // boreal stand ceiling, scaled by measured cover
        grass_density: grass.map(|g| g * 40.0),
        farmland_density: farm.map(|f| f * 2.0),     // field props, sparse by design
        water_roughness,
        water_sun_spec,
        lod,
        // Nothing measured -> nothing instanced, cap must not imply content.
        instance_cap: if forest.is_none() && farm.is_none() && grass.is_none() { 0 } else { cap(lod) },
        unknown,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn unknown_stays_unknown_no_template_fill() {
        let p = landcover_params(&EnvInput::default(), 100.0);
        assert!(p.unknown && p.tree_density.is_none() && p.water_roughness.is_none());
    }
    #[test]
    fn density_scales_with_measured_cover() {
        let lo = landcover_params(&EnvInput { forest_cover: Some(0.1), ..Default::default() }, 100.0);
        let hi = landcover_params(&EnvInput { forest_cover: Some(0.9), ..Default::default() }, 100.0);
        assert!(hi.tree_density.unwrap() > lo.tree_density.unwrap() * 5.0);
        // out-of-range cover is clamped, NaN is unknown
        let nan = landcover_params(&EnvInput { forest_cover: Some(f64::NAN), ..Default::default() }, 100.0);
        assert!(nan.tree_density.is_none());
    }
    #[test]
    fn water_needs_near_water_and_drivers() {
        let far = landcover_params(&EnvInput {
            lake_dist_m: Some(50_000.0), wind_speed_mps: Some(5.0),
            sun_elevation_rad: Some(0.5), ..Default::default() }, 100.0);
        assert!(far.water_roughness.is_none() && far.water_sun_spec.is_none());
        let near = landcover_params(&EnvInput {
            lake_dist_m: Some(80.0), wind_speed_mps: Some(5.0),
            sun_elevation_rad: Some(0.5), ..Default::default() }, 100.0);
        assert!(near.water_roughness.is_some() && near.water_sun_spec.unwrap() > 0.3);
        let calm_unknown = landcover_params(&EnvInput {
            lake_dist_m: Some(80.0), ..Default::default() }, 100.0);
        assert!(calm_unknown.water_roughness.is_none()); // no fixed wind
    }
    #[test]
    fn negative_water_dist_does_not_swallow_valid() {
        let p = landcover_params(&EnvInput {
            lake_dist_m: Some(-1.0), stream_dist_m: Some(50.0),
            wind_speed_mps: Some(-3.0), sun_elevation_rad: Some(0.5),
            ..Default::default() }, 100.0);
        assert!(p.water_sun_spec.is_some());      // valid stream distance used
        assert!(p.water_roughness.is_none());     // negative wind = unknown
        assert!(p.unknown && p.instance_cap == 0); // nothing measured for land
    }
    #[test]
    fn lod_caps_shrink_with_distance() {
        assert_eq!(lod_for_distance(100.0), 0);
        assert_eq!(lod_for_distance(9_000.0), 3);
        assert!(cap(0) > cap(1) && cap(1) > cap(2) && cap(3) == 0);
    }
}
