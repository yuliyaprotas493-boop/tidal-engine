override SRGB_ATTACHMENT:bool=false;
struct Frame { eye:vec4f, dimensions:vec4f, optics:vec4f, classes:vec4f, sun:vec4f, clipFromCamera:mat4x4f, placement:vec4f, wx:vec4f, wx2:vec4f, drawArea:vec4f, skyMoment:vec4f, beam:vec4f };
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
 let ids=mix(mix(coverWeights(hc),coverWeights(hc+vec2i(1,0)),hf.x),mix(coverWeights(hc+vec2i(0,1)),coverWeights(hc+vec2i(1)),hf.x),hf.y);
 let px=v.uv*vec2f(textureDimensions(shore))-.5;let c=vec2i(floor(px));let t=fract(px);
 let shoreM=mix(mix(shoreAt(c),shoreAt(c+vec2i(1,0)),t.x),mix(shoreAt(c+vec2i(0,1)),shoreAt(c+vec2i(1)),t.x),t.y);
 let aa=clamp(fwidth(shoreM)*.55,.60,5.);let water=smoothstep(-aa,aa,shoreM);
 let n=normalize(cross(dpdx(v.world),dpdy(v.world)));let nu=select(n,-n,n.y<0.);
 let eyeDir=normalize(f.eye.xyz-v.world);
 let dist=length(f.eye.xyz-v.world);let flow=normalize(vec2f(.7,.3)+.18*f.placement.zw);let orth=vec2f(-flow.y,flow.x);
 let ax=vec2f(dot(v.world.xz,flow),dot(v.world.xz,orth));
 let phase=vec2f(dot(ax,vec2f(4.2,1.1)),dot(ax,vec2f(1.4,-6.8)))+f.placement.zw*7.;
 let sig=cos(phase)*(1.-smoothstep(vec2f(.65),vec2f(2.9),fwidth(phase)));
 let tangent=.042*sig.x*vec2f(.967,.253)+.026*sig.y*vec2f(.202,-.979);
 let slopes=(flow*tangent.x+orth*tangent.y)*(1.-smoothstep(200.,400.,dist));
 let normal=normalize(vec3f(slopes.x,1.,slopes.y));let reflected=reflect(-eyeDir,normal);
 let fres=.0204+.9796*pow(1.-clamp(dot(eyeDir,normal),0.,1.),5.);
 let irradiance=mix(vec3f(.146,.218,.32),vec3f(1.03,.99,.93),f.wx2.y)+f.wx2.z*vec3f(.25,.092,.054);
 // Two paths: the water body receives environmental illumination; the surface
 // still reflects the existing directional sky LUT. Do not relight that reflection.
 let cloud=smoothstep(.37,.90,f.wx.x)*(.89+.11*clamp(f.wx.z/4.8,0.,1.));
 let direct=1.-.88*cloud*(1.-smoothstep(f.wx2.x-.08,f.wx2.x+.15,v.world.y*.001));
 let light=.52+.51*max(0.,dot(nu,normalize(f.sun.xyz)))*direct;
 let waterCol=mix(mix(vec3f(.006,.021,.034),vec3f(.024,.084,.072),1.-smoothstep(0.,15.,shoreM))*light*irradiance,dome(reflected,max(0.,reflected.y)),fres);
 // Matching existing visual material scales, evaluated in the original geographic ground-km frame.
 let p=f.placement.xy+(v.uv*f.dimensions.xy-f.eye.xz)*vec2f((.078/18.)*1120.,(.040/9.)*1000.)/f.dimensions.xy;
 let footprint=length(fwidth(p));let coarse=noise(p*.91);let fine=mix(.5,noise(p*32.),1.-smoothstep(.008,.09,footprint));
 let bend=vec2f(noise(p*4.),noise(p*6.+vec2f(7.)))-.5;let drift=vec2f(noise(p*.22),noise(p*.29+vec2f(37.)))-.5;
 let fp=p+.48*drift;let field=vec2f(dot(fp,vec2f(.065,-.018)),dot(fp,vec2f(.018,.065)));
 let soil=textureSampleBias(atlas,samp,field+.00084*bend,.52).r;
 let fineMat=textureSample(atlas,samp,p*.31+drift*.05).g;let grove=textureSample(atlas,samp,p*.116).g;
 let rows=.5+.5*cos(160.*p.x+48.*p.y+11.*drift.x);
 let fieldColor=mix(vec3f(.038,.069,.055),vec3f(.37,.265,.159),soil*soil)*(.73+.38*fineMat+.14*coarse+.082*rows*(1.-smoothstep(.008,.029,footprint))*smoothstep(.32,.61,soil));
 let leaf=clamp(.7*fineMat+.43*grove+.18*coarse-.16,0.,1.);var canopy=mix(vec3f(.012,.022,.029),vec3f(.127,.174,.135),leaf*leaf);
 let neighbour=textureSample(atlas,samp,(p+.036*f.sun.xz)*.116).g;let deciduous=smoothstep(.4,.77,.57*coarse+.43*grove);
 canopy=mix(canopy,vec3f(.166,.104,.043)*(.45+leaf),deciduous*.56)*clamp(.91+1.7*(grove-neighbour),.42,1.38);
 var ground=mix(vec3f(.133,.152,.094),fieldColor,smoothstep(.1,.87,ids.y));ground=mix(ground,canopy,smoothstep(.13,.91,ids.x));
 ground=mix(ground,vec3f(.22,.184,.154)*(.6+fine),ids.z);
 let diffuse=clamp(dot(nu,normalize(f.sun.xyz))-f.sun.y,-.16,.16);
 let bog=mix(vec3f(.073,.072,.030),vec3f(.170,.132,.060),.55*grove+.45*fineMat)*(.80+.25*coarse+.13*fineMat);
 // ESA wetland is an albedo, not an emissive surface. It receives the same
 // day/night, wetness and terrain-normal lighting as its neighbouring dry soil.
 let mat=mix(ground*(.67+.46*coarse+.24*fine),bog,ids.w)*irradiance*(1.+diffuse*2.)*(1.-.17*f.wx.y*f.wx.w);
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
 // Reconstruct a direction from the same clip transform as the ground, trees and bird.
 // Rows 0–1 include projection scale; homogeneous W is the forward direction.
 let m=f.clipFromCamera;
 let right=vec3f(m[0].x,m[1].x,m[2].x);
 let up=vec3f(m[0].y,m[1].y,m[2].y);
 let forward=vec3f(m[0].w,m[1].w,m[2].w);
 let d=forward+right*(t.x/dot(right,right))+up*(t.y/dot(up,up));
 var o:SkyVertex;o.pos=vec4f(t,1.,1.);
 o.ray=vec3f(d.x*f.dimensions.z-d.z*f.eye.w,d.y,-d.x*f.eye.w-d.z*f.dimensions.z);return o;
}
@fragment fn sky_fs(v:SkyVertex)->@location(0) vec4f{return vec4f(srgb(sky_at(normalize(v.ray))),1.);}
fn shoreAt(px:vec2i)->f32{
 let q=clamp(px,vec2i(0),vec2i(textureDimensions(shore))-vec2i(1));
 return (f32(textureLoad(shore,q,0).r)/255.-.5)*32.;
}
@group(0) @binding(8) var worldGrain:texture_2d<f32>;
fn noise(p:vec2f)->f32{return textureSample(worldGrain,samp,(p+.5)/512.).r;}
fn coverWeights(px:vec2i)->vec4f{let q=clamp(px,vec2i(0),vec2i(textureDimensions(habitat))-vec2i(1));let id=textureLoad(habitat,q,0).r;return vec4f(f32(id==10u),f32(id==40u),f32(id==50u),f32(id==90u));}
fn classColour(px:vec2i)->vec3f{
 let q=clamp(px,vec2i(0),vec2i(textureDimensions(habitat))-vec2i(1));return tint(textureLoad(habitat,q,0).r);
}

@group(0) @binding(7) var crownAtlas:texture_2d<f32>;
struct Stem { @location(0) rootH:vec4f,@location(1) shape:vec4f,@location(2) sectors:vec4f };
struct Crown { @builtin(position) pos:vec4f,@location(0) uv:vec2f,@location(1) optical:vec4f,@location(2) toEye:vec3f };
@vertex fn crown_vs(@builtin(vertex_index) v:u32,s:Stem)->Crown{
 let d=s.rootH.xyz-f.eye.xyz;

 if(s.shape.y<0.){
  let corner=vec2f(f32(v==1u||v==4u||v==5u),f32(v==2u||v==3u||v==5u));
  let bx=vec2f(cos(s.shape.w),sin(s.shape.w));let bz=vec2f(-bx.y,bx.x);let eye=-d.xz;
  let ray=abs(vec3f(dot(eye,bx),-d.y-.46*s.rootH.w,dot(eye,bz)));
  var axis=select(2u,0u,ray.x>ray.z);if(ray.y>max(ray.x,ray.z)){axis=1u;}
  let tile=u32(s.shape.z)*15u+axis*5u+4u;let hull=textureLoad(crownAtlas,vec2i(i32(tile),833),0);
  let uv=mix(hull.xy,hull.zw,corner);
  var cube=vec3f(uv.x,uv.y,.5);if(axis==0u){cube=vec3f(.5,uv.y,uv.x);}else if(axis==1u){cube=vec3f(uv.x,.5,uv.y);}
  let rel=(bx*(cube.x-.5)+bz*(cube.z-.5))*s.shape.x;let en=d.xz+rel;let p=vec3f(en.x*f.dimensions.z-en.y*f.eye.w,d.y-1.+s.rootH.w*cube.y,-en.x*f.eye.w-en.y*f.dimensions.z);
  let clip=f.clipFromCamera*vec4f(p,1.);var o:Crown;o.pos=vec4f(clip.xy,(clip.z+clip.w)*.5,clip.w);
  o.uv=(vec2f(f32(tile%12u),9.-f32(tile/12u))*64.+uv*63.+vec2f(.5,192.5))/vec2f(768.,834.);
  let rootSun=normalize(f.sun.xz+vec2f(.00001));let plane=select(select(dot(bx,rootSun),dot(bz,rootSun),axis==0u),.7071*(dot(bx,rootSun)+dot(bz,rootSun)),axis==1u);
  o.optical=vec4f(-1.,0.,(.65+.42*cube.y)*clamp(.95+.32*dot(rel/max(1.,s.shape.x),rootSun),.74,1.17),plane*f.wx2.y);
  o.toEye=d;return o;
 }
 let hs=s.shape.x*.1;let vs=s.rootH.w/52.;
 let ctr=vec3f(d.x*f.dimensions.z-d.z*f.eye.w,d.y+26.*vs,-d.x*f.eye.w-d.z*f.dimensions.z);
 let sight=normalize(-ctr);let xy=max(.00001,length(sight.xz));
 var side=vec3f(1.,0.,0.);if(xy>.0001){side=vec3f(sight.z,0.,-sight.x)/xy;}
 let up=normalize(cross(sight,side));let slope=atan2(max(.00001,sight.y*hs),max(.00001,xy*vs));
 let viewID=u32(clamp(floor(slope*(6./3.141593)+.5),0.,3.));
 let idx=(u32(s.shape.y)*2u+u32(s.shape.z>=.5))*4u+viewID;
 let bb=textureLoad(crownAtlas,vec2i(i32(120u+idx),833),0);
 let corner=vec2f(f32(v==1u||v==4u||v==5u),f32(v==2u||v==3u||v==5u));
 let uv=mix(bb.xy,bb.zw,corner);let sy=length(vec2f(xy*vs,sight.y*hs));
 let p=ctr+side*((uv.x-.5)*64.*hs)+up*((uv.y-.5)*64.*sy);let c=f.clipFromCamera*vec4f(p,1.);var o:Crown;
 o.pos=vec4f(c.xy,(c.z+c.w)*.5,c.w);if(f.drawArea.z>0.5 && length(ctr)<=29.){o.pos=vec4f(2.,2.,2.,1.);}
 o.uv=(vec2f(f32(idx%12u),1.-f32(idx/12u))*64.+uv*63.+vec2f(.5,64.5))/vec2f(768.,834.);
 let lightTheta=atan2(f.sun.x,f.sun.z)-s.shape.w;let lt=vec2f(sin(lightTheta),cos(lightTheta));
 let expN=max(vec4f(lt,-lt),vec4f(0.));let branchMask=clamp(dot(expN*expN,s.sectors)*1.5707963+.37*(.60-uv.y),0.,1.5);
 let sunI=mix(.57,1.,smoothstep(-.18,.16,asin(clamp(f.sun.y,-1.,1.))-branchMask));
 let diffuse=1.-.28*dot(s.sectors,vec4f(.25))*(1.-uv.y);
 o.optical=vec4f(s.shape.y,s.shape.z,(.56+.51*uv.y)*diffuse*sunI,lt.x);
 o.toEye=d;return o;
}
@fragment fn crown_fs(c:Crown)->@location(0) vec4f{
 let x=textureSample(crownAtlas,samp,c.uv);if(x.a<.39){discard;}let m=x.rgb/max(x.a,.39);
 let pine=vec3f(.047,.065,.037);let spruce=vec3f(.029,.049,.035);
 let birch=mix(vec3f(.069,.101,.047),vec3f(.127,.106,.050),smoothstep(.13,.84,c.optical.y));
 var pigment=select(select(spruce,pine,c.optical.x>.5),birch,c.optical.x>1.5);
 if(c.optical.x<0.){let warm=clamp(m.b,0.,1.);if(warm<.16){pigment=mix(spruce,pine,warm/.16);}else if(warm<.45){pigment=mix(pine,vec3f(.069,.101,.047),(warm-.16)/.29);}else{pigment=mix(vec3f(.069,.101,.047),vec3f(.127,.106,.050),(warm-.45)/.55);}}
 let front=clamp((2.*m.g-1.)*c.optical.w,-.55,.55);
 let lit=pigment*(.29+1.28*pow(clamp(m.r,0.,1.),1.85))*c.optical.z*(1.+.68*front);
 let daylight=f.wx2.y;let clr=lit*mix(vec3f(.14,.225,.33),vec3f(1.12,1.,.96),daylight);
 let dist=length(c.toEye);let air=dome(normalize(c.toEye),0.);
 let out=mix(clr,air,1.-exp(-dist/17000.));return vec4f(srgb(out),1.);
}

struct WoodVertex{
 @location(0) spruce:vec3f,@location(1) pine:vec3f,@location(2) birch:vec3f,
 @location(3) n0:vec2f,@location(4) n1:vec2f,@location(5) n2:vec2f,@location(6) part:vec4f,
 @location(7) site:vec4f,@location(8) shape:vec4f,@location(9) arc:vec4f,@location(10) slope:vec4f
};
struct Bough{@builtin(position) pos:vec4f,@location(0) uv:vec2f,@location(1) local:vec3f,@location(2) normal:vec3f,@location(3) bot:vec4f};
@vertex fn bough_vs(i:WoodVertex)->Bough{
 let sp=i.shape.y;var q=select(select(i.spruce,i.pine,sp>.5),i.birch,sp>1.5);
 let n=select(select(i.n0,i.n1,sp>.5),i.n2,sp>1.5);var gn=vec3f(n,1.-abs(n.x)-abs(n.y));if(gn.z<0.){gn=vec3f((1.-abs(n.yx))*select(vec2f(-1.),vec2f(1.),n>=vec2f(0.)),gn.z);}
 let cs=cos(i.shape.w);let sn=sin(i.shape.w);let en=i.shape.x*vec2f(cs*q.x-sn*q.z,sn*q.x+cs*q.z);
 if(i.part.z< -1.5){q.y=(.30+q.y*i.shape.x+dot(i.slope.xy,en))/i.site.w;}
 let xyz=i.site.xyz+vec3f(en.x,q.y*i.site.w,en.y)-f.eye.xyz;let p=vec3f(xyz.x*f.dimensions.z-xyz.z*f.eye.w,xyz.y,-xyz.x*f.eye.w-xyz.z*f.dimensions.z);
 let c=f.clipFromCamera*vec4f(p,1.);var o:Bough;o.pos=vec4f(c.xy,(c.z+c.w)*.5,c.w);
 var tile=max(0.,i.part.z);
 if(sp>1.5&&i.part.z>=0.) {
  let shoot=length(vec2f(.24*i.shape.x,.064*i.site.w));
  tile=tile-2.*floor(tile*.5)+select(0.,2.,shoot<.98);
 }
 o.uv=(vec2f(sp*4.+tile,0.)*64.+i.part.xy*63.+.5)/vec2f(768.,834.);
 o.local=vec3f(q.x*i.shape.x,q.y*i.site.w,q.z*i.shape.x);o.normal=vec3f(cs*gn.x-sn*gn.z,gn.y*select(5.8*i.shape.x/max(.01,i.site.w),1.,i.part.z< -1.5),sn*gn.x+cs*gn.z);
 let a=f.sun.xz;let dir=normalize(vec2f(cs*a.x+sn*a.y,-sn*a.x+cs*a.y)+vec2f(.0001));let dw=max(vec4f(dir,-dir),vec4f(0.));
 let open=smoothstep(-.17,.23,asin(clamp(f.sun.y,-1.,1.))-dot(dw*dw,i.arc)*1.570796-.44*(.60-q.y));
 o.bot=vec4f(i.part.z,sp,clamp(q.y,0.,1.),(.81+.13*i.shape.z)*mix(.54,1.08,open)*(1.-.34*dot(i.arc,vec4f(.25))*(1.-q.y)));return o;
}
@fragment fn bough_fs(i:Bough)->@location(0) vec4f{
 var tint:vec3f;let b=i.bot;
 if(b.x<0.){let slope=normalize(i.normal);let sunlit=.64+.36*max(0.,dot(slope,normalize(f.sun.xyz)));let bark=textureSampleLevel(atlas,samp,vec2f((i.local.x+i.local.z)*.41,i.local.y*.074),1.).g;
 tint=mix(vec3f(.088,.063,.044),vec3f(.147,.1,.068),smoothstep(.25,1.,b.y));if(b.y>1.5){tint=mix(vec3f(.12,.106,.075),vec3f(.235,.22,.186),.37+.45*b.z);}tint*=sunlit*(.65+.62*bark);
 }else{let x=textureSampleLevel(crownAtlas,samp,i.uv,0.);let cut=select(.32,mix(.24,.32,smoothstep(.15,.62,x.b)),b.y>1.5);if(x.a<cut){discard;}tint=select(select(vec3f(.027,.056,.034),vec3f(.042,.064,.039),b.y>.5),vec3f(.091,.093,.043),b.y>1.5);if(b.y>1.5){tint=mix(vec3f(.069,.046,.033),tint,smoothstep(.16,.83,x.b));}tint*=.47+1.12*x.r;}
 return vec4f(srgb(tint*b.w*(.65+.40*b.z)*mix(vec3f(.13,.20,.29),vec3f(1.05,1.,.94),f.wx2.y)),1.);
}

// Shared 62-joint authored glTF palette. Input is the exact current public subject.
struct BirdPose{model:mat4x4f,bind:mat4x4f,invBind:mat4x4f,joints:array<mat4x4f,62>};
@group(1) @binding(0) var<uniform> birdPoses:array<BirdPose,3>;
struct Plumage{base:vec4f,properties:vec4f};
@group(2) @binding(0) var colourMap:texture_2d<f32>;
@group(2) @binding(1) var normalMap:texture_2d<f32>;
@group(2) @binding(2) var birdSampler:sampler;
@group(2) @binding(3) var<uniform> plumage:Plumage;
struct BirdVertex{@location(0) point:vec3f,@location(1) normal:vec3f,@location(2) uv:vec2f,@location(3) colour:vec4f,@location(4) j:vec4u,@location(5) w:vec4f};
struct FlightSkin{@builtin(position) pos:vec4f,@location(0) p:vec3f,@location(1) n:vec3f,@location(2) uv:vec2f,@location(3) colour:vec4f};
@vertex fn bird_vs(i:BirdVertex,@builtin(instance_index) inst:u32)->FlightSkin{
 let m=birdPoses[inst].invBind*(birdPoses[inst].joints[i.j.x]*i.w.x+birdPoses[inst].joints[i.j.y]*i.w.y+birdPoses[inst].joints[i.j.z]*i.w.z+birdPoses[inst].joints[i.j.w]*i.w.w)*birdPoses[inst].bind;
 let world=birdPoses[inst].model*m*vec4f(i.point,1.);
 let nn=(m*vec4f(i.normal,0.)).xyz;let a=birdPoses[inst].model[0].xyz;let b=birdPoses[inst].model[1].xyz;let c=birdPoses[inst].model[2].xyz;
 var o:FlightSkin;let clip=f.clipFromCamera*world;o.pos=vec4f(clip.xy,.5*(clip.z+clip.w),clip.w);o.p=world.xyz;o.n=mat3x3f(cross(b,c),cross(c,a),cross(a,b))*nn*sign(dot(a,cross(b,c)));o.uv=i.uv;o.colour=i.colour;return o;
}

// AgX relative display transform from Three r173 under its MIT licence, as used in the actual game.
// Ground/sky have their own calibrated display transform; do not apply this twice to those layers.
fn birdAgX(rgb:vec3f)->vec3f{
 let into=mat3x3f(vec3f( 0.856627153315983, 0.137318972929847, 0.11189821299995 ),
  vec3f( 0.0951212405381588, 0.761241990602591, 0.0767994186031903 ),
  vec3f( 0.0482516061458583, 0.101439036467562, 0.811302368396859 ))*mat3x3f(vec3f( 0.6274, 0.0691, 0.0164 ),
 vec3f( 0.3293, 0.9195, 0.0880 ),
 vec3f( 0.0433, 0.0113, 0.8956 ));let outof=mat3x3f(vec3f( 1.6605, -0.1246, -0.0182 ),
 vec3f( -0.5876, 1.1329, -0.1006 ),
 vec3f( -0.0728, -0.0083, 1.1187 ));
 var x=clamp((log2(max(into*rgb,vec3f(1e-10)))+12.47393)/16.499999,vec3f(0.),vec3f(1.));let xx=x*x;let xxxx=xx*xx;
 x=15.5*xxxx*xx-40.14*xxxx*x+31.96*xxxx-6.868*xx*x+.4298*xx+.1191*x-.00232;
 return clamp(outof*pow(max(mat3x3f(vec3f( 1.1271005818144368, -0.1413297634984383, -0.14132976349843826 ),
  vec3f( -0.11060664309660323, 1.157823702216272, -0.11060664309660294 ),
  vec3f( -0.016493938717834573, -0.016493938717834257, 1.2519364065950405 ))*x,vec3f(0.)),vec3f(2.2)),vec3f(0.),vec3f(1.));
}
fn birdDirect(normal:vec3f,view:vec3f,l:vec3f,c:vec3f,base:vec3f,rough:f32,f0:f32)->vec3f{
 let nl=clamp(dot(normal,l),0.,1.);let nv=clamp(dot(normal,view),0.,1.);let h=normalize(l+view);let nh=clamp(dot(normal,h),0.,1.);let vh=clamp(dot(view,h),0.,1.);
 let a2=pow(rough,4.);let gv=nl*sqrt(a2+(1.-a2)*nv*nv);let gl=nv*sqrt(a2+(1.-a2)*nl*nl);
 let den=nh*nh*(a2-1.)+1.;let V=.5/max(1e-6,gv+gl);let D=.318309886*a2/(den*den);
 let F=f0+(1.-f0)*exp2((-5.55473*vh-6.98316)*vh);
 return nl*c*(base*.318309886+vec3f(F*V*D));
}
@fragment fn bird_fs(i:FlightSkin,@builtin(front_facing) facing:bool)->@location(0) vec4f{
 let texel=textureSample(colourMap,birdSampler,i.uv);let m=plumage.properties;
 let nm=textureSample(normalMap,birdSampler,i.uv).xyz*2.-1.;let base=texel.rgb*plumage.base.rgb*i.colour.rgb;
 let n=normalize(i.n)*select(-1.,1.,facing);let ex=dpdx(i.p);let ey=dpdy(i.p);let tx=dpdx(i.uv);let ty=dpdy(i.uv);
 let a=cross(ey,n);let b=cross(n,ex);let t=a*tx.x+b*ty.x;let bt=a*tx.y+b*ty.y;
 let inv=inverseSqrt(max(1e-12,max(dot(t,t),dot(bt,bt))));let norm=normalize(n*nm.z+(t*nm.x*m.y+bt*nm.y*m.z)*inv);
 let sun=normalize(vec3f(f.sun.x*f.dimensions.z-f.sun.z*f.eye.w,f.sun.y,-f.sun.x*f.eye.w-f.sun.z*f.dimensions.z));let view=normalize(-i.p);let y=f.sun.y;
 let day=clamp((y+.16)/.34,0.,1.);let dusk=exp(-((y+.035)*(y+.035))/.007);
 let lower=vec3f(.16+.36*day,.17+.28*day,.22+.13*day);
 let upper=vec3f(.49+.28*day+.19*dusk,.63+.22*day,.90+.05*day);
 var irradiance=mix(lower,upper,.5+.5*norm.y)*(1.18+.32*day);
 let cover=smoothstep(.37,.90,f.wx.x)*(.89+.11*clamp(f.wx.z/4.8,0.,1.));
 let cloudDirect=1.-.88*cover*(1.-smoothstep(f.wx2.x*1000.-80.,f.wx2.x*1000.+150.,f.eye.y));
 var c=vec3f(1.,.86-.4*dusk,.7-.51*dusk)*clamp(y*8.,0.,2.3)*cloudDirect;
 let geomRough=max(abs(dpdx(n)),abs(dpdy(n)));let rough=min(1.,max(.0525,m.x)+max(geomRough.x,max(geomRough.y,geomRough.z)));let f0=clamp(m.w,0.,1.);
 var legacyRim=vec3f(0.);
 if(f.beam.w>.5 && f.wx.w>.5){
  // Match the normal flight scene: keep authored daylight, then fade into the
  // cosine-integrated real sky as the sun drops. No invented lamp at night.
  if(y<.24){
  let weight=1.-smoothstep(.045,.24,y);
  let luma=dot(f.skyMoment.rgb,vec3f(.2126,.7152,.0722));
  let chroma=.54*(.60+.40*cloudDirect);
  let sky=9.*(.72+.28*cloudDirect)*mix(vec3f(luma),f.skyMoment.rgb,chroma);
  let lean=clamp(f.skyMoment.w,0.,.5)*weight*cloudDirect;
  let skyN=normalize(vec3f(sun.x*lean,1.,sun.z*lean));
  irradiance=mix(irradiance,mix(sky*vec3f(.21,.19,.17),sky,.5+.5*dot(norm,skyN)),weight);
  c=mix(c,vec3f(1.,.86,.70)*f.beam.rgb*2.3*smoothstep(-.00465,.00465,y)*cloudDirect,weight);
  }
 }else{
  let rim=normalize(vec3f(sun.x,.38+.22*abs(y),sun.z));let rimColor=vec3f(.43+.64*dusk,.64+.12*dusk,1.-.49*dusk)*(1.17*(1.-day));
  legacyRim=birdDirect(norm,view,rim,rimColor,base,rough,f0);
 }
 let lit=base*irradiance*.318309886+birdDirect(norm,view,sun,c,base,rough,f0)+legacyRim;
 return vec4f(srgb(birdAgX(lit)),1.);
}
