const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path')
const base=path.join(__dirname,'../experience/web')
const id=[1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1]
function fixture(malformed=false){
 const root={matrixWorld:{elements:[...id.slice(0,12),3,0,-5,1]}}
 const bones=Array.from({length:62},(_,i)=>({name:'b'+i,parent:i===0?root:null,children:[],matrixAutoUpdate:true,matrixWorldAutoUpdate:true}))
 for(let i=1;i<bones.length;i++){bones[i].parent=bones[i-1];bones[i-1].children.push(bones[i])}
 const times=Float32Array.from({length:41},(_,n)=>n/40)
 const clips=['FlightBeat','FlightGlide'].map((name,clip)=>({name,duration:1,tracks:bones.flatMap((b,i)=>[['position',3],['quaternion',4],['scale',3]].map(([type,n])=>({
  name:b.name+'.'+type,times,getInterpolation:()=>2301,values:Float32Array.from({length:41*n},(_,v)=>type==='scale'?1:type==='quaternion'?+(v%4===3):v%3===0&&i===0?times[Math.floor(v/n)]*(clip?3:1):0)
 })))}))
 const sk={bones,boneInverses:bones.map(()=>({elements:id})),boneMatrices:new Float32Array(1024),update(){},boneTexture:{}}
 if(malformed)bones[0].children.push({})
 return {clips,sk}
}
test('Rust reads original clip times, propagates world transform and skips inactive slots',async()=>{
 const {createPoseGroup}=await import('../experience/web/wingmate-pose.mjs')
 const w=(await WebAssembly.instantiate(fs.readFileSync(path.join(base,'wingmate-pose.wasm')))).instance.exports
 const a=fixture(),b=fixture(),g=createPoseGroup(w,a.clips),old=a.sk.update
 assert.equal(g.pose(a.sk,.25,.75,.5),true);assert.equal(g.pose(b.sk,.5,0,0),true);a.sk.update()
 for(let j=0;j<62;j++){assert.equal(a.sk.boneMatrices[j*16+12],4.25);assert.equal(b.sk.boneMatrices[j*16+12],3.5);assert.equal(a.sk.boneMatrices[j*16+14],-5)}
 const hidden=b.sk.boneMatrices.slice()
 assert.equal(g.pose(a.sk,.5,.75,1),true);a.sk.update();assert.equal(a.sk.boneMatrices[12],5.25);assert.deepEqual(b.sk.boneMatrices,hidden)
 assert.equal(g.pose(a.sk,NaN,0,0),false);assert.equal(a.sk.update,old);assert.equal(a.sk.bones[0].matrixAutoUpdate,true)
})
test('incompatible attachments, clips or unavailable binary leave original Three methods untouched',async()=>{
 const {createPoseGroup}=await import('../experience/web/wingmate-pose.mjs')
 const w=(await WebAssembly.instantiate(fs.readFileSync(path.join(base,'wingmate-pose.wasm')))).instance.exports
 for(const invalid of ['extra child','truncated curve']){
  const {sk,clips}=fixture(invalid==='extra child')
  if(invalid==='truncated curve')clips[0].tracks[0].times=clips[0].tracks[0].times.subarray(1)
  const old=sk.update,g=createPoseGroup(w,clips);assert.equal(g.pose(sk,0,0,0),false);assert.equal(sk.update,old);assert(sk.bones.every(b=>b.matrixAutoUpdate))
 }
})

test('idle preparation does not take over the mixer, palette, or any bones before a visible draw',async()=>{
 const {createPoseGroup}=await import('../experience/web/wingmate-pose.mjs')
 const w=(await WebAssembly.instantiate(fs.readFileSync(path.join(base,'wingmate-pose.wasm')))).instance.exports
 const {sk,clips}=fixture(),old=sk.update,g=createPoseGroup(w,clips),rest=sk.boneMatrices.slice()
 assert.equal(g.warm(sk),true);assert.equal(sk.update,old);assert.deepEqual(sk.boneMatrices,rest);assert(sk.bones.every(b=>b.matrixAutoUpdate&&b.matrixWorldAutoUpdate))
 assert(g.pose(sk,.25,.75,.5));assert.notEqual(sk.update,old);sk.update();assert.equal(sk.boneMatrices[12],4.25);g.dispose();assert.equal(sk.update,old)
})
