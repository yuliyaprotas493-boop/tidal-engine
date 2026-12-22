# 接力记录

初始基线 99567a9。已完成 M1 轨迹导出、离线检索与数据验收。现有七张图均为概念设计。未创建 Rust 引擎，未测三维帧率。第一步运行 python TIDAL_ENGINE_MASTER/check.py，再按 SUBAGENTS.md 落地 M1.5a。使用仓库根，避免覆盖 M1。

每轮追加「时间 / 起始提交 / 负责代理 / 变更路径 / 启动命令 / 验收证据 / 未决问题 / 下次首条命令」。不要把秘钥或本机绝对路径写入。

### 2026-12-21 · 飞行研究室 02

基于 main 的 f9e9d64 与交接分支的 93137d4。Codex 在 experience/flight-studio 新增九种鸟的独立精模、离线验收页和复现工具。运行 `python3 experience/flight-studio/start.py`。浏览器三动作逐种切换、Blender 4.3.2 导入和新增动作抽样变形检查通过。完整游戏仍用原群飞模型。猛禽为新建原型，翼根、穿插和运动真实性仍需人工验收。下次先在该目录运行 `python verify.py`。

### 湖区鸟群行为第一版

从仓库根目录运行 `python -m http.server 8000 --directory experience`，访问 /web/。须同时提供 atlas 和 flight-studio 两个目录。地形使用 WebGPU，近景鸟群使用 WebGL 2，实际设备性能待测。

- [自由群飞](../experience/flight-studio/views/free-flight.png) 对应 /atlas/web/?flock=1 。A、D 转向，W、S 升降，G 切换滑翔。白额雁、白颊黑雁分别结队，低画质三只，标准五只。毛脚鵟单飞，开阔地自动盘旋并周期性减速，手动操作优先。3104 是示意伴飞。
- [雁群停歇](../experience/flight-studio/views/stopover.png) 对应 /flight-studio/?rest=1 。独立草地演示，七只白颊黑雁轮替啄草、移动和抬头。原观测点的静态雁群尚未替换。
- 从已加载的 WorldCover 分类按每 8×8 像元取中心样本。只判断领鸟附近地表，未加载时不判为开阔地。地域说明为代表性生境，未做实时分布、物候或风场推断。鸟数、速度、队形和动作时间为动画参数，不能进入观测统计。
- 运行 `node --test tests/ecology.test.js`。已安装 Playwright、Chromium 时，可在本地服务运行期间执行 `python experience/flight-studio/check_ecology.py http://127.0.0.1:8000`。

### S1 草地起降循环

在芬兰草甸章节点「观察七只雁起降」，或从 /web/ 点「雁群停歇」。两处都进入独立草甸样板。前 15 秒觅食、移步和轮值警戒，第 19 秒开始分批起飞，飞往另一块草地，约 44 秒完成一轮。时间指模拟时钟，低帧率下墙钟用时会更长。

同一组七只白颊黑雁保留骨骼和动作混合器，镜头跟随群体中心。候选地由样板预设，按草量、干扰和上次停留位置选取。航线是参数曲线，间距与坡度是演示参数。未在真实地形上做自主寻路，未接入 3104 轨迹、野外观测统计或旧观测棚的静态鸟群。

- `node --test tests/*.test.js` 检查选址、领队和跟随个体轨迹、往返连续性。
- 本地服务根目录为 experience。运行 `python experience/flight-studio/check_circuit.py http://127.0.0.1:8000`，用 Chromium 加载真实模型并对两轮动画每 0.2 秒取样，检查变形后外包框和最低点。只保证采样时刻，不保证任意帧率和帧间无穿插。

### 3104 连续夜航

主入口 /web/ 加载本机记录后自动连续飞行，旧观测站保留在 /web/?field=1。说明、地图来源、验收和模拟边界见 [3104 历史伴飞](3104-REPLAY.md#连续夜航入口)。公开仓只包含区域底图和代码。
