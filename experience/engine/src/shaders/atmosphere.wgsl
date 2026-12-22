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

@group(2) @binding(0) var pbr_albedo: texture_2d<f32>;
@group(2) @binding(1) var pbr_detail: texture_2d<f32>;
@group(2) @binding(2) var pbr_sampler: sampler;
// 2048 sun shadow map, rotated 9-tap Poisson-disk soft PCF with slope-scaled bias.
fn shadow_factor(wp: vec3<f32>, ndotl: f32) -> f32 {
    if (scene.ambient_occlusion.w < 0.5) { return 1.0; }
    let clip = scene.light_view_proj * vec4<f32>(wp, 1.0);
    if (clip.w <= 0.0) { return 1.0; }
    let ndc = clip.xyz / clip.w;
    let uv = vec2<f32>(ndc.x * 0.5 + 0.5, 0.5 - ndc.y * 0.5);
    if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0 || ndc.z < 0.0 || ndc.z > 1.0) {
        return 1.0;
    }
    let texel = 1.0 / 2048.0;
    let radius = texel * 2.15;
    let bias = 0.00085 + 0.00135 * (1.0 - clamp(ndotl, 0.0, 1.0));
    let ang = fract(sin(dot(wp.xz, vec2<f32>(12.9898, 78.233))) * 43758.5453) * 6.2831853;
    let ca = cos(ang);
    let sa = sin(ang);
    let rot = mat2x2<f32>(ca, -sa, sa, ca);
    let offsets = array<vec2<f32>, 9>(
        vec2<f32>( 0.000,  0.000),
        vec2<f32>( 0.926,  0.145),
        vec2<f32>(-0.842, -0.312),
        vec2<f32>( 0.214,  0.892),
        vec2<f32>(-0.186, -0.914),
        vec2<f32>( 0.618, -0.624),
        vec2<f32>(-0.594,  0.648),
        vec2<f32>( 0.442,  0.418),
        vec2<f32>(-0.468, -0.392)
    );
    var sum = 0.0;
    for (var i = 0u; i < 9u; i++) {
        let off = (rot * offsets[i]) * radius;
        sum += textureSampleCompareLevel(shadow_map, shadow_sampler, uv + off, ndc.z - bias);
    }
    return sum / 9.0;
}
// Ground-contact occlusion from aux = height above ground (metres):
// 0..0.5 m darkens 45% -> 0. Disabled together with shadows (G key).
fn contact_ao(aux: f32) -> f32 {
    if (scene.ambient_occlusion.w < 0.5) { return 1.0; }
    if (aux < 0.0) { return 1.0; }
    return mix(0.46, 1.0, smoothstep(0.0, 0.72, aux));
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
    let meadow_bounce = sky * biome.bounce_and_tint.rgb;
    let horizon = sky * vec3<f32>(0.86, 0.89, 0.90);
    let h_t = clamp(n.y, -1.0, 1.0);
    if (h_t >= 0.0) {
        return mix(horizon, sky * vec3<f32>(0.96, 1.00, 1.06), h_t);
    }
    return mix(horizon, meadow_bounce, -h_t);
}
fn sun_direct(ndotl: f32) -> vec3<f32> {
    return scene.sun_color_intensity.rgb * ndotl * scene.sun_color_intensity.w;
}
fn apply_fog(color: vec3<f32>, wp: vec3<f32>) -> vec3<f32> {
    let to_pt = wp - camera.camera_position.xyz;
    let dist = length(to_pt);
    let view_dir = to_pt / max(dist, 0.001);
    let sun_dir = normalize(camera.sun_exposure.xyz);
    let sun_align = max(dot(view_dir, sun_dir), 0.0);
    let mie = pow(sun_align, 6.0) * 0.42 + pow(sun_align, 2.0) * 0.12;
    let fog_col = mix(scene.fog_color_density.rgb, scene.sun_color_intensity.rgb * 0.85, mie * clamp(sun_dir.y * 3.0 + 0.25, 0.0, 1.0));
    let h = max(wp.y - scene.fog_params.z, 0.0);
    let weight = exp(-scene.fog_params.y * h);
    let amount = clamp(1.0 - exp(-max(dist - scene.fog_params.x, 0.0) * (scene.fog_color_density.w * biome.sky_zenith.w) * weight), 0.0, 1.0);
    return mix(fog_col, color, 1.0 - amount);
}

struct VertexInput {
    @location(0) position: vec3<f32>,
    @location(1) normal: vec3<f32>,
    @location(2) color: vec3<f32>,
    @location(3) aux: f32,
    @location(4) uv: vec2<f32>,
};
struct VertexOutput {
    @builtin(position) clip_position: vec4<f32>,
    @location(0) normal: vec3<f32>,
    @location(1) color: vec3<f32>,
    @location(2) world_position: vec3<f32>,
    @location(3) aux: f32,
    @location(4) uv: vec2<f32>,
};

// ---- 统一常量（视觉参数，非实测；与契约 §3 逐字一致）----
const RIM_STRENGTH: f32 = 0.04;
const GRAIN_AMPLITUDE: f32 = 0.08;
const NOISE_FREQ_PER_M: f32 = 0.12;

// 低层雾密度权重：低处趋 1、高处趋 0；这是密度权重，绝不是透过率（契约 §3）。


// 半球环境光：法线朝上偏天空色，朝下偏地面色。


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
    var pos = input.position;
    // V49: Organic canopy wind sway + leaf-cluster flutter synced 1:1 to V48 traveling wind-gust fronts.
    // Strictly gated to foliage crowns (aux < -0.01) so birds, barn/post, boulders, and rigid trunks stay stationary.
    let wind_strength = scene.time_params.w;
    if (input.aux < -0.01 && input.color.r >= -0.45 && wind_strength > 0.0001) {
        let t = scene.time_params.x;
        let raw_w = vec2<f32>(scene.flow_dir.z, scene.flow_dir.w);
        let w_dir = raw_w / max(length(raw_w), 0.0001);
        let w_perp = vec2<f32>(-w_dir.y, w_dir.x);
        let front_phase = dot(pos.xz, w_dir) * 0.14 - t * 2.05 + value_noise(pos.xz * 0.042) * 3.1;
        let gust_front = 0.5 + 0.5 * sin(front_phase);
        let crown_phase = t * 1.45 + dot(pos.xz, vec2<f32>(0.18, 0.13));
        let sway = sin(crown_phase) * 0.55 + sin(crown_phase * 1.63 + 1.1) * 0.22 + gust_front * 0.65;
        let side = cos(crown_phase * 0.85 + dot(pos.xz, vec2<f32>(0.11, -0.17))) * 0.30;
        let amp = clamp(wind_strength, 0.0, 2.2) * 0.095 * (1.0 + 0.50 * gust_front);
        let disp = w_dir * (sway * amp) + w_perp * (side * amp);
        let flutter = sin(t * 4.3 + dot(pos, vec3<f32>(1.7, 2.3, 1.9))) * 0.022 * clamp(wind_strength, 0.0, 1.8);
        pos.x += disp.x + w_perp.x * flutter;
        pos.z += disp.y + w_perp.y * flutter;
        pos.y += flutter * 0.35 - min(length(disp) * 0.14, 0.035);
    }
    output.clip_position = camera.view_proj * vec4<f32>(pos, 1.0);
    output.normal = input.normal;
    output.color = input.color;
    output.world_position = pos;
    output.aux = input.aux;
    output.uv = input.uv;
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

    // 足下小范围柔影，不增加离屏渲染。
    let uv = input.color.gb;
    let pixel = max(length(dpdx(uv)), length(dpdy(uv)));
    if (input.color.r < -1.5) {
        let d2 = dot(uv,uv);
        if (d2 >= 1.0) { discard; }
        let contact = 0.54*exp(-3.8*d2) + 0.30*exp(-26.0*d2);
        return vec4<f32>(0.022,0.025,0.016,contact);
    }
    // 折翼覆羽沿尾向排列，远处按像素覆盖率淡出。
    if (input.color.r < -0.5) {
        let axial = uv.y - uv.x*0.24 + uv.x*uv.x*0.46;
        let row = axial * 41.0;
        let rachis = uv.x * 13.0 - floor(row)*0.38;
        let stagger = value_noise(uv*vec2<f32>(25.0,58.0));
        let arc = fract(row + stagger*0.23 + 0.16*sin(rachis*6.283));
        let rim = smoothstep(0.68,0.98,arc);
        let detail = 1.0 - smoothstep(0.006,0.023,pixel);
        let band = smoothstep(-0.19,-0.045,uv.x);
        let tone = mix(0.10,0.36,band) + detail * (rim*0.105 + stagger*0.09 - 0.065);
        let light = 0.84 + 0.18*n.y + 0.24*max(dot(n,sun_dir),0.0);
        let wing = vec3<f32>(0.96,1.0,1.04)*tone*light;
        let air = 1.0-exp(-0.0034*max(distance(wp,cam_pos)-9.0,0.0));
        return output_color(mix(wing,scene.fog_color_density.rgb,air));
    }
    var n_eff = n;
    var albedo = input.color;
    var rough = 0.85;
    var foliage_sss = 0.0;
    let has_pbr = input.uv.x >= 0.0;
    // Detect the bottom-right cobblestone quadrant of scene_pbr_atlas (used on M29 glacial boulders)
    let is_rock_tile = has_pbr && input.uv.x > 0.74 && input.uv.y > 0.49;
    if (has_pbr && !is_rock_tile) {
        let tex_alb = textureSampleLevel(pbr_albedo, pbr_sampler, input.uv, 0.0);
        if (tex_alb.a < 0.45) { discard; }
        let tex_det = textureSampleLevel(pbr_detail, pbr_sampler, input.uv, 0.0);
        albedo = input.color * tex_alb.rgb;
        rough = clamp(tex_det.b, 0.25, 0.96);
        foliage_sss = tex_det.a;
        // Deepen overly pale mint-white foliage cards (alder/willow/birch) into rich natural boreal chlorophyll
        if (foliage_sss > 0.25) {
            let lush_mod = mix(vec3<f32>(0.64, 0.78, 0.46), vec3<f32>(0.86, 0.94, 0.68), value_noise(wp.xz * 0.45 + wp.y * 0.35));
            albedo *= lush_mod;
        }
        let up_ref = select(vec3<f32>(0.0, 1.0, 0.0), vec3<f32>(1.0, 0.0, 0.0), abs(n.y) > 0.92);
        let tang = normalize(cross(up_ref, n));
        let bitang = cross(n, tang);
        let bump = (tex_det.rg * 2.0 - vec2<f32>(1.0)) * 0.38;
        n_eff = normalize(n + tang * bump.x + bitang * bump.y);
    } else if (is_rock_tile) {
        // Procedural Fennoscandian gneiss/granite erratic: crystalline speckle + glacial striations + crustose lichen
        let g1 = value_noise(wp.xz * 3.4 + wp.y * 2.6);
        let g2 = value_noise(wp.xy * 14.5 - wp.z * 11.2);
        let g3 = value_noise(wp.xz * 48.0 + wp.y * 37.0);
        let striation = value_noise(vec2<f32>(wp.x * 1.8 + wp.z * 0.7, wp.y * 9.5));
        let granite_dark = srgb_to_linear(vec3<f32>(0.20, 0.205, 0.215));
        let granite_warm = srgb_to_linear(vec3<f32>(0.38, 0.36, 0.335));
        var rock_col = mix(granite_dark, granite_warm, clamp(g1 * 0.55 + striation * 0.30 + g3 * 0.25, 0.0, 1.0));
        rock_col *= (0.86 + 0.28 * g2);
        // Upward-facing sage-green Parmelia & golden Xanthoria lichen colonies + damp mossy base skirt
        let lich_n = value_noise(wp.xz * 5.2 + vec2<f32>(3.7, -9.1));
        let lich_mask = smoothstep(0.45, 0.88, n.y) * smoothstep(0.50, 0.76, lich_n * 0.65 + g1 * 0.35);
        let lich_col = mix(srgb_to_linear(vec3<f32>(0.30, 0.35, 0.24)), srgb_to_linear(vec3<f32>(0.46, 0.41, 0.19)), smoothstep(0.58, 0.86, g2));
        rock_col = mix(rock_col, lich_col, lich_mask * 0.68);
        let moss_skirt = (1.0 - smoothstep(0.02, 0.38, max(input.aux, 0.0))) * smoothstep(0.15, 0.75, g1);
        rock_col = mix(rock_col, srgb_to_linear(vec3<f32>(0.12, 0.19, 0.08)), moss_skirt * 0.72);
        albedo = rock_col * clamp(input.color * 1.15, vec3<f32>(0.55), vec3<f32>(1.45));
        rough = mix(0.84, 0.94, lich_mask);
        let up_r = select(vec3<f32>(0.0, 1.0, 0.0), vec3<f32>(1.0, 0.0, 0.0), abs(n.y) > 0.92);
        let tg = normalize(cross(up_r, n));
        let bt = cross(n, tg);
        let rbump = vec2<f32>((g2 - 0.5) * 0.34 + (g3 - 0.5) * 0.16, (striation - 0.5) * 0.30);
        n_eff = normalize(n + tg * rbump.x + bt * rbump.y);
    } else {
        // Multi-scale procedural surface micro-grain & bump for non-PBR rough models (wood planks, feathers)
        let micro1 = value_noise(wp.xz * 18.0 + wp.y * 9.5);
        let micro2 = value_noise(wp.xy * 42.0 - wp.z * 21.0);
        albedo *= (0.91 + 0.18 * micro1) * (0.95 + 0.10 * micro2);
        let up_r = select(vec3<f32>(0.0, 1.0, 0.0), vec3<f32>(1.0, 0.0, 0.0), abs(n.y) > 0.92);
        let tg = normalize(cross(up_r, n));
        let bt = cross(n, tg);
        let mbump = vec2<f32>(micro1 - 0.5, micro2 - 0.5) * 0.20;
        n_eff = normalize(n + tg * mbump.x + bt * mbump.y);
    }

    // V25+V52: Real-world prop-to-terrain cohesion (trunk-base moss/soil grounding, foliage seasonal hue, weathering)
    let is_foliage = input.aux < -0.01 || foliage_sss > 0.25;
    let is_hide = abs(wp.x) < 3.0 && wp.z > 0.45 && wp.z < 4.9;
    let macro_var = 0.92 + 0.16 * value_noise(wp.xz * 0.085);
    albedo *= macro_var;
    // Trunk-base & boulder ground-contact moss/soil/dust skirt so 3D props sit physically rooted in terrain
    if (!is_foliage && !is_hide && input.aux >= 0.0 && input.aux < 1.25) {
        let base_g = 1.0 - smoothstep(0.0, 1.15, input.aux);
        let streak = value_noise(vec2<f32>(wp.x * 2.4 + wp.z * 2.4, wp.y * 1.65));
        let ground_skirt = mix(srgb_to_linear(biome.ground_main.rgb) * 0.72, srgb_to_linear(biome.ground_low.rgb) * 0.88, biome.biome_fx.x);
        let moss_mask = base_g * (0.34 + 0.44 * streak) * (1.0 - smoothstep(0.75, 0.96, n_eff.y) * 0.5);
        albedo = mix(albedo, ground_skirt, clamp(moss_mask, 0.0, 0.58));
        rough = mix(rough, 0.94, base_g * 0.5);
    }
    // Photographic botanical crown hue richness (golden-amber birch / alpine larch accents)
    if (is_foliage) {
        let tree_id = value_noise(wp.xz * 0.068 + vec2<f32>(7.3, -4.1));
        let boreal_w = (1.0 - biome.biome_fx.x * 0.90) * (1.0 - smoothstep(0.82, 0.98, biome.biome_fx.y) * 0.55);
        let autumn_accent = smoothstep(0.58, 0.86, tree_id) * boreal_w * 0.42;
        let birch_gold = srgb_to_linear(vec3<f32>(0.68, 0.50, 0.15));
        let deep_needle = srgb_to_linear(vec3<f32>(0.11, 0.21, 0.10));
        let crown_depth_h = smoothstep(-0.35, 0.65, n_eff.y);
        albedo = mix(albedo * mix(vec3<f32>(0.84, 0.90, 0.88), vec3<f32>(1.08, 1.05, 0.96), crown_depth_h), birch_gold, autumn_accent);
        albedo = mix(albedo, deep_needle, (1.0 - tree_id) * 0.18 * boreal_w * (1.0 - crown_depth_h));
    }
    let up_coat = smoothstep(0.58, 0.94, n_eff.y) * (1.0 - step(0.25, foliage_sss));
    let snow_coat = biome.biome_fx.y * up_coat * 0.48;
    let dust_coat = biome.biome_fx.x * up_coat * 0.30;
    albedo = mix(albedo, srgb_to_linear(biome.ground_high.rgb) * 1.05, clamp(snow_coat + dust_coat, 0.0, 0.52));
    let precip_p = camera.camera_position.w;
    if (precip_p > 0.05) {
        albedo *= (1.0 - precip_p * 0.16);
        rough = mix(rough, 0.28, precip_p * 0.55);
    } else if (precip_p < -0.05) {
        let frost = smoothstep(0.55, 0.92, n_eff.y) * (-precip_p) * 0.65;
        albedo = mix(albedo, srgb_to_linear(vec3<f32>(0.88, 0.92, 0.97)), frost);
    }

    let ndotl = max(dot(n_eff, sun_dir), 0.0);
    let base_hemi = hemisphere_ambient(n_eff);
    let down_w = clamp(0.5 - 0.5 * n_eff.y, 0.0, 1.0);
    let bounce_lin = srgb_to_linear(biome.bounce_and_tint.rgb);
    let hemi = mix(base_hemi, base_hemi * 0.66 + bounce_lin * 0.38, down_w * 0.64);
    // V41: 1:1 cloud shadow projection locked to V38 3D volumetric cumulus islands (y = 640 m)
    let a_sun_proj = sun_dir.xz / max(sun_dir.y, 0.22);
    let a_drift = vec2<f32>(scene.time_params.x * 8.5, scene.time_params.x * 3.2);
    let a_pm = (wp.xz + a_sun_proj * max(640.0 - wp.y, 0.0) + a_drift) * 0.00048;
    let a_cov = value_noise(a_pm) * 0.68 + value_noise(a_pm * 2.15 + vec2<f32>(11.2, 4.8)) * 0.32;
    let a_th = 0.52 + clamp(biome.sky_horizon.w * 0.12, -0.08, 0.10);
    let a_cloud_shad = mix(1.0, 0.34, smoothstep(a_th, a_th + 0.15, a_cov));
    let shad = shadow_factor(wp, ndotl) * a_cloud_shad;
    let direct = sun_direct(ndotl) * 1.18 * shad;

    let half_v = normalize(sun_dir + view_dir);
    let spec_pow = mix(42.0, 8.0, rough);
    let spec_str = mix(0.22, 0.035, rough);
    let spec = pow(max(dot(n_eff, half_v), 0.0), spec_pow) * spec_str * ndotl * shad;

    let golden_a = (1.0 - smoothstep(0.04, 0.34, sun_dir.y)) * smoothstep(-0.05, 0.06, sun_dir.y);
    let rim_tint = mix(scene.sun_color_intensity.rgb, srgb_to_linear(vec3<f32>(1.0, 0.72, 0.38)) * 1.35, golden_a * 0.68);
    let rim_factor = fresnel_rim(n_eff, view_dir, RIM_STRENGTH * (1.0 + golden_a * 0.85)) * (0.3 + 0.7 * ndotl) * a_cloud_shad;

    // 3D botanical crown self-occlusion + dappled sunlight filtering inside foliage canopies
    var occ = contact_ao(input.aux);
    var dapple = 1.0;
    if (is_foliage) {
        let crown_var = value_noise(wp.xz * 1.35 + vec2<f32>(wp.y * 0.85, -wp.y * 0.65));
        occ = mix(0.58, 1.08, smoothstep(-0.45, 0.72, n_eff.y) * (0.76 + 0.24 * crown_var));
        dapple = 0.80 + 0.28 * crown_var;
    }
    // Nocturnal silver-blue moonlight + boreal aurora bounce
    let night_a = 1.0 - smoothstep(-0.04, 0.12, sun_dir.y);
    var night_fill_a = vec3<f32>(0.0);
    if (night_a > 0.01) {
        let moon_dir_a = normalize(vec3<f32>(-sun_dir.x * 0.75 + 0.32, clamp(0.46 - sun_dir.y * 0.55, 0.16, 0.62), -sun_dir.z * 0.75 - 0.28));
        let m_ndotl = max(dot(n_eff, moon_dir_a), 0.0);
        let m_rim = fresnel_rim(n_eff, view_dir, 0.14) * (0.35 + 0.65 * m_ndotl);
        let moon_lit = srgb_to_linear(vec3<f32>(0.34, 0.48, 0.74)) * (m_ndotl * (0.28 + 0.34 * snow_coat) + m_rim);
        let aur_a = smoothstep(0.06, 0.42, max(biome.biome_fx.y, biome.biome_fx.z * 0.65)) * (1.0 - biome.biome_fx.x * 0.92);
        let aur_bounce = srgb_to_linear(vec3<f32>(0.06, 0.34, 0.24)) * (0.35 + 0.65 * clamp(n_eff.y * 0.6 + 0.4, 0.0, 1.0)) * aur_a * (0.14 + 0.16 * snow_coat);
        night_fill_a = (moon_lit + aur_bounce) * night_a * occ;
    }
    var lit = albedo * (hemi * occ + direct * dapple + night_fill_a)
        + scene.sun_color_intensity.rgb * (spec * scene.sun_color_intensity.w) + rim_tint * rim_factor;
    if (is_foliage) {
        let through = pow(max(dot(view_dir, -sun_dir), 0.0), 2.6);
        let sss_w = max(foliage_sss, 0.56);
        let leaf_glow = mix(vec3<f32>(0.98, 1.06, 0.54), vec3<f32>(1.28, 0.84, 0.36), golden_a * 0.70);
        lit += albedo * leaf_glow * scene.sun_color_intensity.rgb * scene.sun_color_intensity.w
            * (through * 0.74 + 0.13 * (1.0 - ndotl)) * sss_w * shad * dapple;
    }
    let dist = length(wp - cam_pos);
    if (!has_pbr) {
        let leaves = value_noise(wp.xy * 2.7 + wp.z * 1.3);
        let canopy = smoothstep(58.0, 96.0, dist) * smoothstep(0.006, 0.035, input.color.g - input.color.r);
        if (canopy > 0.5 && leaves < 0.30) { discard; }
        lit *= (1.0 + canopy * (leaves - 0.42) * 0.85);
    }
    // Foreground hide timber micro-grain (subtle tactile wood fiber without crushing scope/thermos black)
    if (abs(wp.x) < 2.95 && wp.z > 0.52 && wp.z < 4.9) {
        let is_wood = step(0.015, abs(input.color.r - input.color.b));
        let uv2 = select(wp.xy, wp.zx, abs(n.y) > 0.7);
        let fibre = value_noise(uv2 * vec2<f32>(97.0, 5.0));
        let plank = value_noise(uv2 * vec2<f32>(17.0, 1.4));
        let wood_mod = 0.72 + 0.22 * fibre + 0.18 * plank;
        lit *= mix(1.0, wood_mod, is_wood);
    }
    // V49: Clean single-pass physical aerial perspective (keeps 0..160 m barn & trees vivid and razor-sharp, soft horizon melt beyond 260 m)
    let far_air = (1.0 - exp(-0.00075 * max(dist - 220.0, 0.0))) * 0.38;
    let aerial_base = mix(scene.fog_color_density.rgb, biome.sky_horizon.rgb, 0.52);
    let aerial_col = mix(aerial_base, srgb_to_linear(vec3<f32>(0.98, 0.68, 0.38)), golden_a * 0.34 * max(dot(-view_dir, sun_dir), 0.0));
    let fogged = mix(apply_fog(lit, wp), aerial_col, far_air);
    return output_color(fogged);
}
