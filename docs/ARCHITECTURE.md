# 技术接口

Rust 原生离线工具、Rust wasm32-unknown-unknown 运行时、wgpu、WGSL、薄 HTML/JS 壳。原科研 Python 保持独立。首轮单 crate 分模块，固定兼容依赖版本并提交锁文件。主代理检查 rustc、cargo、rustup target list --installed、wasm-bindgen 与浏览器支持，记录版本。选择与 crate 对应的绑定工具，验证 release 构建。工具缺失时先安装免费工具链到用户目录。检查安全上下文和适配器。优先 WebGPU，WebGL2 走单独验证的兼容构建，限制纹理和绑定，避免依赖计算着色器。无可用 GPU 时展示可用的二维档案入口。

共享契约由主代理先写测试。GeoFix 使用 utc_ms:i64、lat_deg/lon_deg:f64、height_m:Option<f64>、datum、event_id:u64、gap_before:bool。地球 WGS84 转 ECEF 用 f64，局部右手坐标 X 东、Y 天、Z 南，米制，上传 GPU 前减相机原点再转 f32。LocalPose 含 position、rotation、时间、来源。地形提供 sample_height(x,z) 和 tile_bounds，渲染接收只读 Frame，字段含 view_proj、camera_local、sun_dir、exposure、quality、time_s。真实回放按 UTC 插值，自由飞行固定步长 1/60 秒，卡顿时限制追帧。界面只发动作，禁止改原始记录。原生线程与浏览器单线程基线分别测试。

统一入口目标为 experience/web/index.html。开发命令从仓库根执行 cargo test --manifest-path experience/engine/Cargo.toml 与 cargo build --release --target wasm32-unknown-unknown --manifest-path experience/engine/Cargo.toml。主代理补齐绑定生成、静态服务及浏览器测试的一键脚本。这些命令待 M1.5 创建工程后才可用。
