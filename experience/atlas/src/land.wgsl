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
  let mesh=instance>count*count;
  let span=select(80u,40u,count==128u);
  let width=select(count,span,mesh);
  let idx=instance-1u-select(0u,count*count,mesh);
  let tile=vec2f(f32(idx%width),f32(idx/width))-f32(width)/2.;
  let step=select(10.,14.,count==128u);
  let origin=f.origin.xy*f.cfg.z;
  let cell=floor((f.eye.xz+origin)/step)+tile;
  let seed=hash(cell);
  let at=(cell+vec2f(seed,hash(cell+63.)))*step;
  let delta=(at-origin)-f.eye.xz;
  // 每棵树独立决定切换距离，两批绘制共用同一个判定。
  let reach=step*f32(span)*(.31+.15*hash(cell+18.));
  let solid=length(delta)<reach*(1.-smoothstep(550.,900.,f.eye.y));
  if(mesh!=solid){o.pos=vec4f(2,2,2,1);return o;}
  let fade=(1.-smoothstep(.34,.48,length(delta)/(step*f32(count))))*(1.-smoothstep(950.,2100.,f.eye.y));
  let biome_id=textureLoad(cover,vec2i(at*(4./f.cfg.z)+5120.)%vec2i(2560),0).r;
  if(biome_id!=10u||fade<=.001){o.pos=vec4f(2,2,2,1);return o;}
  if(mesh){
   // 三层交叠五棱冠，角度和轮廓固定在地理网格。
   let tier=f32(id/15u);
   let apex=id%3u==2u;
   let edge=f32(((id%15u)/3u+id%3u)%5u);
   let angle=seed*6.283185+tier*.71+edge*1.256637;
   let radial=vec2f(cos(angle),sin(angle));
   let radius=step*(.59-.115*tier)*(.83+.29*hash(cell+edge));
   let level=select(.095+.208*tier,.627+.1865*tier,apex);
   let offset=select(radial*radius,vec2f(0.),apex);
   let point=delta+offset;
   let y=ground(at-origin)-f.eye.y-3.+level*(14.+seed*11.);
   o.rel=vec3f(point.x,y,point.y);
   o.pos=f.vp*vec4f(o.rel,1);
   o.tree=vec3f(offset/step,level);
   o.sky=3.;
   return o;
  }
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
 let xz=a*(3500.+a*a*(13500.+a*a*a*a*20000.));
 let r=length(xz);
 let local=xz+f.eye.xz;
 var h=0.;
 if(r<14900.){h=ground(local);}
 if(r>10500.){
  let coarse=overview(local+f.origin.xy*f.cfg.z);
  h=mix(h,dot(coarse.rg,vec2f(6528.,25.5)),smoothstep(10500.,14900.,r));
 }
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
@group(0) @binding(5) var distant:texture_2d<f32>;
// 半像素收边，防止共用的循环采样器读到对岸。
@group(0) @binding(6) var lighting:texture_2d<f32>;
// 八向遮挡斜率插值。返回直射光可见度和天空遮挡比例。
@group(0) @binding(7) var bounced:texture_2d<f32>;
fn indirect(world:vec2f)->vec4f{
 let uv=clamp(world/(1280.*f.cfg.z)+.5,vec2f(.5/640.),vec2f(319.75/320.));
 return textureSampleLevel(bounced,tri,uv,0.)*.25;
}
fn terrainLight(world:vec2f,s:vec3f)->vec2f{
 let uv=clamp(world/(1280.*f.cfg.z)+.5,vec2f(.5/320.),vec2f(319.5/320.))*vec2f(.5,1.);
 let a=textureSampleLevel(lighting,tri,uv,0.)*(255./96.);
 let b=textureSampleLevel(lighting,tri,uv+vec2f(.5,0.),0.)*(255./96.);
 let dir=fract(atan2(s.z,s.x)*.159154943)*8.;
 let slopes=array<f32,9>(a.x,a.y,a.z,a.w,b.x,b.y,b.z,b.w,a.x);
 let k=min(u32(dir),7u);
 let slope=mix(slopes[k],slopes[k+1u],fract(dir));
 let clearance=s.y-slope*length(s.xz);
 let sky=dot(a*inverseSqrt(1.+a*a)+b*inverseSqrt(1.+b*b),vec4f(.125));
 return vec2f(smoothstep(-.012,.012,clearance),sky);
}
fn overview(world:vec2f)->vec4f{
 let uv=clamp(world/(1280.*f.cfg.z)+.5,vec2f(.5/320.),vec2f(319.5/320.));
 return textureSampleLevel(distant,tri,uv,0.);
}
const FLOOR=1750.;
const ROOF=2850.;
fn density(p:vec3f)->f32{
 let v=(p+vec3f(f.eye.w*11.,0.,f.eye.w*3.))*vec3f(.00039,.00085,.00039)/64.;
 let a=textureSampleLevel(field,tri,v,0.).r;
 let b=textureSampleLevel(field,tri,v*2.48+.41,0.).r;
 let c=textureSampleLevel(field,tri,v*6.43+.18,0.).r;
 let edge=smoothstep(FLOOR,FLOOR+230.,p.y)*(1.-smoothstep(ROOF-420.,ROOF,p.y));
 return smoothstep(.452,.735,a*.59+b*.27+c*.14)*edge;
}
// 从地面沿光线反向寻找云层遮挡。低太阳高度时平滑减弱投影。
fn shadow(p:vec3f,s:vec3f)->f32{
 if(s.y<=.01){return 1.;}
 let at=p+s*((2240.-p.y)/max(.05,s.y));
 let d=density(at)+.53*density(at+s*(235./max(.05,s.y)));
 return exp(-1.75*d*smoothstep(.01,.145,s.y));
}
// 只在视线与云层相交的区间累积透射率。
// V11 体积云：Beer-Powder 银边散射 + 双瓣前向散射 + 像素抖动消色带（PC 16 步 / 节能 6 步）。
fn atmosphere(base:vec3f,ray:vec3f,limit:f32,s:vec3f,day:f32,warm:f32,haze:vec3f,pix:vec2f)->vec3f{
 let y=select(-1.,1.,ray.y>=0.)*max(.00001,abs(ray.y));
 let t=vec2f(FLOOR-f.eye.y,ROOF-f.eye.y)/y;
 let nearT=max(0.,min(t.x,t.y));
 let farT=min(min(limit,26000.),max(t.x,t.y));
 if(nearT>=farT){return base;}
 let count=select(16,6,f.cfg.x<200.);
 let span=min(farT-nearT,mix(26000.,9200.,smoothstep(1650.,1950.,f.eye.y)*(1.-smoothstep(2650.,2950.,f.eye.y))));
 let bias=smoothstep(1400.,8000.,span)*.87;
 let step=1./f32(count);
 let jitter=fract(52.9829189*fract(dot(pix,vec2f(.06711056,.00583715))));
 let origin=vec3f(f.eye.xz+f.origin.xy*f.cfg.z,f.eye.y).xzy;
 let cos_t=max(dot(ray,s),0.);
 let forward=pow(cos_t,6.)*.65+pow(cos_t,24.)*1.15;
 let shade=mix(vec3f(.028,.044,.086),vec3f(.28,.35,.47),day);
 let edge=mix(vec3f(.075,.115,.195),mix(vec3f(1.22,1.20,1.15),vec3f(1.42,1.02,.70),warm),day);
 var through=1.;
 var radiance=vec3f(0.);
 for(var j=0;j<count;j++){
  let u=(f32(j)+jitter)*step;
  let ds=span*step*(1.+bias*(2.*u+step-1.));
  let d=nearT+span*mix(u,u*u,bias);
  let p=origin+ray*d;
  let rho=density(p);
  if(rho>.001){
   let occ=density(p+s*290.)+.5*density(p+s*640.);
   let beer=exp(-occ*1.45);
   let powder=1.-exp(-rho*2.6);
   let height=clamp((p.y-FLOOR)/1100.,0.,1.);
   let illumination=clamp(.14+height*.48+beer*(.46+.38*powder)+.26*forward*beer,0.,1.35);
   let light=mix(shade,edge,clamp(illumination,0.,1.))+day*forward*beer*(1.-rho*.65)*mix(vec3f(.28,.22,.16),vec3f(.52,.28,.11),warm);
   let tint=mix(light,haze,smoothstep(2400.,25500.,d)*.88);
   let opacity=1.-exp(-rho*ds*.0048);
   radiance+=through*opacity*tint;
   through*=1.-opacity;
   if(through<.015){break;}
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
// 只压缩高光，给云边与水面亮斑保留层次。
fn shoulder(rgb:vec3f)->vec3f{
 let peak=max(rgb.r,max(rgb.g,rgb.b));
 let extra=max(0.,peak-.74);
 return rgb*((min(peak,.74)+extra/(1.+extra*3.85))/max(.0001,peak));
}
// 物理瑞利 + 米氏 + 臭氧大气散射近似（高度相关光学厚度 + 多重散射柔和底光）。
fn physical_sky(ray:vec3f,s:vec3f,eye_y:f32,day:f32,direct:f32,warm:f32)->vec3f{
 let h_km=clamp(eye_y*.001,0.,12.);
 let elev=max(ray.y,.004);
 // 随海拔升高，瑞利（8km）与米氏（1.2km）大气柱密度自然衰减，高空天顶更深邃、低空雾霾更柔和。
 let r_scale=exp(-h_km/8.0);
 let m_scale=exp(-h_km/1.2);
 let o_scale=exp(-abs(h_km-25.0)/15.0);
 // 视线与太阳方向的大气质量（Kasten-Young 近似）。
 let air_v=1./(elev+.15*pow(max(elev*57.2958+3.885,.1),-1.253));
 let sun_elev=max(s.y,.005);
 let air_s=1./(sun_elev+.15*pow(max(sun_elev*57.2958+3.885,.1),-1.253));
 let beta_r=vec3f(.0058,.0135,.0331)*r_scale;
 let beta_m=vec3f(.0042,.0045,.0052)*m_scale;
 let beta_o=vec3f(.00065,.00188,.000085)*o_scale;
 let tau_v=(beta_r+beta_m*1.1+beta_o)*min(air_v,28.);
 let tau_s=(beta_r+beta_m*1.1+beta_o)*min(air_s,24.);
 let trans_v=exp(-tau_v);
 let trans_s=exp(-tau_s);
 let cos_t=clamp(dot(ray,s),-1.,1.);
 let phase_r=.059683*(1.+cos_t*cos_t);
 let g=.78;
 let phase_m=.079577*(1.-g*g)/pow(max(.001,1.+g*g-2.*g*cos_t),1.5);
 // 单次散射 + 柔和多重散射近似，避免过度饱和与硬色带。
 let scatter=(beta_r*phase_r+beta_m*phase_m)*trans_s*(1.-trans_v)/max(beta_r+beta_m,vec3f(.0001));
 let multi=mix(vec3f(.14,.21,.34),vec3f(.32,.26,.22),warm)*(.18+.22*(1.-exp(-air_v*.35)))*day*r_scale;
 let night_sky=mix(vec3f(.016,.026,.052),vec3f(.007,.013,.032),1.-exp(-elev*4.2));
 var col=mix(night_sky,scatter*2.65+multi,day);
 // 太阳本盘与克制日晕（受太阳路径透射率调制，落日自然偏暖不刺眼）。
 let sun_vis=direct*trans_s;
 col+=sun_vis*(vec3f(7.5,6.2,4.8)*smoothstep(.99994,.999995,cos_t)+vec3f(.42,.27,.15)*pow(max(cos_t,0.),72.));
 // 深夜示意星点。
 let grid=ray.xz/(1.+max(ray.y,0.))*176.;
 let star=hash(floor(grid));
 let point=1.-smoothstep(.03,.195,length(fract(grid)-.5));
 col+=vec3f(.85,.89,1.)*point*smoothstep(.977,1.,star)*(1.-day)*smoothstep(.04,.32,max(ray.y,0.));
 return col;
}
@fragment fn fs(i:V)->@location(0) vec4f{
 let ray=normalize(i.rel);
 let sun=vec3f(f.cfg.w,f.origin.zw);
 let day=smoothstep(-.205,.085,sun.y);
 let direct=smoothstep(-.035,.047,sun.y);
 let warm=(1.-smoothstep(.035,.4,sun.y))*smoothstep(-.21,-.025,sun.y);
 let mu=max(dot(ray,sun),0.);
 let glow=pow(mu,7.);
 let horizon=mix(vec3f(.753,.804,.87),vec3f(.835,.73,.652),warm*(.28+.72*glow));
 let haze=mix(vec3f(.068,.105,.173),horizon,day)+vec3f(.204,.123,.048)*glow*direct+vec3f(.265,.123,.034)*glow*warm;
 let ambient=mix(vec3f(.16,.24,.435),vec3f(1.),day);
 let drift=vec2f(f.eye.w*6.,0.);
 let normal=normalize(cross(dpdy(i.rel),dpdx(i.rel)));
 let footprint=max(length(dpdx(i.rel)),length(dpdy(i.rel)));
 if(i.sky>2.5){
  let q=i.tree;
  let pos=i.rel+f.eye.xyz+vec3f(f.origin.x,0.,f.origin.y)*f.cfg.z;
  let radial=normalize(vec3f(q.x,.255,q.y));
  let branch=noise(pos.xz*.86+pos.y*.36);
  let needles=noise(pos.xz*.49-pos.y*.67);
  if(length(q.xy)>.245+.26*needles+.084*branch){discard;}
  let patchColor=noise(pos.xz*.011);
  let facing=clamp(.34+dot(radial,sun)*.66,0.,1.);
  let lit=shadow(pos,sun)*terrainLight(pos.xz,sun).x*direct;
  let tone=mix(vec3f(.052,.105,.095),vec3f(.231,.291,.135),patchColor*.44+q.z*.42+.14*needles);
  let diffuse=tone*ambient*vec3f(.72,.81,.88)*(.88+.55*q.z);
  let edge=mix(vec3f(.19,.196,.094),vec3f(.31,.188,.063),warm)*lit*facing*(.44+.56*q.z);
  let bounce=indirect(pos.xz).rgb*f.cfg.y*day*.48*(1.-q.z);
  // 针叶逆光次表面透射（SSS）：逆光穿过松针边缘时透出自然黄绿暖光。
  let sss=pow(clamp(dot(ray,sun),0.,1.),4.)*(.35+.65*needles)*(1.-.45*q.z)*lit*mix(vec3f(.24,.34,.08),vec3f(.48,.30,.07),warm);
  let ao=.62+.38*q.z;
  var c=((diffuse*ao+edge)*(.68+.55*branch+.23*needles)+sss+bounce);
  let dist=length(i.rel);
  let t_air=1.-exp(-dist*mix(.000079,.000048,smoothstep(2000.,7000.,f.eye.y)));
  let t_mist=exp(-max(0.,i.rel.y+f.eye.y-80.)*.009)*smoothstep(350.,4200.,dist);
  let t_scatter=mix(haze,vec3f(.52,.66,.78),.31*day*(1.-warm*glow));
  c=mix(c,t_scatter,t_air+(1.-t_air)*t_mist*.105);
  return vec4f(c,1.);
 }
 if(i.sky>1.5){
  let q=i.tree;
  let foliage=noise(vec2f(q.x*6.+q.z*132.,q.y*13.));
  let width=(.84+.16*fract(q.y*5.+q.z))*pow(max(0.,1.-q.y),.52)*(.54+.49*foliage);
  if(abs(q.x)>width){discard;}
  let sunward=.5+.5*dot(normalize(ray.xz),normalize(sun.xz));
  let grove=noise((i.rel.xz+f.eye.xz+f.origin.xy*f.cfg.z)*.006);
  let pine=mix(vec3f(.055,.105,.101),vec3f(.24,.31,.189),q.y*(.39+foliage*.57)+q.z*.15);
  let side=dot(normalize(vec2f(-ray.z,ray.x)),sun.xz);
  let crown=smoothstep(.15,.9,q.y+.42*q.x*side+.26*(foliage-.5));
  let rimLight=mix(vec3f(.102,.109,.054),vec3f(.237,.157,.06),warm)*crown*(.52+.48*sunward);
  let treeLight=terrainLight(i.rel.xz+f.eye.xz+f.origin.xy*f.cfg.z,sun).x*shadow(vec3f(i.rel.xz+f.eye.xz+f.origin.xy*f.cfg.z,i.rel.y+f.eye.y).xzy,sun);
  let scatter=indirect(i.rel.xz+f.eye.xz+f.origin.xy*f.cfg.z);
  let under=scatter.rgb*f.cfg.y*day*(1.-q.y)*.52;
  let bb_sss=pow(clamp(dot(ray,sun),0.,1.),4.)*(.35+.65*foliage)*direct*treeLight*mix(vec3f(.18,.26,.06),vec3f(.38,.23,.06),warm);
  let lit=under+pine*ambient*(vec3f(.55,.62,.73)+.45*direct*treeLight)*(.71+.54*grove+.16*foliage)+rimLight*direct*treeLight+bb_sss;
  let dist=length(i.rel);
  let b_air=1.-exp(-dist*mix(.000079,.000048,smoothstep(2000.,7000.,f.eye.y)));
  let b_mist=exp(-max(0.,i.rel.y+f.eye.y-80.)*.009)*smoothstep(350.,4200.,dist);
  let b_scatter=mix(haze,vec3f(.52,.66,.78),.31*day*(1.-warm*glow));
  return vec4f(mix(lit,b_scatter,b_air+(1.-b_air)*b_mist*.105),1.);
 }
 if(i.sky>.5){
  let col=physical_sky(ray,sun,f.eye.y,day,direct,warm);
  return vec4f(atmosphere(col,ray,26000.,sun,day,warm,haze,i.pos.xy),1.);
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
 let range=length(i.rel.xz);
 let canopy=noise(world*.024);
 let detail=(noise(world*.172)-.5)*(1.-smoothstep(3.,23.,footprint));
 let n=normal*sign(normal.y);
 // 沿太阳方向估计林缘遮光。林高取示意值 18 米。
 let surface=vec3f(world.x,i.rel.y+f.eye.y,world.y);
 let exposure=terrainLight(world,sun);
 let cloudLight=shadow(surface,sun)*exposure.x;
 // 邻坡遮蔽偏冷的天空光，同时给暗面少量地表色补光。
 let bounce=indirect(world);
 let fill=ambient*(1.-max(exposure.y,bounce.a));
 var shade=0.;
 if(range<6400. && sun.y>.0){
  let path=sun.xz*(18./max(.115,sun.y));
  for(var j=1;j<=3;j++){
   let pos=world+path*(f32(j)*.31);
   let uvShade=pos*(4./f.cfg.z)-.5+border*.7;
   let base=vec2i(floor(uvShade));
   let wShade=smoothstep(vec2f(0.),vec2f(1.),fract(uvShade));
   let row0=mix(max(-biome(base).a,0.),max(-biome(base+vec2i(1,0)).a,0.),wShade.x);
   let row1=mix(max(-biome(base+vec2i(0,1)).a,0.),max(-biome(base+1).a,0.),wShade.x);
   shade+=.24*mix(row0,row1,wShade.y);
  }
  shade*=(1.-smoothstep(3200.,6400.,range))*(1.-.68*forest)*smoothstep(.0,.09,sun.y);
 }
 // 以树冠中心的投影估算局部软阴影，沿用树木位置种子。
 if(range<700. && f.eye.y<900. && sun.y>.06){
  let step=select(10.,14.,f.cfg.x<200.);
  let shift=sun.xz/max(.19,sun.y);
  let cell=floor((world+shift*10.)/step-.5);
  var mask=0.;
  for(var j=0;j<4;j++){
   let c=cell+vec2f(f32(j%2),f32(j/2));
   let seed=hash(c);
   let at=(c+vec2f(seed,hash(c+63.)))*step;
   let sep=world-at+shift*(6.8+seed*5.5);
   let axis=normalize(sun.xz);
   let dist=length(sep-axis*dot(sep,axis)*(.75-.55*sun.y));
   if(dist<step*.72 && biome(vec2i(floor(at*(4./f.cfg.z)))).a<0.){
    let limit=abs((world+shift*10.)/step-(c+.5));
    let envelope=1.-smoothstep(.42,.98,max(limit.x,limit.y));
    mask=max(mask,envelope*(1.-smoothstep(.19,.72,dist/step)));
   }
  }
  shade+=mask*(1.-shade)*.68*(1.-smoothstep(390.,700.,range))*(1.-smoothstep(550.,900.,f.eye.y))*smoothstep(.06,.21,sun.y);
 }
 let light=cloudLight*direct*(1.-shade);
 let diffuse=clamp(.66+dot(n,sun)*1.7,.32,1.45);
 let tint=mix(vec3f(1.125,1.037,.903),vec3f(1.32,1.106,.796),warm);
 // 林分色差与背光侧暗部随地理坐标固定。
 let stand=noise(world*.0019)*.63+noise(world*.007)*.37;
 let relief=canopy-noise((world+sun.xz*13.)*.024);
 let mottling=(canopy-.5)*.34+detail*.36+(noise(world*.003)-.5)*.35;
 var col=land.rgb*(vec3f(.45,.505,.61)*fill+tint*light*diffuse*.709)*(1.+mottling);
 col+=forest*(vec3f(.114,.127,.042)*(stand-.46)*ambient+vec3f(.106,.131,.079)*relief*light*(1.-smoothstep(10.,48.,footprint)));
 col+=forest*vec3f(.12,.105,.047)*max(0.,detail+canopy-.43)*light;
 let treegrain=noise(world*.115)*.7+noise(world*.174)*.3;
 col+=forest*vec3f(.097,.089,.04)*smoothstep(.28,.84,treegrain)*light*warm*(1.-smoothstep(4.,35.,footprint));
 // 从水面出发，沿受风扰动的反射方向采样同一片云。
 var water=vec3f(.082,.138,.155)*ambient;
 if(lake>0. || range>10500.){
  let rip=noise(world*vec2f(.047,.255)+drift*.04)-.5;
  let cap=noise(world*vec2f(.29,.19)-drift*.085)-.5;
  let swell=noise(world*vec2f(.018,.053)-drift*.015)-.5;
  let micro=1.-smoothstep(1.5,38.,footprint);
  let wave=normalize(vec3f((swell*.052+cap*.026)*micro,1.,(rip*.058+swell*.030+cap*.022)*micro));
  let refl=reflect(ray,wave);
  let rise=max(.03,refl.y);
  let dist=clamp((2210.-surface.y)/rise,0.,24000.);
  let skyPoint=surface+refl*dist;
  let fog=density(skyPoint);
  // 水面直接反射物理大气天空与云底，彻底消除水天色温割裂。
  let sky=physical_sky(normalize(vec3f(refl.x,rise,refl.z)),sun,f.eye.y,day,0.,warm);
  let cloud=mix(vec3f(.82,.87,.94),vec3f(.24,.30,.39),fog)*ambient;
  let mirror=mix(sky,cloud,smoothstep(.04,.45,fog)*smoothstep(.06,.24,rise));
  let ndv=clamp(-dot(ray,wave),0.,1.);
  let fresnel=.025+.975*pow(1.-ndv,5.);
  // GGX 微表面太阳碎金高光（HDR 输出，交由物理 Bloom 产生真实光学波光）。
  let half_v=normalize(sun-ray);
  let ndh=max(dot(wave,half_v),0.);
  let a1=.045; let a2=.16;
  let d1=(a1*a1)/(3.14159*pow(ndh*ndh*(a1*a1-1.)+1.,2.));
  let d2=(a2*a2)/(3.14159*pow(ndh*ndh*(a2*a2-1.)+1.,2.));
  let glitter=(min(d1,18.)*.22+d2*.18)*direct*cloudLight*light;
  // 北欧冰川湖深水冷青色调。
  let deep_water=vec3f(.018,.048,.072)*ambient;
  water=mix(deep_water,mirror,clamp(fresnel*.92+.08,0.,1.))*(.74+.26*cloudLight)*(1.-shade*.45);
  water+=glitter*mix(vec3f(1.2,1.12,.96),vec3f(1.65,1.02,.52),warm)+day*rip*.022*micro;
 }
 // 漫反射在暗面更易辨认，水面保留镜面反射。
 let lift=bounce.rgb*day*f.cfg.y*(.69-.39*light);
 col+=lift;
 // 只在分类交界处模拟湿岸和浅水，远处恢复覆盖率。
 let near=1.-smoothstep(6.,34.,footprint);
 let wet=lake+detail*.16;
 let grit=(noise(world*.57)-.5)*near;
 col*=1.+grit*.39*(1.-forest)*day;
 let bank=smoothstep(.03,.4,wet)*(1.-smoothstep(.42,.58,wet))*near;
 let shallow=smoothstep(.4,.63,wet)*(1.-smoothstep(.64,.97,wet))*near;
 let wet_half=normalize(sun-ray);
 let wet_spec=pow(max(dot(normal,wet_half),0.),36.)*.42*direct*light*bank*near;
 col=mix(col,mix(vec3f(.085,.088,.072),vec3f(.245,.212,.142),clamp(.52+grit*.38+detail*.85+(canopy-.5)*.45,0.,1.))*fill*(.54+.46*light),bank*.82)+wet_spec*tint;
 col=mix(col,water+vec3f(.017,.064,.032)*shallow*day,mix(lake,smoothstep(.37,.59,wet),near));
 if(range>10500.){
  let coarse=overview(world);
  let farLand=vec3f(.395,.408,.27)*(1.-coarse.b-coarse.a)+vec3f(.105,.185,.158)*coarse.b;
  let farColor=farLand*(fill*.41+tint*light*diffuse*.73)+lift*(1.-coarse.a)+water*coarse.a;
  col=mix(col,farColor,smoothstep(10500.,14900.,range));
 }
 let air=1.-exp(-range*mix(.000079,.000048,smoothstep(2000.,7000.,f.eye.y)));
 let edge=max(abs(world.x),abs(world.y));
 let rim=max(smoothstep(22500.,34000.,range),smoothstep(39900.,45200.,edge));
 // 低处水汽更浓，远处林线逐渐偏冷。
 let mist=exp(-max(0.,i.rel.y+f.eye.y-80.)*.009)*smoothstep(600.,5200.,range);
 let scatter=mix(haze,vec3f(.52,.66,.78),.31*day*(1.-warm*glow));
 col=mix(mix(col,scatter,air+(1.-air)*mist*.105),haze,rim);
 return vec4f(atmosphere(col,ray,length(i.rel),sun,day,warm,haze,i.pos.xy),1.);
}
