const test=require('node:test'), assert=require('node:assert/strict')
test('A held descent does not repeatedly dip and pull out over a smooth slope at long frame intervals',async()=>{
 const {advanceFlight}=await import('../experience/web/flight-dynamics.mjs')
 const {divePitchFloor}=await import('../experience/web/local-ground.mjs')
 for(const slope of [-.15,.09,.23]){
  // Free-flight SI state only, not an observed bird. Same inputs as the keyboard controller.
  const v=20,dt=.25,sub=1/60,p={altitude:11,airspeed:v,speed:v*Math.cos(.04),flightPitch:.04,vz:v*Math.sin(.04),yaw:0}
  let x=0,min=Infinity,variation=0,prev
  for(let i=0;i<72;i++){
   p.terrainPitchFloor=divePitchFloor(p.altitude,p.airspeed,p.flightPitch,d=>slope*(x+d),dt)
   for(let j=0;j<15;j++){advanceFlight(p,{lift:-1},sub);x+=p.speed*sub}
   min=Math.min(min,p.altitude-slope*x)
   if(i>=2)variation+=Math.abs(p.vz-prev)
   prev=p.vz
  }
  assert.ok(min>=6&&min<14,'must remain a near-ground flight without position clamping')
  assert.ok(variation<8,'held descent must settle rather than indefinitely alternate vertical speed: '+variation)
  const y=p.altitude;for(let j=0;j<90;j++)advanceFlight(p,{lift:1},sub)
  assert.ok(p.vz>3&&p.altitude>y+3,'Space still commands a real pull-up')
 }
})
