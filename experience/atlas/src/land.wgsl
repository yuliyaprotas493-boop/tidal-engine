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
@group(0) @binding(3) var field:texture_3d<f32>;
@group(0) @binding(4) var tri:sampler;
const FLOOR=1750.;
const ROOF=2850.;
fn density(p:vec3f)->f32{
 let v=(p+vec3f(f.eye.w*11.,0.,f.eye.w*3.))*vec3f(.00039,.00085,.00039)/64.;
 let a=textureSampleLevel(field,tri,v,0.).r;
 let b=textureSampleLevel(field,tri,v*2.48+.41,0.).r;
 let c=textureSampleLevel(field,tri,v*6.43+.18,0.).r;
 let edge=smoothstep(FLOOR,FLOOR+230.,p.y)*(1.-smoothstep(ROOF-420.,ROOF,p.y));
 return smoothstep(.51,.775,a*.59+b*.27+c*.14)*edge;
}
// 从地面沿光线反向寻找云层遮挡。低太阳高度时平滑减弱投影。
fn shadow(p:vec3f,s:vec3f)->f32{
 if(s.y<=.01){return 1.;}
 let at=p+s*((2240.-p.y)/max(.05,s.y));
 let d=density(at)+.53*density(at+s*(235./max(.05,s.y)));
 return exp(-1.38*d*smoothstep(.01,.17,s.y));
}
// 只在视线与云层相交的区间累积透射率。
fn atmosphere(base:vec3f,ray:vec3f,limit:f32,s:vec3f,day:f32,warm:f32,haze:vec3f)->vec3f{
 let y=select(-1.,1.,ray.y>=0.)*max(.00001,abs(ray.y));
 let t=vec2f(FLOOR-f.eye.y,ROOF-f.eye.y)/y;
 let nearT=max(0.,min(t.x,t.y));
 let farT=min(min(limit,23000.),max(t.x,t.y));
 if(nearT>=farT){return base;}
 let count=select(12,5,f.cfg.x<200.);
 // 长视线优先解析近处云团，云内限制单步跨越距离。
 let span=min(farT-nearT,mix(23000.,8500.,smoothstep(1650.,1950.,f.eye.y)*(1.-smoothstep(2650.,2950.,f.eye.y))));
 let bias=smoothstep(1400.,8000.,span)*.87;
 let step=1./f32(count);
 let origin=vec3f(f.eye.xz+f.origin.xy*f.cfg.z,f.eye.y).xzy;
 let forward=pow(max(dot(ray,s),0.),8.);
 let shade=mix(vec3f(.034,.052,.097),vec3f(.42,.486,.56),day);
 let edge=mix(vec3f(.082,.122,.205),mix(vec3f(1.,.997,.966),vec3f(1.14,.69,.402),warm),day);
 var through=1.;
 var radiance=vec3f(0.);
 for(var j=0;j<count;j++){
  let u=f32(j)*step;
  let ds=span*step*(1.+bias*(2.*u+step-1.));
  let d=nearT+span*mix(u,u*u,bias)+.5*ds;
  let p=origin+ray*d;
  let rho=density(p);
  if(rho>.001){
   let occ=density(p+s*325.);
   let height=clamp((p.y-FLOOR)/1100.,0.,1.);
   let illumination=clamp(.16+height*.61+(rho-occ)*.52-occ*.34+.23*forward,0.,1.);
   let light=mix(shade,edge,illumination)+day*forward*(1.-rho)*vec3f(.19,.11,.045);
   let tint=mix(light,haze,smoothstep(2000.,23800.,d)*.92);
   let opacity=1.-exp(-rho*ds*.0046);
   radiance+=through*opacity*tint;
   through*=1.-opacity;
   if(through<.02){break;}
  }
 }
 return radiance+through*base;
}
fn biome(p:vec2i)->vec4f{
 let id=textureLoad(cover,(p+vec2i(5120))%vec2i(2560),0).x;
 switch id{
 case 10u:{return vec4f(.105,.185,.158,-1);}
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
 let sun=vec3f(f.cfg.w,f.origin.zw);
 let day=smoothstep(-.205,.085,sun.y);
 let direct=smoothstep(-.035,.047,sun.y);
 let warm=(1.-smoothstep(.035,.4,sun.y))*smoothstep(-.21,-.025,sun.y);
 let mu=max(dot(ray,sun),0.);
 let glow=pow(mu,7.);
 let horizon=mix(vec3f(.69,.805,.91),vec3f(.917,.59,.37),warm);
 let haze=mix(vec3f(.068,.105,.173),horizon,day)+vec3f(.24,.137,.057)*glow*warm;
 let ambient=mix(vec3f(.16,.24,.435),vec3f(1.),day);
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
  let treeLight=shadow(vec3f(i.rel.xz+f.eye.xz+f.origin.xy*f.cfg.z,120.).xzy,sun);
  let lit=pine*ambient*(.58+.42*treeLight)+rimLight*direct*treeLight;
  return vec4f(mix(lit,haze,.08*length(i.rel.xz)/1200.),1.);
 }
 if(i.sky>.5){
  let elev=max(ray.y,0.);
  let blue=mix(vec3f(.009,.019,.054),mix(vec3f(.135,.332,.606),vec3f(.19,.242,.415),warm),day);
  var col=mix(haze,blue,1.-exp(-elev*4.8));
  // 星点仅作示意，按观察方向固定。
  let grid=ray.xz/(1.+elev)*176.;
  let star=hash(floor(grid));
  let point=1.-smoothstep(.03,.195,length(fract(grid)-.5));
  col+=vec3f(.85,.89,1.)*point*smoothstep(.977,1.,star)*(1.-day)*smoothstep(.04,.32,elev);
  col+=direct*(vec3f(1.,.76,.48)*smoothstep(.99996,.999997,mu)+vec3f(.39,.23,.095)*pow(mu,110.));
  return vec4f(atmosphere(col,ray,23000.,sun,day,warm,haze),1.);
 }
 let local=i.rel.xz+f.eye.xz;
 let world=local+f.origin.xy*f.cfg.z;
 let border=(vec2f(noise(world*.09),noise(world*.11+43.))-.5)*.53;
 let uv=local*(4./f.cfg.z)+4.*f.origin.xy-.5+border;
 let k=vec2i(floor(uv));let w=smoothstep(vec2f(.02),vec2f(.98),fract(uv));
 // 水域和林地分别插值，避免把湖边误判为森林。
 let a=biome(k);let b=biome(k+vec2i(1,0));let c=biome(k+vec2i(0,1));let d=biome(k+1);
 let land=mix(mix(a,b,w.x),mix(c,d,w.x),w.y);
 let weights=vec4f(1.-w.x,w.x,1.-w.x,w.x)*vec4f(1.-w.y,1.-w.y,w.y,w.y);
 let masks=vec4f(a.a,b.a,c.a,d.a);
 let lake=dot(weights,max(masks,vec4f(0.)));
 let forest=dot(weights,max(-masks,vec4f(0.)));
 let canopy=noise(world*.024);
 let detail=(noise(world*.172)-.5)*(1.-smoothstep(3.,23.,footprint));
 let n=normal*sign(normal.y);
 let light=shadow(vec3f(world.x,i.rel.y+f.eye.y,world.y),sun)*direct;
 let diffuse=clamp(.66+dot(n,sun)*1.7,.32,1.45);
 let tint=mix(vec3f(1.04,1.03,.98),vec3f(1.43,1.09,.73),warm);
 // 林分色差与背光侧暗部随地理坐标固定。
 let stand=noise(world*.0019)*.63+noise(world*.007)*.37;
 let relief=canopy-noise((world+sun.xz*13.)*.024);
 let mottling=(canopy-.5)*.47+detail*.56+(noise(world*.003)-.5)*.35;
 var col=land.rgb*(vec3f(.34,.39,.46)*ambient+tint*light*diffuse*.8)*(1.+mottling);
 col+=forest*(vec3f(.114,.127,.042)*(stand-.46)*ambient+vec3f(.106,.131,.079)*relief*light*(1.-smoothstep(10.,48.,footprint)));
 col+=forest*vec3f(.12,.105,.047)*max(0.,detail+canopy-.43)*light;
 let treegrain=noise(world*.115)*.7+noise(world*.174)*.3;
 col+=forest*vec3f(.166,.113,.048)*smoothstep(.28,.84,treegrain)*light*warm*(1.-smoothstep(4.,35.,footprint));
 let glitter=pow(max(dot(reflect(ray,vec3f(0,1,0)),sun),0.),160.);
 let ripple=noise(world*vec2f(.043,.24)+drift*.02)-.5;
 let reflectivity=.1+.62*pow(1.-abs(ray.y),3.);
 let skyMirror=mix(vec3f(.34,.49,.58),haze,smoothstep(.18,.76,1.-abs(ray.y)));
 let water=mix(vec3f(.043,.151,.205)*ambient,skyMirror*mix(.22,1.,day),reflectivity)*(.76+.24*light)+ripple*.042*day+glitter*tint*(.47+.83*ripple)*light;
 // 只在分类交界处模拟湿岸和浅水，远处恢复覆盖率。
 let near=1.-smoothstep(6.,34.,footprint);
 let wet=lake+detail*.16;
 let bank=smoothstep(.03,.4,wet)*(1.-smoothstep(.42,.58,wet))*near;
 let shallow=smoothstep(.4,.63,wet)*(1.-smoothstep(.64,.97,wet))*near;
 col=mix(col,vec3f(.205,.18,.114)*ambient*(.54+.46*light),bank*.78);
 col=mix(col,water+vec3f(.017,.064,.032)*shallow*day,mix(lake,smoothstep(.37,.59,wet),near));
 let range=length(i.rel.xz);
 let air=1.-exp(-range*mix(.000079,.000048,smoothstep(2000.,7000.,f.eye.y)));
 let rim=smoothstep(11100.,15600.,range);
 // 低处水汽更浓，远处林线逐渐偏冷。
 let mist=exp(-max(0.,i.rel.y+f.eye.y-80.)*.009)*smoothstep(600.,5200.,range);
 let scatter=mix(haze,vec3f(.52,.66,.78),.31*day*(1.-warm*glow));
 col=mix(mix(col,scatter,air+(1.-air)*mist*.105),haze,rim);
 return vec4f(atmosphere(col,ray,length(i.rel),sun,day,warm,haze),1.);
}
