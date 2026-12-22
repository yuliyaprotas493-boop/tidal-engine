override SRGB_ATTACHMENT:bool=false;
struct Frame { eye:vec4f, dimensions:vec4f, optics:vec4f, classes:vec4f, sun:vec4f, clipFromCamera:mat4x4f, placement:vec4f, wx:vec4f, wx2:vec4f, drawArea:vec4f };
@group(0) @binding(0) var dem:texture_2d<f32>;
@group(0) @binding(1) var habitat:texture_2d<u32>;
@group(0) @binding(2) var shore:texture_2d<u32>;
@group(0) @binding(3) var<uniform> f:Frame;
struct V { @builtin(position) pos:vec4f,@location(0) uv:vec2f,@location(1) world:vec3f };
@vertex fn terrain_vs(@builtin(vertex_index) x2:u32,@builtin(instance_index) j:u32)->V{
 let coord=vec2i(i32(x2>>1u),i32(j+(x2&1u)))+vec2i(f.drawArea.xy);
 let dim=vec2f(textureDimensions(dem));let uv=(vec2f(coord)+.5)/dim;
 let z=15.8+textureLoad(dem,coord,0).r*(255.*.047);
 let loc=vec3f(uv.x*f.dimensions.x,z,uv.y*f.dimensions.y);
 let d=loc-f.eye.xyz;
 let side=d.x*f.dimensions.z-d.z*f.eye.w;
 let forward=d.x*f.eye.w+d.z*f.dimensions.z;
 let depth=forward*f.optics.y+d.y*f.optics.x;
 let up=d.y*f.optics.y-forward*f.optics.x;
 var out:V;let c=f.clipFromCamera*vec4f(side,d.y,-forward,1.);out.pos=vec4f(c.xy,(c.z+c.w)*.5,c.w);
 out.uv=uv;out.world=loc;return out;
}
fn tint(t:u32)->vec3f{
 switch t{case 10u:{return vec3f(.050,.108,.049);} case 20u:{return vec3f(.154,.174,.096);} case 30u:{return vec3f(.180,.217,.100);}case 40u:{return vec3f(.245,.240,.097);}
 case 50u:{return vec3f(.200,.177,.159);}case 60u:{return vec3f(.22,.206,.160);}case 80u:{return vec3f(.062,.114,.134);}case 90u:{return vec3f(.134,.160,.086);}default:{return vec3f(.16,.16,.15);}}
}
@fragment fn terrain_fs(v:V)->@location(0) vec4f{
 let hq=f.classes.xy+v.uv*f.classes.zw;

 let hpx=hq*vec2f(textureDimensions(habitat))-.5;let hc=vec2i(floor(hpx));let hf=fract(hpx);
 let ground=mix(mix(classColour(hc),classColour(hc+vec2i(1,0)),hf.x),mix(classColour(hc+vec2i(0,1)),classColour(hc+vec2i(1)),hf.x),hf.y);
 let px=v.uv*vec2f(textureDimensions(shore))-.5;let c=vec2i(floor(px));let t=fract(px);
 let shoreM=mix(mix(shoreAt(c),shoreAt(c+vec2i(1,0)),t.x),mix(shoreAt(c+vec2i(0,1)),shoreAt(c+vec2i(1)),t.x),t.y);
 let aa=clamp(fwidth(shoreM)*.55,.60,5.);let water=smoothstep(-aa,aa,shoreM);
 let n=normalize(cross(dpdx(v.world),dpdy(v.world)));let nu=select(n,-n,n.y<0.);
 let light=.52+.51*max(0.,dot(nu,normalize(f.sun.xyz)));let eyeDir=normalize(f.eye.xyz-v.world);
 let dist=length(f.eye.xyz-v.world);let flow=normalize(vec2f(.7,.3)+.18*f.placement.zw);let orth=vec2f(-flow.y,flow.x);
 let ax=vec2f(dot(v.world.xz,flow),dot(v.world.xz,orth));
 let phase=vec2f(dot(ax,vec2f(4.2,1.1)),dot(ax,vec2f(1.4,-6.8)))+f.placement.zw*7.;
 let sig=cos(phase)*(1.-smoothstep(vec2f(.65),vec2f(2.9),fwidth(phase)));
 let tangent=.042*sig.x*vec2f(.967,.253)+.026*sig.y*vec2f(.202,-.979);
 let slopes=(flow*tangent.x+orth*tangent.y)*(1.-smoothstep(200.,400.,dist));
 let normal=normalize(vec3f(slopes.x,1.,slopes.y));let reflected=reflect(-eyeDir,normal);
 let fres=.0204+.9796*pow(1.-clamp(dot(eyeDir,normal),0.,1.),5.);
 let waterCol=mix(mix(vec3f(.006,.021,.034),vec3f(.024,.084,.072),1.-smoothstep(0.,15.,shoreM))*light,dome(reflected,max(0.,reflected.y)),fres);
 let rough=textureSample(atlas,samp,v.world.xz*.009).rg;
 let mat=ground*light*mix(.84,1.18,rough.x)*mix(.89,1.11,rough.y);
 let air=dome(-eyeDir,0.);
 let col=mix(mix(mat,waterCol,water),air,1.-exp(-dist/17000.));return vec4f(srgb(col),1.);
}
@group(0) @binding(4) var radiance:texture_2d<f32>;
@group(0) @binding(5) var atlas:texture_2d<f32>;
@group(0) @binding(6) var samp:sampler;
fn dome(dir:vec3f,up:f32)->vec3f{
 let az=dot(dir.xz,f.sun.xz)*inverseSqrt(max(1e-10,dot(dir.xz,dir.xz)*dot(f.sun.xz,f.sun.xz)));
 let xy=sqrt(clamp(vec2f(.5-.5*az,up),vec2f(0.),vec2f(1.)));
 let rgb=textureSampleLevel(radiance,samp,(xy*vec2f(47.,31.)+.5)/vec2f(48.,32.),0.).rgb;return 1.7*rgb*rgb;
}
fn cloud(p:vec2f,lod:f32)->f32{
 let uv=vec2f(dot(p,vec2f(.013,.003)),dot(p,vec2f(-.002,.011)));
 return .79*textureSampleLevel(atlas,samp,uv,lod).b+.21*textureSampleLevel(atlas,samp,uv*2.39+.21,lod+1.25).b;
}
fn srgb(c:vec3f)->vec3f{let l=max(vec3f(0.),c);if(SRGB_ATTACHMENT){return l;}return select(l*12.92,1.055*pow(l,vec3f(1./2.4))-.055,l>vec3f(.0031308));}
fn sky_at(d:vec3f)->vec3f{
 let elev=max(.001,d.y);let dir=f.placement.xy+d.xz/(.074+elev)*(f.wx2.x-.001*f.eye.y)+f.placement.zw;
 let bearing=d.xz/(.074+elev);let uv=dir*.013*1536.;let stepPx=max(length(dpdx(uv)),length(dpdy(uv)));
 let lod=clamp(log2(max(1.,stepPx)),0.,9.);let c=cloud(dir,lod);let edge=c-cloud(dir+f.sun.xz*2.35,lod);
 let veil=cloud(f.placement.xy+bearing*(7.-f.eye.y*.001)+f.placement.zw*.53,lod);
 let cov=f.wx.x;let heightKm=f.eye.y*.001;let day=f.wx2.y;let sunUp=f.sun.y;
 var col=dome(d,max(0.,d.y));let zen=dome(vec3f(0.,1.,0.),1.);
 let facing=max(0.,dot(d,f.sun.xyz));let silver=mix(vec3f(.033,.046,.069),vec3f(.74,.79,.82),day);
 let band=smoothstep(-.125,-.008,sunUp)*(1.-smoothstep(.045,.31,sunUp));
 let ember=band*vec3f(.61,.205,.061)*exp(-5.6*elev)*(.05+1.23*facing*facing);
 let high=smoothstep(.32+.12*(.55-cov),.72+.12*(.55-cov),veil)*smoothstep(.006,.11,elev)*(.14+.86*smoothstep(.14,.8,cov));
 let low=smoothstep(.39+(.53-cov)*.65,.65+(.53-cov)*.65,c)*(1.-exp(-elev*(10.+10.*c)))*(1.-smoothstep(f.wx2.x-.08,f.wx2.x+.15,heightKm))*smoothstep(.06,.46,cov);
 col=mix(col,silver*.59+ember,high*.73);
 let vapor=(mix(zen,silver,clamp(.28+edge*.81-.34*(c-.43),.05,.82))+ember*(.32+facing)*(.76+edge))*(.76+.45*smoothstep(-.09,.12,edge))*(1.-.23*clamp(f.wx.z/4.8,0.,1.));
 let ang=length(d-f.sun.xyz);let disk=1.-smoothstep(.0035,.0065,ang);
 col+=mix(vec3f(1.,.51,.21),vec3f(1.,.94,.82),smoothstep(.02,.37,sunUp))*(disk*1.2+.38*exp(-21.*ang))*smoothstep(-.007,.009,sunUp);
 col=mix(col,vapor,low*.98);
 col+=vec3f(.032,.041,.064)*pow(max(0.,edge),.65)*smoothstep(0.,.07,d.y)*smoothstep(.06,.46,cov);
 return col+band*vec3f(.12,.055,.018)*pow(facing,7.)*exp(-8.*elev)*(1.-low*.82);
}
struct SkyVertex{@builtin(position) pos:vec4f,@location(0) ray:vec3f};
@vertex fn sky_vs(@builtin(vertex_index) i:u32)->SkyVertex{
 let t=vec2f(f32((i<<1u)&2u),f32(i&2u))*2.-1.;
 let side=t.x*f.optics.w/f.optics.z;let up=t.y/f.optics.z;
 // Physical east/up/north ray; pitch and heading from the same Three camera.
 let forward=f.optics.y-up*f.optics.x;
 var o:SkyVertex;o.pos=vec4f(t,.999999,1.);
 o.ray=vec3f(side*f.dimensions.z+forward*f.eye.w,f.optics.x+up*f.optics.y,forward*f.dimensions.z-side*f.eye.w);return o;
}
@fragment fn sky_fs(v:SkyVertex)->@location(0) vec4f{return vec4f(srgb(sky_at(normalize(v.ray))),1.);}
fn shoreAt(px:vec2i)->f32{
 let q=clamp(px,vec2i(0),vec2i(textureDimensions(shore))-vec2i(1));
 return (f32(textureLoad(shore,q,0).r)/255.-.5)*32.;
}
fn classColour(px:vec2i)->vec3f{
 let q=clamp(px,vec2i(0),vec2i(textureDimensions(habitat))-vec2i(1));return tint(textureLoad(habitat,q,0).r);
}
