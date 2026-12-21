# 潮汐重影 · 飞行研究室 02

基于 tidal-engine 的 birds/editable-handoff-20261222 分支，提交 93137d469659d9998877a082298c0a5cc06efa8d。主分支验收目录为 experience/flight-studio。原交接档、游戏入口与轨迹均未修改。

## 第二轮建模

九种鸟共用上翼面拟合工具 plumage.py，三层错位覆羽由种子控制长宽、明度和偏心。羽片跟随附近网格的四个主要骨骼影响。每只新增 139 至 144 枚。根据形态分别调整三种猛禽的翼指长度，初级飞羽逐渐从腕部过渡到掌部。头部增加了眉脊、鼻孔、下喙和纵纹。保留原有动画库。切换视角可环看背部、侧面和腹部。

以下为本轮浏览器截帧。单击名称可看完整截图。截图不代表游戏已切换到该资产。

| [白额雁](views/0.png) | [白颊黑雁](views/1.png) | [白鹳](views/2.png) |
|---|---|---|
| ![白额雁](views/0.png) | ![白颊黑雁](views/1.png) | ![白鹳](views/2.png) |
| [红嘴巨燕鸥](views/3.png) | [美洲木鹳](views/4.png) | [毛脚鵟](views/5.png) |
| ![红嘴巨燕鸥](views/3.png) | ![美洲木鹳](views/4.png) | ![毛脚鵟](views/5.png) |
| [红鸢](views/6.png) | [短趾雕](views/7.png) | [棕尾鵟](views/8.png) |
| ![红鸢](views/6.png) | ![短趾雕](views/7.png) | ![棕尾鵟](views/8.png) |

## 本机查看

进入 experience/flight-studio 目录。Windows 已安装 Python 3 时双击 start.cmd，其他系统在本目录运行 python3 start.py。浏览器需要支持 WebGL 2。只监听本机，关闭终端即可停止。打开后默认四分之一速，可选原速。拖动画面旋转，滚轮缩放，拖进度条会暂停。复位按钮只恢复相机。动作菜单中的「原」表示继承的同类动作。前六种还保留原有的其他动作。库文件随包提供，查看不需要网络。

## 模型取舍

|物种|依据与本轮改动|振翅秒数/周期|
|---|---|---|
|白额雁|电影版 62 骨，保留单根飞羽控制，沿翼展错开腕部和羽尖相位|0.317|
|白颊黑雁|双腿解剖版，保留步态、啄食、站立，按横向骨架修整翼拱|0.292|
|白鹳|站姿近景版，保留长腿和足趾，压暗外翼并调整翼尖后掠|0.452|
|红嘴巨燕鸥|近景版，增加 48 枚贴合翼面和原蒙皮的覆羽，调整翼缘和翼尖颜色|0.253|
|美洲木鹳|滑翔近景版，保留触探，调整黑色外翼和翼面拱度，未合并眼部实验|0.421|
|毛脚鵟|近景版，保留原悬停和尾扇控制，重做振翅时序与翼面受光|0.365|
|红鸢|新建原型，12 枚独立尾羽形成叉尾，加入尾舵动作，未套用孤立尾部模块|0.365|
|短趾雕|新建原型，宽翼、浅色腹部与尾带，加入悬停|0.413|
|棕尾鵟|按 Buteo rufinus 的浅色型方向建模，棕色尾扇、迎风悬停。原仓只列中文名，科研接入前需确认分类|0.392|

时间为美术参数，非追踪记录或实测振翅频率。既有六种的新增动作从原动作做周期采样和关节相位修订，未重做所有地面动作。三个新原型由同一套参数化解剖框架分别生成，脚爪为收腿简化形态，无步行与着陆。没有逐帧验证足趾、颈胸接缝、翼面穿插或气动准确性。当前仍有规则羽片、翼根接缝与部分塑料质感。不能用作生物测量。浏览器色调映射仅用于验收页。

## 复现与交接

- models 下是可独立导入的 GLB。可用下方脚本生成含骨架与动作的 Blender 工程，生成结果不包含原始创作工程的全部控制器、修改器或约束。
- 如需重新建模，请从文末指定提交取出 contrib/bird-model-handoff，将该文件夹放在本目录的同级目录 experience/bird-model-handoff，保留为本地输入。Python 需要 NumPy、SciPy。建议在工作副本依次运行 python refine.py、python raptors.py、python verify.py。前两步会重新生成 models 中的同名文件。脚本核对原文件摘要。只验收现成输出时仅需 python verify.py。
- audit.json 记录文件摘要、骨数、动作数，以及新增动作的周期秒数和抽样顶点最大单轴位移。检查覆盖新增动作的首尾一致、有限数值、权重、索引和抽样变形。64 条包含继承动作，30 条为新增。针对原有的一次性动作不强制循环。
- 在本目录运行 blender -b --factory-startup --disable-autoexec --python-exit-code 2 -P check_blender.py 可检查导入。末尾附加 -- --save-editable 可另存到 editable 目录，跳过已有文件。Blender 可能按对象拆分动作，数量以 GLB 为准。
- 浏览器测试需 Linux Chromium 与 Python Playwright。启动后运行 python check_browser.py 新截图目录 本机网址。逐只切换三种飞行动作，在相位 33.5% 截图。截帧与无报错不能代替艺术验收。
- 现有 experience/engine/src/glb/bird_rig.rs 的 M02 读取器仅支持六关节，节点不超过 32、文件不超过 512 KiB。不能直接把此包替换为游戏群飞模型。当前只完成独立验收，尚需通用蒙皮加载、远近分档、动作衔接和真机预算测试。模型调整以本目录为准。

## 查阅资料

以下资料用于核对外观、翼展量级和行为方向，未导入其中的图片、模型或录音。不能据此声称动作捕捉或科学复原。

- [白额雁](https://en.wikipedia.org/wiki/Greater_white-fronted_goose) 与 [白颊黑雁](https://en.wikipedia.org/wiki/Barnacle_goose)
- [白鹳](https://en.wikipedia.org/wiki/White_stork) 与 [美洲木鹳](https://en.wikipedia.org/wiki/Wood_stork)
- [红嘴巨燕鸥](https://en.wikipedia.org/wiki/Caspian_tern) 与 [毛脚鵟](https://en.wikipedia.org/wiki/Rough-legged_buzzard)
- [红鸢](https://en.wikipedia.org/wiki/Red_kite)、[短趾雕](https://en.wikipedia.org/wiki/Short-toed_snake_eagle)、[棕尾鵟](https://en.wikipedia.org/wiki/Long-legged_buzzard)
- [原始交接清单](https://github.com/yuliyaprotas493-boop/tidal-engine/tree/93137d469659d9998877a082298c0a5cc06efa8d/contrib/bird-model-handoff)
- 验收页随附 Three.js 0.173.0 的模块与加载器，来自 npm 官方包，校验过包摘要，许可见 lib/LICENSE。模型沿用项目原始权利边界，未核验比赛第三方依赖规则。
