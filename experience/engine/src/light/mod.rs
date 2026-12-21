//! Low-cost linear-space environment lighting for the M1.5 field scene.
//!
//! Authored approximation: no external shader code is copied. RGB inputs and
//! outputs are linear. The renderer should apply the sRGB transfer only once.
//! This is not a measured solar spectrum or a full Bruneton LUT implementation.
//!
//! Constant values here mirror the contract §3 unified lighting/fog semantics
//! (visual parameters, not measured atmosphere). The GPU-side reference
//! implementations live in `shaders/sky.wgsl` and `shaders/atmosphere.wgsl`.

/// Contract §3 fog reference altitude (metres, visual parameter, not measured).
const FOG_BASE_M: f32 = 79.30;

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct EnvironmentLighting {
    /// Direction from the scene toward the sun: X east, Y up, Z south.
    pub sun_direction: [f32; 3],
    /// Hand-authored linear RGB daylight tint, not a spectral measurement.
    pub sun_color_linear: [f32; 3],
    /// Relative direct-light multiplier in [0.10, 1.0].
    pub sun_intensity: f32,
    /// Linear ambient fill with no texture lookup.
    pub ambient_linear: [f32; 3],
    /// Fixed linear exposure multiplier. Automatic exposure is absent.
    pub exposure: f32,
    /// Linear fog-scatter tint.
    pub fog_color_linear: [f32; 3],
    /// Fog start distance, metres from camera.
    pub fog_start_m: f32,
    /// Beer-Lambert extinction coefficient, inverse metres.
    pub fog_density_per_m: f32,
    /// Altitude fade coefficient, inverse metres.
    pub fog_height_falloff_per_m: f32,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct MaterialLinear {
    /// Linear RGB base color before lighting.
    pub albedo_linear: [f32; 3],
    /// Perceptual roughness in [0, 1].
    pub roughness: f32,
    /// Schlick reflectance at normal incidence, linear RGB.
    pub f0_linear: [f32; 3],
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct FieldMaterials {
    pub grass: MaterialLinear,
    pub wet_soil: MaterialLinear,
    pub birch_bark: MaterialLinear,
    pub shed_red: MaterialLinear,
    pub water: MaterialLinear,
}

impl EnvironmentLighting {
    /// Phase 0 is 05:00, 0.5 is 12:00, and 1 is 19:00.
    /// It is a fixed civil-day art control, not an astronomical ephemeris.
    pub fn for_phase(phase: f32, exposure: f32) -> Self {
        let phase = finite_clamp(phase, 0.0, 1.0, 0.5);
        let exposure = finite_clamp(exposure, 0.0, 4.0, 1.0);
        let daylight = (core::f32::consts::PI * phase).sin().max(0.0);
        // Art-control sun path (not an ephemeris): the sun crosses the front
        // of the default A camera (looking -Z) from left-front at dawn to
        // right-front in the afternoon. At the default phase 0.76 it sits
        // right-front at ~21 deg elevation, so the barn's east wall is lit
        // and its south wall falls into shade (side/back light, not frontal).
        let azimuth = 0.785 + (phase - 0.76) * 2.2;
        let elevation = (3.0 + 42.0 * daylight.powf(2.2)).to_radians();
        let sun_direction = [
            azimuth.sin() * elevation.cos(),
            elevation.sin(),
            -azimuth.cos() * elevation.cos(),
        ];
        // Warm low sun -> near-white noon. Linear RGB, visual parameter.
        let sun_color_linear = [
            1.00,
            0.55 + 0.37 * daylight,
            0.32 + 0.52 * daylight,
        ];
        // Direct-light coefficient in linear space; ACES + sRGB at output.
        let sun_intensity = 0.25 + 2.3 * daylight.powf(1.2);
        // Blue sky ambient fill (linear); shaders derive a warm ground bounce.
        let ambient_linear = [
            0.10 + 0.10 * daylight,
            0.13 + 0.11 * daylight,
            0.18 + 0.12 * daylight,
        ];
        // Fog colour follows the sun: cool blue-grey at noon, warm haze when
        // the sun is low. Density is 4x the old 0.00010 /m contract value.
        let warm = (1.0 - daylight) * 0.65;
        let fog_base = [0.30, 0.38, 0.50];
        let fog_color_linear = core::array::from_fn(|i| {
            fog_base[i] + (sun_color_linear[i] * 0.42 - fog_base[i]) * warm
        });
        Self {
            sun_direction,
            sun_color_linear,
            sun_intensity,
            ambient_linear,
            exposure,
            fog_color_linear,
            fog_start_m: 38.0,
            fog_density_per_m: 0.00040,
            fog_height_falloff_per_m: 0.010,
        }
    }

    /// Cheap sky gradient plus a narrow Mie-like sun glow; no raymarch or texture.
    pub fn sky_linear(&self, view_direction: [f32; 3]) -> [f32; 3] {
        let v = normalize(view_direction);
        let elevation = v[1].clamp(0.0, 1.0);
        let t = elevation.powf(0.55);
        let zenith = [0.22, 0.38, 0.56];
        let horizon = self.fog_color_linear;
        let haze = (1.0 - elevation).powf(6.0) * 0.5;
        let s = dot(v, self.sun_direction).max(0.0);
        let glow = s.powf(180.0) * 0.5 + s.powf(12.0) * 0.12;
        core::array::from_fn(|i| {
            let gradient = horizon[i] + (zenith[i] - horizon[i]) * t;
            let haze_col = gradient + (horizon[i] - gradient) * haze;
            (haze_col + self.sun_color_linear[i] * glow) * self.exposure
        })
    }

    /// Beer-Lambert fog modulated by the contract height fog density weight.
    /// Zero keeps surface color; one is full fog color.
    pub fn fog_factor(&self, distance_m: f32, height_m: f32) -> f32 {
        let d = (distance_m - self.fog_start_m).max(0.0);
        let weight = height_fog_weight(height_m, self.fog_height_falloff_per_m);
        let density = self.fog_density_per_m * weight;
        (1.0 - (-d * density).exp()).clamp(0.0, 1.0)
    }

    pub fn apply_fog(&self, lit_surface_linear: [f32; 3], distance_m: f32, height_m: f32) -> [f32; 3] {
        let f = self.fog_factor(distance_m, height_m);
        core::array::from_fn(|i| lerp(lit_surface_linear[i], self.fog_color_linear[i], f))
    }

    /// Lambert diffuse and fixed ambient fill; all colors remain linear.
    pub fn shade_diffuse(&self, albedo_linear: [f32; 3], normal: [f32; 3]) -> [f32; 3] {
        let ndotl = dot(normalize(normal), self.sun_direction).max(0.0);
        core::array::from_fn(|i| albedo_linear[i]
            * (self.ambient_linear[i] + self.sun_color_linear[i] * ndotl * self.sun_intensity)
            * self.exposure)
    }

    /// Schlick water reflectance, not a reflection pass.
    pub fn water_fresnel(&self, cos_view_normal: f32, water: MaterialLinear) -> [f32; 3] {
        let c = finite_clamp(cos_view_normal, 0.0, 1.0, 1.0);
        let factor = (1.0 - c).powi(5);
        core::array::from_fn(|i| water.f0_linear[i] + (1.0 - water.f0_linear[i]) * factor)
    }
}

impl FieldMaterials {
    /// Hand-authored linear base colors for the illustrative 100 m field tile.
    pub const fn m15() -> Self {
        Self {
            grass: MaterialLinear { albedo_linear: [0.115, 0.205, 0.095], roughness: 0.92, f0_linear: [0.025; 3] },
            wet_soil: MaterialLinear { albedo_linear: [0.075, 0.105, 0.075], roughness: 0.76, f0_linear: [0.035; 3] },
            birch_bark: MaterialLinear { albedo_linear: [0.48, 0.46, 0.39], roughness: 0.83, f0_linear: [0.03; 3] },
            shed_red: MaterialLinear { albedo_linear: [0.32, 0.075, 0.045], roughness: 0.88, f0_linear: [0.03; 3] },
            water: MaterialLinear { albedo_linear: [0.035, 0.105, 0.115], roughness: 0.24, f0_linear: [0.02; 3] },
        }
    }
}

/// WGSL helpers for the fragment shader. The caller supplies linear colors.
pub const WGSL_LIGHTING: &str = r#"
struct TidalEnvironment {
    sun_direction_intensity: vec4<f32>,
    sun_color_exposure: vec4<f32>,
    ambient_fog_start: vec4<f32>,
    fog_color_density: vec4<f32>,
    fog_height_roughness: vec4<f32>,
};
fn tidal_fog_factor(distance_m: f32, camera_height_m: f32, env: TidalEnvironment) -> f32 {
    let density = env.fog_color_density.w * exp(-max(camera_height_m, 0.0) * env.fog_height_roughness.z);
    return clamp(1.0 - exp(-max(distance_m - env.ambient_fog_start.w, 0.0) * density), 0.0, 1.0);
}
fn tidal_schlick_fresnel(f0: vec3<f32>, cos_view_normal: f32) -> vec3<f32> {
    let f = pow(1.0 - clamp(cos_view_normal, 0.0, 1.0), 5.0);
    return f0 + (vec3<f32>(1.0) - f0) * f;
}
fn tidal_lambert(albedo: vec3<f32>, normal: vec3<f32>, env: TidalEnvironment) -> vec3<f32> {
    let ndotl = max(dot(normalize(normal), normalize(env.sun_direction_intensity.xyz)), 0.0);
    let direct = env.sun_color_exposure.rgb * ndotl * env.sun_direction_intensity.w;
    return albedo * (env.ambient_fog_start.rgb + direct) * env.sun_color_exposure.w;
}
fn tidal_apply_fog(surface_linear: vec3<f32>, distance_m: f32, camera_height_m: f32, env: TidalEnvironment) -> vec3<f32> {
    return mix(surface_linear, env.fog_color_density.rgb, tidal_fog_factor(distance_m, camera_height_m, env));
}
"#;

/// Low-layer fog density weight (contract §3): near 1 below the fog base,
/// decaying exponentially with altitude. This is a weight, not a transmittance.
fn height_fog_weight(height_m: f32, falloff_per_m: f32) -> f32 {
    let h = (height_m - FOG_BASE_M).max(0.0);
    (-falloff_per_m * h).exp()
}

fn dot(a: [f32; 3], b: [f32; 3]) -> f32 { a[0]*b[0] + a[1]*b[1] + a[2]*b[2] }
fn normalize(v: [f32; 3]) -> [f32; 3] {
    let length = dot(v, v).sqrt();
    if length <= 1e-8 || !length.is_finite() { [0.0, 1.0, 0.0] }
    else { [v[0]/length, v[1]/length, v[2]/length] }
}
fn lerp(a: f32, b: f32, t: f32) -> f32 { a + (b-a)*t }
fn finite_clamp(value: f32, min: f32, max: f32, fallback: f32) -> f32 {
    if value.is_finite() { value.clamp(min, max) } else { fallback }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn dawn_noon_have_different_fixed_exposure_sky_and_sun() {
        let dawn = EnvironmentLighting::for_phase(0.0, 1.0);
        let noon = EnvironmentLighting::for_phase(0.5, 1.0);
        assert!((dot(dawn.sun_direction, dawn.sun_direction)-1.0).abs() < 1e-5);
        assert!(dawn.sun_color_linear[2] < noon.sun_color_linear[2]);
        assert!(dawn.sun_direction[0] < 0.0 && noon.sun_direction[1] > 0.6);
        let golden = EnvironmentLighting::for_phase(0.76, 1.0);
        assert!(golden.sun_direction[0] > 0.5 && golden.sun_direction[2] < -0.5);
        assert!(golden.sun_direction[1] > 0.30 && golden.sun_direction[1] < 0.42);
        assert_ne!(dawn.sky_linear([0.0,0.1,-1.0]), noon.sky_linear([0.0,0.1,-1.0]));
    }
    #[test]
    fn fog_is_zero_before_start_and_monotonic_after() {
        let e=EnvironmentLighting::for_phase(0.5,1.0);
        assert_eq!(e.fog_factor(20.0,1.62),0.0);
        let near=e.fog_factor(60.0,1.62); let far=e.fog_factor(120.0,1.62);
        assert!(near>0.0 && far>near && far<1.0);
    }
    #[test]
    fn higher_camera_has_less_fog() {
        let e=EnvironmentLighting::for_phase(0.5,1.0);
        assert!(e.fog_factor(120.0,100.0)<e.fog_factor(120.0,1.62));
    }
    #[test]
    fn exposure_is_fixed_and_linear() {
        let a=EnvironmentLighting::for_phase(0.5,1.0).shade_diffuse([0.2;3],[0.0,1.0,0.0]);
        let b=EnvironmentLighting::for_phase(0.5,2.0).shade_diffuse([0.2;3],[0.0,1.0,0.0]);
        for i in 0..3 { assert!((b[i]-2.0*a[i]).abs()<1e-5); }
    }
    #[test]
    fn water_fresnel_grows_at_grazing_angle() {
        let e=EnvironmentLighting::for_phase(0.5,1.0); let w=FieldMaterials::m15().water;
        let straight=e.water_fresnel(1.0,w); let grazing=e.water_fresnel(0.0,w);
        assert!(grazing[0]>straight[0]); assert!((straight[0]-w.f0_linear[0]).abs()<1e-6);
    }
    #[test]
    fn palette_is_linear_and_bounded() {
        let p=FieldMaterials::m15();
        for m in [p.grass,p.wet_soil,p.birch_bark,p.shed_red,p.water] {
            assert!(m.albedo_linear.iter().all(|v|(0.0..=1.0).contains(v)));
            assert!((0.0..=1.0).contains(&m.roughness));
        }
    }
    #[test]
    fn fog_weight_decays_with_height_low_near_one_high_near_zero() {
        let low = height_fog_weight(1.62, 0.010);
        let mid = height_fog_weight(100.0, 0.010);
        let high = height_fog_weight(500.0, 0.010);
        assert!(low > 0.999);
        assert!(mid < low);
        assert!(high < 0.05);
        assert!(high < mid);
    }
    #[test]
    fn fog_factor_grows_with_distance_and_shrinks_with_height() {
        let e = EnvironmentLighting::for_phase(0.5, 1.0);
        let f40 = e.fog_factor(40.0, 1.62);
        let f80 = e.fog_factor(80.0, 1.62);
        let f160 = e.fog_factor(160.0, 1.62);
        assert!(f40 >= 0.0 && f40 < f80 && f80 < f160 && f160 < 1.0);
        assert!(e.fog_factor(160.0, 1.62) > e.fog_factor(160.0, 100.0));
        assert!(e.fog_factor(160.0, 100.0) > e.fog_factor(160.0, 300.0));
    }
    #[test]
    fn sun_direction_is_unit_length_across_phases() {
        for phase in [0.0f32, 0.36, 0.5, 1.0] {
            let e = EnvironmentLighting::for_phase(phase, 1.0);
            assert!((dot(e.sun_direction, e.sun_direction) - 1.0).abs() < 1e-5);
        }
    }
    #[test]
    fn noon_anchors_contract_fog_and_ambient_ranges() {
        let e = EnvironmentLighting::for_phase(0.5, 1.0);
        assert!((e.fog_density_per_m - 0.00040).abs() < 1e-9);
        assert!((e.fog_height_falloff_per_m - 0.010).abs() < 1e-9);
        // Contract hemisphere sky/ground × 0.60 bracket the Rust ambient fill.
        for i in 0..3 {
            assert!(e.ambient_linear[i] >= 0.07 && e.ambient_linear[i] <= 0.40);
        }
    }
}
