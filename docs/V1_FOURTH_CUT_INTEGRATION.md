# V1 第四刀集成说明（补丁级，未应用）

基线实核（2026-12-21 20:33 CST，只读 ls-remote + GitHub API，未克隆/未运行仓库代码）：

| 头 | 内容 | 与三刀 patch 关系 |
|---|---|---|
| main `6880ca3` | 比 `8c08b7d` 多 1 提交：route 静态投影缓存 `getRouteLayout`（仅 index.html +34/−1） | 三刀 patch 文件全 404，未应用；lib.rs 9 mod 无新项 |
| feat/desktop-controls `b80401e` | 基于 main `6880ca3` 多 1 提交：桌面键鼠控制（仅 index.html +98/−6） | 三刀 patch 全 404，未应用；无 audio.js/audioToggle |
| integrate/00-world `c94cdec` | 未动：audioToggle unlock + syncAudio 固定参数 | 三刀 patch 全 404，未应用；syncAudio 冲突仍在 |
| terrain `f7a4193` / sky `143c196` / audio `c0b887f` | 未动（terrain 的 index.html 本轮 API 返回 403，该文件标未知，其余文件已核） | 三刀 patch 全 404 |

## desktop-controls 与 10 界面 / 01 伴飞接口对齐（已应用部分不重复施工）

已在 b80401e 落地、集成时保留：`enterLook` 指针锁定（失败降级拖动并明标）、
WASD/方向键 `set_input`、拖动/锁定 `set_look`（`yaw -= dx*sens`、pitch 钳 ±1.4、
灵敏度/反转设置）、`setSceneMode` 先 `releaseDesktop()`、blur/hidden/Esc 释放、
flightMode 禁用键鼠仅空格播放/暂停、`readLook` 以 `metrics_json` 的 yaw/pitch 为准。

未对齐、单写者集成时必须补：

1. 阶段门控以 journey_state / earth-entry 为唯一真相，`flightMode` 布尔由
   stage 派生（Follow=true），禁止独立 set；Globe/Select 才允许 WASD/拖动，
   Arrived/Science 全禁（现 b804 只分 field/flight 两态）。
2. yaw 同号仍未实测：`yaw -= dx*sens` 与 metrics.yaw、listener fwd
   `[-sin yaw, sin pitch, -cos yaw]` 的符号关系须浏览器四锚点实测后才算过。
3. 空格/指针锁定手势不得顺带 unlock 音频；audioToggle 手势独立保留。
4. desktopStatus 文案只报真实锁/键态，不冒充可控。

## 单写者集成顺序（克隆确认后，禁止多代理改共享入口）

1. 以 integrate `c94cdec` 为基，合 main 至 `6880ca3`（性能 4 提交：
   route 不每帧 resize / sample 复用 / water 复用+sky 云跳过 / route 投影缓存）。
   index.html 人工合，pkg 合并后由源码重建，禁止手合 wasm。
2. cherry-pick desktop `b80401e`（基于 main，须在第 1 步后；index 三方冲突
   单写者一次解：integrate 音频 + main 性能 + desktop 控件）。
3. 落一至四刀 patch 文件，lib.rs 补 mod 后由源码重建 pkg（禁止手合 wasm），index 接线：
   `syncAudio` 固定参数整段替换为 bridge.sync（未知保持 null，禁止固定值回填），
   sun_phase 滑杆降调试覆盖，earth-entry 门控 desktop 控件，
   tile-source-config 未配置时瓦片 missing 明标，recording-registry 缺口明标。
4. 回滚锚点：`c94cdec` / `6880ca3` / `b80401e`；任一步失败回退到上锚点，不带病推进。

## 本刀新增（储备 B/C/D，补丁级）

- B `experience/web/tile-source-config.js`：真数据源配置注册表
  （https 模板/{z}{x}{y}/许可/署名/zoom/覆盖 bbox/verified 明示），
  dem/landcover/imagery 分源，未配置/越界/无许可 → missing 无 url 不发请求，
  未核源/无覆盖声明/覆盖不可核一律 fail-closed 不返 url 明标；不编造数据源、无芬兰回退。
- C `experience/web/earth-entry.js`：地球→选 3104 入口契约（journey_state
  JS 镜像），非法转移零副作用拒绝，未验证物种不得进 V1 伴飞，
  desktop 控件阶段门控，返回地球保留 subject。
- D `experience/web/recording-registry.js`：录音登记表，必填槽位缺口明标，
  合成声明标非历史录音，无许可/来源的真实录音条目拒绝登记。

防污染：连续全球世界、八场景仅首批样板；科研六物种/体验九物种隔离；
3104 首个案例非唯一；禁芬兰地形循环冒充跨洲；音频固定参数消除；
V1 性能 720p30；冻结白额雁 V8 精雕与电影级事项。浏览器全链未实测，
不称 V1 完成。
