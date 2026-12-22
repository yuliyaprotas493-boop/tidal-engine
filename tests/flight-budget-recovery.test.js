const {test}=require('node:test')
const assert=require('node:assert/strict')
const api=import('../experience/web/passage.mjs')
const run=(budget,n,delta)=>Array.from({length:n},(_,i)=>budget(typeof delta==='function'?delta(i):delta))

test('camera scale does not drop on two isolated startup stalls, but responds to recurring overload',async()=>{
 const {flightBudget}=await api,b=flightBudget()
 assert.ok(run(b,8,i=>i===1||i===5?.24:1/60).every(s=>s===1))
 run(b,176,i=>i%4===0?.14:1/60)
 assert.equal(b(0),.46)
})
test('one late frame per second does not indefinitely lock a recovered renderer at the lowest scale',async()=>{
 const {flightBudget}=await api,b=flightBudget()
 run(b,16,.12)
 assert.equal(b(0),.46)
 const scales=run(b,1200,i=>i%60===0?.065:1/60)
 assert.equal(scales.at(-1),1)
 assert.deepEqual([...new Set(scales)],[.46,.58,.7,.84,1])
})
test('30Hz without spare headroom does not switch scales; unsustainable probes back off',async()=>{
 const {flightBudget}=await api,b=flightBudget()
 run(b,16,.12)
 assert.ok(run(b,320,1/30).every(x=>x===.46))
 let s=.46,up=[]
 for(let i=0;i<1200;i++){
  const next=b(s>.46?.055:1/60)
  if(next>s)up.push(i)
  s=next
 }
 assert.ok(up.length>=2&&up.length<=3,`probe indices ${up}`)
 assert.ok(up[1]-up[0]>300)
})
