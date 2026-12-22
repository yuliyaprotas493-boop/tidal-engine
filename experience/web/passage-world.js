import {visibleGroves,groveCapacity} from './passage.mjs'
import * as T from 'three'
import {FlightLayer} from '../flight-studio/flock.js'
const common=`
uniform vec2 origin,scaleUV,heading;
uniform sampler2D cover,relief,biomes,grainMap;
uniform vec2 wind;
uniform float sidereal,detail;
uniform float daylight,twilight,eye,dawn;
uniform vec3 sun;
vec2 world(vec2 p){return vec2(dot(p,heading.yx),dot(p,vec2(-heading.x,heading.y)));}
vec2 mapUV(vec2 p){return origin+world(p)*scaleUV;}
float rnd(vec2 p){vec3 v=fract(p.xyx*.1031);v+=dot(v,v.yzx+33.33);return fract((v.x+v.y)*v.z);}
// 在重复纹理中做双线性过滤，缩小时由显卡选取预滤波层。
float noise(vec2 p){return texture2D(grainMap,(p+.5)/512.).r;}
vec3 horizon(vec3 dir){
 float glow=pow(max(0.,dot(dir,sun)),5.);
 vec3 mist=mix(vec3(.024,.047,.092),vec3(.51,.65,.76),daylight);
 return mist+twilight*(vec3(.21,.065,.039)+vec3(.90,.29,.069)*glow);
}
float clouds(vec2 p){
 vec2 a=mat2(.064,-.026,.019,.128)*p;
 float base=noise(a)*.53+noise(a*2.25)*.27;
 if(detail<.55)return base+.10;
 return base+noise(a*5.4)*.14+noise(a*13.)*.06;
}
vec2 groundKm(vec2 st){return st*vec2(1120.,1000.);}
// 使用同一高程与曲率校正，避免林冠悬在远景地表之上。
float groundHeight(vec2 st,vec2 offset){
 return texture2D(relief,st).r*510.-dot(offset,offset)*.07848;
}
vec3 skyBase(vec3 d){
 vec3 zenith=mix(vec3(.002,.006,.019),vec3(.056,.174,.39),daylight);
 return mix(horizon(d),zenith,1.-exp(-5.7*max(.001,d.y)));
}
`
const sky=`
varying vec2 st;
uniform vec2 optics;
uniform float pitch,roll;
void main(){
 vec3 d=normalize(vec3(st*optics,-1.));
 d.xy=mat2(cos(roll),sin(roll),-sin(roll),cos(roll))*d.xy;
 d.yz=mat2(cos(pitch),sin(pitch),-sin(pitch),cos(pitch))*d.yz;
 float h=max(.001,d.y);
 vec3 rim=horizon(d);
 vec3 zenith=mix(vec3(.002,.006,.019),vec3(.056,.174,.39),daylight);
 vec3 col=skyBase(d);
 vec2 bearing=world(vec2(d.x,-d.z));
 // 恒星取样球面方向，随时间绕天极旋转。云层投影到地理坐标。
 vec3 ray=vec3(bearing.x,d.y,bearing.y);
 vec3 pole=normalize(vec3(0.,.83,.56));
 vec3 q=ray*cos(sidereal)+cross(pole,ray)*sin(sidereal)+pole*dot(pole,ray)*(1.-cos(sidereal));
 vec2 grid=vec2(atan(q.x,q.z),asin(clamp(q.y,-1.,1.)))*108.;
 float seed=rnd(floor(grid));
 float radius=length(fract(grid)-.2-.6*vec2(rnd(floor(grid)+4.),rnd(floor(grid)+9.)));
 float aa=clamp(fwidth(grid.y),.035,.27);
 float stars=step(.95,seed)*(1.-smoothstep(.015,.065+aa,radius))*.09/aa;
 col+=stars*smoothstep(.025,.23,h)*(1.-daylight)*(.3+.4*seed);
 vec2 p=groundKm(origin)+bearing*(3.4-eye*.001)/max(.035,h)+wind;
 float cloud=clouds(p);
 float sunward=max(0.,dot(d,sun));
 float edge=detail<.55?0.:cloud-clouds(p+world(vec2(sun.x,-sun.z))*1.4);
 vec3 vapour=mix(zenith,rim,.59-.26*cloud)+vec3(1.,.61,.38)*twilight*(.18+sunward)*(.19+edge);
 col+=vec3(1.,.61,.29)*(pow(sunward,95.)*.27+pow(sunward,3200.));
 col=mix(col,vapour,smoothstep(.405,.72,cloud)*smoothstep(.01,.145,h)*.92);
 gl_FragColor=vec4(col,1.);
 #include <colorspace_fragment>
}`
const ground=`
varying vec3 v;
void main(){
 vec2 uv0=mapUV(vec2(v.x,-v.z)),p=groundKm(uv0);
 vec3 d=normalize(v);
 float dist=length(v);
 float grain=1.-smoothstep(.008,.09,length(fwidth(p)));
 float fine=mix(.5,noise(p*32.),grain),coarse=noise(p*.91);
 vec2 bend=vec2(noise(p*4.),noise(p*6.+7.))-.5;
 vec2 warped=uv0+(bend*.16+.05*(fine-.5))/vec2(1120.,1000.);
 vec4 layers=texture2D(biomes,warped);
 float code=floor(texture2D(cover,uv0).r*255.+.5);
 float forest=smoothstep(.18,.83,layers.r),water=smoothstep(.28,.72,layers.g);
 float town=smoothstep(.19,.94,layers.b);
 vec2 field=mat2(2.65,.83,-.48,4.6)*p+coarse*.66;
 vec2 cell=floor(field);
 float tone=mix(.46,rnd(cell),1.-smoothstep(.09,.32,length(fwidth(p))));
 vec2 borders=abs(fract(field)-.5);
 float hedge=smoothstep(.445,.5,max(borders.x,borders.y))*grain;
 vec3 fieldColor=mix(vec3(.072,.109,.052),vec3(.324,.228,.113),tone);
 fieldColor*=1.-.42*hedge;
 vec3 c=mix(vec3(.128,.181,.087),fieldColor,smoothstep(.1,.87,layers.a));
 vec3 canopy=mix(vec3(.013,.044,.039),vec3(.083,.146,.073),fine*.68+.32*coarse);
 c=mix(c,canopy,forest);
 c=mix(c,vec3(.22,.184,.154)*(.6+fine),town);
 // 用高程邻域估计洼地和山脊，斜光及低雾共用。
 vec2 along=scaleUV*.85;
 float base=texture2D(relief,uv0).r;
 float nearH=base;
 if(detail>.55||dawn>.1)nearH=.25*(texture2D(relief,uv0+vec2(along.x,0.)).r+
   texture2D(relief,uv0-vec2(along.x,0.)).r+
   texture2D(relief,uv0+vec2(0.,along.y)).r+
   texture2D(relief,uv0-vec2(0.,along.y)).r);
 float hollow=smoothstep(.005,.052,nearH-base);
 float ridge=smoothstep(.004,.059,base-nearH);
 vec3 normal=normalize(cross(dFdx(v),dFdy(v)));
 if(normal.y<0.)normal=-normal;
 float shade=1.-.38*smoothstep(.44,.75,clouds(p+wind));
 float diffuse=clamp(dot(normal,sun)-sun.y,-.19,.19);
 vec3 light=mix(vec3(.085,.143,.233),vec3(1.03,.99,.93),daylight);
 c*=1.+.13*ridge-.21*hollow;
 c*=(.67+.46*coarse+.24*fine)*shade*light*(1.+diffuse*2.);
 // 城市灯群只出现在建成区，远处按像素足迹衰减。
 float lamps=smoothstep(.58,.79,noise(p*16.))*grain+.088*(1.-grain);
 c+=vec3(.88,.37,.085)*lamps*town*(1.-daylight);
 // 湖岸浅滩、纵向碎光和云的倒影只用于画面。
 float waveLod=clamp(log2(max(1.,length(fwidth(p))*90.)),0.,5.);
 if(layers.g>.24||code==90.){
  vec2 ripple=vec2(textureLod(grainMap,(p*vec2(52.,113.)+wind*3.)/512.,waveLod).r,textureLod(grainMap,(p*vec2(89.,37.)-wind*2.)/512.,waveLod).r)-.5;
  vec3 refl=reflect(d,normalize(vec3(.015*bend.x+.032*ripple.x,1.,.016*bend.y+.035*ripple.y)));
  float grazing=pow(clamp(1.+d.y,0.,1.),4.);
  vec3 reflection=skyBase(refl);
  vec2 reflectedPoint=p+world(vec2(refl.x,-refl.z))*(3.4-base*.51)/max(.035,refl.y)+wind;
  float band=smoothstep(.45,.74,textureLod(grainMap,mat2(.064,-.026,.019,.128)*reflectedPoint/512.,0.).r);
  reflection=mix(reflection,horizon(refl)*.63,band*.42);
  float shallows=1.-smoothstep(.44,.94,layers.g);
  vec3 lake=mix(vec3(.006,.021,.034),vec3(.024,.084,.072),shallows);
  lake=mix(lake,reflection,.24+.64*grazing);
  lake+=vec3(1.,.67,.35)*pow(max(0.,dot(refl,sun)),220.)*.75;
  float bank=1.-smoothstep(.015,.18,abs(layers.g-.43));
  c*=1.-bank*.23;
  c=mix(c,lake,water);
  if(code==90.)c=mix(c,lake,.36);
 }
 if(code==0.)c=vec3(.027,.045,.064)*(.45+daylight);
 float moisture=clamp(.22+.74*hollow+.51*water+(code==90.?.41:0.),0.,1.);
 float mist=moisture*dawn*smoothstep(.8,6.,dist)*(.18+.44*coarse);
 c=mix(c,horizon(d)*.82,mist);
 float fog=1.-exp(-(.042+.009*coarse)*dist);
 gl_FragColor=vec4(mix(c,horizon(d),smoothstep(.0,.89,fog)),1.);
 #include <colorspace_fragment>
}`
export async function makeWorld(canvas){
 const loader=new T.TextureLoader()
 const [land,dem]=await Promise.all(['land','relief'].map(s=>loader.loadAsync(new URL(s+'.png',import.meta.url).href)))
 land.magFilter=land.minFilter=T.NearestFilter
 land.generateMipmaps=false
 const raster=document.createElement('canvas')
 raster.width=land.image.width;raster.height=land.image.height
 const ctx=raster.getContext('2d',{willReadFrequently:true});ctx.drawImage(land.image,0,0)
 const layer=new FlightLayer(canvas)
 await layer.load('white-fronted-goose',true,1)
 layer.camera.far=90000
 // 保留分类原值供手记查表。独立通道做缩小过滤，避免把不同类别的编号取平均。
 const pixels=ctx.getImageData(0,0,raster.width,raster.height).data
 const codes=new Uint8Array(raster.width*raster.height)
 for(let i=0;i<codes.length;i++){
  const j=i*4,k=codes[i]=pixels[j]
  pixels[j]=k===10?255:0
  pixels[j+1]=k===80?255:0
  pixels[j+2]=k===50?255:0
  pixels[j+3]=k===40?255:0
 }
 const biomes=new T.DataTexture(new Uint8Array(pixels.buffer),raster.width,raster.height)
 biomes.flipY=true;biomes.generateMipmaps=true;biomes.needsUpdate=true
 biomes.magFilter=T.LinearFilter;biomes.minFilter=T.LinearMipmapLinearFilter
 raster.width=raster.height=1
 const grain=new Uint8Array(512*512)
 let seed=3104
 for(let j=0;j<grain.length;j++){
  seed=(Math.imul(1664525,seed)+1013904223)>>>0
  grain[j]=seed>>>24
 }
 const grainMap=new T.DataTexture(grain,512,512,T.RedFormat)
 grainMap.wrapS=grainMap.wrapT=T.RepeatWrapping
 grainMap.magFilter=T.LinearFilter;grainMap.minFilter=T.LinearMipmapLinearFilter
 grainMap.generateMipmaps=true;grainMap.needsUpdate=true
 const un={grainMap:{value:grainMap},biomes:{value:biomes},cover:{value:land},relief:{value:dem}}
 for(const key of ['origin','scaleUV','heading','optics','wind'])un[key]={value:new T.Vector2()}
 un.sun={value:new T.Vector3()}
 for(const key of ['daylight','dawn','twilight','pitch','eye','sidereal','roll','density','detail'])un[key]={value:0}
 function surface(geometry,vertex,fragment,order){
  const mat=new T.ShaderMaterial({uniforms:un,vertexShader:common+vertex,fragmentShader:common+fragment,depthWrite:order!==1,side:T.DoubleSide})
  const mesh=new T.Mesh(geometry,mat)
  mesh.frustumCulled=false;mesh.renderOrder=order;layer.scene.add(mesh)
 }
 surface(new T.PlaneGeometry(2,2),'varying vec2 st;void main(){st=position.xy;gl_Position=vec4(st,1.,1.);}',sky,1)
 surface(new T.PlaneGeometry(1,1,96,132),`
 varying vec3 v;
 uniform vec2 optics;
 void main(){
  float r=.02+uv.y*uv.y*53.;
  vec2 p=vec2((uv.x-.5)*max(r*optics.x*2.34+.95,r*.45),r);
  float h=groundHeight(mapUV(p),p)*.001;
  v=vec3(p.x,h-eye*.001,-p.y);
  gl_Position=projectionMatrix*viewMatrix*vec4(v*1000.,1.);
 }`,ground,-2)
 // 林冠锚定地理网格，视角变化不会带走树木。每簇采用多个错落的树梢，随距离平滑收拢。
 const trees=new T.InstancedBufferGeometry()
 const crown=[]
 for(const [x,h,w] of [[-.58,.69,.55],[.53,.78,.51],[0,1,.64]]){
  crown.push(x-w,0,0,x+w,0,0,x,h,0)
 }
 trees.setAttribute('position',new T.Float32BufferAttribute(crown,3))
 const cells=new T.InstancedBufferAttribute(new Float32Array(2*groveCapacity),2)
 cells.setUsage(T.DynamicDrawUsage)
 trees.setAttribute('cell',cells)
 surface(trees,`
 attribute vec2 cell;
 uniform float density;
 varying float shade;
 void main(){
  vec2 st=cell;
  vec2 key=floor(st*vec2(31000.,28000.));
  shade=rnd(key);
  vec2 offset=(st-origin)/scaleUV;
  vec2 p=vec2(dot(offset,vec2(heading.y,-heading.x)),dot(offset,heading));
  float y=groundHeight(st,p)-eye;
  float extent=(1.-smoothstep(1.3,2.57,length(offset)))*density;
  // 不同地块的树高和受光变化，避免整片林地像复制出来的同一排树。
  float stand=texture2D(grainMap,st*3.2).r;
  float width=extent*(9.+stand*4.+shade*6.);
  float crownH=position.y*extent*(11.+stand*11.+rnd(key+4.)*9.);
  shade=(.55+.35*position.y+.2*shade)*(.78+.22*rnd(key+5.))*(1.+.21*sun.x*position.x);
  gl_Position=projectionMatrix*viewMatrix*vec4(p.x*1000.+position.x*width,y-3.+crownH,-p.y*1000.,1.);
 }`,`varying float shade;void main(){
  gl_FragColor=vec4(vec3(.034,.092,.061)*shade*mix(vec3(.095,.15,.25),vec3(1.12,1.,.96),daylight),1.);
  #include <colorspace_fragment>
 }`,-1)

 const width=land.image.width,height=land.image.height
 const names={10:'森林',20:'灌丛',30:'草地',40:'农田',50:'建成区',60:'裸地',80:'水面',90:'湿地'}
 function coverAt(p){
  const x=Math.floor((p.lon-15)/18*width),y=Math.floor((60-p.lat)/9*height)
  return names[codes[y*width+x]]||'地表未知'
 }
 let quality=1,slow=0,fast=0,density=1,lag=0,previousStamp=null
 const steady=matchMedia('(prefers-reduced-motion: reduce)').matches
 function render(p,dt,look,pitch,elapsed){
  // 连续慢帧才降低内部像素数，界面与定位时钟保持原精度。
  slow=elapsed>.048?slow+1:0
  fast=elapsed>0&&elapsed<.024?fast+1:0
  if(slow>=8){quality=Math.max(.46,quality*.78);slow=0}
  if(fast>=150){quality=Math.min(1,quality+.08);fast=0}
  density=T.MathUtils.damp(density,quality<.65?0:1,4,dt)
  un.density.value=density
  un.detail.value=quality
  // 航向只改变镜头和模型的相对位置，不写入历史定位。
  const bank=T.MathUtils.clamp(p.bank,-1,1)
  if(dt)lag=T.MathUtils.damp(lag,bank,3.6,dt)
  else if(previousStamp!==p.ms)lag=bank
  previousStamp=p.ms
  const follow=steady?0:lag*.075
  const roll=steady?0:-lag*.057
  const heading=p.yaw-follow+p.side
  un.roll.value=roll
  const w=Math.round(quality*Math.min(1600,innerWidth*devicePixelRatio,Math.sqrt(1300000*innerWidth/innerHeight))),h=Math.round(w*innerHeight/innerWidth)
  const u=(p.lon-15)/18,v=(p.lat-51)/9
  un.origin.value.set(u,v);un.scaleUV.value.set(1/(2001.51*Math.cos(p.lat*Math.PI/180)),1/1000.755)
  un.heading.value.set(Math.sin(heading),Math.cos(heading))
  const up=p.sun.up,az=p.sun.az-heading
  const day=T.MathUtils.smoothstep(up,-.16,.18)
  un.daylight.value=day;un.twilight.value=Math.exp(-((up+.035)**2)/.007)
  un.sun.value.set(Math.sin(az)*Math.sqrt(1-up*up),up,-Math.cos(az)*Math.sqrt(1-up*up))
  un.dawn.value=Math.max(0,Math.cos(p.sun.az-Math.PI/2))*Math.exp(-((up+.06)**2)/.014)
  un.eye.value=Math.max(560,p.cameraHeight??1140)
  const hours=(p.ms-Date.UTC(2014,8,30,17))/3600000
  un.wind.value.set(-hours*3.8,hours*1.2)
  un.sidereal.value=hours*Math.PI/12+p.lon*Math.PI/180
  un.pitch.value=pitch
  const f=Math.tan(.66/2)
  un.optics.value.set(f*w/h,f)
  trees.instanceCount=density<.015?0:visibleGroves(cells.array,codes,width,height,u,v,
   un.scaleUV.value.x,un.scaleUV.value.y,heading,pitch,roll,w/h,un.eye.value)
  if(trees.instanceCount){
   cells.clearUpdateRanges()
   cells.addUpdateRange(0,trees.instanceCount*2)
   cells.needsUpdate=true
  }
  layer.draw({w,h,alt:1140,dt,steer:p.bank,lift:0,coast:false,hover:false,yaw:p.yaw,look,pitch,hour:5.2+day*4,solar:un.sun.value,follow,roll,side:p.side,rangeScale:p.range})
  return coverAt(p)
 }
 return {render,coverAt}
}
