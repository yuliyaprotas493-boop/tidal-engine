# V1 浏览器全链验收脚本与清单（11；本批未实测，阻塞明标）

## 阻塞现状（2026-12-21 第三刀）
仓库克隆执行风险检查未确认：本批未克隆/未运行/未构建仓库代码，未应用 patch，
故浏览器全链/截图/录屏/左右声像/720p30 **未实测**，不称 V1 完成、不称达标。
下为确认后单写者集成即执行的脚本与清单；探针 `experience/web/acceptance-probe.js`
（TidalAcceptanceProbe）随 patch 落位，仅验收页加载。

## 执行顺序（真实浏览器，1280×720，记录浏览器/设备/GPU renderer 串）
1. 打开网页：地球与迁徙路线截图（`collector.screenshot(canvas)`（黑图须人工核，探针不判黑） 或浏览器截图），
   控制台无启动错误；黑屏/启动失败即封驳。
2. 选择 3104 白额雁截图（文案首例非唯一）；进入第三人称伴飞。
3. 连续伴飞录屏 ≥60s（`collector.record(canvas,60)` 或系统录屏）：沿真实地理
   路线移动、地形流式加载、森林/湖泊/农田随地理出现、缺瓦片 missing 明标、
   无芬兰循环、镜头无抖动；同时 `collector.start()` 采帧时。
4. 天空时间：晨/昼/昏/夜四截图 + 当时 UTC/经纬与 sky_lighting 太阳高度对照；
   时间漂移 >250ms 判不同步封驳。
5. 音频：点 audioToggle 出声（ctx.state='running'）；左右声像见下；静音可达。
6. 抵达终点截图 → 科研结论页截图（科研六物种、虚假繁荣未确认、每值 provenance、
   缺数 unknown 非零）→ 返回地球截图（选择保留可再进入）。
7. 性能：`collector.stop({width:1280,height:720,renderer})` 全闸门（时长≥60s、帧密度≥20/s、p95≤33.3ms、分辨率、非软件渲染）才算 720p30 达标；任一未知=unknown 不判过
   （不用 60 帧口径）；附 wasm/资源体积、瓦片缓存占用；软件渲染明标不冒充真机。

## 渲染器 yaw 同号核对（独审条件闭环方法）
共享定义 cameraForward(yaw,pitch)=[-sin(yaw)cos(pitch), sin(pitch),
-cos(yaw)cos(pitch)]（yaw=0 朝 -Z/北，+yaw 朝 -X/西；与太阳方位角北顺时针
反向，禁止等同）。在伴飞中取 metrics.yaw/pitch 与渲染器实际相机前向
（或 listener fwd）四锚点核对：yaw 0→[0,0,-1]、+90°→[-1,0,0]、
180°→[0,0,1]、-90°→[1,0,0]；`probe.yawSameSign(yaw,pitch,forward)`
dot>0.999 为同号。镜像渲染器在 yaw=0 假过、±90° 必败，故四锚点缺一不可；
任一失败=左右镜像，封驳并查 Rust camera_forward 与 JS 符号。

## 左右声像验收（04）
- 相机 yaw=0，鸟左前方（-X）振翅左耳强、镜像 +X 后互换；
  `probe.birdSide(fwd,toBird)` +1=左、-1=右、0=正前（不作声像断言）。
- yaw=+90° 重复，声像随监听前向旋转不镜像。
- 未 unlock 无声不报错；未知 env 床层静音 + unknown 清单可见；
  固定参数（forest .6 等）任一回填即封驳。

## 证据包（齐才报 V1 完成）
全链截图组、≥60s 连续录屏、帧时原始数据与 p50/p95/max、设备/renderer、
资源体积、完成/未完成清单、可回退集成版（锚点 c94cdec/8c08b7d）。
