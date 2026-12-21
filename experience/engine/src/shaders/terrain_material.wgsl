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
    time_params: vec4<f32>,     // x: 时间（秒）; y: 水面世界高程 y（=79.30）; z: 水流速度（视觉，m/s）; w: 风力强度（视觉 0..1）
    flow_dir: vec4<f32>,        // xy: 世界 XZ 水流单位方向（视觉）; zw: 世界 XZ 风向单位向量（视觉）
    extra: vec4<f32>,           // 保留（0）
    reserved: vec4<f32>,        // 保留（0）
};
@group(0) @binding(0) var<uniform> camera: CameraUniform;
@group(0) @binding(1) var<uniform> scene: SceneUniform;

// ---- 契约 §2.2 统一顶点/片元输入输出 ---------------------------------------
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

@vertex
fn vs_main(input: VertexInput) -> VertexOutput {
    var output: VertexOutput;
    output.clip_position = camera.view_proj * vec4<f32>(input.position, 1.0);
    output.normal = input.normal;
    output.color = input.color;
    output.world_position = input.position;
    return output;
}

// ---- 契约 §3 统一光照 / 雾语义（函数与常量逐字一致） ------------------------
fn height_fog_density(world_pos: vec3<f32>, fog_base: f32, fog_falloff: f32) -> f32 {
    let h = max(world_pos.y - fog_base, 0.0);
    return exp(-fog_falloff * h);
}
fn hemisphere_ambient(n: vec3<f32>, sky: vec3<f32>, ground: vec3<f32>) -> vec3<f32> {
    let t = 0.5 + 0.5 * n.y;
    return mix(ground, sky, t);
}
fn fresnel_rim(n: vec3<f32>, view_dir: vec3<f32>, strength: f32) -> f32 {
    let f = pow(1.0 - max(dot(n, view_dir), 0.0), 3.0);
    return f * strength;
}

// 统一常量（视觉参数，非实测）：
const FOG_COLOR: vec3<f32> = vec3<f32>(0.58, 0.66, 0.72);
const FOG_BASE_M: f32 = 79.30;
const FOG_FALLOFF_PER_M: f32 = 0.010;
const FOG_DENSITY_PER_M: f32 = 0.00010; // 契约 §3（与 atmosphere/water/grass 统一）
const AMBIENT_SKY: vec3<f32> = vec3<f32>(0.42, 0.52, 0.66) * 0.60;
const AMBIENT_GROUND: vec3<f32> = vec3<f32>(0.18, 0.16, 0.13) * 0.60;
const SUN_COLOR: vec3<f32> = vec3<f32>(1.00, 0.94, 0.84);
const SUN_INTENSITY: f32 = 0.85;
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
    let h = dot(p, vec2<f32>(127.1, 311.7));
    return fract(h * 0.1031) * fract(h * 0.1031 + 0.17);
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

    // 高频微噪声（波长 12.5 m）：轻扰反照率与法线，幅度小。
    let n_high = value_noise(world.xz * NOISE_HIGH_FREQ);
    let high_tap = 1.5; // 法线差分步长（米，视觉参数）
    let nx = value_noise((world.xz + vec2<f32>(high_tap, 0.0)) * NOISE_HIGH_FREQ)
           - value_noise((world.xz - vec2<f32>(high_tap, 0.0)) * NOISE_HIGH_FREQ);
    let nz = value_noise((world.xz + vec2<f32>(0.0, high_tap)) * NOISE_HIGH_FREQ)
           - value_noise((world.xz - vec2<f32>(0.0, high_tap)) * NOISE_HIGH_FREQ);
    let normal = normalize(normal0 + vec3<f32>(nx * NORMAL_JITTER, 0.0, nz * NORMAL_JITTER));

    // ---- 材质调色（近似线性 albedo；视觉参数，非实测土地覆盖） ---------------
    // 草甸（草地 albedo 0.16–0.30）
    let meadow = vec3<f32>(0.315, 0.355, 0.155); // yellow-green May meadow, ref 01
    // 深色湿地（albedo 0.10–0.20）
    let wetland = vec3<f32>(0.150, 0.175, 0.120);
    // 浅滩 / 沿岸浅色（albedo 0.32–0.42）
    let shallow = vec3<f32>(0.360, 0.375, 0.290);
    // 裸岩（albedo 0.30–0.38）
    let rock = vec3<f32>(0.330, 0.325, 0.295);

    // visual_wetness：高度 + 坡度驱动的材质效果（非观测湿度）。
    let low_height = 1.0 - smoothstep(band_low, band_mid, height);
    let gentle_ground = 1.0 - smoothstep(SLOPE_GENTLE, SLOPE_STEEP, slope);
    let visual_wetness = low_height * gentle_ground;

    // 平缓低地的浅色沿岸过渡（浅滩视觉色）。
    let pale_band = (1.0 - smoothstep(band_low - 2.0, band_mid, height)) * gentle_ground;

    // 高地 + 陡坡共同驱动裸岩。
    let rock_factor =
        smoothstep(SLOPE_STEEP, SLOPE_ROCK, slope)
        * smoothstep(band_high, band_rock, height);

    // Reference 01-Finland patchwork: straw / fresh-green / dark damp patches (2-10 m).
    let patch_n = value_noise(world.xz * 0.16);
    let patch2 = value_noise(world.xz * 0.85 + vec2<f32>(31.0, 17.0));
    // 3–8 m 尺度草甸斑块：鲜绿 → 黄绿（视觉参数；albedo 区间 0.20,0.30,0.10 – 0.46,0.54,0.22）。
    var patch_col = mix(vec3<f32>(0.20, 0.30, 0.10), vec3<f32>(0.46, 0.54, 0.22), smoothstep(0.30, 0.78, patch_n));
    patch_col = mix(patch_col, vec3<f32>(0.18, 0.24, 0.11), smoothstep(0.65, 0.9, patch2) * 0.55);
    // 春季枯草斑块：偏黄区域叠麦色干草（视觉参数）。
    let straw_patch = smoothstep(0.55, 0.85, patch_n) * (1.0 - smoothstep(0.60, 0.90, patch2));
    patch_col = mix(patch_col, vec3<f32>(0.46, 0.40, 0.22), straw_patch * 0.55);
    var albedo = mix(patch_col, meadow, 0.35);
    albedo = mix(albedo, wetland, visual_wetness * 0.72);
    // Muddy twin-rut track crossing the meadow (ref foreground-mid), z ~ -11.5 m.
    // m22 rework: both ruts wider/darker with pale sky-reflecting puddles.
    let track_z = -11.5 + sin(world.x * 0.045) * 1.3;
    let rut = min(abs(world.z - (track_z - 0.78)), abs(world.z - (track_z + 0.78)));
    let mud = (1.0 - smoothstep(0.30, 0.70, rut)) * (1.0 - smoothstep(18.0, 38.0, abs(world.x)));
    albedo = mix(albedo, vec3<f32>(0.185, 0.145, 0.095), mud * 0.92);
    // Foreground drainage ditch dark water band, z ~ -6.2 m (ref bottom).
    let ditch_dz = abs(world.z + 6.2 + sin(world.x * 0.06) * 0.5);
    let ditch = (1.0 - smoothstep(0.60, 1.10, ditch_dz)) * (1.0 - smoothstep(16.0, 34.0, abs(world.x)));
    // Ditch water: sky-reflection band centre (rippled), dark mud edges (ref).
    let ditch_core = (1.0 - smoothstep(0.22, 0.66, ditch_dz)) * (1.0 - smoothstep(16.0, 34.0, abs(world.x)));
    albedo = mix(albedo, vec3<f32>(0.13, 0.16, 0.16), ditch * 0.94);
    let ripple = 0.82 + 0.30 * value_noise(vec2<f32>(world.x * 0.7, world.z * 2.6));
    albedo = mix(albedo, vec3<f32>(0.54, 0.61, 0.65) * ripple, ditch_core * 0.92);
    // Puddles in ruts reflecting sky (wider, more frequent than before).
    let puddle = (1.0 - smoothstep(0.06, 0.42, rut)) * smoothstep(0.20, 0.62, sin(world.x * 0.55) * sin(world.x * 0.13 + 2.0));
    albedo = mix(albedo, vec3<f32>(0.52, 0.59, 0.63), puddle * 0.86);
    albedo = mix(albedo, shallow, pale_band * 0.80);
    albedo = mix(albedo, rock, rock_factor);

    // 高频轻扰反照率；地形顶点色为 [1,1,1]，albedo 与 input.color 相乘。
    let albedo_variation = 1.0 + (n_high - 0.5) * HIGH_ALBEDO_VARIATION;
    albedo = albedo * albedo_variation * input.color;
    // 丝状细噪声：草叶小尺度明暗斑点（视觉参数，幅度克制，避免远景高频闪烁）。
    let n_fine = value_noise(world.xz * FINE_FILAMENT_FREQ + vec2<f32>(world.y * 1.7));
    albedo = albedo * (1.0 + (n_fine - 0.5) * FINE_FILAMENT_VARIATION);

    // ---- 统一光照（契约 §3） ----------------------------------------------
    let sun_dir = normalize(camera.sun_exposure.xyz);
    let ndotl = max(dot(normal, sun_dir), 0.0);
    let hemi = hemisphere_ambient(normal, AMBIENT_SKY, AMBIENT_GROUND);
    let view_dir = normalize(world - camera.camera_position.xyz);
    let rim = fresnel_rim(normal, view_dir, RIM_STRENGTH);

    let lit = albedo * (hemi + SUN_COLOR * ndotl * SUN_INTENSITY) + SUN_COLOR * rim;

    // ---- 距离雾 + 高度雾（契约 §3，语义与常量逐字一致） --------------------
    let dist = length(world - camera.camera_position.xyz);
    let fog_weight = height_fog_density(world, FOG_BASE_M, FOG_FALLOFF_PER_M);
    let fog_amount = clamp(1.0 - exp(-dist * FOG_DENSITY_PER_M * fog_weight), 0.0, 1.0);
    let lit_fog = mix(FOG_COLOR, lit, 1.0 - fog_amount);

    // 后期顺序：光照 → 雾合成 → × exposure → clamp [0,1]。
    let exposure = max(camera.sun_exposure.w, 0.0);
    let final_color = clamp(lit_fog * exposure, vec3<f32>(0.0), vec3<f32>(1.0));

    return vec4<f32>(final_color, 1.0);
}
