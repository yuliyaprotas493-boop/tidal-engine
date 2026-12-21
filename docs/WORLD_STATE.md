# V1 世界状态与术语（00 单写者，第一刀）

## 术语指标（全工位统一，违者封驳）
- **3104**：白额雁个体名，首个案例、非唯一。禁止漂移为「01号/02段/04帧/05ID」。
- **性能**：V1 目标 **720p30**（1280×720、30 fps 稳定）。禁止用 60 fps 口径卡 V1；旧 144 FPS 回报不作达标证据。
- **物种口径隔离**：科研 **六物种**、体验 **九物种**，两套计数永不混加。
- **世界**：连续全球世界；八场景仅首批样板，不得当完整链。禁止芬兰地形循环冒充跨洲；芬兰 DEM 只是示意底景并明标。
- **冻结**：白额雁 V8 精雕、电影级事项（路径追踪/体积云/逐羽模拟/4K 离线）冻结；12 近景建模冻结；08 飞行物理暂缓配合镜头。
- **音频**：Web Audio（无 wgpu 音频后端）。固定参数必须消除：未知标 `None`/省略，禁止写死覆盖率/水距/零速度凑数。
- **数据传递**：快照 + 异步校验。禁止 postMessage 传 GPU 命令缓冲、禁止「WASM 零拷贝传 GPU」说法；渲染线程只消费已完成的不可变快照。
- **科研结论**：虚假繁荣未确认（证据不变不改口径）；09 纯 CPU 计数去重，无 GPU 缓冲。

## WorldState Schema v1（`experience/engine/src/world_state.rs`）
每帧一份不可变快照，02 地形 / 03 天空 / 04 音频 / 06 植被 / 07 水体 / 10 界面只读消费：
`schema_version, frame_seq, utc_ms(i64), subject_id, subject{geo, height{ellipsoidal/orthometric/agl 均可空}, velocity_local 可空}, camera_geo/yaw/pitch/velocity 可空, sun 可空, env{wind/forest/grass/stream_dist/lake_dist/ground 均可空}, origin{FloatingOrigin}`。
坐标轴 +X 东 / +Y 上 / +Z 南；时间 UTC ms；单位米、米/秒。
高度基准：3104 定位点只有椭球高；正高/离地高在有大地水准面模型与地形采样前保持 `None`，禁止一数填三格。

## 浮动原点
渲染坐标 = 相对锚点的 f32 偏移（`FloatingOrigin::to_local`，f64 计算后上传转 f32）。
主体距锚点 >2000 m 触发重锚：同一帧内相机/鸟/全部网格按新锚点从经纬重算本地坐标（禁止减预计算 shift，纬度余弦变化会引入米级跳变），并清 JS 差分速度历史防速度爆冲；防 860 km 路线 f32 抖动。高度未知时 up=None，禁止 0.0 占位。

## 接线缝（本刀落码，未接主 pass 的明标）
1. **02 地形**：`TerrainSnapshot` + `FlightLookahead` 接口已定；浏览器异步瓦片源（HTTP Range）与瓦片网格进主 pass **未接**，缺瓦片显式 `None` 降级不伪造。
2. **03 天空**：`LightingSnapshot`（CPU 光照）接口已定，替换 `sun_phase` 滑杆为下一步；HDR LUT 全量接入须先裁定中间帧缓冲，**未接**。
3. **04 音频**：`experience/web/audio-bridge.js` 已修 unlock 手势、监听者前向 X 镜像（与 Rust `camera_forward` 同一定义）、真实差分速度、环境参数读 WorldState 消固定值。主页面须加载该文件并调用 `installUnlock` + `sync`（单写者改 index.html，见集成清单）。
4. **07 水体**：`water_params(env, lighting)`（接 LightingSnapshot，风/光照未知时 roughness/反射色为 None） 纯函数接口补全（F0/粗糙度/天空反射色/lake_dist 可空），与 09 无耦合。
5. **05 录音**：口径重写——合法素材须逐条登记来源/许可/署名；无真实录音时合成占位必须明标，禁止冒充真实白额雁录音。当前无真实录音入仓。
6. **10 界面 / 11 验收**：地球入口选 3104→伴飞→科研统计→返回地球状态机与 720p30 验收清单见 V1_DELIVERY；完整链浏览器实测未做，不称 V1 完成。

## 单写者集成清单（确认后执行，共享入口只一人写）
1. `lib.rs` 加 `pub mod world_state;`；`index.html` 加载 `audio-bridge.js` 并以 `TidalAudioBridge.sync/installUnlock` 替换旧 `syncAudio`（删写死 forest .6/grass .8/stream 8/lake 120 与 +sin(yaw) 前向）。
2. CI 产物加 `audio.js`+`audio-bridge.js`；重建 pkg 并核 wasm ≤3MB。
3. 构建 + 浏览器硬刷新全链截图/录屏/720p30 实测后才报集成完成。

## 05 录音登记表（无登记不入仓；当前全部为空=无真实录音）
| asset_id | 内容(白额雁/风/森林/水) | 来源URL | 许可 | 署名要求 | 入仓路径 | 状态 |
|---|---|---|---|---|---|---|
| （空） | — | — | — | — | — | 合成占位须在界面明标「合成音效，非真实录音」 |

## 10 界面状态机（补全）
`globe → select(3104) → follow(第三人称伴飞) → science(统计与结论) → globe`；
每阶段显示 UTC、阶段名、720p30 实测帧时（非目标值冒充实测）；播放/暂停/倍速/返回地球常驻可达；
3104 首例，选单结构预留其他个体但 V1 只承诺 3104 一条完整链。

## 11 验收清单（补全，证据齐才报完成）
截图：地球入口/选 3104/伴飞日落/夜飞/晨光/森林湖泊农田/终点统计/返回地球；
录屏：连续伴飞一段（含振翅声像左右验证）；性能：720p 连续 60s 帧时 p95 ≤33.3ms 为 30fps 判据；
阻塞判据：黑屏、启动失败、地形不加载、镜头抖动、音画/时间不同步任一出现即封驳；
回退点：集成前分支头 c7f9913，任一步可回退到该提交。

## 序列化契约（Rust→JS 快照 JSON，字段名冻结）
`{schema_version:1, frame_seq, utc_ms, subject_id, subject:{lat_deg,lon_deg,height:{ellipsoidal_m,orthometric_m,agl_m},velocity_local_mps}, camera:{yaw_rad,pitch_rad,velocity_local_mps}, sun:{direction_local,elevation_rad,azimuth_rad,is_night}|null, env:{wind_speed_mps,forest_cover,grass_cover,stream_dist_m,lake_dist_m,ground_orthometric_m}, motion:{phase,utc_ms,bird_pos_local}}`
未知一律 `null`；JS 禁止以默认值回填。坐标 [east,up,south]，与渲染同一轴系（无 ENU 别名）。

## 集成责任与回滚
责任人：00 单写者一人改共享入口（lib.rs/index.html/CI/pkg），其余工位只交独立文件。
加载序：audio.js → audio-bridge.js → 主模块 boot 后 `TidalAudioBridge.installUnlock()`。
CI：产物须含 audio.js+audio-bridge.js；wasm ≤3MB；terrain/sky crate `cargo check`（sky 先修 target-gated wgpu feature）。
回滚：`git revert` 集成提交或重置分支到 c7f9913；pkg 与源码同提交回滚，禁止只回滚其一。

集成顺序：world_state+audio-bridge 先行 → CI/pkg → 天空 CPU 光照 → 地形异步瓦片 → 水体/植被；每步 `cargo test`（world_state 单测）+ 浏览器硬刷新。audio.js 须验 null 环境值处理，未验前音频环境床层明标未实测。
