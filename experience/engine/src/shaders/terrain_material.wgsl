// terrain_material.wgsl —— W2 真 DEM 地形材质 (V29/V30 有机地表 + 湿地光学 + 穿云高空遮蔽)
//
// 接口契约：experience/docs/00-contract.md §2.2–§4。
// 世界坐标真实尺度：X 东、Y 上、Z 南，单位米；
//   y = 原始 f32 高程（78.78–161.20 m），瓦片范围 9126.2617 m。

struct CameraUniform {
    view_proj: mat4x4<f32>,     // 64 B
    sun_exposure: vec4<f32>,    // xyz: 指向太阳的单位向量（世界空间）; w: 曝光倍率
    camera_position: vec4<f32>, // xyz: 相机世界位置（米）; w: 降水权重 (+雨 / -雪)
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
fn contact_ao(aux: f32) -> f32 {
    if (scene.ambient_occlusion.w < 0.5) { return 1.0; }
    return mix(0.55, 1.0, smoothstep(0.0, 0.5, aux));
}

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
    let ground = sky * biome.bounce_and_tint.rgb;
    return mix(ground, sky, 0.5 + 0.5 * n.y);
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
    let mie = pow(sun_align, 6.0) * 0.46 + pow(sun_align, 2.0) * 0.16;
    let golden_w = (1.0 - smoothstep(0.04, 0.34, sun_dir.y)) * smoothstep(-0.05, 0.06, sun_dir.y);
    let warm_amber = mix(scene.sun_color_intensity.rgb * 0.88, srgb_to_linear(vec3<f32>(1.00, 0.66, 0.32)) * 1.15, golden_w * 0.78);
    let fog_col = mix(scene.fog_color_density.rgb, warm_amber, clamp(mie * clamp(sun_dir.y * 3.0 + 0.35, 0.0, 1.0) + golden_w * 0.28 * pow(sun_align, 1.5), 0.0, 0.92));
    let h = max(wp.y - scene.fog_params.z, 0.0);
    // V34: Valley haze hugs low elevations while towering mountain peaks pierce cleanly into crisp alpine air
    let valley_weight = exp(-max(scene.fog_params.y, 0.0038) * h);
    let high_air_weight = 0.24 * exp(-0.00055 * h);
    let weight = max(valley_weight, high_air_weight);
    let amount = clamp(1.0 - exp(-max(dist - scene.fog_params.x, 0.0) * (scene.fog_color_density.w * biome.sky_zenith.w) * weight), 0.0, 0.86);
    return mix(fog_col, color, 1.0 - amount);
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

// ---- V29/V30/V31: Shared C2 Gradient Noise & Outer-Ring 3D Vertex Mountain Relief ----
fn vs_hash22(p: vec2<f32>) -> vec2<f32> {
    var p3 = fract(vec3<f32>(p.x, p.y, p.x) * vec3<f32>(0.1031, 0.1030, 0.0973));
    p3 += dot(p3, p3.yzx + vec3<f32>(33.33));
    let h = fract((p3.xx + p3.yz) * p3.zy);
    let ang = h.x * 6.2831853 + h.y * 1.7320508;
    return vec2<f32>(cos(ang), sin(ang));
}

fn vs_gnoise(p: vec2<f32>) -> f32 {
    let i = floor(p);
    let f = fract(p);
    let u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
    let va = dot(vs_hash22(i), f);
    let vb = dot(vs_hash22(i + vec2<f32>(1.0, 0.0)), f - vec2<f32>(1.0, 0.0));
    let vc = dot(vs_hash22(i + vec2<f32>(0.0, 1.0)), f - vec2<f32>(0.0, 1.0));
    let vd = dot(vs_hash22(i + vec2<f32>(1.0, 1.0)), f - vec2<f32>(1.0, 1.0));
    return clamp(0.5 + 0.72 * mix(mix(va, vb, u.x), mix(vc, vd, u.x), u.y), 0.0, 1.0);
}

// V34: Monumental Great Barrier Massif + Migratory Valley Pass + Flanking Ranges
// Strictly 0.0 inside r <= 740 m (preserves 100% of surveyed Finland DEM core, shoreline & props)
// and 0.0 on water (base_y <= 80.5 m).
fn outer_mountain_lift(xz: vec2<f32>, base_y: f32) -> f32 {
    let r = length(xz);
    let land_env = smoothstep(80.5, 85.0, base_y);
    let ring_in = smoothstep(740.0, 1420.0, r);
    let edge_r = max(abs(xz.x), abs(xz.y));
    let ring_out = 1.0 - smoothstep(3900.0, 4500.0, edge_r);
    let env = land_env * ring_in * ring_out;
    if (env <= 0.0005) { return 0.0; }

    let rot = mat2x2<f32>(0.80, -0.60, 0.60, 0.80);
    let w1 = vs_gnoise(xz * 0.00052 + vec2<f32>(4.1, -7.3)) - 0.5;
    let w2 = vs_gnoise(xz * 0.00052 + vec2<f32>(-9.5, 3.8)) - 0.5;
    let pw = xz * 0.00088 + vec2<f32>(w1, w2) * 1.55;

    // 3-octave ridged multifractal mountain spines (sharp arêtes & carved valleys)
    let r1 = 1.0 - abs(vs_gnoise(pw) * 2.0 - 1.0);
    let p2 = rot * pw * 2.12 + vec2<f32>(13.2, -6.7);
    let r2 = 1.0 - abs(vs_gnoise(p2) * 2.0 - 1.0);
    let p3 = rot * p2 * 2.08 + vec2<f32>(-8.4, 15.1);
    let r3 = 1.0 - abs(vs_gnoise(p3) * 2.0 - 1.0);
    let ridged = r1 * r1 * 0.56 + r2 * r2 * 0.29 + r3 * r3 * 0.15;

    // V34 Sculpted Pyramidal Hero Peaks + Sweeping Saddle Cols + Layered Foreground Foothills
    let d_grand = length(vec2<f32>((xz.x - 760.0) / 1080.0, (xz.y + 2520.0) / 960.0));
    let d_west  = length(vec2<f32>((xz.x + 1380.0) / 980.0, (xz.y + 2280.0) / 880.0));
    let d_east  = length(vec2<f32>((xz.x - 2450.0) / 960.0, (xz.y + 2750.0) / 920.0));
    let d_south = length(vec2<f32>((xz.x + 620.0) / 1150.0, (xz.y - 2650.0) / 980.0));
    let p_grand = exp(-d_grand * 1.18) * (1.0 - smoothstep(1.35, 2.35, d_grand));
    let p_west  = exp(-d_west  * 1.22) * (1.0 - smoothstep(1.30, 2.25, d_west)) * 0.84;
    let p_east  = exp(-d_east  * 1.25) * (1.0 - smoothstep(1.25, 2.20, d_east)) * 0.78;
    let p_south = exp(-d_south * 1.20) * (1.0 - smoothstep(1.30, 2.25, d_south)) * 0.72;
    let peaks = max(max(p_grand, p_west), max(p_east, p_south));

    let spine_z = -2480.0 + sin(xz.x * 0.00085) * 280.0;
    let dz_spine = (xz.y - spine_z) / 760.0;
    let pass_dx = (xz.x + 280.0) / 460.0;
    let pass_cut = 1.0 - 0.56 * exp(-pass_dx * pass_dx);
    let spine_col = exp(-dz_spine * dz_spine) * smoothstep(0.0, -900.0, xz.y) * pass_cut * 0.44;
    let foothill_band = exp(-pow((r - 1480.0) / 520.0, 2.0)) * 0.28;
    let outer_ring = exp(-pow((r - 2850.0) / 780.0, 2.0)) * 0.36;

    let arid_w = biome.biome_fx.x;
    let snow_w = biome.biome_fx.y;
    let ridge_s = biome.biome_fx.z;
    let mesa = floor(ridged * 4.0) / 4.0 + smoothstep(0.0, 0.35, fract(ridged * 4.0)) * 0.25;
    let detail = mix(ridged, mesa, arid_w * 0.42);
    let dune_wave = pow(0.5 + 0.5 * sin(xz.x * 0.0038 + xz.y * 0.0024 + w1 * 4.2), 1.5);

    // V35: Winding U-shaped glacial trough slicing through the migratory pass down to the plain
    let valley_cx = -280.0 + sin(xz.y * 0.0014) * 230.0 + cos(xz.y * 0.0007) * 90.0;
    let v_dx = abs(xz.x - valley_cx);
    let valley_u = smoothstep(135.0, 520.0, v_dx);
    let valley_env = smoothstep(0.0, -780.0, xz.y);
    let valley_carve = mix(1.0, 0.16 + 0.84 * valley_u, valley_env);

    let hero_amp = 620.0 + ridge_s * 760.0 + (ridge_s * snow_w) * 580.0;
    let base_form = max(max(peaks, spine_col), max(outer_ring, foothill_band)) * valley_carve;
    let lift = base_form * (0.56 + 0.64 * detail) * hero_amp + dune_wave * 115.0 * arid_w;
    return lift * env;
}

@vertex
fn vs_main(input: VertexInput) -> VertexOutput {
    var output: VertexOutput;
    var pos = input.position;
    var norm = normalize(input.normal);
    let lift0 = outer_mountain_lift(pos.xz, pos.y);
    if (lift0 > 0.01) {
        let eps = 36.0;
        let lift_x = outer_mountain_lift(pos.xz + vec2<f32>(eps, 0.0), pos.y);
        let lift_z = outer_mountain_lift(pos.xz + vec2<f32>(0.0, eps), pos.y);
        pos.y += lift0;
        norm = normalize(norm + vec3<f32>((lift0 - lift_x) / eps, 0.0, (lift0 - lift_z) / eps));
    }
    output.clip_position = camera.view_proj * vec4<f32>(pos, 1.0);
    output.normal = norm;
    output.color = input.color;
    output.world_position = pos;
    output.aux = input.aux;
    return output;
}

fn fresnel_rim(n: vec3<f32>, view_dir: vec3<f32>, strength: f32) -> f32 {
    let f = pow(1.0 - max(dot(n, view_dir), 0.0), 3.0);
    return f * strength;
}

const RIM_STRENGTH: f32 = 0.02;
const BAND_LOW_M: f32 = 79.25;
const BAND_MID_M: f32 = 88.172;
const BAND_HIGH_M: f32 = 110.012;
const BAND_ROCK_M: f32 = 118.281;
const SLOPE_GENTLE: f32 = 0.00020;
const SLOPE_STEEP: f32 = 0.00219;
const SLOPE_ROCK: f32 = 0.00780;
const LOW_BAND_JITTER_M: f32 = 6.0;

// ---- V29/V30: C2 梯度噪声 + 黄金角旋转 FBM + 严格奈奎斯特频带限制 ----------
fn hash22(p: vec2<f32>) -> vec2<f32> {
    var p3 = fract(vec3<f32>(p.x, p.y, p.x) * vec3<f32>(0.1031, 0.1030, 0.0973));
    p3 += dot(p3, p3.yzx + vec3<f32>(33.33));
    let h = fract((p3.xx + p3.yz) * p3.zy);
    let ang = h.x * 6.2831853 + h.y * 1.7320508;
    return vec2<f32>(cos(ang), sin(ang));
}

fn gnoise(p: vec2<f32>) -> f32 {
    let i = floor(p);
    let f = fract(p);
    let u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
    let ga = hash22(i + vec2<f32>(0.0, 0.0));
    let gb = hash22(i + vec2<f32>(1.0, 0.0));
    let gc = hash22(i + vec2<f32>(0.0, 1.0));
    let gd = hash22(i + vec2<f32>(1.0, 1.0));
    let va = dot(ga, f - vec2<f32>(0.0, 0.0));
    let vb = dot(gb, f - vec2<f32>(1.0, 0.0));
    let vc = dot(gc, f - vec2<f32>(0.0, 1.0));
    let vd = dot(gd, f - vec2<f32>(1.0, 1.0));
    let v = mix(mix(va, vb, u.x), mix(vc, vd, u.x), u.y);
    return clamp(0.5 + 0.72 * v, 0.0, 1.0);
}

fn nyq(freq: f32, fp: f32) -> f32 {
    return 1.0 - smoothstep(0.16, 0.44, freq * fp);
}

fn fbm3_aa(xz: vec2<f32>, base_freq: f32, fp: f32) -> f32 {
    let rot = mat2x2<f32>(0.80, -0.60, 0.60, 0.80);
    var p = xz * base_freq;
    var f = base_freq;
    var acc = 0.0;
    var w_sum = 0.0;

    let w0 = 0.54 * nyq(f, fp);
    acc += (gnoise(p) - 0.5) * w0;
    w_sum += 0.54;

    p = rot * p * 2.07 + vec2<f32>(13.7, -9.2);
    f *= 2.07;
    let w1 = 0.30 * nyq(f, fp);
    if (w1 > 0.005) { acc += (gnoise(p) - 0.5) * w1; }
    w_sum += 0.30;

    p = rot * p * 2.11 + vec2<f32>(-7.4, 19.1);
    f *= 2.11;
    let w2 = 0.16 * nyq(f, fp);
    if (w2 > 0.005) { acc += (gnoise(p) - 0.5) * w2; }
    w_sum += 0.16;

    return clamp(0.5 + acc / max(w_sum, 0.001), 0.0, 1.0);
}

// World-space cumulus density field (shared scale/drift with sky.wgsl 3D cloud deck at y = 460..720 m)
fn cloud_deck_density(xz: vec2<f32>) -> f32 {
    let drift = vec2<f32>(scene.time_params.x * 4.2, scene.time_params.x * 1.8);
    let q = (xz + drift) * 0.00145;
    let w = gnoise(q * 0.72 + vec2<f32>(3.1, -5.4)) - 0.5;
    let n1 = gnoise(q + vec2<f32>(w * 0.85, -w * 0.70));
    let n2 = gnoise(q * 2.15 + vec2<f32>(11.2, 4.8));
    let n3 = gnoise(q * 4.40 + vec2<f32>(-6.7, 13.5));
    let raw = n1 * 0.56 + n2 * 0.29 + n3 * 0.15;
    let c_th = clamp(0.52 - biome.sky_horizon.w * 0.16, 0.28, 0.72);
    return smoothstep(c_th, c_th + 0.22, raw);
}

// V28/V29: Organic macro geographic relief heightfield (45m / 115m / 240m)
fn geo_relief(xz: vec2<f32>, ridge_scale: f32, arid_w: f32) -> f32 {
    let rot = mat2x2<f32>(0.80, -0.60, 0.60, 0.80);
    let w1 = gnoise(xz * 0.0038 + vec2<f32>(3.7, -8.1));
    let w2 = gnoise(xz * 0.0038 + vec2<f32>(-11.2, 6.4));
    let p_warp = xz * 0.0078 + vec2<f32>((w1 - 0.5) * 2.4, (w2 - 0.5) * 2.4);
    let r1 = 1.0 - abs(gnoise(p_warp) * 2.0 - 1.0);
    let p2 = rot * p_warp * 2.18 + vec2<f32>(11.4, -5.2);
    let r2 = 1.0 - abs(gnoise(p2) * 2.0 - 1.0);
    let p3 = rot * p2 * 2.12 + vec2<f32>(-7.3, 14.8);
    let r3 = 1.0 - abs(gnoise(p3) * 2.0 - 1.0);
    let mountain_h = (r1 * r1 * 0.56 + r2 * r2 * 0.30 + r3 * r3 * 0.14) * (10.0 + 34.0 * ridge_scale);
    let dune_p = xz.x * 0.022 + xz.y * 0.014 + (w1 - 0.5) * 4.2;
    let dune_h = pow(0.5 + 0.5 * sin(dune_p), 1.6) * 16.0 * arid_w;
    return mountain_h + dune_h;
}

// V47: Seamless 3x3 Voronoi cellular edge distance (x = edge distance d2-d1, y = cell hash ID)
fn voronoi_edge(p: vec2<f32>) -> vec2<f32> {
    let ip = floor(p);
    let fp = fract(p);
    var d1 = 8.0;
    var d2 = 8.0;
    var cid = 0.0;
    for (var oy: i32 = -1; oy <= 1; oy++) {
        for (var ox: i32 = -1; ox <= 1; ox++) {
            let cell = ip + vec2<f32>(f32(ox), f32(oy));
            let rx = fract(sin(dot(cell, vec2<f32>(127.1, 311.7))) * 43758.5453);
            let ry = fract(sin(dot(cell + vec2<f32>(37.2, 17.9), vec2<f32>(269.5, 183.3))) * 43758.5453);
            let diff = vec2<f32>(f32(ox) + rx * 0.78 + 0.11, f32(oy) + ry * 0.78 + 0.11) - fp;
            let d = length(diff);
            if (d < d1) {
                d2 = d1;
                d1 = d;
                cid = rx;
            } else if (d < d2) {
                d2 = d;
            }
        }
    }
    return vec2<f32>(d2 - d1, cid);
}

@fragment
fn fs_main(input: VertexOutput) -> @location(0) vec4<f32> {
    let world = input.world_position;
    let uv = world.xz;
    let normal0 = normalize(input.normal);
    let slope = 1.0 - clamp(normal0.y, 0.0, 1.0);
    let height = world.y;

    let fp = max(length(dpdx(uv)), length(dpdy(uv)));
    let dist_cam = length(world - camera.camera_position.xyz);

    // ---- 1. 多尺度有机域扭曲 -----------------------------------------------
    let macro_wx = gnoise(uv * 0.0055 + vec2<f32>(5.2, -13.1)) - 0.5;
    let macro_wz = gnoise(uv * 0.0055 + vec2<f32>(-17.4, 8.9)) - 0.5;
    let uv_macro = uv + vec2<f32>(macro_wx, macro_wz) * 42.0;

    let mid_wx = (gnoise(uv * 0.042 + vec2<f32>(9.1, 4.7)) - 0.5) * nyq(0.042, fp);
    let mid_wz = (gnoise(uv * 0.042 + vec2<f32>(-6.3, 14.2)) - 0.5) * nyq(0.042, fp);
    let uv_org = uv + vec2<f32>(mid_wx, mid_wz) * 5.2;

    let n_low = fbm3_aa(uv_macro, 0.0042, fp);
    let jitter = (n_low - 0.5) * LOW_BAND_JITTER_M;
    let band_low = BAND_LOW_M + jitter;
    let band_mid = BAND_MID_M + jitter;
    let band_high = BAND_HIGH_M + jitter;
    let band_rock = BAND_ROCK_M + jitter;

    let macro_a = fbm3_aa(uv_macro + vec2<f32>(7.3, -11.2), 0.011, fp);
    let macro_b = fbm3_aa(uv_org + vec2<f32>(macro_a * 24.0, -macro_a * 19.0), 0.032, fp);
    let mid_clump = fbm3_aa(uv_org, 0.14, fp);

    let grass_w = nyq(0.95, fp);
    let fine_w  = nyq(3.2, fp);
    let rot_a = mat2x2<f32>(0.92, -0.39, 0.39, 0.92);
    let rot_b = mat2x2<f32>(0.54, 0.84, -0.84, 0.54);
    var turf_tuft = 0.5;
    var blade_fiber = 0.5;
    if (grass_w > 0.005) {
        let p_a = (rot_a * uv_org) * vec2<f32>(0.85, 2.35);
        let p_b = (rot_b * uv_org) * vec2<f32>(1.15, 2.90);
        let t_raw = gnoise(p_a) * 0.55 + gnoise(p_b + vec2<f32>(11.7, -5.3)) * 0.45;
        turf_tuft = mix(0.5, t_raw, grass_w);
    }
    if (fine_w > 0.005) {
        let pf1 = (rot_a * uv) * vec2<f32>(3.2, 11.5);
        let pf2 = (rot_b * uv) * vec2<f32>(4.1, 13.0);
        let f_raw = gnoise(pf1) * 0.55 + gnoise(pf2 + vec2<f32>(23.1, 7.8)) * 0.45;
        blade_fiber = mix(0.5, f_raw, fine_w);
    }

    // ---- 2. 生态分带与真实北欧条带沼泽 (Aapa Mire) -------------------------
    let meadow = biome.ground_main.rgb;
    let wetland = biome.ground_low.rgb;
    let shallow = biome.ground_high.rgb;
    let rock = biome.ground_slope.rgb;

    let low_height = 1.0 - smoothstep(band_low, band_mid, height);
    let gentle_ground = 1.0 - smoothstep(SLOPE_GENTLE, SLOPE_STEEP, slope);
    let visual_wetness = low_height * gentle_ground * biome.ground_low.w;
    let pale_band = (1.0 - smoothstep(band_low - 2.0, band_mid, height)) * gentle_ground;
    let arid_strength = clamp(biome.bounce_and_tint.w * 3.2, 0.0, 1.0);

    let rock_bias = biome.ground_slope.w;
    let rock_factor = clamp(
        smoothstep(SLOPE_STEEP * (1.0 - 0.55 * rock_bias), SLOPE_ROCK, slope)
        * mix(smoothstep(band_high, band_rock, height), 1.0, rock_bias * 0.85)
        + rock_bias * 0.35 * smoothstep(SLOPE_GENTLE, SLOPE_STEEP, slope),
        0.0, 1.0);

    let lush_meadow = meadow * vec3<f32>(0.74, 0.92, 0.68);
    let sunlit_straw = mix(meadow * 1.22, shallow * 1.08, 0.62);
    let mossy_shade = mix(meadow * 0.56, wetland * 0.92, 0.48);

    var albedo = mix(lush_meadow, meadow, smoothstep(0.22, 0.78, macro_a));
    albedo = mix(albedo, sunlit_straw, smoothstep(0.42, 0.80, macro_b * 0.60 + mid_clump * 0.40) * 0.62);
    albedo = mix(albedo, mossy_shade, smoothstep(0.52, 0.84, 1.0 - mid_clump) * 0.44);
    let near_clump = fbm3_aa(uv_org + vec2<f32>(-14.2, 8.6), 0.42, fp);
    albedo = mix(albedo, sunlit_straw * 0.94, smoothstep(0.54, 0.85, near_clump * 0.6 + turf_tuft * 0.4) * 0.42 * nyq(0.42, fp));
    albedo = mix(albedo, mossy_shade * 0.82, smoothstep(0.50, 0.84, 1.0 - near_clump) * 0.44 * nyq(0.42, fp));
    // Rich micro-clover & mossy turf grain at 0..45 m so soil between grass tufts never looks smooth or bare
    let micro_turf_w = nyq(5.8, fp) * (1.0 - smoothstep(18.0, 48.0, dist_cam));
    if (micro_turf_w > 0.005) {
        let clover = gnoise(uv * 6.4 + vec2<f32>(3.7, -8.2)) * 0.58 + gnoise(uv * 15.5 + vec2<f32>(-11.4, 5.1)) * 0.42;
        let rich_moss = meadow * vec3<f32>(0.58, 0.88, 0.46);
        albedo = mix(albedo, rich_moss, smoothstep(0.32, 0.76, clover) * 0.36 * micro_turf_w);
        albedo *= (1.0 + (clover - 0.5) * 0.30 * micro_turf_w);
    }
    albedo *= (1.0 + (blade_fiber - 0.5) * 0.32);

    let bog_flow_uv = vec2<f32>(uv_macro.x * 0.72 + uv_macro.y * 0.35, uv_macro.y * 1.35 - uv_macro.x * 0.25);
    let bog_macro = fbm3_aa(bog_flow_uv + vec2<f32>(29.4, -18.7), 0.015, fp);
    let bog_mid_w = 0.26 * (1.0 - smoothstep(0.35, 1.15, fp));
    let bog_mid = fbm3_aa(uv_org + vec2<f32>(-11.2, 33.6), 0.062, fp);
    let bog_field = mix(bog_macro, bog_mid, bog_mid_w);

    let marsh_mask = clamp(visual_wetness * (0.76 + 0.38 * (1.0 - macro_b)), 0.0, 1.0) * (1.0 - arid_strength * 0.85);
    let bog_pool_mask = marsh_mask * (1.0 - smoothstep(0.30, 0.43, bog_field));
    let collar_soft = mix(1.0, 0.48, smoothstep(0.35, 1.25, fp));
    let bog_mud_collar = marsh_mask * smoothstep(0.28, 0.40, bog_field) * (1.0 - smoothstep(0.44, 0.56, bog_field)) * collar_soft;
    let bog_hummock = marsh_mask * smoothstep(0.50, 0.74, bog_field);

    let peat_mud_col = mix(wetland * 0.58, vec3<f32>(0.18, 0.145, 0.105), 0.52);
    let sphagnum_col = mix(wetland * 1.15, vec3<f32>(0.39, 0.33, 0.16), smoothstep(0.42, 0.78, mid_clump * 0.55 + macro_a * 0.45) * 0.65);
    let bog_pool_col = mix(biome.water_shallow.rgb * 0.50, vec3<f32>(0.08, 0.105, 0.088), 0.52);

    albedo = mix(albedo, sphagnum_col, bog_hummock * 0.74);
    albedo = mix(albedo, peat_mud_col, bog_mud_collar * 0.82);
    albedo = mix(albedo, bog_pool_col, bog_pool_mask * 0.92);

    albedo = mix(albedo, shallow, pale_band * (1.0 - bog_pool_mask) * 0.56);
    albedo = mix(albedo, rock, rock_factor);

    let strata_aa = nyq(0.08, fp);
    let strata_warp = world.y * (2.2 + biome.biome_fx.z * 1.4) + macro_a * 3.4 + (mid_clump - 0.5) * 2.2 * strata_aa;
    let strata_band = 0.5 + 0.5 * sin(strata_warp);
    let gully_raw = 1.0 - smoothstep(0.0, 0.24, abs(gnoise(vec2<f32>(world.x * 0.11 + world.z * 0.09, world.y * 0.05)) * 2.0 - 1.0));
    let gully = gully_raw * nyq(0.11, fp);
    albedo = mix(albedo, albedo * mix(0.76, 1.18, strata_band) * (1.0 - gully * 0.22), rock_factor * (0.42 + 0.36 * biome.biome_fx.z));

    // 多群系宏观地貌（含 5ed3984 萨赫勒辫状河道、尼罗河绿洲、阿尔卑斯落叶松、喀斯特红土）
    let nile_oasis = smoothstep(0.70, 0.95, biome.biome_fx.x) * (1.0 - smoothstep(80.5, 85.2, height + (macro_a - 0.5) * 2.4));
    let oasis_green = mix(vec3<f32>(0.11, 0.27, 0.09), vec3<f32>(0.22, 0.38, 0.14), mid_clump);
    albedo = mix(albedo, oasis_green, nile_oasis * 0.82);

    let sahel_w = smoothstep(0.50, 0.72, biome.biome_fx.x) * (1.0 - smoothstep(-0.72, -0.45, biome.biome_fx.w));
    let braid_v = (1.0 - smoothstep(0.0, 0.18, abs(gnoise(uv_macro * 0.026 + vec2<f32>(macro_a * 2.4, -macro_b * 1.9)) * 2.0 - 1.0))) * nyq(0.026, fp);
    let delta_vein = sahel_w * braid_v * (1.0 - smoothstep(81.0, 92.0, height));
    albedo = mix(albedo, vec3<f32>(0.24, 0.38, 0.17), delta_vein * 0.62);

    let alpine_w = smoothstep(0.60, 0.80, biome.biome_fx.y) * smoothstep(0.80, 0.98, biome.biome_fx.z);
    let larch_band = alpine_w * smoothstep(80.5, 86.0, height) * (1.0 - smoothstep(106.0, 122.0, height)) * (1.0 - rock_factor * 0.75);
    let larch_mix = smoothstep(0.32, 0.76, fbm3_aa(uv_org + vec2<f32>(4.2, -9.1), 0.085, fp));
    let larch_col = mix(vec3<f32>(0.14, 0.22, 0.11), vec3<f32>(0.76, 0.44, 0.08), larch_mix);
    albedo = mix(albedo, larch_col, larch_band * 0.68);

    let karst_w = smoothstep(0.75, 0.98, biome.biome_fx.w) * smoothstep(0.60, 0.78, biome.biome_fx.z);
    let terra_rossa = karst_w * smoothstep(0.58, 0.84, macro_b) * (1.0 - rock_factor * 0.55);
    albedo = mix(albedo, vec3<f32>(0.46, 0.22, 0.13), terra_rossa * 0.46);

    // V47 + V48: Masterpiece 8-Biome Ground Micro-Architecture + High-Altitude Aerial Earth Mosaic & Floodplain Oxbow Scars
    let poly_aa = nyq(0.065, fp);
    let tundra_w = smoothstep(0.50, 0.85, biome.biome_fx.y) * (1.0 - smoothstep(0.55, 0.80, biome.biome_fx.z)) * (1.0 - rock_factor);
    let boreal_w = (1.0 - smoothstep(0.15, 0.40, biome.biome_fx.x)) * (1.0 - smoothstep(0.45, 0.72, biome.biome_fx.y)) * (1.0 - rock_factor);
    let wadden_w = smoothstep(-0.45, -0.82, biome.biome_fx.w) * (1.0 - smoothstep(0.28, 0.52, biome.biome_fx.x));
    var v47_trough_wet = 0.0;
    var v47_ao = 1.0;
    var v47_nx = 0.0;
    var v47_nz = 0.0;

    // V48: High-Altitude Aerial Earth Mosaic (soft-feathered forest clearings, dark spruce stands, sedge fens & meandering oxbow scars)
    let r_v48 = length(world.xz);
    if (r_v48 > 180.0 && height > 79.5 && height < 145.0 && normal0.y > 0.86 && biome.biome_fx.x < 0.45) {
        let aerial_env = smoothstep(180.0, 420.0, r_v48) * (1.0 - smoothstep(115.0, 145.0, height)) * (1.0 - biome.biome_fx.x * 2.0);
        let pv_uv = world.xz * 0.0028 + vec2<f32>((macro_a - 0.5) * 0.88, (macro_b - 0.5) * 0.88);
        let pv = voronoi_edge(pv_uv);
        let edge_soft = smoothstep(0.0, 0.16, pv.x + (mid_clump - 0.5) * 0.08);
        let hedgerow = (1.0 - smoothstep(0.015, 0.085, pv.x)) * smoothstep(0.35, 0.75, macro_a);
        let spruce_st = vec3<f32>(0.085, 0.155, 0.072);
        let golden_cl = vec3<f32>(0.33, 0.28, 0.13);
        let fen_ol    = vec3<f32>(0.14, 0.20, 0.095);
        let patch_col = mix(mix(spruce_st, fen_ol, smoothstep(0.22, 0.52, pv.y)), golden_cl, smoothstep(0.62, 0.86, pv.y));
        albedo = mix(albedo, patch_col * (0.82 + 0.34 * mid_clump), aerial_env * edge_soft * 0.44 * (1.0 - tundra_w * 0.65));
        albedo = mix(albedo, spruce_st * 0.75, hedgerow * aerial_env * 0.38 * (1.0 - tundra_w * 0.75));

        if (height < 96.0) {
            let flat_fp = (1.0 - smoothstep(86.0, 96.0, height)) * aerial_env;
            let ox_x = sin(world.z * 0.0032 + 0.6) * 340.0 + cos(world.z * 0.0068) * 115.0 + (macro_b - 0.5) * 140.0;
            let d_ox = abs(world.x - ox_x);
            let ox_seg = smoothstep(0.46, 0.74, fbm3_aa(world.xz * 0.0024 + vec2<f32>(3.1, -2.7), 1.0, fp));
            let ox_pool = (1.0 - smoothstep(9.0, 24.0, d_ox)) * ox_seg * flat_fp;
            let ox_bank = smoothstep(18.0, 42.0, d_ox) * (1.0 - smoothstep(42.0, 88.0, d_ox)) * ox_seg * flat_fp;
            albedo = mix(albedo, vec3<f32>(0.32, 0.29, 0.20), ox_bank * (0.5 + 0.5 * sin(d_ox * 0.16 + mid_clump * 3.5)) * 0.28);
            albedo = mix(albedo, vec3<f32>(0.07, 0.11, 0.10), ox_pool * 0.82);
            v47_trough_wet += ox_pool * 1.05;
        }
    }

    // 1) V47 Arctic Tundra: organic domain-warped Voronoi permafrost ice-wedge polygons
    if (tundra_w > 0.02 && poly_aa > 0.01) {
        let vp_uv = uv_org * 0.058 + vec2<f32>((macro_a - 0.5) * 0.92, (macro_b - 0.5) * 0.92);
        let ve = voronoi_edge(vp_uv);
        let ve_x = voronoi_edge(vp_uv + vec2<f32>(0.028, 0.0));
        let ve_z = voronoi_edge(vp_uv + vec2<f32>(0.0, 0.028));
        let trough = (1.0 - smoothstep(0.02, 0.14, ve.x)) * poly_aa;
        let rim = smoothstep(0.06, 0.18, ve.x) * (1.0 - smoothstep(0.22, 0.40, ve.x)) * poly_aa;
        let flood_mod = smoothstep(0.32, 0.68, macro_b);
        let lichen_col = mix(vec3<f32>(0.24, 0.27, 0.16), vec3<f32>(0.42, 0.38, 0.25), smoothstep(0.22, 0.78, ve.y));
        let rust_rim = vec3<f32>(0.34, 0.20, 0.11);
        let peat_tr = vec3<f32>(0.08, 0.09, 0.08);
        albedo = mix(albedo, lichen_col, tundra_w * 0.55 * poly_aa);
        albedo = mix(albedo, rust_rim, rim * tundra_w * 0.58);
        albedo = mix(albedo, peat_tr, trough * tundra_w * 0.82);
        v47_trough_wet += trough * tundra_w * (0.35 + 0.65 * flood_mod);
        v47_ao *= mix(1.0, 0.60 + 0.44 * smoothstep(0.0, 0.20, ve.x), tundra_w * poly_aa);
        let h_t0 = smoothstep(0.06, 0.18, ve.x) * 0.22 - (1.0 - smoothstep(0.02, 0.14, ve.x)) * 0.20;
        let h_tx = smoothstep(0.06, 0.18, ve_x.x) * 0.22 - (1.0 - smoothstep(0.02, 0.14, ve_x.x)) * 0.20;
        let h_tz = smoothstep(0.06, 0.18, ve_z.x) * 0.22 - (1.0 - smoothstep(0.02, 0.14, ve_z.x)) * 0.20;
        v47_nx += (h_t0 - h_tx) * 1.45 * tundra_w * poly_aa;
        v47_nz += (h_t0 - h_tz) * 1.45 * tundra_w * poly_aa;
    }

    // 2) V47 Finland Boreal & Temperate: mossy glacial erratic granite outcrops + heather/tussock richness
    let bld_aa = nyq(0.085, fp);
    if (boreal_w > 0.02 && bld_aa > 0.01 && height > 80.2) {
        let bv = voronoi_edge(uv_org * 0.075 + vec2<f32>(macro_a * 0.8, -macro_b * 0.6));
        let bld_mask = smoothstep(0.56, 0.78, mid_clump) * smoothstep(0.22, 0.52, bv.x) * boreal_w * bld_aa * (1.0 - bog_pool_mask);
        let gran_col = mix(vec3<f32>(0.26, 0.27, 0.25), vec3<f32>(0.36, 0.35, 0.32), turf_tuft);
        albedo = mix(albedo, gran_col, bld_mask * 0.72);
        let heath = vec3<f32>(0.30, 0.21, 0.12);
        albedo = mix(albedo, heath, smoothstep(0.55, 0.85, macro_b) * smoothstep(0.40, 0.78, mid_clump) * boreal_w * 0.34);
        v47_ao *= (1.0 - bld_mask * 0.18);
    }

    // 3) V47 Wadden Sea Intertidal: smoothly banked branching dendritic mudflat creeks + ebb-tide silt ripples
    let riv_aa = nyq(0.048, fp);
    let creek_raw = abs(fbm3_aa(uv_org * 0.052 + vec2<f32>(macro_a * 1.9, -macro_b * 1.7), 1.0, fp) - 0.5);
    let rivulet = (1.0 - smoothstep(0.014, 0.082, creek_raw)) * max(visual_wetness, wadden_w * 0.92) * riv_aa;
    if (wadden_w > 0.02) {
        let silt_wet = mix(vec3<f32>(0.17, 0.16, 0.14), vec3<f32>(0.30, 0.27, 0.23), mid_clump);
        let cordgrass = vec3<f32>(0.21, 0.26, 0.14);
        let marsh_h = smoothstep(0.54, 0.74, macro_a) * (1.0 - rivulet);
        albedo = mix(albedo, mix(silt_wet, cordgrass, marsh_h * 0.82), wadden_w * 0.62);
        let e_rip_aa = nyq(0.65, fp);
        let e_rip = cos(world.x * 1.05 - world.z * 0.68 + mid_clump * 3.5) * 0.14 * wadden_w * (1.0 - marsh_h) * (1.0 - rivulet) * e_rip_aa;
        v47_nx += e_rip;
        v47_nz -= e_rip * 0.65;
        v47_trough_wet += (1.0 - marsh_h) * wadden_w * 0.55;
    }
    albedo = mix(albedo, wetland * 0.58, clamp(rivulet * 0.52, 0.0, 0.62));

    let snow_cap_enable = smoothstep(0.66, 0.78, biome.ground_high.b);
    let snow_mask = snow_cap_enable * smoothstep(band_high - 4.0, band_rock + 6.0, height) * (1.0 - smoothstep(SLOPE_STEEP, SLOPE_ROCK * 1.4, slope));
    albedo = mix(albedo, biome.ground_high.rgb * 1.08, snow_mask * 0.85);
    albedo *= input.color;

    // ---- 3. 物理微地形与宏观山脊解析法线 -----------------------------------
    let mid_n_w = nyq(0.14, fp);
    let m_step = 1.1;
    var mid_nx = 0.0;
    var mid_nz = 0.0;
    if (mid_n_w > 0.005) {
        let mh0 = gnoise(uv_org * 0.14);
        let mhx = gnoise((uv_org + vec2<f32>(m_step, 0.0)) * 0.14);
        let mhz = gnoise((uv_org + vec2<f32>(0.0, m_step)) * 0.14);
        mid_nx = (mh0 - mhx) * 0.36 * mid_n_w;
        mid_nz = (mh0 - mhz) * 0.36 * mid_n_w;
    }

    var micro_nx = 0.0;
    var micro_nz = 0.0;
    if (grass_w > 0.005) {
        let mtap = 0.18;
        let t0 = gnoise((rot_a * uv_org) * vec2<f32>(0.85, 2.35));
        let tx = gnoise((rot_a * (uv_org + vec2<f32>(mtap, 0.0))) * vec2<f32>(0.85, 2.35));
        let tz = gnoise((rot_a * (uv_org + vec2<f32>(0.0, mtap))) * vec2<f32>(0.85, 2.35));
        micro_nx = (t0 - tx) * 0.55 * grass_w;
        micro_nz = (t0 - tz) * 0.55 * grass_w;
    }

    // V47: Dual-scale Sahara/Sahel asymmetric aeolian sand ripples (gentle windward face + steep shaded slip-face)
    let dune_macro_aa = nyq(0.08, fp);
    let dune_rip_aa = nyq(0.55, fp);
    let ph_macro = world.x * 0.075 + world.z * 0.048 + (macro_a - 0.5) * 3.8;
    let macro_dune_grad = cos(ph_macro) * (1.0 + 0.45 * sin(ph_macro)) * 0.24 * arid_strength * dune_macro_aa;
    let ph_rip = world.x * 1.15 + world.z * 0.70 + (mid_clump - 0.5) * 4.2 + sin(ph_macro) * 1.1;
    let asym_rip = (cos(ph_rip + 0.48 * sin(ph_rip)) * (1.0 + 0.48 * cos(ph_rip))) * 0.34 * arid_strength * dune_rip_aa;
    let dune_grad = macro_dune_grad + asym_rip;
    let strata_n = sin(world.y * 2.6 + (mid_clump - 0.5) * 2.4) * 0.16 * smoothstep(SLOPE_GENTLE, SLOPE_ROCK, slope) * strata_aa;

    let geo_fade = smoothstep(79.4, 83.0, height) * (1.0 - smoothstep(2400.0, 4400.0, dist_cam));
    let g_step = 6.5;
    let gh0 = geo_relief(uv, biome.biome_fx.z, biome.biome_fx.x);
    let ghx = geo_relief(uv + vec2<f32>(g_step, 0.0), biome.biome_fx.z, biome.biome_fx.x);
    let ghz = geo_relief(uv + vec2<f32>(0.0, g_step), biome.biome_fx.z, biome.biome_fx.x);
    let g_nx = ((gh0 - ghx) / g_step) * 0.58 * geo_fade;
    let g_nz = ((gh0 - ghz) / g_step) * 0.58 * geo_fade;

    var normal = normalize(normal0
        + vec3<f32>(mid_nx * 1.22 + micro_nx * 1.15 + dune_grad + strata_n + g_nx + v47_nx,
                    0.0,
                    mid_nz * 1.22 + micro_nz * 1.15 + dune_grad * 0.60 + g_nz + v47_nz));
    let pool_calm = clamp(bog_pool_mask * 0.92 + rivulet * 0.65 + v47_trough_wet * 0.78, 0.0, 0.96);
    normal = normalize(mix(normal, vec3<f32>(0.0, 1.0, 0.0), pool_calm));

    // ---- 4. 统一物理光照 + 太阳投影云影 + 山脊自阴影 -----------------------
    let sun_dir = normalize(camera.sun_exposure.xyz);
    let ndotl = max(dot(normal, sun_dir), 0.0);
    let hemi = hemisphere_ambient(normal);
    let view_dir = normalize(world - camera.camera_position.xyz);
    let to_cam_dir = -view_dir;
    let rim = fresnel_rim(normal, view_dir, RIM_STRENGTH);

    albedo = srgb_to_linear(albedo);
    let precip_w = camera.camera_position.w;
    let rain_w = clamp(precip_w, 0.0, 1.0);
    let snow_w = clamp(-precip_w, 0.0, 1.0);
    if (snow_w > 0.02) {
        let sn_n = fbm3_aa(uv_org, 0.18, fp);
        let s_mask = smoothstep(0.68, 0.92, normal.y) * smoothstep(0.28, 0.72, sn_n + snow_w * 0.35) * snow_w;
        albedo = mix(albedo, srgb_to_linear(vec3<f32>(0.88, 0.92, 0.97)), s_mask * 0.78);
    }

    let rain_puddle = rain_w * smoothstep(0.36, 0.72, fbm3_aa(uv_org, 0.22, fp)) * 0.78;
    // V50: Continuous capillary wet-shoreline fringe (79.30..80.85 m) with organic wave-reach modulation
    let shore_reach = 0.45 * macro_b + 0.35 * mid_clump;
    let shore_wet = (1.0 - smoothstep(79.28, 80.52 + shore_reach * 0.48, height))
        * smoothstep(78.80, 79.26, height)
        * smoothstep(0.55, 0.88, normal.y)
        * (1.0 - snow_w * 0.85) * (1.0 - arid_strength * 0.72);
    let wet_surface = clamp(bog_pool_mask * 1.15 + bog_mud_collar * 0.55 + rivulet * 0.85 + rain_puddle + v47_trough_wet * 0.95 + shore_wet * 1.18, 0.0, 1.32) * (1.0 - snow_w * 0.85);
    // Physical porous darkening + richer wet saturation right along swash fringe & fen puddles
    albedo *= (1.0 - wet_surface * 0.24 - shore_wet * 0.16);

    // V39: Physically sun-projected shadow locked 1:1 to V38 3D volumetric cumulus islands (y = 640 m)
    let sun_proj = sun_dir.xz / max(sun_dir.y, 0.22);
    let c_drift = vec2<f32>(scene.time_params.x * 8.5, scene.time_params.x * 3.2);
    let c_pm = (uv + sun_proj * max(640.0 - height, 0.0) + c_drift) * 0.00048;
    let c_wx = vs_gnoise(c_pm * 0.9 + vec2<f32>(3.1, -5.4)) - 0.5;
    let c_wz = vs_gnoise(c_pm * 0.9 + vec2<f32>(-7.2, 4.6)) - 0.5;
    let c_cov = vs_gnoise(c_pm + vec2<f32>(c_wx, c_wz) * 0.65) * 0.68 + vs_gnoise(c_pm * 2.15 + vec2<f32>(11.2, 4.8)) * 0.32;
    let c_th = 0.52 + clamp(biome.sky_horizon.w * 0.12, -0.08, 0.10);
    let cloud_cover = smoothstep(c_th, c_th + 0.15, c_cov);
    let cloud_shadow = mix(1.0, 0.30, cloud_cover);

    let s_dir_xz = sun_dir.xz / max(length(sun_dir.xz), 0.001);
    let sun_slope_tan = clamp(sun_dir.y / max(length(sun_dir.xz), 0.15), 0.12, 1.8);
    var relief_occ = 0.0;
    if (geo_fade > 0.02) {
        let h_s1 = geo_relief(uv + s_dir_xz * 16.0, biome.biome_fx.z, biome.biome_fx.x);
        let h_s2 = geo_relief(uv + s_dir_xz * 42.0, biome.biome_fx.z, biome.biome_fx.x);
        let h_s3 = geo_relief(uv + s_dir_xz * 88.0, biome.biome_fx.z, biome.biome_fx.x);
        let h_s4 = geo_relief(uv + s_dir_xz * 155.0, biome.biome_fx.z, biome.biome_fx.x);
        let d1 = max((h_s1 - gh0) - 16.0 * sun_slope_tan * 0.22, 0.0) * 0.16;
        let d2 = max((h_s2 - gh0) - 42.0 * sun_slope_tan * 0.22, 0.0) * 0.12;
        let d3 = max((h_s3 - gh0) - 88.0 * sun_slope_tan * 0.22, 0.0) * 0.09;
        let d4 = max((h_s4 - gh0) - 155.0 * sun_slope_tan * 0.22, 0.0) * 0.06;
        relief_occ = clamp((d1 + d2 + d3 + d4) * geo_fade, 0.0, 0.68);
    }
    let shad = shadow_factor(world) * cloud_shadow * (1.0 - relief_occ);

    let ndotv = max(dot(normal, to_cam_dir), 0.0);
    let fresnel_schlick = 0.02 + 0.98 * pow(1.0 - ndotv, 5.0);
    // V50: Rich mirror puddle & wet-shore sky reflection (live sunlit cumulus glow + nocturnal aurora emerald shimmer)
    var sky_refl_col = mix(biome.sky_zenith.rgb, biome.sky_horizon.rgb, pow(1.0 - ndotv, 1.8));
    let night_p = 1.0 - smoothstep(-0.04, 0.12, sun_dir.y);
    if (wet_surface > 0.18) {
        let puddle_cloud = smoothstep(c_th, c_th + 0.18, c_cov) * max(sun_dir.y, 0.0);
        sky_refl_col = mix(sky_refl_col, srgb_to_linear(vec3<f32>(0.90, 0.92, 0.96)), puddle_cloud * 0.34);
        if (night_p > 0.01) {
            let aur_p = smoothstep(0.06, 0.42, max(biome.biome_fx.y, biome.biome_fx.z * 0.65)) * (1.0 - biome.biome_fx.x * 0.92);
            let aur_wave = 0.5 + 0.5 * sin(uv.x * 0.08 + uv.y * 0.05 + scene.time_params.x * 0.25);
            sky_refl_col += srgb_to_linear(vec3<f32>(0.08, 0.54, 0.36)) * aur_p * aur_wave * night_p * 0.42;
        }
    }
    let half_t = normalize(sun_dir + to_cam_dir);
    let ndoth = max(dot(normal, half_t), 0.0);
    let spec_exp = mix(42.0, 185.0, clamp(bog_pool_mask + shore_wet * 0.85 + rain_w * 0.5, 0.0, 1.0));
    let wet_spec = pow(ndoth, spec_exp) * wet_surface * (0.30 + bog_pool_mask * 0.55 + shore_wet * 0.65 + rain_w * 0.35) * shad;

    let glint_aa = nyq(10.0, fp);
    let glint_cell = gnoise(uv * 10.5 + vec2<f32>(camera.camera_position.x * 0.04, camera.camera_position.z * 0.04));
    let sparkle = smoothstep(0.84, 0.96, glint_cell) * pow(ndoth, 64.0) * glint_aa * shad;
    let sand_sparkle = sparkle * biome.biome_fx.x * 0.42;
    let snow_sparkle = sparkle * (snow_mask + biome.biome_fx.y * 0.35) * 0.60;

    // V42+V50: Tactile Voronoi rounded river-cobbles, wet interstitial sand & glossy swash film along shoreline
    var shore_glint = 0.0;
    var cob_ao = 1.0;
    if (dist_cam < 135.0 && height > 79.10 && height < 82.4) {
        let sh_env = (1.0 - smoothstep(79.65, 82.2, height)) * (1.0 - smoothstep(48.0, 135.0, dist_cam)) * smoothstep(0.62, 0.90, normal.y);
        if (sh_env > 0.01) {
            let peb_aa = nyq(3.8, fp);
            let pv = voronoi_edge(uv * 3.8 + vec2<f32>(1.7, -4.2));
            let pv_sm = voronoi_edge(uv * 8.6 + vec2<f32>(-6.3, 2.9));
            let cob_dome = smoothstep(0.02, 0.24, pv.x) * (0.72 + 0.28 * smoothstep(0.02, 0.20, pv_sm.x));
            let mineral = pv.y;
            let cob_granite = srgb_to_linear(vec3<f32>(0.36, 0.35, 0.33));
            let cob_ochre   = srgb_to_linear(vec3<f32>(0.44, 0.36, 0.26));
            let cob_basalt  = srgb_to_linear(vec3<f32>(0.16, 0.17, 0.18));
            let stone_col = mix(mix(cob_basalt, cob_granite, smoothstep(0.15, 0.62, mineral)), cob_ochre, smoothstep(0.66, 0.92, mineral));
            let wet_sand  = srgb_to_linear(vec3<f32>(0.15, 0.135, 0.11));
            let wet_zone = 1.0 - smoothstep(79.32, 80.72, height);
            let cob_alb = mix(wet_sand, stone_col, cob_dome * peb_aa + 0.45 * (1.0 - peb_aa)) * mix(1.0, 0.58, wet_zone);
            albedo = mix(albedo, cob_alb, sh_env * 0.78);
            cob_ao = mix(1.0, mix(0.68, 1.06, cob_dome), sh_env * peb_aa * 0.75);
            shore_glint = pow(ndoth, 118.0) * smoothstep(0.35, 0.85, cob_dome) * wet_zone * sh_env * 0.62 * shad;
        }
    }
    let turf_ao = mix(0.72, 1.07, smoothstep(0.16, 0.84, mid_clump * 0.55 + turf_tuft * 0.45)) * v47_ao * cob_ao;
    let cool_hemi = mix(hemi, hemi * vec3<f32>(0.82, 0.92, 1.14), clamp(snow_mask * 0.65 + cloud_cover * 0.42, 0.0, 0.75));

    var base = albedo * turf_ao * (cool_hemi + sun_direct(ndotl) * shad)
        + sky_refl_col * fresnel_schlick * clamp(bog_pool_mask * 0.95 + shore_wet * 0.76 + wet_surface * 0.44, 0.0, 1.0)
        + scene.sun_color_intensity.rgb * (rim + (wet_spec + sand_sparkle + snow_sparkle + shore_glint) * scene.sun_color_intensity.w);

    let is_finland = step(0.85, biome.ground_high.w);
    let barn = max(abs(uv - vec2<f32>(17.0, -62.0)) - vec2<f32>(7.4, 3.0), vec2<f32>(0.0));
    let fin_ao = (0.62 + 0.38 * smoothstep(0.0, 2.3, length(barn)))
        * (0.58 + 0.42 * smoothstep(0.0, 2.3, length(max(abs(uv - vec2<f32>(0.0, 2.5)) - vec2<f32>(2.6, 1.8), vec2<f32>(0.0)))));
    base *= mix(1.0, fin_ao, is_finland);

    let bank = abs(uv.y + 5.35 - sin(uv.x * 0.24) * 2.35);
    if (is_finland > 0.5 && bank < 1.65 && abs(uv.x - 4.0) < 34.0) {
        let edge_n = fbm3_aa(uv_org, 0.95, fp);
        let edge = bank - 0.58 - 0.32 * (mid_clump - 0.5) - 0.22 * (edge_n - 0.5);
        let t_flow = scene.time_params.x * max(scene.time_params.w, 0.35);
        let rip1 = gnoise(uv * vec2<f32>(2.4, 16.0) + vec2<f32>(t_flow * 0.35, t_flow * 1.1));
        let rip2 = gnoise(uv * vec2<f32>(5.6, 26.0) - vec2<f32>(t_flow * 0.22, t_flow * 0.75));
        let wave = mix(0.5, rip1 * 0.6 + rip2 * 0.4, nyq(2.4, fp));
        let w_norm = normalize(vec3<f32>((rip1 - 0.5) * 0.16, 1.0, (rip2 - 0.5) * 0.24));
        let w_ndotv = max(dot(w_norm, to_cam_dir), 0.0);
        // Physical Schlick Fresnel (F0 = 0.02 for water) instead of overly white 0.88 washout
        let w_fresnel = 0.02 + 0.98 * pow(1.0 - w_ndotv, 4.4);
        // Deep tea-brown Nordic peat-bog tannin water + bank overhang reed-shadow darkening
        let bank_depth = clamp(-edge / 0.55, 0.0, 1.0);
        let reed_bank_ao = mix(0.42, 1.0, smoothstep(0.0, 0.65, bank_depth));
        let peat_water = mix(srgb_to_linear(vec3<f32>(0.09, 0.08, 0.05)), srgb_to_linear(vec3<f32>(0.035, 0.055, 0.048)), bank_depth) * reed_bank_ao;
        let refl_sky = mix(biome.sky_zenith.rgb * 1.15, biome.sky_horizon.rgb * 0.96, pow(1.0 - w_ndotv, 1.4)) * mix(0.55, 1.0, reed_bank_ao);
        let w_half = normalize(sun_dir + to_cam_dir);
        let sun_glint = pow(max(dot(w_norm, w_half), 0.0), 140.0) * 1.6 * shad;
        let stream = mix(peat_water, refl_sky, clamp(w_fresnel * 1.15, 0.04, 0.82))
            + scene.sun_color_intensity.rgb * sun_glint * scene.sun_color_intensity.w;
        let mud = srgb_to_linear(vec3<f32>(0.15, 0.12, 0.085)) * (0.72 + edge_n * 0.52) * (hemi + sun_direct(ndotl) * shad);
        let wet = mix(stream, mud, smoothstep(-0.22, 0.04, edge + 0.07 * (wave - 0.5)));
        base = mix(base, wet, (1.0 - smoothstep(0.04, 0.36, edge)) * (1.0 - smoothstep(32.0, 34.0, abs(uv.x - 4.0))));
    }

    let rut = abs(abs(uv.y + 11.5 - sin(uv.x * 0.045) * 1.3) - 0.78);
    if (is_finland > 0.5 && rut < 0.53 && abs(uv.x - 4.0) < 34.0) {
        let grit = fbm3_aa(uv_org, 4.5, fp);
        let depth = 0.22 - rut + 0.11 * (grit - 0.5) + 0.16 * (turf_tuft - 0.5);
        let wet = smoothstep(0.62, 0.82, fbm3_aa(uv_org, 1.4, fp) + depth * 0.72);
        let clay = srgb_to_linear(vec3<f32>(0.26, 0.21, 0.15)) * (0.78 + 0.44 * grit - depth) * (hemi + sun_direct(ndotl) * shad);
        let puddle = srgb_to_linear(vec3<f32>(0.55, 0.62, 0.67)) * (1.0 - abs(view_dir.y));
        let mask = smoothstep(-0.14, 0.08, depth) * (1.0 - smoothstep(31.0, 34.0, abs(uv.x - 4.0)));
        base = mix(base, mix(clay, puddle, wet), mask);
    }

    // V35: Glacial valley alluvial gravel fan & braided meltwater river flowing out of the pass
    let r_v35 = length(world.xz);
    if (r_v35 > 720.0 && world.z < -680.0 && height < 230.0) {
        let v_cx = -280.0 + sin(world.z * 0.0014) * 230.0 + cos(world.z * 0.0007) * 90.0;
        let fan_flare = smoothstep(-1900.0, -760.0, world.z);
        let fan_half_w = mix(150.0, 390.0, fan_flare);
        let v_dist = abs(world.x - v_cx);
        let fan_mask = (1.0 - smoothstep(fan_half_w * 0.45, fan_half_w, v_dist))
            * smoothstep(720.0, 960.0, r_v35)
            * (1.0 - smoothstep(145.0, 230.0, height))
            * smoothstep(0.58, 0.85, normal.y);
        if (fan_mask > 0.01) {
            let gravel_n = fbm3_aa(uv_org, 0.045, fp);
            let cobble = mix(srgb_to_linear(vec3<f32>(0.42, 0.41, 0.38)), srgb_to_linear(vec3<f32>(0.58, 0.54, 0.48)), gravel_n);
            let arid_wadi = mix(srgb_to_linear(biome.ground_main.rgb) * 1.08, srgb_to_linear(biome.ground_high.rgb) * 0.92, gravel_n);
            let fan_albedo = mix(cobble, arid_wadi, biome.biome_fx.x);
            var fan_lit = fan_albedo * (hemi + sun_direct(ndotl) * shad);
            // Braided silver-turquoise glacial meltwater threads (dry wadi channels in desert biomes)
            let braid_p = vec2<f32>(world.x * 0.014 + (fbm3_aa(uv_org, 0.005, fp) - 0.5) * 2.2, world.z * 0.0038);
            let braid_v = abs(fbm3_aa(braid_p, 1.0, fp) - 0.5);
            let river_mask = (1.0 - smoothstep(0.015, 0.085, braid_v)) * (1.0 - smoothstep(fan_half_w * 0.15, fan_half_w * 0.72, v_dist)) * (1.0 - biome.biome_fx.x * 0.90);
            if (river_mask > 0.01) {
                let sky_fres = pow(1.0 - clamp(abs(view_dir.y), 0.0, 1.0), 2.5);
                let glacial_turq = srgb_to_linear(vec3<f32>(0.18, 0.44, 0.48)) * (hemi + sun_direct(ndotl) * shad);
                let river_refl = mix(biome.sky_horizon.rgb, biome.sky_zenith.rgb, 0.35);
                let half_rv = normalize(sun_dir + view_dir);
                let rv_glint = pow(max(dot(vec3<f32>(0.0, 1.0, 0.0), half_rv), 0.0), 96.0) * 0.75 * shad;
                let river_col = mix(glacial_turq, river_refl, 0.35 + 0.55 * sky_fres) + scene.sun_color_intensity.rgb * rv_glint;
                fan_lit = mix(fan_lit, river_col, clamp(river_mask * 0.88, 0.0, 0.92));
            }
            base = mix(base, fan_lit, clamp(fan_mask * 0.84, 0.0, 0.88));
        }
    }

    // V35: Organic 4-Tier Ecological Elevation Ladder (Treeline Waist -> Scree/Cliff -> Glacier & Snow)
    if (r_v35 > 740.0 && height > 115.0) {
        let cliff_steep = smoothstep(0.42, 0.82, 1.0 - clamp(normal.y, 0.0, 1.0));
        // Tier 2: Dense dark sub-alpine conifer/boreal treeline waist climbing unevenly up sheltered valleys
        let treeline_noise = (fbm3_aa(uv_org, 0.0038, fp) - 0.5) * 120.0;
        let treeline_top = mix(340.0, 225.0, biome.biome_fx.y) + treeline_noise - cliff_steep * 150.0;
        let forest_env = smoothstep(115.0, 165.0, height)
            * (1.0 - smoothstep(treeline_top - 45.0, treeline_top + 45.0, height))
            * smoothstep(0.46, 0.76, normal.y)
            * (1.0 - biome.biome_fx.x * 0.88);
        if (forest_env > 0.01) {
            // V40: 3D bumpy tree-canopy micro-relief + interwoven emerald conifer & autumn-gold birch/larch bands
            let crown_dapple = fbm3_aa(uv_org, 0.072, fp);
            let crown_dx = fbm3_aa(uv_org + vec2<f32>(6.5, 0.0), 0.072, fp) - crown_dapple;
            let crown_dz = fbm3_aa(uv_org + vec2<f32>(0.0, 6.5), 0.072, fp) - crown_dapple;
            let n_canopy = normalize(normal + vec3<f32>(-crown_dx * 2.4, 0.0, -crown_dz * 2.4));
            let grove_patch = fbm3_aa(uv_org, 0.0042, fp);
            let autumn_w = smoothstep(0.46, 0.74, grove_patch) * (1.0 - smoothstep(210.0, 320.0, height)) * (1.0 - biome.biome_fx.x * 0.90);
            let conifer_dark = srgb_to_linear(vec3<f32>(0.042, 0.088, 0.048));
            let conifer_tip  = srgb_to_linear(vec3<f32>(0.115, 0.205, 0.085));
            let autumn_deep  = srgb_to_linear(vec3<f32>(0.42, 0.17, 0.045));
            let autumn_gold  = srgb_to_linear(vec3<f32>(0.76, 0.42, 0.095));
            let green_alb = mix(conifer_dark, conifer_tip, smoothstep(0.24, 0.78, crown_dapple));
            let gold_alb  = mix(autumn_deep, autumn_gold, smoothstep(0.26, 0.80, crown_dapple));
            let forest_alb = mix(green_alb, gold_alb, autumn_w * 0.68);
            let canopy_ao = 0.48 + 0.62 * smoothstep(0.18, 0.82, crown_dapple);
            let canopy_ndotl = max(dot(n_canopy, sun_dir), 0.0);
            let forest_lit = forest_alb * (hemi * 0.78 * canopy_ao + sun_direct(canopy_ndotl) * shad * (0.72 + 0.58 * crown_dapple));
            base = mix(base, forest_lit, clamp(forest_env * 0.90, 0.0, 0.92));
        }

        // Tier 3 & 4 (V51): Stratified geological cliff bedding, vertical weathering fissures, talus scree aprons & snow-ledge ecotone
        if (height > 180.0) {
            let m_env = smoothstep(180.0, 330.0, height);
            let micro_r1 = fbm3_aa(uv_org, 0.024, fp);
            let micro_r2 = fbm3_aa(uv_org + vec2<f32>(17.3, -9.1), 0.024, fp);
            // V51: Broken, tectonically warped gneiss/limestone bedding + craggy cliff ledges (zero zebra banding)
            let dip_warp = (fbm3_aa(uv_org, 0.0042, fp) - 0.5) * 78.0 + (micro_r1 - 0.5) * 24.0;
            let dip_h = height + world.x * 0.068 - world.z * 0.044 + dip_warp;
            let bed_macro = fbm3_aa(vec2<f32>(world.x * 0.0022, dip_h * 0.026), 1.0, fp) * 2.0 - 1.0;
            let bed_fine  = sin(dip_h * 0.19 + micro_r1 * 4.2) * (0.35 + 0.65 * micro_r2);
            let strata_step = smoothstep(-0.28, 0.52, bed_macro * 0.72 + bed_fine * 0.28);
            let ledge_shelf = smoothstep(0.32, 0.76, bed_macro) * smoothstep(0.42, 0.84, micro_r1);
            // V51: Vertical freeze-thaw diaclase fissures & rainwater mineral weathering streaks on steep faces
            let crack_aa = nyq(0.022, fp);
            let fissure_v = voronoi_edge(vec2<f32>(world.x * 0.017 + world.z * 0.017, height * 0.009));
            let fissure_dark = (1.0 - smoothstep(0.018, 0.11, fissure_v.x)) * cliff_steep * crack_aa;
            let rain_streak = smoothstep(0.46, 0.82, fbm3_aa(vec2<f32>(world.x * 0.032 - world.z * 0.024, height * 0.0040), 1.0, fp)) * cliff_steep;
            let strata_ny = (bed_macro * 0.18 + bed_fine * 0.09) * cliff_steep;
            let n_m = normalize(normal + vec3<f32>((micro_r1 - 0.5) * 0.42, strata_ny, (micro_r2 - 0.5) * 0.42) * (0.42 + 0.58 * cliff_steep));
            // Rich mineral-varied gneiss / limestone / desert sandstone palette (natural contrast, zero zebra stripes)
            let rock_shale = mix(srgb_to_linear(vec3<f32>(0.13, 0.145, 0.17)), srgb_to_linear(biome.ground_slope.rgb) * 0.62, 0.42);
            let rock_quartz = mix(srgb_to_linear(vec3<f32>(0.29, 0.285, 0.27)), srgb_to_linear(biome.ground_high.rgb) * 0.64, 0.36);
            let rock_ochre = srgb_to_linear(vec3<f32>(0.34, 0.23, 0.14));
            var rock_dark = mix(rock_shale, rock_quartz, strata_step * (0.36 + 0.34 * micro_r2));
            rock_dark = mix(rock_dark, rock_ochre, smoothstep(0.62, 0.90, micro_r2) * (0.16 + 0.34 * biome.biome_fx.x));
            rock_dark *= mix(1.0, 0.52, fissure_dark * 0.85) * mix(1.0, 0.68, rain_streak * 0.65);

            // V39+V51: Radial peak gullies, downslope gravity-sorted talus/scree aprons & sub-alpine krummholz ecotone
            let v_grand = world.xz - vec2<f32>(760.0, -2520.0);
            let v_west  = world.xz - vec2<f32>(-1380.0, -2280.0);
            let pk_vec = select(v_west, v_grand, length(v_grand) < length(v_west));
            let pk_az = atan2(pk_vec.y, pk_vec.x);
            let gully_w = fbm3_aa(uv_org, 0.0028, fp) * 2.8;
            let radial_gully = sin(pk_az * 14.0 + gully_w) * 0.58 + sin(pk_az * 29.0 - gully_w * 1.4) * 0.42;
            let talus_streak = fbm3_aa(vec2<f32>(pk_az * 22.0, height * 0.011), 1.0, fp);
            let talus_grit = 0.78 + 0.34 * smoothstep(0.02, 0.22, voronoi_edge(uv_org * 0.14).x);
            let talus_zone = smoothstep(185.0, 250.0, height) * (1.0 - smoothstep(370.0, 480.0, height)) * smoothstep(0.46, 0.78, normal.y);
            let scree_base = mix(srgb_to_linear(biome.ground_slope.rgb) * 0.82, rock_quartz * 0.86, talus_streak * 0.62) * mix(1.0, talus_grit, talus_zone * nyq(0.14, fp) * 0.75);
            // Sub-alpine krummholz / rusty heather lichen ecotone softening the treeline-to-scree transition
            let eco_w = smoothstep(treeline_top - 25.0, treeline_top + 25.0, height)
                * (1.0 - smoothstep(treeline_top + 35.0, treeline_top + 115.0, height))
                * smoothstep(0.52, 0.82, normal.y) * (1.0 - biome.biome_fx.x * 0.88);
            let heather_eco = mix(srgb_to_linear(vec3<f32>(0.24, 0.22, 0.11)), srgb_to_linear(vec3<f32>(0.36, 0.21, 0.10)), micro_r1);
            let scree_col = mix(scree_base, heather_eco, eco_w * (0.45 + 0.45 * micro_r2));

            let snow_line = mix(385.0, 900.0, biome.biome_fx.x) - biome.biome_fx.y * 165.0;
            let snow_noise = (fbm3_aa(uv_org, 0.0048, fp) - 0.5) * 115.0 + radial_gully * 165.0;
            let snow_main = smoothstep(snow_line, snow_line + 145.0, height + snow_noise) * smoothstep(0.28, 0.62, n_m.y);
            // V51: Broken wind-blown snow pockets clinging to high cliff shelves & gullies
            let ledge_snow = ledge_shelf * smoothstep(snow_line - 20.0, snow_line + 125.0, height + snow_noise * 0.85) * smoothstep(0.22, 0.55, n_m.y) * 0.52;
            let snow_mask = clamp(max(snow_main, ledge_snow), 0.0, 1.0) * (1.0 - biome.biome_fx.x * 0.82);
            let rib_dark = smoothstep(0.15, 0.72, -radial_gully) * smoothstep(260.0, 620.0, height);
            let rock_rib = mix(rock_dark, srgb_to_linear(vec3<f32>(0.08, 0.10, 0.13)), rib_dark * 0.52);
            let snow_albedo = srgb_to_linear(vec3<f32>(0.93, 0.96, 1.00));
            let glacier_ice = srgb_to_linear(vec3<f32>(0.48, 0.74, 0.89));
            let cirque_ice = smoothstep(520.0, 780.0, height) * smoothstep(0.45, 0.85, snow_mask) * smoothstep(0.55, 0.80, micro_r1) * (1.0 - biome.biome_fx.x);
            let snow_glac = mix(snow_albedo, glacier_ice, cirque_ice * 0.40);
            let m_albedo = mix(mix(scree_col, rock_rib, clamp(cliff_steep + rib_dark * 0.45, 0.0, 1.0)), snow_glac, snow_mask);
            // 2-tap analytical massif self-shadowing
            let sun_h = max(sun_dir.y, 0.15);
            let s1 = outer_mountain_lift(world.xz + sun_dir.xz * 260.0, 95.0) + 95.0;
            let s2 = outer_mountain_lift(world.xz + sun_dir.xz * 640.0, 95.0) + 95.0;
            let occ1 = smoothstep(0.0, 140.0, s1 - (height + 260.0 * sun_h));
            let occ2 = smoothstep(0.0, 220.0, s2 - (height + 640.0 * sun_h));
            let m_shad = shad * (1.0 - clamp(max(occ1, occ2) * 0.78, 0.0, 0.80));
            // V38+V40: Cool violet-indigo shadow ambient vs punchy sunlit ridges + golden-rose Alpenglow
            let golden_m = (1.0 - smoothstep(0.04, 0.36, sun_dir.y)) * smoothstep(-0.06, 0.06, sun_dir.y);
            let shad_tint = mix(vec3<f32>(0.44, 0.58, 0.92), vec3<f32>(0.52, 0.46, 0.88), golden_m * 0.75);
            let m_hemi = mix(hemi * shad_tint, hemi * 1.10, clamp(n_m.y, 0.0, 1.0));
            let alpen_w = golden_m * smoothstep(380.0, 780.0, height) * snow_mask;
            let alpen_tint = vec3<f32>(1.26, 0.62, 0.38) * alpen_w * max(dot(n_m, sun_dir), 0.0) * m_shad * 0.62;
            // V46: Nocturnal silver-blue moonlight directional modeling + subtle emerald aurora sky bounce on alpine snow
            let night_m = 1.0 - smoothstep(-0.04, 0.12, sun_dir.y);
            var night_fill = vec3<f32>(0.0);
            if (night_m > 0.01) {
                let moon_dir_m = normalize(vec3<f32>(-sun_dir.x * 0.75 + 0.32, clamp(0.46 - sun_dir.y * 0.55, 0.16, 0.62), -sun_dir.z * 0.75 - 0.28));
                let m_ndotl = max(dot(n_m, moon_dir_m), 0.0);
                let moon_lit = srgb_to_linear(vec3<f32>(0.36, 0.50, 0.74)) * m_ndotl * (0.28 + 0.42 * snow_mask);
                let aur_m = smoothstep(0.06, 0.42, max(biome.biome_fx.y, biome.biome_fx.z * 0.65)) * (1.0 - biome.biome_fx.x * 0.92);
                let aur_bounce = srgb_to_linear(vec3<f32>(0.06, 0.34, 0.24)) * (0.35 + 0.65 * clamp(-n_m.z, 0.0, 1.0)) * snow_mask * aur_m * 0.26;
                night_fill = (moon_lit + aur_bounce) * night_m;
            }
            var m_lit = m_albedo * (m_hemi + sun_direct(max(dot(n_m, sun_dir), 0.0)) * 1.26 * m_shad + alpen_tint + night_fill);
            // V44: Alpine glacial cirque tarns (高山冰斗翠蓝冰川湖) nestled in NW pass saddle & East cirque bowl
            if (height > 180.0 && height < 580.0 && normal.y > 0.78 && biome.biome_fx.x < 0.48) {
                let t_warp = (fbm3_aa(uv_org, 0.0055, fp) - 0.5) * 95.0;
                let d_tarn_nw = length((world.xz - vec2<f32>(-260.0, -2380.0)) * vec2<f32>(1.0, 1.25)) + t_warp;
                let d_tarn_e  = length((world.xz - vec2<f32>(1520.0, -2320.0)) * vec2<f32>(1.15, 0.95)) + t_warp * 0.85;
                let tarn_r = min(d_tarn_nw / 255.0, d_tarn_e / 215.0);
                let flat_bowl = smoothstep(0.80, 0.94, normal.y) * smoothstep(185.0, 245.0, height) * (1.0 - smoothstep(495.0, 575.0, height));
                let tarn_mask = (1.0 - smoothstep(0.76, 1.00, tarn_r)) * flat_bowl * (1.0 - biome.biome_fx.x * 2.0);
                let shore_rim = smoothstep(0.72, 0.96, tarn_r) * (1.0 - smoothstep(0.98, 1.18, tarn_r)) * flat_bowl * (1.0 - biome.biome_fx.x * 2.0);
                if (shore_rim > 0.01) {
                    m_lit = mix(m_lit, m_lit * 0.52, shore_rim * 0.65);
                }
                if (tarn_mask > 0.01) {
                    let t_time = scene.time_params.x;
                    let r_u1 = fbm3_aa(world.xz * 0.055 + vec2<f32>(t_time * 0.16, -t_time * 0.11), 1.0, fp) - 0.5;
                    let r_u2 = fbm3_aa(world.xz * 0.12 - vec2<f32>(t_time * 0.12, t_time * 0.18), 1.0, fp) - 0.5;
                    let n_tarn = normalize(vec3<f32>(r_u1 * 0.16, 1.0, r_u2 * 0.16));
                    let depth_t = 1.0 - smoothstep(0.12, 0.88, tarn_r);
                    let tarn_shallow = srgb_to_linear(vec3<f32>(0.20, 0.60, 0.64));
                    let tarn_deep = srgb_to_linear(vec3<f32>(0.04, 0.30, 0.40));
                    let tarn_water = mix(tarn_shallow, tarn_deep, depth_t) * (m_hemi + sun_direct(max(dot(n_tarn, sun_dir), 0.0)) * 0.85 * m_shad);
                    let ndotv_t = max(dot(n_tarn, view_dir), 0.02);
                    let fres_t = 0.04 + 0.96 * pow(1.0 - ndotv_t, 5.0);
                    let sky_refl_t = mix(biome.sky_horizon.rgb, biome.sky_zenith.rgb, clamp(reflect(-view_dir, n_tarn).y * 1.4, 0.0, 1.0));
                    let half_t = normalize(sun_dir + view_dir);
                    let spec_t = pow(max(dot(n_tarn, half_t), 0.0), 220.0) * 1.15 * m_shad * scene.sun_color_intensity.w;
                    let tarn_final = mix(tarn_water, sky_refl_t, clamp(fres_t * 0.78, 0.08, 0.82)) + scene.sun_color_intensity.rgb * spec_t;
                    m_lit = mix(m_lit, tarn_final, tarn_mask);
                }
            }
            // V45: Alpine hanging-valley meltwater cascades (高山悬谷融水瀑布) & glistening wet cliff aprons
            if (height > 135.0 && height < 520.0 && normal.y < 0.84 && biome.biome_fx.x < 0.48) {
                let c_warp = (fbm3_aa(uv_org, 0.012, fp) - 0.5) * 42.0;
                // Cascade 1: NW Saddle Tarn overflow down North glacial wall; Cascade 2: East Cirque Tarn escarpment fall
                let c1_x = abs(world.x - (-115.0 + sin(world.z * 0.004) * 38.0 + c_warp));
                let c1_z = smoothstep(-2320.0, -2140.0, world.z) * (1.0 - smoothstep(-1680.0, -1480.0, world.z));
                let c2_x = abs(world.x - (1465.0 + cos(world.z * 0.0045) * 34.0 + c_warp));
                let c2_z = smoothstep(-2260.0, -2080.0, world.z) * (1.0 - smoothstep(-1720.0, -1540.0, world.z));
                let steep_cliff = smoothstep(0.84, 0.56, normal.y) * smoothstep(140.0, 200.0, height) * (1.0 - smoothstep(450.0, 515.0, height));
                let c_band = max((1.0 - smoothstep(14.0, 42.0, c1_x)) * c1_z, (1.0 - smoothstep(12.0, 36.0, c2_x)) * c2_z);
                let wet_apron = max((1.0 - smoothstep(28.0, 74.0, c1_x)) * c1_z, (1.0 - smoothstep(24.0, 66.0, c2_x)) * c2_z) * steep_cliff * (1.0 - biome.biome_fx.x * 2.0);
                if (wet_apron > 0.01) {
                    // Dark wet glistening basalt/granite rock flanking the cascade
                    let half_w = normalize(sun_dir + view_dir);
                    let wet_spec = pow(max(dot(n_m, half_w), 0.0), 90.0) * 0.55 * m_shad * scene.sun_color_intensity.w;
                    m_lit = mix(m_lit, m_lit * 0.46 + scene.sun_color_intensity.rgb * wet_spec, wet_apron * 0.72);
                }
                let fall_env = c_band * steep_cliff * (1.0 - biome.biome_fx.x * 2.0);
                if (fall_env > 0.01) {
                    // Winter icefall slowdown & cyan-white glacial ice tint when snow_w > 0.7
                    let ice_w = smoothstep(0.68, 0.95, biome.biome_fx.y);
                    let flow_speed = mix(24.0, 3.5, ice_w);
                    let f_uv = vec2<f32>(world.x * 0.095 + world.z * 0.045, height * 0.048 + scene.time_params.x * flow_speed * 0.048);
                    let foam_n = fbm3_aa(f_uv, 1.0, fp);
                    let streaks = smoothstep(0.28, 0.74, foam_n) * (0.55 + 0.45 * sin(world.x * 0.35 + foam_n * 6.0));
                    let fall_mask = clamp(fall_env * (0.42 + 0.58 * streaks), 0.0, 0.92);
                    let foam_col = mix(srgb_to_linear(vec3<f32>(0.90, 0.96, 1.00)), srgb_to_linear(vec3<f32>(0.68, 0.88, 0.98)), ice_w * 0.65);
                    let fall_lit = foam_col * (m_hemi * 1.15 + sun_direct(max(dot(n_m, sun_dir), 0.25)) * 1.12 * m_shad);
                    m_lit = mix(m_lit, fall_lit, fall_mask);
                }
                // Backlit waterfall spray mist pooling softly at the foot of the cascades (140..255 m)
                let mist_base = smoothstep(138.0, 178.0, height) * (1.0 - smoothstep(205.0, 260.0, height)) * wet_apron;
                if (mist_base > 0.01) {
                    let sp_n = fbm3_aa(world.xz * 0.018 - vec2<f32>(0.0, scene.time_params.x * 0.14), 1.0, fp);
                    let spray_col = mix(biome.sky_horizon.rgb, srgb_to_linear(vec3<f32>(0.96, 0.98, 1.00)), 0.65)
                        * (0.45 + 0.55 * clamp(scene.sun_color_intensity.w, 0.2, 1.25));
                    m_lit = mix(m_lit, spray_col, clamp(mist_base * smoothstep(0.32, 0.78, sp_n) * 0.58, 0.0, 0.52));
                }
            }
            base = mix(base, m_lit, m_env * (1.0 - forest_env * 0.65));
        }
    }

    var lit_fog = apply_fog(base, world);

    // V42: High-altitude summit windblown spindrift plumes (风吹雪烟) catching backlit sun on crests > 580 m
    let r_v42 = length(world.xz);
    if (r_v42 > 1100.0 && height > 580.0 && biome.biome_fx.x < 0.45) {
        let crest_w = smoothstep(580.0, 920.0, height) * (1.0 - biome.biome_fx.x * 2.0);
        let wind_s = vec2<f32>(scene.time_params.x * 26.0, scene.time_params.x * 7.5);
        let sp_uv = (world.xz + wind_s) * vec2<f32>(0.0028, 0.0075);
        let sp_n = fbm3_aa(sp_uv, 1.0, fp);
        let sp_wisp = smoothstep(0.48, 0.82, sp_n) * crest_w * (0.45 + 0.55 * smoothstep(0.25, 0.72, 1.0 - normal.y));
        let back_sun = 0.55 + 0.85 * pow(max(dot(view_dir, sun_dir), 0.0), 4.0);
        let sp_col = srgb_to_linear(vec3<f32>(0.96, 0.98, 1.00)) * back_sun * (0.45 + 0.55 * clamp(scene.sun_color_intensity.w, 0.2, 1.3));
        lit_fog = mix(lit_fog, sp_col, clamp(sp_wisp * 0.42, 0.0, 0.48));
    }

    // V36: Orographic mountain-waist cloud collar & drifting ridge mist ribbons (420..880 m)
    let r_world = length(world.xz);
    if (r_world > 1100.0 && height > 380.0 && height < 980.0) {
        let band_h = smoothstep(380.0, 540.0, height) * (1.0 - smoothstep(740.0, 980.0, height));
        let wind_drift = vec2<f32>(scene.time_params.x * 11.0, -scene.time_params.x * 14.0);
        let oro_n = fbm3_aa((world.xz + wind_drift) * 0.0022, 1.0, fp);
        let oro_ribbon = smoothstep(0.46, 0.78, oro_n) * band_h * (1.0 - biome.biome_fx.x * 0.78);
        let oro_lit = clamp(0.55 + 0.45 * max(dot(normal, sun_dir), 0.0), 0.35, 1.0);
        let oro_col = mix(srgb_to_linear(vec3<f32>(0.58, 0.64, 0.74)), srgb_to_linear(vec3<f32>(0.97, 0.97, 0.96)), oro_lit)
            * (0.48 + 0.52 * clamp(scene.sun_color_intensity.w, 0.15, 1.25));
        lit_fog = mix(lit_fog, oro_col, clamp(oro_ribbon * 0.56, 0.0, 0.62));
    }

    // V32+V52: Layered drifting valley-floor morning/twilight mist ribbons with backlit amber Mie & Belt-of-Venus rose tint
    let sun_align_t = max(dot(view_dir, sun_dir), 0.0);
    let golden_t = (1.0 - smoothstep(0.02, 0.32, sun_dir.y)) * smoothstep(-0.08, 0.05, sun_dir.y);
    if (r_world > 620.0 && height < 195.0) {
        let valley_w = smoothstep(620.0, 1520.0, r_world) * (1.0 - smoothstep(86.0, 192.0, height));
        let dist_w = smoothstep(320.0, 2000.0, dist_cam);
        let mist_drift = vec2<f32>(scene.time_params.x * 5.2, -scene.time_params.x * 3.1);
        let mist_n = fbm3_aa((world.xz + mist_drift) * 0.0018, 1.0, fp);
        let mist_bank = smoothstep(0.30, 0.78, mist_n) * (0.55 + 0.45 * (1.0 - smoothstep(82.0, 145.0, height)));
        let base_mist = mix(scene.fog_color_density.rgb, biome.sky_horizon.rgb, 0.46);
        let amber_back = srgb_to_linear(vec3<f32>(1.00, 0.64, 0.30)) * pow(sun_align_t, 3.0) * golden_t * 0.55;
        let venus_tint = srgb_to_linear(vec3<f32>(0.68, 0.44, 0.62)) * (1.0 - sun_align_t) * golden_t * 0.26;
        let mist_col = base_mist + amber_back + venus_tint;
        let mist_str = clamp(valley_w * dist_w * (0.28 + 0.34 * mist_bank) * (1.0 + golden_t * 0.35) * (1.0 - biome.biome_fx.x * 0.68), 0.0, 0.56);
        lit_fog = mix(lit_fog, mist_col, mist_str);
    }

    // V39+V52: 7-tap IGN-jittered diagonal crepuscular god-rays (丁达尔云隙光束) with golden-hour amber warmth
    let precip_sup_t = 1.0 - clamp(abs(camera.camera_position.w) * 0.9, 0.0, 0.9);
    if (sun_dir.y > 0.015 && sun_align_t > 0.20 && dist_cam > 110.0 && precip_sup_t > 0.15) {
        let march_d = min(dist_cam, 3800.0);
        let sun_inv_yt = 1.0 / max(sun_dir.y, 0.13);
        let ign_g = fract(52.9829189 * fract(dot(input.clip_position.xy, vec2<f32>(0.06711056, 0.00583715))));
        var beam_lit = 0.0;
        var beam_occ = 0.0;
        for (var k = 0; k < 7; k = k + 1) {
            let fk = (f32(k) + 0.25 + 0.50 * ign_g) / 7.0;
            let pk = camera.camera_position.xyz + view_dir * (march_d * (0.12 + fk * 0.84));
            let dh = max(640.0 - pk.y, 0.0);
            let bp = (pk.xz + sun_dir.xz * min(dh * sun_inv_yt, 2600.0) + c_drift) * 0.00048;
            let bc = vs_gnoise(bp) * 0.68 + vs_gnoise(bp * 2.15 + vec2<f32>(11.2, 4.8)) * 0.32;
            let cd = smoothstep(c_th, c_th + 0.15, bc);
            beam_lit += (1.0 - cd) * (1.0 / 7.0);
            beam_occ += cd * (1.0 / 7.0);
        }
        let broken_t = smoothstep(0.05, 0.28, beam_occ) * (1.0 - smoothstep(0.84, 0.98, beam_occ));
        let shaft_w = pow(sun_align_t, 3.8) * smoothstep(110.0, 1150.0, march_d) * beam_lit * broken_t * precip_sup_t;
        let beam_day = mix(scene.sun_color_intensity.rgb, srgb_to_linear(vec3<f32>(1.0, 0.93, 0.76)), 0.42);
        let beam_gold = srgb_to_linear(vec3<f32>(1.00, 0.66, 0.32));
        let beam_tint = mix(beam_day, beam_gold, golden_t * 0.65);
        lit_fog += beam_tint * shaft_w * (0.34 + golden_t * 0.22) * clamp(scene.sun_color_intensity.w, 0.2, 1.35);
    }

    let edge_r = max(abs(world.x), abs(world.z));
    // V34: Push horizon dissolve out and protect high mountain summits from being erased into flat fog
    let peak_clarity = mix(1.0, 0.22, smoothstep(220.0, 760.0, height));
    let dist_fade = smoothstep(3600.0, 5800.0, dist_cam) * peak_clarity;
    let tile_fade = smoothstep(3950.0, 4520.0, edge_r);
    let horizon_fade = max(dist_fade, tile_fade);
    let horizon_col = mix(scene.fog_color_density.rgb, biome.sky_horizon.rgb, 0.58);
    lit_fog = mix(lit_fog, horizon_col, clamp(horizon_fade, 0.0, 0.95));

    // V30: Intervening 3D volumetric cloud deck when flying inside or above y = 460..720 m!
    // Looking down from high altitude reveals sunlit floating cumulus clouds between you & the earth.
    let cam_y = camera.camera_position.y;
    if (cam_y > 460.0 && view_dir.y < -0.015) {
        let deck_y = clamp(cam_y - 35.0, 480.0, 620.0);
        if (height < deck_y) {
            let t_cloud = (deck_y - cam_y) / view_dir.y;
            let hit_xz = camera.camera_position.xz + view_dir.xz * t_cloud;
            let c_den = cloud_deck_density(hit_xz);
            let c_sun_d = cloud_deck_density(hit_xz + sun_dir.xz * 75.0);
            let c_lit = clamp(0.62 + 0.38 * (1.0 - c_sun_d) + 0.22 * max(sun_dir.y, 0.0), 0.35, 1.0);
            let cloud_top_col = mix(srgb_to_linear(vec3<f32>(0.56, 0.62, 0.72)), srgb_to_linear(vec3<f32>(0.98, 0.97, 0.95)), c_lit)
                * (0.45 + 0.55 * clamp(scene.sun_color_intensity.w, 0.15, 1.3));
            let deck_env = smoothstep(460.0, 560.0, cam_y) * (1.0 - smoothstep(2600.0, 5200.0, t_cloud));
            lit_fog = mix(lit_fog, cloud_top_col, clamp(c_den * deck_env * 0.88, 0.0, 0.90));
        }
    }
    return output_color(lit_fog);
}
