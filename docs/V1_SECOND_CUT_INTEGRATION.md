# V1 第二刀单写者集成清单（00；待绽确认克隆处理后执行，本批未应用）

## 补丁文件（镜像仓库路径，单写者落位）
- `experience/engine/src/sky_lighting.rs`（03）`journey_state.rs`（01/10）
  `landcover_params.rs`（06/07）`science_arrival.rs`（09）——与第一刀 `world_state.rs` 并列
- `experience/web/tile-source.js`（02）`audio-bridge.js` v2（04，覆盖第一刀版）
- `docs/V1_ACCEPTANCE_720P30.md`（11）`tests/second-cut.test.js`（独立测试，不入生产包）

## 共享入口改动（只一人写，逐项）
1. `lib.rs`：加 4 个 `pub mod`。
2. `app.rs`：`sun_phase` 字段/setter 与 `EnvironmentLighting::for_phase(sun_phase,..)`
   改读 `sky_lighting::lighting_snapshot(subject_lat, subject_lon, utc_ms)`；
   滑杆如保留须标「调试覆盖，非真实时间」。渲染器 yaw 符号与 camera_forward 同号复核（第一刀独审条件）。
3. `index.html`：加载序 audio.js → audio-bridge.js → tile-source.js → 主模块；
   boot 后 `TidalAudioBridge.installUnlock()`；每帧 `sync(metrics, snapshot, worldState, now)`；
   禁止再调 `TidalAudio.setEnvironment`（null 回填固定值+字段名不符，见 audio-bridge v2 头注）。
4. 地形：`TidalTileSource.createTileSource({urlFor})` 的 urlFor 由部署配置注入（补丁不发明主机）；
   streamer 以 FlightLookahead 驱动，missing 瓦片渲染降级+界面明标。
5. CI 产物含 audio.js/audio-bridge.js/tile-source.js；wasm ≤3MB。
6. 构建→浏览器全链截图/录屏/720p30 实测（V1_ACCEPTANCE_720P30）后才报集成完成。

## 回滚
集成前分支头 integrate/00-world c7f9913；`git revert` 集成提交或重置到该头，
pkg 与源码同回滚。补丁独立文件可整目录移除，不影响第一刀 world_state。
