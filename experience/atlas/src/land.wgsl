struct Frame {
 vp:mat4x4f, inv:mat4x4f, eye:vec4f, cfg:vec4f, origin:vec4f
}
@group(0) @binding(0) var<uniform> f:Frame;
@group(0) @binding(1) var dem:texture_2d<u32>;
@group(0) @binding(2) var cover:texture_2d<u32>;
struct V { @builtin(position) pos:vec4f,@location(0) rel:vec3f,@location(1) sky:f32,@location(2) tree:vec4f,@location(3) tdir:vec4f }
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
// V12.2 森林冠层高度场（CHM）：在 3D 网格上为林地抬升 19 米真实树冠厚度，彻底告别“平面贴图感”。
fn canopy_height(local:vec2f)->f32{
 let uv=local*(4./f.cfg.z)+4.*f.origin.xy-.5;
 let ij=vec2i(floor(uv));
 let t=fract(uv);
 let f00=select(0.,1.,textureLoad(cover,(ij+vec2i(5120))%vec2i(2560),0).r==10u);
 let f10=select(0.,1.,textureLoad(cover,(ij+vec2i(5121,5120))%vec2i(2560),0).r==10u);
 let f01=select(0.,1.,textureLoad(cover,(ij+vec2i(5120,5121))%vec2i(2560),0).r==10u);
 let f11=select(0.,1.,textureLoad(cover,(ij+vec2i(5121,5121))%vec2i(2560),0).r==10u);
 return mix(mix(f00,f10,t.x),mix(f01,f11,t.x),t.y)*19.0;
}
@vertex fn vs(@builtin(vertex_index) id:u32,@builtin(instance_index) instance:u32)->V {
 var o:V;
 if(instance>0u){
  // V12 统一八面体 Impostor 真实林冠（Layer 0=北欧云杉, Layer 1=北欧白桦）。
  let count=select(256u,128u,f.cfg.x<200.);
  let idx=instance-1u;
  let tile=vec2f(f32(idx%count),f32(idx/count))-f32(count)/2.;
  let step=select(10.5,14.5,count==128u);
  let origin=f.origin.xy*f.cfg.z;
  let cell=floor((f.eye.xz+origin)/step)+tile;
  let seed=hash(cell);
  let at=(cell+vec2f(seed,hash(cell+63.)))*step;
  let delta=(at-origin)-f.eye.xz;
  let dist_xz=length(delta);
  let fade=(1.-smoothstep(.35,.49,dist_xz/(step*f32(count))))*(1.-smoothstep(1050.,2200.,f.eye.y));
  let biome_id=textureLoad(cover,vec2i(at*(4./f.cfg.z)+5120.)%vec2i(2560),0).r;
  if(biome_id!=10u||fade<=.002){o.pos=vec4f(2,2,2,1);return o;}
  let corner=array<vec2f,6>(vec2f(-1,-1),vec2f(1,-1),vec2f(1,1),vec2f(-1,-1),vec2f(1,1),vec2f(-1,1));
  let q=corner[id];
  let tree_h=(15.5+seed*11.5)*fade;
  let base_y=ground(at-origin)-f.eye.y-1.6;
  let center=vec3f(delta.x,base_y+.48*tree_h,delta.y);
  let v_dir=normalize(-center);
  var right=vec3f(1.,0.,0.);
  var up=vec3f(0.,0.,-1.);
  if(v_dir.y<.999){
   right=normalize(cross(vec3f(0.,1.,0.),v_dir));
   up=normalize(cross(v_dir,right));
  }
  // 视锥体顶点剔除：相机背后或视野外的树直接退化，节省大量无效片元着色。
  let c_clip=f.vp*vec4f(center,1.);
  if(c_clip.w<=.5||abs(c_clip.x)>c_clip.w*1.28||abs(c_clip.y)>c_clip.w*1.32){o.pos=vec4f(2,2,2,1);return o;}
  let rad=tree_h*.56;
  o.rel=center+(right*q.x+up*q.y)*rad;
  o.pos=f.vp*vec4f(o.rel,1.);
  let yaw_t=seed*6.2831853;
  // 白桦在林缘/空地占比略高，模拟真实北卡累利阿混交林分布。
  let species=select(0.,1.,hash(cell+91.7)>.76);
  o.tree=vec4f(q.x*.5+.5,.5-q.y*.5,yaw_t,species);
  o.tdir=vec4f(v_dir,dist_xz);
  o.sky=2.;
  return o;
 }
 if(id<3u){
  let q=array<vec2f,3>(vec2f(-1,-1),vec2f(3,-1),vec2f(-1,3));
  o.pos=vec4f(q[id],1,1);
  o.rel=(f.inv*vec4f(q[id],0,1)).xyz;
  o.tree=vec4f(0.);
  o.tdir=vec4f(0.);
  o.sky=1.;
  return o;
 }
 // 相机周边密集，向远处逐渐放宽网格间距。
 let n=u32(f.cfg.x)+1u;
 let a=vec2f(f32((id-3u)%n),f32((id-3u)/n))*(2./f.cfg.x)-1.;
 let xz=a*(3500.+a*a*(13500.+a*a*a*a*20000.));
 let r=length(xz);
 let local=xz+f.eye.xz;
 var h=0.;
 if(r<14900.){
  // 真实 DEM 高程 + 19 米林冠三维抬升（近景 320m 降低网格抬升避免遮挡八面体树干，中远景完全抬升形成立体林墙）。
  let chm_w=smoothstep(750.,1450.,r)*(1.-smoothstep(11500.,14900.,r));
  h=ground(local)+canopy_height(local)*chm_w;
 }
 if(r>10500.){
  let coarse=overview(local+f.origin.xy*f.cfg.z);
  let far_h=dot(coarse.rg,vec2f(6528.,25.5))+coarse.b*19.0;
  h=mix(h,far_h,smoothstep(10500.,14900.,r));
 }
 // 真实地球曲率下沉（R = 6,371 km -> -r^2 / 2R），高空俯瞰呈现自然球面地平线。
 let earth_drop=(r*r)/12742000.0;
 o.rel=vec3f(xz.x,h-earth_drop-f.eye.y,xz.y);
 o.pos=f.vp*vec4f(o.rel,1);
 o.tree=vec4f(0.);
 o.tdir=vec4f(0.);
 o.sky=0.;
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
@group(0) @binding(8) var impostor_albedo:texture_2d_array<f32>;
@group(0) @binding(9) var impostor_normal:texture_2d_array<f32>;
@group(0) @binding(10) var ground_albedo:texture_2d_array<f32>;
@group(0) @binding(11) var ground_normal:texture_2d_array<f32>;
@group(0) @binding(12) var clamp_samp:sampler;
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
// V13 电影级 128^3 Perlin-Worley 散积云密度场（~26% 覆盖率，平底积云 + 立体花椰菜穹顶）。
fn density(p:vec3f)->f32{
 let drift_p=p+vec3f(f.eye.w*12.,0.,f.eye.w*4.);
 let v=drift_p*vec3f(.000185,.00046,.000185);
 let shape=textureSampleLevel(field,tri,v,0.).r;
 let detail=textureSampleLevel(field,tri,v*4.1+vec3f(.31,.17,.53),0.).r;
 let h_norm=clamp((p.y-FLOOR)/(ROOF-FLOOR),0.,1.);
 // 平直凝结云底 + 饱满蓬松穹顶。
 let h_prof=smoothstep(0.,.15,h_norm)*(1.-smoothstep(.50,1.,h_norm));
 let base_c=shape*h_prof;
 let carved=base_c-(1.-detail)*.28*smoothstep(.30,.76,base_c);
 return smoothstep(.58,.82,carved);
}
fn shadow(p:vec3f,s:vec3f)->f32{
 if(s.y<=.01){return 1.;}
 let at=p+s*((2220.-p.y)/max(.06,s.y));
 let d=density(at)+.62*density(at+s*(260./max(.06,s.y)));
 return exp(-2.9*d*smoothstep(.01,.145,s.y));
}
// V13 体积云：24 步 PC 步进 + 多重散射雪白云顶 + 冷蓝云底 + 地平线平滑融合。
fn atmosphere(base:vec3f,ray:vec3f,limit:f32,s:vec3f,day:f32,warm:f32,haze:vec3f,pix:vec2f)->vec3f{
 let y=select(-1.,1.,ray.y>=0.)*max(.00001,abs(ray.y));
 let t=vec2f(FLOOR-f.eye.y,ROOF-f.eye.y)/y;
 let nearT=max(0.,min(t.x,t.y));
 let farT=min(min(limit,32000.),max(t.x,t.y));
 if(nearT>=farT){return base;}
 let count=select(32,8,f.cfg.x<200.);
 let span=min(farT-nearT,mix(30000.,11000.,smoothstep(1650.,1950.,f.eye.y)*(1.-smoothstep(2650.,2950.,f.eye.y))));
 let bias=smoothstep(1800.,9500.,span)*.82;
 let step=1./f32(count);
 let jitter=fract(52.9829189*fract(dot(pix,vec2f(.06711056,.00583715))));
 let origin=vec3f(f.eye.xz+f.origin.xy*f.cfg.z,f.eye.y).xzy;
 let cos_t=max(dot(ray,s),0.);
 let forward=pow(cos_t,6.)*.55+pow(cos_t,28.)*1.25;
 let shade=mix(vec3f(.015,.026,.058),mix(vec3f(.24,.34,.52),vec3f(.28,.22,.26),warm),day);
 let lit_top=mix(vec3f(.06,.09,.16),mix(vec3f(1.88,1.86,1.80),vec3f(2.25,1.18,.56),warm),day);
 var through=1.;
 var radiance=vec3f(0.);
 for(var j=0;j<count;j++){
  let u=(f32(j)+jitter)*step;
  let ds=span*step*(1.+bias*(2.*u+step-1.));
  let d=nearT+span*mix(u,u*u,bias);
  let p=origin+ray*d;
  let rho=density(p);
  if(rho>.002){
   let occ=density(p+s*220.)+.55*density(p+s*560.);
   // 多重散射双指数近似：保留蓬松雪白亮度，绝不发黑发脏。
   let beer=max(exp(-occ*1.65),.38*exp(-occ*.38));
   let height=clamp((p.y-FLOOR)/(ROOF-FLOOR),0.,1.);
   let illum=clamp(.16+height*.52+beer*.65+.22*forward*beer,0.,1.25);
   let light=mix(shade,lit_top,clamp(illum,0.,1.))+day*forward*beer*(1.-rho*.55)*mix(vec3f(.32,.28,.22),vec3f(.62,.32,.12),warm);
   let grazing=smoothstep(.02,.12,abs(ray.y));
   let dist_fade=smoothstep(6000.,31000.,d);
   let tint=mix(light,haze,dist_fade*.86);
   let opacity=(1.-exp(-rho*ds*.0068))*mix(.38,1.,grazing);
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
 case 10u:{return vec4f(.024,.062,.038,-1);}
 case 30u:{return vec4f(.115,.158,.058,0);}
 case 40u:{return vec4f(.245,.195,.075,0);}
 case 50u:{return vec4f(.145,.112,.092,0);}
 case 60u:{return vec4f(.165,.148,.110,0);}
 case 80u:{return vec4f(.012,.042,.068,1);}
 case 90u:{return vec4f(.075,.088,.036,0);}
 default:{return vec4f(.062,.098,.048,0);}
 }
}
// 只压缩高光，给云边与水面亮斑保留层次。
fn shoulder(rgb:vec3f)->vec3f{
 let peak=max(rgb.r,max(rgb.g,rgb.b));
 let extra=max(0.,peak-.74);
 return rgb*((min(peak,.74)+extra/(1.+extra*3.85))/max(.0001,peak));
}
// V12 半球八面体编码（与 bake_impostor.py 完全一致）。
fn hemi_oct_encode(d:vec3f)->vec2f{
 let dd=vec3f(d.x,max(d.y,0.),d.z);
 let l1=abs(dd.x)+abs(dd.y)+abs(dd.z);
 let oct=dd.xz/max(l1,1e-6);
 return clamp(vec2f(.5*(oct.x+oct.y)+.5,.5*(oct.x-oct.y)+.5),vec2f(0.),vec2f(1.));
}

fn sample_impostor_cell(cell_ij:vec2f,local_uv:vec2f,layer:i32)->mat2x4<f32>{
 let uv=(cell_ij+clamp(local_uv,vec2f(.01),vec2f(.99)))/8.;
 let a=textureSampleLevel(impostor_albedo,clamp_samp,uv,layer,0.);
 let n=textureSampleLevel(impostor_normal,clamp_samp,uv,layer,0.);
 return mat2x4<f32>(a,n);
}

fn sample_octahedral_impostor(v_local:vec3f,local_uv:vec2f,layer:i32,near_blend:bool)->mat2x4<f32>{
 let oct_uv=hemi_oct_encode(v_local)*7.;
 let f0=floor(oct_uv);
 let fr=oct_uv-f0;
 if(!near_blend){
  let c=clamp(round(oct_uv),vec2f(0.),vec2f(7.));
  return sample_impostor_cell(c,local_uv,layer);
 }
 // Ryan Brucks 三视角重心插值：近中景绕树旋转或俯冲零跳变。
 let upper=fr.x>=fr.y;
 let c0=clamp(f0,vec2f(0.),vec2f(7.));
 let c1=clamp(f0+vec2f(1.,1.),vec2f(0.),vec2f(7.));
 let c2=clamp(f0+select(vec2f(0.,1.),vec2f(1.,0.),upper),vec2f(0.),vec2f(7.));
 let w1=select(fr.x,fr.y,upper);
 let w2=abs(fr.x-fr.y);
 let w0=max(0.,1.-w1-w2);
 let s0=sample_impostor_cell(c0,local_uv,layer);
 let s1=sample_impostor_cell(c1,local_uv,layer);
 let s2=sample_impostor_cell(c2,local_uv,layer);
 let alb=s0[0]*w0+s1[0]*w1+s2[0]*w2;
 let nrm=s0[1]*w0+s1[1]*w1+s2[1]*w2;
 return mat2x4<f32>(alb,nrm);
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
 let beta_r=vec3f(.0052,.0138,.0365)*r_scale;
 let beta_m=vec3f(.0022,.0025,.0030)*m_scale;
 let beta_o=vec3f(.00065,.00188,.000085)*o_scale;
 let tau_v=(beta_r+beta_m*1.05+beta_o)*min(air_v,28.);
 let tau_s=(beta_r+beta_m*1.05+beta_o)*min(air_s,24.);
 let trans_v=exp(-tau_v);
 let trans_s=exp(-tau_s);
 let cos_t=clamp(dot(ray,s),-1.,1.);
 let phase_r=.059683*(1.+cos_t*cos_t);
 let g=.78;
 let phase_m=.079577*(1.-g*g)/pow(max(.001,1.+g*g-2.*g*cos_t),1.5);
 // 通透北欧钴蓝天穹 + 亮青白地平线光带。
 let scatter=(beta_r*phase_r+beta_m*phase_m)*trans_s*(1.-trans_v)/max(beta_r+beta_m,vec3f(.0001));
 let zenith_azure=mix(vec3f(.07,.24,.62),vec3f(.26,.18,.16),warm)*smoothstep(.05,.65,elev)*day*r_scale*.55;
 let horiz_glow=mix(vec3f(.38,.56,.78),vec3f(.68,.36,.16),warm)*exp(-elev*6.5)*day*.58;
 let night_sky=mix(vec3f(.008,.015,.034),vec3f(.003,.007,.020),1.-exp(-elev*4.2));
 var col=mix(night_sky,scatter*4.25+zenith_azure+horiz_glow,day);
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
 let warm=(1.-smoothstep(.02,.32,sun.y))*smoothstep(-.18,-.02,sun.y);
 let mu=max(dot(ray,sun),0.);
 let glow=pow(mu,7.);
 // 直接从物理大气散射采样地平线颜色作为空气透视目标色，消除水天交界色差与发白雾感。
 let h_ray=normalize(vec3f(ray.x,max(ray.y,.035),ray.z));
 let haze=physical_sky(h_ray,sun,f.eye.y,day,0.,warm)+vec3f(.16,.09,.035)*glow*direct+vec3f(.28,.11,.028)*glow*warm;
 let ambient=mix(vec3f(.16,.24,.435),vec3f(1.),day);
 let drift=vec2f(f.eye.w*6.,0.);
 let normal=normalize(cross(dpdy(i.rel),dpdx(i.rel)));
 let footprint=max(length(dpdx(i.rel)),length(dpdy(i.rel)));
 if(i.sky>1.5){
  let local_uv=i.tree.xy;
  let yaw_t=i.tree.z;
  let layer=i32(i.tree.w+.5);
  let v_world=normalize(i.tdir.xyz);
  let dist_xz=i.tdir.w;
  // 将视线旋入每棵树自身的随机偏航空间，采样八面体图集。
  let cy=cos(yaw_t);
  let sy=sin(yaw_t);
  let v_local=vec3f(cy*v_world.x+sy*v_world.z,v_world.y,-sy*v_world.x+cy*v_world.z);
  let near_blend=(dist_xz<240.)&&(f.cfg.x>=200.);
  let samp=sample_octahedral_impostor(v_local,local_uv,layer,near_blend);
  let alb_a=samp[0];
  if(alb_a.a<.42){discard;}
  let nrm_t=samp[1];
  let n_loc=normalize(nrm_t.xyz*2.-1.);
  // 将烘焙法线旋回世界空间做真实太阳方向 PBR 光照。
  let n_world=normalize(vec3f(cy*n_loc.x-sy*n_loc.z,n_loc.y,sy*n_loc.x+cy*n_loc.z));
  let transl=nrm_t.a;
  let pos=i.rel+f.eye.xyz+vec3f(f.origin.x,0.,f.origin.y)*f.cfg.z;
  let tlight=terrainLight(pos.xz,sun);
  let vis=shadow(pos,sun)*tlight.x*direct;
  let ndl=max(dot(n_world,sun),0.);
  let wrap_ndl=clamp((dot(n_world,sun)+.18)/1.18,0.,1.);
  let sky_hemi=.22+.78*max(n_world.y,0.);
  let sky_amb=ambient*mix(vec3f(.04,.07,.14),vec3f(.24,.34,.52),sky_hemi)*(1.-tlight.y*.70);
  let sun_tint=mix(vec3f(1.95,1.80,1.52),vec3f(2.55,1.24,.48),warm);
  // 压深冷杉墨绿底色，拉出真实北欧森林向阳尖顶 vs 深黑树隙反差。
  let rich_alb=alb_a.rgb*select(vec3f(.62,.78,.58),vec3f(.86,.90,.74),layer==1);
  let sss=pow(clamp(dot(ray,sun),0.,1.),4.)*transl*vis*mix(vec3f(.16,.26,.05),vec3f(.46,.22,.04),warm);
  let bounce=indirect(pos.xz).rgb*f.cfg.y*day*.18*(1.-max(n_world.y,0.)*.5);
  var c=rich_alb*(sky_amb+sun_tint*wrap_ndl*vis)+sun_tint*pow(ndl,5.)*.05*vis*rich_alb+sss+bounce;
  // 透亮北欧空气透视（克制近景雾，保留远景深蓝层次）。
  let dist=length(i.rel);
  let t_air=1.-exp(-dist*mix(.000042,.000024,smoothstep(2000.,7000.,f.eye.y)));
  let t_mist=exp(-max(0.,i.rel.y+f.eye.y-60.)*.011)*smoothstep(650.,5200.,dist);
  c=mix(c,haze,clamp(t_air+(1.-t_air)*t_mist*.08,0.,1.));
  return vec4f(c,1.);
 }
 if(i.sky>.5){
  let col=physical_sky(ray,sun,f.eye.y,day,direct,warm);
  return vec4f(atmosphere(col,ray,26000.,sun,day,warm,haze,i.pos.xy),1.);
 }
 let local=i.rel.xz+f.eye.xz;
 let world=local+f.origin.xy*f.cfg.z;
 let b1=(vec2f(noise(world*.048),noise(world*.056+43.))-.5)*.62;
 let b2=(vec2f(noise(world*.165+11.3),noise(world*.185+71.7))-.5)*.28;
 let b3=(vec2f(noise(world*.46+29.1),noise(world*.49+97.4))-.5)*.11*(1.-smoothstep(4.,28.,footprint));
 let border=b1+b2+b3;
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
 // V12.2 逐像素高精度 DEM 差分法线 + 林墙边缘法线 + 树冠微起伏法线（替代粗糙三角面法线）。
 let eps_h=clamp(footprint*1.2,24.,140.);
 let h_l=ground(local-vec2f(eps_h,0.));
 let h_r=ground(local+vec2f(eps_h,0.));
 let h_d=ground(local-vec2f(0.,eps_h));
 let h_u=ground(local+vec2f(0.,eps_h));
 // 叠加林冠边缘的 19 米垂直林墙梯度，让湖岸与林缘在 1.2km-6km 也有清晰向阳/背阴立体棱线。
 let c_eps=clamp(footprint*.8,12.,60.);
 let c_l=canopy_height(local-vec2f(c_eps,0.));
 let c_r=canopy_height(local+vec2f(c_eps,0.));
 let c_d=canopy_height(local-vec2f(0.,c_eps));
 let c_u=canopy_height(local+vec2f(0.,c_eps));
 let wall_w=smoothstep(450.,1100.,range);
 let dh_x=(h_r-h_l)/(2.*eps_h)*2.1+(c_r-c_l)/(2.*c_eps)*1.35*wall_w;
 let dh_z=(h_u-h_d)/(2.*eps_h)*2.1+(c_u-c_d)/(2.*c_eps)*1.35*wall_w;
 // 森林微冠层法线扰动（在 300m-6km 全高度赋予森林颗粒立体感而非纯色贴图）。
 let crown_gx=(noise((world+vec2f(4.5,0.))*.095)-noise((world-vec2f(4.5,0.))*.095))*forest*.68;
 let crown_gz=(noise((world+vec2f(0.,4.5))*.095)-noise((world-vec2f(0.,4.5))*.095))*forest*.68;
 let n=normalize(vec3f(-(dh_x+crown_gx),1.,-(dh_z+crown_gz)));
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
 let diffuse=clamp(.22+max(dot(n,sun),0.)*1.48,.16,1.55);
 let tint=mix(vec3f(1.80,1.65,1.40),vec3f(2.40,1.18,.46),warm);
 // 林分色差与背光侧暗部随地理坐标固定（线性空间克制增益）。
 let stand=noise(world*.0019)*.63+noise(world*.007)*.37;
 let relief=canopy-noise((world+sun.xz*13.)*.024);
 let mottling=(canopy-.5)*.36+detail*.40+(noise(world*.003)-.5)*.32;
 // V13 针叶微尖顶视差 + 深黑树隙遮蔽（AO）：让中远景每座森林岛屿都呈现真实尖顶冷杉颗粒感。
 let spire_a=noise(world*.165);
 let spire_b=noise(world*.39+19.4);
 let spire=pow(spire_a,1.5)*.68+spire_b*.32;
 let spire_sun=pow(noise((world+sun.xz*5.5)*.165),1.5)*.68+noise((world+sun.xz*5.5)*.39+19.4)*.32;
 let spire_lit=smoothstep(-.18,.28,spire-spire_sun);
 let forest_ao=mix(1.,mix(.30,1.22,spire),forest*(1.-smoothstep(6000.,16000.,range)));
 var col=land.rgb*(vec3f(.12,.19,.34)*fill+tint*light*diffuse*.92)*(1.+mottling)*forest_ao;
 col+=forest*(vec3f(.026,.042,.010)*(stand-.46)*ambient+vec3f(.045,.072,.022)*spire_lit*light*(1.-smoothstep(20.,110.,footprint)));
 col+=forest*vec3f(.036,.048,.014)*max(0.,detail+canopy-.42)*light;
 // 从水面出发，沿受风扰动的反射方向采样同一片云。
 var water=vec3f(.082,.138,.155)*ambient;
 if(lake>0. || range>10500.){
  // V13 湖面真实岸线森林镜像倒影 + 近岸避风镜面分区：把岛屿和树墙真正“钉”进湖水里。
  let r_xz=normalize(vec2f(ray.x,ray.z)+vec2f(1e-5));
  var shore_hit=0.;
  var hit_dist=260.;
  if(range<12000.){
   let steps=array<f32,6>(14.,32.,62.,110.,185.,280.);
   let r_slope=max(abs(ray.y),.04);
   for(var s_i=0;s_i<6;s_i++){
    let sd=steps[s_i];
    let sp=local+r_xz*sd;
    let sh=ground(sp)+canopy_height(sp);
    let ray_h=surface.y+r_slope*sd;
    if(sh>ray_h){
     shore_hit=max(shore_hit,clamp((sh-ray_h)/14.,0.,1.)*(1.-sd/320.));
     hit_dist=min(hit_dist,sd);
    }
   }
  }
  // 近岸避风水面波纹减弱 70%，呈现玻璃般清晰倒影；湖心开阔水域保持真实风浪。
  let calm=smoothstep(220.,24.,hit_dist);
  let wave_amp=mix(1.,.28,calm);
  let rip=noise(world*vec2f(.047,.255)+drift*.04)-.5;
  let cap=noise(world*vec2f(.29,.19)-drift*.085)-.5;
  let swell=noise(world*vec2f(.018,.053)-drift*.015)-.5;
  let micro=(1.-smoothstep(1.5,42.,footprint))*wave_amp;
  let wave=normalize(vec3f((swell*.048+cap*.024)*micro,1.,(rip*.054+swell*.028+cap*.020)*micro));
  let refl=reflect(ray,wave);
  let rise=max(.03,refl.y);
  // 用宏观柔和法线做云层倒影采样，消除微小波纹跨越云边时造成的锯齿硬斑。
  let wave_soft=normalize(mix(vec3f(0.,1.,0.),wave,.15));
  let refl_c=reflect(ray,wave_soft);
  let rise_c=max(.04,refl_c.y);
  let dist_c=clamp((2210.-surface.y)/rise_c,0.,24000.);
  let sp0=surface+refl_c*dist_c;
  let fog=(density(sp0)+density(sp0+vec3f(420.,0.,260.))+density(sp0+vec3f(-360.,0.,-310.)))*.3333;
  // 湖面柔和反射钴蓝天空 + 漫散雪白云影（保留北欧深钴水色，绝不出现硬切灰斑）。
  let sky=physical_sky(normalize(vec3f(refl.x,rise,refl.z)),sun,f.eye.y,day,0.,warm);
  let cloud_ref=mix(vec3f(.22,.34,.54),mix(vec3f(1.08,1.10,1.12),vec3f(1.42,.82,.42),warm),smoothstep(.08,.75,fog))*ambient;
  var mirror=mix(sky,cloud_ref,smoothstep(.04,.72,fog)*smoothstep(.05,.32,rise_c)*.50);
  // 叠加密实深墨绿岸线森林与丘陵的水面镜像倒影。
  let refl_forest=vec3f(.010,.032,.018)*(vec3f(.16,.24,.38)*ambient+tint*direct*.36);
  mirror=mix(mirror,refl_forest,clamp(shore_hit*.90,0.,.90));
  let ndv=clamp(-dot(ray,wave),0.,1.);
  let fresnel=.025+.975*pow(1.-ndv,4.8);
  // GGX 微表面太阳碎金高光（HDR 输出交由物理 Bloom）。
  let half_v=normalize(sun-ray);
  let ndh=max(dot(wave,half_v),0.);
  let a1=.042; let a2=.15;
  let d1=(a1*a1)/(3.14159*pow(ndh*ndh*(a1*a1-1.)+1.,2.));
  let d2=(a2*a2)/(3.14159*pow(ndh*ndh*(a2*a2-1.)+1.,2.));
  let glitter=(min(d1,20.)*.28+d2*.22)*direct*cloudLight*light*(1.-shore_hit*.85);
  let deep_water=mix(vec3f(.005,.028,.066),vec3f(.008,.018,.040),warm)*ambient;
  let water_refl=mix(deep_water,mirror*.88,clamp(fresnel*.82+.08,0.,1.));
  // 岸线附近叠加柔和森林暗影倒映，让岛屿与湖面无缝咬合。
  let shore_ao=1.-smoothstep(85.,8.,hit_dist)*.45;
  water=water_refl*(.74+.26*cloudLight)*(1.-shade*.55)*shore_ao;
  water+=glitter*mix(vec3f(1.65,1.52,1.25),vec3f(2.65,1.28,.46),warm)+day*rip*.012*micro;
 }
 // 漫反射在暗面更易辨认，水面保留镜面反射。
 let lift=bounce.rgb*day*f.cfg.y*(.34-.18*light);
 col+=lift;
 // 只在分类交界处模拟湿岸和浅水，远处恢复覆盖率。
 let near=1.-smoothstep(4.,32.,footprint);
 let wet=lake+detail*.16;
 let bank=smoothstep(.03,.4,wet)*(1.-smoothstep(.42,.58,wet))*near;
 let shallow=smoothstep(.4,.63,wet)*(1.-smoothstep(.64,.97,wet))*near;
 // V12.1 按需采样四层无缝北欧 PBR 地表（跳过零权重层以节省集显带宽）+ 强化微观法线立体感。
 if(near>.005 && lake<.98){
  let puv=world*.062;
  let rock_w=smoothstep(.12,.38,1.-normal.y);
  let w_shore=bank*.92;
  let w_rock=rock_w*(1.-w_shore);
  let w_for=forest*(1.-w_shore)*(1.-w_rock);
  let w_mead=max(0.,1.-w_shore-w_rock-w_for);
  var a0=vec4f(0.); var n0=vec4f(.5,.5,1.,0.);
  var a1=vec4f(0.); var n1=vec4f(.5,.5,1.,0.);
  var a2=vec4f(0.); var n2=vec4f(.5,.5,1.,0.);
  var a3=vec4f(0.); var n3=vec4f(.5,.5,1.,0.);
  if(w_for>.01){a0=textureSampleLevel(ground_albedo,tri,puv,0,0.);n0=textureSampleLevel(ground_normal,tri,puv,0,0.);}
  if(w_shore>.01){a1=textureSampleLevel(ground_albedo,tri,puv*1.35,1,0.);n1=textureSampleLevel(ground_normal,tri,puv*1.35,1,0.);}
  if(w_mead>.01){a2=textureSampleLevel(ground_albedo,tri,puv,2,0.);n2=textureSampleLevel(ground_normal,tri,puv,2,0.);}
  if(w_rock>.01){a3=textureSampleLevel(ground_albedo,tri,puv*.72,3,0.);n3=textureSampleLevel(ground_normal,tri,puv*.72,3,0.);}
  // 高度差权重（Height-based splatting）让砾石/岩块自然压过苔藓草甸。
  let h0=n0.a*w_for; let h1=n1.a*w_shore*1.25; let h2=n2.a*w_mead; let h3=n3.a*w_rock*1.3;
  let hmax=max(max(h0,h1),max(h2,h3))-.18;
  let b0=max(0.,h0-hmax); let b1=max(0.,h1-hmax); let b2=max(0.,h2-hmax); let b3=max(0.,h3-hmax);
  let bsum=max(b0+b1+b2+b3,1e-4);
  let macro_v=noise(world*.014)*.55+noise(world*.041+17.3)*.45;
  let macro_tint=mix(vec3f(.76,.82,.72),vec3f(1.24,1.16,.92),macro_v);
  let pbr_alb=((a0.rgb*b0+a1.rgb*b1+a2.rgb*b2+a3.rgb*b3)/bsum)*macro_tint;
  let pbr_rough=(a0.a*b0+a1.a*b1+a2.a*b2+a3.a*b3)/bsum;
  let t_n=((n0.xyz*b0+n1.xyz*b1+n2.xyz*b2+n3.xyz*b3)/bsum)*2.-1.;
  let detail_n=normalize(vec3f(normal.x+t_n.x*.85*near,normal.y,normal.z+t_n.y*.85*near));
  let pbr_ndl=max(dot(detail_n,sun),0.);
  let pbr_half=normalize(sun-ray);
  let pbr_ndh=max(dot(detail_n,pbr_half),0.);
  let r2=max(pbr_rough*pbr_rough,.02);
  let ggx_d=(r2*r2)/(3.14159*pow(pbr_ndh*pbr_ndh*(r2*r2-1.)+1.,2.));
  let pbr_spec=min(ggx_d,14.)*.18*(1.-pbr_rough*.72)*direct*light;
  let pbr_lit=pbr_alb*(vec3f(.18,.25,.38)*fill+tint*light*pbr_ndl*1.12)+pbr_spec*tint+lift*.5;
  col=mix(col,pbr_lit,near*.92*(1.-lake));
 }
 col=mix(col,water+vec3f(.008,.038,.024)*shallow*day,mix(lake,smoothstep(.37,.59,wet),near));
 if(range>10500.){
  let coarse=overview(world);
  let farLand=vec3f(.115,.142,.058)*(1.-coarse.b-coarse.a)+vec3f(.024,.062,.038)*coarse.b;
  let farColor=farLand*(vec3f(.16,.23,.36)*fill+tint*light*diffuse*.86)+lift*(1.-coarse.a)*.5+water*coarse.a;
  col=mix(col,farColor,smoothstep(10500.,14900.,range));
 }
 // V12.2 真实三维斜距大气积分（随海拔 300m -> 1.2km -> 6km -> 10km 呈现真实对流层蓝移与分层空气透视）。
 let dist3=length(i.rel);
 let h_mid=max(0.,.5*(f.eye.y+max(0.,surface.y)));
 let atm_density=exp(-h_mid/7800.0);
 // 水平近中景保持通透；海拔越高，穿透整个对流层的蓝白瑞利散射面纱越自然（还原客机舷窗看地球的通透冷蓝感）。
 let air_slant=1.-exp(-dist3*.000038*atm_density);
 let alt_veil=smoothstep(1800.,9500.,f.eye.y)*smoothstep(2500.,16000.,dist3)*.26*day;
 let rayleigh_tint=mix(haze,mix(vec3f(.24,.39,.62),vec3f(.52,.36,.26),warm),smoothstep(1800.,8000.,f.eye.y)*.42);
 let edge=max(abs(world.x),abs(world.y));
 let rim=max(smoothstep(24500.,35000.,range),smoothstep(39900.,45200.,edge));
 let mist=exp(-max(0.,surface.y-76.)*.014)*smoothstep(900.,6200.,range)*(1.-smoothstep(2200.,5500.,f.eye.y));
 let total_air=clamp(air_slant+alt_veil+(1.-air_slant)*mist*.09,0.,.92);
 col=mix(mix(col,rayleigh_tint,total_air),haze,rim);
 return vec4f(atmosphere(col,ray,length(i.rel),sun,day,warm,haze,i.pos.xy),1.);
}
