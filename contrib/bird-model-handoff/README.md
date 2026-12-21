# 《潮汐重影》鸟模编辑交接

这批文件供 Blender 手工修改。它们未接进游戏，也不是美术验收通过的正式资产。游戏主线、地形、轨迹和数据保持不动。

| 物种 | 从哪里开始 | 并排保留的研究版本 |
|---|---|---|
| 白颊黑雁 | `barnacle-goose/walk-anatomy-lod0` 与 `walk-anatomy-lod1`；GLB 可直接导入 Blender | `folded-feathers`，和步态版分开保留 |
| 白额雁 | `white-fronted-goose/cinematic-source/Anser-Cinematic.blend` | `lighting-study` 是轻量眼部候选，和电影版不是同一个网格 |
| 白鹳 | `white-stork/ground-stance` 中的 Blender 源文件 | `flight-lod1` 是收腿远档；`wing-experiment` 翼面仍显板状，不是替换成品 |
| 红嘴巨燕鸥 | `caspian-tern` 中的 Blender 源文件和两档 GLB（Caspian tern） | 远中景候选；近景羽毛未验收 |
| 美洲鹳 | `wood-stork/eye` 或 `wood-stork/glide` 的 Blender 源文件 | 眼部与滑翔修订未合并；涉水诊断不作为资产 |
| 毛脚鵟 | `rough-legged-hawk` 中的 Blender 源文件和两档 GLB | 尾羽改版；不等于整鸟近景验收 |
| 红鸢 | `red-kite/tail-only` | 仅尾部模块，没有整鸟 |
| 短趾雕、棕尾鵟 | 没找到可交接的模型源文件 | 不用测试图或其他鸟替代 |

有 `.blend` 就优先打开源文件；只有 `.glb` 时，使用 Blender「文件 → 导入 → glTF 2.0」。同一物种各研究版独立，不要不经对比直接覆盖游戏文件。`MANIFEST.tsv` 记录原始文件大小、SHA-256 和 GLB 的骨骼蒙皮/动作条数。

白鹳两个近景 Blender 源文件以单文件 ZIP 存放。解压即可直接打开；清单中的摘要对应解压后的原始文件。
