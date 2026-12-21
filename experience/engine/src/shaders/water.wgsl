// water.wgsl —— 水平湖面着色（Tidal Engine 3A 优化，W3）
//
// 接口契约：experience/docs/00-contract.md §2.2–§4、§3。
// 所有材质阈值、波速/幅度、颜色、Fresnel、粗糙度、风强、噪声频率等
// 一律为「视觉参数，非实测」。
//
// 语义要点：
//   - 湖面网格为世界坐标水平面 y = scene.time_params.y（=79.30 m），
//     顶点即世界坐标，不乘模型矩阵；
//   - input.color.r = depth01（0 岸边 → 1 最深，由集成者按真 DEM 计算）；
//   - 波纹只扰动法线，不做顶点位移；默认 2 层波纹，低配可降为 1 层；
//   - Schlick fresnel（F0≈0.02）混合程序化天空近似色，不做真实反射贴图；
//   - 统一半球环境光 + SUN_COLOR×ndotl×0.85 + 统一高度雾 + 曝光 + clamp[0,1]。

struct CameraUniform {
    view_proj: mat4x4<f32>,      // 64 B
    sun_exposure: vec4<f32>,     // xyz: 指向太阳的单位向量（世界空间）; w: 曝光倍率
    camera_position: vec4<f32>,  // xyz: 相机世界位置（米）; w: 保留 0.0
};

struct SceneUniform {
    time_params: vec4<f32>,      // x: 时间（秒）; y: 水面世界高程 y（=79.30）; z: 水流速度（视觉，m/s）; w: 风力强度（视觉 0..1）
    flow_dir: vec4<f32>,         // xy: 世界 XZ 水流单位方向（视觉，取自 DEM 最陡下降方向）; zw: 世界 XZ 风向单位向量（视觉）
    extra: vec4<f32>,           // 保留（0）
    reserved: vec4<f32>,         // 保留（0）
};

@group(0) @binding(0) var<uniform> camera: CameraUniform;
@group(0) @binding(1) var<uniform> scene: SceneUniform;

struct VertexInput {
    @location(0) position: vec3<f32>,
    @location(1) normal: vec3<f32>,
    @location(2) color: vec3<f32>,
};

struct VertexOutput {
    @builtin(position) clip_position: vec4<f32>,
    @location(0) normal: vec3<f32>,
    @location(1) color: vec3<f32>,
    @location(2) world_position: vec3<f32>,
};

// ---- 统一光照 / 雾语义常量（契约 §3，逐字一致；视觉参数） ----
const FOG_COLOR: vec3<f32> = vec3<f32>(0.58, 0.66, 0.72);
const FOG_BASE_M: f32 = 79.30;
const FOG_FALLOFF_PER_M: f32 = 0.010;
const FOG_DENSITY_PER_M: f32 = 0.00010;
const SUN_COLOR: vec3<f32> = vec3<f32>(1.00, 0.94, 0.84);

// 水色（视觉调参）：浅水 → 深水
const SHALLOW_COLOR: vec3<f32> = vec3<f32>(0.16, 0.28, 0.27);
const DEEP_COLOR: vec3<f32> = vec3<f32>(0.04, 0.11, 0.14);
// 程序化天空近似：地平线接近 FOG_COLOR，天顶色取契约 §4 sky.wgsl 取值
const SKY_ZENITH: vec3<f32> = vec3<f32>(0.22, 0.38, 0.56);

fn height_fog_density(world_pos: vec3<f32>, fog_base: f32, fog_falloff: f32) -> f32 {
    let h = max(world_pos.y - fog_base, 0.0);
    return exp(-fog_falloff * h);
}

fn hemisphere_ambient(n: vec3<f32>, sky: vec3<f32>, ground: vec3<f32>) -> vec3<f32> {
    let t = 0.5 + 0.5 * n.y;
    return mix(ground, sky, t);
}

fn apply_height_fog(color: vec3<f32>, world_pos: vec3<f32>, cam_pos: vec3<f32>) -> vec3<f32> {
    let dist = length(world_pos - cam_pos);
    let fog_w = height_fog_density(world_pos, FOG_BASE_M, FOG_FALLOFF_PER_M);
    let fog_amount = clamp(1.0 - exp(-dist * FOG_DENSITY_PER_M * fog_w), 0.0, 1.0);
    return mix(FOG_COLOR, color, 1.0 - fog_amount);
}

// ---- 格点噪声（低频，仅用于波纹相位的空间扰动；避免远景高频闪烁） ----
fn hash21(p: vec2<f32>) -> f32 {
    let q = fract(p * vec2<f32>(123.34, 345.45));
    let r = q + dot(q, q + vec2<f32>(34.56, 78.62));
    return fract(r.x * r.y);
}

fn noise2(p: vec2<f32>) -> f32 {
    let i = floor(p);
    let f = fract(p);
    let u = f * f * (vec2<f32>(3.0) - 2.0 * f);
    let a = hash21(i);
    let b = hash21(i + vec2<f32>(1.0, 0.0));
    let c = hash21(i + vec2<f32>(0.0, 1.0));
    let d = hash21(i + vec2<f32>(1.0, 1.0));
    return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

@vertex
fn vs_main(input: VertexInput) -> VertexOutput {
    var output: VertexOutput;
    // 湖面为水平网格：顶点不做位移，直接透传世界坐标。
    output.clip_position = camera.view_proj * vec4<f32>(input.position, 1.0);
    output.normal = input.normal;
    output.color = input.color;
    output.world_position = input.position;
    return output;
}

@fragment
fn fs_main(input: VertexOutput) -> @location(0) vec4<f32> {
    let wp = input.world_position;
    let sun_dir = normalize(camera.sun_exposure.xyz);
    let view_dir = normalize(camera.camera_position.xyz - wp);

    // depth01：0 岸边 → 1 最深（集成者按真 DEM 双线性高程计算）
    let depth = clamp(input.color.r, 0.0, 1.0);

    // 流向 / 波速（视觉参数）：沿 flow_dir.xy 以 time_params.x * time_params.z 移动
    let t = scene.time_params.x;
    let speed = scene.time_params.z;
    var flow = vec2<f32>(scene.flow_dir.x, scene.flow_dir.y);
    let flow_len = max(length(flow), 0.0001);
    flow = flow / flow_len;
    let flow_p = vec2<f32>(-flow.y, flow.x);

    // 低频格点噪声，仅扰动相位，幅度低，避免满屏高频闪烁
    let nz = noise2(wp.xz * 0.22 + vec2<f32>(t * 0.15, -t * 0.10));

    // 层 A：长波长涌浪（主频低，波幅为法线切向斜率，视觉参数）
    let freq_a = 0.050; // 周 / 米（视觉参数，波长约 20 m）
    let phase_a = dot(wp.xz, flow) * freq_a * 6.28318 - t * speed * freq_a * 6.28318 + nz * 1.5;
    let sw_a = cos(phase_a);
    let sw_a_cross = sin(phase_a * 1.7 + 0.6);
    let amp_a = 0.085;

    // 层 B：细碎波纹（低配降级档可整体去掉这一层；仅正弦，成本低）
    let freq_b = 0.160; // 周 / 米（视觉参数）
    let phase_b = dot(wp.xz, flow) * freq_b * 6.28318 - t * speed * freq_b * 6.28318 * 1.3;
    let sw_b = sin(phase_b) * (nz - 0.5);
    let amp_b = 0.030;

    // 法线扰动：只改法线，不位移顶点
    let slope = flow * (sw_a * amp_a + sw_b * amp_b)
        + flow_p * (sw_a_cross * amp_a * 0.5 + sw_b * amp_b * 0.6);
    let n = normalize(vec3<f32>(-slope.x, 1.0, -slope.y));

    // 水色：浅水 → 深水，岸线过渡柔和
    let base_color = mix(SHALLOW_COLOR, DEEP_COLOR, smoothstep(0.0, 1.0, depth));

    // 统一光照：半球环境光 + 太阳直射
    let hemi = hemisphere_ambient(
        n,
        vec3<f32>(0.42, 0.52, 0.66) * 0.60,
        vec3<f32>(0.18, 0.16, 0.13) * 0.60
    );
    let ndotl = max(dot(n, sun_dir), 0.0);
    let base_lit = base_color * (hemi + SUN_COLOR * ndotl * 0.85);

    // 程序化天空近似反射：用法线反射方向估算天顶/地平线混合
    let refl_dir = reflect(-view_dir, n);
    let elev = clamp(refl_dir.y, 0.0, 1.0);
    let sky_refl = mix(FOG_COLOR, SKY_ZENITH, pow(elev, 0.55));

    // Schlick fresnel，F0≈0.02（视觉参数）
    let cos_theta = max(dot(n, view_dir), 0.0);
    let fresnel = clamp(0.02 + (1.0 - 0.02) * pow(1.0 - cos_theta, 5.0), 0.0, 1.0);

    var water_color = mix(base_lit, sky_refl, fresnel);

    // 克制的太阳高光（视觉参数：粗糙度相关幂次 90，强度 0.4）
    let refl_sun = reflect(-sun_dir, n);
    let glint = pow(max(dot(refl_sun, view_dir), 0.0), 90.0);
    water_color += SUN_COLOR * glint * 0.4;

    // 统一高度雾 → 曝光 → clamp[0,1]
    water_color = apply_height_fog(water_color, wp, camera.camera_position.xyz);
    let exposure = max(camera.sun_exposure.w, 0.0);
    water_color = clamp(water_color * exposure, vec3<f32>(0.0), vec3<f32>(1.0));

    return vec4<f32>(water_color, 1.0);
}
