const test=require('node:test'),assert=require('node:assert/strict')
const api=import('../experience/web/passage.mjs')
test('independent public birds re-use their own wind-relative pose at each drawing distance',async()=>{
 const {wildWingStroke}=await api
 const w={source:'teaching-simulation',windEastMps:6.73,windNorthMps:3.52},r={}
 const bird={id:0,heading:-1.255,bank:0}
 const head={...wildWingStroke(bird,1.425,w,r)}
 assert.equal(wildWingStroke(bird,1.425,w,r),r)
 assert.equal(wildWingStroke(bird,1.425,null,r),null)
 assert.equal(wildWingStroke(bird,1.425,{...w,source:'unknown'},r),null)
 assert.equal(wildWingStroke(bird,1.425,{...w,windNorthMps:NaN},r),null)
 const tail={...wildWingStroke({...bird,heading:bird.heading+Math.PI},1.425,w,r)}
 assert.ok(tail.glide>head.glide+.12)
 const bank={...wildWingStroke({...bird,bank:.38},1.425,w,r)}
 assert.ok(bank.glide<head.glide-.1)
 assert.equal(head.phase,tail.phase);assert.equal(head.phase,bank.phase)
 const phases=Array.from({length:7},(_,id)=>wildWingStroke({...bird,id},1.425,w,r).phase)
 assert.equal(new Set(phases).size,7)
})
