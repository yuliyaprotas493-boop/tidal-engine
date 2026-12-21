# V1 第五刀集成说明（2026-12-21，只读核新头 + 储备 B/C/D 落码）

## 新头（只读 ls-remote + GitHub API，未克隆/未运行仓库代码）
- main `9c3fa39`（比 6880ca3 多 1：HUD 标签缓存，index +13/−8，语义不变）
- feat/desktop-controls `91beca4`（比 b80401e 多 1：伴飞拖动绕雁
  `set_replay_orbit(yaw,elevation,zoom)` 仅 replay_follow 生效、钳位
  elevation −0.30..0.85 / zoom 0.65..2.0、NaN 拒、滚轮缩放、resetOrbit、
  镜头离地避让 surface+0.7 仅视觉；改 app.rs/replay_follow.rs/index 并
  重建 pkg；其文档自述 SwiftShader 软件渲染验证，非真机帧率证明）
- integrate/00-world `c94cdec`、terrain `f7a4193`、sky `143c196`、
  audio `c0b887f` 未动；共 6 分支，无 showcase 分支，main 树无 showcase
  路径（豆包八场景 80 GLB 未推公开仓，八场景仅样板）
- 一至四刀 patch 11 文件在六头全 404：**未应用**
- desktop 与 main 已分叉（ahead 2 / behind 1），index 三方合并面扩大

## 接口差（本刀已对齐补丁侧）
- Follow 阶段新增 orbitDrag/wheelZoom/resetOrbit（earth-entry controls
  + earth-entry-ui viewModel）；WASD/freeLook 仍仅 Globe/Select，空格仍
  仅 Follow，Arrived/Science 全禁；orbit 只动镜头不改轨迹/UTC/时钟，
  不得顺带 unlock 音频；阶段切换仍必 releaseDesktop
- desktop 现含 engine 改动并自带重建 pkg：单写者合并后 pkg 必须由合并
  后源码重建，不得手改/沿用任一分支 pkg
- main HUD 标签缓存：验收探针不得依赖逐帧 textContent 写入

## 储备 B 瓦片真源（tile-source-catalog.js）
- landcover **许可/覆盖已核、端点未 verified**：VersaTiles landcover
  向量瓦片（ESA WorldCover 2021 v200 CC-BY-4.0 + OSM 烧入，tileset
  ODbL-1.0，双许可并列，z0–10，全球 bounds，live tiles.json
  2026-12-21 实核）；唯一端点是实验性 demo 主机，verified:false，
  自托管后才可翻 verified，demo url 永不下发渲染层
- dem **missing**：AWS Terrain Tiles terrarium 全球 z0–15，但多源混合
  许可无单一 SPDX，分区署名条款未审完前 verified:false，不发请求
- imagery **missing**：EOX s2cloudless-2017 许可官方未明
  （2016=CC-BY-4.0、2018+=CC-BY-NC-SA-4.0），澄清前 verified:false
- 无芬兰回退、无循环冒充；未 verified 一律 missing 无 url

## 储备 C 地球入口 UI（earth-entry-ui.js）
- viewModel 纯函数：Globe→Select(3104)→Follow→Arrived→Science→Globe
  面板/按钮/controls 全由 stage 派生，flightMode 不独立设置；科研六
  物种不进体验九入口；未验证物种禁伴飞并明标；3104 首例标注
- scienceView 接 science_arrival 真数口径：scope 必须 6，值须
  provenance+confirmed，缺数 unknown 不填 0，detections≤tracks，
  verdict 恒 false-prosperity-unconfirmed 不由体验层升级

## 储备 D 录音登记（recording-catalog.js）
- goose_call 候选 XC1079945（Sonothèque ADVL，法国 flight call）CC0
  仅见二手列表、主页面未核：**不登记**，列 NOT_REGISTERED 待主页面核
  许可+下载+sha256 后再登记；本刀 ENTRIES 为空，7 槽全 gap
- XC1089033 等 CC BY-SA 版本未明：不猜 SPDX，列 NOT_REGISTERED
- 其余 6 槽（wing_flap/forest/lake/farmland/wind/stream）无核实源：
  明标 gap；合成声恒标非历史录音

## 单写者集成顺序（克隆确认后）
integrate c94cdec 为基 → 合 main 9c3fa39 → cherry-pick desktop 两提交
（b80401e+91beca4，index/app.rs/replay_follow.rs 冲突单写者一次解）
→ 落一至五刀 patch、lib.rs 补 mod → 源码重建 pkg → 浏览器全链实测
（720p30、截图录屏、左右声像、yaw/orbit 四锚点、五态门控）。
回滚锚点 c94cdec/9c3fa39/91beca4。音频 syncAudio 固定参数整段替换
bridge.sync、未知保持 null，audioToggle unlock 保留。
