# Tidal Engine

《飞越地球》网页引擎公开仓：Rust + WASM + wgpu，North Karelia 观测点场景与 3104 回放伴飞。

本仓只放网页引擎代码、网页壳与模型资产。比赛研究项目、原始数据与报告不在此公开。

方案文档见 docs/，建模清单见 docs/modeling-list.md。引擎源码集成验收后推入本仓 experience/。

## 目录 Layout

- `experience/engine/` — Rust crate（`src/` 含 terrain / render / scene / replay / light）、`Cargo.toml` / `Cargo.lock`、`build.ps1`、辅助 `scripts/`
- `experience/web/` — `index.html` + `pkg/`（已构建的 `tidal_engine.js` / `tidal_engine_bg.wasm`）
- `experience/assets/models/` — 粗模 GLB 库（M01–M40 LOD0/LOD1、`lanes7_12/`、`_alternates_lanes_engine_snapshot/`）、manifests、`previews/` 三视图、`scripts/` 构建与校验脚本

## 构建 Build

```powershell
pwsh -File experience/engine/build.ps1
```

依赖：
- Rust（已安装 `wasm32-unknown-unknown` target）
- `wasm-bindgen` 0.2.130 与 Binaryen `wasm-opt` —— 放在 `PATH` 或解压到 `experience/engine/.tools/`（已 git-ignore，不在本仓）
- Python 3（仅标准库）：仅在 `experience/data/terrain/finland-129x129.f32` 缺失时需要，`scripts/fetch_terrarium.py` 会下载公开 Terrarium 瓦片并解码

构建产物输出到 `experience/engine/target/` 与 `experience/web/pkg/`。

## 本仓不包含 What is not in this repository

- 鸟类追踪轨迹数据集（原始轨迹 CSV / JSON）、`research/`、`report/`、全部原始数据与报告。
  `engine/src/replay/mod.rs` 内置的是明确标注的合成占位轨迹（2 个 fix，1970-01-01，0°,0°），使野外场景可在无私有轨迹数据时构建并启动；回放功能需自备数据集替换。
- 本地构建工具（`engine/.tools`）与构建输出（`engine/target`）。

## 模型库 Model library

`experience/assets/models/` 收录全部原创程序化低模几何（无第三方贴图）：`建模报告_M01-M10.md`、`manifest_M01-M10 / M11-M20 / M21-M30 / M31-M40.json`、`lanes7_12/README.md` 记录各变体的面数、包围盒与预览路径。

## 九物种鸟模

[飞行研究室 · 模型、实测截图与操作说明](experience/flight-studio/README.md) 为当前鸟模精修基准。运行 `python3 experience/flight-studio/start.py` 可独立检查动作和翼面。游戏内轻量群飞资产保持原状。
