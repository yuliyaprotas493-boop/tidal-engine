const test=require('node:test')
const assert=require('node:assert/strict')
const api=import('../experience/web/passage-sea.js')
test('公开海面上下文仅覆盖显示层中的明确海域，零值和已有观测不变',async()=>{
 const {applySea}=await api
 const width=3600,height=3000,size=width*height
 const raw=new Uint8Array(size),wet=new Uint8Array(size),layers=new Uint32Array(size)
 const at=(lat,lon)=>Math.floor((60-lat)*height/9)*width+Math.floor((lon-15)*width/18)
 const baltic=at(56.3,19.3),interior=at(55.9,23.6),gotland=at(57.45,18.51)
 const observed=at(56.31,19.31)
 raw[observed]=40;wet[observed]=64;layers[observed]=42
 assert.equal(applySea(raw,wet,layers,87,width,height),true)
 assert.equal(raw[baltic],0)  // unknown in the user's source/HUD
 assert.deepEqual([wet[baltic],layers[baltic]],[48,87])
 for(const i of [interior,gotland])assert.deepEqual([wet[i],layers[i]],[0,0])
 assert.deepEqual([raw[observed],wet[observed],layers[observed]],[40,64,42])
 assert.equal(applySea(raw,wet,layers,87,1800,1500),false)
})

