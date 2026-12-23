const {test}=require('node:test'),assert=require('node:assert/strict')
const get=()=>import('../experience/web/forest-pilot.mjs')
const M=111195
test('shared timber broad phase matches authoritative tapered solids; open crowns, upper air and private flight stay free',async()=>{
 const {makeFlockTimber,makeTreeSweep}=await get()
 let builds=0;const floor=()=>90,stem={H:14,R:3.5,g:89,sp:2,phase:.28,id:'fork'},field={around(){builds++;return [{s:stem,x:0,z:-5},{s:{...stem,id:'next',sp:0},x:6,z:-5}]}}
 const p={lat:58,lon:25,heightM:95},index=makeFlockTimber(field,floor),query=index(p,true,0)
 assert.equal(builds,1);assert.equal(index(p,false),null);assert.equal(index({...p,heightM:200},true),null);assert.equal(builds,1)
 const precise=makeTreeSweep(p,field,floor,false,true);let hits=0,free=0
 for(const r of [.34,.52,1.02])for(let x=-6;x<=8;x+=.75)for(const y of [0,5,12]){
  const a={east:x,up:y,north:0},b={east:x+.5,up:y+.05,north:13}
  const actual=precise(a,b,r),fast=query(a,b,r);assert.ok(Math.abs(actual-fast)<1e-7);if(fast<1)hits++;else free++
 }
 assert(hits&&free);const after=builds;for(let i=0;i<7;i++)index(p,true,.3)
 assert.equal(builds,after,'7 birds reuse the same local stem list')
})
test('late woodland information does not relocate birds or use player yaw, nor does the forest filter edit any research input',async()=>{
 const {createWildFlock}=await import('../experience/web/wild-flock.mjs')
 const start={lat:58,lon:24,altitude:100,speed:17,yaw:.05},p={...start,altitude:180,yaw:0},q={...p,yaw:-1.75},a=createWildFlock(start),b=createWildFlock(start)
 let last
 for(let i=0;i<230;i++){
  // A newly arrived obstacle covering the nominal lane. Polarised synthetic
  // directional test, not vegetation data: it exercises late-attachment safety.
  const wood=i<80||i>160?null:()=>((A,B)=>B.east-A.east<.5?.2:1)
  const A=a.step(p,1/30,null,()=>90,wood),B=b.step(q,1/30,null,()=>90,wood)
  for(const x of A.slots){const y=B.slots[x.id];assert.equal(x.lon,y.lon);assert.equal(x.lat,y.lat)
   if(last){const old=last[x.id],d=Math.hypot((x.lon-old.lon)*M*Math.cos(x.lat*Math.PI/180),(x.lat-old.lat)*M,x.altitude-old.altitude);assert(d<.67,'no mid-flight lane warp')}
  }last=A.slots.map(x=>({...x}))
 }
 assert.equal(p.altitude,180);assert.equal(q.yaw,-1.75)
})
test('empty low lake and high cruise at slow display rates keep the original autonomous route exactly; no heading goes to the player',async()=>{
 const {createWildFlock}=await import('../experience/web/wild-flock.mjs')
 for(const altitude of [118,1200])for(const dt of [.033,.2]){
  const A=createWildFlock({lon:25,lat:58,altitude,speed:18,yaw:0}),B=createWildFlock({lon:25,lat:58,altitude,speed:18,yaw:0})
  const p={lon:25,lat:58,altitude,yaw:1.13,speed:18};for(let i=0;i<100;i++){
   const a=A.step(p,dt,null,()=>100),b=B.step(p,dt,null,()=>100,()=>null)
   for(const x of a.slots){const y=b.slots[x.id];assert.deepEqual([x.lat,x.lon,x.altitude,x.yaw],[y.lat,y.lon,y.altitude,y.yaw])}
  }
 }
})
