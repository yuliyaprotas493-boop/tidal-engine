const test=require('node:test')
const assert=require('node:assert/strict')
const api=import('../experience/web/formation.mjs')
const wind={cross:8,tail:-4}
test('侧风使主鸟离队，反向操控与振翅可以追上',async()=>{
 const {newFlight,advanceFlight}=await api
 const s=newFlight()
 advanceFlight(s,6,0,false,wind,0)
 assert.ok(s.x>3.6&&!s.aligned&&s.gap>7)
 for(let i=0;i<50;i++)advanceFlight(s,.1,s.x>0?-1:0,s.gap>2,wind,0)
 assert.ok(s.aligned&&s.energy<100)
})
test('体力耗尽后无法连续冲刺，暂停冻结状态，松开恢复',async()=>{
 const {newFlight,advanceFlight}=await api
 const s=advanceFlight(newFlight(),7,0,true,wind,0)
 assert.ok(s.tired&&!s.boost)
 const before={...s}
 advanceFlight(s,0,1,true,wind,1)
 assert.deepEqual(s,before)
 advanceFlight(s,12,0,false,wind,0)
 assert.ok(!s.tired&&s.energy>24&&s.energy<=100)
})
test('通关同时要求跟群时间与终点队形，不操作不能自动获胜',async()=>{
 const {newFlight,advanceFlight,flightResult}=await api
 const idle=newFlight(),pilot=newFlight()
 for(let i=0;i<900;i++){
  const w={cross:10*Math.sin(i*.014),tail:5*Math.cos(i*.02)}
  advanceFlight(idle,.1,0,false,w,0)
  advanceFlight(pilot,.1,Math.abs(pilot.x)>1?-Math.sign(pilot.x):0,pilot.gap>4,w,0)
 }
 assert.equal(flightResult(idle).won,false)
 assert.equal(flightResult(pilot).won,true)
 assert.equal(flightResult({...pilot,aligned:false}).won,false)
})

test('整条教学航线可凭方向和振翅通关，关闭操控则会掉队',async()=>{
 const {newFlight,advanceFlight,flightResult}=await api
 const {passage,teachingRoute,passageWind}=await import('../experience/web/passage.mjs')
 const points=teachingRoute(),route=passage(points,(a,b,t)=>({
  lat:a.lat+t*(b.lat-a.lat),lon:a.lon+t*(b.lon-a.lon)
 }),5400000)
 const idle=newFlight(),pilot=newFlight()
 for(let i=1;i<=450;i++){
  const dt=i*88000
  const {yaw,bank}=route.at(+points[0].time+dt)
  const wind=passageWind(dt/3600000,yaw)
  advanceFlight(idle,.2,0,false,wind,bank)
  advanceFlight(pilot,.2,Math.abs(pilot.x)>1?-Math.sign(pilot.x):0,pilot.gap>4,wind,bank)
 }
 assert.equal(flightResult(idle).won,false)
 assert.equal(flightResult(pilot).won,true)
})
