//! Dynamic microclimate simulation: Clear -> Breezy -> Mist -> Squall.
//! Continuously interpolates wind, water chop, fog/mist, and light attenuation,
//! and signals the bird flock when severe weather encourages sheltering/landing.

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum WeatherState {
    Clear,
    Breezy,
    Mist,
    Squall,
}

impl WeatherState {
    pub fn from_index(i: u8) -> Self {
        match i % 4 {
            0 => Self::Clear,
            1 => Self::Breezy,
            2 => Self::Mist,
            _ => Self::Squall,
        }
    }

    pub fn index(self) -> u8 {
        match self {
            Self::Clear => 0,
            Self::Breezy => 1,
            Self::Mist => 2,
            Self::Squall => 3,
        }
    }

    pub fn slug(self) -> &'static str {
        match self {
            Self::Clear => "clear",
            Self::Breezy => "breezy",
            Self::Mist => "mist",
            Self::Squall => "squall",
        }
    }

    pub fn label_zh(self) -> &'static str {
        match self {
            Self::Clear => "晴空微风",
            Self::Breezy => "起风涌浪",
            Self::Mist => "湿地晨雾",
            Self::Squall => "阵风骤雨",
        }
    }

    fn target_params(self) -> (f32, f32, f32, f32) {
        // (wind_strength, flow_speed, sun_attenuation, fog_boost)
        match self {
            Self::Clear => (0.45, 0.75, 1.00, 1.00),
            Self::Breezy => (1.35, 1.45, 0.92, 1.15),
            Self::Mist => (0.28, 0.55, 0.78, 1.85),
            Self::Squall => (1.85, 1.90, 0.56, 2.25),
        }
    }
}

pub struct Microclimate {
    target: WeatherState,
    timer: f32,
    auto_cycle: bool,
    pub wind_strength: f32,
    pub flow_speed: f32,
    pub sun_attenuation: f32,
    pub fog_boost: f32,
}

impl Microclimate {
    pub fn new() -> Self {
        let (w, f, s, fb) = WeatherState::Clear.target_params();
        Self {
            target: WeatherState::Clear,
            timer: 0.0,
            auto_cycle: true,
            wind_strength: w,
            flow_speed: f,
            sun_attenuation: s,
            fog_boost: fb,
        }
    }

    pub fn state(&self) -> WeatherState {
        self.target
    }

    pub fn set_state(&mut self, state: WeatherState) {
        self.target = state;
        self.timer = 0.0;
    }

    pub fn cycle_next(&mut self) -> WeatherState {
        let next = WeatherState::from_index(self.target.index() + 1);
        self.set_state(next);
        next
    }

    /// Returns true when weather is harsh enough that cruising birds prefer landing.
    pub fn encourages_shelter(&self) -> bool {
        matches!(self.target, WeatherState::Squall)
    }

    pub fn mist_active(&self) -> bool {
        matches!(self.target, WeatherState::Mist | WeatherState::Squall)
    }

    pub fn step(&mut self, dt_raw: f32) {
        let dt = dt_raw.clamp(0.0, 0.05);
        if dt <= 0.0 {
            return;
        }
        if self.auto_cycle {
            self.timer += dt;
            if self.timer >= 38.0 {
                self.cycle_next();
            }
        }
        let (tw, tf, ts, tfb) = self.target.target_params();
        let k = 1.0 - (-dt * 0.65).exp();
        self.wind_strength += (tw - self.wind_strength) * k;
        self.flow_speed += (tf - self.flow_speed) * k;
        self.sun_attenuation += (ts - self.sun_attenuation) * k;
        self.fog_boost += (tfb - self.fog_boost) * k;
    }

    pub fn to_json(&self) -> String {
        format!(
            "{{\"state\":\"{}\",\"label_zh\":\"{}\",\"wind\":{:.2},\"flow\":{:.2},\"mist\":{},\"shelter\":{}}}",
            self.target.slug(),
            self.target.label_zh(),
            self.wind_strength,
            self.flow_speed,
            self.mist_active(),
            self.encourages_shelter(),
        )
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn microclimate_cycles_and_interpolates_smoothly() {
        let mut mc = Microclimate::new();
        assert_eq!(mc.state(), WeatherState::Clear);
        mc.set_state(WeatherState::Squall);
        for _ in 0..120 {
            mc.step(0.05);
        }
        assert!(mc.wind_strength > 1.6);
        assert!(mc.sun_attenuation < 0.65);
        assert!(mc.encourages_shelter());
        assert!(mc.mist_active());
    }
}
