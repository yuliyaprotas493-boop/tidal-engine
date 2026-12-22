const {test}=require('node:test')
const assert=require('node:assert/strict')
const api=import('../experience/web/passage.mjs')
test('slow modes retain literal original budget, balanced prioritises readable CSS pixels',async()=>{
 const {flightResolution:s}=await api
 assert.deepEqual(s(800,450,1,.46,'speed'),[368,207])
 assert.deepEqual(s(800,450,1,.46,'auto'),[576,324])
 assert.deepEqual(s(800,450,1,.46,'detail'),[800,450])
 assert.deepEqual(s(800,450,1,.46,'speed',true),[800,450])
 assert.deepEqual(s(800,450,1,1),[800,450])
})
test('DPR, 1080p/long-edge caps, orientation, and monotone auto scale',async()=>{
 const {flightResolution:s}=await api
 assert.deepEqual(s(390,720,3,.46,'detail'),[1060,1957])
 assert.deepEqual(s(390,720,2.625,.46,'speed'),[386,713])
 assert.deepEqual(s(1920,1080,2,.46,'detail'),[1920,1080])
 assert.deepEqual(s(2160,3840,3,1,'detail'),[1080,1920])
 for(const dims of [[800,450,1],[390,720,2.625],[1920,1080,2],[2560,720,1]]){
  let prev=0
  for(const b of [.46,.58,.7,.84,1]){
   const [w,h]=s(...dims,b);assert(w>=prev);prev=w
   assert(Math.abs(w/h-dims[0]/dims[1])<.01)
   assert(w*h<=1300000+2200)
  }
 }
})
test('balanced extreme-load guard avoids silent permanent low mode; manual capture remains sharp',async()=>{
 const {flightPixelRelief,flightResolution}=await api,e=flightPixelRelief()
 const read=(n,s,k)=>{let v;while(n--)v=e(s,k);return v}
 assert.equal(read(6,.5,.46),false)
 assert.equal(read(65,.03,.46),false)
 assert.equal(read(32,.14,.46),true)
 assert.deepEqual(flightResolution(800,450,1,.46,'auto',false,true),[368,207])
 assert.deepEqual(flightResolution(800,450,1,.46,'detail',false,true),[800,450])
 assert.deepEqual(flightResolution(800,450,1,.46,'auto',true,true),[800,450])
 assert.equal(read(12,0,.46),true)
 assert.equal(read(1,.017,.7),false)
})

test('large is an explicit 1440p-class raster, never an automatic or hidden capture upgrade',async()=>{
 const {flightResolution:s}=await api
 assert.deepEqual(s(2560,1440,1,.46,'large'),[2560,1440])
 assert.deepEqual(s(3840,2160,2,.46,'large'),[2560,1440])
 assert.deepEqual(s(2160,3840,1,1,'large',true),[1440,2560])
 assert.deepEqual(s(2560,1440,1,.46,'detail'),[1920,1080])
 assert.deepEqual(s(2560,1440,1,.46,'auto',true),[1920,1080])
 assert.deepEqual(s(800,450,1,.46,'large'),[800,450])
 assert.deepEqual(s(390,720,3,.46,'auto'),s(390,720,3,.46))
 assert.deepEqual(s(5120,900,1,.46,'large'),[2880,506])
})
