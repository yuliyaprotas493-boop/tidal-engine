// Packed, immutable coefficients originate from terrain::relief::basis. No per-frame geometry uploads.
fn display_lift(b:vec3<f32>, fx:vec4<f32>) -> f32 {
    let amp = 620.0 + fx.z*760.0 + (fx.z*fx.y)*580.0;
    let dy = (b.x + b.y*fx.x)*amp + b.z*115.0*fx.x;
    return select(0.0,dy,dy>0.01);
}
// Only generated canopy uses sentinel uv.x <= -8. Standard -1 & positive texture UVs retain their semantics.
fn display_prop(p:vec3<f32>, uv:vec2<f32>, aux:f32, fx:vec4<f32>) -> vec3<f32> {
    if uv.x <= -8.0 {
        let dy = display_lift(vec3<f32>(-8.0-uv.x,uv.y,-1.0-aux),fx);
        return p + vec3<f32>(0.0,dy,0.0);
    }
    return p;
}
