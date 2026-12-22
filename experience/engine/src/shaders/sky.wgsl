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
struct BiomeUniform {
    ground_low: vec4<f32>,
    ground_main: vec4<f32>,
    ground_slope: vec4<f32>,
    ground_high: vec4<f32>,
    water_shallow: vec4<f32>,
    water_deep: vec4<f32>,
    sky_horizon: vec4<f32>,
    sky_zenith: vec4<f32>,
    bounce_and_tint: vec4<f32>,
    biome_fx: vec4<f32>,
};
@group(0) @binding(2) var<uniform> biome: BiomeUniform;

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
fn agx_default_contrast(x: vec3<f32>) -> vec3<f32> {
    let x2 = x * x;
    let x4 = x2 * x2;
    return 15.5 * x4 * x2 - 40.14 * x4 * x + 31.96 * x4 - 6.868 * x2 * x + 0.4298 * x2 + 0.1191 * x - 0.00232;
}
fn agx_punchy(val: vec3<f32>) -> vec3<f32> {
    let m_in = mat3x3<f32>(
        vec3<f32>(0.84247906, 0.04232824, 0.04237565),
        vec3<f32>(0.07843360, 0.87846864, 0.07843360),
        vec3<f32>(0.07922375, 0.07916613, 0.87914297),
    );
    let m_out = mat3x3<f32>(
        vec3<f32>( 1.19687900, -0.05289685, -0.05297163),
        vec3<f32>(-0.09802088,  1.15190313, -0.09804345),
        vec3<f32>(-0.09902974, -0.09896118,  1.15107367),
    );
    var v = max(val, vec3<f32>(1e-6));
    v = m_in * v;
    v = clamp((log2(v) - (-12.47393)) / (4.026069 - (-12.47393)), vec3<f32>(0.0), vec3<f32>(1.0));
    v = agx_default_contrast(v);
    v = m_out * v;
    v = clamp(v, vec3<f32>(0.0), vec3<f32>(1.0));
    let luma = dot(v, vec3<f32>(0.2126, 0.7152, 0.0722));
    v = pow(v, vec3<f32>(1.08));
    v = clamp(mix(vec3<f32>(luma), v, 1.12), vec3<f32>(0.0), vec3<f32>(1.0));
    return v;
}
// Exposure -> AgX Punchy -> sRGB encode (shader-side only for non-sRGB surfaces).
fn output_color(linear: vec3<f32>) -> vec4<f32> {
    var c = agx_punchy(linear * max(camera.sun_exposure.w, 0.0));
    if (scene.fog_params.w > 0.5) { c = linear_to_srgb(c); }
    return vec4<f32>(c, 1.0);
}
fn output_color_alpha(linear: vec3<f32>, a: f32) -> vec4<f32> {
    var c = agx_punchy(linear * max(camera.sun_exposure.w, 0.0));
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
// V26: Physical directional Rayleigh (cool) + Mie (warm sun-forward) aerial perspective
fn apply_fog(color: vec3<f32>, wp: vec3<f32>) -> vec3<f32> {
    let to_pt = wp - camera.camera_position.xyz;
    let dist = length(to_pt);
    let vdir = to_pt / max(dist, 0.001);
    let sdir = normalize(camera.sun_exposure.xyz);
    let sun_cos = max(dot(vdir, sdir), 0.0);
    let h = max(wp.y - scene.fog_params.z, 0.0);
    let weight = exp(-scene.fog_params.y * h);
    let amount = clamp(1.0 - exp(-max(dist - scene.fog_params.x, 0.0) * scene.fog_color_density.w * weight), 0.0, 1.0);
    let rayleigh_col = mix(scene.fog_color_density.rgb, biome.sky_horizon.rgb, 0.44);
    let mie_glow = scene.sun_color_intensity.rgb * (pow(sun_cos, 5.0) * 0.28 + pow(sun_cos, 18.0) * 0.22) * clamp(biome.sky_zenith.w, 0.4, 1.6);
    let scatter_col = rayleigh_col + mie_glow * smoothstep(-0.04, 0.14, sdir.y);
    return mix(scatter_col, color, 1.0 - amount);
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

// ---- 天空 / 云层配色（V15 北欧实景纪录片级大气与多层云）----
const HORIZON_SKY: vec3<f32> = vec3<f32>(0.68, 0.77, 0.86);
const MID_SKY: vec3<f32>     = vec3<f32>(0.34, 0.54, 0.78);
const ZENITH_SKY: vec3<f32>  = vec3<f32>(0.15, 0.31, 0.58);
const CLOUD_BELLY_DARK: vec3<f32> = vec3<f32>(0.24, 0.30, 0.40);
const CLOUD_BELLY: vec3<f32>      = vec3<f32>(0.42, 0.48, 0.58);
const CLOUD_LIT: vec3<f32>        = vec3<f32>(0.93, 0.94, 0.96);
const CLOUD_LIT_TOP: vec3<f32>    = vec3<f32>(1.00, 0.99, 0.96);

const CLOUD_NOISE_FREQ: f32 = 0.34;
const CLOUD_WARP: f32 = 0.78;
const CLOUD_DRIFT_SPEED: f32 = 0.0045;

fn hash21(p: vec2<f32>) -> f32 {
    let q = fract(p * vec2<f32>(123.34, 345.45));
    let r = q + dot(q, q + vec2<f32>(34.56, 34.56));
    return fract(r.x * r.y);
}

fn hash22(p: vec2<f32>) -> vec2<f32> {
    var p3 = fract(vec3<f32>(p.x, p.y, p.x) * vec3<f32>(0.1031, 0.1030, 0.0973));
    p3 += dot(p3, p3.yzx + vec3<f32>(33.33));
    let h = fract((p3.xx + p3.yz) * p3.zy);
    let ang = h.x * 6.2831853 + h.y * 1.7320508;
    return vec2<f32>(cos(ang), sin(ang));
}

// V30: C2 quintic gradient noise (zero square-grid cloud puffs)
fn value_noise(p: vec2<f32>) -> f32 {
    let i = floor(p);
    let f = fract(p);
    let u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
    let va = dot(hash22(i), f);
    let vb = dot(hash22(i + vec2<f32>(1.0, 0.0)), f - vec2<f32>(1.0, 0.0));
    let vc = dot(hash22(i + vec2<f32>(0.0, 1.0)), f - vec2<f32>(0.0, 1.0));
    let vd = dot(hash22(i + vec2<f32>(1.0, 1.0)), f - vec2<f32>(1.0, 1.0));
    return clamp(0.5 + 0.72 * mix(mix(va, vb, u.x), mix(vc, vd, u.x), u.y), 0.0, 1.0);
}

// Shared world-space 3D cumulus deck density (y = 460..720 m, matched with terrain & water)
fn world_cloud_density(xz: vec2<f32>) -> f32 {
    let drift = vec2<f32>(scene.time_params.x * 4.2, scene.time_params.x * 1.8);
    let q = (xz + drift) * 0.00145;
    let w = value_noise(q * 0.72 + vec2<f32>(3.1, -5.4)) - 0.5;
    let n1 = value_noise(q + vec2<f32>(w * 0.85, -w * 0.70));
    let n2 = value_noise(q * 2.15 + vec2<f32>(11.2, 4.8));
    let n3 = value_noise(q * 4.40 + vec2<f32>(-6.7, 13.5));
    let raw = n1 * 0.56 + n2 * 0.29 + n3 * 0.15;
    let c_th = clamp(0.52 - biome.sky_horizon.w * 0.16, 0.28, 0.72);
    return smoothstep(c_th, c_th + 0.22, raw);
}

fn fbm5(p: vec2<f32>) -> f32 {
    var acc: f32 = 0.0;
    var amp: f32 = 0.5;
    var q: vec2<f32> = p;
    let rot = mat2x2<f32>(0.80, -0.60, 0.60, 0.80);
    for (var i: i32 = 0; i < 5; i++) {
        acc += amp * value_noise(q);
        q = rot * q * 2.05 + vec2<f32>(11.3, 7.7);
        amp *= 0.5;
    }
    return acc;
}

fn cloud_density(p: vec2<f32>) -> f32 {
    let warp = fbm5(p * 0.68 + vec2<f32>(3.1, 8.4));
    let warped = p + vec2<f32>(warp - 0.5) * CLOUD_WARP;
    let base = fbm5(warped);
    let billow = 1.0 - abs(value_noise(warped * 3.2) * 2.0 - 1.0);
    return clamp((base * 0.78 + billow * 0.28 - 0.48) / 0.26, 0.0, 1.0);
}


// V38: 3D Volumetric Cumulus Cauliflower Density (slab y = 520..1280 m)
// Sculptural separated cloud islands + flat dark base + crisp billowing cauliflower towers
fn vol_cloud_density(pos: vec3<f32>) -> f32 {
    let h = (pos.y - 520.0) / 760.0;
    if (h <= 0.001 || h >= 0.999) { return 0.0; }
    // Sharp flat condensation base, rounded tapering cumulus anvil/dome top
    let h_prof = smoothstep(0.0, 0.10, h) * (1.0 - smoothstep(0.45, 1.0, h));
    let drift = vec2<f32>(scene.time_params.x * 8.5, scene.time_params.x * 3.2);
    let p_macro = (pos.xz + drift) * 0.00048;
    // Distinct separated cumulus islands (leaves 50%+ clear deep cobalt sky between banks)
    let w_x = value_noise(p_macro * 0.9 + vec2<f32>(3.1, -5.4)) - 0.5;
    let w_z = value_noise(p_macro * 0.9 + vec2<f32>(-7.2, 4.6)) - 0.5;
    let m1 = value_noise(p_macro + vec2<f32>(w_x, w_z) * 0.65);
    let m2 = value_noise(p_macro * 2.15 + vec2<f32>(11.2, 4.8));
    let cov_raw = m1 * 0.68 + m2 * 0.32;
    let c_shift = clamp(biome.sky_horizon.w * 0.12, -0.08, 0.10);
    // Higher altitude requires stronger core -> towers rise like true 3D cumulus castles
    let base_th = 0.50 + c_shift + h * 0.20;
    let island = smoothstep(base_th, base_th + 0.16, cov_raw);
    if (island <= 0.001) { return 0.0; }
    // 3D stacked cauliflower billow erosion along height h
    let p_3d = (pos.xz + drift * 1.15) * 0.00155 + vec2<f32>(h * 1.85, -h * 1.40);
    let b1 = 1.0 - abs(value_noise(p_3d) * 2.0 - 1.0);
    let b2 = 1.0 - abs(value_noise(p_3d * 2.45 + vec2<f32>(h * 2.7 + 5.1, -3.7)) * 2.0 - 1.0);
    let detail = b1 * b1 * 0.62 + b2 * b2 * 0.38;
    // Crisp sculpted cauliflower edges: dense solid interior, carved puffy lobes on perimeter
    let sculpted = island * h_prof - (1.0 - detail) * 0.34 * (1.0 - island * 0.55);
    return clamp(sculpted * 2.6, 0.0, 1.0);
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
    let view_dir = normalize(input.world_position - cam_pos);
    let sun_dir = normalize(camera.sun_exposure.xyz);
    let elev = clamp(view_dir.y, 0.0, 1.0);
    let sun_cos = max(dot(view_dir, sun_dir), 0.0);

    // 1. V38: Photographic deep cobalt Rayleigh + Mie sky dome (rich contrast behind sunlit clouds)
    let precip_sky0 = camera.camera_position.w;
    let clear_boost = 1.0 - clamp(abs(precip_sky0) * 0.85, 0.0, 0.85);
    let hor_lin = biome.sky_horizon.rgb;
    let cobalt_ref = srgb_to_linear(vec3<f32>(0.09, 0.26, 0.62));
    let zen_deep = mix(biome.sky_zenith.rgb, mix(biome.sky_zenith.rgb * vec3<f32>(0.58, 0.78, 1.28), cobalt_ref, 0.45), 0.72 * clear_boost);
    let mid_lin = mix(hor_lin, zen_deep, 0.64);
    let sky_lo = mix(hor_lin, mid_lin, smoothstep(0.0, 0.20, elev));
    var col = mix(sky_lo, zen_deep, pow(elev, 0.52));
    // V43+V52: Full twilight optics — solar amber-crimson arch + anti-solar Belt of Venus (维纳斯带) & Earth's Shadow (地影带)
    let sunset_w = (1.0 - smoothstep(0.02, 0.30, sun_dir.y)) * smoothstep(-0.11, 0.04, sun_dir.y);
    let mie_band = pow(1.0 - elev, 3.2) * (0.28 + 0.72 * pow(sun_cos, 3.0));
    let solar_core = srgb_to_linear(vec3<f32>(1.00, 0.56, 0.20)) * pow(1.0 - elev, 5.2) * pow(sun_cos, 5.5) * sunset_w;
    let sunset_glow = srgb_to_linear(vec3<f32>(0.98, 0.38, 0.18)) * pow(1.0 - elev, 3.4) * (0.28 + 0.88 * pow(sun_cos, 2.2)) * sunset_w;
    col += scene.sun_color_intensity.rgb * mie_band * 0.20 + sunset_glow * 0.38 + solar_core * 0.32;
    // Anti-solar Earth's Shadow (slate-indigo wedge near opposite horizon) + Belt of Venus (rose-magenta arch right above it)
    let anti_cos = max(dot(normalize(vec2<f32>(view_dir.x, view_dir.z)), -normalize(vec2<f32>(sun_dir.x, sun_dir.z) + vec2<f32>(1e-5, 0.0))), 0.0);
    let anti_az = smoothstep(0.15, 0.95, anti_cos);
    let twilight_anti = sunset_w * clear_boost * anti_az;
    if (twilight_anti > 0.005) {
        let shadow_top = clamp(0.065 + max(0.06 - sun_dir.y, 0.0) * 0.42, 0.04, 0.14);
        let earth_shad_mask = (1.0 - smoothstep(0.0, shadow_top, elev)) * twilight_anti;
        let earth_shad_col = srgb_to_linear(vec3<f32>(0.10, 0.14, 0.28));
        col = mix(col, earth_shad_col, clamp(earth_shad_mask * 0.62, 0.0, 0.68));
        let venus_band = smoothstep(shadow_top * 0.55, shadow_top * 1.45, elev) * (1.0 - smoothstep(shadow_top * 1.45, shadow_top * 3.4 + 0.08, elev));
        let venus_col = srgb_to_linear(vec3<f32>(0.88, 0.46, 0.62));
        col += venus_col * venus_band * twilight_anti * 0.28;
    }
    // V46: Crisp astronomical moon disc + Milky Way galactic dust band + pinpoint blackbody starfield + 14-step IGN Boreal Aurora Curtain
    let moon_vis = 1.0 - smoothstep(0.04, 0.24, sun_dir.y);
    let night_sky = (1.0 - smoothstep(-0.04, 0.10, sun_dir.y)) * clear_boost;
    if (night_sky > 0.01 && elev > 0.03) {
        let gal_u = view_dir.x * 0.68 + view_dir.y * 0.52 - view_dir.z * 0.52;
        let gal_v = -view_dir.x * 0.52 + view_dir.y * 0.82 + view_dir.z * 0.24;
        let mw_band = exp(-pow((gal_u - 0.18) / 0.22, 2.0)) * smoothstep(0.06, 0.26, elev);
        let mw_cloud = fbm5(vec2<f32>(gal_v * 4.5 + 2.1, gal_u * 6.5 - 1.3));
        let dust_rift = smoothstep(0.42, 0.68, fbm5(vec2<f32>(gal_v * 7.2 - 3.4, gal_u * 14.0 + 2.2)));
        let mw_val = mw_band * smoothstep(0.30, 0.76, mw_cloud) * (1.0 - dust_rift * 0.72);
        col += srgb_to_linear(vec3<f32>(0.24, 0.29, 0.42)) * mw_val * 0.24 * night_sky;

        let s_az = atan2(view_dir.x, -view_dir.z);
        let s_el = asin(clamp(view_dir.y, -1.0, 1.0));
        let s_hor = smoothstep(0.03, 0.16, elev);
        for (var sl: i32 = 0; sl < 2; sl++) {
            let sc = select(225.0, 115.0, sl == 0);
            let th = select(0.992, 0.991, sl == 0);
            let br = select(0.52, 1.25, sl == 0);
            let sp = vec2<f32>(s_az * sc * cos(s_el), s_el * sc);
            let si = floor(sp);
            let sf = fract(sp) - vec2<f32>(0.5);
            let rnd = hash21(si + vec2<f32>(f32(sl) * 31.7, 0.0));
            let jx = (hash21(si + vec2<f32>(19.3, 7.1)) - 0.5) * 0.58;
            let jy = (hash21(si + vec2<f32>(3.7, 41.2)) - 0.5) * 0.58;
            let d2 = (sf.x - jx) * (sf.x - jx) + (sf.y - jy) * (sf.y - jy);
            let twink = 0.84 + 0.16 * sin(scene.time_params.x * (2.2 + rnd * 3.0) + rnd * 62.0);
            let star = smoothstep(th, 1.0, rnd) * exp(-d2 * 64.0) * s_hor * twink;
            let tr = hash21(si + vec2<f32>(71.1, 13.7));
            let scol = vec3<f32>(0.78 + 0.22 * smoothstep(0.4, 0.9, tr), 0.84 + 0.14 * smoothstep(0.2, 0.8, tr), 1.00 - 0.24 * smoothstep(0.6, 1.0, tr));
            col += scol * star * br * night_sky;
        }

        let aurora_bio = smoothstep(0.06, 0.42, max(biome.biome_fx.y, biome.biome_fx.z * 0.65)) * (1.0 - biome.biome_fx.x * 0.92);
        let aur_vis = night_sky * aurora_bio * smoothstep(0.04, 0.14, elev) * (1.0 - smoothstep(0.68, 0.92, elev));
        if (aur_vis > 0.01) {
            let ign_a = fract(52.9829189 * fract(dot(input.clip_position.xy, vec2<f32>(0.06711056, 0.00583715))));
            let inv_ya = 1.0 / max(elev + 0.14, 0.15);
            let t_a = scene.time_params.x;
            var aur_acc = vec3<f32>(0.0);
            let c_green = srgb_to_linear(vec3<f32>(0.08, 0.96, 0.46));
            let c_teal  = srgb_to_linear(vec3<f32>(0.06, 0.70, 0.78));
            let c_viol  = srgb_to_linear(vec3<f32>(0.60, 0.16, 0.74));
            for (var ai: i32 = 0; ai < 14; ai++) {
                let fi = (f32(ai) + ign_a) / 14.0;
                let h_layer = 1.05 + fi * 1.25;
                let ap = vec2<f32>(view_dir.x, view_dir.z) * inv_ya * h_layer;
                let warp = (fbm5(vec2<f32>(ap.x * 0.42 + t_a * 0.015, ap.y * 0.42 - t_a * 0.01)) - 0.5) * 1.35;
                let arc1_z = -2.85 + sin(ap.x * 0.72 + t_a * 0.05) * 0.65 + warp;
                let arc2_z = -4.25 + cos(ap.x * 0.58 - t_a * 0.04 + 1.2) * 0.85 - warp * 0.75;
                let d1 = abs(ap.y - arc1_z);
                let d2 = abs(ap.y - arc2_z);
                let sharp = 16.0 - fi * 10.5;
                let curtain = max(exp(-d1 * d1 * sharp), exp(-d2 * d2 * sharp * 0.75) * 0.65);
                let nr1 = value_noise(vec2<f32>(ap.x * 3.8 + warp * 1.6 + t_a * 0.035, ap.y * 1.4 - fi * 0.18));
                let nr2 = value_noise(vec2<f32>(ap.x * 9.2 - warp * 2.1 - t_a * 0.055, ap.y * 2.6 + fi * 0.12));
                let rays = smoothstep(0.22, 0.82, nr1 * 0.62 + nr2 * 0.38);
                let vprof = smoothstep(0.0, 0.14, fi) * exp(-fi * 2.15);
                let emit = select(
                    mix(c_teal, c_viol, clamp((fi - 0.38) / 0.62, 0.0, 1.0)),
                    mix(c_green, c_teal, clamp(fi / 0.38, 0.0, 1.0)),
                    fi < 0.38
                );
                aur_acc += emit * curtain * (0.28 + 0.72 * rays) * vprof * 0.24;
            }
            col += aur_acc * aur_vis;
        }
    }
    if (moon_vis > 0.01 && elev > 0.04) {
        let moon_dir = normalize(vec3<f32>(-sun_dir.x * 0.75 + 0.32, clamp(0.46 - sun_dir.y * 0.55, 0.16, 0.62), -sun_dir.z * 0.75 - 0.28));
        let m_cos = max(dot(view_dir, moon_dir), 0.0);
        let m_disc = smoothstep(0.99972, 0.99988, m_cos);
        let m_halo = pow(m_cos, 48.0) * 0.10 + pow(m_cos, 320.0) * 0.20;
        let m_crater = 0.82 + 0.18 * value_noise(view_dir.xy * 180.0);
        let moon_col = srgb_to_linear(vec3<f32>(0.88, 0.92, 1.00));
        col += moon_col * (m_disc * 1.55 * m_crater + m_halo) * moon_vis * clear_boost;
    }

    // 2. High-altitude wispy cirrus veil
    let inv_hi = 1.0 / max(view_dir.y + 0.04, 0.10);
    let p_cirrus = vec2<f32>(view_dir.x, view_dir.z) * inv_hi * 0.14
        + vec2<f32>(scene.time_params.x * 0.0018, scene.time_params.x * 0.0006);
    let cirrus_n = fbm5(vec2<f32>(p_cirrus.x * 2.4, p_cirrus.y * 0.65));
    let cirrus = smoothstep(0.58, 0.86, cirrus_n) * smoothstep(0.08, 0.28, elev) * 0.28;
    col = mix(col, srgb_to_linear(vec3<f32>(0.95, 0.97, 1.0)), cirrus);

    // 3. V38: True 12-Step 3D Volumetric Raymarched Cumulus Clouds (y = 520..1280 m)
    // Sculptural cauliflower domes, dark slate bellies, blazing sunlit crowns, works below/inside/above!
    var dens = 0.0;
    let slab_lo = 520.0;
    let slab_hi = 1280.0;
    if (abs(view_dir.y) > 0.025) {
        let t_a = (slab_lo - cam_pos.y) / view_dir.y;
        let t_b = (slab_hi - cam_pos.y) / view_dir.y;
        var t_enter = max(min(t_a, t_b), 20.0);
        var t_exit  = min(max(t_a, t_b), 9800.0);
        if (t_exit > t_enter + 10.0) {
            let steps = 24;
            let dt = (t_exit - t_enter) / f32(steps);
            // Interleaved Gradient Noise (IGN) eliminates white-noise stipple without TAA
            let ign = fract(52.9829189 * fract(dot(input.clip_position.xy, vec2<f32>(0.06711056, 0.00583715))));
            let jitter = 0.25 + 0.50 * ign;
            var trans = 1.0;
            var accum = vec3<f32>(0.0);
            let rain_w = clamp(precip_sky0, 0.0, 1.0);
            let snow_w = clamp(-precip_sky0, 0.0, 1.0);
            let hg_phase = 0.42 + pow(sun_cos, 4.0) * 0.52 + pow(sun_cos, 16.0) * 0.65;
            let low_sun = (1.0 - smoothstep(0.02, 0.34, sun_dir.y)) * smoothstep(-0.08, 0.05, sun_dir.y);
            let sun_rgb = mix(scene.sun_color_intensity.rgb * 1.32, vec3<f32>(1.28, 0.64, 0.36), low_sun * 0.65);
            // V43: Sunset underlit amber-rose cloud bellies near sun vs twilight-violet opposite horizon
            let base_belly = mix(srgb_to_linear(vec3<f32>(0.17, 0.23, 0.35)), srgb_to_linear(vec3<f32>(0.22, 0.26, 0.33)), rain_w);
            let twilight_belly = mix(srgb_to_linear(vec3<f32>(0.22, 0.19, 0.34)), srgb_to_linear(vec3<f32>(0.92, 0.40, 0.18)), pow(sun_cos, 2.2));
            let belly_col = mix(base_belly, twilight_belly, low_sun * 0.72 * (1.0 - rain_w * 0.7));
            let crown_col = mix(srgb_to_linear(vec3<f32>(1.00, 0.99, 0.96)), srgb_to_linear(vec3<f32>(1.00, 0.82, 0.56)), low_sun * 0.65);

            for (var i: i32 = 0; i < steps; i++) {
                if (trans < 0.03) { break; }
                let t_s = t_enter + (f32(i) + jitter) * dt;
                let pos_s = cam_pos + view_dir * t_s;
                let d_s = vol_cloud_density(pos_s);
                if (d_s > 0.01) {
                    // 2-step directional light march toward sun for crisp dark-belly vs blazing-crown contrast
                    let d_l1 = vol_cloud_density(pos_s + sun_dir * 120.0);
                    let d_l2 = vol_cloud_density(pos_s + sun_dir * 290.0);
                    let od_sun = (d_l1 * 0.85 + d_l2 * 1.45) * 3.6;
                    let beer = exp(-od_sun);
                    let powder = 0.58 + 0.42 * (1.0 - exp(-d_s * 5.0));
                    let h_norm = clamp((pos_s.y - slab_lo) / (slab_hi - slab_lo), 0.0, 1.0);
                    let direct_lit = beer * powder * hg_phase * (0.38 + 1.02 * h_norm);
                    let amb_lit = mix(belly_col, srgb_to_linear(vec3<f32>(0.48, 0.58, 0.74)), h_norm * 0.62);
                    let sample_col = amb_lit * (0.58 + 0.42 * clamp(scene.sun_color_intensity.w, 0.2, 1.25))
                        + crown_col * sun_rgb * direct_lit * 1.38 * (1.0 - rain_w * 0.68) * clamp(scene.sun_color_intensity.w, 0.2, 1.35);
                    let alpha = 1.0 - exp(-d_s * dt * 0.0118);
                    accum += trans * sample_col * alpha;
                    trans *= (1.0 - alpha);
                }
            }
            let dist_att = 1.0 - smoothstep(5200.0, 9600.0, t_enter);
            dens = clamp((1.0 - trans) * dist_att, 0.0, 0.98);
            if (dens > 0.005) {
                let cloud_final = accum / max(1.0 - trans, 0.001);
                let far_haze = smoothstep(3600.0, 9400.0, t_enter) * 0.34;
                let cloud_hazed = mix(cloud_final, hor_lin, far_haze);
                col = mix(col, cloud_hazed, dens);
            }
        }
    }


    // 3b. V25: Night starfield + Milky Way + high-latitude Arctic/Boreal Aurora Borealis
    let night_w = (1.0 - smoothstep(-0.06, 0.10, sun_dir.y));
    if (night_w > 0.01 && elev > 0.04) {
        let star_grid = vec2<f32>(atan2(view_dir.x, -view_dir.z) * 46.0, elev * 92.0);
        let cell = floor(star_grid);
        let f = fract(star_grid) - vec2<f32>(0.5);
        let rnd = hash21(cell);
        let twinkle = 0.65 + 0.35 * sin(scene.time_params.x * (2.2 + rnd * 4.5) + rnd * 40.0);
        let star_pt = (1.0 - smoothstep(0.02, 0.18, length(f))) * step(0.955, rnd) * twinkle * smoothstep(0.05, 0.25, elev);
        let star_tint = mix(vec3<f32>(0.78, 0.88, 1.0), vec3<f32>(1.0, 0.92, 0.78), hash21(cell + vec2<f32>(13.7, 5.2)));
        col += star_tint * star_pt * night_w * (1.0 - dens * 0.85) * 1.15;

        // Subtle Arctic/Boreal Aurora curtains (strong in Tundra, soft in Finland, off in Alpine/tropics)
        let aurora_lat = biome.biome_fx.y * (1.0 - smoothstep(0.60, 0.90, biome.biome_fx.z));
        if (aurora_lat > 0.12 && elev > 0.08 && elev < 0.72) {
            let au_x = atan2(view_dir.x, -view_dir.z) * 2.4 + scene.time_params.x * 0.045;
            let wave1 = sin(au_x * 2.1 + fbm5(vec2<f32>(au_x * 0.6, scene.time_params.x * 0.03)) * 3.2);
            let curtain = exp(-abs(elev - (0.28 + 0.10 * wave1)) * 11.0);
            let shimmer = 0.55 + 0.45 * value_noise(vec2<f32>(au_x * 6.5, elev * 8.0 - scene.time_params.x * 0.12));
            let au_col = mix(vec3<f32>(0.06, 0.88, 0.48), vec3<f32>(0.42, 0.16, 0.82), smoothstep(0.22, 0.52, elev));
            col += au_col * curtain * shimmer * aurora_lat * night_w * (1.0 - dens * 0.65) * 0.55;
        }
    }

    // 4. V37: True 3D perspective-projected 3-ring continental mountain ranges (12 km / 26 km / 52 km)
    // Naturally dips below eye level as cam_pos.y climbs from 90 m -> 2,600 m ("山外有山" unbounded horizon)
    let fog_haze_col = mix(scene.fog_color_density.rgb, biome.sky_horizon.rgb, 0.58);
    let dust_warm = mix(fog_haze_col, fog_haze_col * vec3<f32>(1.14, 1.02, 0.86), clamp((biome.sky_horizon.r - biome.sky_horizon.b) * 2.2, 0.0, 1.0));
    if (view_dir.y < 0.0) {
        col = dust_warm;
    }

    let ridge_scale = max(biome.biome_fx.z, 0.16);
    if (view_dir.y > -0.28 && view_dir.y < 0.26) {
        let az_h = atan2(view_dir.x, -view_dir.z);
        let mesa_w = biome.biome_fx.x;
        let bio_snow = max(biome.biome_fx.y, 0.20 * (1.0 - mesa_w));
        let sun_side = 0.42 + 0.58 * sun_cos;
        let alpenglow = vec3<f32>(1.08, 0.52, 0.34) * (1.0 - smoothstep(0.02, 0.36, sun_dir.y)) * smoothstep(-0.08, 0.05, sun_dir.y);
        let cam_h = cam_pos.y;

        // Ring 3 (~52 km): Ultra-far continental spine (up to ~3,400 m Alpine / ~2,050 m Finland)
        let f_raw = 1.0 - abs(fbm5(vec2<f32>(az_h * 2.8 + 1.7, 0.42)) * 2.0 - 1.0);
        let f_sharp = mix(pow(f_raw, 1.45), clamp(floor(f_raw * 4.5) / 4.5 + 0.14, 0.0, 1.0), mesa_w * 0.65);
        let peak_y_far = 160.0 + (1150.0 + 1450.0 * ridge_scale + 950.0 * ridge_scale * bio_snow) * f_sharp;
        let ang_far = (peak_y_far - cam_h) / 52000.0;
        let base_far = (90.0 - cam_h) / 52000.0;
        if (view_dir.y < ang_far && view_dir.y > base_far - 0.12) {
            let rel_h = clamp((view_dir.y - base_far) / max(ang_far - base_far, 0.004), 0.0, 1.0);
            let snow_line = smoothstep(0.56, 0.88, rel_h) * bio_snow;
            var far_col = mix(dust_warm * 0.68, srgb_to_linear(biome.ground_slope.rgb) * 0.48 + dust_warm * 0.52, 0.48);
            far_col = mix(far_col, srgb_to_linear(vec3<f32>(0.92, 0.94, 0.98)) * (0.48 + 0.52 * sun_side) + alpenglow * 0.42, snow_line * 0.78);
            col = mix(far_col, dust_warm, 0.56);
        }

        // Ring 2 (~26 km): Mid continental mountain chain with V42 inter-range valley depth mist
        let m_raw = 1.0 - abs(fbm5(vec2<f32>(az_h * 4.6 - 3.1, 1.85)) * 2.0 - 1.0);
        let m_sharp = mix(pow(m_raw, 1.35), smoothstep(0.28, 0.62, m_raw) * 0.85, mesa_w * 0.60);
        let peak_y_mid = 130.0 + (820.0 + 1080.0 * ridge_scale + 680.0 * ridge_scale * bio_snow) * m_sharp;
        let ang_mid = (peak_y_mid - cam_h) / 26000.0;
        let base_mid = (90.0 - cam_h) / 26000.0;
        if (view_dir.y < ang_mid && view_dir.y > base_mid - 0.14) {
            let rel_m = clamp((view_dir.y - base_mid) / max(ang_mid - base_mid, 0.004), 0.0, 1.0);
            let snow_m = smoothstep(0.56, 0.88, rel_m + sin(az_h * 34.0) * 0.06) * bio_snow;
            let ridge_rim = smoothstep(ang_mid - 0.008, ang_mid, view_dir.y);
            var mid_col = mix(srgb_to_linear(biome.ground_slope.rgb) * 0.34, srgb_to_linear(biome.ground_main.rgb) * 0.26, 1.0 - ridge_scale * 0.6);
            mid_col = mid_col * (0.56 + 0.60 * sun_side);
            mid_col = mix(mid_col, srgb_to_linear(vec3<f32>(0.93, 0.96, 1.00)) * (0.50 + 0.50 * sun_side), snow_m * 0.78) + alpenglow * ridge_rim * 0.38;
            let mid_base_mist = exp(-rel_m * 3.6) * 0.34;
            col = mix(mid_col, dust_warm, clamp(0.34 + mid_base_mist, 0.0, 0.78));
        }

        // Ring 1 (~12 km): Near outer foothill & forest-ridge chain with base mist separation
        let n_raw = 1.0 - abs(fbm5(vec2<f32>(az_h * 7.8 + 5.4, 3.20)) * 2.0 - 1.0);
        let peak_y_near = 110.0 + (460.0 + 640.0 * ridge_scale) * pow(n_raw, 1.25);
        let ang_near = (peak_y_near - cam_h) / 12000.0;
        let base_near = (85.0 - cam_h) / 12000.0;
        if (view_dir.y < ang_near && view_dir.y > base_near - 0.18) {
            let rel_n = clamp((view_dir.y - base_near) / max(ang_near - base_near, 0.004), 0.0, 1.0);
            let near_col = srgb_to_linear(biome.ground_main.rgb) * (0.24 + 0.30 * sun_side);
            let near_mist = exp(-rel_n * 4.2) * 0.26;
            col = mix(near_col, dust_warm, clamp(0.22 + near_mist, 0.0, 0.62));
        }
    }

    // 5. Biome-reactive horizon aerial perspective + low-altitude Harmattan dust / coastal sea-mist bands
    let haze = pow(1.0 - elev, 4.6) * (1.0 - smoothstep(450.0, 2200.0, cam_pos.y) * 0.45);
    let mist_uv = vec2<f32>(atan2(view_dir.x, -view_dir.z) * 1.8 + scene.time_params.x * 0.0025, elev * 14.0);
    let mist_band = smoothstep(0.32, 0.78, fbm5(mist_uv)) * pow(1.0 - elev, 5.5) * 0.20;
    if (view_dir.y >= 0.0) {
        col = mix(col, dust_warm, clamp(haze * clamp(0.56 * biome.sky_zenith.w, 0.25, 0.80) + mist_band, 0.0, 0.86));
    }

    // 6. Weather: slanting rain shafts / drifting snow veils at all altitudes
    let precip_sky = camera.camera_position.w;
    if (precip_sky > 0.05) {
        // Slanting distant rain curtains descending from storm clouds to horizon
        let az_ang = atan2(view_dir.x, -view_dir.z);
        let rain_uv = vec2<f32>(az_ang * 14.0 + elev * 3.8 + scene.time_params.x * 0.14, elev * 2.4 + scene.time_params.x * 0.55);
        let curtain = smoothstep(0.42, 0.78, fbm5(rain_uv)) * (1.0 - smoothstep(0.18, 0.55, elev));
        let rain_col = mix(scene.fog_color_density.rgb, vec3<f32>(0.26, 0.31, 0.38), 0.45);
        col = mix(col, rain_col, curtain * precip_sky * 0.52);
    } else if (precip_sky < -0.05) {
        // High-altitude & horizon wind-driven snow veil
        let snow_amt = -precip_sky;
        let az_ang = atan2(view_dir.x, -view_dir.z);
        let snow_uv = vec2<f32>(az_ang * 6.5 - scene.time_params.x * 0.09, elev * 5.2 + scene.time_params.x * 0.12);
        let veil = smoothstep(0.36, 0.76, fbm5(snow_uv)) * (1.0 - smoothstep(0.28, 0.75, elev));
        col = mix(col, srgb_to_linear(vec3<f32>(0.84, 0.89, 0.96)), veil * snow_amt * 0.55);
    }

    // V42: Sunlit sea of V38 cumulus islands when soaring above y = 820 m & looking down!
    if (view_dir.y < 0.0 && cam_pos.y > 820.0) {
        let sea_y = 760.0;
        let t_sea = min((sea_y - cam_pos.y) / min(view_dir.y, -0.025), 11000.0);
        let sea_pos = vec3<f32>(cam_pos.x + view_dir.x * t_sea, sea_y, cam_pos.z + view_dir.z * t_sea);
        let sea_d = clamp(vol_cloud_density(sea_pos) * 1.4, 0.0, 1.0);
        let sea_sun = vol_cloud_density(sea_pos + sun_dir * 180.0);
        let sea_lit = clamp(0.58 + 0.42 * exp(-sea_sun * 2.8) + 0.20 * max(sun_dir.y, 0.0), 0.32, 1.0);
        let sea_col = mix(srgb_to_linear(vec3<f32>(0.24, 0.31, 0.44)), srgb_to_linear(vec3<f32>(1.00, 0.99, 0.96)), sea_lit)
            * (0.48 + 0.52 * clamp(scene.sun_color_intensity.w, 0.15, 1.3));
        let sea_env = smoothstep(820.0, 1080.0, cam_pos.y) * (1.0 - smoothstep(4200.0, 10500.0, t_sea));
        col = mix(col, sea_col, clamp(sea_d * sea_env * 0.92, 0.0, 0.94));
    }

    // V30: Volumetric cloud-pass immersion when physically flying INSIDE y = 460..720 m
    let in_cloud_band = smoothstep(450.0, 550.0, cam_pos.y) * (1.0 - smoothstep(630.0, 740.0, cam_pos.y));
    if (in_cloud_band > 0.01) {
        let local_c = world_cloud_density(cam_pos.xz + vec2<f32>(view_dir.x, view_dir.z) * 85.0);
        let pass_w = clamp(in_cloud_band * (0.28 + 0.72 * local_c), 0.0, 0.76);
        let pass_col = mix(srgb_to_linear(vec3<f32>(0.76, 0.80, 0.86)), srgb_to_linear(vec3<f32>(1.0, 0.98, 0.95)), 0.45 + 0.55 * pow(sun_cos, 3.0))
            * (0.42 + 0.58 * clamp(scene.sun_color_intensity.w, 0.15, 1.25));
        col = mix(col, pass_col, pass_w);
    }

    // V32: Volumetric crepuscular sunbeams (god-rays) streaming through 3D cloud gaps
    let precip_suppress = 1.0 - clamp(abs(camera.camera_position.w) * 0.9, 0.0, 0.9);
    if (sun_dir.y > 0.02 && precip_suppress > 0.15) {
        let ray_phase = pow(sun_cos, 6.0) * 0.62 + pow(sun_cos, 22.0) * 0.38;
        if (ray_phase > 0.01) {
            var shaft_sum = 0.0;
            var cloud_contrast = 0.0;
            let sun_inv_y = 1.0 / max(sun_dir.y, 0.12);
            let ts = array<f32, 4>(450.0, 1100.0, 2200.0, 3800.0);
            for (var k = 0; k < 4; k = k + 1) {
                let p_k = cam_pos + view_dir * ts[k];
                let dh = max(560.0 - p_k.y, 0.0);
                let cloud_hit = p_k.xz + sun_dir.xz * min(dh * sun_inv_y, 2600.0);
                let cd = world_cloud_density(cloud_hit);
                shaft_sum += (1.0 - cd) * 0.25;
                cloud_contrast += cd * 0.25;
            }
            let broken_sky = smoothstep(0.06, 0.34, cloud_contrast) * (1.0 - smoothstep(0.78, 0.98, cloud_contrast));
            let godray_amp = ray_phase * shaft_sum * broken_sky * precip_suppress * smoothstep(0.02, 0.16, sun_dir.y);
            let beam_col = mix(scene.sun_color_intensity.rgb, srgb_to_linear(vec3<f32>(1.0, 0.93, 0.80)), 0.35);
            col += beam_col * godray_amp * 0.34 * clamp(scene.sun_color_intensity.w, 0.2, 1.35);
        }
    }

    // V36: World-anchored orographic banner clouds streaming downwind off the 3 northern hero peaks
    if (view_dir.y > -0.02 && view_dir.y < 0.42 && biome.biome_fx.x < 0.78) {
        let hero_amp_s = 620.0 + biome.biome_fx.z * 760.0 + (biome.biome_fx.z * biome.biome_fx.y) * 580.0;
        let peak_y1 = 95.0 + hero_amp_s * 0.92;
        let peak_y2 = 95.0 + hero_amp_s * 0.76;
        let p1_vec = vec3<f32>(760.0 + 340.0, peak_y1, -2520.0 - 220.0) - cam_pos;
        let p2_vec = vec3<f32>(-1380.0 + 280.0, peak_y2, -2280.0 - 180.0) - cam_pos;
        let d1 = normalize(p1_vec);
        let d2 = normalize(p2_vec);
        let a1 = max(dot(view_dir, d1), 0.0);
        let a2 = max(dot(view_dir, d2), 0.0);
        let plume1 = pow(a1, 48.0) * smoothstep(0.0, 0.04, abs(view_dir.y - d1.y) * 0.0 + 0.05);
        let plume2 = pow(a2, 56.0);
        let plume_raw = max(plume1, plume2 * 0.85);
        if (plume_raw > 0.02) {
            let b_uv = vec2<f32>(atan2(view_dir.x, -view_dir.z) * 5.2 - scene.time_params.x * 0.032, view_dir.y * 16.0);
            let b_wisps = smoothstep(0.34, 0.76, fbm5(b_uv));
            let b_mask = clamp(plume_raw * b_wisps * (1.0 - biome.biome_fx.x * 0.85) * 0.72, 0.0, 0.68);
            let b_col = mix(srgb_to_linear(vec3<f32>(0.68, 0.74, 0.82)), srgb_to_linear(vec3<f32>(0.99, 0.98, 0.96)), 0.45 + 0.55 * pow(sun_cos, 2.0))
                * (0.48 + 0.52 * clamp(scene.sun_color_intensity.w, 0.15, 1.25));
            col = mix(col, b_col, b_mask);
        }
    }

    // V44: Fuji/Rainier lenticular cap clouds (笠云/荚状云) hovering over northern hero summits + high-altitude laminar wind-stream wisps
    if (view_dir.y > 0.01 && view_dir.y < 0.48 && biome.biome_fx.x < 0.65) {
        let hero_amp_l = 620.0 + biome.biome_fx.z * 760.0 + (biome.biome_fx.z * biome.biome_fx.y) * 580.0;
        let cap1_pos = vec3<f32>(760.0, 95.0 + hero_amp_l * 1.08 + 135.0, -2520.0) - cam_pos;
        let cap2_pos = vec3<f32>(-1380.0, 95.0 + hero_amp_l * 0.89 + 115.0, -2280.0) - cam_pos;
        let cd1 = normalize(cap1_pos);
        let cd2 = normalize(cap2_pos);
        let d_az1 = atan2(view_dir.x, -view_dir.z) - atan2(cd1.x, -cd1.z);
        let d_el1 = view_dir.y - cd1.y;
        let saucer1 = exp(-((d_az1 * d_az1) / 0.018 + (d_el1 * d_el1) / 0.00055));
        let d_az2 = atan2(view_dir.x, -view_dir.z) - atan2(cd2.x, -cd2.z);
        let d_el2 = view_dir.y - cd2.y;
        let saucer2 = exp(-((d_az2 * d_az2) / 0.012 + (d_el2 * d_el2) / 0.00042)) * 0.78;
        let lent_raw = max(saucer1, saucer2);
        if (lent_raw > 0.02) {
            let l_uv = vec2<f32>(atan2(view_dir.x, -view_dir.z) * 4.5 - scene.time_params.x * 0.018, view_dir.y * 28.0);
            let l_smooth = 0.62 + 0.38 * value_noise(l_uv);
            let l_mask = clamp(lent_raw * l_smooth * (1.0 - biome.biome_fx.x * 1.4) * 0.62, 0.0, 0.60);
            let l_under = smoothstep(-0.022, 0.014, select(d_el2, d_el1, saucer1 >= saucer2));
            let l_base = mix(srgb_to_linear(vec3<f32>(0.54, 0.62, 0.74)), srgb_to_linear(vec3<f32>(1.00, 0.99, 0.97)), l_under);
            let l_sunset = mix(srgb_to_linear(vec3<f32>(0.96, 0.48, 0.24)), srgb_to_linear(vec3<f32>(1.00, 0.86, 0.64)), l_under);
            let l_col = mix(l_base, l_sunset, sunset_w * 0.72) * (0.45 + 0.55 * clamp(scene.sun_color_intensity.w, 0.18, 1.3));
            col = mix(col, l_col, l_mask);
        }
    }
    // V44: Subtle high-altitude laminar wind-stream wisps when soaring > 180 m (non-HUD spatial altitude/wind cue)
    let alt_stream_w = smoothstep(180.0, 520.0, cam_pos.y) * smoothstep(0.02, 0.16, view_dir.y) * (1.0 - smoothstep(0.32, 0.62, view_dir.y));
    if (alt_stream_w > 0.01) {
        let az_s = atan2(view_dir.x, -view_dir.z);
        let st_uv = vec2<f32>(az_s * 3.8 - scene.time_params.x * 0.065, view_dir.y * 34.0 + sin(az_s * 2.0) * 1.4);
        let st_line = smoothstep(0.66, 0.88, value_noise(st_uv)) * smoothstep(0.42, 0.78, value_noise(st_uv * vec2<f32>(0.35, 2.2) + vec2<f32>(4.1, -1.7)));
        let st_col = mix(srgb_to_linear(vec3<f32>(0.88, 0.93, 1.00)), srgb_to_linear(vec3<f32>(1.00, 0.80, 0.58)), sunset_w * 0.65);
        col += st_col * st_line * alt_stream_w * 0.14 * (0.35 + 0.65 * clamp(scene.sun_color_intensity.w, 0.15, 1.25));
    }

    // V33: Biome-specific high-altitude atmospheric optics
    // (22-degree ice-crystal solar halo in cold/alpine/tundra skies + warm mineral dust corona in arid skies)
    let sun_vis = smoothstep(0.02, 0.14, sun_dir.y) * precip_suppress * (1.0 - dens * 0.70);
    if (biome.biome_fx.y > 0.30 && sun_vis > 0.02) {
        // cos(22 deg) = 0.9272
        let halo22 = exp(-pow((sun_cos - 0.9272) / 0.016, 2.0)) * smoothstep(0.30, 0.85, biome.biome_fx.y);
        let alt_boost = 0.55 + 0.45 * smoothstep(140.0, 620.0, cam_pos.y);
        let halo_tint = mix(srgb_to_linear(vec3<f32>(0.96, 0.90, 0.82)), srgb_to_linear(vec3<f32>(0.84, 0.93, 1.0)), smoothstep(0.918, 0.938, sun_cos));
        col += halo_tint * halo22 * 0.075 * alt_boost * sun_vis * clamp(scene.sun_color_intensity.w, 0.2, 1.3);
    }
    if (biome.biome_fx.x > 0.30 && sun_vis > 0.02) {
        let dust_corona = pow(sun_cos, 7.0) * 0.095 * smoothstep(0.30, 0.85, biome.biome_fx.x) * (1.0 - smoothstep(0.20, 0.65, elev));
        col += srgb_to_linear(vec3<f32>(1.0, 0.84, 0.62)) * dust_corona * sun_vis * clamp(scene.sun_color_intensity.w, 0.2, 1.3);
    }

    // Subtle crisp solar aureole (suppressed under heavy rain/snow/overcast)
    let sun_core = pow(sun_cos, 220.0) * 0.28 + pow(sun_cos, 18.0) * 0.07;
    col += scene.sun_color_intensity.rgb * sun_core * (1.0 - dens * 0.75) * precip_suppress * smoothstep(-0.04, 0.06, sun_dir.y);
    return output_color(col);
}
