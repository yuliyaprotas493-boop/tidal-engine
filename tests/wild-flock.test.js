const test=require('node:test'),assert=require('node:assert/strict')
let createWildFlock,newFlight,scoreWildFlight,flightResult
test.before(async()=>{
 ;({createWildFlock}=await import('../experience/web/wild-flock.mjs'))
 ;({newFlight,scoreWildFlight,flightResult}=await import('../experience/web/formation.mjs'))
})
const M=111195,deg=Math.PI/180
const home=()=>({lat:56,lon:23,altitude:390,yaw:0,speed:18})
const move=(p,dt)=>{p.lat+=dt*p.speed*Math.cos(p.yaw)/M;p.lon+=dt*p.speed*Math.sin(p.yaw)/(M*Math.cos(56*deg))}
const observe=q=>q.slots.map(p=>[p.lat,p.lon,p.altitude,p.heading])
function simulate(f,p,seconds,fps=60){let r;for(let i=0;i<Math.round(seconds*fps);i++){move(p,1/fps);r=f.step(p,1/fps)}return r}
test('turning one bird does not turn the NPCs; the blank slot is not a claim of leadership',()=>{
 const a=home(),b=home(),fa=createWildFlock(a),fb=createWildFlock(b)
 b.yaw=Math.PI/2;b.altitude+=36
 const x=simulate(fa,a,2),y=simulate(fb,b,2)
 assert.equal(x.role,'member');assert.equal(y.role,'solo');assert.deepEqual(observe(x),observe(y))
 assert(y.distance>30)
})
test('a real approach can enter, take point, peel away and rejoin without teleporting the flock',()=>{
 const p=home(),f=createWildFlock(p);let snap=simulate(f,p,2);assert.equal(snap.role,'member')
 const speeds=[];let prev; p.speed=21
 for(let i=0;i<420;i++){
  move(p,1/60);snap=f.step(p,1/60)
  if(prev)speeds.push(Math.hypot((snap.slots[0].lat-prev[0])*M,(snap.slots[0].lon-prev[1])*M*Math.cos(56*deg),(snap.slots[0].altitude-prev[2]))*60)
  prev=[snap.slots[0].lat,snap.slots[0].lon,snap.slots[0].altitude]
 }
 assert.equal(snap.role,'leader');assert(Math.max(...speeds)<25);assert(Math.min(...speeds)>12)
 p.yaw=Math.PI; snap=simulate(f,p,1);assert.equal(snap.role,'solo')
 p.yaw=0;p.speed=22;snap=simulate(f,p,6);p.speed=18;snap=simulate(f,p,2)
 assert.equal(snap.role,'member')
})
test('an actual 3D height or speed mismatch or opposing heading cannot earn credit; tracking is observation only',()=>{
 for(const change of [p=>p.altitude+=40,p=>p.yaw=Math.PI,p=>p.speed=45]){
  const p=home(),f=createWildFlock(p);change(p)
  const score=newFlight()
  for(let i=0;i<180;i++){move(p,1/60);const r=f.step(p,1/60,3);scoreWildFlight(score,r,1/60,true);assert.equal(r.target.id,3)}
  assert.equal(score.inside,0);assert.equal(flightResult(score).won,false)
 }
})
test('paused input, live scoring and identity target; no state or credit change during idle wall time',()=>{
 const p=home(),f=createWildFlock(p),score=newFlight();let s
 for(let i=0;i<180;i++){move(p,1/60);s=f.step(p,1/60);scoreWildFlight(score,s,1/60,true)}
 const saved=observe(s);const seconds=score.time,inside=score.inside
 for(let i=0;i<12;i++){s=f.step(p,0,4);scoreWildFlight(score,s,.5,false)}
 assert.equal(s.target,s.slots[4]);assert.deepEqual(saved,observe(s));assert.equal(score.time,seconds);assert.equal(score.inside,inside)
 assert(inside>1&&inside<seconds);assert.equal(flightResult(score).won,true)
})
test('changing render rate does not steer or move the independently timed route',()=>{
 const a=home(),b=home(),fa=createWildFlock(a),fb=createWildFlock(b)
 const x=simulate(fa,a,5,30),y=simulate(fb,b,5,120)
 for(const [i,npc] of x.slots.entries()){assert(Math.abs(npc.lat-y.slots[i].lat)<1e-10);assert(Math.abs(npc.lon-y.slots[i].lon)<1e-10)}
})

test('a one-second cold first frame cannot make the squad jump ahead of the capped player',()=>{
 const p=home(),w=createWildFlock(p),score=newFlight()
 for(let i=0;i<9;i++){
  move(p,.32);const r=w.step(p,1);scoreWildFlight(score,r,1,true)
  assert(r.distance<12)
 }
 assert.equal(w.step(p,0).role,'member')
 assert(Math.abs(score.time-9*.32)<1e-9)
})

test('verified point bird guides a gentle turn with lag; a sudden peel-away restores autonomous bearing without a snap',()=>{
 const p=home(),w=createWildFlock(p),dt=1/60
 let r=simulate(w,p,2);p.speed=21;r=simulate(w,p,6);p.speed=18
 r=simulate(w,p,1);assert.equal(r.role,'leader')
 let initialYaw=p.yaw,prev=observe(r),maxStep=0,maxTurnRate=0
 for(let k=0;k<210;k++){
  p.yaw=initialYaw+Math.min(k,150)*dt*.052;move(p,dt);const prevCourse=r.course;r=w.step(p,dt)
  assert.equal(r.role,'leader')
  maxTurnRate=Math.max(maxTurnRate,Math.abs(r.course-prevCourse)/dt)
  maxStep=Math.max(maxStep,Math.hypot((r.slots[0].lat-prev[0][0])*M,(r.slots[0].lon-prev[0][1])*M*Math.cos(56*deg)))
  prev=observe(r)
 }
 assert(r.guiding);assert(r.course-r.baseCourse>.045);assert(Math.abs(p.yaw-r.course)>.004)
 assert(maxStep<.5);assert(maxTurnRate<.20)
 const influenced=Math.abs(r.course-r.baseCourse)
 p.yaw+=1.6;r=simulate(w,p,1.5);assert.equal(r.role,'solo');assert(!r.guiding)
 r=simulate(w,p,16);assert(Math.abs(r.course-r.baseCourse)<influenced*.15)
})

test('an established point bird can guide a modest bend in either direction without drifting off a parallel lane',()=>{
 for(const side of [-1,1]){
  const p=home();p.speed=20;p.yaw=-2.599;const f=createWildFlock(p);let s=simulate(f,p,2)
  p.speed=25;while(s.forward<1.4){move(p,1/60);s=f.step(p,1/60)}
  p.speed=20.65;s=simulate(f,p,1.4);assert.equal(s.role,'leader')
  const yaw=p.yaw,course=s.course
  for(let i=0;i<360;i++){
   p.yaw=yaw+side*17*deg*Math.min(1,(i+1)/55)
   move(p,1/60);s=f.step(p,1/60);assert.equal(s.role,'leader');assert(Math.abs(s.turnRate)<=.18)
  }
  assert(Math.abs(s.lateral)<3);assert(side*(s.course-course)>12*deg)
 }
})

test('only the threatened goose sidesteps a same-level overtake, banks and returns; no flock-wide motion from player yaw',()=>{
 const run=(fps,height,side)=>{
  const p=home();p.speed=20;const w=createWildFlock(p),dt=1/fps
  p.altitude+=height;p.lon+=side/(M*Math.cos(56*deg))
  let clearance=Infinity,between=Infinity,peak=Array(7).fill(0),s,initial,g
  for(let k=0;k<12*fps;k++){
   p.speed=20+Math.min(8,k/fps*2);move(p,dt);s=w.step(p,dt)
   if(!k)initial=observe(s)
   for(const q of s.slots){
    peak[q.id]=Math.max(peak[q.id],Math.abs(q.bank))
    if(q.id===1)clearance=Math.min(clearance,q.distance)
    for(const n of s.slots.slice(q.id+1))between=Math.min(between,Math.hypot(q.east-n.east,q.north-n.north,q.up-n.up))
   }
  }
  return {clearance,between,peak,end:observe(s),course:s.course,last:s.slots[1].bank}
 }
 for(const side of [-2,0,2]){
  const a=run(30,0,side),b=run(120,0,side),safe=run(120,12,side)
  assert(a.clearance>1.72&&b.clearance>1.72);assert(Math.abs(a.clearance-b.clearance)<.08)
  assert(Math.min(a.between,b.between)>3.6)
  assert(Math.max(...b.peak)>.19&&Math.max(...b.peak)<.6)
  assert(Math.max(...safe.peak)<.06)
  assert(b.peak.filter(x=>x>.16).length<=2)
  assert(Math.abs(b.last)<.08)
  assert.equal(b.course,safe.course)
 }
})
