//! W4：3104 真实轨迹回放与跟随镜头。
//!
//! 只依赖 glam 与 Rust 标准库；复用 [`super::Track`] / [`super::GeoFix`] /
//! [`super::ReplaySample`]，不复制 23 点 CSV 数据，不新建第二份 Track。
//!
//! ## 坐标与展示语义（数据真实性铁律）
//!
//! - 横向（XZ）：以轨迹首点经纬度为原点做局部等距圆柱近似（东 / 北，米），再按最大水平
//!   跨度做**均匀压缩投影**：真实航迹约 860 km 级被压缩到 `span_m` 米的展示尺度。
//!   这是示意性展示投影，不是真实平面位置。
//! - 竖向（Y）：`y = y_offset_m`，是**固定显示偏移**，不是真实飞行高度。真实椭球高
//!   不参与 3D 定位；椭球高只通过 [`ReplayLayout::altitude_m`] 原样读出供读数展示，
//!   缺测保持 `None`，绝不插值或补零编造。
//! - 缺口（`gap_before`）：跨 gap 不连线、不插值；缺测样本（NoData）时跟随镜头
//!   重置历史并停在原地，不跳变、不跨缺测插值。

use glam::Vec3;

use super::{GeoFix, Track};

/// 平均地球半径（米），用于 ENU 局部平面换算。
const EARTH_RADIUS_M: f64 = 6_371_008.8;

/// 轨迹时间步长超过该值（秒）视为 seek / loop 造成的不连续，重置阻尼历史。
const MAX_TRACK_TIME_STEP_SECONDS: f64 = 10.0;

/// 跨度下限，防止首点重合导致除零。
const TINY_SPAN_M: f64 = 1.0e-6;

/// WGS84 经纬度 f64 → 局部近似 → 示意压缩场景坐标 f32。
///
/// 见模块级文档：横向为示意压缩投影，Y 为固定显示偏移，真实椭球高不参与 3D 定位。
#[derive(Clone, Copy, Debug)]
pub struct ReplayLayout {
    origin_lat_rad: f64,
    origin_lon_rad: f64,
    /// 压缩系数 k = span_m / max(真实跨度, tiny)。
    scale: f64,
    anchor_x: f32,
    anchor_z: f32,
    y_offset_m: f32,
}

impl ReplayLayout {
    /// 以轨迹首点经纬为局部投影原点，求全部定位点的最大水平跨度，按 `span_m` 均匀压缩。
    ///
    /// - `span_m`：横向展示尺度（米）。输入非有限或非正时退化为 1.0。
    /// - `y_offset_m`：固定显示偏移（米），**不是真实高度**。
    /// - `anchor_xz`：场景 XZ 锚点（+X 东、+Y 上、+Z 南）。
    pub fn new(track: &Track, span_m: f32, y_offset_m: f32, anchor_xz: [f32; 2]) -> Self {
        let first = &track.fixes()[0];
        let origin_lat_rad = first.lat_deg.to_radians();
        let origin_lon_rad = first.lon_deg.to_radians();

        let mut max_east = 0.0f64;
        let mut max_north = 0.0f64;
        for fix in track.fixes() {
            let (east, north) = local_render_offset_m(
                origin_lat_rad,
                origin_lon_rad,
                fix.lat_deg.to_radians(),
                fix.lon_deg.to_radians(),
            );
            max_east = max_east.max(east.abs());
            max_north = max_north.max(north.abs());
        }
        let span = max_east.max(max_north).max(TINY_SPAN_M);

        let span_m = if span_m.is_finite() && span_m > 0.0 {
            span_m as f64
        } else {
            1.0
        };
        let scale = span_m / span;

        Self {
            origin_lat_rad,
            origin_lon_rad,
            scale,
            anchor_x: anchor_xz[0],
            anchor_z: anchor_xz[1],
            y_offset_m,
        }
    }

    /// 经纬度 → 场景坐标。
    ///
    /// `scene_pos = anchor + (east * k, 0, −north * k)`，`y = y_offset_m`。
    /// 横向为示意压缩投影；返回的 Y 是固定显示偏移，**不携带真实椭球高**。
    pub fn scene_pos(&self, lat_deg: f64, lon_deg: f64) -> Vec3 {
        let (east, north) = local_render_offset_m(
            self.origin_lat_rad,
            self.origin_lon_rad,
            lat_deg.to_radians(),
            lon_deg.to_radians(),
        );
        Vec3::new(
            self.anchor_x + (east * self.scale) as f32,
            self.y_offset_m,
            self.anchor_z - (north * self.scale) as f32,
        )
    }

    /// 按 `gap_before` 切段：返回连续定位点的下标列表；跨 gap 不连线。
    pub fn segments(track: &Track) -> Vec<Vec<usize>> {
        let mut segments: Vec<Vec<usize>> = Vec::new();
        for (index, fix) in track.fixes().iter().enumerate() {
            if fix.gap_before || segments.is_empty() {
                segments.push(Vec::new());
            }
            segments
                .last_mut()
                .expect("segments was just pushed")
                .push(index);
        }
        segments
    }

    /// 原样返回真实椭球高（米）；缺测保持 `None`，不编造、不补零。
    ///
    /// 该高度**不用于** 3D 定位，仅供读数展示。
    pub fn altitude_m(&self, fix: &GeoFix) -> Option<f64> {
        fix.height_m.map(|h| h as f64)
    }
}

/// 跟随镜头一帧的位姿：相机位置与注视目标（场景坐标，米）。
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct FollowPose {
    pub position: Vec3,
    pub target: Vec3,
}

/// 跟随镜头参数（默认值按契约 §5）。
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct FollowCameraConfig {
    /// 镜头相对鸟的后方距离（米）。
    pub trailing_distance_m: f32,
    /// 相对飞行方向的侧向偏移（米）。
    pub side_offset_m: f32,
    /// 高于鸟的高度（米，显示偏移语义）。
    pub height_m: f32,
    /// 注视目标的前瞻距离（米）。
    pub look_ahead_m: f32,
    /// 位置 / 目标阻尼时间常数（秒）。
    pub damping_seconds: f32,
    /// 速度平滑时间常数（秒）。
    pub velocity_smoothing_seconds: f32,
    /// 水平速度低于此值时不更新飞行朝向（米/秒）。
    pub minimum_heading_speed_mps: f32,
}

impl Default for FollowCameraConfig {
    fn default() -> Self {
        Self {
            trailing_distance_m: 24.0,
            side_offset_m: 7.0,
            height_m: 8.0,
            look_ahead_m: 18.0,
            damping_seconds: 0.45,
            velocity_smoothing_seconds: 0.7,
            minimum_heading_speed_mps: 0.5,
        }
    }
}

/// 跟随相机：速度由**轨迹时间**差计算（与倍速、帧率无关），水平速度定朝向，
/// 平滑阻尼位置与目标。
#[derive(Clone, Copy, Debug)]
pub struct FollowCamera {
    config: FollowCameraConfig,
    position: Option<Vec3>,
    target: Option<Vec3>,
    previous_bird: Option<Vec3>,
    previous_sample_time_seconds: Option<f64>,
    smoothed_velocity: Vec3,
    heading: Vec3,
    orbit_yaw: f32,
    orbit_elevation: f32,
    orbit_zoom: f32,
}

impl FollowCamera {
    pub fn new(config: FollowCameraConfig) -> Self {
        Self {
            config,
            position: None,
            target: None,
            previous_bird: None,
            previous_sample_time_seconds: None,
            smoothed_velocity: Vec3::ZERO,
            heading: Vec3::NEG_Z,
            orbit_yaw: 0.0,
            orbit_elevation: 0.0,
            orbit_zoom: 1.0,
        }
    }

    /// 推进一帧。
    ///
    /// - `bird_scene`：鸟在场景坐标中的位置（由 [`ReplayLayout::scene_pos`] 得到）。
    /// - `sample_present`：样本是否有效；`false`（NoData）时重置历史并返回 `None`，
    ///   相机停在原地不跳变、不跨缺测插值。
    /// - `sample_time_s`：**轨迹时间**（Unix 秒，由 utc_ms / 1000 得来）。速度差按
    ///   轨迹时间计算，因此与回放倍速、渲染帧率无关。
    /// - `frame_dt_s`：渲染帧间隔（秒），仅用于位置 / 目标阻尼。
    ///
    /// seek / loop 造成轨迹时间不连续（时间差 ≤ 0 或 > 10 s）时，先重置阻尼历史，
    /// 再按新样本直接给位姿，不做跨缺测插值。
    pub fn update_enu(
        &mut self,
        bird_scene: Vec3,
        sample_present: bool,
        sample_time_s: f64,
        frame_dt_s: f32,
    ) -> Option<FollowPose> {
        if !sample_present || !bird_scene.is_finite() || !sample_time_s.is_finite() {
            self.reset();
            return None;
        }

        let frame_dt = if frame_dt_s.is_finite() {
            frame_dt_s.clamp(0.0, 10.0)
        } else {
            0.0
        };

        let track_dt = self
            .previous_sample_time_seconds
            .map(|previous| sample_time_s - previous);

        // seek / loop 等轨迹时间不连续：重置历史，不做跨段插值。
        if track_dt.map_or(false, |step| {
            step <= 0.0 || step > MAX_TRACK_TIME_STEP_SECONDS
        }) {
            self.reset();
        }

        if let (Some(previous_bird), Some(track_dt)) =
            (self.previous_bird, track_dt.filter(|step| *step > 0.0))
        {
            let measured_velocity = (bird_scene - previous_bird) / track_dt as f32;
            let alpha = smoothing_alpha(
                track_dt as f32,
                self.config.velocity_smoothing_seconds,
            );
            self.smoothed_velocity = self.smoothed_velocity.lerp(measured_velocity, alpha);
        } else {
            self.smoothed_velocity = Vec3::ZERO;
        }

        self.previous_bird = Some(bird_scene);
        self.previous_sample_time_seconds = Some(sample_time_s);

        // 水平速度定朝向；低速保持原朝向，朝向退化时回退到 −Z 北。
        let horizontal = Vec3::new(
            self.smoothed_velocity.x,
            0.0,
            self.smoothed_velocity.z,
        );
        if horizontal.length() >= self.config.minimum_heading_speed_mps.max(0.0) {
            self.heading = horizontal.normalize_or_zero();
        }
        if self.heading.length_squared() < 1.0e-6 {
            self.heading = Vec3::NEG_Z;
        }

        Some(self.pose_for_heading(bird_scene, frame_dt))
    }

    /// Browser UI clock: heading comes from a contiguous route edge, not a
    /// per-frame velocity threshold in the visually compressed world.
    pub(crate) fn update_route_pose(&mut self, bird: Vec3, heading: Option<Vec3>, snap: bool, dt: f32) -> FollowPose {
        if snap { self.reset(); }
        if let Some(heading) = heading.and_then(|h| Vec3::new(h.x, 0.0, h.z).try_normalize()) {
            self.heading = heading;
        }
        self.pose_for_heading(bird, dt.clamp(0.0, 0.25))
    }

    /// View only: free look is independent of the historical playback clock.
    pub(crate) fn set_orbit(&mut self, yaw: f32, elevation: f32, zoom: f32) {
        if !yaw.is_finite() || !elevation.is_finite() || !zoom.is_finite() { return; }
        let yaw = yaw % std::f32::consts::TAU;
        let elevation = elevation.clamp(-0.30, 0.85);
        let zoom = zoom.clamp(0.65, 2.0);
        if (yaw, elevation, zoom) == (self.orbit_yaw, self.orbit_elevation, self.orbit_zoom) { return; }
        self.orbit_yaw = yaw;
        self.orbit_elevation = elevation;
        self.orbit_zoom = zoom;
    }

    pub(crate) fn orbit_active(&self) -> bool {
        (self.orbit_yaw, self.orbit_elevation, self.orbit_zoom) != (0.0, 0.0, 1.0)
    }

    fn pose_for_heading(&mut self, bird_scene: Vec3, frame_dt: f32) -> FollowPose {
        let right = self.heading.cross(Vec3::Y).normalize_or_zero();
        let desired_position = bird_scene
            - self.heading * self.config.trailing_distance_m.max(0.0)
            + right * self.config.side_offset_m
            + Vec3::Y * self.config.height_m;
        let desired_target = bird_scene + self.heading * self.config.look_ahead_m.max(0.0);
        let pose = match (self.position, self.target) {
            (Some(position), Some(target)) => {
                let alpha = smoothing_alpha(frame_dt, self.config.damping_seconds);
                FollowPose {
                    position: position.lerp(desired_position, alpha),
                    target: target.lerp(desired_target, alpha),
                }
            }
            _ => FollowPose {
                position: desired_position,
                target: desired_target,
            },
        };

        self.position = Some(pose.position);
        self.target = Some(pose.target);
        if !self.orbit_active() { return pose; }

        // Add the explicit camera input after damping the legacy follow pose.
        // This responds even at dt=0 and reset recovers the exact base pose.
        let local = desired_position - bird_scene;
        let flat = Vec3::new(local.x, 0.0, local.z);
        let length = local.length().max(1.0) * self.orbit_zoom;
        let bearing = glam::Quat::from_rotation_y(self.orbit_yaw) *
            flat.try_normalize().unwrap_or(Vec3::Z);
        let elevation = (local.y.atan2(flat.length()) + self.orbit_elevation).clamp(0.10, 1.2);
        let offset = (bearing * elevation.cos() + Vec3::Y * elevation.sin()) * length;
        let adjustment = ((self.orbit_yaw * 0.5).sin().abs() * 4.0)
            .max(self.orbit_elevation.abs() * 4.0)
            .max((self.orbit_zoom - 1.0).abs() * 2.0)
            .clamp(0.0, 1.0);
        FollowPose {
            position: pose.position + (offset - local),
            target: pose.target.lerp(bird_scene, adjustment),
        }
    }

    /// 清除位置、目标、速度与朝向历史。
    pub fn reset(&mut self) {
        self.position = None;
        self.target = None;
        self.previous_bird = None;
        self.previous_sample_time_seconds = None;
        self.smoothed_velocity = Vec3::ZERO;
        self.heading = Vec3::NEG_Z;
    }
}

/// 回放末尾策略。
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum EndPolicy {
    /// 到末尾后停留在最后时刻。
    Clamp,
    /// 到末尾后从起点循环。
    Loop,
    /// 到末尾后停止推进。
    Stop,
}

/// 回放时间线。`time_seconds` 为 Unix 秒（由 utc_ms / 1000 得来）。
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Timeline {
    pub time_seconds: f64,
    pub speed_multiplier: f64,
    pub playing: bool,
    pub end_policy: EndPolicy,
}

impl Default for Timeline {
    fn default() -> Self {
        Self {
            time_seconds: 0.0,
            speed_multiplier: 1.0,
            playing: false,
            end_policy: EndPolicy::Clamp,
        }
    }
}

impl Timeline {
    /// 契约 §5 允许的倍速档位：1×、10×、60×、600×、3600×。
    pub const SPEEDS: [f64; 5] = [1.0, 10.0, 60.0, 600.0, 3600.0];

    /// 设置倍速；仅接受 [`Self::SPEEDS`] 内的档位，成功返回 `true`。
    pub fn set_speed(&mut self, multiplier: f64) -> bool {
        if Self::SPEEDS.contains(&multiplier) {
            self.speed_multiplier = multiplier;
            true
        } else {
            false
        }
    }

    /// 拖动定位到给定 Unix 秒；提供轨迹范围时夹取到范围内。非有限输入忽略。
    pub fn seek(&mut self, unix_seconds: f64, range: Option<(f64, f64)>) {
        if !unix_seconds.is_finite() {
            return;
        }
        self.time_seconds = match range {
            Some((start, end))
                if start.is_finite() && end.is_finite() && start <= end =>
            {
                unix_seconds.clamp(start, end)
            }
            _ => unix_seconds,
        };
    }

    /// 按帧间隔 × 倍速推进时间并应用末尾策略。
    ///
    /// 返回 `false` 表示 Stop 策略已到末尾（不再推进）；其余情况返回 `true`。
    pub fn advance(&mut self, frame_delta_seconds: f64, range: (f64, f64)) -> bool {
        if !self.playing
            || !frame_delta_seconds.is_finite()
            || frame_delta_seconds <= 0.0
            || !range.0.is_finite()
            || !range.1.is_finite()
            || range.0 > range.1
        {
            return self.playing;
        }

        let next = self.time_seconds + frame_delta_seconds * self.speed_multiplier;
        if next <= range.1 {
            self.time_seconds = next.max(range.0);
            return true;
        }

        match self.end_policy {
            EndPolicy::Clamp => {
                self.time_seconds = range.1;
                self.playing = false;
                true
            }
            EndPolicy::Loop => {
                let duration = range.1 - range.0;
                self.time_seconds = if duration > 0.0 {
                    range.0 + (next - range.0).rem_euclid(duration)
                } else {
                    range.0
                };
                true
            }
            EndPolicy::Stop => {
                self.time_seconds = range.1;
                self.playing = false;
                false
            }
        }
    }
}

/// 经纬度仅供视觉的等距圆柱近似（平均纬度修正），并非严格的椭球 ECEF→ENU。
/// 该 f64 计算既不回写全球数据，也不作为 Fig1 航迹里程。
fn local_render_offset_m(
    origin_lat_rad: f64,
    origin_lon_rad: f64,
    lat_rad: f64,
    lon_rad: f64,
) -> (f64, f64) {
    let dlat = lat_rad - origin_lat_rad;
    let dlon = normalize_longitude_radians(lon_rad - origin_lon_rad);
    let east = EARTH_RADIUS_M * dlon * ((origin_lat_rad + lat_rad) * 0.5).cos();
    let north = EARTH_RADIUS_M * dlat;
    (east, north)
}

fn normalize_longitude_radians(value: f64) -> f64 {
    (value + std::f64::consts::PI).rem_euclid(std::f64::consts::TAU) - std::f64::consts::PI
}

/// 指数阻尼 / 平滑系数：`1 − exp(−dt / τ)`。
fn smoothing_alpha(delta_seconds: f32, time_constant_seconds: f32) -> f32 {
    if delta_seconds <= 0.0 {
        return 0.0;
    }
    let tau = time_constant_seconds.max(1.0e-4);
    1.0 - (-delta_seconds / tau).exp()
}

#[cfg(test)]
mod tests {
    use super::*;
    use super::super::{test_track, ReplaySample, Track};

    fn default_config() -> FollowCameraConfig {
        FollowCameraConfig::default()
    }

    #[test]
    fn layout_maps_origin_to_anchor_and_compresses_to_span() {
        let track = test_track();
        let layout = ReplayLayout::new(&track, 1000.0, 50.0, [0.0, 0.0]);

        let first = track.fixes()[0];
        let p0 = layout.scene_pos(first.lat_deg, first.lon_deg);
        assert!(p0.x.abs() < 1.0e-4 && p0.z.abs() < 1.0e-4);
        // Y 是固定显示偏移，不是真实高度。
        assert_eq!(p0.y, 50.0);
        assert!(layout.scene_pos(first.lat_deg, first.lon_deg + 0.01).x > 0.0);
        assert!(layout.scene_pos(first.lat_deg + 0.01, first.lon_deg).z < 0.0);
        assert!(layout.scene_pos(first.lat_deg - 0.01, first.lon_deg).z > 0.0);

        let mut max_x = 0.0f32;
        let mut max_z = 0.0f32;
        for fix in track.fixes() {
            let p = layout.scene_pos(fix.lat_deg, fix.lon_deg);
            assert_eq!(p.y, 50.0);
            max_x = max_x.max(p.x.abs());
            max_z = max_z.max(p.z.abs());
        }
        assert!(max_x <= 1000.0 + 1.0e-3);
        assert!(max_z <= 1000.0 + 1.0e-3);

        // 真实椭球高原样读出（独立测试首点 10 m），但不参与 3D Y 定位。
        assert!((layout.altitude_m(&first).unwrap() - 10.0).abs() < 1.0e-6);
    }

    #[test]
    fn segments_split_on_gap_without_bridging() {
        let track = Track::from_json(
            r#"[[1000,0,0,100,1,false],[2000,0,1,110,2,false],[4000000,0,2,120,3,true]]"#,
        )
        .unwrap();
        let segments = ReplayLayout::segments(&track);
        assert_eq!(segments, vec![vec![0usize, 1], vec![2usize]]);
    }

    #[test]
    fn missing_altitude_stays_none() {
        let track = Track::from_json(
            r#"[[1000,0,0,null,1,false],[2000,0,1,110,2,false]]"#,
        )
        .unwrap();
        let layout = ReplayLayout::new(&track, 100.0, 0.0, [0.0, 0.0]);
        assert_eq!(layout.altitude_m(&track.fixes()[0]), None);
        assert_eq!(layout.altitude_m(&track.fixes()[1]), Some(110.0));
    }

    #[test]
    fn sample_provenance_is_observed_estimated_or_nodata() {
        let track = test_track();
        let observed = track.sample(track.start_utc_ms());
        assert!(matches!(observed, ReplaySample::Observed(_)));
        let middle = track.sample(track.start_utc_ms() + 300);
        assert!(matches!(
            middle,
            ReplaySample::Estimated { height_m: None, .. }
        ));
        // 范围外按现有 Track 语义夹取到端点；NoData 仅出现在声明的 gap 内。
        let outside = track.sample(track.end_utc_ms() + 1_000_000);
        assert!(matches!(outside, ReplaySample::Observed(_)));
    }

    #[test]
    fn route_camera_pauses_without_jitter_and_seek_snaps() {
        let mut camera = FollowCamera::new(default_config());
        let p = camera.update_route_pose(Vec3::ZERO, Some(Vec3::X), true, 0.0);
        assert_eq!(p.position, Vec3::new(-24.0, 8.0, 7.0));
        let resumed = camera.update_route_pose(Vec3::X, Some(Vec3::X), false, 0.016);
        assert!(resumed.position.x > p.position.x && resumed.position.x < p.position.x + 1.0);
        let seek = camera.update_route_pose(Vec3::X * 100.0, Some(-Vec3::X), true, 0.016);
        assert_eq!(seek.position, Vec3::new(124.0, 8.0, -7.0));
        let paused = camera.update_route_pose(Vec3::X * 100.0, Some(-Vec3::X), false, 0.016);
        assert_eq!(paused, seek);
    }

    #[test]
    fn camera_damping_converges_to_desired_pose() {
        let mut camera = FollowCamera::new(default_config());
        camera.update_enu(Vec3::ZERO, true, 0.0, 1.0 / 60.0);

        let mut first_distance: Option<f32> = None;
        let mut last_distance = f32::INFINITY;
        for index in 1..=600 {
            let bird = Vec3::new(index as f32 / 30.0, 0.0, 0.0);
            let pose = camera
                .update_enu(bird, true, index as f64 / 60.0, 1.0 / 60.0)
                .unwrap();
            let heading = Vec3::X;
            let right = heading.cross(Vec3::Y).normalize_or_zero();
            let desired = bird - heading * 24.0 + right * 7.0 + Vec3::Y * 8.0;
            let distance = pose.position.distance(desired);
            if first_distance.is_none() {
                first_distance = Some(distance);
            }
            last_distance = distance;
        }
        // The target still advances at 2 m/s, so 0.45 s damping has a
        // nonzero steady-state lag of approximately 0.9 m.
        assert!((0.80..=1.00).contains(&last_distance), "lag = {last_distance}");
        assert!(last_distance < first_distance.unwrap());
    }

    #[test]
    fn velocity_is_track_time_independent_of_playback_rate() {
        let mut normal = FollowCamera::new(default_config());
        let mut fast = FollowCamera::new(default_config());

        normal.update_enu(Vec3::ZERO, true, 0.0, 1.0 / 60.0);
        normal.update_enu(Vec3::X, true, 1.0, 1.0 / 60.0);

        fast.update_enu(Vec3::ZERO, true, 0.0, 1.0 / 60.0);
        fast.update_enu(Vec3::X, true, 1.0, 1.0 / 600.0);

        assert_eq!(normal.heading, fast.heading);
        assert_eq!(normal.smoothed_velocity, fast.smoothed_velocity);
    }

    #[test]
    fn seek_and_loop_discontinuities_reset_history() {
        let mut camera = FollowCamera::new(default_config());
        camera.update_enu(Vec3::ZERO, true, 100.0, 1.0 / 60.0);
        camera.update_enu(Vec3::X, true, 101.0, 1.0 / 60.0);
        assert!(camera.smoothed_velocity.length() > 0.0);

        let bird = Vec3::new(50.0, 0.0, 0.0);
        let pose = camera
            .update_enu(bird, true, 50.0, 1.0 / 60.0)
            .unwrap();
        assert_eq!(camera.smoothed_velocity, Vec3::ZERO);
        assert_eq!(camera.heading, Vec3::NEG_Z);
        let right = Vec3::NEG_Z.cross(Vec3::Y).normalize_or_zero();
        let expected = bird - Vec3::NEG_Z * 24.0 + right * 7.0 + Vec3::Y * 8.0;
        assert!(pose.position.distance(expected) < 1.0e-5);

        camera.update_enu(Vec3::new(51.0, 0.0, 0.0), true, 51.0, 1.0 / 60.0);
        assert!(camera.smoothed_velocity.length() > 0.0);

        let loop_pose = camera
            .update_enu(Vec3::ZERO, true, 0.0, 1.0 / 60.0)
            .unwrap();
        assert_eq!(camera.smoothed_velocity, Vec3::ZERO);
        let loop_expected = Vec3::ZERO - Vec3::NEG_Z * 24.0 + right * 7.0 + Vec3::Y * 8.0;
        assert_eq!(loop_pose.position, loop_expected);
    }

    #[test]
    fn missing_sample_resets_and_returns_none_without_jump() {
        let mut camera = FollowCamera::new(default_config());
        assert!(camera
            .update_enu(Vec3::ZERO, true, 0.0, 1.0 / 60.0)
            .is_some());
        assert!(camera
            .update_enu(Vec3::new(10.0, 0.0, 0.0), false, 1.0, 1.0 / 60.0)
            .is_none());
        assert_eq!(camera.previous_bird, None);

        let bird = Vec3::new(100.0, 0.0, 0.0);
        let pose = camera
            .update_enu(bird, true, 2.0, 1.0 / 60.0)
            .unwrap();
        let right = Vec3::NEG_Z.cross(Vec3::Y).normalize_or_zero();
        let expected = bird - Vec3::NEG_Z * 24.0 + right * 7.0 + Vec3::Y * 8.0;
        assert!(pose.position.distance(expected) < 1.0e-5);
    }

    #[test]
    fn timeline_speed_seek_clamp_loop_stop() {
        let mut timeline = Timeline::default();
        assert!(timeline.set_speed(10.0));
        assert_eq!(timeline.speed_multiplier, 10.0);
        assert!(!timeline.set_speed(7.0));
        assert_eq!(timeline.speed_multiplier, 10.0);

        let range = (0.0f64, 100.0f64);
        timeline.playing = true;
        timeline.time_seconds = 0.0;
        assert!(timeline.advance(1.0, range));
        assert_eq!(timeline.time_seconds, 10.0);

        // Clamp：到末尾停留并暂停。
        timeline.end_policy = EndPolicy::Clamp;
        timeline.time_seconds = 99.0;
        assert!(timeline.advance(1.0, range));
        assert_eq!(timeline.time_seconds, 100.0);
        assert!(!timeline.playing);

        // Loop：越界后从起点回绕。
        let mut loop_timeline = Timeline {
            time_seconds: 95.0,
            speed_multiplier: 10.0,
            playing: true,
            end_policy: EndPolicy::Loop,
        };
        loop_timeline.advance(1.0, range);
        assert_eq!(loop_timeline.time_seconds, 5.0);

        // Stop：到末尾停止，返回 false。
        let mut stop_timeline = Timeline {
            time_seconds: 95.0,
            speed_multiplier: 10.0,
            playing: true,
            end_policy: EndPolicy::Stop,
        };
        assert!(!stop_timeline.advance(1.0, range));
        assert_eq!(stop_timeline.time_seconds, 100.0);
        assert!(!stop_timeline.playing);

        // seek 夹取范围。
        let mut seek_timeline = Timeline::default();
        seek_timeline.seek(150.0, Some(range));
        assert_eq!(seek_timeline.time_seconds, 100.0);
        seek_timeline.seek(-10.0, Some(range));
        assert_eq!(seek_timeline.time_seconds, 0.0);
    }
}

#[cfg(test)]
mod orbit_tests {
    use super::*;

    #[test]
    fn orbit_changes_only_the_rendered_pose_and_reset_restores_base() {
        let mut cfg = FollowCameraConfig::default();
        cfg.trailing_distance_m = 10.5;
        cfg.side_offset_m = 3.3;
        cfg.height_m = 3.0;
        cfg.look_ahead_m = 1.8;
        let headings = [Vec3::NEG_Z, Vec3::X, Vec3::Z, Vec3::NEG_X];
        for h in headings {
            let mut camera = FollowCamera::new(cfg);
            let bird = Vec3::new(9.0, 20.0, 3.0);
            camera.update_route_pose(bird, Some(h), true, 0.0);
            // Nonzero damping history must remain untouched even while paused.
            let bird = bird + h * 18.0;
            let base = camera.update_route_pose(bird, Some(h), false, 0.016);
            let p = camera.position;
            let t = camera.target;
            camera.set_orbit(0.7, 0.25, 1.4);
            let pose = camera.update_route_pose(bird, Some(h), false, 0.0);
            assert!(pose.position.is_finite() && pose.target.is_finite());
            assert!(pose.position.distance(base.position) > 1.0);
            assert_eq!(camera.position, p);
            assert_eq!(camera.target, t);
            assert_eq!(camera.heading, h);
            camera.set_orbit(f32::NAN, 1.0, 9.0);
            assert_eq!(camera.update_route_pose(bird, Some(h), false, 0.0), pose);
            camera.set_orbit(0.0, 0.0, 1.0);
            assert_eq!(camera.update_route_pose(bird, Some(h), false, 0.0), base);
        }
    }
}
