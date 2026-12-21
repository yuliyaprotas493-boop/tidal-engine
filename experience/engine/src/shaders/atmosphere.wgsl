// atmosphere.wgsl — 通用受光道具（谷仓、白桦、观测点、雁群、3104 回放标记/连线）。
//
// 视觉参数，非实测。颜色为显示参考的近似线性调参值，不做 sRGB 传输函数与色调映射。
// 光照合成：半球环境光 + 太阳直射 + 低幅低频微噪声 + 极小 fresnel rim；
// 后期顺序：光照 → 高度雾合成 → × exposure → clamp [0,1]（契约 §3）。
// 3104 回放几何非自发光：暖色顶点色走正常受光，可带极轻 rim。

struct CameraUniform {
    view_proj: mat4x4<f32>,     // 64 B
    sun_exposure: vec4<f32>,    // xyz: 指向太阳的单位向量（世界空间）; w: 曝光倍率
    camera_position: vec4<f32>, // xyz: 相机世界位置（米）; w: 保留 0.0
};
struct SceneUniform {
    time_params: vec4<f32>,     // x: 时间（秒）; y: 水面世界高程 y（=79.30）; z: 水流速度（视觉，m/s）; w: 风力强度（视觉 0..1）
    flow_dir: vec4<f32>,        // xy: 世界 XZ 水流单位方向（视觉）; zw: 世界 XZ 风向单位向量（视觉）
    extra: vec4<f32>,           // 保留（0）
    reserved: vec4<f32>,        // 保留（0）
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

// ---- 统一常量（视觉参数，非实测；与契约 §3 逐字一致）----
const FOG_COLOR: vec3<f32> = vec3<f32>(0.58, 0.66, 0.72);
const FOG_BASE_M: f32 = 79.30;
const FOG_FALLOFF_PER_M: f32 = 0.010;
const FOG_DENSITY_PER_M: f32 = 0.00010;
const SUN_COLOR: vec3<f32> = vec3<f32>(1.00, 0.94, 0.84);
const SUN_INTENSITY: f32 = 0.85;
const AMBIENT_SKY: vec3<f32> = vec3<f32>(0.42, 0.52, 0.66) * 0.60;
const AMBIENT_GROUND: vec3<f32> = vec3<f32>(0.18, 0.16, 0.13) * 0.60;
const RIM_STRENGTH: f32 = 0.04;
const GRAIN_AMPLITUDE: f32 = 0.08;
const NOISE_FREQ_PER_M: f32 = 0.12;

// 低层雾密度权重：低处趋 1、高处趋 0；这是密度权重，绝不是透过率（契约 §3）。
fn height_fog_density(world_pos: vec3<f32>, fog_base: f32, fog_falloff: f32) -> f32 {
    let h = max(world_pos.y - fog_base, 0.0);
    return exp(-fog_falloff * h);
}

// 半球环境光：法线朝上偏天空色，朝下偏地面色。
fn hemisphere_ambient(n: vec3<f32>, sky: vec3<f32>, ground: vec3<f32>) -> vec3<f32> {
    let t = 0.5 + 0.5 * n.y;
    return mix(ground, sky, t);
}

// 极小 fresnel 轮廓因子（Schlick 三次方）。
fn fresnel_rim(n: vec3<f32>, view_dir: vec3<f32>, strength: f32) -> f32 {
    let f = pow(1.0 - max(dot(n, view_dir), 0.0), 3.0);
    return f * strength;
}

// 自写 2D 哈希（value noise 栅格角点）。
fn hash21(p: vec2<f32>) -> f32 {
    let q = fract(p * vec2<f32>(123.34, 345.45));
    let r = q + dot(q, q + vec2<f32>(34.56, 34.56));
    return fract(r.x * r.y);
}

// 单 octave 低频 value noise，输出 [0,1]。
fn value_noise(p: vec2<f32>) -> f32 {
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
    output.clip_position = camera.view_proj * vec4<f32>(input.position, 1.0);
    output.normal = input.normal;
    output.color = input.color;
    output.world_position = input.position;
    return output;
}

@fragment
fn fs_main(input: VertexOutput) -> @location(0) vec4<f32> {
    let n = normalize(input.normal);
    let wp = input.world_position;
    let cam_pos = camera.camera_position.xyz;
    // 视线方向：片元 → 相机（用于法线/视角夹角）。
    let view_dir = normalize(cam_pos - wp);
    let sun_dir = normalize(camera.sun_exposure.xyz);
    let exposure = max(camera.sun_exposure.w, 0.0);

    let ndotl = max(dot(n, sun_dir), 0.0);
    let hemi = hemisphere_ambient(n, AMBIENT_SKY, AMBIENT_GROUND);
    let direct = SUN_COLOR * ndotl * SUN_INTENSITY;

    // 低幅低频程序化微噪声：世界坐标驱动，幅度 ≤8%，单 octave，避免远景闪烁。
    let grain = 1.0 - GRAIN_AMPLITUDE + GRAIN_AMPLITUDE * value_noise(wp.xz * NOISE_FREQ_PER_M);
    // albedo = 顶点色（已含烘焙 AO 与分区色）。
    let albedo = input.color * grain;

    // 极小轮廓光：乘 (0.3 + 0.7*ndotl)，背光面不形成发光边。
    let rim_factor = fresnel_rim(n, view_dir, RIM_STRENGTH) * (0.3 + 0.7 * ndotl);
    let lit = albedo * (hemi + direct) + SUN_COLOR * rim_factor;

    // 解析高度雾：距离 × 密度 × 低层雾密度权重。
    let dist = length(wp - cam_pos);
    let fog_weight = height_fog_density(wp, FOG_BASE_M, FOG_FALLOFF_PER_M);
    let fog_amount = clamp(1.0 - exp(-dist * FOG_DENSITY_PER_M * fog_weight), 0.0, 1.0);
    let fogged = mix(FOG_COLOR, lit, 1.0 - fog_amount);

    let color = clamp(fogged * exposure, vec3<f32>(0.0), vec3<f32>(1.0));
    return vec4<f32>(color, 1.0);
}
