import {test} from 'node:test';
import assert from 'node:assert/strict';
import {grassOptics} from '../experience/web/passage-land.js';
const turn=()=>new Promise(r=>setTimeout(r,12));
test('missing public pack, lost network, HTTP refusal, missing image decoder and cancelled decode do not replace the active original terrain',async t=>{
 for(const scenario of ['unpacked','network','404','no-bitmap','abort']){
  await t.test(scenario,async t=>{
   let replies=0,ready=0,disposals=0;let complete;
   const old={image:{data:new Uint8Array(512*512*2)},dispose(){disposals++}};
   const un={swardReady:{value:0},grainMap:{value:old}};
   t.mock.method(globalThis,'fetch',async function(path,opts){replies++;
    if(scenario==='network')throw new TypeError('offline');
    if(scenario==='abort')return new Promise((resolve,reject)=>{complete=true;opts.signal.addEventListener('abort',()=>reject(new DOMException('Aborted','AbortError')))});
    if(scenario==='404')return new Response(null,{status:404});
    return new Response(new Uint8Array([0,1]),{status:200});
   });
   const loader=grassOptics({},un,old,scenario==='unpacked'?{}:{swardRelief:'data:application/octet-stream,00'},()=>ready++);
   assert.doesNotThrow(()=>loader.request());loader.request();
   if(scenario==='abort'){assert.ok(complete);loader.dispose()}await turn();
   assert.equal(replies,scenario==='unpacked'?0:1);
   assert.strictEqual(un.grainMap.value,old);assert.equal(un.swardReady.value,0);assert.equal(disposals,0);assert.equal(ready,0);
   loader.request();await turn();assert.equal(replies,scenario==='unpacked'?0:1);
   loader.dispose();assert.strictEqual(un.grainMap.value,old);
  });
 }
});
