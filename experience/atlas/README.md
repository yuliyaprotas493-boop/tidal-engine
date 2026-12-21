# 潮汐重影 · 卡累利阿跨区航览 V2

完整解压，Windows 已安装 Python 3 时双击 start.cmd。其他系统运行 python3 start.py。请用支持 WebGPU 和 DecompressionStream 的浏览器。服务只监听本机，关闭启动终端即可停止。浏览器不需要联网请求地形。

- 点击掠湖、俯瞰、复位选择相机位置，切换日光按钮改变光照。左键拖动改变方向，滚轮或双指改变海拔，W A S D 平移。
- 开始巡航后相机沿当前航向加速展示地貌，速度仅用于演示。暂停时停止重复提交静态帧。相机平面位置限制在中心东西、南北各 28.5 公里内，保留雾化缓冲带，海拔限制在 300 到 9000 米。
- 右下切换节能或精细画质。精细档地形网格 256×256，节能档 144×144。近处用一批实例绘制面向镜头的树冠，候选上限分别为 65536 与 16384，海拔 2100 米及以上跳过。没有逐棵实测树木。湖色、高光、云影、薄雾与太阳方位是视觉模拟，水面跟随地形，不能用于水位分析。

## 跨区北飞

点「跨区北飞」跳到北向演示起点，随后自动穿过原区域北边界。可随时转向、滚轮平滑升降或暂停。抵达安全范围边界自动停止。这个功能用于地理浏览，不代表鸟的真实运动。

- 数据划分成 8×8 共 64 块。每块约 11.41 公里见方，高程 160×160，地表 640×640。高程按分米存为小端无符号 16 位，地表为 8 位分类。解压后逐块校验 SHA-256。
- 浏览器用双精度保存全局坐标，着色器用局部原点采样。4×4 环形缓存仅上传新块，沿一条轴平移一格更新四块。距当前窗口中心约 0.37 格开始预取，超过 0.52 格再提交，避免接缝处反复加载。若数据未到，保留上一帧，暂停移动等待。校验失败可点击提示重试。
- 两张地形纹理合计 7,372,800 字节。单批解压瓦片有效载荷最多同等大小。此处只计逻辑数据，不含临时复制、驱动分配、深度缓冲、浏览器和运行库。最远处雾化遮挡窗口外区域。
- 本包适合单独运行。Atlas2.patch 针对未安装区域模块的 68e4ffe，限 experience/atlas/。已安装第一版时建议在单独目录测试，无需修改鸟体工程。

## 数据边界

这是独立区域浏览模块，不含鸟模型、定位轨迹和原观测棚。局部近似平面坐标东为正 X，南为正 Z。中心取旧地形采样网格的中央像素中心，非实测观测站。web/source.json 给出中心、网格步长、来源网址、校验值和类别计数。边长约 91.26 公里，按中心纬度折算。经纬度使用球面墨卡托逆变换，海拔显示相机高程而非离地高度。

高程取自 [Terrain Tiles / Tilezen](https://registry.opendata.aws/terrain-tiles/) 的 Terrarium 第 10 级 36 张瓦片，拼接后裁出 1280×1280，中心采样间距约 71.3 米，量化至 0.1 米存储。量化步长并非测量精度。底层依区域包含不同高程来源，[署名说明](https://github.com/tilezen/joerd/blob/master/docs/attribution.md)。未核清所有上游再分发许可和比赛条款，公开发布前需单独核实。

地表分类包含修改后的 ESA WorldCover Project 2021 数据，Contains modified Copernicus Sentinel data (2021) processed by ESA WorldCover consortium. [WorldCover 2021 v200](https://doi.org/10.5281/zenodo.7254221)，[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)。两块 10 米分类栅格重投影并最近邻重采样至 5120×5120，约 17.8 米一格。湖岸为分类结果，不能解释为迁徙当日实况。

## 集成与复测

本目录放在 experience/atlas，可单独部署 web/ 为网站子目录，原站点从 experience/web/ 链接到 ../atlas/web/ 即可。让服务器按原始二进制提供 .gz 文件，避免把文件本身的 gzip 标为 Content-Encoding。补丁仅新增本目录。回退可从工程根目录执行 git apply -R --check Atlas2.patch 核对后再执行 git apply -R Atlas2.patch。

使用与原引擎相同的 Rust 和 wgpu 31。运行以下命令会重新生成 web 中对应构建产物，建议在副本中运行。

```sh
cargo build --release --locked --target wasm32-unknown-unknown
wasm-bindgen --target web --no-typescript --out-dir web target/wasm32-unknown-unknown/release/tidal_atlas.wasm
```

wasm-bindgen 版本 0.2.130。安装 GDAL 与 NumPy 后可用 python tools/bake.py 缓存目录 重新下载和生成数据。若存在旧网格 experience/data/terrain/finland-129x129.f32，脚本在量化前逐字节比对。运行中不需要这些依赖。

验收依赖 Python Playwright、Chromium 和 Pillow。启动后在另一个终端执行 python tools/check.py http://127.0.0.1:端口/ ，把地址替换为启动时打印的完整地址。验收在软件图形后端运行，覆盖绘制异常、空画面、相机操作、暂停和竖屏窗口。此验收不测实体手机帧率。


### 附加验收

- python tools/crossing.py 本机网址 以同一相机在相邻窗口取样，并沿 21.6 公里的测试段采样往返。比较 960×600 灰度截图的平均绝对误差，窗口间阈值为 1，回到起点阈值为 0.01。
- python tools/cruise.py 本机网址 实际点击跨区按钮并等待相机越过旧边界。请使用带结尾斜线的启动网址。
- python tools/verify.py 可检查全部瓦片。如需额外比对第一版数据，请在命令末尾加第一版 web 目录路径，需 NumPy。
