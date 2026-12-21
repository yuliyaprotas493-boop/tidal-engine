// sky.wgsl — 世界坐标天空穹顶：阴天层积云团块（cloud deck）+ 蓝天底色 + 柔和太阳光晕。
//
// 视觉参数，非实测。颜色为显示参考的近似线性调参值，不做 sRGB 传输函数与色调映射。
// 穹顶几何：半径 14000 m、顶高 4500 m（世界坐标，以原点为中心），由集成者构建；
// 本 shader 只消费片元世界坐标，不乘模型矩阵。
// 后期顺序：渐变/云量/光晕合成 → × exposure → clamp [0,1]；天空不加距离雾（契约 §3）。
//
// 层积云造型（对照 references/01-Finland.png）：
//   - 暗蓝灰云底（大块厚重，朝地平线压扁汇成灰白云带）；
//   - 受光白亮云顶/云缘（朝太阳侧与云块上缘发亮）；
//   - 云隙露蓝天（左上 / 右上开口）；
//   - 阴天柔光，无明显日盘，光晕宁弱勿强。
// 噪声：手写 2D value noise + 4 八度域扭曲 fbm；3 次 fbm 采样（warp / cover / lit），
// 无导数函数、无动态数组、循环上界为常数；time=0 时静态可复现。

struct CameraUniform {
    view_proj: mat4x4<f32>,     // 64 B
    sun_exposure: vec4<f32>,    // xyz: 指向太阳的单位向量（世界空间）; w: 曝光倍率
    camera_position: vec4<f32>, // xyz: 相机世界位置（米）; w: 保留 0.0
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

// ---- 统一常量（视觉参数，非实测）----
// FOG_COLOR 为契约 §3 红线值，不得改动；SUN_COLOR 与契约 §3 一致。

// ---- 天空 / 云层配色（视觉参数，非实测；阴天层积云观感调参）----
// 蓝天底色：地平线浅灰蓝 → 天顶蓝灰。
const HORIZON_SKY: vec3<f32> = vec3<f32>(0.62, 0.70, 0.76);
const ZENITH_SKY: vec3<f32> = vec3<f32>(0.30, 0.44, 0.62);
// 云体：云底暗蓝灰（最低亮度 ≥ 0.18，不压成纯黑）→ 受光云顶/云缘白亮。
const CLOUD_BELLY: vec3<f32> = vec3<f32>(0.32, 0.36, 0.45);
const CLOUD_BELLY_DARK: vec3<f32> = vec3<f32>(0.24, 0.28, 0.36);
const CLOUD_LIT: vec3<f32> = vec3<f32>(0.90, 0.92, 0.94);
const CLOUD_LIT_TOP: vec3<f32> = vec3<f32>(0.98, 0.98, 0.97);

// ---- 噪声参数（视觉参数，非实测）----
const CLOUD_NOISE_FREQ: f32 = 0.22;     // 云块方向投影坐标频率（云块尺度旋钮，调低=团块更大）
const CLOUD_WARP: f32 = 0.90;           // 域扭曲幅度（调低=减少拉丝/破碎）
const CLOUD_DRIFT_SPEED: f32 = 0.004;   // 慢漂移速度（坐标单位 / 秒；time=0 静止）
const FBM_OCTAVES: i32 = 4;             // fbm 八度（常数上界）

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

// 4 八度 fbm，输出约 [0, 0.9375]。
fn fbm4(p: vec2<f32>) -> f32 {
    var acc: f32 = 0.0;
    var amp: f32 = 0.5;
    var q: vec2<f32> = p;
    for (var i: i32 = 0; i < FBM_OCTAVES; i++) {
        acc += amp * value_noise(q);
        q = q * 2.03 + vec2<f32>(11.3, 7.7);
        amp *= 0.5;
    }
    return acc;
}

@vertex
fn vs_main(input: VertexInput) -> VertexOutput {
    var output: VertexOutput;
    output.clip_position = camera.view_proj * vec4<f32>(input.position, 1.0);
    output.normal = input.normal;
    output.color = input.color;
    output.world_position = input.position;
    output.aux = input.aux;
    return output;
}

@fragment
fn fs_main(input: VertexOutput) -> @location(0) vec4<f32> {
    let cam_pos = camera.camera_position.xyz;
    // 视线方向：view_dir = normalize(world_position − camera.camera_position.xyz)（契约 §4）。
    let view_dir = normalize(input.world_position - cam_pos);
    let sun_dir = normalize(camera.sun_exposure.xyz);
    let exposure = max(camera.sun_exposure.w, 0.0);

    // 仰角：地平线 0 → 天顶 1；视线低于地平线（若可见）直接用雾色。
    let elev = clamp(view_dir.y, 0.0, 1.0);

    // 蓝天底色渐变：地平线 HORIZON_SKY → 天顶 ZENITH_SKY。
    let sky_grad = mix(HORIZON_SKY, ZENITH_SKY, pow(elev, 0.55));

    // ---- 云层投影坐标 ----
    // 把视线投到虚拟云层平面（高度约 2000 m 量级，视觉参数），用方向比形式避免
    // 近地平线坐标爆炸；近地平线处坐标随透视压扁，云自然汇成地平雾带。
    let inv = 1.0 / max(view_dir.y, 0.10);
    let base_p = vec2<f32>(view_dir.x, view_dir.z) * inv * CLOUD_NOISE_FREQ;
    // 极慢漂移：time=0 时静态可复现；偏移沿主漂移方向。
    let drift = scene.time_params.x * CLOUD_DRIFT_SPEED;
    let p = base_p + vec2<f32>(drift, drift * 0.35);

    // 域扭曲：warp 场把基础坐标搅成不规则团块。
    let warp = fbm4(p * 0.70 + vec2<f32>(3.1, 8.4));
    let warped = p + vec2<f32>(warp - 0.5) * CLOUD_WARP;

    // 云量场：cover 高 = 厚云体，低 = 透光云隙。整体覆盖约 55–62%。
    let cover = fbm4(warped) + 0.1 * (value_noise(warped * 18.0) - 0.5);
    let cover_n = clamp(cover / 0.9375, 0.0, 1.0);

    // 云量分区：左上 / 右上（方位角两侧）留出蓝隙。
    // az=0 朝 −Z（相机初始朝向）；|az| 大 = 画面左右两侧。
    // 可见天区绝对仰角偏低（pitch −13.65°，顶边 ≈ +0.12 rad），仰角门槛放低。
    let az = atan2(view_dir.x, -view_dir.z);
    let side_open = smoothstep(0.25, 0.70, abs(az)) * smoothstep(0.03, 0.18, elev);
    var dens = smoothstep(0.42, 0.60, cover_n);
    dens = dens * (1.0 - 0.85 * side_open);

    var col = srgb_to_linear(sky_grad);
    if (dens > 0.0) {
        // 太阳在云层平面上的投影方向（用于受光面 / 背光面伪高度采样）。
        let sun_xz = vec2<f32>(sun_dir.x, sun_dir.z);
        let sun_len = max(length(sun_xz), 0.001);
        let sun_dir_xz = sun_xz / sun_len;
        // 朝太阳方向偏移采样：lit 高于 cover 即受光云顶/云缘，反之云底。
        // 明暗过渡用较陡的 smoothstep，形成块面感而非均匀渐变。
        let lit = fbm4(warped + sun_dir_xz * 0.16);
        let shade_raw = 0.5 + (lit - cover) * 3.0;
        let shade = smoothstep(0.25, 0.65, shade_raw);

        // ---- 云体明暗 ----
        let sun_facing = pow(max(dot(view_dir, sun_dir), 0.0), 1.5);
        // 暗云底 → 受光面；厚重核心再压暗一档（不低于 CLOUD_BELLY_DARK）。
        var cloud_col = mix(CLOUD_BELLY, CLOUD_LIT, shade);
        let core = smoothstep(0.55, 0.90, cover_n);
        cloud_col = mix(cloud_col, CLOUD_BELLY_DARK, core * 0.50);
        // 朝太阳侧与云顶上缘提亮成白亮云缘。
        let top_lit = pow(shade, 2.0) * (0.45 + 0.55 * sun_facing);
        cloud_col = mix(cloud_col, CLOUD_LIT_TOP, top_lit);

        // 合成：云体覆盖蓝天。
        col = mix(col, srgb_to_linear(cloud_col), dens);
    }

    // 地平线层带：仰角越低，云层在透视上压扁并汇入雾色，与地形 / 道具雾无缝；
    // 中上天区保留更多云体 / 蓝天本色，避免被雾色洗成均匀灰白。
    let haze = pow(1.0 - elev, 3.5);
    col = mix(col, scene.fog_color_density.rgb, haze * 0.55);

    // 低于地平线的视线（几何上一般被地形遮挡）兜底用雾色。
    if (view_dir.y < 0.0) {
        col = scene.fog_color_density.rgb;
    }

    // 太阳光晕：阴天柔光、无日盘；紧核 + 宽晕，总强度 ≤ 0.09，宁弱勿强。
    let s = max(dot(view_dir, sun_dir), 0.0);
    let glow = pow(s, 24.0) * 0.05 + pow(s, 6.0) * 0.04;
    col = col + scene.sun_color_intensity.rgb * glow * scene.sun_color_intensity.w * 0.35;

    // Warm the sky toward the sun colour and keep it below terrain exposure.
    let warm = pow(max(dot(view_dir, sun_dir), 0.0), 3.0) * 0.30;
    col = mix(col, scene.sun_color_intensity.rgb * 0.42, warm) * 0.82;
    return output_color(col);
}
