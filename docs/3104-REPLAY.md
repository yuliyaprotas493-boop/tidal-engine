# 3104 历史伴飞 · 运行与证据边界

公开仓不含 3104 的原始定位。用浏览器文件选择器读取本地 23 点摘录，不需要上传，不做运行时云调用。全体样本及对应姿态不是云服务的素材。

## 运行

- 使用包含 WebGPU 的桌面 Chrome/Chromium。仓库根目录运行 `python -m http.server 8000 --bind 127.0.0.1 --directory experience`，访问 `http://localhost:8000/web/?panel=1`。
- 在页面下方加载真实 Fig1 23 行文件（既有 CSV 或 `[[utc_ms,lat,lon,ellipsoid_height_m],…]` 的 JSON），页面核对规定片段摘要；合成、修改、12 点版不能进入历史伴飞。
- 已有官方档案 [Movebank DOI](https://doi.org/10.5441/001/1.31c2v92f) 时，取 3104 的 Fig1 r0014 已核实 23 点摘录；不要把原始定位文件复制进 HTTP 目录。也可在安装 pandas 与 NumPy 的本地 Python 运行 `python experience/engine/scripts/restore_fig1_3104.py /path/to/front.csv /outside/web/private-folder`，然后选择输出的 `track-points.json`。脚本只读本地源档并校对原件摘要，不请求网络。
- 打开 3104 跟随。勾选「拍翼动作 · 示意」，取消则对照固定滑翔。两者共用镜头和轨迹。可暂停、拖动、倍速和倒放；倒放是回看，不是雁在历史中掉头。

## 真实、估算与示意

| 内容 | 口径 |
|---|---|
| 23 个定位 | 2014-09-30 17:00:06 至 2014-10-01 04:00:06 UTC；11 小时，约 860.14 km |
| 点间 | 同段球面插算水平位置；不补椭球高，不跨缺测画线 |
| 姿态 | 现有 M02 骨骼动作参考；独立视觉时钟与路线时间；不声称采到了 3104 的拍翼、侧倾或朝向 |
| 地形、色彩和灯光 | 芬兰底景复用作示意；不是航段的实际地貌或天气；Y 为展示偏移，并非椭球高、海拔或离地高 |

同种白额雁实地参考：[Kölzsch 等，2020](https://doi.org/10.1111/jav.02392)。近缘物种翼部时序参考：[白颊黑雁风洞实验](https://orbi.uliege.be/handle/2268/173335)。频率与镜头参数是展示选项，不作实测量。

从 `experience/engine/build.sh` 复现 WASM，沿用原锁文件，渲染保持 Rust / wgpu / WGSL。前一阶段可用固定滑翔对照。没有增加模型、光照烘焙或第三方运行时请求。未验证用户手机或独立硬件性能。

## 可复核结果

[验收摘要](3104-motion-qa.json) 记录同机位 A/B、暂停冻结、倍速不改变拍翼节奏、倒放不瞬时扭头，以及真实 11 小时轨迹从首点到末点的连续播放。产物以 Chromium 软件 WebGPU 实测，不是手机或 GPU 帧率结论。地图仅本地加载；不公开原始定位。

## 连续夜航入口

从仓库根目录运行 `python -m http.server 8000 --bind 127.0.0.1 --directory experience`。打开 http://127.0.0.1:8000/web/ 或 /web/?journey=1。使用支持 WebGL 2 的浏览器。点「载入 3104 真数据」选择本机原版 front.csv，或上文的 23 点 track-points.json / CSV。原档先校验文件，再校验定位摘要。读取后自动启程，数据不上传。默认 180 倍速，支持实时、暂停、拖动、重飞和上下转动镜头。原 WebGPU 观测站保留在 /web/?field=1，原科研面板为 /web/?panel=1。两套渲染器分开启动。

- 航线按 UTC 推进，位置沿相邻点大圆弧插值。提示里的速度为整段水平平均地速。镜头在转折处提前转向，不移动定位点。超过 90 分钟的空白不插值。终止于最后一次记录，不据此推断着陆。
- 只加载一只白额雁。镜头按相邻点的椭球高平滑变化，示意最低值 560 米，缺高时使用 1140 米，模型随镜头近景显示，振翅用独立时钟。太阳方位按 UTC、坐标及年内日序近似计算。无历史风场、降水、捕食或生理数据。航程提示每模拟分钟取样一次，受分辨率及采样误差影响。
- 两张离线地图覆盖东经 15–33 度、北纬 51–60 度，按北向上经纬网采样。公开地图不含鸟的定位。林冠簇、田块细节、灯光与云均为视觉模拟。未知分类保留未知。
- land.png 来自 [ESA WorldCover 2021 v200](https://doi.org/10.5281/zenodo.7254221)，© ESA WorldCover project 2021 / Contains modified Copernicus Sentinel data (2021) processed by ESA WorldCover consortium，[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)。从公开 S3 v200/2021/map 的 18 张分幅读取 2250 × 2250 分类概览，最近邻降采样至每幅 600 × 1000，再拼接为 3600 × 3000。时间晚于本次飞行七年。
- relief.png 来自 [Mapzen Terrain Tiles 托管于 AWS](https://registry.opendata.aws/terrain-tiles/)，[高程数据来源与署名](https://github.com/tilezen/joerd/blob/master/docs/attribution.md)。Terrarium 第 8 级，横向 138–151，纵向 74–85。共 168 张。解码三通道后，仅以邻域中值替换偏差超过 65 米的点，双线性重投影至 3072 × 2560 经纬网，裁剪到 0–510 米，量化为 2 米一级。海底负值压平到零。仅供画面使用，不可计算鸟的真实离地高度。
- 重建工具使用 Python、NumPy、Pillow 和 SciPy。执行 `python experience/web/build_relief.py <本地瓦片缓存目录> <新的输出.png>`。仅按上述固定区域访问公开瓦片，无需鸟的坐标。缓存存在时复用。
- 验收使用 `node --test tests/*.test.js` 及 `python experience/web/check_passage.py http://127.0.0.1:8000 /path/to/front.csv`。后一项需 Chromium 和 Playwright。禁止提交原始档案或含坐标的测试输出。

### 两种入口和回看

公开版也可以点「体验模拟航线」，使用独立设计的 12 个航点，始终标注模拟。勾选「轻量航图模式」可使用二维底图和已飞过的尾迹。三维初始化失败时自动尝试航图。

历史伴飞的高度图采用定位记录的椭球高，线段仅辅助阅读，游标表示当前时间。镜头高度不可当作测量值。终点手记可跳回最高定位、平均地速最快的时段和沿途事件。时间均为 UTC，区域底图晚于历史记录。

### 仅本人持有的离线文件

在仓库根目录执行 `python experience/web/pack_private.py /path/to/track-points.json /private/new-file.html`。输出必须为仓库外的新文件。用近期桌面浏览器打开，点「跟随 3104 启程」。文件内含可读取的定位、区域地图、白额雁模型和浏览器依赖，无须运行服务器。不要公开部署或转发。离线版不含观测站。
