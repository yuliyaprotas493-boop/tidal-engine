# lanes7_12 — m24 六路粗模（M21–M38）+ 引擎集成

> 单写者约定：本目录（`experience/assets/models/lanes7_12/`）、`lanes_7_12/` 脚本目录、`engine/src/glb.rs`、`engine/src/lanes.rs`、`engine/src/shaders/night_lanes.wgsl` 及其在 `app.rs` / `render/mod.rs` 里的最小接线单写；不写共享父目录的 `粗模_M*.glb`、`manifest_M11-M20/M21-M30/M31-M40.json` 和其它 writer 的 `scene/*.rs`、`models_m01_m10.rs`。

## 六路分工与模型（17 项，34 个 GLB + 1 个复用 M02）

| 路 | 主题 | 建模项（粗模，Blender 5.3 headless，顶点色） |
|---|---|---|
| 7 | 湖泊芦苇岸 | M21 湖泊水面+芦苇岸（2 变体）、M24 白色划艇+船桨（2）、M38 大天鹅/灰鹤/鹬（3，鹤与鹬主要给第 8 路；天鹅给第 7 路） |
| 8 | 沼泽水洼木栈桥 | M22 沼泽水洼群（3）、M23 木栈桥/码头（V1 低栈桥 + V2 观景码头）、M38 灰鹤/鹬 |
| 9 | 红小屋 sauna 篱笆草捆 | M25 红色湖边 sauna（2）、M26 篱笆/牧场围栏（3）、M27 干草捆（3） |
| 10 | 拖拉机漂砾枯立木 | M28 红色旧拖拉机（2）、M29 冰川漂砾群（10 变体）、M30 枯立木/倒木（3） |
| 11 | 夜飞星空晨雾 | M32 夜飞星空穹顶（2 变体，半径 500 m，≤2k tris）、M33 雾带/晨雾片（3）+ 复用 M02 白额雁做夜空飞行剪影 |
| 12 | 野花蕨信息牌电线杆天鹅鹤鹬 | M34 野花斑块（4）、M35 蕨类/林下灌木（3）、M36 信息牌/路标/里程桩（3）、M37 电线杆+电线（2）、M38 天鹅/鹤/鹬（3） |

- 命名：`粗模_M<编号>_<英文名>_LOD{0,1}.glb`（单位米，原点在地面中心，+Y up，GLB 内 COLOR_0 线性顶点色）。
- 清单：`manifest_lanes7-12.json`（本目录权威版；记录了每个变体的面数/包围盒/三视图路径）。
- 预览：`previews/raw/<M>_<vkey>_{front,side,top}.png`（M21/M24/M26/M29/M32 在 `previews/raw/` 重出）。
- 注意超预算项：M21 V1 4,878 tris（预算≤4k）、M26 V3 1,164（≤1k）、M34 V1/V4 756/766（≤400）、M35 V1/V2/V3 736/1,932/690（≤600）。

## 构建脚本（同目录 `lanes_7_12/` 脚本归档）

- `lanes_common.py`：复用 `blender_scripts/ds_lib.py`（只读）+ revolve/wire/ribbon 等小工具。
- `build_lanes07_10.py`：M21–M30。
- `build_lanes11_12.py`：M32–M38。
- `rebuild_in_folder.py` / `rebuild_lost4.py`：把指定项重新导出到本目录（不写父目录）。
- 日志：`build_log_*.txt`。

## 引擎集成

- `engine/src/glb.rs`：极简 GLB 2.0 读取（node→mesh→primitive；POSITION/NORMAL/COLOR_0/indices，支持 f32 与归一化整型；material baseColorFactor；忽略节点位移——导出器把变体排成一行）。
- `engine/src/lanes.rs`：75 条 `PLACEMENTS` 单写者放置表（lane/item/GLB node/桶 Day|Mist|NightDome|NightProp/x/z/yaw/scale/y_off），运行时 `fetch("../assets/models/lanes7_12/<glb>")` → 解析 → 烘焙到世界坐标顶点；失败只丢自己的放置并在 `lanes_report()` 里报错。
- `engine/src/shaders/night_lanes.wgsl` + `render/mod.rs`：新增 `fs_emissive`（夜空穹顶，无光照、不随 exposure）与 `fs_mist`（半透明雾片，alpha 混合、不写深度）；`SceneMeshes.emissive / .mist`。
- `app.rs` 最小接线：`start()` 里 `load_lane_meshes().await` 并建 mesh；`set_night(bool)`（切夜空穹顶 + 夜飞雁 + 曝光 ×0.28）、`set_mist(bool)`、`lanes_report()`。
- 用法（页面控制台 / CDP）：`__tidal.set_night(true)`、`__tidal.set_mist(true)`、`__tidal.lanes_report()`。

## m24 截图（`experience/captures/`）

- `m24-lanes.jpg`（日景主机位，lanes 7/8/9/10/12）
- `m24-night.jpg`（lanes 11：夜空 + 银河 + 地平线余晖 + 夜飞雁 + 晨雾带）
- `m24-lane7-lake.jpg` / `m24-lane8-marsh.jpg` / `m24-lane9-sauna.jpg` / `m24-lane10-tractor.jpg` / `m24-lane12-flora.jpg` / `m24-lane12-poles.jpg`

## 已知碰撞记录（如实存档）

- 首次把 M21/M24/M26/M29 直接导出到父目录时（01:20），与并行建模集群同名文件（LakeReedShore / WhiteRowboat / PastureFence / GlacialBoulders）撞名并覆盖了对方 4 个 GLB；随后集群在 01:27–01:30 重跑又覆盖了父目录中这 4 个名字。现已全部重建进本目录（字节数与初版一致），父目录不再由豆包写入。
- M02 白额雁 GLB 从父目录只读复制进本目录供第 11 路夜飞剪影使用。