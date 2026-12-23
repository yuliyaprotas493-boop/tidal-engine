import * as T from 'three'
import {GLTFLoader} from './lib/GLTFLoader.js'
import {profiles,Flock,clamp} from './ecology.mjs'

// 共用网格、贴图和动作数据，每只鸟拥有独立骨骼。
export function copyRig(source){
 const copy=source.clone(true),map=new Map(),skins=new Map()
 function pair(a,b){map.set(a,b);a.children.forEach((c,i)=>pair(c,b.children[i]))}
 pair(source,copy)
 for(const [a,b] of map)if(a.isSkinnedMesh){
  // Primitives of one bird often share one skin. Give each copied bird
  // its own palette, but keep that palette shared by its own primitives.
  let skin=skins.get(a.skeleton)
  if(!skin){
   skin=a.skeleton.clone()
   skin.bones=a.skeleton.bones.map(bone=>map.get(bone))
   skins.set(a.skeleton,skin)
  }
  b.bind(skin,a.bindMatrix)
  b.frustumCulled=false
 }
 return copy
}
function dispose(root){
 root.traverse(obj=>{
  obj.skeleton?.dispose()
  obj.geometry?.dispose()
  for(const mat of [].concat(obj.material||[])){
   Object.values(mat).forEach(t=>t?.isTexture&&t.dispose())
   mat.dispose()
  }
 })
}
export class FlightLayer{
 constructor(canvas,antialias=true){
  this.canvas=canvas;this.scene=new T.Scene();this.camera=new T.PerspectiveCamera(42,1,.08,200)
  this.r=new T.WebGLRenderer({canvas,alpha:true,antialias})
  this.r.toneMapping=T.AgXToneMapping
  this.acceptsDomeLight=true
  this.sky=new T.HemisphereLight(0xe4edf9,0xc3b99a,1.4)
  this.sun=new T.DirectionalLight(0xffe6be,2.1)
  this.scene.add(this.sky,this.sun)
  this.seq=0
 }
 clear(){
  this.seq++
  if(this.group){this.scene.remove(this.group);dispose(this.group);this.group=null}
  this.companionSource=null;this.flock=null;this.canvas.hidden=true;this.canvas.dataset.ready=''
 }
 // Optional public resting pose. A stale/missing asset leaves the bird airborne.
 readyToRest(){
  if(this.roost)return true
  if(!this.roostLoad)this.roostLoad=import('./ground-pose.mjs').then(m=>{if(m.bindGroundPose&&m.applyGroundPose&&m.restoreGroundPose)this.roost=m}).catch(()=>{})
  return false
 }
 async load(id,lite,count=lite?3:5,sourceAsset=null){
  this.clear()
  const seq=this.seq
  const asset=sourceAsset??await new GLTFLoader().loadAsync(new URL('./models/'+id+'.glb',import.meta.url).href)
  if(this.seq!==seq){dispose(asset.scene);return}
  this.companionSource=id==='white-fronted-goose'&&count===1?asset:null
  const group=this.group=new T.Group()
  this.scene.add(group)
  const flock=this.flock=new Flock(id,Math.min(count,profiles[id][5]))
  for(const p of flock.members){
   // The final (usually only) member may own the loader's fresh scene. Build
   // other members first so they never copy an already posed skeleton.
   const body=p.i===flock.members.length-1?asset.scene:copyRig(asset.scene)
   if(body===asset.scene)body.traverse(obj=>{if(obj.isSkinnedMesh)obj.frustumCulled=false})
   p.body=body;const root=p.root=new T.Group()
   group.add(root);root.add(body);body.rotation.y+=profiles[id][6]
   const mixer=p.mixer=new T.AnimationMixer(body)
   function action(name){
    const c=asset.animations.find(a=>a.name===name)
    if(!c)return null
    const a=mixer.clipAction(c).play();a.time=p.phase*c.duration;return a
   }
   p.beat=action('FlightBeat');p.glideClip=action('FlightGlide');p.hover=action('Hover')
   p.beat.timeScale=1+.034*Math.sin(p.i*4)
   p.glideClip.weight=0;if(p.hover)p.hover.weight=0
   mixer.update(0)
  }
  this.canvas.dataset.ready=id;this.canvas.hidden=false
 }
 draw({w,h,alt,dt,steer,lift,coast,hover,yaw,look,pitch,hour,solar,skyDome=null,flightPose=null,sunTransmission=1,drift=0,follow=0,roll=0,side=0,rangeScale=1,chase=null}){
  const flock=this.flock;if(!flock)return
  if(this.canvas.width!==w||this.canvas.height!==h)this.r.setSize(w,h,false)
  const cam=this.camera
  cam.aspect=w/h;cam.fov=(.66+.10*clamp((950-alt)/650,0,1))*180/Math.PI
  cam.updateProjectionMatrix();cam.rotation.set(pitch,-look,roll,'YXZ')
  const range=chase?.range??((solar ? .83 : 1)*rangeScale*(flock.members.length===1?5.6:flock.members.length===3?9:12)*Math.max(1,1.24/cam.aspect))
  const sunHour=(hour-12)*Math.PI/12
  this.sun.position.set(-Math.sin(sunHour),.15+.46*Math.cos(sunHour),.86*Math.cos(sunHour)-.08).applyAxisAngle(new T.Vector3(0,1,0),yaw)
  if(solar){
   this.sun.position.copy(solar)
   if(!skyDome){
    // Historical/standalone compatibility only, not the public simulated world.
    if(!this.rim){this.rim=new T.DirectionalLight(0xb1d9ff,1);this.scene.add(this.rim)}
    this.rim.position.set(solar.x,.38+.22*Math.abs(solar.y),solar.z)
    this.rim.intensity=1.17*(1-clamp((solar.y+.16)/.34,0,1))
   }else if(this.rim)this.rim.intensity=0
  }
  this.sun.intensity=clamp(this.sun.position.y*8,0,2.3)*sunTransmission
  this.sky.intensity=.26+clamp((this.sun.position.y+.12)*3,0,1.38)
  if(solar){
   const light=clamp((solar.y+.16)/.34,0,1)
   const dusk=Math.exp(-((solar.y+.035)**2)/.007)
   this.sky.color.setRGB(.49+.28*light+.19*dusk,.63+.22*light,.90+.05*light)
   this.sky.groundColor.setRGB(.16+.36*light,.17+.28*light,.22+.13*light)
   if(this.rim)this.rim.color.setRGB(.43+.64*dusk,.64+.12*dusk,1.-.49*dusk)
   this.sky.intensity=1.18+light*.32
   this.sun.color.setRGB(1,.86-.4*dusk,.7-.51*dusk)
   this.sky.position.set(0,1,0)
   if(skyDome){
    // Maintain the existing daytime exposure. Twilight has one direct sun,
    // and only diffuse sky after sundown. No synthetic moon or edge light.
    const mix=skyDome.blend
    if(mix>0){
     // Direct-normal solar radiation is attenuated along its real slant path.
     // Do not multiply by horizontal projection again: the surface shader
     // already evaluates N dot L, including on the sunward breast/wing edge.
     const disk=T.MathUtils.smoothstep(solar.y,-.00465,.00465)
     const e=2.3*disk*sunTransmission
     this.sun.intensity+=(e-this.sun.intensity)*mix
     this.sun.color.r+=(skyDome.directR-this.sun.color.r)*mix
     this.sun.color.g+=(.86*skyDome.directG-this.sun.color.g)*mix
     this.sun.color.b+=(.70*skyDome.directB-this.sun.color.b)*mix
     const y=skyDome.y
     const chroma=.54*(.60+.40*sunTransmission),k=skyDome.scale
     const r=k*(y+(skyDome.r-y)*chroma),g=k*(y+(skyDome.g-y)*chroma),b=k*(y+(skyDome.b-y)*chroma)
     const old=this.sky.intensity,keep=old*(1-mix)
     this.sky.color.multiplyScalar(keep);this.sky.groundColor.multiplyScalar(keep)
     this.sky.color.r+=mix*r;this.sky.color.g+=mix*g;this.sky.color.b+=mix*b
     // Dark diffuse terrain return, not a new light on the underside.
     this.sky.groundColor.r+=mix*r*.21;this.sky.groundColor.g+=mix*g*.19;this.sky.groundColor.b+=mix*b*.17
     const lean=clamp(skyDome.lean,0,.5)*mix*sunTransmission
     this.sky.position.set(solar.x*lean,1,solar.z*lean);this.sky.intensity=1
    }
   }
  }
  flock.step(dt,steer,lift,coast)
  for(const p of flock.members){
   const hold=p.hover&&hover?1:0
   if(p.hover)p.hover.weight+=(hold-p.hover.weight)*(1-Math.exp(-dt*5))
   const flight=1-(p.hover?.weight||0)
   // 下行时穿插短滑翔，急转时缩短。节律只随真实播放秒数推进。
   const cruise=solar?Math.max(0,-lift)*(1-Math.abs(flock.bank))*
    T.MathUtils.smoothstep(Math.sin(flock.time*1.31),-.3,.55):0
   const guided=p.i===0&&Number.isFinite(flightPose?.flightPitch)
   const glide=guided?clamp(flightPose.glideBlend,0,1):solar?Math.max(p.glide,cruise)*(1-.74*Math.abs(flock.bank)):p.glide
   p.beat.weight=(1-glide)*flight;p.glideClip.weight=glide*flight
   const ground=guided&&flock.id==='white-fronted-goose'&&flightPose.stopover
   if(p.restRig)this.roost.restoreGroundPose(p.restRig)
   p.mixer.update(ground?.phase==='rest'?0:dt)
   if(ground&&this.roost){p.restRig??=this.roost.bindGroundPose(p.body);this.roost.applyGroundPose(p.restRig,ground)}
   // This species' shared FlightBeat moves its body; a second display-only
   // oscillation made the hero's eye bounce harder than its own trunk.
   const bob=flock.id==='white-fronted-goose'?0:.042*Math.sin(2*Math.PI*p.beat.time/p.beat.getClip().duration)*p.beat.weight
   p.root.position.set(p.x+range*follow,p.y-range*.128+bob,p.z-range)
   // 伴飞时把主鸟锁在镜头下方三分区，俯仰和侧视都保留身体。
   if(solar&&p.i===0){
    // 展翼时减小上下起伏。低振幅修正以动画秒计，暂停不会漂移。
    const a=side-follow
    const settle=.045*Math.sin(flock.time*1.73)*glide
    const correction=.014*Math.sin(flock.time*2.34+.6)*Math.abs(drift)*8
    p.trim=correction+.022*Math.sin(flock.time*1.14)*glide
    p.root.position.set(p.x*Math.cos(a)+p.z*Math.sin(a)+range*follow,
     p.y+bob+settle-(chase?0:range*.058),p.z*Math.cos(a)-p.x*Math.sin(a)-(chase?0:range))
    p.root.position.applyQuaternion(cam.quaternion)
    if(ground)p.root.position.multiplyScalar(1-Math.max(ground.fold,ground.feet))
    if(chase)p.root.position.add(chase.anchor)
    p.beat.timeScale=1+.16*Math.max(0,lift)+.06*Math.abs(flock.bank)
   }
   p.root.rotation.set(guided?flightPose.flightPitch:lift*.14-(coast?.08:0)-(solar ? .038*glide:0),side-follow+drift-p.vx*.12,(guided?-flightPose.flightRoll:-flock.bank*.47)-p.vx*.09+(p.trim||0),'YXZ')
   if(ground){const keep=1-ground.fold;p.root.rotation.x*=keep;p.root.rotation.z*=keep}
  }
  this.r.render(this.scene,cam)
  this.canvas.dataset.sample=[flock.members.length,flock.time.toFixed(3),flock.members[0].beat.time.toFixed(4),flock.bank.toFixed(3)].join(',')
 }
}
