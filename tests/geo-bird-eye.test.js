const test=require('node:test'),assert=require('node:assert/strict')
const mods=async()=>[await import('../experience/flight-studio/lib/three.module.min.js'),await import('../experience/web/passage-camera.js')]
test('all yaw/pitch/roll combos keep the geographic bird fixed at the old screen composition',async()=>{
 const [T,{makeChaseArm}]=await mods(),arm=makeChaseArm(T),q=new T.Quaternion(),e=new T.Euler()
 for(const aspect of [.65,1,1.77,2.4])for(const heading of [-2,-.1,0,1,2.4])for(const pitch of [-.7,0,.43])for(const roll of [-.11,0,.14]){
  const opt={heading,pitch,roll,look:.12,rangeScale:1,aspect,dt:1/60};arm.reset();const f=arm.step(opt),range=.83*5.6*Math.max(1,1.24/aspect)
  const offset=f.anchor.clone().applyQuaternion(q.setFromEuler(e.set(pitch,-opt.look,roll,'YXZ')).invert())
  assert.ok(offset.distanceTo(new T.Vector3(0,-range*.058,-range))<1e-11)
  const east=f.anchor.x*Math.cos(heading)-f.anchor.z*Math.sin(heading),north=-f.anchor.x*Math.sin(heading)-f.anchor.z*Math.cos(heading)
  assert.ok(Math.hypot(east+f.eye.east,north+f.eye.north,f.anchor.y+f.eye.up)<1e-11)
 }
})
test('near obstacle retracts this frame, release is smooth, embedded bird is not moved',async()=>{
 const [T,{makeChaseArm}]=await mods(),arm=makeChaseArm(T),p={heading:0,pitch:0,roll:0,aspect:1.7,dt:1/60}
 const initial=arm.step(p).range,clipped=arm.step(p,()=>.45).range,firstClear=arm.step(p,()=>1).range
 assert.ok(clipped<initial*.45 && firstClear>clipped && firstClear<initial*.65)
 let f
 for(let i=0;i<120;i++)f=arm.step(p)
 assert.ok(Math.abs(f.range-initial)<.001)
 f=arm.step(p,(a,b)=>Math.hypot(a.east,a.up,a.north)<1?0:1);assert.ok(f.occluded&&f.valid&&f.range>4)
 f=arm.step(p,()=>0);assert.ok(f.occluded&&!f.valid)
})

test('near animal, distant marker and reticle share the same 3-D frame, including immediately after a collision',async()=>{
 const [T,{makeChaseArm,projectWorldOffset}]=await mods(),arm=makeChaseArm(T),v=new T.Vector3()
 for(const yaw of [0,.8,Math.PI/2,-2.9]){
  const f=arm.step({heading:yaw,aspect:1.6,pitch:.21,look:-.5,dt:.02},()=>.45),a=f.anchor
  assert.equal(projectWorldOffset(v,0,0,0,f),v);assert.equal(v.distanceTo(a),0)
  for(const m of [2,150]){
   projectWorldOffset(v,Math.sin(yaw)*m,5,Math.cos(yaw)*m,f)
   assert.ok(v.distanceTo(new T.Vector3(a.x,a.y+5,a.z-m))<1e-11)
  }
 }
 assert.ok(Number.isFinite(arm.step({heading:1,rangeScale:0,aspect:0,dt:NaN}).range))
})
