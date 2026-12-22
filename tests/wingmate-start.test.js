const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path')
const src=fs.readFileSync(path.join(__dirname,'../experience/web/passage-world.js'),'utf8')
const factory=src.match(/function lazyWingmates\(layer,early\)\{[\s\S]*?\n\}/)[0],turn=()=>new Promise(setImmediate)
function sample(packet){
 let made=0,loads=0,disposed=0,draws=0
 const result=[{nearWingmates:()=>{made++;return {draw(){draws++;return 1},hide(){},dispose(){disposed++}}}},new ArrayBuffer(4)]
 const lazy=Function('wingmatePacket','companionDither','return ('+factory+')')(()=>{loads++;return Promise.resolve(result)},'test')(null,packet?.(result))
 const draw=(pixels=80,inView=true)=>lazy.draw({},null,null,0,1/60,pixels,inView)
 return {lazy,draw,state:()=>[made,loads,draws,disposed]}
}
test('early transfer never builds before visible draw, never fetches twice, and releases a created rig',async()=>{
 const a=sample(result=>Promise.resolve(result));await turn()
 assert.deepEqual(a.state(),[0,0,0,0]);assert.equal(a.draw(90,false),0);assert.equal(a.draw(15),0)
 assert.deepEqual(a.state(),[0,0,0,0]);assert.equal(a.draw(),0);assert.deepEqual(a.state(),[0,0,0,0])
 await turn();assert.equal(a.draw(),1);a.lazy.dispose();assert.deepEqual(a.state(),[1,0,1,1])
})
test('a discarded scene cannot attach late detail, and an unavailable optional transfer leaves the proxy drawable',async()=>{
 const a=sample(),b=sample(()=>Promise.resolve(null))
 assert.equal(a.draw(),0);a.lazy.dispose()
 assert.equal(b.draw(),0);await turn();assert.equal(b.draw(),0)
 assert.deepEqual(a.state(),[0,1,0,0]);assert.deepEqual(b.state(),[0,0,0,0])
})
