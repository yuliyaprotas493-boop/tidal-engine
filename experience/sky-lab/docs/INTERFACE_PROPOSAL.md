# 《潮汐重影》03号工位公共接口变更提案与跨工位接入文档

> **工位边界**：本文档由 **03号工位（天空、大气、太阳与环境光照）** 提出，作为公共接口变更提案供 **01号工位（真实轨迹/时间轴/摄像机）**、**02号工位（地形/全球坐标/资源加载）** 与 **集成工位** 评审。本轮开发严格隔离在 `experience/sky-lab/` 目录与独立分支 `feat/physical-sky-atmosphere`，**未修改** `experience/engine/src/` 下任何其他工位或共享集成文件。

## 1. 遵循的统一约定

| 约定项 | 03号工位实现 |
|---|---|
| 地理坐标 | WGS84（`lat_deg: f64`, `lon_deg: f64`） |
| 时间基准 | UTC 毫秒时间戳（`utc_timestamp_ms: i64`） |
| 距离与速度 | 米（`m`）、米/秒（`m/s`） |
| 坐标精度与轴向 | 全球坐标 `f64`，局部渲染坐标 `f32`；局部坐标轴 **`+X` 向东、`+Y` 向高、`+Z` 向南**（右手系） |
| 高度语义分离 | 显式结构体 `HeightSample { ellipsoidal_height_m: f64, altitude_msl_m: f64, altitude_agl_m: f64 }` |
| 色彩空间 | 全链路线性 RGB（`Rgba16Float` LUT），末端仅做一次色调映射与 sRGB 编码 |
| 依赖锁文件 | 严格沿用仓库 `Cargo.lock`：`wgpu 31.0.1`、`glam 0.30.10`、`bytemuck 1.25.2` |

## 2. Rust 公共接口（`tidal_sky` crate）

### 2.1 高度与坐标输入（对接 01号 / 02号工位）

```rust
/// 明确区分三类垂直基准（单位：米，f64）
pub struct HeightSample {
    /// WGS84 椭球高度（原始 GPS / Movebank 高度，不可直接当作离地高度或大气海拔）
    pub ellipsoidal_height_m: f64,
    /// 海拔高度 MSL（正高，用于大气密度、散射积分与云层相对高度）
    pub altitude_msl_m: f64,
    /// 离地高度 AGL（相机或鸟体距当地地形/水面高度，用于近地雾与碰撞）
    pub altitude_agl_m: f64,
}

pub struct Wgs84Position {
    pub lat_deg: f64,
    pub lon_deg: f64,
    pub height: HeightSample,
}
```

- **01号工位（轨迹与摄像机）** 每帧提供当前相机的 `Wgs84Position`（经纬度 + 经 02号地形高程换算后的 `HeightSample`）、当前时间轴的 `utc_timestamp_ms: i64` 以及相机 `inv_view_proj: Mat4`。
- **02号工位（地形与全球坐标）** 提供当地大地水准面差距 `geoid_undulation_m` 与地表海拔 `ground_elevation_msl_m`，以便通过 `HeightSample::from_msl(...)` 准确区分三类高度。

### 2.2 天文太阳与昼夜状态计算

```rust
pub fn compute_solar_state(lat_deg: f64, lon_deg: f64, utc_timestamp_ms: i64) -> SolarState;
pub fn ev100_to_exposure_scale(ev100: f32) -> f32;
```

`SolarState` 输出字段：
- `sun_dir: Vec3`：指向太阳的单位向量（`+X东 / +Y上 / +Z南`）
- `moon_dir: Vec3`：指向月球的单位向量（用于夜间微弱物理瑞利散射）
- `sun_elevation_deg: f64`：含 Saemundsson 大气折射修正的表观太阳高度角（度）
- `sun_azimuth_deg: f64`：正北顺时针太阳方位角（度，`[0, 360)`）
- `day_factor: f32`、`twilight_factor: f32`：平滑昼夜/晨昏权重（`[0, 1]`）
- `auto_ev100: f32`：纪录片级物理曝光建议值（正午 ~12.8–13.6，日落 ~9.5–11.5，夜晚 ~2.0）

### 2.3 渲染管线与质量档位（对接集成工位）

```rust
pub enum QualityTier { Low, Medium, High }

pub struct SkyAtmosphereRenderer { /* ... */ }
impl SkyAtmosphereRenderer {
    pub fn new(device: &wgpu::Device, target_format: wgpu::TextureFormat, tier: QualityTier, params: AtmosphereParams) -> Self;
    pub fn encode_static_luts(&mut self, encoder: &mut wgpu::CommandEncoder, queue: &wgpu::Queue, uniform: &SkyAtmosphereUniform);
    pub fn encode_dynamic_luts(&mut self, encoder: &mut wgpu::CommandEncoder, queue: &wgpu::Queue, uniform: &SkyAtmosphereUniform);
    pub fn encode_sky_render(&self, encoder: &mut wgpu::CommandEncoder, target_view: &wgpu::TextureView);
    pub fn memory_report(&self) -> SkyMemoryReport;

    // 供其他工位只读绑定的 GPU 纹理视图与采样器
    pub fn transmittance_view(&self) -> &wgpu::TextureView;
    pub fn multiscatter_view(&self) -> &wgpu::TextureView;
    pub fn sky_view_view(&self) -> &wgpu::TextureView;
    pub fn aerial_perspective_view(&self) -> &wgpu::TextureView;
    pub fn lut_sampler(&self) -> &wgpu::Sampler;
    pub fn uniform_buffer(&self) -> &wgpu::Buffer;
}
```

### 2.4 兼容既有简化光照的 CPU 快照

对于暂未直接采样 GPU LUT 的道具或鸟体材质，可调用：

```rust
let snapshot = LightingSnapshot::from_solar(&solar_state, exposure_scale);
```

提供线性空间的 `sun_direction`、`sun_color_linear`、`sun_intensity`、`sky_zenith_linear`、`sky_horizon_linear` 与 `exposure_scale`，可平滑替代现有 `light/mod.rs` 中的手工相位曲线（`EnvironmentLighting::for_phase`）。

## 3. WGSL 跨工位着色器接入协议（建议绑定至 `@group(1)`）

为避免与现有引擎 `@group(0)`（`CameraUniform` + `SceneUniform`）冲突，提案建议由集成工位将 03号工位资源统一挂载在 **`@group(1)`**：

| Binding | WGSL 类型 | 用途 |
|---:|---|---|
| `0` | `var<uniform> sky: SkyAtmosphereUniform`（`240 B`） | 太阳/月球方向、相机海拔（km）、大气参数、曝光倍率 |
| `1` | `texture_2d<f32>`（`Rgba16Float`） | Transmittance LUT（查直射太阳透射衰减） |
| `2` | `texture_2d<f32>`（`Rgba16Float`） | Multiple-Scattering LUT |
| `3` | `texture_2d<f32>`（`Rgba16Float`） | Sky-View LUT（查天球环境光 / 水面反射） |
| `4` | `texture_3d<f32>`（`Rgba16Float`） | Aerial Perspective 3D LUT（查任意距离空气透视） |
| `5` | `sampler`（Linear + ClampToEdge） | LUT 共享线性采样器 |

### 3.1 02号工位（地形 / 水面）接入示例

```wgsl
// 1. 计算片元到相机的距离（km）与屏幕 UV（0..1）
let dist_km = length(world_pos - camera_pos) * 0.001;
let w = sqrt(clamp(dist_km / max(sky.render_params.z, 1.0), 0.0, 1.0));
let ap = textureSampleLevel(aerial_tex, lut_sampler, vec3<f32>(screen_uv, w), 0.0);

// 2. 应用物理空气透视（替代旧版固定 FOG_COLOR 指数雾）
//    ap.rgb = 路径内散射线性亮度，ap.a = 路径平均透射率
let final_linear = lit_surface_linear * ap.a + ap.rgb;
```

### 3.2 01号工位（候鸟近景 / 轨迹）接入示例

```wgsl
// 1. 太阳直射光（含真实海拔与太阳高度角大气透射色温）
let r_obj = sky.planet_params.x + obj_alt_msl_km;
let t_sun = sample_transmittance(r_obj, sky.sun_dir_illuminance.y);
let sun_irradiance = t_sun * sky.sun_dir_illuminance.w;

// 2. 物理半球环境光（从 Sky-View LUT 取天顶与地平线方向，替代固定常量 AMBIENT_SKY）
let sky_up = sample_sky_view(vec3<f32>(0.0, 0.95, -0.31));
let sky_side = sample_sky_view(normalize(vec3<f32>(n.x, 0.08, n.z)));
let hemi_ambient = mix(sky_side * 0.45, sky_up, 0.5 + 0.5 * n.y);
```

## 4. 集成工位合入清单（公共接口变更提案）

待各工位确认后，由集成工位按以下最小步骤合入 `experience/engine/`（03号工位本次不自行修改主分支）：

1. 将 `experience/sky-lab/src/{coords,solar,config,pipeline}.rs` 与 `shaders/*.wgsl` 迁入 `experience/engine/src/sky/`（WASM 编译时移除 `vulkan` feature，沿用现有 `webgpu` feature，无需新增任何第三方依赖）。
2. 在 `render/mod.rs` 的渲染管线中将渲染顺序调整为：`encode_dynamic_luts` → `encode_sky_render`（或深度测试 `LessEqual` 置于不透明地形之后以减少过绘制）→ 地形/水面/候鸟复用 `@group(1)` 的空气透视与天光 LUT → 末端统一一次 `exposure + tone_map_pbr_neutral + sRGB + IGN dither`。
3. 删除各旧着色器中重复的 `clamp(col * exposure, 0, 1)`，统一改为线性 HDR 帧缓冲末端单次色调映射（符合 `docs/RENDERING.md` 第 1 条）。
