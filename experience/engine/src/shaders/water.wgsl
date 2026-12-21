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
    time_params: vec4<f32>,
    flow_dir: vec4<f32>,
    sun_color_intensity: vec4<f32>,
    ambient_occlusion: vec4<f32>,
    fog_color_density: vec4<f32>,
    fog_params: vec4<f32>,
    light_view_proj: mat4x4<f32>,
};

@group(0) @binding(0) var<uniform> camera: CameraUniform;
@group(0) @binding(1) var<uniform> scene: SceneUniform;

@group(1) @binding(0) var shadow_map: texture_depth_2d;
@group(1) @binding(1) var shadow_sampler: sampler_comparison;
// 2048 sun shadow map, PCF 3x3. Returns 1 = lit, 0 = shadowed.
fn shadow_factor(wp: vec3<f32>) -> f32 {
    if (scene.ambient_occlusion.w < 0.5) { return 1.0; }
    let clip = scene.light_view_proj * vec4<f32>(wp, 1.0);
    if (clip.w <= 0.0) { return 1.0; }
    let ndc = clip.xyz / clip.w;
    let uv = vec2<f32>(ndc.x * 0.5 + 0.5, 0.5 - ndc.y * 0.5);
    if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0 || ndc.z < 0.0 || ndc.z > 1.0) {
        return 1.0;
    }
    let texel = 1.0 / 2048.0;
    let bias = 0.0012;
    var sum = 0.0;
    for (var dy = -1; dy <= 1; dy++) {
        for (var dx = -1; dx <= 1; dx++) {
            sum += textureSampleCompareLevel(shadow_map, shadow_sampler,
                uv + vec2<f32>(f32(dx) * texel, f32(dy) * texel), ndc.z - bias);
        }
    }
    return sum / 9.0;
}
// Ground-contact occlusion from aux = height above ground (metres):
// 0..0.5 m darkens 45% -> 0. Disabled together with shadows (G key).
fn contact_ao(aux: f32) -> f32 {
    if (scene.ambient_occlusion.w < 0.5) { return 1.0; }
    return mix(0.55, 1.0, smoothstep(0.0, 0.5, aux));
}

// ---- Linear pipeline helpers (item 1: sun/ambient/fog from SceneUniform) ----
fn srgb_to_linear(c: vec3<f32>) -> vec3<f32> {
    let v = clamp(c, vec3<f32>(0.0), vec3<f32>(1.0));
    let lo = v / 12.92;
    let hi = pow((v + 0.055) / 1.055, vec3<f32>(2.4));
    return mix(lo, hi, step(vec3<f32>(0.04045), v));
}
fn linear_to_srgb(c: vec3<f32>) -> vec3<f32> {
    let v = max(c, vec3<f32>(0.0));
    let lo = v * 12.92;
    let hi = 1.055 * pow(v, vec3<f32>(1.0 / 2.4)) - 0.055;
    return mix(lo, hi, step(vec3<f32>(0.0031308), v));
}
fn aces(x: vec3<f32>) -> vec3<f32> {
    let v = max(x, vec3<f32>(0.0));
    return clamp(v * (2.51 * v + 0.03) / (v * (2.43 * v + 0.59) + 0.14), vec3<f32>(0.0), vec3<f32>(1.0));
}
// Exposure -> ACES -> sRGB encode (shader-side only for non-sRGB surfaces).
fn output_color(linear: vec3<f32>) -> vec4<f32> {
    var c = aces(linear * max(camera.sun_exposure.w, 0.0));
    if (scene.fog_params.w > 0.5) { c = linear_to_srgb(c); }
    return vec4<f32>(c, 1.0);
}
fn output_color_alpha(linear: vec3<f32>, a: f32) -> vec4<f32> {
    var c = aces(linear * max(camera.sun_exposure.w, 0.0));
    if (scene.fog_params.w > 0.5) { c = linear_to_srgb(c); }
    return vec4<f32>(c, a);
}
fn hemisphere_ambient(n: vec3<f32>) -> vec3<f32> {
    let sky = scene.ambient_occlusion.rgb;
    let ground = sky * vec3<f32>(0.55, 0.50, 0.42);
    return mix(ground, sky, 0.5 + 0.5 * n.y);
}
fn sun_direct(ndotl: f32) -> vec3<f32> {
    return scene.sun_color_intensity.rgb * ndotl * scene.sun_color_intensity.w;
}
fn apply_fog(color: vec3<f32>, wp: vec3<f32>) -> vec3<f32> {
    let dist = length(wp - camera.camera_position.xyz);
    let h = max(wp.y - scene.fog_params.z, 0.0);
    let weight = exp(-scene.fog_params.y * h);
    let amount = clamp(1.0 - exp(-max(dist - scene.fog_params.x, 0.0) * scene.fog_color_density.w * weight), 0.0, 1.0);
    return mix(scene.fog_color_density.rgb, color, 1.0 - amount);
}

struct VertexInput {
    @location(0) position: vec3<f32>,
    @location(1) normal: vec3<f32>,
    @location(2) color: vec3<f32>,
    @location(3) aux: f32,
};

struct VertexOutput {
    @builtin(position) clip_position: vec4<f32>,
    @location(0) normal: vec3<f32>,
    @location(1) color: vec3<f32>,
    @location(2) world_position: vec3<f32>,
    @location(3) aux: f32,
};

// ---- 统一光照 / 雾语义常量（契约 §3，逐字一致；视觉参数） ----

// 水色（视觉调参）：浅水 → 深水
const SHALLOW_COLOR: vec3<f32> = vec3<f32>(0.16, 0.28, 0.27); // sRGB authored, converted below
const DEEP_COLOR: vec3<f32> = vec3<f32>(0.04, 0.11, 0.14);
// 程序化天空近似：地平线接近 FOG_COLOR，天顶色取契约 §4 sky.wgsl 取值
const SKY_ZENITH: vec3<f32> = vec3<f32>(0.22, 0.38, 0.56);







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
    output.aux = input.aux;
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

    let hemi = hemisphere_ambient(n);
    let ndotl = max(dot(n, sun_dir), 0.0);
    let base_lit = srgb_to_linear(base_color) * (hemi + sun_direct(ndotl) * shadow_factor(wp));
    let refl_dir = reflect(-view_dir, n);
    let elev = clamp(refl_dir.y, 0.0, 1.0);
    let sky_refl = mix(scene.fog_color_density.rgb, srgb_to_linear(SKY_ZENITH), pow(elev, 0.55));
    let cos_theta = max(dot(n, view_dir), 0.0);
    let fresnel = clamp(0.02 + (1.0 - 0.02) * pow(1.0 - cos_theta, 5.0), 0.0, 1.0);
    var water_color = mix(base_lit, sky_refl, fresnel);
    let refl_sun = reflect(-sun_dir, n);
    let glint = pow(max(dot(refl_sun, view_dir), 0.0), 90.0);
    water_color += scene.sun_color_intensity.rgb * glint * 0.35 * scene.sun_color_intensity.w;
    water_color = apply_fog(water_color, wp);
    return output_color(water_color);
}
