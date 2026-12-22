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
    let weight = exp(-scene.fog_params.y * h);
    let amount = clamp(1.0 - exp(-max(dist - scene.fog_params.x, 0.0) * (scene.fog_color_density.w * biome.sky_zenith.w) * weight), 0.0, 1.0);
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

// ---- 统一光照 / 雾语义常量（契约 §3，逐字一致；视觉参数） ----

// 风摆参数（视觉参数，非实测）
const SWAY_AMP_M: f32 = 0.14;     // 风满强时叶尖最大 XZ 摆幅（米，档 0.10–0.18）
const GUST_FREQ: f32 = 1.6;       // 全局阵风频率（rad/s，视觉）
const SPATIAL_FREQ: vec2<f32> = vec2<f32>(0.21, 0.17);
const SPATIAL_FINE: vec2<f32> = vec2<f32>(0.03, 0.05);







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

    let tip = clamp(input.aux, 0.0, 1.0);
    var pos = input.position;
    // V18: Biome-driven grass height attenuation (tundra sedge -> arid desert scrub)
    let grass_scale = clamp(biome.ground_high.w, 0.05, 1.2);
    pos.y -= (1.0 - grass_scale) * 0.38 * tip;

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

        // V48: Cohesive traveling macroscopic wind-gust fronts rolling across the meadow + arc-length blade bowing
        let front_phase = dot(pos.xz, wind_dir) * 0.14 - scene.time_params.x * 2.05 + noise2(pos.xz * 0.042) * 3.1;
        let gust_front = 0.5 + 0.5 * sin(front_phase);
        let sway = sin(gust + spatial) * 0.55
            + sin(gust * 1.37 + spatial * 1.6) * 0.20
            + gust_front * 0.85;
        let side = sin(gust * 0.8 + spatial) * 0.28;

        let amp = wind_strength * SWAY_AMP_M * (1.0 + 0.45 * gust_front) * tip * tip;
        let disp = wind_dir * (sway * amp) + wind_perp * (side * amp);

        pos.x += disp.x;
        pos.z += disp.y;
        let bend = length(disp);
        pos.y -= min(bend * bend * 0.42, 0.09) * tip;
    }

    output.clip_position = camera.view_proj * vec4<f32>(pos, 1.0);
    output.normal = input.normal;
    output.color = input.color;
    output.world_position = pos;
    output.aux = input.aux;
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

    // V49: Botanically calibrated linear chlorophyll palette (fixes double-gamma pale-beige washout)
    let nz = noise2(wp.xz * 0.42 + vec2<f32>(0.0, scene.time_params.x * 0.04));
    let clump = noise2(wp.xz * 2.15 + vec2<f32>(5.7, 1.3));
    let macro_g = noise2(wp.xz * 0.048 + vec2<f32>(11.2, -7.4));
    let tip_blend = clamp(input.aux, 0.0, 1.0);

    // Biome ground uniforms are unencoded sRGB in BiomeUniform; convert once to linear!
    let bio_main_lin = srgb_to_linear(biome.ground_main.rgb);
    let bio_high_lin = srgb_to_linear(biome.ground_high.rgb);
    let bio_low_lin  = srgb_to_linear(biome.ground_low.rgb);

    // Rich dark mossy base -> lush emerald mid-blade -> sun-cured golden-olive tips
    let bio_root = mix(bio_low_lin * 0.62, bio_main_lin * 0.48, 0.55);
    let bio_mid  = bio_main_lin * vec3<f32>(0.78, 1.04, 0.64);
    let bio_tip  = mix(bio_mid * 1.24, bio_high_lin * vec3<f32>(1.06, 0.98, 0.62), 0.44);
    var bio_blade = mix(bio_root, bio_mid, smoothstep(0.0, 0.55, tip_blend));
    bio_blade = mix(bio_blade, bio_tip, smoothstep(0.45, 1.0, tip_blend));

    // Patchy autumn straw / seed-head warmth on dry hummocks
    let dry_patch = smoothstep(0.56, 0.90, macro_g * 0.68 + clump * 0.32);
    let straw_lin = srgb_to_linear(vec3<f32>(0.54, 0.45, 0.22));
    bio_blade = mix(bio_blade, straw_lin, dry_patch * pow(tip_blend, 1.35) * 0.52);

    // Blend with per-species linear vertex color (input.color is already srgb_to_linear from Vertex::new)
    let vtx_weight = clamp(biome.ground_high.w * 0.54, 0.14, 0.56);
    let bio_tint = mix(bio_blade, input.color, vtx_weight);
    let albedo = bio_tint * (0.82 + 0.34 * nz) * (0.88 + 0.24 * clump);

    let hemi = hemisphere_ambient(n);
    // Soft wrap diffuse lighting for thin cylindrical/ribbon grass blades
    let raw_ndotl = dot(n, sun_dir);
    let ndotl = clamp((raw_ndotl + 0.28) / 1.28, 0.0, 1.0);
    let view_dir = normalize(wp - camera.camera_position.xyz);
    let to_cam = -view_dir;
    let facing = dot(n, view_dir);
    let back_shade = mix(0.82, 1.0, smoothstep(-0.30, 0.15, facing));

    // Deep root self-occlusion so blades anchor seamlessly into meadow turf without floating triangle edges
    let tip = clamp(input.aux, 0.0, 1.0);
    let root_shade = mix(0.24, 1.06, pow(tip, 0.68));

    // V41: 1:1 cloud shadow projection locked to V38 3D volumetric cumulus islands (y = 640 m)
    let g_sun_proj = sun_dir.xz / max(sun_dir.y, 0.22);
    let g_drift = vec2<f32>(scene.time_params.x * 8.5, scene.time_params.x * 3.2);
    let g_pm = (wp.xz + g_sun_proj * max(640.0 - wp.y, 0.0) + g_drift) * 0.00048;
    let g_cov = noise2(g_pm) * 0.68 + noise2(g_pm * 2.15 + vec2<f32>(11.2, 4.8)) * 0.32;
    let g_th = 0.52 + clamp(biome.sky_horizon.w * 0.12, -0.08, 0.10);
    let g_cloud_shad = mix(1.0, 0.32, smoothstep(g_th, g_th + 0.15, g_cov));
    let shad = shadow_factor(wp) * g_cloud_shad;

    // V49: Waxy cuticle micro-specular sheen + backlit chlorophyll SSS translucency + wind-gust wave
    let golden_g = (1.0 - smoothstep(0.04, 0.34, sun_dir.y)) * smoothstep(-0.05, 0.06, sun_dir.y);
    let through = pow(max(dot(view_dir, sun_dir), 0.0), 2.8) * pow(tip, 1.4);
    let half_g = normalize(sun_dir + to_cam);
    let waxy_spec = pow(max(dot(n, half_g), 0.0), 26.0) * 0.075 * tip * shad;

    let raw_wf = vec2<f32>(scene.flow_dir.z, scene.flow_dir.w);
    let wf_dir = raw_wf / max(length(raw_wf), 0.0001);
    let gust_wave = sin(dot(wp.xz, wf_dir) * 0.14 - scene.time_params.x * 2.05 + noise2(wp.xz * 0.042) * 3.1);
    let gust_shimmer = 1.0 + (0.12 * gust_wave + 0.14 * smoothstep(0.32, 0.92, gust_wave)) * tip * tip;
    let sss_tint = mix(vec3<f32>(0.86, 1.18, 0.34), vec3<f32>(1.30, 0.88, 0.30), golden_g * 0.72);
    // Nocturnal silver-blue moonlight + boreal aurora dew sheen on meadow blades
    let night_g = 1.0 - smoothstep(-0.04, 0.12, sun_dir.y);
    var night_fill_g = vec3<f32>(0.0);
    if (night_g > 0.01) {
        let moon_dir_g = normalize(vec3<f32>(-sun_dir.x * 0.75 + 0.32, clamp(0.46 - sun_dir.y * 0.55, 0.16, 0.62), -sun_dir.z * 0.75 - 0.28));
        let m_ndotl = max(dot(n, moon_dir_g), 0.0);
        let aur_g = smoothstep(0.06, 0.42, max(biome.biome_fx.y, biome.biome_fx.z * 0.65)) * (1.0 - biome.biome_fx.x * 0.92);
        let moon_dew = srgb_to_linear(vec3<f32>(0.34, 0.48, 0.74)) * (0.14 + 0.26 * m_ndotl * tip);
        let aur_dew = srgb_to_linear(vec3<f32>(0.06, 0.34, 0.24)) * aur_g * (0.12 + 0.14 * tip);
        night_fill_g = (moon_dew + aur_dew) * night_g;
    }

    var lit = albedo * (hemi + sun_direct(ndotl) * 1.18 * shad + night_fill_g) * back_shade * root_shade * gust_shimmer;
    lit += albedo * sss_tint * scene.sun_color_intensity.rgb * scene.sun_color_intensity.w * (through * 0.78 + 0.10 * tip) * shad;
    lit += scene.sun_color_intensity.rgb * (waxy_spec * scene.sun_color_intensity.w) * gust_shimmer;
    lit = apply_fog(lit, wp);
    return output_color(lit);
}
