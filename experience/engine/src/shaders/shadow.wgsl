// shadow.wgsl — sun shadow pass with alpha-cutout foliage support.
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

// Same 10-vec4 uniform ABI as the colour shaders, including the last biome_fx.
struct ShadowBiome { material: array<vec4<f32>,9>, biome_fx:vec4<f32>, };
@group(0) @binding(2) var<uniform> biome:ShadowBiome;
@group(1) @binding(0) var pbr_albedo: texture_2d<f32>;
@group(1) @binding(1) var pbr_detail: texture_2d<f32>;
@group(1) @binding(2) var pbr_sampler: sampler;

struct VertexInput {
    @location(0) position: vec3<f32>,
    @location(1) normal: vec3<f32>,
    @location(2) color: vec3<f32>,
    @location(3) aux: f32,
    @location(4) uv: vec2<f32>,
};
struct VsOut {
    @builtin(position) clip_position: vec4<f32>,
    @location(0) uv: vec2<f32>,
};

@vertex
fn vs_main(input: VertexInput) -> VsOut {
    var out: VsOut;
    out.clip_position = scene.light_view_proj * vec4<f32>(display_prop(input.position,input.uv,input.aux,biome.biome_fx), 1.0);
    out.uv = input.uv;
    return out;
}

@fragment
fn fs_main(input: VsOut) {
    if (input.uv.x >= 0.0) {
        let a = textureSampleLevel(pbr_albedo, pbr_sampler, input.uv, 0.0).a;
        if (a < 0.45) { discard; }
    }
}
