struct Frame {
 vp:mat4x4f, inv:mat4x4f, eye:vec4f, cfg:vec4f, origin:vec4f
}
@group(0) @binding(0) var<uniform> f:Frame;
@group(0) @binding(1) var dem:texture_2d<u32>;
@group(0) @binding(2) var cover:texture_2d<u32>;
struct V { @builtin(position) pos:vec4f,@location(0) rel:vec3f,@location(1) sky:f32,@location(2) tree:vec3f }
fn elevation(p:vec2i)->f32{
 return f32(textureLoad(dem,(p+vec2i(1280))%vec2i(640),0).r)*0.1;
}
fn ground(world:vec2f)->f32{
 let uv=world/f.cfg.z+f.origin.xy;
 let ij=vec2i(floor(uv));let t=fract(uv);
 let h=mix(mix(elevation(ij),elevation(ij+vec2i(1,0)),t.x),
           mix(elevation(ij+vec2i(0,1)),elevation(ij+vec2i(1,1)),t.x),t.y);
 return h;
}
@vertex fn vs(@builtin(vertex_index) id:u32,@builtin(instance_index) instance:u32)->V {
 var o:V;
 if(instance>0u){
  let count=select(256u,128u,f.cfg.x<200.);
  let tile=vec2f(f32((instance-1u)%count),f32((instance-1u)/count))-f32(count)/2.;
  let step=select(10.,14.,count==128u);
  let origin=f.origin.xy*f.cfg.z;
  let cell=floor((f.eye.xz+origin)/step)+tile;
  let seed=hash(cell);
  let at=(cell+vec2f(seed,hash(cell+63.)))*step;
  let delta=(at-origin)-f.eye.xz;
  let fade=(1.-smoothstep(.34,.48,length(tile)/f32(count)))*(1.-smoothstep(950.,2100.,f.eye.y));
  let biome_id=textureLoad(cover,vec2i(at*(4./f.cfg.z)+5120.)%vec2i(2560),0).r;
  if(biome_id!=10u||fade<=.001){o.pos=vec4f(2,2,2,1);return o;}
  let corner=array<vec2f,6>(vec2f(-1,0),vec2f(1,0),vec2f(1,1),vec2f(-1,0),vec2f(1,1),vec2f(-1,1));
  let q=corner[id];
  let across=normalize(vec2f(-delta.y,delta.x)+.0001);
  let point=delta+across*q.x*step*.72;
  let y=ground(at-origin)-f.eye.y-3.+q.y*(14.+seed*11.)*fade;
  o.rel=vec3f(point.x,y,point.y);
  o.pos=f.vp*vec4f(o.rel,1);
  o.tree=vec3f(q,seed);
  o.sky=2.;
  return o;
 }
 if(id<3u){
  let q=array<vec2f,3>(vec2f(-1,-1),vec2f(3,-1),vec2f(-1,3));
  o.pos=vec4f(q[id],1,1);
  o.rel=(f.inv*vec4f(q[id],0,1)).xyz;
  o.sky=1;
  return o;
 }
 // 相机周边密集，向远处逐渐放宽网格间距。
 let n=u32(f.cfg.x)+1u;
 let a=vec2f(f32((id-3u)%n),f32((id-3u)/n))*(2./f.cfg.x)-1.;
 let xz=a*(3800.+a*a*18200.);
 let h=ground(xz+f.eye.xz);
 o.rel=vec3f(xz.x,h-f.eye.y,xz.y);
 o.pos=f.vp*vec4f(o.rel,1);
 o.sky=0;
 return o;
}
fn hash(x:vec2f)->f32{
 let q=fract(vec3f(x.xyx)*vec3f(.1031,.1030,.0973));
 let p=q+dot(q,q.yzx+33.33);
 return fract((p.x+p.y)*p.z);
}
fn noise(x:vec2f)->f32{
 let i=floor(x);let t=fract(x);let u=t*t*(3.-2.*t);
 return mix(mix(hash(i),hash(i+vec2f(1,0)),u.x),mix(hash(i+vec2f(0,1)),hash(i+1.),u.x),u.y);
}
fn cloud(x:vec2f)->f32{
 let m=mat2x2f(1.63,1.21,-1.21,1.63);
 let y=m*x;let z=m*y;
 return noise(x)*.52+noise(y)*.27+noise(z)*.14+noise(m*z)*.07;
}
fn biome(p:vec2i)->vec4f{
 let id=textureLoad(cover,(p+vec2i(5120))%vec2i(2560),0).x;
 switch id{
 case 10u:{return vec4f(.105,.185,.158,0);}
 case 30u:{return vec4f(.36,.42,.25,0);}
 case 40u:{return vec4f(.57,.5,.276,0);}
 case 50u:{return vec4f(.4,.342,.30,0);}
 case 60u:{return vec4f(.432,.405,.34,0);}
 case 80u:{return vec4f(.12,.24,.29,1);}
 case 90u:{return vec4f(.28,.295,.175,0);}
 default:{return vec4f(.25,.32,.213,0);}
 }
}
@fragment fn fs(i:V)->@location(0) vec4f{
 let ray=normalize(i.rel);
 let warm=f.cfg.y;
 let sun=normalize(vec3f(-.44,mix(.62,.115,warm),-.91));
 let mu=max(dot(ray,sun),0.);
 let glow=pow(mu,7.);
 let haze=mix(vec3f(.75,.816,.86),vec3f(.83,.73,.635),warm)+vec3f(.15,.116,.075)*glow;
 let drift=vec2f(f.eye.w*6.,0.);
 let normal=normalize(cross(dpdy(i.rel),dpdx(i.rel)));
 let footprint=max(length(dpdx(i.rel)),length(dpdy(i.rel)));
 if(i.sky>1.5){
  let q=i.tree;
  let foliage=noise(vec2f(q.x*6.+q.z*132.,q.y*13.));
  let width=pow(max(0.,1.-q.y),.52)*(.54+.49*foliage);
  if(abs(q.x)>width){discard;}
  let sunward=.5+.5*dot(normalize(ray.xz),normalize(sun.xz));
  let pine=mix(vec3f(.055,.105,.101),vec3f(.24,.31,.189),q.y*(.39+foliage*.57)+q.z*.15);
  let rimLight=vec3f(.18,.096,.029)*q.y*q.y*sunward*warm;
  return vec4f(mix(pine+rimLight,haze,.08*length(i.rel.xz)/1200.),1.);
 }
 if(i.sky>.5){
  let elev=max(ray.y,0.);
  let blue=mix(vec3f(.215,.405,.61),vec3f(.24,.35,.485),warm);
  var col=mix(haze,blue,smoothstep(0.,.7,elev)*.92+.23*smoothstep(0.,.13,elev));
  let p=((f.eye.xz+f.origin.xy*f.cfg.z+drift)+ray.xz*3000./max(elev,.04))*.00022;
  let v=cloud(p);
  let shade=cloud(p+sun.xz*.09);
  let cloudColor=mix(vec3f(.94,.92,.865),vec3f(.42,.49,.56),smoothstep(.33,.8,shade))+vec3f(.18,.055,-.05)*warm*glow;
  col=mix(col,cloudColor,smoothstep(.43,.72,v)*smoothstep(.015,.14,elev));
  col+=vec3f(1.,.79,.43)*smoothstep(.99994,.999994,mu)+vec3f(.32,.24,.13)*pow(mu,90.);
  return vec4f(col,1.);
 }
 let local=i.rel.xz+f.eye.xz;
 let world=local+f.origin.xy*f.cfg.z;
 let border=(vec2f(noise(world*.09),noise(world*.11+43.))-.5)*.53;
 let uv=local*(4./f.cfg.z)+4.*f.origin.xy-.5+border;
 let k=vec2i(floor(uv));let w=smoothstep(vec2f(.02),vec2f(.98),fract(uv));
 let land=mix(mix(biome(k),biome(k+vec2i(1,0)),w.x),mix(biome(k+vec2i(0,1)),biome(k+1),w.x),w.y);
 let canopy=noise(world*.024);
 let detail=(noise(world*.172)-.5)*(1.-smoothstep(3.,23.,footprint));
 let n=normal*sign(normal.y);
 let shade=cloud((world+drift+sun.xz*3000./sun.y)*.00022);
 let light=1.-.55*smoothstep(.37,.72,shade);
 let diffuse=clamp(.66+dot(n,sun)*1.7,.32,1.45);
 let tint=mix(vec3f(1.04,1.03,.98),vec3f(1.43,1.09,.73),warm);
 let forest=(1.-smoothstep(.13,.29,land.r))*(1.-land.a);
 let mottling=(canopy-.5)*.47+detail*.56+(noise(world*.003)-.5)*.35;
 var col=land.rgb*(vec3f(.26,.33,.39)+tint*light*diffuse*.8)*(1.+mottling);
 col+=forest*vec3f(.12,.105,.047)*max(0.,detail+canopy-.43)*light;
 let treegrain=noise(world*.115)*.7+noise(world*.174)*.3;
 col+=forest*vec3f(.166,.113,.048)*smoothstep(.28,.84,treegrain)*light*warm*(1.-smoothstep(4.,35.,footprint));
 let glitter=pow(max(dot(reflect(ray,vec3f(0,1,0)),sun),0.),160.);
 let ripple=noise(world*vec2f(.043,.24)+drift*.02)-.5;
 let reflectivity=.1+.62*pow(1.-abs(ray.y),3.);
 let skyMirror=mix(vec3f(.34,.49,.58),haze,smoothstep(.18,.76,1.-abs(ray.y)));
 let water=mix(vec3f(.043,.151,.205),skyMirror,reflectivity)+ripple*.041+glitter*tint*(.47+.83*ripple);
 col=mix(col,water,land.a);
 let range=length(i.rel.xz);
 let air=1.-exp(-range*mix(.000079,.000048,smoothstep(2000.,7000.,f.eye.y)));
 let rim=smoothstep(11100.,15600.,range);
 col=mix(col,haze,mix(air,1.,rim));
 return vec4f(col,1.);
}
