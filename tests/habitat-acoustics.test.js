const test=require('node:test'),assert=require('node:assert/strict')
const load=()=>import('../experience/web/passage-sound.js')
const state={manual:true,speed:21,clearance:6,yaw:0,side:0,
 weather:{source:'teaching-simulation',windEastMps:8,windNorthMps:0,gustMps:13,wetness:.35,rainMmH:3}}
test('private and missing weather never manufacture local wind, raindrops or habitat sound',async()=>{
 const {acousticScene:s}=await load()
 for(const cover of ['水面','森林','农田']){
  const a=s(state,cover,false),b=s({...state,weather:null},cover,true)
  assert.equal(a.air+a.foliage+a.ripple+a.rain,0)
  assert.equal(b.foliage+b.ripple+b.rain+Math.abs(b.windPan),0)
 }
 assert.equal(s({speed:120,manual:false},'森林',true).air,0)
})
test('ground response changes with actual cover, altitude and the same wind, not guessed local history',async()=>{
 const {acousticScene:s}=await load(),a=s(state,'森林',true),b=s(state,'水面',true)
 assert.ok(a.foliage>0&&a.ripple===0&&b.foliage===0&&b.ripple>0)
 assert.ok(a.rain>0&&b.rain>0&&a.windPan<0)
 assert.ok(s({...state,side:Math.PI},'森林',true).windPan>0)
 assert.equal(s({...state,weather:{...state.weather,rainMmH:0}},'森林',true).rain,0)
 for(const clearance of [null,undefined,NaN,Infinity]){
  const x=s({...state,clearance},'水面',true);assert.equal(x.ripple+x.rain,0)
 }
 assert.ok(s({...state,clearance:750},'森林',true).foliage<a.foliage*.02)
})

test('scripted teaching uses the public renderer’s simulated listener clearance, not scientific altitude',async()=>{
 const {acousticScene}=await load()
 const p={weather:{source:'teaching-simulation',windEastMps:5,windNorthMps:2,rainMmH:4},altitude:888};
 const quiet=acousticScene(p,'森林',true),near=acousticScene({...p,visualClearanceM:6},'森林',true),far=acousticScene({...p,visualClearanceM:400},'森林',true);
 assert.equal(quiet.rain,0);assert.ok(near.rain>far.rain*10);assert.equal(acousticScene({...p,visualClearanceM:6},'森林',false).rain,0)
})
