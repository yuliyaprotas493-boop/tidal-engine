# 《潮汐重影》02号工位：全球地形系统主工程集成接口提案（RFC）

- **提案工位**：02号工位（全球地形、双精度坐标、地形资源加载）
- **关联工位**：01号工位（真实轨迹、时间轴、摄像机）、03号工位（天空、大气、太阳、环境光照）、集成工位
- **代码位置**：独立分支 `feat/global-terrain-streaming` 下的 `experience/terrain-streaming`（库名 `tidal_terrain_streaming`）
- **隔离声明**：本提案不直接修改 `experience/engine/src/replay/`、`experience/engine/src/light/`、`experience/engine/src/app.rs` 或 `experience/web/`，待集成工位评审通过后统一接入。

---

## 1. 遵循的多工位统一规范

| 约定项 | 02号工位实现 | 对应符号 |
| :--- | :--- | :--- |
| 地理坐标 | WGS84 经纬度（`f64`） | `GeoCoord { lat_deg: f64, lon_deg: f64, altitude: AltitudeRef }` |
| 时间基准 | UTC 毫秒时间戳（`i64`） | `FlightLookahead::utc_ms: i64` |
| 距离 / 速度单位 | 米（`m`）/ 米每秒（`m/s`） | `haversine_m`, `velocity_mps: [f64; 3]` |
| 全球坐标 / 局部渲染坐标 | `f64` 双精度 / `f32` 单精度 | `FloatingOrigin::geo_to_local_f64` / `geo_to_local_f32` |
| 局部坐标轴 | **`+X 向东、+Y 向上、+Z 向南`** | 已通过单元测试 `local_axes_follow_east_up_south_convention` |
| 高度语义区分 | 显式枚举区分椭球高、海拔与离地高度 | `AltitudeRef::{EllipsoidalM, OrthometricM, AglM}` + `ElevationDatum` |
| 颜色空间 | 线性空间计算与输出 | `terrain_stream.wgsl` 线性光照 + 统一色调映射接口 |
| 渲染与依赖 | `Rust + wgpu 31.0.1 + WGSL` | 严格锁定主仓库 `Cargo.lock` 版本，无额外外部依赖 |

---

## 2. 面向 01号工位（轨迹 / 时间轴 / 相机）的只读接口

02号工位不侵入 01号工位的回放与私有数据加载逻辑，仅要求 01号工位在每帧推送一个只读的 `FlightLookahead` 结构体（为 3104 号 860+ km 路线预留）：

```rust
use tidal_terrain_streaming::geo::{AltitudeRef, ElevationDatum, FloatingOrigin, GeoCoord, TileId};
use tidal_terrain_streaming::streamer::{FlightLookahead, GroundSample, StreamConfig, TerrainStreamer};

// 1. 01号工位每帧组装只读状态与未来航点（例如未来 30s / 60s / 120s 采样点）
let lookahead = FlightLookahead {
    utc_ms: current_utc_ms,
    current: GeoCoord::new_agl(lat_deg, lon_deg, agl_m), // 或 new_orthometric / new_ellipsoidal
    velocity_mps: [vel_east_mps, vel_up_mps, vel_south_mps],
    future_waypoints: upcoming_geo_points, // 用于沿未来航线提前预加载 PMTiles 瓦片
};

// 2. 02号工位驱动四叉树 SSE 调度、按需读取、LRU 回收与祖先回退
let (render_tiles, frame_stats) = streamer.update(&tile_source, &lookahead, camera_agl_m, &root_tiles)?;

// 3. 若本帧触发局部浮动原点重锚（frame_stats.reanchored == true），
//    01号工位通过同一 FloatingOrigin 将鸟类与相机转换至最新局部 f32 坐标，保持 0.05 mm 级精度
let bird_local_f32 = streamer.origin.geo_to_local_planar_f32(lat_deg, lon_deg, altitude_asl_m);

// 4. 地面海拔查询（显式返回 ElevationDatum，缺失瓦片返回 None，绝不伪造高程）
if let Some(sample) = streamer.sample_ground_asl(lat_deg, lon_deg) {
    let agl_m = bird_asl_m - sample.asl_m;
    // sample.datum 明确标识 EGM96 / WGS84Ellipsoid
}
```

### 高度参考转换规则（杜绝未知高度伪造）
- `AltitudeRef::OrthometricM(m)`：海拔高度（ASL/MSL），与 Terrarium DEM（EGM96 近似）同基准，可直接与 `GroundSample::asl_m` 求差得 `AGL`。
- `AltitudeRef::EllipsoidalM(m)`：WGS84 椭球高度，与海拔换算需显式传入大地水准面起伏 `geoid_undulation_m`（`H_asl = h_ellipsoid - N_geoid`）；未知时禁止静默混用。
- `AltitudeRef::AglM(m)`：离地高度，仅在 `sample_ground_asl()` 返回 `Some(sample)` 时反推海拔；若瓦片未加载返回 `None`，调用方必须保留未知状态。

---

## 3. 面向 03号工位（天空 / 大气 / 光照）的渲染契约

`experience/terrain-streaming/src/terrain_stream.wgsl` 已预留线性空间光照 Uniform 接口，便于 03号工位统一接管太阳方向、辐照度与大气散射雾效：

```wgsl
struct CameraUniform {
    view_proj: mat4x4<f32>,
    camera_pos: vec4<f32>,  // 局部渲染坐标 (+X东, +Y上, +Z南)
    sun_dir: vec4<f32>,     // 03号工位提供：归一化太阳方向（局部坐标）
    fog_color: vec4<f32>,   // 03号工位提供：线性空间大气地平线色
    debug_flags: vec4<f32>, // x=1.0 启用 LOD 调试着色
};
```

- **顶点格式 (`TerrainVertex`, 36 B/顶点)**：`position_local: [f32; 3]`、`normal_local: [f32; 3]`、`lod_color_linear: [f32; 3]`。
- **色彩约定**：地形反照率与法线漫反射均在**线性空间**完成，集成时可直接复用 `experience/engine/src/shaders/terrain_material.wgsl` 与 03号工位的大气/太阳光照管线。

---

## 4. 瓦片源扩展接口（本地 PMTiles / 远端 HTTP Range / WASM）

02号工位通过 `TileSource` Trait 屏蔽存储介质差异：

```rust
pub trait TileSource {
    fn has_tile(&self, id: TileId) -> bool;
    fn fetch_tile(&self, id: TileId) -> Result<Option<DemTileData>, String>;
}
```

- **桌面端 / 离线科研验证**：直接使用 `PmTilesArchive::open(".../finland_q16.pmtiles")`，零网络依赖。
- **Web / WASM 部署**：后续仅需为 `TileSource` 实现基于浏览器 `fetch(..., { headers: { Range: "bytes=..." } })` 的异步适配器，即可无缝接入全球或区域静态托管的 PMTiles v3 文件，无需改动四叉树、Martini 网格化与浮动原点代码。
