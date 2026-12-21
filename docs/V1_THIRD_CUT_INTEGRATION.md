# V1 第三刀单写者集成清单（00；新头对齐，待绽确认克隆处理后执行，本批未应用）

## 新头实核（2026-12-21 20:20 CST ls-remote + GitHub API 只读，未克隆未运行仓库代码）
- main `8c08b7d`：581a752 后 3 性能提交 fea4bfd（route canvas 不每帧 resize）、
  88c8ec6（帧内复用 sample/motion snapshot）、8c08b7d（water 高度采样复用 +
  sky.wgsl 无云跳过云明暗）；改 index.html/app.rs/sky.wgsl/pkg(js+wasm)。
- integrate/00-world `c94cdec`：c7f9913 后 2 提交 a91c6fc（audioToggle 用户手势
  unlock==='running'、syncAudio setListener+setEnvironment+wing_flap phase）、
  c94cdec（audio.js rampBed 跳过未变 automation target）；改 index.html/audio.js。
- 两分支 diverged（compare 双向各 ahead 4）：integrate 独有 e2daca4/c7f9913/
  a91c6fc/c94cdec；main 独有含 581a752 基线后 fea4bfd/88c8ec6/8c08b7d
  （compare c94cdec...8c08b7d 实核，合入即含此三性能提交）。
- 第一+二刀全部 patch 文件（world_state/sky_lighting/journey_state/
  landcover_params/science_arrival/audio-bridge/tile-source/两 docs/测试）
  在两新头均 404：**未应用**。lib.rs 两头均无新 mod（integrate 仅多 `pub mod audio`）。
  index 两头均无 audio-bridge/tile-source 引用，sun_phase 滑杆仍在。

## 冲突/部分应用（必须处理，不许并存）
1. **音频固定参数（冲突）**：integrate index `syncAudio` 每 250ms 调
   `setEnvironment({wind_speed_ms:3+6*wind_strength, forest_cover:.6,
   grass_cover:.8, stream_dist_m:8, lake_dist_m:120, night:sun_phase 判})`
   ——正是要消除的固定参数。集成时**整段替换**为 bridge v2 `sync(metrics,
   snapshot, worldState, now)`（自算 beds、未知 0+unknown、永不 setEnvironment）；
   保留 audioToggle 按钮与 `unlock()==='running'` 手势逻辑（已正确，勿重复
   installUnlock 全局监听）；wing_flap phase 回绕 emit 保留，但须带真实
   bird_pos_local，无鸟位不空间 emit、不拿相机位伪造。audio.js rampBed
   去重与 bridge setBeds 兼容（同值跳过 automation），保留。
2. **main 性能合入（冲突面）**：以 integrate c94cdec 为集成基，单写者合
   main 三性能提交；index.html 双边都改（音频段 vs route/sample 段）须人工
   合并，pkg js/wasm 二进制冲突时以合并后源码重建为准、不手选旧 pkg；
   app.rs/sky.wgsl 仅 main 改、无 integrate 对应改动，冲突风险低但仍须构建验证。
3. **sun_phase（未替换）**：滑杆与 set_sun_phase 仍为光照驱动；改读
   sky_lighting::lighting_snapshot(lat,lon,utc_ms)，滑杆保留则标
   「调试覆盖，非真实时间」，夜判据改 is_night，不再 sun_phase 阈值。

防污染口径：连续全球世界、八场景仅首批样板不得当完整链；冻结白额雁 V8
精雕与电影级事项；科研六/体验九隔离；3104 首例非唯一；禁芬兰循环；
720p30 不用 60 帧卡。调试 sun_phase 滑杆不得覆盖 sky_lighting 的 is_night
与音频夜判据。acceptance-probe.js 仅验收加载，生产 CI 产物排除。

## 落位顺序（单写者，共享入口只一人写）
1. integrate 基 c94cdec 合 main 8c08b7d 性能三提交 → 构建 → 回归截图。
2. 落第一+二+三刀 patch 文件（audio-bridge.js v2 在内）（本目录 patch/ 镜像路径，含 acceptance-probe.js）；
   lib.rs 加 pub mod world_state/sky_lighting/journey_state/landcover_params/
   science_arrival（integrate 已有 pub mod audio 保留）。
3. index.html：加载序 audio.js → audio-bridge.js → tile-source.js →
   acceptance-probe.js（仅验收时）→ 主模块；syncAudio 替换为 bridge.sync；
   journey_state 接 globe→select→follow→arrived→science→globe（3104 首例非唯一）。
4. tile-source urlFor 由部署注入（不发明主机），missing 明标、无芬兰回退；
   landcover/science 参数全由实测驱动，未知 None/unknown，科研六/体验九隔离。
5. 源码合并后重建 pkg（js+wasm 同批），CI 产物含 audio.js/audio-bridge.js/tile-source.js，wasm ≤3MB；
   浏览器全链验收（V1_BROWSER_ACCEPTANCE.md）证据齐才报集成完成。

## 回滚
集成前锚点 integrate c94cdec / main 8c08b7d；revert 集成提交或重置到锚点，
pkg 与源码同回滚；lib.rs/index.html 共享入口改动随集成提交一并 revert，
仅删 patch 独立文件不构成回滚。
