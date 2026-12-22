const test=require('node:test'),assert=require('node:assert/strict')
test('俯冲按真实驾驶器限幅拉起，无输入干扰高空，接近平地不靠改写位置',async()=>{
const {advanceFlight}=await import('../experience/web/flight-dynamics.mjs')
const {divePitchFloor}=await import('../experience/web/local-ground.mjs')
const clamp=(n,a,b)=>Math.max(a,Math.min(b,n))
function run(name,grade,h0,a0,dt,trigger=0){
 let x=0,h=h0,p=a0, min=Infinity,peakRise=0,hardClamps=0,first=null, changes=0,worldFloor
 const V=43,state={altitude:h0,airspeed:43,flightPitch:a0,speed:43*Math.cos(a0),yaw:0}
 for(let t=0;t<9;t+=dt){
  const g=grade(x);worldFloor=divePitchFloor(h,state.airspeed,p,d=>grade(x+d),dt);if(worldFloor!=null&&first===null)first=+(h-g).toFixed(2)
  state.terrainPitchFloor=worldFloor
  advanceFlight(state,{viewPitch:-1.22,viewHeading:0},dt)
  x+=state.speed*dt;h=state.altitude;p=state.flightPitch;min=Math.min(min,h-grade(x));if(h-grade(x)<5.88)hardClamps++

 }
 return {min,hardClamps,first}
}
const flat=x=>12,ramp=x=>12+Math.max(0,x-25)*.29
for(const dt of [1/120,1/30,1/12,.16,.30]){
 for(const [name,g] of [['flat',flat],['rising',ramp]]){const q=run(name,g,125,-1.15,dt);assert.ok(q.min>=5.95);assert.equal(q.hardClamps,0);assert.ok(q.first<105&&q.first>20)}
}
assert.equal(divePitchFloor(2900,43,-1.19,()=>1300),null)
assert.equal(divePitchFloor(0,43,NaN,()=>0),null)

})
