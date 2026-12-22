const {test}=require('node:test'),assert=require('node:assert/strict')
test('score stays silent until consent, preserves the two original day / escort cues and can always stop',async()=>{
 const {flightScore}=await import('../experience/web/passage-score.js')
 const made=[],calls=[];const old=[global.requestAnimationFrame,global.cancelAnimationFrame]
 try{
  global.requestAnimationFrame=()=>1;global.cancelAnimationFrame=()=>{}
  const score=flightScore({source:k=>k,create:k=>{made.push(k);return {volume:0,play(){calls.push('play:'+k);return Promise.resolve()},pause(){calls.push('pause:'+k)}}}})
  score.scene(.5,false,12);assert.deepEqual(made,[])
  score.gate(true);assert.equal(score.key,'sun');assert.deepEqual(made,['sun'])
  score.scene(.12,false,17);assert.equal(score.key,'home');score.scene(.6,false,11);assert.equal(score.key,'sun')
  score.scene(.6,true,11);assert.equal(score.key,'home');score.next();assert.equal(score.key,'sun');score.scene(-.1,true,22);assert.equal(score.key,'sun')
  score.reset();assert.equal(score.key,'home');score.gate(false);assert.equal(score.key,null);assert.deepEqual(new Set(made),new Set(['sun','home']));assert.ok(calls.includes('pause:sun')&&calls.includes('pause:home'))
 }finally{[global.requestAnimationFrame,global.cancelAnimationFrame]=old}
})
test('the single-file public teaching experience does not request an absent score or fetch an external fallback',async()=>{
 const {flightScore}=await import('../experience/web/passage-score.js');let count=0
 const score=flightScore({source:()=>null,create(){count++;throw Error('should not load')}})
 score.gate(true);assert.equal(score.failed,'sun');assert.equal(count,0)
})
