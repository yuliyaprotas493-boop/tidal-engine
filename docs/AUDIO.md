# Spatial Audio — 《潮汐重影》浏览器三维空间音频

目标：自然纪录片真实感的动态空间声音。浏览器原生 Web Audio API，
无音频中间件；Rust 负责状态/调度/环境参数，JS 负责音频图。

## 文件（本工位单写者，不改其他模块）

| 文件 | 职责 |
|---|---|
| `experience/engine/src/audio/mod.rs` | 纯 Rust：声部分组、环境→床层电平、距离衰减、多普勒、遮挡低通、室内外声学、确定性事件调度、字幕映射。无 web-sys 依赖，宿主可单测 |
| `experience/web/audio.js` | Web Audio 图：HRTF PannerNode、程序化合成各声部、分组音量/静音、移动端手势解锁、字幕条、控制面板 |
| `experience/web/audio-demo.html` | 独立试听页（不依赖引擎构建） |

## 集成（集成者两行，不在本分支改共享文件）

1. `experience/engine/src/lib.rs` 加一行：`pub mod audio;`
2. `experience/web/index.html` 加一行：`<script src="audio.js" defer></script>`

帧循环：相机位姿 → `TidalAudio.setListener(pos, forward, up, vel)`；
Rust `audio::commands_to_json(&state.tick(dt))` 输出 JSON 契约（见下）→ `JSON.parse` 后 `TidalAudio.applyCommands(cmds)`；
或先行用 `TidalAudio.setEnvironment(env)` 由 JS 镜像同一套床层公式。

## 声部

- 床层（连续，环境驱动）：自然底噪、风穿森林、风过草地、溪流、湖岸、海浪、雨。
- 事件（定位合成）：振翅、滑翔羽毛、白额雁/远雁群/灰鹤/天鹅/涉禽鸣叫、
  草地/木栈道/泥地/浅水脚步、望远镜/快门/记录仪提示音、雨声渐起、阵风。
- 全部程序化合成（滤波粉噪 + 振荡器包络），零音频资产、零授权风险；
  后续可用真实录音替换合成源，接口不变。

## 空间声学

- 三维定位：`PannerNode` HRTF（耳机定位最佳；普通扬声器由浏览器渲染为立体声像，无单独降级逻辑）。
- 距离衰减：inverse 模型，refDistance 1.5 m，与 Rust `distance_gain` 同公式。
- 多普勒：径向闭合速度 / 343 m/s → playbackRate，钳制 0.82–1.22。
- 遮挡：occlusion 0..1 → 低通 18 kHz→700 Hz + 增益衰减（谷仓/棚壁）。
- 室内外：indoor 参数压低床层低通（18 kHz→4.5 kHz）、提高混响发送
  （生成式脉冲响应卷积），棚内世界变闷、略带盒感。
- 分组控制：ambience/wind/birds/water/weather/footsteps/devices 独立音量，
  总音量 + 静音；移动端首次手势解锁 AudioContext。

## 字幕对应

每个可听事件都有中文字幕（Rust `AudioEvent::subtitle` 与 JS `SUBTITLES`
同表），发声同时显示字幕条（aria-live），可关；也可通过
`TidalAudio.setSubtitles(on, handler)` 接入影片字幕轨。听不见的声音
（静音/无声环境）仍可读——纪录片字幕规范。

## 验证

- Rust：`cargo test audio`（距离/多普勒符号/遮挡/室内/字幕齐全/调度确定性）。
- JS：`node --check experience/web/audio.js`；浏览器开 `audio-demo.html` 逐项试听。
- 未测：真实录音替换、长时稳定性、低配移动端 CPU（床层 7 路滤波噪声，
  预计轻量，待真机量测，不虚报）。

## Rust→JS JSON 契约

`commands_to_json` 输出数组，形状与 `applyCommands` 一一对应：

```json
[{"type":"beds","levels":{"ambience":0.35,"wind_forest":0.4,"wind_grass":0.3,"stream":0.2,"lake":0.05,"waves":0.01,"rain":0,"reverb_send":0.08,"bed_lowpass_hz":18000}},
 {"type":"emit","event":"goose_call","gain":0.9,"source":{"pos":[18,2,-24],"vel":[-6,0,2],"occlusion":0}},
 {"type":"subtitle","text":"[白额雁鸣叫]","secs":2.5}]
```

事件 `gain` 是声源自身电平，**不含距离衰减**——距离只由 PannerNode 的
inverse 模型负责，避免双重衰减。`emit` 命令后必跟同事件 `subtitle` 命令，
JS 命令流以 subtitle 命令为准显示（不重复触发回调）。
注：waves/rain 两路床层不吃室内衰减（海浪远景与雨打棚顶），为刻意设计。
