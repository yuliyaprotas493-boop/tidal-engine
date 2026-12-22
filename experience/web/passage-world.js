import * as T from 'three'
import {FlightLayer} from '../flight-studio/flock.js'
const common=`
uniform vec2 origin,scaleUV,heading;
uniform sampler2D cover,relief;
uniform float daylight,twilight,eye;
uniform vec3 sun;
vec2 world(vec2 p){return vec2(dot(p,heading.yx),dot(p,vec2(-heading.x,heading.y)));}
vec2 mapUV(vec2 p){return origin+world(p)*scaleUV;}
float rnd(vec2 p){vec3 v=fract(p.xyx*.1031);v+=dot(v,v.yzx+33.33);return fract((v.x+v.y)*v.z);}
float noise(vec2 p){
 vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
 return mix(mix(rnd(i),rnd(i+vec2(1,0)),f.x),mix(rnd(i+vec2(0,1)),rnd(i+1.),f.x),f.y);
}
vec3 horizon(vec3 dir){
 float glow=pow(max(0.,dot(dir,sun)),6.);
 return mix(vec3(.048,.089,.16),vec3(.59,.71,.76),daylight)+twilight*vec3(.84,.33,.095)*(.2+glow);
}
`
const sky=`
varying vec2 st;
uniform vec2 optics;
uniform float pitch;
void main(){
 vec3 d=normalize(vec3(st*optics,-1.));
 d.yz=mat2(cos(pitch),sin(pitch),-sin(pitch),cos(pitch))*d.yz;
 float h=max(.001,d.y);
 vec3 col=mix(horizon(d),mix(vec3(.005,.012,.038),vec3(.085,.25,.51),daylight),smoothstep(0.,.37,h));
 vec2 p=world(vec2(d.x,-d.z))/h;
 vec2 s=floor(p*54.);
 col+=step(.998,rnd(s))*smoothstep(.03,.22,h)*(1.-daylight)*.65;
 float cloud=noise(p*1.4)*.6+noise(p*4.)*.26+noise(p*12.)*.14;
 col=mix(col,horizon(d)*.78,smoothstep(.48,.72,cloud)*smoothstep(.01,.16,h)*.63);
 col+=vec3(1.,.72,.39)*pow(max(0.,dot(d,sun)),890.);
 gl_FragColor=vec4(col,1.);
 #include <colorspace_fragment>
}`
const ground=`
varying vec3 v;
void main(){
 vec2 uv0=mapUV(vec2(v.x,-v.z)),p=uv0*vec2(1110.,1000.);
 vec3 d=normalize(v);
 float k=floor(texture2D(cover,uv0).r*255.+.5);
 float fine=noise(p*43.),coarse=noise(p*1.3);
 float fieldTone=rnd(floor(mat2(.84,.54,-.54,.84)*p*vec2(3.,5.)));
 vec3 c=vec3(.16,.22,.095);
 if(k==10.)c=mix(vec3(.019,.066,.051),vec3(.098,.17,.084),fine);
 if(k==40.)c=mix(vec3(.076,.13,.054),vec3(.39,.28,.13),fieldTone);
 if(k==50.)c=vec3(.23,.19,.165)*(.6+fine);
 if(k==60.)c=vec3(.33,.29,.2);
 if(k==90.)c=vec3(.079,.13,.098);
 float slope=texture2D(relief,uv0+vec2(.00065,0.)).r-texture2D(relief,uv0-vec2(.00065,0.)).r;
 c*=clamp(.62+.56*coarse+.21*fine-2.*slope,.38,1.48)*(.25+.83*daylight);
 if(k==50.)c+=vec3(1.,.49,.13)*smoothstep(.67,.85,fine)*(1.-daylight);
 if(k==80.)c=horizon(d)*(.32+.18*fine)+vec3(.016,.033,.048)+twilight*pow(max(0.,dot(reflect(d,vec3(0,1,0)),sun)),65.)*.65;
 if(k==0.)c=vec3(.045,.063,.08);
 float fog=1.-exp(-.047*length(v));
 gl_FragColor=vec4(mix(c,horizon(d),smoothstep(.0,.88,fog)),1.);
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
 const un={cover:{value:land},relief:{value:dem}}
 for(const key of ['origin','scaleUV','heading','optics'])un[key]={value:new T.Vector2()}
 un.sun={value:new T.Vector3()}
 for(const key of ['daylight','twilight','pitch','eye'])un[key]={value:0}
 function surface(geometry,vertex,fragment,order){
  const mat=new T.ShaderMaterial({uniforms:un,vertexShader:common+vertex,fragmentShader:common+fragment,depthWrite:order!==-3,side:T.DoubleSide})
  const mesh=new T.Mesh(geometry,mat)
  mesh.frustumCulled=false;mesh.renderOrder=order;layer.scene.add(mesh)
 }
 surface(new T.PlaneGeometry(2,2),'varying vec2 st;void main(){st=position.xy;gl_Position=vec4(st,.999,1.);}',sky,-3)
 surface(new T.PlaneGeometry(1,1,168,192),`
 varying vec3 v;
 void main(){
  float r=.02+uv.y*uv.y*53.;
  vec2 p=vec2((uv.x-.5)*r*3.5,r);
  float h=texture2D(relief,mapUV(p)).r*.51;
  v=vec3(p.x,h-eye*.001,-p.y);
  gl_Position=projectionMatrix*viewMatrix*vec4(v*1000.,1.);
 }`,ground,-2)
 // 林冠锚定地理网格，视角变化不会带走树木。每个三角形表示一小簇树冠。
 const trees=new T.InstancedBufferGeometry()
 trees.setAttribute('position',new T.Float32BufferAttribute([-1,0,0,1,0,0,0,1,0],3))
 const offsets=[]
 for(let i=-80;i<=80;i++)for(let j=-80;j<=80;j++)offsets.push(i,j)
 trees.setAttribute('cell',new T.InstancedBufferAttribute(new Float32Array(offsets),2))
 surface(trees,`
 attribute vec2 cell;
 varying float shade;
 void main(){
  vec2 unit=vec2(31000.,28000.);
  vec2 key=floor(origin*unit)+cell;
  shade=rnd(key);
  vec2 st=(key+vec2(shade,rnd(key+8.)))/unit;
  vec2 offset=(st-origin)/scaleUV;
  vec2 p=vec2(dot(offset,vec2(heading.y,-heading.x)),dot(offset,heading));
  if(p.y<0.||abs(texture2D(cover,st).r*255.-10.)>.1){gl_Position=vec4(2.,2.,2.,1.);return;}
  float y=texture2D(relief,st).r*510.-eye;;
  gl_Position=projectionMatrix*viewMatrix*vec4(p.x*1000.+position.x*17.,y-3.+position.y*(18.+shade*12.),-p.y*1000.,1.);
 }`,`varying float shade;void main(){
  gl_FragColor=vec4(vec3(.027,.079,.059)*(.5+shade*.6)*(.36+daylight),1.);
  #include <colorspace_fragment>
 }`,-1)
 const pixels=ctx.getImageData(0,0,raster.width,raster.height).data
 const names={10:'森林',20:'灌丛',30:'草地',40:'农田',50:'建成区',60:'裸地',80:'水面',90:'湿地'}
 function coverAt(p){
  const x=Math.floor((p.lon-15)/18*raster.width),y=Math.floor((60-p.lat)/9*raster.height)
  return names[pixels[4*(y*raster.width+x)]]||'地表未知'
 }
 let quality=1,slow=0,fast=0
 function render(p,dt,look,pitch,elapsed){
  // 连续慢帧才降低内部像素数，界面与定位时钟保持原精度。
  slow=elapsed>.048?slow+1:0
  fast=elapsed>0&&elapsed<.024?fast+1:0
  if(slow>=8){quality=Math.max(.52,quality*.78);slow=0}
  if(fast>=150){quality=Math.min(1,quality+.08);fast=0}
  trees.instanceCount=quality<.65?0:offsets.length/2
  const w=Math.round(quality*Math.min(1600,innerWidth*devicePixelRatio,Math.sqrt(1300000*innerWidth/innerHeight))),h=Math.round(w*innerHeight/innerWidth)
  const u=(p.lon-15)/18,v=(p.lat-51)/9
  un.origin.value.set(u,v);un.scaleUV.value.set(1/(2001.51*Math.cos(p.lat*Math.PI/180)),1/1000.755)
  un.heading.value.set(Math.sin(p.yaw),Math.cos(p.yaw))
  const up=p.sun.up,az=p.sun.az-p.yaw
  const day=T.MathUtils.smoothstep(up,-.16,.18)
  un.daylight.value=day;un.twilight.value=Math.exp(-((up+.035)**2)/.007)
  un.sun.value.set(Math.sin(az)*Math.sqrt(1-up*up),up,-Math.cos(az)*Math.sqrt(1-up*up))
  un.eye.value=Math.max(560,p.cameraHeight??1140)
  un.pitch.value=pitch
  const f=Math.tan(.66/2)
  un.optics.value.set(f*w/h,f)
  layer.draw({w,h,alt:1140,dt,steer:p.bank,lift:0,coast:false,hover:false,yaw:p.yaw,look,pitch,hour:5.2+day*4,solar:un.sun.value})
  return coverAt(p)
 }
 return {render,coverAt}
}
