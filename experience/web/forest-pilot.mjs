import {firstTrunk,resolveTrunkMove,followArm} from './trunk-space.mjs'
import {trunkSegments} from './tree-sites.mjs'
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x)),rad=Math.PI/180
const asScene=([e,h,s],a)=>[Math.cos(a)*e+Math.sin(a)*s,h,-Math.sin(a)*e+Math.cos(a)*s]
const asWorld=([x,y,z],a)=>[Math.cos(a)*x-Math.sin(a)*z,y,Math.sin(a)*x+Math.cos(a)*z]
export function pointFrame(p,alpine=false){
 const u=(p.lon-(alpine?18.8:15))/(alpine?2.4:18),v=(p.lat-(alpine?48.4:51))/(alpine?1.8:9)
 // Match the terrain projection convention; normal roundtrip errors <1e-9°.
 const east=111195*Math.cos(p.lat*rad),north=111195
 const out=q=>[(q.lon-p.lon)*east,q.altitude,(p.lat-q.lat)*north]
 const back=a=>({lon:p.lon+a[0]/east,lat:p.lat-a[2]/north,altitude:a[1]})
 return {u,v,out,back}
}
export function forestSafety(field,sampleFloor,alpine=false){
 let armLength=null,wasFree=false,lastChoice=0
 function nearby(p,r){
  const f=pointFrame(p,alpine);if(p.altitude-sampleFloor(f.u,f.v)>74)return [f,[]]
  const seg=[];for(const m of field.around(f.u,f.v,r)){
   if(m.s.g+m.s.H<p.altitude-6 ||m.s.g>p.altitude+7)continue
   seg.push(...trunkSegments(m.s,m.x,m.z))
  }return [f,seg]
 }
 function move(from,to,seconds,{publicFreeFlight=false,turning=0}={}){
  const path={...to},dt=clamp(seconds,0,.32)
  if(!publicFreeFlight||!dt)return {pose:path,contacts:[],avoid:false}
  const speed=clamp(Number(to.speed)||0,0,55),[f,segs]=nearby(from,Math.max(20,5+speed*1.15))
  const start=f.out(from),end=f.out(path),travel=Math.hypot(end[0],end[2])
  if(!segs.length||travel>.5+speed*.34)return {pose:path,contacts:[],avoid:false}
  const horizon=5+.86*speed,bearing=Number(to.yaw)||0
  const aim=a=>[Math.sin(a)*horizon,start[1]+(end[1]-start[1])*horizon/Math.max(travel,1),-Math.cos(a)*horizon]
  const danger=firstTrunk(start,aim(bearing),.44,segs)
  let avoid=false
  if(danger&&speed>0){
   // Only nudge when the intended body line hits timber. Reuse a consistent
   // escape side across frames; normal steering keys retain precedence.
   const gap=a=>firstTrunk(start,aim(a),.44,segs)?.t??1
   const l=gap(bearing-.42)+.3*gap(bearing-.72),r=gap(bearing+.42)+.3*gap(bearing+.72)
   const side=turning||((Math.abs(l-r)<.10&&lastChoice)?lastChoice:r>=l?1:-1)
   lastChoice=side
   const brake=clamp((danger.t*horizon-.42)/Math.max(.63,horizon/speed),4,speed)
   path.speed=Math.min(speed,Math.max(brake,speed-12*dt))
   const yaw=bearing+side*Math.min(.80*dt,(1-danger.t)*.53+.045)
   if(!turning){path.yaw=Math.atan2(Math.sin(yaw),Math.cos(yaw));end[0]=Math.sin(yaw)*travel*path.speed/speed;end[2]=-Math.cos(yaw)*travel*path.speed/speed}
   avoid=true
  }else lastChoice=0
  const res=resolveTrunkMove(start,end,segs,{publicFreeFlight:true})
  Object.assign(path,f.back(res.position));return {pose:path,contacts:res.contacts,avoid}
 }
 function eye(bird,idealBirdInScene,heading,dt,publicFreeFlight){
  if(!publicFreeFlight){wasFree=false;armLength=null;return null}
  const [f,segs]=nearby(bird,Math.max(12,4+Math.hypot(...idealBirdInScene)))
  const relative=asWorld(idealBirdInScene,heading),a=f.out(bird),wanted=a.map((x,i)=>x-relative[i])
  const hit=followArm(a,wanted,wasFree?armLength:null,dt,segs)
  wasFree=true;armLength=hit.length
  const relativeToEye=a.map((x,i)=>x-hit.position[i])
  return {eye:f.back(hit.position),birdInScene:asScene(relativeToEye,heading),length:hit.length,id:hit.hit}
 }
 return {move,eye,clear(){armLength=null;lastChoice=0;wasFree=false}}
}

// geocamera/world adapter. The caller's vectors are E/U/N offsets from the
// actual BIRD, not the old heading-relative mesh or the previous camera.
// Terrain height supplied here is visual world elevation, never a research value.
export function makeTreeSweep(bird,field,sampleFloor,alpine=false,publicFreeFlight=false){
 if(!publicFreeFlight||!bird||![bird.lat,bird.lon,bird.heightM].every(Number.isFinite))return ()=>1
 const f=pointFrame({...bird,altitude:bird.heightM},alpine)
 if(bird.heightM-sampleFloor(f.u,f.v)>82)return ()=>1
 let r0=0,segments=[]
 return (offsetA,offsetB,r)=>{
  if(![offsetA?.east,offsetA?.up,offsetA?.north,offsetB?.east,offsetB?.up,offsetB?.north,r].every(Number.isFinite)||r<0)return 0
  const reach=Math.max(18,2+r+Math.max(Math.hypot(offsetA.east,offsetA.north),Math.hypot(offsetB.east,offsetB.north)))
  if(reach>r0){r0=reach;segments=[]
   for(const m of field.around(f.u,f.v,reach))segments.push(...trunkSegments(m.s,m.x,m.z))}
  const point=x=>[x.east,bird.heightM+x.up,-x.north]
  return firstTrunk(point(offsetA),point(offsetB),r,segments)?.t??1
 }
}
