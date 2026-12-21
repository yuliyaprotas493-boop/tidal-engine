// night_lanes.wgsl — m24 lanes 7-12 additions (Doubao) drawn in the same pass.
//   fs_emissive: unlit night sky dome (M32): vertex colour is the night gradient,
//                Milky Way band and stars; not affected by exposure.
//   fs_mist:     pale drifting mist sheets (M33): unlit, procedural alpha, blended.

struct CameraUniform {
    view_proj: mat4x4<f32>,
    sun_exposure: vec4<f32>,
    camera_position: vec4<f32>,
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
fn fs_emissive(input: VertexOutput) -> @location(0) vec4<f32> {
    // Night dome / stars are self-lit: gentle lift so deep navy separates from black.
    let col = input.color * 1.08 + vec3<f32>(0.004, 0.008, 0.018);
    return output_color(col);
}

@fragment
fn fs_mist(input: VertexOutput) -> @location(0) vec4<f32> {
    let t = scene.time_params.x;
    let wp = input.world_position;
    let cam = camera.camera_position.xyz;
    let view_dir = normalize(wp - cam);
    let dist = length(wp - cam);
    // two-octave drifting density field in world XZ: patchy banks with clear gaps
    let n1 = sin(wp.x * 0.19 + t * 0.20 + sin(wp.z * 0.33 + t * 0.10) * 1.4);
    let n2 = sin(wp.z * 0.57 - t * 0.16 + wp.x * 0.075 + 1.7);
    let n3 = sin((wp.x + wp.z) * 0.41 + t * 0.07 + 0.6);
    let raw = 0.50 + 0.27 * n1 + 0.15 * n2 + 0.08 * n3;
    let dens = smoothstep(0.38, 0.86, raw);
    // sheets read strongest at grazing angles (near the horizon), thin out overhead
    let grazing = clamp(1.0 - abs(view_dir.y) * 1.05, 0.26, 1.0);
    // keep the immediate foreground clear and let far banks fade softly
    let near_fade = smoothstep(5.0, 15.0, dist);
    let far_fade = clamp(1.0 - dist / 135.0, 0.20, 1.0);
    let a = clamp(0.40 * dens * grazing * far_fade * near_fade, 0.0, 0.62);
    // pale, slightly cool moonlit vapour
    let col = mix(input.color, scene.fog_color_density.rgb, 0.35) * 0.78;
    return output_color_alpha(col, a);
}