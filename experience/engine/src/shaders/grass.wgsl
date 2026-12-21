// grass.wgsl —— 草丛着色（Tidal Engine 3A 优化，W3）
//
// 接口契约：experience/docs/00-contract.md §2.2–§4、§3。
// 所有风强、风摆幅度/频率、噪声频率、颜色等一律为「视觉参数，非实测」。
//
// 语义要点：
//   - VS 风摆只做 XZ 位移，不抬升（y 不变）；
//   - 叶尖权重 tip = smoothstep(0.26, 0.48, color.g)
//     （草基部 g≈0.22 暗、叶尖 g≈0.56 亮，契约 §2.1；本假设保持不变）；
//   - 双面可见（cull_mode None）：背面只做轻微压暗，不翻转法线、不加 alpha；
//   - 风向 = normalize(vec2(scene.flow_dir.z, scene.flow_dir.w))；
//   - 相位由世界坐标稳定生成（非每帧随机）：相邻草不同相但相位可复现，
//     另叠加一个全局阵风相位；风强 w=0 时完全静止（低配降级档）；
//   - FS：基色 / 低频微噪声 + 统一半球环境光 + SUN_COLOR×ndotl×0.85
//     + 统一高度雾 + 曝光 + clamp[0,1]；草 rim 为 0；
//   - 双面可见由集成者设 cull_mode None。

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

// 风摆参数（视觉参数，非实测）
const SWAY_AMP_M: f32 = 0.14;     // 风满强时叶尖最大 XZ 摆幅（米，档 0.10–0.18）
const GUST_FREQ: f32 = 1.6;       // 全局阵风频率（rad/s，视觉）
const SPATIAL_FREQ: vec2<f32> = vec2<f32>(0.21, 0.17);
const SPATIAL_FINE: vec2<f32> = vec2<f32>(0.03, 0.05);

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

// ---- 低频格点噪声（基色微扰，幅度小，避免远景高频闪烁） ----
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
    let wind_strength = scene.time_params.w;

    let tip = smoothstep(0.26, 0.48, input.color.g);
    var pos = input.position;

    // 风强为 0（或接近 0）时完全静止；风摆只弯不抬，y 不变。
    if (wind_strength > 0.0001) {
        let raw_wind = vec2<f32>(scene.flow_dir.z, scene.flow_dir.w);
        let wind_len = max(length(raw_wind), 0.0001);
        let wind_dir = raw_wind / wind_len;
        let wind_perp = vec2<f32>(-wind_dir.y, wind_dir.x);

        // 相位由世界坐标稳定生成：空间基相 + 低幅空间细调，
        // 相邻草不同相，但同一位置每帧可复现、不随时间随机跳变。
        let spatial = dot(pos.xz, SPATIAL_FREQ)
            + 0.6 * sin(dot(pos.xz, SPATIAL_FINE));
        let gust = scene.time_params.x * GUST_FREQ;

        let sway = sin(gust + spatial) * 0.75
            + sin(gust * 1.37 + spatial * 1.6) * 0.25;
        let side = sin(gust * 0.8 + spatial) * 0.30;

        let amp = wind_strength * SWAY_AMP_M * tip;
        let disp = wind_dir * (sway * amp) + wind_perp * (side * amp);

        pos.x += disp.x;
        pos.z += disp.y;
    }

    output.clip_position = camera.view_proj * vec4<f32>(pos, 1.0);
    output.normal = input.normal;
    output.color = input.color;
    output.world_position = pos;
    return output;
}

@fragment
fn fs_main(input: VertexOutput) -> @location(0) vec4<f32> {
    let wp = input.world_position;
    let sun_dir = normalize(camera.sun_exposure.xyz);

    // 法线：使用给定法线；若缺失则默认朝上 [0,1,0]。
    let n0 = input.normal;
    var n = vec3<f32>(0.0, 1.0, 0.0);
    if (length(n0) > 0.0001) {
        n = normalize(n0);
    }

    // 基色 / 低频微噪声：幅度小（0.92–1.08），频率按米标定，避免远景高频闪烁。
    let nz = noise2(wp.xz * 0.35 + vec2<f32>(0.0, scene.time_params.x * 0.05));
    let albedo = input.color * (0.92 + 0.16 * nz);

    // 统一光照：半球环境光 + 太阳直射；草不加 rim。
    let hemi = hemisphere_ambient(
        n,
        vec3<f32>(0.42, 0.52, 0.66) * 0.60,
        vec3<f32>(0.18, 0.16, 0.13) * 0.60
    );
    let ndotl = max(dot(n, sun_dir), 0.0);
    // 双面可见：背面（视线与法线夹角为负）轻微压暗 0.86，正面接近 1.0（视觉参数）。
    let view_dir = normalize(wp - camera.camera_position.xyz);
    let facing = dot(n, view_dir);
    let back_shade = mix(0.86, 1.0, smoothstep(-0.25, 0.15, facing));
    var lit = albedo * (hemi + SUN_COLOR * ndotl * 0.85) * back_shade;

    // 统一高度雾 → 曝光 → clamp[0,1]
    lit = apply_height_fog(lit, wp, camera.camera_position.xyz);
    let exposure = max(camera.sun_exposure.w, 0.0);
    lit = clamp(lit * exposure, vec3<f32>(0.0), vec3<f32>(1.0));

    return vec4<f32>(lit, 1.0);
}
