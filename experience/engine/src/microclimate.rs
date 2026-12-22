//! Biome-authentic dynamic microclimate engine.
//!
//! Each of the 8 Afro-Palearctic flyway biomes naturally cycles through its real
//! regional weather regimes with smooth continuous physical transitions (no
//! abrupt pops). Manual cycling is also supported without disabling smooth blending.

use crate::biome::{BiomeId, BiomeUniform};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum WeatherKind {
    Clear,
    Breezy,
    AdvectionFog,
    Overcast,
    RainShower,
    ArcticSnow,
    DustHaze,
    BoraGale,
    TropicalSquall,
}

impl WeatherKind {
    pub fn slug(self) -> &'static str {
        match self {
            Self::Clear => "clear",
            Self::Breezy => "breezy",
            Self::AdvectionFog => "advection_fog",
            Self::Overcast => "overcast",
            Self::RainShower => "rain_shower",
            Self::ArcticSnow => "arctic_snow",
            Self::DustHaze => "dust_haze",
            Self::BoraGale => "bora_gale",
            Self::TropicalSquall => "tropical_squall",
        }
    }

    pub fn label_zh(self) -> &'static str {
        match self {
            Self::Clear => "晴空微风",
            Self::Breezy => "季风起浪",
            Self::AdvectionFog => "平流湿地雾",
            Self::Overcast => "低云阴天",
            Self::RainShower => "湿地阵雨",
            Self::ArcticSnow => "极地飞雪",
            Self::DustHaze => "哈马丹尘霾",
            Self::BoraGale => "强风涌浪",
            Self::TropicalSquall => "热带雷阵雨",
        }
    }

    /// Authentic regional weather regimes for each of the 8 flyway biomes.
    pub fn regimes_for_biome(biome: BiomeId) -> &'static [WeatherKind] {
        match biome {
            BiomeId::Finland => &[
                Self::Clear,
                Self::AdvectionFog,
                Self::Overcast,
                Self::RainShower,
            ],
            BiomeId::Tundra => &[
                Self::Overcast,
                Self::ArcticSnow,
                Self::AdvectionFog,
                Self::Clear,
            ],
            BiomeId::Adriatic => &[
                Self::Clear,
                Self::BoraGale,
                Self::Overcast,
                Self::RainShower,
            ],
            BiomeId::Levant => &[
                Self::Clear,
                Self::DustHaze,
                Self::Breezy,
                Self::RainShower,
            ],
            BiomeId::Egypt => &[
                Self::Clear,
                Self::DustHaze,
                Self::Breezy,
                Self::AdvectionFog,
            ],
            BiomeId::Wadden => &[
                Self::AdvectionFog,
                Self::BoraGale,
                Self::RainShower,
                Self::Overcast,
            ],
            BiomeId::Alpine => &[
                Self::Clear,
                Self::Overcast,
                Self::ArcticSnow,
                Self::Breezy,
            ],
            BiomeId::Sahel => &[
                Self::DustHaze,
                Self::Clear,
                Self::TropicalSquall,
                Self::Breezy,
            ],
        }
    }

    fn target_profile(self) -> WeatherProfile {
        match self {
            Self::Clear => WeatherProfile {
                wind_strength: 0.42,
                flow_speed: 0.72,
                sun_attenuation: 1.04,
                fog_density_mult: 0.56,
                fog_start_m: 115.0,
                fog_height_falloff: 0.012,
                cloud_shift_delta: 0.14,
                haze_mult: 0.76,
                wetness_boost: 0.0,
                chop_mult: 0.85,
                precip_signed: 0.0,
                dust_amount: 0.0,
                fog_tint: [0.96, 0.99, 1.04],
            },
            Self::Breezy => WeatherProfile {
                wind_strength: 1.32,
                flow_speed: 1.45,
                sun_attenuation: 0.96,
                fog_density_mult: 0.74,
                fog_start_m: 88.0,
                fog_height_falloff: 0.010,
                cloud_shift_delta: -0.04,
                haze_mult: 0.92,
                wetness_boost: 0.04,
                chop_mult: 1.55,
                precip_signed: 0.0,
                dust_amount: 0.08,
                fog_tint: [0.96, 1.00, 1.05],
            },
            Self::AdvectionFog => WeatherProfile {
                wind_strength: 0.28,
                flow_speed: 0.52,
                sun_attenuation: 0.54,
                fog_density_mult: 3.10,
                fog_start_m: 10.0,
                fog_height_falloff: 0.0042, // stays dense well up into soaring altitude
                cloud_shift_delta: -0.22,
                haze_mult: 1.85,
                wetness_boost: 0.32,
                chop_mult: 0.55,
                precip_signed: 0.0,
                dust_amount: 0.0,
                fog_tint: [0.92, 0.96, 1.02],
            },
            Self::Overcast => WeatherProfile {
                wind_strength: 0.78,
                flow_speed: 0.95,
                sun_attenuation: 0.44,
                fog_density_mult: 1.45,
                fog_start_m: 28.0,
                fog_height_falloff: 0.006,
                cloud_shift_delta: -0.34,
                haze_mult: 1.30,
                wetness_boost: 0.14,
                chop_mult: 1.10,
                precip_signed: 0.0,
                dust_amount: 0.0,
                fog_tint: [0.84, 0.88, 0.95],
            },
            Self::RainShower => WeatherProfile {
                wind_strength: 1.48,
                flow_speed: 1.65,
                sun_attenuation: 0.28,
                fog_density_mult: 2.35,
                fog_start_m: 14.0,
                fog_height_falloff: 0.0032, // rain haze persists into the sky
                cloud_shift_delta: -0.42,
                haze_mult: 1.75,
                wetness_boost: 0.92,
                chop_mult: 1.75,
                precip_signed: 0.85,
                dust_amount: 0.0,
                fog_tint: [0.70, 0.77, 0.86],
            },
            Self::ArcticSnow => WeatherProfile {
                wind_strength: 1.38,
                flow_speed: 1.25,
                sun_attenuation: 0.38,
                fog_density_mult: 2.60,
                fog_start_m: 12.0,
                fog_height_falloff: 0.0030,
                cloud_shift_delta: -0.40,
                haze_mult: 1.85,
                wetness_boost: 0.10,
                chop_mult: 1.30,
                precip_signed: -0.92, // negative = snow/frost
                dust_amount: 0.0,
                fog_tint: [0.96, 1.00, 1.08],
            },
            Self::DustHaze => WeatherProfile {
                wind_strength: 1.55,
                flow_speed: 1.50,
                sun_attenuation: 0.62,
                fog_density_mult: 2.85,
                fog_start_m: 12.0,
                fog_height_falloff: 0.0026, // dust wall fills sky & horizon
                cloud_shift_delta: 0.06,
                haze_mult: 2.10,
                wetness_boost: -0.35,
                chop_mult: 1.45,
                precip_signed: 0.0,
                dust_amount: 0.92,
                fog_tint: [1.34, 1.06, 0.72],
            },
            Self::BoraGale => WeatherProfile {
                wind_strength: 1.95,
                flow_speed: 2.05,
                sun_attenuation: 0.86,
                fog_density_mult: 1.15,
                fog_start_m: 34.0,
                fog_height_falloff: 0.008,
                cloud_shift_delta: -0.14,
                haze_mult: 1.15,
                wetness_boost: 0.18,
                chop_mult: 2.15,
                precip_signed: 0.12, // sea spray
                dust_amount: 0.0,
                fog_tint: [0.90, 0.97, 1.06],
            },
            Self::TropicalSquall => WeatherProfile {
                wind_strength: 1.90,
                flow_speed: 1.95,
                sun_attenuation: 0.24,
                fog_density_mult: 2.75,
                fog_start_m: 12.0,
                fog_height_falloff: 0.0028,
                cloud_shift_delta: -0.46,
                haze_mult: 1.95,
                wetness_boost: 1.00,
                chop_mult: 2.00,
                precip_signed: 1.00,
                dust_amount: 0.18,
                fog_tint: [0.80, 0.78, 0.76],
            },
        }
    }
}

#[derive(Debug, Clone, Copy)]
struct WeatherProfile {
    wind_strength: f32,
    flow_speed: f32,
    sun_attenuation: f32,
    fog_density_mult: f32,
    fog_start_m: f32,
    fog_height_falloff: f32,
    cloud_shift_delta: f32,
    haze_mult: f32,
    wetness_boost: f32,
    chop_mult: f32,
    /// >0 = rain intensity (0..1), <0 = snow/frost intensity (-1..0), 0 = dry
    precip_signed: f32,
    dust_amount: f32,
    fog_tint: [f32; 3],
}

pub struct Microclimate {
    biome: BiomeId,
    regime_idx: usize,
    target: WeatherKind,
    timer: f32,
    cycle_duration_s: f32,
    auto_cycle: bool,
    cur: WeatherProfile,
}

impl Microclimate {
    pub fn new() -> Self {
        let initial = WeatherKind::regimes_for_biome(BiomeId::Finland)[0];
        Self {
            biome: BiomeId::Finland,
            regime_idx: 0,
            target: initial,
            timer: 0.0,
            cycle_duration_s: 42.0,
            auto_cycle: true,
            cur: initial.target_profile(),
        }
    }

    pub fn state(&self) -> WeatherKind {
        self.target
    }

    pub fn wind_strength(&self) -> f32 {
        self.cur.wind_strength
    }

    pub fn flow_speed(&self) -> f32 {
        self.cur.flow_speed
    }

    pub fn sun_attenuation(&self) -> f32 {
        self.cur.sun_attenuation
    }

    pub fn fog_density_mult(&self) -> f32 {
        self.cur.fog_density_mult
    }

    pub fn fog_start_m(&self) -> f32 {
        self.cur.fog_start_m
    }

    pub fn fog_height_falloff(&self) -> f32 {
        self.cur.fog_height_falloff
    }

    pub fn fog_tint(&self) -> [f32; 3] {
        self.cur.fog_tint
    }

    pub fn precip_signed(&self) -> f32 {
        self.cur.precip_signed
    }

    pub fn dust_amount(&self) -> f32 {
        self.cur.dust_amount
    }

    pub fn set_biome(&mut self, biome: BiomeId) {
        if self.biome == biome {
            return;
        }
        self.biome = biome;
        let regimes = WeatherKind::regimes_for_biome(biome);
        // Keep current weather kind if authentic to new biome; otherwise smoothly adopt biome's natural primary regime.
        if let Some(pos) = regimes.iter().position(|&k| k == self.target) {
            self.regime_idx = pos;
        } else {
            self.regime_idx = 0;
            self.target = regimes[0];
            self.timer = 0.0;
        }
    }

    pub fn set_state(&mut self, kind: WeatherKind) {
        self.target = kind;
        self.timer = 0.0;
    }

    pub fn cycle_next(&mut self) -> WeatherKind {
        let regimes = WeatherKind::regimes_for_biome(self.biome);
        self.regime_idx = (self.regime_idx + 1) % regimes.len();
        self.target = regimes[self.regime_idx];
        self.timer = 0.0;
        self.target
    }

    pub fn set_auto_cycle(&mut self, on: bool) {
        self.auto_cycle = on;
    }

    pub fn encourages_shelter(&self) -> bool {
        matches!(
            self.target,
            WeatherKind::RainShower | WeatherKind::ArcticSnow | WeatherKind::TropicalSquall
        )
    }

    pub fn mist_active(&self) -> bool {
        matches!(
            self.target,
            WeatherKind::AdvectionFog | WeatherKind::RainShower | WeatherKind::TropicalSquall | WeatherKind::ArcticSnow
        )
    }

    pub fn step(&mut self, dt_raw: f32) {
        let dt = dt_raw.clamp(0.0, 0.05);
        if dt <= 0.0 {
            return;
        }
        if self.auto_cycle {
            self.timer += dt;
            if self.timer >= self.cycle_duration_s {
                self.cycle_next();
            }
        }
        let tgt = self.target.target_profile();
        // Smooth physical atmospheric transition (~6-8s settle time, no abrupt pop).
        let k = 1.0 - (-dt * 0.42).exp();
        self.cur.wind_strength += (tgt.wind_strength - self.cur.wind_strength) * k;
        self.cur.flow_speed += (tgt.flow_speed - self.cur.flow_speed) * k;
        self.cur.sun_attenuation += (tgt.sun_attenuation - self.cur.sun_attenuation) * k;
        self.cur.fog_density_mult += (tgt.fog_density_mult - self.cur.fog_density_mult) * k;
        self.cur.fog_start_m += (tgt.fog_start_m - self.cur.fog_start_m) * k;
        self.cur.fog_height_falloff += (tgt.fog_height_falloff - self.cur.fog_height_falloff) * k;
        self.cur.cloud_shift_delta += (tgt.cloud_shift_delta - self.cur.cloud_shift_delta) * k;
        self.cur.haze_mult += (tgt.haze_mult - self.cur.haze_mult) * k;
        self.cur.wetness_boost += (tgt.wetness_boost - self.cur.wetness_boost) * k;
        self.cur.chop_mult += (tgt.chop_mult - self.cur.chop_mult) * k;
        self.cur.precip_signed += (tgt.precip_signed - self.cur.precip_signed) * k;
        self.cur.dust_amount += (tgt.dust_amount - self.cur.dust_amount) * k;
        for i in 0..3 {
            self.cur.fog_tint[i] += (tgt.fog_tint[i] - self.cur.fog_tint[i]) * k;
        }
    }

    /// Modulates the active `BiomeUniform` in place so sky clouds, aerial haze,
    /// surface wetness, and wave chop respond continuously at every altitude.
    pub fn apply_to_biome(&self, b: &mut BiomeUniform) {
        b.ground_low[3] = (b.ground_low[3] + self.cur.wetness_boost).clamp(0.05, 1.65);
        b.water_shallow[3] = (b.water_shallow[3] * self.cur.chop_mult).clamp(0.25, 2.40);
        b.sky_horizon[3] = (b.sky_horizon[3] + self.cur.cloud_shift_delta).clamp(-0.46, 0.35);
        b.sky_zenith[3] = (b.sky_zenith[3] * self.cur.haze_mult).clamp(0.45, 2.60);
        // Slightly tint horizon & zenith under overcast/storm/dust/snow regimes.
        let overcast_w = (1.0 - self.cur.sun_attenuation).clamp(0.0, 0.85);
        let storm_sky = [
            0.22 * self.cur.fog_tint[0],
            0.25 * self.cur.fog_tint[1],
            0.30 * self.cur.fog_tint[2],
        ];
        for i in 0..3 {
            b.sky_horizon[i] = b.sky_horizon[i] * (1.0 - overcast_w * 0.55) + storm_sky[i] * (overcast_w * 0.55);
            b.sky_zenith[i] = b.sky_zenith[i] * (1.0 - overcast_w * 0.65) + storm_sky[i] * (overcast_w * 0.65);
        }
    }

    pub fn to_json(&self) -> String {
        format!(
            "{{\"state\":\"{}\",\"label_zh\":\"{}\",\"biome\":\"{}\",\"auto\":{},\"wind\":{:.2},\"flow\":{:.2},\"precip\":{:.2},\"dust\":{:.2},\"sun_att\":{:.2},\"mist\":{},\"shelter\":{}}}",
            self.target.slug(),
            self.target.label_zh(),
            self.biome.slug(),
            self.auto_cycle,
            self.cur.wind_strength,
            self.cur.flow_speed,
            self.cur.precip_signed,
            self.cur.dust_amount,
            self.cur.sun_attenuation,
            self.mist_active(),
            self.encourages_shelter(),
        )
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_biome_has_authentic_regimes_and_cycles_naturally() {
        for b in BiomeId::all() {
            let regimes = WeatherKind::regimes_for_biome(b);
            assert!(regimes.len() >= 4, "biome {:?} must have >=4 regimes", b);
        }
        // Egypt should never get ArcticSnow; Tundra should get ArcticSnow.
        assert!(!WeatherKind::regimes_for_biome(BiomeId::Egypt).contains(&WeatherKind::ArcticSnow));
        assert!(WeatherKind::regimes_for_biome(BiomeId::Tundra).contains(&WeatherKind::ArcticSnow));
        assert!(WeatherKind::regimes_for_biome(BiomeId::Sahel).contains(&WeatherKind::DustHaze));
    }

    #[test]
    fn auto_cycle_transitions_naturally_without_manual_input() {
        let mut mc = Microclimate::new();
        let start = mc.state();
        for _ in 0..(45 * 20) {
            mc.step(0.05);
        }
        assert_ne!(mc.state(), start);
    }

    #[test]
    fn biome_switch_adapts_weather_and_modulates_uniform() {
        let mut mc = Microclimate::new();
        mc.set_biome(BiomeId::Tundra);
        mc.set_state(WeatherKind::ArcticSnow);
        for _ in 0..200 {
            mc.step(0.05);
        }
        assert!(mc.precip_signed() < -0.7);
        let mut u = BiomeUniform::for_biome(BiomeId::Tundra);
        let base_cloud = u.sky_horizon[3];
        mc.apply_to_biome(&mut u);
        assert!(u.sky_horizon[3] < base_cloud);
    }
}
