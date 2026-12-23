import test from 'node:test'
import assert from 'node:assert/strict'
import {RIISA as s,studyCell,studyLoader} from '../study-cover.mjs'
const n=s.width*s.height
const spin=()=>new Promise(r=>setImmediate(r))
test('north-up source centres and half-open edges',()=>{
 for(const [i,j] of [[0,0],[s.width-1,0],[0,s.height-1],[700,426],[s.width-1,s.height-1]])assert.equal(studyCell(s.west+(i+.5)/12000,s.north-(j+.5)/12000),j*s.width+i)
 assert.equal(studyCell(s.west,s.north),0)
 for(const p of [[s.east,s.north],[s.west,s.south],[NaN,58.5],[25,Infinity]])assert.equal(studyCell(...p),-1)
})
test('private, undeclared, distant, and high start never contact a source',async()=>{
 let calls=0
 for(const [flag,lon,lat,h] of [[false,25,58.5,40],['true',25,58.5,40],[true,24,58.5,40],[true,25,58.5,3900],[true,25,58.5,NaN]]){
  const b=studyLoader(flag,async()=>{calls++;return new Uint8Array(n)},()=>{});b.update(lon,lat,h,.1);await spin();assert.equal(b.classes,null);b.dispose()
 }
 assert.equal(calls,0)
})
test('prefetch, single request, atomic publish and release, no stale decode',async()=>{
 let finish,signal,writes=[]
 const raw=new Uint8Array(n);raw[studyCell(25,58.5)]=90
 const b=studyLoader(true,s=>{signal=s;return new Promise(r=>finish=r)},x=>writes.push(x))
 for(let i=0;i<20;i++)b.update(24.91,58.5,100,.02)
 await spin();assert.ok(signal);assert.equal(b.sample(25,58.5),0);finish(raw);await spin()
 assert.equal(writes.length,0);assert.equal(b.sample(25,58.5),0);assert.equal(b.classes,null)
 assert.ok(b.update(25,58.5,100,.1)>0);assert.deepEqual(writes,[raw]);assert.equal(b.sample(25,58.5),90);assert.equal(b.classes,raw)
 assert.equal(b.sample(s.east,58.5),0)
 b.update(25,58.5,3500,.1);assert.equal(writes.length,1);b.update(25,58.5,4500,.1);assert.deepEqual(writes,[raw,null]);assert.equal(b.classes,null)
 b.update(25,58.5,100,.1);await spin();b.update(14,58.5,100,.1);assert.ok(signal.aborted);finish(raw);await spin()
 assert.equal(b.sample(25,58.5),0);assert.equal(writes.length,2);b.dispose()
})
test('bad source never becomes observed, retries are bounded',async()=>{
 let nCall=0,time=0,writes=0;const b=studyLoader(true,async()=>{nCall++;return new Uint8Array(6)},()=>writes++,()=>time)
 for(const mark of [0,10,2000,2100,14000,45000,60000]){time=mark;b.update(25,58.5,440,.1);await spin()}
 assert.equal(nCall,3);assert.equal(writes,0);assert.equal(b.sample(25,58.5),0)
})

test('paused inspection publishes the arrived survey, no simulation steps or RAF loop',async()=>{
 let done,t=1200,ready=0,writes=0
 const b=studyLoader(true,()=>new Promise(r=>done=r),()=>writes++,()=>t,()=>ready++)
 const raw=new Uint8Array(n);raw[studyCell(25,58.5)]=90
 b.update(25,58.5,40,0,true);await spin();assert.equal(b.sample(25,58.5),0)
 done(raw);await spin();assert.equal(ready,1);assert.equal(writes,0)
 assert.equal(b.update(25,58.5,40,0,true),1);assert.equal(writes,1)
 assert.equal(b.sample(25,58.5),90);assert.equal(b.update(25,58.5,40,0,true),1)
 assert.equal(ready,1);b.update(0,0,40,0);assert.equal(b.sample(25,58.5),0)
})
test('non-inspection zero delta does not mean complete; real wall time still progresses',async()=>{
 let t=0;const b=studyLoader(true,async()=>new Uint8Array(n),()=>{},()=>t)
 b.update(25,58.5,50,0);await spin();assert.equal(b.update(25,58.5,50,0),0)
 t=150;const v=b.update(25,58.5,50,0);assert.ok(v>0&&v<.5)
 t=300;assert.ok(b.update(25,58.5,50,0)>v)
 b.dispose()
})
