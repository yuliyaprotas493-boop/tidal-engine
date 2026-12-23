const {test}=require('node:test'),assert=require('node:assert/strict')
test('public visual wind reuses near geometry, anchors, and the still pipeline in calm or absent weather',async()=>{
 const T=await import('../experience/flight-studio/lib/three.module.min.js')
 const {drawWoodland}=await import('../experience/web/passage-woodland.js'),layers=[]
 const worldTime={value:11}
 const trees=drawWoodland(T,(g,v,f)=>{const m=new T.Mesh(g,new T.ShaderMaterial({uniforms:{worldTime},vertexShader:v,fragmentShader:f}));layers.push(m);return m},50,false,{
  grain:new Uint8Array(512*512),meta:new Uint8Array(416*2*4),floor:()=>0,eye:()=>0,cover:()=>0})
 const close=layers.find(m=>m.geometry===trees.closeGeom),initial=close.material
 const calm={windEastMps:0,windNorthMps:0,gustMps:0},air={windEastMps:6,windNorthMps:-2,gustMps:8}
 const count=close.geometry.index.count,materialOfOthers=layers.filter(m=>m!==close).map(m=>m.material)
 close.geometry.instanceCount=0;trees.foliageWind(air,.1);assert.equal(close.material,initial)
 close.geometry.instanceCount=1
 for(const w of [null,{},calm,{...air,gustMps:NaN}]){trees.foliageWind(w,.1);assert.equal(close.material,initial)}
 trees.foliageWind(air,.1);const active=close.material,u=active.uniforms.leafAir.value
 assert.notEqual(active,initial);assert.equal(active.uniforms.worldTime,worldTime)
 assert.equal(active.defines.LOCAL_FOLIAGE_BREEZE,1);assert.equal(initial.defines.LOCAL_FOLIAGE_BREEZE,undefined)
 assert.ok(u.x>0&&u.y<0&&u.z>0);const frozen=u.toArray();trees.foliageWind(air,0);assert.deepEqual(u.toArray(),frozen)
 const reverse={...air,windEastMps:-6,windNorthMps:2};trees.foliageWind(reverse,.03);assert.ok(u.x>0&&u.x<frozen[0],'branch response does not jump with direction');assert.ok(u.w>frozen[3])
 trees.foliageWind(null,1);assert.equal(close.material,initial);trees.foliageWind(air,.1);assert.equal(close.material,active)
 const originalCount=layers.length;assert.equal(close.geometry.index.count,count);assert.deepEqual(layers.filter(m=>m!==close).map(m=>m.material),materialOfOthers)
 let disposed=0;active.addEventListener('dispose',()=>disposed++);trees.disposeWind();trees.disposeWind()
 assert.equal(close.material,initial);assert.equal(disposed,1);assert.equal(layers.length,originalCount)
})
