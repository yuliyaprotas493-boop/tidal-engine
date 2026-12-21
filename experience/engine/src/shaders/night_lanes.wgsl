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
    extra: vec4<f32>,
    reserved: vec4<f32>,
};

@group(0) @binding(0) var<uniform> camera: CameraUniform;
@group(0) @binding(1) var<uniform> scene: SceneUniform;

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

@fragment
fn fs_emissive(input: VertexOutput) -> @location(0) vec4<f32> {
    // Night dome / stars are self-lit: gentle lift so deep navy separates from black.
    let col = clamp(input.color * 1.08 + vec3<f32>(0.004, 0.008, 0.018), vec3<f32>(0.0), vec3<f32>(1.0));
    return vec4<f32>(col, 1.0);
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
    let col = mix(input.color, vec3<f32>(0.58, 0.66, 0.78), 0.35) * 0.78;
    return vec4<f32>(col, a);
}