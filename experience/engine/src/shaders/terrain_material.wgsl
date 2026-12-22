// terrain_material.wgsl —— W2 真 DEM 地形材质
//
// 接口契约：experience/docs/00-contract.md §2.2–§4。
// 世界坐标真实尺度：X 东、Y 上、Z 南，单位米；
//   y = 原始 f32 高程（78.78–161.20 m），瓦片范围 9126.2617 m。
//
// 口径声明：本文件所有高度分带阈值、坡度阈值、visual_wetness、噪声频率/幅度、
// 粗糙度均为「视觉参数，按真 DEM 分位标定，非土地覆盖 / 湿地 / 水位观测」。
// visual_wetness 只是高度与坡度驱动的材质效果，不是观测湿度，也不表示真实湿地分布。
// 颜色常量为显示参考的近似线性调参值，不做 sRGB 传输函数与色调映射。

// ---- 契约 §2.2 统一 uniform 布局（原样声明，不改字节序） --------------------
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
    // Punchy look: gentle contrast + natural saturation without clipping highlights.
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
    let ground = sky * biome.bounce_and_tint.rgb;
    return mix(ground, sky, 0.5 + 0.5 * n.y);
}
fn sun_direct(ndotl: f32) -> vec3<f32> {
    return scene.sun_color_intensity.rgb * ndotl * scene.sun_color_intensity.w;
}
// Directional aerial perspective: forward solar Mie warmth + Rayleigh cool shadow depth.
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

// ---- 契约 §2.2 统一顶点/片元输入输出 ---------------------------------------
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

// ---- 契约 §3 统一光照 / 雾语义（函数与常量逐字一致） ------------------------


fn fresnel_rim(n: vec3<f32>, view_dir: vec3<f32>, strength: f32) -> f32 {
    let f = pow(1.0 - max(dot(n, view_dir), 0.0), 3.0);
    return f * strength;
}

// 统一常量（视觉参数，非实测）：
const RIM_STRENGTH: f32 = 0.02; // 地形极小轮廓补充（视觉参数）

// ---- 标定阈值（视觉参数；由 calibrate_terrain.py 按真 DEM 分位给出） --------
// 高程分带（世界 y，原始米）：
//   low  ≈ p10 = 79.25 m（沿岸低地 / 深色湿地视觉上界）
//   mid  ≈ p25 = 88.172 m（湿草甸 → 草甸过渡）
//   high ≈ p75 = 110.012 m（高地草甸下界）
//   rock ≈ p90 = 118.281 m（裸岩视觉下界，需同时满足坡度）
const BAND_LOW_M: f32 = 79.25;
const BAND_MID_M: f32 = 88.172;
const BAND_HIGH_M: f32 = 110.012;
const BAND_ROCK_M: f32 = 118.281;

// 坡度代理 slope = 1 - clamp(normal.y, 0, 1) = 1 - cos(theta)。
// 由真 DEM 坡度分位换算（视觉参数）：
//   gentle ≈ p50 1.151° → proxy 0.00020
//   steep  ≈ p90 3.792° → proxy 0.00219
//   rock   ≈ p99 7.161° → proxy 0.00780
const SLOPE_GENTLE: f32 = 0.00020;
const SLOPE_STEEP: f32 = 0.00219;
const SLOPE_ROCK: f32 = 0.00780;

// 噪声频率（每米，视觉参数；世界尺度 9.126 km）：
//   低频 0.004 /m（波长 250 m）扰动分层边界；
//   高频 0.08 /m（波长 12.5 m，可调区间 0.06–0.12）微扰粗糙度/法线。
const NOISE_LOW_FREQ: f32 = 0.004;
const NOISE_HIGH_FREQ: f32 = 0.08;
const LOW_BAND_JITTER_M: f32 = 6.0;   // 低频边界扰动幅度（米，视觉参数）
const HIGH_ALBEDO_VARIATION: f32 = 0.10; // 高频反照率扰动幅度（视觉参数）
const NORMAL_JITTER: f32 = 0.035;     // 高频法线扰动幅度（视觉参数，幅度小）
// 细碎明暗（每米，视觉参数；波长约 0.3–1 m，草叶小尺度斑点，幅度克制避免远景闪烁）。
const FINE_FILAMENT_FREQ: f32 = 1.8;
const FINE_FILAMENT_VARIATION: f32 = 0.10;

// ---- 低成本格点值噪声（无三角函数，仅打散视觉色带） -------------------------
fn hash21(p: vec2<f32>) -> f32 {
    let q = fract(p * vec2<f32>(123.34,345.45));
    let r = q + dot(q,q + vec2<f32>(34.56));
    return fract(r.x * r.y);
}
fn value_noise(p: vec2<f32>) -> f32 {
    let cell = floor(p);
    let local = fract(p);
    let blend = local * local * (vec2<f32>(3.0) - 2.0 * local);
    let a = hash21(cell);
    let b = hash21(cell + vec2<f32>(1.0, 0.0));
    let c = hash21(cell + vec2<f32>(0.0, 1.0));
    let d = hash21(cell + vec2<f32>(1.0, 1.0));
    return mix(
        mix(a, b, blend.x),
        mix(c, d, blend.x),
        blend.y
    );
}


// V28: Alias-free macro geographic relief heightfield (wavelengths 45m / 115m / 240m)
// Gives strong 3D ridges, ravines, dune slip-faces & sunlit/shadowed topography when looking down.
fn geo_relief(xz: vec2<f32>, ridge_scale: f32, arid_w: f32) -> f32 {
    let w1 = value_noise(xz * 0.0042 + vec2<f32>(3.7, -8.1));
    let p_warp = xz * 0.0085 + vec2<f32>(w1 * 1.9, -w1 * 1.6);
    // Ridged multifractal spine (sharp sunlit crests + carved valleys)
    let r1 = 1.0 - abs(value_noise(p_warp) * 2.0 - 1.0);
    let r2 = 1.0 - abs(value_noise(p_warp * 2.25 + vec2<f32>(11.4, -5.2)) * 2.0 - 1.0);
    let r3 = 1.0 - abs(value_noise(p_warp * 4.70 + vec2<f32>(-7.3, 14.8)) * 2.0 - 1.0);
    let mountain_h = (r1 * r1 * 0.56 + r2 * r2 * 0.30 + r3 * r3 * 0.14) * (10.0 + 34.0 * ridge_scale);
    // Wind-sculpted barchan/star sand dune asymmetric slip-faces in arid biomes
    let dune_p = xz.x * 0.024 + xz.y * 0.015 + w1 * 3.6;
    let dune_h = pow(0.5 + 0.5 * sin(dune_p), 1.6) * 16.0 * arid_w;
    return mountain_h + dune_h;
}

@fragment
fn fs_main(input: VertexOutput) -> @location(0) vec4<f32> {
    let world = input.world_position;
    let normal0 = normalize(input.normal);
    // 坡度代理：1 - clamp(normal.y, 0, 1)
    let slope = 1.0 - clamp(normal0.y, 0.0, 1.0);
    let height = world.y;

    // 低频噪声扰动分层边界（波长 250 m）。
    let n_low = value_noise(world.xz * NOISE_LOW_FREQ);
    let jitter = (n_low - 0.5) * LOW_BAND_JITTER_M;
    let band_low = BAND_LOW_M + jitter;
    let band_mid = BAND_MID_M + jitter;
    let band_high = BAND_HIGH_M + jitter;
    let band_rock = BAND_ROCK_M + jitter;

    // V15/V27 多尺度微地形法线（按距离平滑衰减中高频，彻底消除远景马赛克与闪烁）
    let dist_cam = length(world - camera.camera_position.xyz);
    let micro_aa = 1.0 - smoothstep(18.0, 110.0, dist_cam);
    let mid_aa = 1.0 - smoothstep(160.0, 680.0, dist_cam);
    let n_high = mix(0.5, value_noise(world.xz * NOISE_HIGH_FREQ) * 0.65
               + value_noise(world.xz * 0.32 + vec2<f32>(17.3, 9.1)) * 0.35, mid_aa);
    let high_tap = 1.2;
    let nx = (value_noise((world.xz + vec2<f32>(high_tap, 0.0)) * NOISE_HIGH_FREQ)
           - value_noise((world.xz - vec2<f32>(high_tap, 0.0)) * NOISE_HIGH_FREQ)) * mid_aa;
    let nz = (value_noise((world.xz + vec2<f32>(0.0, high_tap)) * NOISE_HIGH_FREQ)
           - value_noise((world.xz - vec2<f32>(0.0, high_tap)) * NOISE_HIGH_FREQ)) * mid_aa;
    // Near-field tussock & soil micro-bump (0.6 m wavelength)
    let mtap = 0.22;
    let mnx = value_noise((world.xz + vec2<f32>(mtap, 0.0)) * 1.45)
            - value_noise((world.xz - vec2<f32>(mtap, 0.0)) * 1.45);
    let mnz = value_noise((world.xz + vec2<f32>(0.0, mtap)) * 1.45)
            - value_noise((world.xz - vec2<f32>(0.0, mtap)) * 1.45);
    // V23: Biome geomorphology micro-relief (attenuated at far distance to prevent aliasing)
    let arid_w = clamp(biome.bounce_and_tint.w * 3.2, 0.0, 1.0);
    let dune_phase = world.x * 0.28 + world.z * 0.16 + value_noise(world.xz * 0.025) * 3.8;
    let dune_grad = cos(dune_phase) * 0.12 * arid_w * mid_aa;
    let strata_n = sin(world.y * 2.6 + value_noise(world.xz * 0.08) * 2.2) * 0.10 * smoothstep(SLOPE_GENTLE, SLOPE_ROCK, slope) * mid_aa;
    // V28: Macro 3D geographic relief gradient normals (alias-free at high altitude, zero mosaic)
    let geo_fade = smoothstep(79.4, 83.0, height) * (1.0 - smoothstep(2400.0, 4400.0, dist_cam));
    let g_step = 6.5;
    let gh0 = geo_relief(world.xz, biome.biome_fx.z, biome.biome_fx.x);
    let ghx = geo_relief(world.xz + vec2<f32>(g_step, 0.0), biome.biome_fx.z, biome.biome_fx.x);
    let ghz = geo_relief(world.xz + vec2<f32>(0.0, g_step), biome.biome_fx.z, biome.biome_fx.x);
    let g_nx = ((gh0 - ghx) / g_step) * 0.52 * geo_fade;
    let g_nz = ((gh0 - ghz) / g_step) * 0.52 * geo_fade;
    let normal = normalize(normal0
        + vec3<f32>(nx * (NORMAL_JITTER * 1.65) + mnx * 0.085 * micro_aa + dune_grad + strata_n + g_nx,
                    0.0,
                    nz * (NORMAL_JITTER * 1.65) + mnz * 0.085 * micro_aa + dune_grad * 0.55 + g_nz));

    // ---- 材质调色（近似线性 albedo；视觉参数，非实测土地覆盖） ---------------
    // V18: Multi-biome data-driven 4-band ground palette
    let meadow = biome.ground_main.rgb;
    let wetland = biome.ground_low.rgb;
    let shallow = biome.ground_high.rgb;
    let rock = biome.ground_slope.rgb;

    // visual_wetness：高度 + 坡度驱动的材质效果（非观测湿度）。
    let low_height = 1.0 - smoothstep(band_low, band_mid, height);
    let gentle_ground = 1.0 - smoothstep(SLOPE_GENTLE, SLOPE_STEEP, slope);
    let visual_wetness = low_height * gentle_ground * biome.ground_low.w;

    // 平缓低地的浅色沿岸过渡（浅滩视觉色）。
    let pale_band = (1.0 - smoothstep(band_low - 2.0, band_mid, height)) * gentle_ground;

    // 高地 + 陡坡共同驱动裸岩。
    let rock_bias = biome.ground_slope.w;
    let rock_factor = clamp(
        smoothstep(SLOPE_STEEP * (1.0 - 0.55 * rock_bias), SLOPE_ROCK, slope)
        * mix(smoothstep(band_high, band_rock, height), 1.0, rock_bias * 0.85)
        + rock_bias * 0.35 * smoothstep(SLOPE_GENTLE, SLOPE_STEEP, slope),
        0.0, 1.0);

    // Reference 01-Finland patchwork: attenuated cleanly at far distance to avoid mosaic aliasing.
    let patch_n = mix(0.5, value_noise(world.xz * 0.16), mid_aa);
    let patch2 = mix(0.5, value_noise(world.xz * 0.85 + vec2<f32>(31.0, 17.0)), micro_aa);
    // V20: Macro-scale ecological mosaic (50-240 m) so bird's-eye soaring views break homogeneity
    let macro_a = value_noise(world.xz * 0.014 + vec2<f32>(7.3, -11.2));
    let macro_b = value_noise(world.xz * 0.036 + vec2<f32>(macro_a * 2.4, -macro_a * 1.8));
    let dune_ripple = mix(0.5, 0.5 + 0.5 * sin(world.x * 0.16 + world.z * 0.09 + macro_a * 4.5), mid_aa);
    let arid_strength = clamp(biome.bounce_and_tint.w * 3.2, 0.0, 1.0);
    // Multi-biome organic patchwork derived from biome.ground_main / ground_high / ground_low
    let dark_patch = mix(meadow * 0.66, wetland, 0.46);
    let light_patch = mix(meadow * 1.18, shallow, 0.42);
    var patch_col = mix(dark_patch, light_patch, smoothstep(0.24, 0.80, patch_n * 0.62 + macro_b * 0.38));
    patch_col = mix(patch_col, dark_patch * 0.90, smoothstep(0.62, 0.90, patch2) * 0.45);
    let straw_patch = smoothstep(0.52, 0.84, patch_n) * (1.0 - smoothstep(0.58, 0.88, patch2));
    patch_col = mix(patch_col, shallow * 1.06, straw_patch * 0.48 + dune_ripple * arid_strength * 0.16);
    var albedo = mix(patch_col, meadow, 0.30);
    albedo = mix(albedo, wetland, clamp(visual_wetness * 0.76 + (1.0 - smoothstep(0.22, 0.48, macro_b)) * visual_wetness * 0.24, 0.0, 1.0));
    albedo = mix(albedo, shallow, pale_band * 0.78);
    albedo = mix(albedo, rock, rock_factor);
    // V27: Multi-scale geological strata + vertical erosion gullies on exposed cliffs
    let strata_warp = world.y * (2.2 + biome.biome_fx.z * 1.4) + macro_a * 3.4 + value_noise(world.xz * 0.08) * 1.6;
    let strata_band = 0.5 + 0.5 * sin(strata_warp);
    let gully = 1.0 - smoothstep(0.0, 0.24, abs(value_noise(vec2<f32>(world.x * 0.14 + world.z * 0.11, world.y * 0.05)) * 2.0 - 1.0));
    albedo = mix(albedo, albedo * mix(0.76, 1.18, strata_band) * (1.0 - gully * 0.22), rock_factor * (0.42 + 0.36 * biome.biome_fx.z));

    // V27: Google-Earth satellite-grade biome macro land-cover signatures
    // (a) Nile Delta / Egypt: knife-edge emerald irrigated oasis ribbon hugging low water vs golden wind-sculpted desert dunes
    let nile_oasis = smoothstep(0.70, 0.95, biome.biome_fx.x) * (1.0 - smoothstep(80.5, 85.2, height + (macro_a - 0.5) * 2.4));
    let oasis_green = mix(vec3<f32>(0.11, 0.27, 0.09), vec3<f32>(0.22, 0.38, 0.14), patch_n);
    albedo = mix(albedo, oasis_green, nile_oasis * 0.82);

    // (b) Sahel / Inner Niger Delta: braided emerald-and-silt flood veins cutting through ochre savanna plain
    let sahel_w = smoothstep(0.50, 0.72, biome.biome_fx.x) * (1.0 - smoothstep(-0.72, -0.45, biome.biome_fx.w));
    let braid_v = 1.0 - smoothstep(0.0, 0.18, abs(value_noise(world.xz * 0.028 + vec2<f32>(macro_a * 2.6, -macro_b * 2.1)) * 2.0 - 1.0));
    let delta_vein = sahel_w * braid_v * (1.0 - smoothstep(81.0, 92.0, height));
    albedo = mix(albedo, srgb_to_linear(vec3<f32>(0.18, 0.30, 0.13)), delta_vein * 0.62);

    // (c) European Alps: fiery golden-orange autumn larch slope belt mixed with dark spruce canopy
    let alpine_w = smoothstep(0.60, 0.80, biome.biome_fx.y) * smoothstep(0.80, 0.98, biome.biome_fx.z);
    let larch_band = alpine_w * smoothstep(80.5, 86.0, height) * (1.0 - smoothstep(106.0, 122.0, height)) * (1.0 - rock_factor * 0.75);
    let larch_mix = smoothstep(0.32, 0.76, value_noise(world.xz * 0.11 + vec2<f32>(4.2, -9.1)));
    let larch_col = mix(vec3<f32>(0.14, 0.22, 0.11), vec3<f32>(0.76, 0.44, 0.08), larch_mix);
    albedo = mix(albedo, larch_col, larch_band * 0.68);

    // (d) Adriatic Karst: warm terra-rossa red-soil pockets tucked into pale limestone strata
    let karst_w = smoothstep(0.75, 0.98, biome.biome_fx.w) * smoothstep(0.60, 0.78, biome.biome_fx.z);
    let terra_rossa = karst_w * smoothstep(0.58, 0.84, macro_b) * (1.0 - rock_factor * 0.55);
    albedo = mix(albedo, vec3<f32>(0.46, 0.22, 0.13), terra_rossa * 0.46);
    // V23: Arctic ice-wedge polygon ridges (~14 m) & Wadden sinuous tidal rivulets
    let poly_a = abs(value_noise(world.xz * 0.075) * 2.0 - 1.0);
    let poly_b = abs(value_noise(world.xz * 0.075 + vec2<f32>(19.4, -13.7)) * 2.0 - 1.0);
    let poly_crack = (1.0 - smoothstep(0.0, 0.16, min(poly_a, poly_b))) * (1.0 - arid_strength) * (1.0 - rock_factor);
    let rivulet = (1.0 - smoothstep(0.0, 0.14, abs(value_noise(world.xz * 0.055 + vec2<f32>(macro_a * 1.8, -macro_b * 1.4)) * 2.0 - 1.0))) * visual_wetness;
    albedo = mix(albedo, wetland * 0.72, clamp(poly_crack * 0.22 + rivulet * 0.45, 0.0, 0.65));
    // High-altitude snow dusting when biome.ground_high is snow-bright (Alpine Pass)
    let snow_cap_enable = smoothstep(0.66, 0.78, biome.ground_high.b);
    let snow_mask = snow_cap_enable * smoothstep(band_high - 4.0, band_rock + 6.0, height) * (1.0 - smoothstep(SLOPE_STEEP, SLOPE_ROCK * 1.4, slope));
    albedo = mix(albedo, biome.ground_high.rgb * 1.08, snow_mask * 0.85);

    // 高频轻扰反照率；地形顶点色为 [1,1,1]，albedo 与 input.color 相乘。
    let albedo_variation = 1.0 + (n_high - 0.5) * HIGH_ALBEDO_VARIATION;
    albedo = albedo * albedo_variation * input.color;
    // 丝状细噪声：草叶小尺度明暗斑点（视觉参数，幅度克制，避免远景高频闪烁）。
    let n_fine = value_noise(world.xz * FINE_FILAMENT_FREQ + vec2<f32>(world.y * 1.7));
    albedo = albedo * (1.0 + (n_fine - 0.5) * FINE_FILAMENT_VARIATION);

    // ---- 统一光照（契约 §3） ----------------------------------------------
    let sun_dir = normalize(camera.sun_exposure.xyz);
    let ndotl = max(dot(normal, sun_dir), 0.0);
    let hemi = hemisphere_ambient(normal);
    let view_dir = normalize(world - camera.camera_position.xyz);
    let rim = fresnel_rim(normal, view_dir, RIM_STRENGTH);

    albedo = srgb_to_linear(albedo);
    let precip_w = camera.camera_position.w;
    let rain_w = clamp(precip_w, 0.0, 1.0);
    let snow_w = clamp(-precip_w, 0.0, 1.0);
    // Natural snow/frost accumulation on upward-facing terrain during Arctic/Alpine snow
    if (snow_w > 0.02) {
        let snow_noise = value_noise(world.xz * 0.18) * 0.65 + value_noise(world.xz * 0.95) * 0.35;
        let snow_mask = smoothstep(0.68, 0.92, normal.y) * smoothstep(0.28, 0.72, snow_noise + snow_w * 0.35) * snow_w;
        albedo = mix(albedo, srgb_to_linear(vec3<f32>(0.88, 0.92, 0.97)), snow_mask * 0.78);
    }
    // Wet peat/shoreline darkening + rain-slick puddle sheen everywhere when raining
    let puddle_n = value_noise(world.xz * 0.42);
    let wet_base = clamp(visual_wetness * smoothstep(0.40, 0.78, puddle_n) + rain_w * smoothstep(0.26, 0.76, puddle_n) * 0.85, 0.0, 1.25);
    let wet_sheen = wet_base * (1.0 - snow_w * 0.85);
    albedo *= (1.0 - wet_sheen * 0.24);
    // V27: Physically sun-projected drifting cumulus cloud shadows (cool-indigo shadow vs warm sunlit terrain)
    let sun_proj = sun_dir.xz / max(sun_dir.y, 0.24);
    let cloud_uv = (world.xz + sun_proj * 950.0) * 0.0022 + vec2<f32>(scene.time_params.x * 0.009, scene.time_params.x * 0.004);
    let c_warp = value_noise(cloud_uv * 0.75 + vec2<f32>(2.1, -5.4));
    let cloud_n = value_noise(cloud_uv + vec2<f32>(c_warp * 0.55)) * 0.65 + value_noise(cloud_uv * 2.4 + vec2<f32>(3.1, 1.7)) * 0.35;
    let cloud_thresh = clamp(0.54 - biome.sky_horizon.w * 0.16, 0.30, 0.72);
    let cloud_cover = smoothstep(cloud_thresh, cloud_thresh + 0.22, cloud_n);
    let cloud_shadow = mix(1.0, 0.36, cloud_cover);
    // V28: 4-step directional geographic relief self-shadowing (carved ravines, ridges & dune slip-faces)
    let s_dir_xz = sun_dir.xz / max(length(sun_dir.xz), 0.001);
    let sun_slope_tan = clamp(sun_dir.y / max(length(sun_dir.xz), 0.15), 0.12, 1.8);
    var relief_occ = 0.0;
    if (geo_fade > 0.02) {
        let h_s1 = geo_relief(world.xz + s_dir_xz * 16.0, biome.biome_fx.z, biome.biome_fx.x);
        let h_s2 = geo_relief(world.xz + s_dir_xz * 42.0, biome.biome_fx.z, biome.biome_fx.x);
        let h_s3 = geo_relief(world.xz + s_dir_xz * 88.0, biome.biome_fx.z, biome.biome_fx.x);
        let h_s4 = geo_relief(world.xz + s_dir_xz * 155.0, biome.biome_fx.z, biome.biome_fx.x);
        let d1 = max((h_s1 - gh0) - 16.0 * sun_slope_tan * 0.22, 0.0) * 0.16;
        let d2 = max((h_s2 - gh0) - 42.0 * sun_slope_tan * 0.22, 0.0) * 0.12;
        let d3 = max((h_s3 - gh0) - 88.0 * sun_slope_tan * 0.22, 0.0) * 0.09;
        let d4 = max((h_s4 - gh0) - 155.0 * sun_slope_tan * 0.22, 0.0) * 0.06;
        relief_occ = clamp((d1 + d2 + d3 + d4) * geo_fade, 0.0, 0.68);
    }
    let shad = shadow_factor(world) * cloud_shadow * (1.0 - relief_occ);
    let to_cam_dir = normalize(camera.camera_position.xyz - world);
    let wet_fresnel = pow(1.0 - max(dot(normal, to_cam_dir), 0.0), 3.4) * wet_sheen * (0.38 + rain_w * 0.45);
    let half_t = normalize(sun_dir + to_cam_dir);
    let wet_spec = pow(max(dot(normal, half_t), 0.0), mix(48.0, 96.0, rain_w)) * wet_sheen * (0.28 + rain_w * 0.35) * shad;
    // V27: Near-field micro-gravel / moss-crevice AO + desert quartz glint + snow diamond-dust sparkle
    let near_micro_w = 1.0 - smoothstep(10.0, 42.0, dist_cam);
    let micro_grit = value_noise(world.xz * 7.8) * 0.6 + value_noise(world.xz * 23.0) * 0.4;
    let near_ao = mix(1.0, 0.76 + 0.38 * micro_grit, near_micro_w * 0.65);
    let glint_cell = value_noise(world.xz * 14.5 + vec2<f32>(camera.camera_position.x * 0.05, camera.camera_position.z * 0.05));
    let sparkle = step(0.89, glint_cell) * pow(max(dot(normal, half_t), 0.0), 64.0) * micro_aa * shad;
    let sand_sparkle = sparkle * biome.biome_fx.x * 0.45;
    let snow_sparkle = sparkle * (snow_mask + biome.biome_fx.y * 0.35) * 0.65;
    let cavity_ao = mix(0.84, 1.06, smoothstep(0.18, 0.82, macro_b)) * near_ao;
    let cool_hemi = mix(hemi, hemi * vec3<f32>(0.82, 0.92, 1.14), clamp(snow_mask * 0.65 + cloud_cover * 0.45, 0.0, 0.75));
    let lit = albedo * cavity_ao * (cool_hemi + sun_direct(ndotl) * shad)
        + mix(scene.ambient_occlusion.rgb, biome.sky_horizon.rgb, 0.45) * wet_fresnel
        + scene.sun_color_intensity.rgb * (rim + (wet_spec + sand_sparkle + snow_sparkle) * scene.sun_color_intensity.w);
    let dist = length(world - camera.camera_position.xyz);
        // 斑块与草丝锚定世界坐标，远处淡出细节。
    let uv = world.xz;
    let turf = value_noise(uv * vec2<f32>(0.63,0.86));
    let footprint = max(length(dpdx(uv)), length(dpdy(uv)));
    var base = lit;
    if (dist < 170.0 && height > 81.0) {
        // 交叉草纹按像素覆盖面积淡出，压住斜看时的闪烁。
        let straw = value_noise(vec2<f32>(uv.x + uv.y*0.48, uv.y*0.26)*47.0);
        let moss = value_noise(uv*8.7);
        let detail = (straw-0.5)*0.23*(1.0-smoothstep(0.012,0.075,footprint))
                   + (moss-0.5)*0.14*(1.0-smoothstep(0.05,0.28,footprint));
        let turf_lo = mix(biome.ground_low.rgb, biome.ground_main.rgb, 0.65);
        let turf_hi = mix(biome.ground_main.rgb, biome.ground_high.rgb, 0.65);
        let turf_color = srgb_to_linear(mix(turf_lo, turf_hi, turf)) + detail * biome.ground_main.w;
        let shade = 0.72 + 0.36 * ndotl + 0.24 * (n_high-0.5);
        base = mix(lit,turf_color*shade,0.88*(1.0-smoothstep(48.0,170.0,dist))*smoothstep(81.0,86.0,height));
    }
    // V18: Finland-specific hide/barn contact shadow + ditch + tractor ruts only active in Finland biome
    let is_finland = step(0.85, biome.ground_high.w);
    let barn = max(abs(uv - vec2<f32>(17.0,-62.0))-vec2<f32>(7.4,3.0),vec2<f32>(0.0));
    let fin_ao = (0.62 + 0.38*smoothstep(0.0,2.3,length(barn)))
        * (0.58 + 0.42*smoothstep(0.0,2.3,length(max(abs(uv-vec2<f32>(0.0,2.5))-vec2<f32>(2.6,1.8),vec2<f32>(0.0)))));
    base *= mix(1.0, fin_ao, is_finland);
    // 与 ground.rs 的 ditch_center_z 一致。水面仅模拟天光反射。
    let bank = abs(uv.y + 5.35 - sin(uv.x*0.24)*2.35);
    if (is_finland > 0.5 && bank < 1.65 && abs(uv.x-4.0) < 34.0) {
        let edge = bank - 0.58 - 0.34*turf - 0.23*(value_noise(uv*5.0)-0.5);
        let wave = value_noise(uv * vec2<f32>(3.0,32.0)+vec2<f32>(0.0,scene.time_params.x*scene.time_params.w*1.7));
        let sky_weight = pow(1.0-clamp(abs(view_dir.y),0.0,1.0),3.0);
        let glint = smoothstep(0.32,0.68,wave)*0.18;
        let stream = mix(srgb_to_linear(vec3<f32>(0.13,0.18,0.16)),srgb_to_linear(vec3<f32>(0.75,0.82,0.88)),sky_weight*0.91+glint);
        let mud = srgb_to_linear(vec3<f32>(0.24,0.205,0.15))*(0.65+value_noise(uv*17.0)*0.65);
        let wet = mix(stream,mud,smoothstep(-0.19,0.04,edge+0.10*(wave-0.5)));
        base = mix(base,wet,(1.0-smoothstep(0.04,0.38,edge))*(1.0-smoothstep(32.0,34.0,abs(uv.x-4.0))));
    }
    // 轮迹边缘由泥土噪声打散，积水只出现在辙内低洼区。
    let rut = abs(abs(uv.y + 11.5 - sin(uv.x*0.045)*1.3)-0.78);
    if (is_finland > 0.5 && rut < 0.53 && abs(uv.x-4.0)<34.0) {
        let grit = value_noise(uv*24.0);
        let depth = 0.22-rut + 0.13*(grit-0.5) + 0.2*(turf-0.5);
        let wet = smoothstep(0.66,0.83,value_noise(uv*vec2<f32>(1.3,7.0))+depth*0.72);
        let clay = srgb_to_linear(vec3<f32>(0.29,0.235,0.17))*(0.73+0.59*grit-depth);
        let puddle = srgb_to_linear(vec3<f32>(0.57,0.63,0.67))*(1.0-abs(view_dir.y));
        let mask = smoothstep(-0.14,0.08,depth)*(1.0-smoothstep(31.0,34.0,abs(uv.x-4.0)));
        base = mix(base,mix(clay,puddle,wet),mask);
    }

    var lit_fog = apply_fog(base, world);
    // Seamless horizon dissolve: fade ultra-distant terrain and DEM edges into sky horizon color.
    let edge_r = max(abs(world.x), abs(world.z));
    let horizon_fade = max(smoothstep(1400.0, 3600.0, dist), smoothstep(3200.0, 4400.0, edge_r));
    let horizon_col = mix(scene.fog_color_density.rgb, biome.sky_horizon.rgb, 0.58);
    lit_fog = mix(lit_fog, horizon_col, clamp(horizon_fade, 0.0, 1.0));
    return output_color(lit_fog);
}
