//! Spatial-audio state, scheduling and environment parameters (pure Rust).
//!
//! The browser side (`experience/web/audio.js`) owns the Web Audio graph.
//! This module owns *decisions*: which voices exist, how loud/filtered each
//! source is at the listener, Doppler shift, occlusion, indoor/outdoor
//! acoustics, deterministic event scheduling and the subtitle cue that must
//! accompany every audible event. It has no web-sys dependency, so it unit
//! tests on the host and adds no audio middleware to the wasm bundle.
//!
//! Wiring (integrator, one line in `lib.rs`): `pub mod audio;`
//! The frame loop then calls [`AudioState::tick`] and forwards the returned
//! [`AudioCommand`]s to JS (`TidalAudio.applyCommands`).

/// Independent voice groups; each maps to one gain node in Web Audio.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum VoiceGroup {
    Ambience,  // natural background bed
    Wind,      // forest canopy + grass
    Birds,     // wingbeats, glide, feather friction, calls
    Water,     // stream, lake shore, waves
    Weather,   // rain and weather change
    Footsteps, // ground, boardwalk, mud, shallow water
    Devices,   // observation / research interaction cues
}

impl VoiceGroup {
    pub const ALL: [VoiceGroup; 7] = [
        VoiceGroup::Ambience,
        VoiceGroup::Wind,
        VoiceGroup::Birds,
        VoiceGroup::Water,
        VoiceGroup::Weather,
        VoiceGroup::Footsteps,
        VoiceGroup::Devices,
    ];
    pub fn id(self) -> &'static str {
        match self {
            VoiceGroup::Ambience => "ambience",
            VoiceGroup::Wind => "wind",
            VoiceGroup::Birds => "birds",
            VoiceGroup::Water => "water",
            VoiceGroup::Weather => "weather",
            VoiceGroup::Footsteps => "footsteps",
            VoiceGroup::Devices => "devices",
        }
    }
    /// Default group gain (linear). Devices stay quiet: documentary, not UI.
    pub fn default_gain(self) -> f32 {
        match self {
            VoiceGroup::Ambience => 0.50,
            VoiceGroup::Wind => 0.70,
            VoiceGroup::Birds => 0.90,
            VoiceGroup::Water => 0.65,
            VoiceGroup::Weather => 0.70,
            VoiceGroup::Footsteps => 0.80,
            VoiceGroup::Devices => 0.35,
        }
    }
}

#[derive(Clone, Copy, Debug, Default)]
pub struct Vec3 {
    pub x: f32,
    pub y: f32,
    pub z: f32,
}
impl Vec3 {
    pub fn new(x: f32, y: f32, z: f32) -> Self {
        Self { x, y, z }
    }
    fn sub(self, o: Vec3) -> Vec3 {
        Vec3::new(self.x - o.x, self.y - o.y, self.z - o.z)
    }
    fn dot(self, o: Vec3) -> f32 {
        self.x * o.x + self.y * o.y + self.z * o.z
    }
    fn len(self) -> f32 {
        self.dot(self).sqrt()
    }
}

/// Environment sampled by the scene each tick (all inputs clamped 0..=1
/// except wind speed in m/s and distances in metres).
#[derive(Clone, Copy, Debug)]
pub struct Environment {
    pub wind_speed_ms: f32,
    pub forest_cover: f32, // 0 open meadow .. 1 dense spruce wall
    pub grass_cover: f32,
    pub rain: f32,        // 0 dry .. 1 downpour
    pub stream_dist_m: f32,
    pub lake_dist_m: f32,
    pub sea_dist_m: f32,
    pub indoor: f32, // 0 open field .. 1 inside observation hide
    pub night: f32,  // 0 day .. 1 night (fewer calls, softer bed)
}
impl Default for Environment {
    fn default() -> Self {
        Self {
            wind_speed_ms: 3.0,
            forest_cover: 0.6,
            grass_cover: 0.8,
            rain: 0.0,
            stream_dist_m: 8.0,
            lake_dist_m: 120.0,
            sea_dist_m: 4000.0,
            indoor: 0.0,
            night: 0.0,
        }
    }
}

/// Continuous bed levels derived from the environment. JS smooths these
/// with `setTargetAtTime`; Rust only decides the targets.
#[derive(Clone, Copy, Debug, Default)]
pub struct BedLevels {
    pub ambience: f32,
    pub wind_forest: f32,
    pub wind_grass: f32,
    pub stream: f32,
    pub lake: f32,
    pub waves: f32,
    pub rain: f32,
    /// Reverb send 0..=1 and lowpass ceiling (Hz) for the master bed:
    /// inside the hide the world is muffled and a little boxy.
    pub reverb_send: f32,
    pub bed_lowpass_hz: f32,
}

fn clamp01(v: f32) -> f32 {
    v.clamp(0.0, 1.0)
}
/// Inverse-distance falloff matching Web Audio `distanceModel: "inverse"`.
pub fn distance_gain(dist_m: f32, ref_m: f32, rolloff: f32) -> f32 {
    let d = dist_m.max(ref_m);
    ref_m / (ref_m + rolloff * (d - ref_m))
}

pub fn bed_levels(env: &Environment) -> BedLevels {
    let wind = clamp01(env.wind_speed_ms / 14.0);
    let gust_base = 0.15 + 0.85 * wind;
    let indoor_muffle = 1.0 - 0.55 * clamp01(env.indoor);
    BedLevels {
        ambience: (0.35 - 0.15 * clamp01(env.night)) * indoor_muffle,
        wind_forest: gust_base * clamp01(env.forest_cover) * indoor_muffle,
        wind_grass: gust_base * 0.7 * clamp01(env.grass_cover) * indoor_muffle,
        stream: distance_gain(env.stream_dist_m, 2.0, 1.0) * indoor_muffle,
        lake: distance_gain(env.lake_dist_m, 6.0, 1.0) * 0.8 * indoor_muffle,
        waves: distance_gain(env.sea_dist_m, 25.0, 1.0) * 0.9,
        rain: clamp01(env.rain).powf(1.4),
        reverb_send: 0.08 + 0.35 * clamp01(env.indoor),
        bed_lowpass_hz: 18_000.0 - 13_500.0 * clamp01(env.indoor),
    }
}

/// A positioned sound source tracked by the scene.
#[derive(Clone, Copy, Debug)]
pub struct Source {
    pub pos: Vec3,
    pub vel: Vec3, // m/s, for Doppler
    /// 0 = clear line of sight, 1 = fully occluded (barn wall, hide wall).
    pub occlusion: f32,
}

/// Spatial parameters handed to one PannerNode + occlusion biquad.
#[derive(Clone, Copy, Debug)]
pub struct SpatialParams {
    pub gain: f32,
    pub lowpass_hz: f32,
    /// Playback-rate multiplier (>1 approaching, <1 receding).
    pub doppler_rate: f32,
    pub distance_m: f32,
}

pub const SPEED_OF_SOUND: f32 = 343.0;

pub fn spatial_params(listener: Vec3, listener_vel: Vec3, src: &Source) -> SpatialParams {
    let rel = src.pos.sub(listener);
    let dist = rel.len().max(0.01);
    let dir = Vec3::new(rel.x / dist, rel.y / dist, rel.z / dist);
    // Radial velocity: positive when the source closes on the listener.
    let closing = listener_vel.sub(src.vel).dot(dir);
    let doppler_rate = ((SPEED_OF_SOUND + closing) / SPEED_OF_SOUND).clamp(0.82, 1.22);
    let occ = clamp01(src.occlusion);
    SpatialParams {
        gain: distance_gain(dist, 1.5, 1.0) * (1.0 - 0.75 * occ),
        // Occlusion is mostly a lowpass story: 18 kHz clear -> ~700 Hz walled.
        lowpass_hz: 18_000.0 * (700.0f32 / 18_000.0).powf(occ),
        doppler_rate,
        distance_m: dist,
    }
}

/// Discrete audible events. Every variant has a subtitle: sound that a
/// viewer cannot hear must still be readable (accessibility + film track).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum AudioEvent {
    WingFlap,
    GlideFeather,
    GooseCall,       // white-fronted / barnacle goose honk
    DistantFlock,    // far skein of geese
    CraneCall,
    SwanCall,
    WaderCall,
    FootstepGrass,
    FootstepBoard,
    FootstepMud,
    FootstepShallow,
    ScopeAdjust,
    CameraShutter,
    RecorderBeep,
    RainOnset,
    WindGust,
}

impl AudioEvent {
    pub fn group(self) -> VoiceGroup {
        use AudioEvent::*;
        match self {
            WingFlap | GlideFeather | GooseCall | DistantFlock | CraneCall | SwanCall
            | WaderCall => VoiceGroup::Birds,
            FootstepGrass | FootstepBoard | FootstepMud | FootstepShallow => {
                VoiceGroup::Footsteps
            }
            ScopeAdjust | CameraShutter | RecorderBeep => VoiceGroup::Devices,
            RainOnset => VoiceGroup::Weather,
            WindGust => VoiceGroup::Wind,
        }
    }
    pub fn id(self) -> &'static str {
        use AudioEvent::*;
        match self {
            WingFlap => "wing_flap",
            GlideFeather => "glide_feather",
            GooseCall => "goose_call",
            DistantFlock => "distant_flock",
            CraneCall => "crane_call",
            SwanCall => "swan_call",
            WaderCall => "wader_call",
            FootstepGrass => "footstep_grass",
            FootstepBoard => "footstep_board",
            FootstepMud => "footstep_mud",
            FootstepShallow => "footstep_shallow",
            ScopeAdjust => "scope_adjust",
            CameraShutter => "camera_shutter",
            RecorderBeep => "recorder_beep",
            RainOnset => "rain_onset",
            WindGust => "wind_gust",
        }
    }
    /// Documentary subtitle (zh), shown while the sound plays.
    pub fn subtitle(self) -> &'static str {
        use AudioEvent::*;
        match self {
            WingFlap => "[雁群振翅]",
            GlideFeather => "[滑翔时羽毛擦过气流]",
            GooseCall => "[白额雁鸣叫]",
            DistantFlock => "[远处雁群的叫声]",
            CraneCall => "[灰鹤鸣叫]",
            SwanCall => "[天鹅鸣叫]",
            WaderCall => "[涉禽短促的哨音]",
            FootstepGrass => "[脚步踏过草地]",
            FootstepBoard => "[脚步踩在木栈道上]",
            FootstepMud => "[脚步陷进泥地]",
            FootstepShallow => "[脚步涉过浅水]",
            ScopeAdjust => "[望远镜轻轻转动]",
            CameraShutter => "[相机快门]",
            RecorderBeep => "[记录仪提示音]",
            RainOnset => "[雨声渐起]",
            WindGust => "[一阵风穿过林带]",
        }
    }
    pub fn subtitle_secs(self) -> f32 {
        use AudioEvent::*;
        match self {
            DistantFlock | RainOnset | WindGust => 3.5,
            GooseCall | CraneCall | SwanCall => 2.5,
            _ => 1.6,
        }
    }
}

/// One instruction for the JS graph.
#[derive(Clone, Debug)]
pub enum AudioCommand {
    SetBeds(BedLevels),
    Emit {
        event: AudioEvent,
        source: Option<Source>,
        gain: f32,
    },
    Subtitle {
        text: &'static str,
        secs: f32,
    },
}

/// Deterministic scheduler: same seed + same environment = same soundscape,
/// so a recorded film take is reproducible. xorshift64*, no rand crate.
pub struct AudioState {
    rng: u64,
    pub env: Environment,
    pub listener: Vec3,
    pub listener_vel: Vec3,
    next_call_s: f32,
    next_gust_s: f32,
    was_raining: bool,
    time_s: f32,
}

impl AudioState {
    pub fn new(seed: u64) -> Self {
        Self {
            rng: seed.max(1),
            env: Environment::default(),
            listener: Vec3::default(),
            listener_vel: Vec3::default(),
            next_call_s: 4.0,
            next_gust_s: 9.0,
            was_raining: false,
            time_s: 0.0,
        }
    }
    fn next_f32(&mut self) -> f32 {
        let mut x = self.rng;
        x ^= x >> 12;
        x ^= x << 25;
        x ^= x >> 27;
        self.rng = x;
        let v = x.wrapping_mul(0x2545_F491_4F6C_DD1D);
        (v >> 40) as f32 / (1u64 << 24) as f32
    }
    fn range(&mut self, lo: f32, hi: f32) -> f32 {
        lo + (hi - lo) * self.next_f32()
    }

    /// Advance `dt` seconds; returns commands for JS. Beds are re-sent only
    /// as targets (JS smooths), events carry their subtitle with them.
    pub fn tick(&mut self, dt: f32) -> Vec<AudioCommand> {
        let dt = dt.clamp(0.0, 0.25);
        self.time_s += dt;
        let mut out = vec![AudioCommand::SetBeds(bed_levels(&self.env))];

        let raining = self.env.rain > 0.05;
        if raining && !self.was_raining {
            out.push(AudioCommand::Emit {
                event: AudioEvent::RainOnset,
                source: None,
                gain: 0.6,
            });
            out.push(AudioCommand::Subtitle {
                text: AudioEvent::RainOnset.subtitle(),
                secs: AudioEvent::RainOnset.subtitle_secs(),
            });
        }
        self.was_raining = raining;

        if self.time_s >= self.next_gust_s {
            // Gusts only when there is wind to gust.
            if self.env.wind_speed_ms > 4.0 {
                out.push(AudioCommand::Emit {
                    event: AudioEvent::WindGust,
                    source: None,
                    gain: clamp01(self.env.wind_speed_ms / 14.0),
                });
                out.push(AudioCommand::Subtitle {
                    text: AudioEvent::WindGust.subtitle(),
                    secs: AudioEvent::WindGust.subtitle_secs(),
                });
            }
            self.next_gust_s = self.time_s + self.range(7.0, 20.0);
        }

        if self.time_s >= self.next_call_s {
            // Calls thin out at night and in heavy rain.
            let activity =
                (1.0 - 0.8 * clamp01(self.env.night)) * (1.0 - 0.6 * clamp01(self.env.rain));
            if self.next_f32() < activity {
                let pick = self.next_f32();
                let event = if pick < 0.45 {
                    AudioEvent::GooseCall
                } else if pick < 0.65 {
                    AudioEvent::DistantFlock
                } else if pick < 0.8 {
                    AudioEvent::WaderCall
                } else if pick < 0.92 {
                    AudioEvent::CraneCall
                } else {
                    AudioEvent::SwanCall
                };
                // Place the caller somewhere plausible around the listener.
                let ang = self.range(0.0, std::f32::consts::TAU);
                let dist = self.range(18.0, 90.0);
                let src = Source {
                    pos: Vec3::new(
                        self.listener.x + dist * ang.cos(),
                        self.listener.y + self.range(0.0, 25.0),
                        self.listener.z + dist * ang.sin(),
                    ),
                    vel: Vec3::default(),
                    occlusion: clamp01(self.env.indoor) * 0.7,
                };
                out.push(AudioCommand::Emit {
                    event,
                    source: Some(src),
                    gain: 0.9,
                });
                out.push(AudioCommand::Subtitle {
                    text: event.subtitle(),
                    secs: event.subtitle_secs(),
                });
            }
            self.next_call_s = self.time_s + self.range(5.0, 16.0);
        }
        out
    }
}

/// Serialise commands to the JSON contract `TidalAudio.applyCommands`
/// expects (see docs/AUDIO.md). Hand-written: no serde dependency.
/// Event gain is source level only, WITHOUT distance attenuation —
/// the PannerNode inverse model owns distance (no double attenuation).
pub fn commands_to_json(commands: &[AudioCommand]) -> String {
    let mut out = String::from("[");
    for (i, c) in commands.iter().enumerate() {
        if i > 0 { out.push(','); }
        match c {
            AudioCommand::SetBeds(b) => out.push_str(&format!(
                "{{\"type\":\"beds\",\"levels\":{{\"ambience\":{:.4},\"wind_forest\":{:.4},\"wind_grass\":{:.4},\"stream\":{:.4},\"lake\":{:.4},\"waves\":{:.4},\"rain\":{:.4},\"reverb_send\":{:.4},\"bed_lowpass_hz\":{:.1}}}}}",
                b.ambience, b.wind_forest, b.wind_grass, b.stream, b.lake, b.waves, b.rain,
                b.reverb_send, b.bed_lowpass_hz)),
            AudioCommand::Emit { event, source, gain } => {
                let src = match source {
                    Some(s) => format!(
                        "{{\"pos\":[{:.2},{:.2},{:.2}],\"vel\":[{:.2},{:.2},{:.2}],\"occlusion\":{:.3}}}",
                        s.pos.x, s.pos.y, s.pos.z, s.vel.x, s.vel.y, s.vel.z, s.occlusion),
                    None => "null".to_string(),
                };
                out.push_str(&format!(
                    "{{\"type\":\"emit\",\"event\":\"{}\",\"gain\":{:.3},\"source\":{}}}",
                    event.id(), gain, src));
            }
            AudioCommand::Subtitle { text, secs } => out.push_str(&format!(
                "{{\"type\":\"subtitle\",\"text\":\"{}\",\"secs\":{:.2}}}", text, secs)),
        }
    }
    out.push(']');
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn distance_falloff_matches_inverse_model() {
        assert!((distance_gain(1.5, 1.5, 1.0) - 1.0).abs() < 1e-6);
        assert!(distance_gain(30.0, 1.5, 1.0) < 0.06);
        assert!(distance_gain(3.0, 1.5, 1.0) > distance_gain(30.0, 1.5, 1.0));
    }

    #[test]
    fn doppler_sign_and_clamp() {
        let listener = Vec3::default();
        let approaching = Source {
            pos: Vec3::new(50.0, 0.0, 0.0),
            vel: Vec3::new(-20.0, 0.0, 0.0),
            occlusion: 0.0,
        };
        let receding = Source {
            vel: Vec3::new(20.0, 0.0, 0.0),
            ..approaching
        };
        assert!(spatial_params(listener, Vec3::default(), &approaching).doppler_rate > 1.0);
        assert!(spatial_params(listener, Vec3::default(), &receding).doppler_rate < 1.0);
    }

    #[test]
    fn occlusion_muffles_and_quiets() {
        let clear = Source {
            pos: Vec3::new(10.0, 0.0, 0.0),
            vel: Vec3::default(),
            occlusion: 0.0,
        };
        let walled = Source {
            occlusion: 1.0,
            ..clear
        };
        let a = spatial_params(Vec3::default(), Vec3::default(), &clear);
        let b = spatial_params(Vec3::default(), Vec3::default(), &walled);
        assert!(b.lowpass_hz < 1000.0 && b.gain < a.gain);
    }

    #[test]
    fn indoor_bed_is_muffled_with_more_reverb() {
        let out = bed_levels(&Environment::default());
        let inside = bed_levels(&Environment {
            indoor: 1.0,
            ..Environment::default()
        });
        assert!(inside.bed_lowpass_hz < out.bed_lowpass_hz);
        assert!(inside.reverb_send > out.reverb_send);
        assert!(inside.wind_forest < out.wind_forest);
    }

    #[test]
    fn every_event_has_subtitle_and_group() {
        use AudioEvent::*;
        for e in [
            WingFlap, GlideFeather, GooseCall, DistantFlock, CraneCall, SwanCall, WaderCall,
            FootstepGrass, FootstepBoard, FootstepMud, FootstepShallow, ScopeAdjust,
            CameraShutter, RecorderBeep, RainOnset, WindGust,
        ] {
            assert!(e.subtitle().starts_with('['), "{e:?} missing subtitle");
            assert!(VoiceGroup::ALL.contains(&e.group()));
        }
    }

    #[test]
    fn commands_json_matches_js_contract() {
        let mut s = AudioState::new(3104);
        let mut json = String::new();
        for _ in 0..200 {
            json = commands_to_json(&s.tick(0.1));
            if json.contains("\"type\":\"emit\"") { break; }
        }
        assert!(json.starts_with("[{\"type\":\"beds\""));
        assert!(json.contains("\"bed_lowpass_hz\""));
        // Balanced braces/brackets is a cheap shape check without a parser.
        assert_eq!(json.matches('{').count(), json.matches('}').count());
        assert_eq!(json.matches('[').count(), json.matches(']').count());
    }

    #[test]
    fn scheduler_is_deterministic() {
        let run = || {
            let mut s = AudioState::new(3104);
            let mut ids = Vec::new();
            for _ in 0..600 {
                for c in s.tick(0.1) {
                    if let AudioCommand::Emit { event, .. } = c {
                        ids.push(event.id());
                    }
                }
            }
            ids
        };
        assert_eq!(run(), run());
        assert!(!run().is_empty());
    }
}
