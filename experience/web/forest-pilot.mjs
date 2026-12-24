import {firstTrunk,resolveTrunkMove} from './trunk-space.mjs'
import * as trees from './tree-sites.mjs'
const {trunkSegments}=trees,trunkCandidates=trees.trunkCandidates??(sites=>sites.flatMap(m=>trunkSegments(m.s,m.x,m.z)))
const sweep=(a,b,r,segments)=>firstTrunk(a,b,r,segments.candidates?.(a,b,r)??segments)
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x)),rad=Math.PI/180
export function pointFrame(p,alpine=false){
 const u=(p.lon-(alpine?18.8:15))/(alpine?2.4:18),v=(p.lat-(alpine?48.4:51))/(alpine?1.8:9)
 // Match the terrain projection convention; normal roundtrip errors <1e-9°.
 const east=111195*Math.cos(p.lat*rad),north=111195
 const out=q=>[(q.lon-p.lon)*east,q.altitude,(p.lat-q.lat)*north]
 const back=a=>({lon:p.lon+a[0]/east,lat:p.lat-a[2]/north,altitude:a[1]})
 return {u,v,out,back}
}
export function forestSafety(field,sampleFloor,alpine=false){
 let lastChoice=0
 function nearby(p,r){
  const f=pointFrame(p,alpine);if(p.altitude-sampleFloor(f.u,f.v)>74)return [f,[]]
  return [f,trunkCandidates(field.around(f.u,f.v,r).filter(m=>!(m.s.g+m.s.H<p.altitude-6||m.s.g>p.altitude+7)))]
 }
 function move(from,to,seconds,{publicFreeFlight=false,turning=0}={}){
  const path={...to},dt=clamp(seconds,0,.32)
  if(!publicFreeFlight||!dt)return {pose:path,contacts:[],avoid:false}
  const speed=clamp(Number(to.speed)||0,0,55),[f,segs]=nearby(from,Math.max(20,5+speed*1.15))
  const start=f.out(from),end=f.out(path),travel=Math.hypot(end[0],end[2])
  if(!segs.length||travel>.5+speed*.34)return {pose:path,contacts:[],avoid:false}
  const horizon=5+.86*speed,bearing=Number(to.yaw)||0
  const aim=a=>[Math.sin(a)*horizon,start[1]+(end[1]-start[1])*horizon/Math.max(travel,1),-Math.cos(a)*horizon]
  const danger=sweep(start,aim(bearing),.44,segs)
  let avoid=false
  if(danger&&speed>0){
   // Only nudge when the intended body line hits timber. Reuse a consistent
   // escape side across frames; normal steering keys retain precedence.
   const gap=a=>sweep(start,aim(a),.44,segs)?.t??1
   const l=gap(bearing-.42)+.3*gap(bearing-.72),r=gap(bearing+.42)+.3*gap(bearing+.72)
   const side=turning||((Math.abs(l-r)<.10&&lastChoice)?lastChoice:r>=l?1:-1)
   lastChoice=side
   const brake=clamp((danger.t*horizon-.42)/Math.max(.63,horizon/speed),4,speed)
   path.speed=Math.min(speed,Math.max(brake,speed-12*dt))
   const yaw=bearing+side*Math.min(.80*dt,(1-danger.t)*.53+.045)
   if(!turning){path.yaw=Math.atan2(Math.sin(yaw),Math.cos(yaw));end[0]=Math.sin(yaw)*travel*path.speed/speed;end[2]=-Math.cos(yaw)*travel*path.speed/speed}
   avoid=true
  }else lastChoice=0
  const res=resolveTrunkMove(start,end,segs,{publicFreeFlight:true,sweep})
  Object.assign(path,f.back(res.position));return {pose:path,contacts:res.contacts,avoid}
 }
 return {move,clear(){lastChoice=0}}
}

// The seven near-ground teaching companions share one local timber broad phase.
 // Use the *rendered* stem rings and rigid forks, not tree-cover pixels or leaf
 // sprays. No query, prefetch or new blocker in the air above the local woods.
export function makeFlockTimber(field,floor,alpine=false){
 const cell=9,bin=(x,z)=>x*65536+z,scale=111195
 let source=null,sx=0,boxes=null,expires=0,visit=0
 function collect(p,time){
  const frame=pointFrame({...p,altitude:p.heightM},alpine),bins=new Map()
  for(const m of field.around(frame.u,frame.v,80)){
   // A site list is cheap. Expand the real ring/fork geometry lazily, once
   // for sites touched by an actual swept corridor; never for the whole stand.
   const w=1.5+1.25*m.s.R, xs=Math.floor((m.x-w)/cell),xe=Math.floor((m.x+w)/cell),
    zs=Math.floor((m.z-w)/cell),ze=Math.floor((m.z+w)/cell)
   for(let x=xs;x<=xe;x++)for(let z=zs;z<=ze;z++){const k=bin(x,z);let a=bins.get(k);if(!a)bins.set(k,a=[]);a.push(m)}
  }
  source=p; sx=scale*Math.cos(p.lat*rad);boxes=bins;expires=time+1.35
 }
 const test=(p,enabled,time=performance.now()*.001)=>{
  if(!enabled||!p||!Number.isFinite(p.heightM))return null
  const f=pointFrame({...p,altitude:p.heightM},alpine)
  if(p.heightM-floor(f.u,f.v)>82)return null
  let dx=source?(p.lon-source.lon)*sx:0,dz=source?(source.lat-p.lat)*scale:0
  if(!source||dx*dx+dz*dz>28*28||time>expires){collect(p,time);dx=dz=0}
  const boxesNow=boxes
  if(!boxesNow.size)return null
  return (a,b,r)=>{
   const A=[dx+a.east,p.heightM+a.up,dz-a.north],B=[dx+b.east,p.heightM+b.up,dz-b.north]
   let t=1;const stamp=++visit
   const lo=Math.min(A[1],B[1])-r,hi=Math.max(A[1],B[1])+r
   const xmin=Math.floor(Math.min(A[0],B[0])/cell),xmax=Math.floor(Math.max(A[0],B[0])/cell),
    zmin=Math.floor(Math.min(A[2],B[2])/cell),zmax=Math.floor(Math.max(A[2],B[2])/cell)
   for(let x=xmin;x<=xmax;x++)for(let z=zmin;z<=zmax;z++){
    const bag=boxesNow.get(bin(x,z));if(bag)for(const m of bag){
     if(m.seen===stamp)continue;m.seen=stamp
     if(lo>m.s.g+1.1*m.s.H+1||hi<m.s.g-.12*m.s.H-1)continue
     const seg=m.segments??=trunkSegments(m.s,m.x,m.z),h=firstTrunk(A,B,r,seg);if(h)t=Math.min(t,h.t)
    }
   }
   return t
  }
 }
 // Initial state only: do not perturb the exact per-slot cache origin.
 test.nearStart=p=>{
  const f=pointFrame({...p,altitude:p.heightM},alpine)
  return p.heightM-floor(f.u,f.v)<=82&&field.around(f.u,f.v,40).length>0
 }
 return test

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
  if(reach>r0){r0=reach;segments=trunkCandidates(field.around(f.u,f.v,reach))}
  const point=x=>[x.east,bird.heightM+x.up,-x.north]
  return sweep(point(offsetA),point(offsetB),r,segments)?.t??1
 }
}
