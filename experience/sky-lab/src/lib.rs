//! `tidal-sky` — Workstation 03 Physical Sky, Atmospheric Scattering, Day-Night Cycle,
//! and Natural Lighting module for 《潮汐重影》 (Tidal Ghosts).
//!
//! Designed for zero-conflict integration with Workstation 01 (Trajectory/Camera)
//! and Workstation 02 (Terrain/Global Coords).

pub mod config;
pub mod coords;
pub mod pipeline;
pub mod solar;

pub use config::{AtmosphereParams, QualityTier, SkyAtmosphereUniform, SKY_UNIFORM_BYTES};
pub use coords::{az_elev_to_local_dir, utc_to_timestamp_ms, HeightSample, Wgs84Position};
pub use pipeline::{
    total_shader_source_bytes, LightingSnapshot, SkyAtmosphereRenderer, SkyMemoryReport,
};
pub use solar::{compute_solar_state, ev100_to_exposure_scale, SolarState};
