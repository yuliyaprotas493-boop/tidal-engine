const {test}=require('node:test'),assert=require('node:assert/strict')
const M=111195, R=Math.PI/180
async function flight({hz=60,low=false,hurt=false,detach=false,twice=false}={}){
 const {createWildFlock}=await import('../experience/web/wild-flock.mjs')
 const p={lat:58.4,lon:24.9,altitude:495,yaw:0,speed:20,clearance:low?12:395},w=createWildFlock(p)
 const dt=1/hz, mlon=M*Math.cos(p.lat*R);let s=w.step(p,0,5),mode=0,whenLead=0,idx=[],dmin=Infinity,dcomp=Infinity,past,maxStep=0,first,after,times=[],credited=0,changedPoint=0
 let swingStarted=false
 for(let i=0;i<75*hz;i++){
  if(!mode&&s.role==='member')mode=1
  if(mode===1&&s.forward>2.2)mode=2
  if(mode===2&&s.role==='leader'){if(!whenLead)whenLead=s.time;if(s.time-whenLead>2.7)mode=3}
  if(mode===3&&s.forward< -4)mode=4
  p.speed=mode===1?23.6:mode===3?16.5:20
  const yaw=s.course+Math.max(-.13,Math.min(.13,(2.8-s.lateral)*.045||0));p.yaw=(hurt&&mode===3||detach&&swingStarted)?yaw+2.1:yaw
  p.lat+=dt*p.speed*Math.cos(p.yaw)/M;p.lon+=dt*p.speed*Math.sin(p.yaw)/mlon
  s=w.step(p,dt,5)
  assert.equal(s.target.id,5,'reticle cannot command the role')
  if(idx.at(-1)!==s.relay.phase){idx.push(s.relay.phase);times.push(s.time)}
  if(s.relay.phase==='exchange'){swingStarted=true;
   if(!first)first=s.slots.slice(0,2).map(q=>q.north*Math.cos(s.course)+q.east*Math.sin(s.course))
   for(let a=0;a<6;a++)for(let b=a+1;b<7;b++){
    const q=s.slots[a],n=s.slots[b],v=Math.hypot(q.east-n.east,q.north-n.north,q.up-n.up);dmin=Math.min(dmin,v)
    if(a===0&&b===1)dcomp=Math.min(dcomp,v)
   }
   if(past)for(let k=0;k<7;k++)maxStep=Math.max(maxStep,Math.hypot((s.slots[k].lon-past[k][0])*mlon,(s.slots[k].lat-past[k][1])*M,(s.slots[k].altitude-past[k][2]))/dt)
  }
  past=s.slots.map(q=>[q.lon,q.lat,q.altitude])
  if(s.relay.point)changedPoint=1
  if(s.relay.count>credited){
   credited=s.relay.count; if(twice&&credited===1){mode=1;whenLead=0;continue}
   after=s.slots.slice(0,2).map(q=>q.north*Math.cos(s.course)+q.east*Math.sin(s.course));break
  }
 }
 if(detach){assert.equal(s.relay.count,0);assert(changedPoint);return}
 if(twice){assert.equal(s.relay.count,2);assert.equal(s.relay.point,0);return}
 if(low||hurt){assert.equal(s.relay.count,0);assert(!idx.includes('exchange'));return}
 assert.deepEqual(idx,['idle','offered','exchange','idle']);assert.equal(s.relay.point,1)
 assert(first[0]>first[1]+1.0&&after[1]>after[0]+2)
 assert(dmin>2.3&&dcomp>4&&maxStep<27,[dmin,dcomp,maxStep].join(','))
 for(let k=0;k<21;k++){const before=s.time;s=w.step(p,0,3);assert.equal(s.time,before);assert.equal(s.relay.count,1)}
 return {dmin,dcomp,maxStep,times}
}
test('the player can actually yield to a DIFFERENT bird; they pass on separate arcs, identities survive tracking and pause',async()=>{
 const at=[];for(const hz of [15,30,60,120])at.push(await flight({hz}))
 assert(Math.abs(at[0].times[2]-at[3].times[2])<.35);assert(Math.max(...at.map(r=>r.times[3]-r.times[2]))<5.09)
})
test('no exchange on low flight or a sharp peel-away',async()=>{await flight({low:true});await flight({hurt:true})})

test('the partners can exchange back; abandoning a pending physical exchange scores nothing',async()=>{await flight({twice:true});await flight({detach:true})})
