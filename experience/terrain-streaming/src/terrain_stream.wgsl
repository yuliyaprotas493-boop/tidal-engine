// 02号工位：全球动态地形流式着色器（线性空间计算，沿用 tidal-engine 顶点布局与风格）
// 局部坐标轴：X 向东、Y 向上、Z 向南（米）；Y 保留海拔高程用于真实高程分带。

struct CameraUniform {
    view_proj: mat4x4<f32>,
    sun_exposure: vec4<f32>,     // xyz: 太阳方向单位向量; w: 曝光
    camera_position: vec4<f32>,  // xyz: 局部相机位置（米）; w: 调试着色模式 (0=真实地表, 1=LOD分级热力)
};

@group(0) @binding(0) var<uniform> camera: CameraUniform;

struct VertexInput {
    @location(0) position: vec3<f32>,
    @location(1) normal: vec3<f32>,
    @location(2) color: vec3<f32>, // r=LOD tint / tile debug, g=skirt flag (0=surface, 1=skirt)
};

struct VertexOutput {
    @builtin(position) clip_position: vec4<f32>,
    @location(0) normal: vec3<f32>,
    @location(1) color: vec3<f32>,
    @location(2) world_position: vec3<f32>,
};

@vertex
fn vs_main(input: VertexInput) -> VertexOutput {
    var out: VertexOutput;
    out.clip_position = camera.view_proj * vec4<f32>(input.position, 1.0);
    out.normal = input.normal;
    out.color = input.color;
    out.world_position = input.position;
    return out;
}

fn hash21(p: vec2<f32>) -> f32 {
    let h = dot(p, vec2<f32>(127.1, 311.7));
    return fract(h * 0.1031) * fract(h * 0.1031 + 0.17);
}

fn value_noise(p: vec2<f32>) -> f32 {
    let cell = floor(p);
    let local = fract(p);
    let blend = local * local * (vec2<f32>(3.0) - 2.0 * local);
    let a = hash21(cell);
    let b = hash21(cell + vec2<f32>(1.0, 0.0));
    let c = hash21(cell + vec2<f32>(0.0, 1.0));
    let d = hash21(cell + vec2<f32>(1.0, 1.0));
    return mix(mix(a, b, blend.x), mix(c, d, blend.x), blend.y);
}

@fragment
fn fs_main(input: VertexOutput) -> @location(0) vec4<f32> {
    let pos = input.world_position;
    let n = normalize(input.normal);
    let sun_dir = normalize(camera.sun_exposure.xyz);
    let exposure = camera.sun_exposure.w;
    let height = pos.y;
    let slope = 1.0 - clamp(n.y, 0.0, 1.0);

    // 线性空间地表反照率（按芬兰北卡累利阿真实 DEM 高程分带标定，非观测地类）
    let n_low = value_noise(pos.xz * 0.0008);
    let n_mid = value_noise(pos.xz * 0.005);
    let jitter = (n_low - 0.5) * 6.0;

    let lake_water = vec3<f32>(0.055, 0.095, 0.135);
    let wetland    = vec3<f32>(0.135, 0.170, 0.110);
    let forest     = vec3<f32>(0.115, 0.185, 0.095);
    let upland     = vec3<f32>(0.215, 0.245, 0.140);
    let rock       = vec3<f32>(0.280, 0.275, 0.255);

    var albedo = mix(wetland, forest, smoothstep(82.0 + jitter, 102.0 + jitter, height));
    albedo = mix(albedo, upland, smoothstep(112.0 + jitter, 145.0 + jitter, height));
    albedo = mix(albedo, rock, smoothstep(0.004, 0.025, slope) * smoothstep(108.0, 138.0, height));
    albedo *= 0.88 + 0.24 * n_mid;

    // 低于湖面参考高程（79.3m）表现湖面线性色
    let is_water = 1.0 - smoothstep(79.0, 80.5, height);
    albedo = mix(albedo, lake_water, is_water * 0.88);

    // 调试模式叠加 LOD 色带（验证多层级四叉树与无缝拼接）
    if (camera.camera_position.w > 0.5) {
        albedo = mix(albedo, input.color, 0.58);
    }

    // 线性空间太阳直射 + 半球天光
    let ndl = max(dot(n, sun_dir), 0.0);
    let sun_col = vec3<f32>(1.00, 0.94, 0.84) * 1.15;
    let sky_amb = vec3<f32>(0.34, 0.44, 0.58) * 0.55;
    let gnd_amb = vec3<f32>(0.16, 0.15, 0.12) * 0.55;
    let ambient = mix(gnd_amb, sky_amb, 0.5 + 0.5 * n.y);
    var lit = albedo * (ambient + sun_col * ndl) * exposure;

    // 线性空间距离大气透视雾（适配高空远距视距）
    let dist = length(pos - camera.camera_position.xyz);
    let fog_t = 1.0 - exp(-dist * 0.000020);
    let fog_col = vec3<f32>(0.48, 0.58, 0.68);
    lit = mix(lit, fog_col, clamp(fog_t, 0.0, 0.85));

    // Reinhard 线性色调映射（保留输出为线性，交由 sRGB 纹理或写出端编码）
    let mapped = lit / (vec3<f32>(1.0) + lit);
    return vec4<f32>(mapped, 1.0);
}
