// Opt-in client of the SAME public flight session. No inputs, RAF, route, flock or clock owned here.
import {createSurveyStage,selectSurveyDevice} from './geo-stage.mjs'
import {makeChaseArm,passageLens} from './passage-camera.js'
import {geographicEyeSweep} from './passage-eye-sweep.mjs'
import * as forestQueries from './forest-pilot.mjs'
import {forestSafety,makeTreeSweep} from './forest-pilot.mjs'
import {divePitchFloor} from './local-ground.mjs'
import * as flockMotion from './passage.mjs'
import {flightBudget,flightPixelRelief,flightResolution} from './passage.mjs'
import {regionalCoverSource} from './passage-log.js'
const rad=Math.PI/180,clamp=(x,a,b)=>Math.max(a,Math.min(b,x)),smooth=(a,b,x)=>{const v=clamp((x-a)/(b-a),0,1);return v*v*(3-2*v)}
const names={10:'森林',20:'灌丛',30:'草地',40:'农田',50:'建成区',60:'裸地',70:'雪冰',80:'水面',90:'湿地',95:'红树林',100:'苔藓/地衣'}
async function preparePlayableBird(){
 const url=new URL('../flight-studio/models/white-fronted-goose.glb',import.meta.url)
 const read=async u=>{const r=await fetch(u,{credentials:'omit'});if(!r.ok)throw Error('教学雁群资产无法加载');return r.arrayBuffer()}
 // Start the model on the wire now, not after several JS module round trips.
 const [m,b,indices]=await Promise.all([import('./geo-hero.mjs'),read(url),read(new URL('./wingmate.idx',import.meta.url))])
 return {asset:await m.parsePlayableBird(b,new URL('.',url).href),indices}
}
export async function nativeGameWorld(canvas,{lost}){
 const sz=flightResolution(innerWidth,innerHeight,devicePixelRatio,1,'auto',false,false)
 canvas.width=sz[0];canvas.height=sz[1];
 const device=await selectSurveyDevice(canvas)
 // CPU-only parallel loads: no WebGL renderer, no extra device. A failed sibling waits for
 // stage disposal before the normal client is allowed to obtain a replacement canvas context.
 const stageJob=createSurveyStage(canvas,device)
 try{
 const [stage,regional,bird]=await Promise.all([stageJob,regionalCoverSource(),preparePlayableBird()]);
 await stage.loadBird(bird);await stage.hero.withFlock()
 const {spec,wood}=stage,arm=makeChaseArm(),lens=passageLens(),forest=forestSafety(wood.field,wood.floor,false),budget=flightBudget(),relief=flightPixelRelief(),pose=new Float64Array(25),optic=new Float64Array(12);
 const ground=(lon,lat)=>wood.floor((lon-15)/18,(lat-51)/9);ground.upperBound=()=>spec.base+255*spec.step
 const coverAt=p=>names[wood.habitat((p.lon-15)/18,(p.lat-51)/9)]||'地表未知'
 const near=new Map();let lag=0,stamp,oldEyeTime,time=0,dead=false
 function deviceMessage(e){if(!dead&&e.source===window&&e.data==='tidal-native-device-state'&&stage.lost())lost('图形设备断开')}
 addEventListener('message',deviceMessage)
 const reduced=matchMedia('(prefers-reduced-motion:reduce)').matches
 function render(p,dt,look,pitch,elapsed){
  const wx=p.weather
  if(stamp===undefined)time=0
  if(!wx||wx.source!=='teaching-simulation')throw Error('不是公开教学场景')
  const u=(p.lon-spec.w)/(spec.e-spec.w),v=(p.lat-spec.s)/(spec.n-spec.s)
  if(Math.min(u,v,1-u,1-v)<.03)throw Error('离开原生实测窗口')
  const floor=ground(p.lon,p.lat),bank=clamp((p.bank||0)+(p.pilot?.v??0)*.17,-1,1)
  if(dt)lag+=(bank-lag)*-Math.expm1(-3.6*dt);else if(stamp!==p.ms)lag=bank
  stamp=p.ms;const roll=reduced?0:-lag*.057,heading=p.yaw-(reduced?0:lag*.075)+(p.side||0);
  const scale=budget(elapsed),save=relief(elapsed,scale),[w,h]=flightResolution(innerWidth,innerHeight,devicePixelRatio,scale,p.displayMode,p.inspectFrame,save);
  if(w!==canvas.width||h!==canvas.height){canvas.width=w;canvas.height=h;stage.resize(w,h)}
  canvas.dataset.pixelRelief=save&&p.displayMode==='auto'?'1':''
  const cw=wx.windEastMps*Math.cos(p.yaw)-wx.windNorthMps*Math.sin(p.yaw),tw=wx.windEastMps*Math.sin(p.yaw)+wx.windNorthMps*Math.cos(p.yaw);
  canvas.dataset.wind=Math.abs(cw)>Math.abs(tw)?(cw>0?'左侧来风':'右侧来风'):tw>0?'顺风':'逆风'
  const mper=111195*Math.cos(p.lat*rad);let birdH=floor+72
  if(p.manual){
   const dx=Math.sin(p.yaw)/mper,dy=Math.cos(p.yaw)/111195,near=floor+6
   p.terrainPitchFloor=Number.isFinite(p.flightPitch)?divePitchFloor(p.altitude,p.airspeed,p.flightPitch,m=>m===0?floor:ground(p.lon+dx*m,p.lat+dy*m),dt):null
   p.avoid=p.altitude<near;p.altitude=Math.max(p.altitude,near);p.clearance=p.altitude-floor;p.terrainSpeed=null;birdH=p.altitude
  }
  const now=performance.now(),bird={lat:p.lat,lon:p.lon,heightM:birdH}
  const ch=arm.step({heading,pitch,look,roll,rangeScale:p.range??1,aspect:w/h,dt:oldEyeTime===undefined?0:(now-oldEyeTime)*.001},
   geographicEyeSweep(bird,ground,p.manual?makeTreeSweep(bird,wood.field,wood.floor,false,true):null))
  oldEyeTime=now;ch.birdHeightM=birdH;p.renderEye=ch;const eyeLon=p.lon+ch.eye.east/mper,eyeLat=p.lat+ch.eye.north/111195,eyeH=birdH+ch.eye.up,s=p.sun,ms=p.ms;
  p.visualClearanceM=Math.max(0,eyeH-ground(eyeLon,eyeLat));time+=dt
  pose.set([eyeLon,eyeLat,eyeH,heading,pitch,.66,p.lat,s.up,s.az]);pose.set(lens(pitch,look,roll,w/h),9)
  optic.set([(eyeLon-15)/18*1120,(eyeLat-51)/9*1000,wx.driftEastKm,wx.driftNorthKm,wx.cloudCover,wx.wetness,wx.rainMmH,1,wx.cloudBaseM*.001,smooth(-.16,.18,s.up),Math.exp(-((s.up+.046)**2)/.012),(ms-Date.UTC(2014,8,30,17))/3600000*Math.PI/12+p.lon*rad])
  // Project the very same object/eye transform used by the GPU, never target a hidden or behind-camera bird.
  const cam=pose.subarray(9),cs=ch.headingCos,sn=ch.headingSin,f=1/Math.tan(.66/2);
  if(p.manual)p.wildFlock?.rebaseHeight?.(birdH)
  let count=0;if(p.wildFlock)for(const o of p.wildFlock.slots){
   const x=ch.anchor.x+o.east*cs-o.north*sn,y=ch.anchor.y+o.up,z=ch.anchor.z-o.east*sn-o.north*cs;
   const depth=cam[3]*x+cam[7]*y+cam[11]*z+cam[15]
   o.screenX=depth>.08?(cam[0]*x+cam[4]*y+cam[8]*z+cam[12])/depth:null
   o.screenY=depth>.08?(cam[1]*x+cam[5]*y+cam[9]*z+cam[13])/depth:null
   const r=.91*f/Math.max(.08,depth),rw=r*h/w;
   o.inRender=depth>.08&&depth<90000&&Math.abs(o.screenX)<1+rw&&Math.abs(o.screenY)<1+r
   o.visible=o.inRender&&Math.abs(o.screenX)<=1&&Math.abs(o.screenY)<=1;o.screenRadius=o.visible?r:0
   if(!o.inRender)continue;
   o.stroke=flockMotion.wildWingStroke?.(o,time,wx,o.stroke||{})
   const px=r*h,foot=Math.min(px,Math.max(.54*px,px*360/Math.max(360,h)))
   o.nearLOD=near.has(o.id)?near.get(o.id)?foot>148:foot>=194:foot>=174;near.set(o.id,o.nearLOD);count++
  }
  canvas.dataset.drawnWingmates=String(count)
  stage.draw(pose,optic,{flock:p.wildFlock,lat:p.lat,lon:p.lon,yaw:p.yaw,altitude:birdH,bank:p.flightRoll??0,pitch:p.flightPitch??0,time,glide:p.glideBlend??.15})
  canvas.dataset.ready='white-fronted-goose';canvas.dataset.eye=String(Math.round(eyeH));canvas.dataset.groundSurvey='riisa-dtm5';canvas.dataset.renderer='rust-wgpu'
  return coverAt(p)
 }
 return {...regional,studyClasses:stage.land,render,coverAt,flockGround:ground,flockTimber:forestQueries.makeFlockTimber?.(wood.field,wood.floor,false),moveForest:forest.move,handoffCPU:()=>({key:spec.key,dem:stage.raw,tail:stage.tail,classes:stage.land,stand:stage.stand,hero:stage.hero.asset,wingmateIndices:stage.hero.indexBytes,regional:{...regional,studyClasses:stage.land}}),kind:'native-riisa',dispose(){if(dead)return;dead=true;removeEventListener('message',deviceMessage);stage.dispose()}}
 }catch(e){const stage=await stageJob.catch(()=>null);stage?.dispose();throw e}
}
