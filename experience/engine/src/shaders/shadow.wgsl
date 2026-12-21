// shadow.wgsl — depth-only sun shadow pass (item 2).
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
struct VertexInput {
    @location(0) position: vec3<f32>,
    @location(1) normal: vec3<f32>,
    @location(2) color: vec3<f32>,
    @location(3) aux: f32,
};
@vertex
fn vs_main(input: VertexInput) -> @builtin(position) vec4<f32> {
    return scene.light_view_proj * vec4<f32>(input.position, 1.0);
}
