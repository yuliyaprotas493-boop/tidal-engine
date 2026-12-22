// Same-device one-time mips. sRGB targets correctly filter through linear light;
// normals use linear unorm. Sample only the previous subresource, never the attachment.
@group(0) @binding(0) var prev:texture_2d<f32>;
@group(0) @binding(1) var filt:sampler;
struct MipVertex{@builtin(position) pos:vec4f,@location(0) uv:vec2f};
@vertex fn vs(@builtin(vertex_index) i:u32)->MipVertex{
 let uv=vec2f(f32((i<<1u)&2u),f32(i&2u));var o:MipVertex;
 o.pos=vec4f(uv.x*2.-1.,1.-uv.y*2.,0.,1.);o.uv=uv;return o;
}
@fragment fn fs(i:MipVertex)->@location(0) vec4f{return textureSampleLevel(prev,filt,i.uv,0.);}
