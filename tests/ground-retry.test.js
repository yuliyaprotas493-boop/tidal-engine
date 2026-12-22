const test=require('node:test')
const assert=require('node:assert/strict')
test('detail tile recovery stays local, bounded and offline-safe',async t=>{
 const {localGround}=await import('../experience/web/local-ground.mjs')
 let now=0,draws=0
 const calls=[],images=[]
 const replace=(k,v)=>{
  const old=Object.getOwnPropertyDescriptor(globalThis,k)
  Object.defineProperty(globalThis,k,{value:v,configurable:true})
  t.after(()=>{if(old)Object.defineProperty(globalThis,k,old);else delete globalThis[k]})
 }
 const context={clearRect(){},drawImage(){draws++},getImageData(){return {data:new Uint8Array(480*480*4)}}}
 const doc={hidden:false,createElement:()=>({getContext:()=>context})},net={onLine:true}
 replace('document',doc);replace('navigator',net);replace('performance',{now:()=>now})
 replace('Image',class{constructor(){images.push(this)}set src(url){calls.push(url)}})
 class V{set(){}setComponent(){}getComponent(){return 1}}
 const ground=localGround({DataTexture:class{dispose(){}},Vector2:V,Vector4:V}, {dataset:{}})
 const update=(u=.36,v=.5)=>ground.update(u,v,.016)
 update();const initial=calls.length
 assert.equal(initial,1)
 const image=images[0];image.onerror()
 now=999;update();assert.equal(calls.length,initial)
 now=1000;net.onLine=false;update();net.onLine=true;doc.hidden=true;update()
 assert.equal(calls.length,initial)
 doc.hidden=false;update();assert.equal(new URL(calls.at(-1)).search,'?retry=1')
 for(let i=0;i<8;i++)update()
 assert.equal(calls.length,initial+1)
 image.naturalWidth=1500;image.naturalHeight=1;image.onload()
 now=5000;update();assert.equal(new URL(calls.at(-1)).search,'?retry=2')
 image.onerror();now+=60000;update()
 assert.equal(calls.length,3);assert.equal(draws,0)
 // Once the view changes, do not spend retries on the old area. No work after dispose.
 update(.65,.55);const n=calls.length;assert.ok(n>3)
 const active=images.at(-1);active.onerror();update(.85,.85);const moved=calls.length
 now+=60000;update(.85,.85);assert.equal(calls.length,moved)
 ground.dispose();const closed=calls.length;active.onerror();update(.65,.55)
 assert.equal(calls.length,closed)
 // Embedded packs stay offline regardless of the module URL scheme. No coordinate-based URL.
 replace('maps',{})
 const embedded=localGround({DataTexture:class{dispose(){}},Vector2:V,Vector4:V},{dataset:{}})
 embedded.update(.36,.5,.1);embedded.update(.85,.85,.1);assert.equal(calls.length,closed);embedded.dispose()
})
