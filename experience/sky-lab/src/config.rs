//! Physical atmosphere parameters, Low/Medium/High quality tiers, and GPU uniform layouts.
//!
//! Physical Earth atmosphere constants follow Sébastien Hillaire (EGSR 2020,
//! *A Scalable and Production Ready Sky and Atmosphere Rendering Technique*,
//! Table 1) and Eric Bruneton (2017).

use bytemuck::{Pod, Zeroable};
use glam::{Mat4, Vec3};

/// Quality tier controlling LUT resolutions, raymarch step counts, and cloud shading complexity.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum QualityTier {
    /// Low-end / integrated GPU / mobile WebGPU: prioritizes smooth 30+ FPS.
    /// Small LUTs, fewer raymarch steps, analytical 2-layer projected cloud deck.
    Low,
    /// Mainstream desktop/laptop WebGPU (1080p 60 FPS target).
    /// Full Hillaire LUTs, 16-step volumetric cloud shell + 3-step light march.
    Medium,
    /// High-end / documentary showcase quality.
    /// High-res Sky-View & Aerial Perspective LUTs, 32-step volumetric clouds + 5-step light march.
    High,
}

impl QualityTier {
    pub const ALL: [QualityTier; 3] = [QualityTier::Low, QualityTier::Medium, QualityTier::High];

    pub fn name(self) -> &'static str {
        match self {
            QualityTier::Low => "low",
            QualityTier::Medium => "medium",
            QualityTier::High => "high",
        }
    }

    pub fn label_zh(self) -> &'static str {
        match self {
            QualityTier::Low => "低档 (Low)",
            QualityTier::Medium => "中档 (Medium)",
            QualityTier::High => "高档 (High)",
        }
    }

    /// Transmittance LUT dimensions `(width, height)`.
    pub fn transmittance_size(self) -> (u32, u32) {
        match self {
            QualityTier::Low => (128, 32),
            QualityTier::Medium => (256, 64),
            QualityTier::High => (256, 64),
        }
    }

    /// Multiple-scattering LUT dimensions `(width, height)`.
    pub fn multiscatter_size(self) -> (u32, u32) {
        match self {
            QualityTier::Low => (16, 16),
            QualityTier::Medium => (32, 32),
            QualityTier::High => (32, 32),
        }
    }

    /// Dynamic Sky-View LUT dimensions `(width, height)`.
    pub fn sky_view_size(self) -> (u32, u32) {
        match self {
            QualityTier::Low => (96, 54),
            QualityTier::Medium => (128, 72),
            QualityTier::High => (192, 108),
        }
    }

    /// Aerial Perspective 3D volume LUT dimensions `(width, height, depth)`.
    pub fn aerial_perspective_size(self) -> (u32, u32, u32) {
        match self {
            QualityTier::Low => (16, 16, 8),
            QualityTier::Medium => (24, 24, 16),
            QualityTier::High => (32, 32, 32),
        }
    }

    /// Cloud raymarch steps (0 = analytical 2-layer projected cloud deck).
    pub fn cloud_steps(self) -> u32 {
        match self {
            QualityTier::Low => 0,
            QualityTier::Medium => 16,
            QualityTier::High => 32,
        }
    }

    /// Cloud light-march steps toward the sun.
    pub fn cloud_light_steps(self) -> u32 {
        match self {
            QualityTier::Low => 1,
            QualityTier::Medium => 3,
            QualityTier::High => 5,
        }
    }

    /// Sky-view LUT integration steps per texel.
    pub fn sky_view_steps(self) -> u32 {
        match self {
            QualityTier::Low => 16,
            QualityTier::Medium => 28,
            QualityTier::High => 40,
        }
    }

    /// Multiple-scattering LUT Fibonacci sphere sample count.
    pub fn multiscatter_dirs(self) -> u32 {
        match self {
            QualityTier::Low => 16,
            QualityTier::Medium => 32,
            QualityTier::High => 64,
        }
    }

    /// Exact GPU texture VRAM footprint in bytes (`Rgba16Float` = 8 bytes/texel).
    pub fn lut_vram_bytes(self) -> u64 {
        let bpp: u64 = 8; // Rgba16Float
        let (tw, th) = self.transmittance_size();
        let (mw, mh) = self.multiscatter_size();
        let (sw, sh) = self.sky_view_size();
        let (aw, ah, ad) = self.aerial_perspective_size();
        ((tw * th) as u64 + (mw * mh) as u64 + (sw * sh) as u64 + (aw * ah * ad) as u64) * bpp
    }
}

/// Physical Earth atmosphere parameters (Hillaire 2020 Table 1, lengths in km).
#[derive(Clone, Copy, Debug)]
pub struct AtmosphereParams {
    pub planet_radius_km: f32,
    pub atmosphere_radius_km: f32,
    pub rayleigh_scattering_per_km: [f32; 3],
    pub rayleigh_scale_height_km: f32,
    pub mie_scattering_per_km: f32,
    pub mie_absorption_per_km: f32,
    pub mie_scale_height_km: f32,
    pub mie_phase_g: f32,
    pub ozone_absorption_per_km: [f32; 3],
    pub ozone_center_km: f32,
    pub ozone_half_width_km: f32,
    pub ground_albedo: [f32; 3],
    /// Radiometric solar illuminance scale (Hillaire normalized scale: 20.0).
    pub sun_illuminance: f32,
    /// Cloud layer base & top altitudes (metres MSL).
    pub cloud_base_msl_m: f32,
    pub cloud_top_msl_m: f32,
    /// Cloud coverage in `[0, 1]` (0.50 = natural partly cloudy documentary sky).
    pub cloud_coverage: f32,
    /// Cloud density multiplier.
    pub cloud_density: f32,
    /// Aerial perspective max distance (km).
    pub aerial_max_dist_km: f32,
}

impl Default for AtmosphereParams {
    fn default() -> Self {
        Self {
            planet_radius_km: 6360.0,
            atmosphere_radius_km: 6460.0,
            rayleigh_scattering_per_km: [5.802e-3, 13.558e-3, 33.100e-3],
            rayleigh_scale_height_km: 8.0,
            mie_scattering_per_km: 3.996e-3,
            mie_absorption_per_km: 0.440e-3,
            mie_scale_height_km: 1.2,
            mie_phase_g: 0.78,
            ozone_absorption_per_km: [0.650e-3, 1.881e-3, 0.085e-3],
            ozone_center_km: 25.0,
            ozone_half_width_km: 15.0,
            ground_albedo: [0.12, 0.14, 0.13],
            sun_illuminance: 20.0,
            cloud_base_msl_m: 1400.0,
            cloud_top_msl_m: 2150.0,
            cloud_coverage: 0.50,
            cloud_density: 0.72,
            aerial_max_dist_km: 48.0,
        }
    }
}

/// GPU uniform buffer shared across LUT generation and final sky rendering (`256 bytes`, 16-byte aligned).
#[repr(C)]
#[derive(Clone, Copy, Debug, Pod, Zeroable)]
pub struct SkyAtmosphereUniform {
    /// Inverse view-projection matrix (maps NDC to world ray direction).
    pub inv_view_proj: [[f32; 4]; 4],
    /// `xyz`: unit direction toward sun (`+X East, +Y Up, +Z South`); `w`: sun illuminance.
    pub sun_dir_illuminance: [f32; 4],
    /// `xyz`: unit direction toward moon; `w`: moon illuminance.
    pub moon_dir_illuminance: [f32; 4],
    /// `xyz`: camera local position (metres); `w`: camera altitude MSL (km).
    pub camera_pos_alt_km: [f32; 4],
    /// `x`: planet_radius_km, `y`: atmosphere_radius_km, `z`: rayleigh_scale_height_km, `w`: mie_scale_height_km.
    pub planet_params: [f32; 4],
    /// `xyz`: rayleigh_scattering_per_km, `w`: mie_scattering_per_km.
    pub rayleigh_mie_scat: [f32; 4],
    /// `xyz`: ozone_absorption_per_km, `w`: mie_absorption_per_km.
    pub ozone_mie_abs: [f32; 4],
    /// `xyz`: ground_albedo, `w`: mie_phase_g.
    pub ground_albedo_g: [f32; 4],
    /// `x`: cloud_base_km, `y`: cloud_top_km, `z`: cloud_coverage, `w`: cloud_density.
    pub cloud_params: [f32; 4],
    /// `x`: exposure_scale, `y`: time_seconds, `z`: aerial_max_dist_km, `w`: show_test_horizon (0/1).
    pub render_params: [f32; 4],
    /// `x`: quality_tier (0=Low, 1=Med, 2=High), `y`: sky_view_steps, `z`: cloud_steps, `w`: cloud_light_steps.
    pub quality_params: [u32; 4],
    /// `x`: multiscatter_dirs, `y`: aerial_depth_slices, `z`: screen_width, `w`: screen_height.
    pub lut_dims: [u32; 4],
}

pub const SKY_UNIFORM_BYTES: usize = core::mem::size_of::<SkyAtmosphereUniform>();
const _: () = assert!(SKY_UNIFORM_BYTES == 240, "SkyAtmosphereUniform must be 240 bytes");

impl SkyAtmosphereUniform {
    #[allow(clippy::too_many_arguments)]
    pub fn build(
        inv_view_proj: Mat4,
        sun_dir: Vec3,
        moon_dir: Vec3,
        moon_elevation_deg: f64,
        camera_pos_m: Vec3,
        camera_altitude_msl_km: f32,
        exposure_scale: f32,
        time_seconds: f32,
        show_test_horizon: bool,
        screen_width: u32,
        screen_height: u32,
        params: &AtmosphereParams,
        tier: QualityTier,
    ) -> Self {
        // Moon contributes subtle natural Rayleigh scatter only when above horizon.
        let moon_vis = ((moon_elevation_deg as f32 + 4.0) / 18.0).clamp(0.0, 1.0);
        // Moonlight is ~1/400,000 of sunlight, scaled slightly for documentary night visibility
        // (with EV100 night boost, 0.0025 gives subtle, natural cool night sky luminance).
        let moon_illuminance = 0.0028 * moon_vis + 0.0005;

        let (_, _, aerial_d) = tier.aerial_perspective_size();
        let tier_id = match tier {
            QualityTier::Low => 0,
            QualityTier::Medium => 1,
            QualityTier::High => 2,
        };

        Self {
            inv_view_proj: inv_view_proj.to_cols_array_2d(),
            sun_dir_illuminance: [sun_dir.x, sun_dir.y, sun_dir.z, params.sun_illuminance],
            moon_dir_illuminance: [moon_dir.x, moon_dir.y, moon_dir.z, moon_illuminance],
            camera_pos_alt_km: [
                camera_pos_m.x,
                camera_pos_m.y,
                camera_pos_m.z,
                camera_altitude_msl_km.max(0.0005),
            ],
            planet_params: [
                params.planet_radius_km,
                params.atmosphere_radius_km,
                params.rayleigh_scale_height_km,
                params.mie_scale_height_km,
            ],
            rayleigh_mie_scat: [
                params.rayleigh_scattering_per_km[0],
                params.rayleigh_scattering_per_km[1],
                params.rayleigh_scattering_per_km[2],
                params.mie_scattering_per_km,
            ],
            ozone_mie_abs: [
                params.ozone_absorption_per_km[0],
                params.ozone_absorption_per_km[1],
                params.ozone_absorption_per_km[2],
                params.mie_absorption_per_km,
            ],
            ground_albedo_g: [
                params.ground_albedo[0],
                params.ground_albedo[1],
                params.ground_albedo[2],
                params.mie_phase_g,
            ],
            cloud_params: [
                params.cloud_base_msl_m / 1000.0,
                params.cloud_top_msl_m / 1000.0,
                params.cloud_coverage,
                params.cloud_density,
            ],
            render_params: [
                exposure_scale,
                time_seconds,
                params.aerial_max_dist_km,
                if show_test_horizon { 1.0 } else { 0.0 },
            ],
            quality_params: [
                tier_id,
                tier.sky_view_steps(),
                tier.cloud_steps(),
                tier.cloud_light_steps(),
            ],
            lut_dims: [
                tier.multiscatter_dirs(),
                aerial_d,
                screen_width,
                screen_height,
            ],
        }
    }
}
