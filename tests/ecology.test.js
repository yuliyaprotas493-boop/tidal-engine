const test = require('node:test')
const assert = require('node:assert/strict')
const ecology = import('../experience/flight-studio/ecology.mjs')

test('连续转弯保持间距，滑翔错峰，暂停冻结',async()=>{
 const {Flock}=await ecology
 for(const id of ['white-fronted-goose','barnacle-goose']){
  const group=new Flock(id)
  let staggered=false
  for(let i=0;i<900;i++){
   group.step(1/30,Math.sin(i/60))
   const birds=group.members
   if(birds.some(p=>p.glide>.8)&&birds.some(p=>p.glide<.2))staggered=true
   for(const p of birds)for(const q of birds.slice(p.i+1))
    assert.ok(Math.hypot(p.x-q.x,p.z-q.z)>1.6)
  }
  assert.ok(staggered)
  const before=JSON.stringify(group)
  group.step(0,1)
  assert.equal(JSON.stringify(group),before)
 }
})

test('开阔地搜寻，水面巡飞，手动控制优先',async()=>{
 const {fly}=await ecology
 const s={id:'rough-legged-hawk',x:0,z:0,h:400,clock:12,yaw:0,steer:0}
 const c={turn:0,lift:0,coast:false}
 for(const code of [40,80,10,0,30]){
  fly(s,.05,c,code)
  assert.equal(s.hover,[40,30].includes(code))
 }
 fly(s,.05,{...c,coast:true},40)
 assert.ok(!s.hover&&s.h<400)
 for(let i=0;i<5000;i++)fly(s,.05,{...c,lift:1,turn:1},40)
 assert.ok(!s.hover&&s.h===1500&&Number.isFinite(s.x+s.z))
})

test('负坐标取地块末格，缺块不推断生境',async()=>{
 const {sampleTile,groundAt}=await ecology
 const bytes=new Uint8Array(51200+640*640)
 bytes[51200+636*640+636]=90
 const grid={step:100,land:new Map([['3-3',sampleTile(bytes)]])}
 assert.equal(groundAt(grid,-1,-1),90)
 assert.equal(groundAt(grid,0,0),0)
})

test('停歇地排除积水、狭小和高干扰区域，无合适地点时不指定落点',async()=>{
 const {chooseSite}=await import('../experience/flight-studio/circuit.mjs')
 const a={cover:'草地',radius:4,grass:.9,disturbance:.1}
 const b={...a,grass:.8}
 assert.equal(chooseSite([{...a,cover:'水面'},{...a,radius:1},{...a,disturbance:.9}]),null)
 assert.equal(chooseSite([a,b],a),b)
})

test('七雁跨草地往返，航迹连续、保持间距并轮值警戒',async()=>{
 const {pose,period}=await import('../experience/flight-studio/circuit.mjs')
 const dist=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z)
 const stages=new Set()
 let prev
 for(let k=0;k<=period*200;k++){
  const flock=Array.from({length:7},(_,i)=>pose(k/100,i))
  stages.add(flock[0].stage)
  if(flock[0].stage==='草地停歇')assert.equal(flock[flock[0].watch].action,0)
  for(const [i,p] of flock.entries()){
   assert.ok(p.y>=0)
   if(prev)assert.ok(dist(prev[i],p)<.1)
   for(let j=0;j<i;j++)assert.ok(dist(flock[j],p)>1)
  }
  prev=flock
 }
 assert.equal(stages.size,7)
 assert.equal(pose(period,0).z-pose(0,0).z,8)
 assert.deepEqual(prev.map(p=>p.y),Array(7).fill(0))
})
