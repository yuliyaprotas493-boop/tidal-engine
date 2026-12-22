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
};

struct VertexOutput {
    @builtin(position) clip_position: vec4<f32>,
    @location(0) normal: vec3<f32>,
    @location(1) color: vec3<f32>,
    @location(2) world_position: vec3<f32>,
    @location(3) aux: f32,
};

// ---- 统一光照 / 雾语义常量（契约 §3，逐字一致；视觉参数） ----

// V15 北欧湖泊光学：Beer-Lambert 泥炭浅水→深蓝绿、多频风浪/毛细波、天空云层与岸线林带倒影、GGX 阳光闪烁
const SHALLOW_COLOR: vec3<f32> = vec3<f32>(0.22, 0.25, 0.16); // Nordic peat-amber gravel shallow
const MID_COLOR: vec3<f32>     = vec3<f32>(0.08, 0.18, 0.18);
const DEEP_COLOR: vec3<f32>    = vec3<f32>(0.025, 0.075, 0.115);
const SKY_HORIZON: vec3<f32>   = vec3<f32>(0.68, 0.77, 0.86);
const SKY_ZENITH: vec3<f32>    = vec3<f32>(0.15, 0.31, 0.58);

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

fn fbm3(p: vec2<f32>) -> f32 {
    let rot = mat2x2<f32>(0.80, -0.60, 0.60, 0.80);
    var acc = 0.5 * noise2(p);
    var q = rot * p * 2.07 + vec2<f32>(7.1, 13.4);
    acc += 0.3 * noise2(q);
    q = rot * q * 2.11 + vec2<f32>(19.3, 4.7);
    acc += 0.2 * noise2(q);
    return acc;
}


// V27: Compact 3x3 Voronoi cellular metric -> vec3(d1, edge_dist = d2 - d1, cell_hash)
fn voronoi_cell(p: vec2<f32>) -> vec3<f32> {
    let n = floor(p);
    let f = fract(p);
    var md1 = 8.0;
    var md2 = 8.0;
    var cid = 0.0;
    for (var j: i32 = -1; j <= 1; j++) {
        for (var i: i32 = -1; i <= 1; i++) {
            let g = vec2<f32>(f32(i), f32(j));
            let cell = n + g;
            let o = vec2<f32>(hash21(cell), hash21(cell + vec2<f32>(41.7, 17.3)));
            let r = g + o - f;
            let d = dot(r, r);
            if (d < md1) {
                md2 = md1;
                md1 = d;
                cid = o.x;
            } else if (d < md2) {
                md2 = d;
            }
        }
    }
    let d1 = sqrt(md1);
    let d2 = sqrt(md2);
    return vec3<f32>(d1, d2 - d1, cid);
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
    let wp = input.world_position;
    let sun_dir = normalize(camera.sun_exposure.xyz);
    let to_cam = camera.camera_position.xyz - wp;
    let dist = length(to_cam);
    let view_dir = to_cam / max(dist, 0.001);

    let depth = clamp(input.color.r, 0.0, 1.0);
    let t = scene.time_params.x;
    let speed = max(scene.time_params.z, 0.35);
    let wind = clamp(scene.time_params.w, 0.2, 1.5);
    var flow = vec2<f32>(scene.flow_dir.x, scene.flow_dir.y);
    flow = flow / max(length(flow), 0.0001);
    let flow_p = vec2<f32>(-flow.y, flow.x);

    // V39: Photographic 3-scale capillary micro-ripples (silky high-frequency wind facets like real alpine lakes)
    let aa = 1.0 / (1.0 + dist * 0.010);
    let aa_hi = 1.0 / (1.0 + dist * 0.028);
    let p_swell = wp.xz * 0.30 + flow * (-t * speed * 0.42);
    let p_cap   = wp.xz * 1.45 + flow * (-t * speed * 1.08) + flow_p * (t * 0.35);
    let p_micro = wp.xz * 4.20 + flow * (-t * speed * 1.65) - flow_p * (t * 0.62);

    let h0 = fbm3(p_swell) * 0.52 + noise2(p_cap) * 0.30 * aa + noise2(p_micro) * 0.18 * aa_hi;
    let eps = 0.16;
    let hx = fbm3(p_swell + vec2<f32>(eps * 0.30, 0.0)) * 0.52
           + noise2(p_cap + vec2<f32>(eps * 1.45, 0.0)) * 0.30 * aa
           + noise2(p_micro + vec2<f32>(eps * 4.20, 0.0)) * 0.18 * aa_hi;
    let hz = fbm3(p_swell + vec2<f32>(0.0, eps * 0.30)) * 0.52
           + noise2(p_cap + vec2<f32>(0.0, eps * 1.45)) * 0.30 * aa
           + noise2(p_micro + vec2<f32>(0.0, eps * 4.20)) * 0.18 * aa_hi;

    // V21: Macro wind-gust patches break uniform noise during soaring bird's-eye flight
    let gust_p = wp.xz * 0.028 + flow * (-t * 0.06);
    let wind_gust = mix(0.58, 1.38, smoothstep(0.28, 0.76, fbm3(gust_p)));
    // Gentle calm-lake wave slope modulated by depth (quieter right along the reed shore)
    let shore_calm = mix(0.35, 1.0, smoothstep(0.0, 0.22, depth));
    let wave_str = 0.26 * wind * wind_gust * biome.water_shallow.w * shore_calm * mix(0.45, 1.0, aa);
    var n_raw = vec3<f32>((h0 - hx) * wave_str / eps, 1.0, (h0 - hz) * wave_str / eps);
    // Interactive skim wake ripples when player/bird flies low or wades near water.
    let wake_vec = wp.xz - camera.camera_position.xz;
    let wake_r = length(wake_vec);
    let wake_h = abs(camera.camera_position.y - wp.y);
    if (wake_r < 14.0 && wake_h < 9.0) {
        let wake_env = (1.0 - smoothstep(0.6, 14.0, wake_r)) * (1.0 - smoothstep(1.5, 9.0, wake_h));
        let ring = cos(wake_r * 3.8 - t * 9.5) * wake_env * 0.26;
        let wdir = wake_vec / max(wake_r, 0.05);
        n_raw.x += wdir.x * ring;
        n_raw.z += wdir.y * ring;
    }
    // Procedural raindrop impact rings across water surface (distance-AA'd, zero shimmer).
    let rain_w = clamp(camera.camera_position.w, 0.0, 1.0);
    if (rain_w > 0.05 && aa > 0.08) {
        let cell = floor(wp.xz * 1.45);
        let f = fract(wp.xz * 1.45) - vec2<f32>(0.5);
        let phase = fract(hash21(cell) + t * (1.35 + 0.55 * hash21(cell + vec2<f32>(7.3, 2.1))));
        let r_d = length(f);
        let ring_r = phase * 0.48;
        let drop_ring = sin((r_d - ring_r) * 34.0) * exp(-abs(r_d - ring_r) * 18.0) * (1.0 - phase) * rain_w * aa * 0.22;
        let rdir = f / max(r_d, 0.04);
        n_raw.x += rdir.x * drop_ring;
        n_raw.z += rdir.y * drop_ring;
    }
    let n = normalize(n_raw);

    // 1. V18+V50: Multi-biome Beer-Lambert water optics + Snell-refracted submerged pebble/sand bed in littoral shelf
    let shallow_lin = biome.water_shallow.rgb;
    let deep_lin    = biome.water_deep.rgb;
    let mid_lin     = mix(shallow_lin, deep_lin, 0.48);
    var body_col = mix(shallow_lin, mid_lin, smoothstep(0.0, 0.35, depth));
    body_col = mix(body_col, deep_lin, smoothstep(0.28, 1.0, depth));
    let clarity_pos_pre = max(biome.biome_fx.w, 0.0);
    let shallow_vis = (1.0 - smoothstep(0.01, 0.30, depth)) * (1.0 - biome.biome_fx.x * 0.82) * (1.0 - max(-biome.biome_fx.w, 0.0) * 0.55);
    var v50_caustic_web = 0.0;
    if (shallow_vis > 0.01 && aa > 0.05) {
        // Snell-refracted bed coordinates bent by capillary wave normal
        let bed_uv = wp.xz + n.xz * (0.16 + depth * 1.15);
        let bed_v = voronoi_cell(bed_uv * 3.4 + vec2<f32>(1.7, -4.2));
        let bed_peb = smoothstep(0.03, 0.22, bed_v.y);
        let bed_sand = mix(biome.ground_low.rgb * 0.62, biome.ground_main.rgb * 0.68, noise2(bed_uv * 1.4));
        let bed_stone = mix(srgb_to_linear(vec3<f32>(0.16, 0.15, 0.13)), srgb_to_linear(vec3<f32>(0.36, 0.32, 0.25)), bed_v.z);
        let bed_alb = mix(bed_sand, bed_stone, bed_peb * 0.68);
        // Physical Beer-Lambert exponential absorption (red attenuates fastest -> turquoise/amber littoral transition)
        let beer_trans = exp(-depth * vec3<f32>(6.8, 3.4, 2.5));
        let bed_seen = bed_alb * beer_trans;
        body_col = mix(body_col, bed_seen, shallow_vis * aa * mix(0.55, 0.84, clarity_pos_pre));
        // V50: Crisp dual-layer Voronoi optical caustic lattice across ALL clear/boreal shallow shelves
        let vc_a = voronoi_cell(bed_uv * 0.78 + vec2<f32>(t * 0.16, -t * 0.11));
        let vc_b = voronoi_cell(bed_uv * 1.08 + vec2<f32>(-t * 0.14, t * 0.18));
        let net_a = 1.0 - smoothstep(0.0, 0.17, vc_a.y);
        let net_b = 1.0 - smoothstep(0.0, 0.19, vc_b.y);
        v50_caustic_web = clamp(net_a * net_b * 1.65 + (net_a + net_b) * 0.18, 0.0, 1.2) * shallow_vis * aa * mix(0.45, 1.05, clarity_pos_pre);
    }

    // V21+V50: Animated shallow-water caustic shimmer fused with Voronoi optical web
    let c_uv1 = wp.xz * 0.85 + vec2<f32>(t * 0.18, -t * 0.13);
    let c_uv2 = wp.xz * 1.12 + vec2<f32>(-t * 0.15, t * 0.21);
    let caustic_raw = 1.0 - abs(noise2(c_uv1) * 2.0 - 1.0);
    let caustic_raw2 = 1.0 - abs(noise2(c_uv2) * 2.0 - 1.0);
    let caustic = pow(clamp(caustic_raw * caustic_raw2, 0.0, 1.0), 2.4) * (1.0 - smoothstep(0.02, 0.36, depth)) * aa + v50_caustic_web * 0.85;

    let hemi = hemisphere_ambient(n);
    let ndotl = max(dot(n, sun_dir), 0.0);
    // V39: Water cloud shadows locked 1:1 to V38 3D volumetric cumulus islands
    let sun_proj_w = sun_dir.xz / max(sun_dir.y, 0.22);
    let w_drift = vec2<f32>(t * 8.5, t * 3.2);
    let w_pm = (wp.xz + sun_proj_w * max(640.0 - wp.y, 0.0) + w_drift) * 0.00048;
    let w_cloud_n = fbm3(w_pm) * 0.72 + noise2(w_pm * 2.15 + vec2<f32>(11.2, 4.8)) * 0.28;
    let w_cloud_th = 0.52 + clamp(biome.sky_horizon.w * 0.12, -0.08, 0.10);
    let w_cloud_shad = mix(0.34, 1.0, 1.0 - smoothstep(w_cloud_th, w_cloud_th + 0.15, w_cloud_n));
    let shad = shadow_factor(wp) * w_cloud_shad;
    let base_lit = (body_col + shallow_lin * caustic * 0.55) * (hemi + sun_direct(ndotl) * shad);

    // 2. V39: Deep photographic cobalt sky + V38 cumulus + crisp snow-capped hero massif mirror reflection
    let refl_dir = reflect(-view_dir, n);
    let r_elev = clamp(refl_dir.y, 0.0, 1.0);
    let clear_w = 1.0 - clamp(abs(camera.camera_position.w) * 0.85, 0.0, 0.85);
    let cobalt_w = srgb_to_linear(vec3<f32>(0.09, 0.26, 0.62));
    let zen_refl = mix(biome.sky_zenith.rgb, mix(biome.sky_zenith.rgb * vec3<f32>(0.58, 0.78, 1.28), cobalt_w, 0.45), 0.72 * clear_w);
    var sky_refl = mix(biome.sky_horizon.rgb, zen_refl, pow(r_elev, 0.54));
    // V46: 1:1 synced mirror lake reflection of the live Boreal Aurora Curtain shimmering across capillary ripples
    let night_w_refl = (1.0 - smoothstep(-0.04, 0.10, sun_dir.y)) * clear_w;
    let aur_bio_w = smoothstep(0.06, 0.42, max(biome.biome_fx.y, biome.biome_fx.z * 0.65)) * (1.0 - biome.biome_fx.x * 0.92);
    if (night_w_refl * aur_bio_w > 0.01 && r_elev > 0.04) {
        let inv_yr = 1.0 / max(r_elev + 0.14, 0.15);
        var aur_r = vec3<f32>(0.0);
        let cg_w = srgb_to_linear(vec3<f32>(0.08, 0.96, 0.46));
        let ct_w = srgb_to_linear(vec3<f32>(0.06, 0.70, 0.78));
        let cv_w = srgb_to_linear(vec3<f32>(0.60, 0.16, 0.74));
        for (var ri: i32 = 0; ri < 4; ri++) {
            let fi = (f32(ri) + 0.5) / 4.0;
            let ap = refl_dir.xz * inv_yr * (1.05 + fi * 1.25);
            let wrp = (fbm3(vec2<f32>(ap.x * 0.42 + t * 0.015, ap.y * 0.42 - t * 0.01)) - 0.5) * 1.35;
            let a1 = -2.85 + sin(ap.x * 0.72 + t * 0.05) * 0.65 + wrp;
            let a2 = -4.25 + cos(ap.x * 0.58 - t * 0.04 + 1.2) * 0.85 - wrp * 0.75;
            let d1 = abs(ap.y - a1);
            let d2 = abs(ap.y - a2);
            let sh = 14.0 - fi * 8.5;
            let crt = max(exp(-d1 * d1 * sh), exp(-d2 * d2 * sh * 0.75) * 0.65);
            let ray_w = 0.42 + 0.58 * noise2(vec2<f32>(ap.x * 4.2 + wrp * 1.5 + t * 0.035, ap.y * 1.5));
            let vp = smoothstep(0.0, 0.15, fi) * exp(-fi * 2.1);
            let em = select(mix(ct_w, cv_w, clamp((fi - 0.38) / 0.62, 0.0, 1.0)), mix(cg_w, ct_w, clamp(fi / 0.38, 0.0, 1.0)), fi < 0.38);
            aur_r += em * crt * ray_w * vp * 0.72;
        }
        sky_refl += aur_r * night_w_refl * aur_bio_w * smoothstep(0.04, 0.14, r_elev);
    }
    // World-locked reflected V38 3D cumulus clouds (dark slate bellies + luminous sunlit crowns)
    let r_cloud_t = min((680.0 - wp.y) / max(refl_dir.y, 0.09), 8500.0);
    let r_cloud_xz = wp.xz + refl_dir.xz * r_cloud_t;
    let r_cq = (r_cloud_xz + w_drift) * 0.00048;
    let r_cov = fbm3(r_cq) * 0.70 + noise2(r_cq * 2.15 + vec2<f32>(11.2, 4.8)) * 0.30;
    let r_cloud = smoothstep(w_cloud_th, w_cloud_th + 0.15, r_cov);
    let r_cloud_col = mix(srgb_to_linear(vec3<f32>(0.22, 0.29, 0.42)), srgb_to_linear(vec3<f32>(0.98, 0.98, 0.97)), 0.45 + 0.55 * max(sun_dir.y, 0.0));
    sky_refl = mix(sky_refl, r_cloud_col, r_cloud * 0.78 * smoothstep(0.03, 0.22, r_elev));
    // Reflected monumental North Snow-Capped Hero Massif + flanking peaks shimmering across lake ripples
    if (r_elev < 0.36) {
        let m_az = atan2(refl_dir.x, -refl_dir.z);
        let hero_g = exp(-pow((m_az - 0.29) / 0.34, 2.0));
        let hero_w = exp(-pow((m_az + 0.54) / 0.32, 2.0)) * 0.82;
        let m_ridge = fbm3(vec2<f32>(m_az * 3.4 + 1.7, 0.8)) * 0.55 + fbm3(vec2<f32>(m_az * 8.2 - 2.4, 2.1)) * 0.45;
        let m_amp = 0.10 + biome.biome_fx.z * 0.14 + biome.biome_fx.z * biome.biome_fx.y * 0.10;
        let m_peak_elev = max(max(hero_g, hero_w) * m_amp * (0.78 + 0.28 * m_ridge), m_amp * 0.42 * m_ridge);
        let m_mask = (1.0 - smoothstep(m_peak_elev - 0.012, m_peak_elev + 0.010, r_elev)) * smoothstep(0.005, 0.025, m_peak_elev);
        let m_base = mix(srgb_to_linear(biome.ground_slope.rgb) * 0.48, biome.sky_horizon.rgb * 0.62, 0.30);
        let m_snow = srgb_to_linear(vec3<f32>(0.90, 0.94, 0.99)) * (0.48 + 0.52 * max(sun_dir.y, 0.0));
        let gully_r = sin(m_az * 24.0) * 0.08;
        let snow_cap = smoothstep(m_peak_elev * (0.50 + gully_r), m_peak_elev * (0.82 + gully_r), r_elev) * max(biome.biome_fx.y, 0.38 * (1.0 - biome.biome_fx.x));
        sky_refl = mix(sky_refl, mix(m_base, m_snow, snow_cap * 0.86), m_mask * 0.85);
    }
    // V40: Lush emerald-conifer & autumn-gold birch shoreline canopy mirror reflection
    let shore_band = (1.0 - smoothstep(0.02, 0.36, depth)) * (1.0 - smoothstep(0.04, 0.34, r_elev));
    let grove_w = smoothstep(0.45, 0.74, fbm3(wp.xz * 0.0045)) * (1.0 - biome.biome_fx.x * 0.90);
    let emerald_bank = clamp(biome.ground_main.rgb * 0.46, vec3<f32>(0.03), vec3<f32>(0.32));
    let autumn_bank = srgb_to_linear(vec3<f32>(0.58, 0.28, 0.07)) * (0.55 + 0.45 * max(sun_dir.y, 0.0));
    let bank_mix = mix(emerald_bank, autumn_bank, grove_w * 0.65);
    let forest_mirror = bank_mix * (0.70 + 0.42 * noise2(wp.xz * 0.22));
    sky_refl = mix(sky_refl, forest_mirror, shore_band * clamp(biome.water_deep.w * 1.15, 0.0, 0.92));

    // Physical water Schlick Fresnel (F0 = 0.02)
    let cos_theta = max(dot(n, view_dir), 0.0);
    let fresnel = clamp(0.02 + 0.98 * pow(1.0 - cos_theta, 5.0), 0.0, 0.96);
    var water_color = mix(base_lit, sky_refl, fresnel);

    let arid_w = biome.biome_fx.x;
    // 3. Dual-lobe sun sparkle + V33 backlit wave-crest subsurface scattering (turquoise/emerald glow)
    let half_v = normalize(sun_dir + view_dir);
    let ndoth = max(dot(n, half_v), 0.0);
    // V43: Molten-gold sunset glitter path + silver-blue nocturnal moonpath shimmer across capillary ripples
    let sunset_w = (1.0 - smoothstep(0.02, 0.30, sun_dir.y)) * smoothstep(-0.08, 0.04, sun_dir.y);
    let glint_tight = pow(ndoth, 280.0) * (1.18 + sunset_w * 0.65);
    let glint_broad = pow(ndoth, 26.0) * (0.14 + sunset_w * 0.26);
    let glint_tint = mix(scene.sun_color_intensity.rgb, srgb_to_linear(vec3<f32>(1.00, 0.64, 0.28)) * 1.25, sunset_w * 0.68);
    water_color += glint_tint * (glint_tight + glint_broad) * scene.sun_color_intensity.w * shad;
    let night_w = 1.0 - smoothstep(-0.04, 0.14, sun_dir.y);
    if (night_w > 0.01) {
        let moon_dir_w = normalize(vec3<f32>(-sun_dir.x * 0.75 + 0.32, clamp(0.46 - sun_dir.y * 0.55, 0.16, 0.62), -sun_dir.z * 0.75 - 0.28));
        let half_m = normalize(moon_dir_w + view_dir);
        let ndoth_m = max(dot(n, half_m), 0.0);
        let moon_glint = pow(ndoth_m, 160.0) * 0.58 + pow(ndoth_m, 24.0) * 0.09;
        water_color += srgb_to_linear(vec3<f32>(0.76, 0.86, 1.00)) * moon_glint * night_w * w_cloud_shad;
    }
    let back_scatter = pow(max(dot(view_dir, -sun_dir), 0.0), 4.0) * smoothstep(0.45, 0.82, h0) * (1.0 - arid_w * 0.85);
    let sss_tint = mix(shallow_lin * 1.45, srgb_to_linear(vec3<f32>(0.10, 0.52, 0.48)), 0.45);
    water_color += sss_tint * back_scatter * 0.42 * clamp(scene.sun_color_intensity.w, 0.2, 1.3) * shad * aa;

    // 4. V27: Crystal coastal caustics & wind-driven whitecap foam (Adriatic / Alpine)
    let clarity_pos = max(biome.biome_fx.w, 0.0);
    if (clarity_pos > 0.15) {
        let vc1 = voronoi_cell(wp.xz * 0.65 + vec2<f32>(t * 0.16, -t * 0.12));
        let vc2 = voronoi_cell(wp.xz * 0.92 + vec2<f32>(-t * 0.13, t * 0.19));
        let c_net = (1.0 - smoothstep(0.0, 0.16, vc1.y)) * (1.0 - smoothstep(0.0, 0.18, vc2.y));
        let crystal_caustic = c_net * (1.0 - smoothstep(0.04, 0.48, depth)) * clarity_pos * aa;
        water_color += shallow_lin * crystal_caustic * 0.95 * (0.4 + 0.6 * shad);
        let crest = smoothstep(0.64 - rain_w * 0.08, 0.86, h0 * wind_gust) * smoothstep(0.18, 0.55, depth) * (clarity_pos + rain_w * 0.35) * 0.42;
        water_color = mix(water_color, srgb_to_linear(vec3<f32>(0.90, 0.94, 0.96)) * (hemi + sun_direct(ndotl) * shad), clamp(crest, 0.0, 0.65));
    }

    // 5. V27: Wadden Sea dendritic tidal mudflat fingers, silt plumes & marsh duckweed
    let marsh_w = max(-biome.biome_fx.w, 0.0);
    if (marsh_w > 0.15) {
        let warp_m = fbm3(wp.xz * 0.022 + vec2<f32>(5.1, -3.7));
        let dendritic = abs(fbm3(wp.xz * 0.065 + vec2<f32>(warp_m * 2.6, -warp_m * 2.1)) * 2.0 - 1.0);
        let tidal_creek = 1.0 - smoothstep(0.02, 0.16, dendritic);
        let bar_n = fbm3(wp.xz * 0.045 + vec2<f32>(3.4, -7.1));
        let tidal_ripple = 0.5 + 0.5 * sin(wp.x * 1.8 + wp.z * 0.9 + bar_n * 6.0);
        let mudflat_mask = smoothstep(0.44, 0.70, bar_n + (0.38 - depth) * 1.18) * (1.0 - smoothstep(0.24, 0.52, depth)) * (1.0 - tidal_creek * 0.82) * marsh_w;
        let mud_albedo = mix(srgb_to_linear(biome.ground_low.rgb) * 0.78, srgb_to_linear(biome.ground_high.rgb) * 0.74, tidal_ripple * 0.55);
        let mud_wet_spec = pow(ndoth, 42.0) * 0.28 * shad + sky_refl * 0.26;
        let mud_lit = mud_albedo * (hemi + sun_direct(ndotl) * shad) + mud_wet_spec;
        water_color = mix(water_color, mud_lit, clamp(mudflat_mask * 0.90, 0.0, 0.92));
        let duck_n = fbm3(wp.xz * 0.42 + vec2<f32>(t * 0.02, -t * 0.01));
        let duck_mask = smoothstep(0.64, 0.82, duck_n) * (1.0 - smoothstep(0.08, 0.34, depth)) * marsh_w * 0.48;
        let duck_col = srgb_to_linear(vec3<f32>(0.24, 0.34, 0.14)) * (hemi + sun_direct(ndotl) * shad);
        water_color = mix(water_color, duck_col, duck_mask);
    }

    // 6. V27: Sahara cracked salt-pan / sabkha & Sahel braided sandbars
    if (arid_w > 0.22) {
        let sabkha_n = fbm3(wp.xz * 0.032 + vec2<f32>(-9.2, 4.8));
        let dry_thresh = mix(0.22, 0.68, arid_w);
        let sabkha_mask = (1.0 - smoothstep(dry_thresh - 0.18, dry_thresh + 0.14, depth + (sabkha_n - 0.5) * 0.24)) * smoothstep(0.22, 0.65, arid_w);
        if (sabkha_mask > 0.01) {
            let crack_v = voronoi_cell(wp.xz * 0.52);
            let crack_line = 1.0 - smoothstep(0.015, 0.085, crack_v.y);
            let salt_rim = smoothstep(0.06, 0.20, crack_v.y) * (1.0 - smoothstep(0.20, 0.42, crack_v.y));
            let silt_base = mix(srgb_to_linear(biome.ground_main.rgb) * 1.04, srgb_to_linear(biome.ground_high.rgb) * 1.12, sabkha_n);
            let salt_crust = srgb_to_linear(vec3<f32>(0.86, 0.82, 0.74));
            var dry_col = mix(silt_base, salt_crust, salt_rim * 0.45 * arid_w);
            dry_col *= mix(1.0, 0.46, crack_line * 0.85);
            let salt_glint = pow(max(dot(vec3<f32>(0.0, 1.0, 0.0), half_v), 0.0), 90.0) * step(0.84, noise2(wp.xz * 8.5)) * 0.35 * arid_w * aa;
            let dry_lit = dry_col * (hemi + sun_direct(max(sun_dir.y, 0.0)) * shad) + scene.sun_color_intensity.rgb * salt_glint;
            water_color = mix(water_color, dry_lit, clamp(sabkha_mask * 0.96, 0.0, 0.98));
        }
    }

    // 7. V27: Arctic drift-ice floes & Alpine glacial shore-ice shelf
    let ice_w = biome.biome_fx.y;
    if (ice_w > 0.35) {
        let drift_uv = wp.xz * 0.085 + flow * (-t * 0.015);
        let ice_v = voronoi_cell(drift_uv);
        // Tundra: scattered drifting pack-ice floes; Alpine: shore-hugging crystalline glacial shelf
        let shore_ice = 1.0 - smoothstep(0.08, 0.38, depth);
        let floe_prob = mix(shore_ice * 0.92, clamp(0.38 + shore_ice * 0.55, 0.0, 0.92), smoothstep(0.80, 0.94, ice_w));
        let has_floe = step(1.0 - floe_prob, ice_v.z);
        let floe_body = smoothstep(0.04, 0.14, ice_v.y) * has_floe * smoothstep(0.35, 0.72, ice_w);
        let cyan_rim = smoothstep(0.01, 0.06, ice_v.y) * (1.0 - smoothstep(0.06, 0.16, ice_v.y)) * has_floe * smoothstep(0.35, 0.72, ice_w);
        if (floe_body > 0.01 || cyan_rim > 0.01) {
            let snow_top = srgb_to_linear(vec3<f32>(0.88, 0.92, 0.96)) * (0.90 + 0.16 * noise2(wp.xz * 0.8));
            let ice_cyan = srgb_to_linear(vec3<f32>(0.36, 0.74, 0.84));
            let ice_lit = mix(ice_cyan, snow_top, floe_body) * (hemi * vec3<f32>(0.90, 0.96, 1.06) + sun_direct(max(sun_dir.y, 0.0)) * shad);
            water_color = mix(water_color, ice_lit, clamp(max(floe_body * 0.96, cyan_rim * 0.72), 0.0, 0.96));
        }
    }

    // 8. V33+V50: Organic lacy Voronoi swash foam, receding backwash filigree & waterline meniscus bubbles
    let foam_n = fbm3(wp.xz * 2.6 + flow * (-t * 0.28));
    let swash_phase = depth * 48.0 - t * 2.25 + foam_n * 4.4;
    let lap_wave = sin(swash_phase);
    let backwash = sin(swash_phase * 0.5 + 1.4);
    var lacy_cell = 0.65;
    if (depth < 0.16 && aa > 0.06) {
        let fv = voronoi_cell(wp.xz * 4.8 + flow * (-t * 0.22) + vec2<f32>(foam_n * 1.4, -foam_n * 1.1));
        lacy_cell = 1.0 - smoothstep(0.02, 0.24, fv.y);
    }
    let lap_band = smoothstep(0.64, 0.95, lap_wave) * (1.0 - smoothstep(0.014, 0.145, depth)) * smoothstep(0.003, 0.018, depth) * (0.42 + 0.58 * lacy_cell);
    let receding_lace = smoothstep(0.52, 0.92, backwash) * (1.0 - smoothstep(0.018, 0.11, depth)) * lacy_cell * 0.30;
    let edge_foam = (1.0 - smoothstep(0.0, 0.036, depth)) * smoothstep(0.42, 0.78, foam_n + lacy_cell * 0.28);
    let foam = clamp(edge_foam * 0.42 + (lap_band * 0.34 + receding_lace) * wind, 0.0, 0.68) * aa * (1.0 - arid_w * 0.82);
    let foam_night = srgb_to_linear(vec3<f32>(0.42, 0.56, 0.74)) * night_w * 0.30;
    let foam_lit = srgb_to_linear(vec3<f32>(0.88, 0.91, 0.92)) * (hemi + sun_direct(ndotl) * shad + foam_night);
    water_color = mix(water_color, foam_lit, foam);

    water_color = apply_fog(water_color, wp);

    // V39: 5-tap diagonal crepuscular god-rays over water synced to V38 cumulus gaps
    let ray_dir_w = -view_dir;
    let sun_align_w = max(dot(ray_dir_w, sun_dir), 0.0);
    let precip_sup_w = 1.0 - clamp(abs(camera.camera_position.w) * 0.9, 0.0, 0.9);
    if (sun_dir.y > 0.03 && sun_align_w > 0.22 && dist > 120.0 && precip_sup_w > 0.15) {
        let march_dw = min(dist, 3800.0);
        let sun_inv_yw = 1.0 / max(sun_dir.y, 0.14);
        var beam_lit_w = 0.0;
        var beam_occ_w = 0.0;
        let fracs_w = array<f32, 5>(0.18, 0.36, 0.54, 0.72, 0.90);
        for (var k = 0; k < 5; k = k + 1) {
            let pk = camera.camera_position.xyz + ray_dir_w * (march_dw * fracs_w[k]);
            let dh = max(640.0 - pk.y, 0.0);
            let hxz = pk.xz + sun_dir.xz * min(dh * sun_inv_yw, 2600.0);
            let bp = (hxz + w_drift) * 0.00048;
            let bc = fbm3(bp) * 0.72 + noise2(bp * 2.15 + vec2<f32>(11.2, 4.8)) * 0.28;
            let cd = smoothstep(w_cloud_th, w_cloud_th + 0.15, bc);
            beam_lit_w += (1.0 - cd) * 0.20;
            beam_occ_w += cd * 0.20;
        }
        let broken_w = smoothstep(0.06, 0.30, beam_occ_w) * (1.0 - smoothstep(0.82, 0.98, beam_occ_w));
        let shaft_w = pow(sun_align_w, 4.2) * smoothstep(120.0, 1200.0, march_dw) * beam_lit_w * broken_w * precip_sup_w;
        let beam_tint_w = mix(scene.sun_color_intensity.rgb, srgb_to_linear(vec3<f32>(1.0, 0.93, 0.76)), 0.42);
        water_color += beam_tint_w * shaft_w * 0.32 * clamp(scene.sun_color_intensity.w, 0.2, 1.35);
    }
    let edge_r = max(abs(wp.x), abs(wp.z));
    let horizon_fade = max(smoothstep(1400.0, 3600.0, dist), smoothstep(3200.0, 4400.0, edge_r));
    let horizon_col = mix(scene.fog_color_density.rgb, biome.sky_horizon.rgb, 0.58);
    water_color = mix(water_color, horizon_col, clamp(horizon_fade, 0.0, 1.0));

    // V30: Intervening 3D cumulus cloud deck when flying above y = 460 m (seamless with terrain_material.wgsl)
    let cam_y = camera.camera_position.y;
    let ray_dir = -view_dir;
    if (cam_y > 460.0 && ray_dir.y < -0.015) {
        let deck_y = clamp(cam_y - 35.0, 480.0, 620.0);
        if (wp.y < deck_y) {
            let t_cloud = (deck_y - cam_y) / ray_dir.y;
            let hit_xz = camera.camera_position.xz + ray_dir.xz * t_cloud;
            let c_q = (hit_xz + vec2<f32>(t * 4.2, t * 1.8)) * 0.00145;
            let c_th = clamp(0.52 - biome.sky_horizon.w * 0.16, 0.28, 0.72);
            let c_den = smoothstep(c_th, c_th + 0.22, fbm3(c_q));
            let c_sun_d = smoothstep(c_th, c_th + 0.22, fbm3(c_q + sun_dir.xz * (75.0 * 0.00145)));
            let c_lit = clamp(0.62 + 0.38 * (1.0 - c_sun_d) + 0.22 * max(sun_dir.y, 0.0), 0.35, 1.0);
            let cloud_top_col = mix(srgb_to_linear(vec3<f32>(0.56, 0.62, 0.72)), srgb_to_linear(vec3<f32>(0.98, 0.97, 0.95)), c_lit)
                * (0.45 + 0.55 * clamp(scene.sun_color_intensity.w, 0.15, 1.3));
            let deck_env = smoothstep(460.0, 560.0, cam_y) * (1.0 - smoothstep(2600.0, 5200.0, t_cloud));
            water_color = mix(water_color, cloud_top_col, clamp(c_den * deck_env * 0.88, 0.0, 0.90));
        }
    }
    return output_color(water_color);
}
