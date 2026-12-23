import test from 'node:test'
import assert from 'node:assert/strict'
import {gzipSync} from 'node:zlib'
import {sheets,sheetInfluence,sheetDistance2,surveyGround} from '../experience/web/survey-ground.mjs'
const V=class{set(x,y,z,w){Object.assign(this,{x,y,z,w})}}, Tex=class{dispose(){this.dead=true}}
const T={Vector3:V,Vector4:V,DataTexture:Tex}
test('public sheet camera weights preserve exact interiors and the two metre-spaced poses at the former streaming seam',()=>{
 for(const s of sheets){
  const lo=(s.w+s.e)/2,la=(s.n+s.s)/2;assert.equal(sheetInfluence(sheetDistance2(s,lo,la)),1)
  for(const sign of [-1,1])for(const axis of ['lat','lon']){
   const vals=[]
   for(let metres=0;metres<=1460;metres++){
    const lng=axis==='lon'?(sign<0?s.w:s.e)+sign*metres/s.metresLon:lo,
          lat=axis==='lat'?(sign<0?s.s:s.n)+sign*metres/111195:la
    vals.push(sheetInfluence(sheetDistance2(s,lng,lat)))
   }
   assert.equal(vals[0],1);assert.equal(vals[300],1)
   assert.equal(vals[1260],0);assert.equal(vals[1460],0)
   for(let i=1;i<vals.length;i++){assert.ok(vals[i]<=vals[i-1]);assert.ok(vals[i-1]-vals[i]<.00159)}
  }
 }
})
test('warm sheet stays active on reversal; first leaving the outer guard releases bytes only at zero visual influence', async()=>{
 const s=sheets[0],la=(s.n+s.s)/2,lo=(s.w+s.e)/2,n=s.W*s.H,u=(lo-15)/18,v=(la-51)/9,calls=[],old=globalThis.fetch
 const bytes=new Uint8Array(2*n);for(let y=0;y<s.H;y++)bytes[y*s.W]=100
 const packed=gzipSync(bytes);globalThis.fetch=async uri=>{calls.push(uri);return new Response(packed)}
 try{
  let ready;const staged=new Promise(r=>{ready=r}),un={},canvas={dataset:{}},api=surveyGround(T,un,canvas,true,ready),distance=(m)=>api.update(s.w-m/s.metresLon,la,true)
  distance(1600);distance(1290);distance(400);assert.equal(calls.length,0);distance(169);await staged;distance(169);assert.equal(calls.length,1)
  const tex=un.publicDEM.value
  for(const m of [1270,1150,990,810,600,310,180,175,170,300,500,900,1200,1430,1301,1290]){
   distance(m);const w=sheetInfluence(m*m);assert.ok(Math.abs(un.publicEncoding.value.z-w)<1e-12)
   assert.ok(Math.abs(api.sample(u,v,0)-(s.base+100*s.step)*w)<1e-8);assert.equal(calls.length,1);assert.ok(!tex.dead)
  }
  distance(1451);assert.equal(tex.dead,true);assert.equal(un.publicEncoding.value.z,0);assert.equal(api.sample(u,v,42),42)
  const pr=surveyGround(T,{},canvas,false);pr.update(lo,la,true);assert.equal(calls.length,1);pr.dispose();api.dispose()
 }finally{globalThis.fetch=old}
})

test('a restored survey surface keeps exact CPU data and sheds only its lost-generation GPU lifetime',()=>{
 const seen=[],Tex=class{constructor(data){this.data=data;this.releases=0;seen.push(this)}
  dispose(){this.releases++}}
 const s=sheets[0],n=s.W*s.H,dem=new Uint8Array(2*n).fill(23),tail=new Uint8Array(),c=new EventTarget();c.dataset={}
 const un={},world=surveyGround({...T,DataTexture:Tex},un,c,true,()=>{},{key:s.key,dem,tail})
 const tx=un.publicDEM.value,stub=seen[0]
 assert.equal(tx.data,dem);assert.equal(tx.releases,0)
 tx.needsUpdate=stub.needsUpdate=false;c.dispatchEvent(new Event('webglcontextlost'))
 assert.equal(tx.data,dem);assert.equal(un.publicDEM.value,tx);assert.equal(tx.needsUpdate,true)
 assert.equal(tx.releases,1);assert.equal(stub.releases,1);assert.equal(stub.needsUpdate,true)
 // The geodata streaming contract is unchanged; after real exit both new-generation
 // owners still get their normal teardown. No listener survives a disposed world.
 world.update(30,53,true);assert.equal(tx.releases,2);assert.equal(un.publicDEM.value,stub)
 world.dispose();const released=seen.map(t=>t.releases)
 c.dispatchEvent(new Event('webglcontextlost'));assert.deepEqual(seen.map(t=>t.releases),released)
})

test('loss preserves native study bytes; teardown unregisters the owner', async()=>{
 const {riisaStudyCover,RIISA}=await import('../experience/web/study-cover.mjs')
 const Tex=class{constructor(data){this.image={data};this.releases=0}dispose(){this.releases++}}
 const c=new EventTarget(),raw=new Uint8Array(RIISA.width*RIISA.height).fill(40)
 const api=riisaStudyCover({...T,DataTexture:Tex},true,()=>{},raw,c)
 const field=api.uniforms.studyCover,atlas=field.value
 c.dispatchEvent(new Event('webglcontextlost'))
 assert.equal(field.value,atlas);assert.equal(atlas.image.data,raw);assert.equal(atlas.releases,1)
 assert.equal(api.sample(24.97,58.49),40)
 api.update(30,53,25,.1);assert.equal(atlas.releases,2)
 const stub=field.value
 api.dispose();const n=stub.releases;c.dispatchEvent(new Event('webglcontextlost'))
 assert.equal(stub.releases,n);assert.equal(atlas.releases,2)
})

test('loss retains the orthophoto bitmap, real exit closes it once, shared terrain fallback stays foreign', async()=>{
 const {landReference}=await import('../experience/web/passage-land.js')
 const savedMap=globalThis.maps,decode=globalThis.createImageBitmap
 const c=new EventTarget();c.dataset={};const img={closed:0,close(){this.closed++}},empty={dispose(){throw Error('foreign fallback')}}
 const Tex=class{constructor(image){this.image=image;this.releases=0}dispose(){this.releases++}}
 const u={cover:{value:empty}};let done;const ready=new Promise(r=>{done=r})
 try{
  globalThis.createImageBitmap=async()=>img
  globalThis.maps={siteLand:{site:'riisa',webp:'UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEADMDOJaQAA3AA/v89WAAAAA=='}}
  const api=landReference({...T,Texture:Tex},u,{capabilities:{maxTextureSize:4096,getMaxAnisotropy:()=>1}},c,true,done,()=>{})
  api.update(24.97,58.49,true);await ready;const tx=u.fieldOptics.value
  c.dispatchEvent(new Event('webglcontextlost'));assert.equal(tx.releases,1);assert.equal(tx.image,img);assert.equal(img.closed,0);assert.equal(u.fieldOptics.value,tx)
  api.update(30,53,true);assert.equal(tx.releases,2);assert.equal(img.closed,1);assert.equal(u.fieldOptics.value,empty)
  api.dispose();c.dispatchEvent(new Event('webglcontextlost'));assert.equal(img.closed,1);assert.equal(tx.releases,2)
 }finally{if(savedMap===undefined)delete globalThis.maps;else globalThis.maps=savedMap;if(decode===undefined)delete globalThis.createImageBitmap;else globalThis.createImageBitmap=decode}
})

test('only saturated measured ground may omit the regional CPU fallback',()=>{
 const s=sheets[0],dem=new Uint8Array(2*s.W*s.H).fill(62),un={},canvas={dataset:{}};
 const api=surveyGround(T,un,canvas,true,()=>{},{key:s.key,dem,tail:new Uint8Array()});
 for(const opacity of [0,.5,.999999,1])for(const x of [-.01,0,.013,.021,.5,.979,.987,1.01]){
  un.publicEncoding.value.z=opacity;const u=s.x+x/s.ix,v=s.y+.5/s.iy,skip=api.coversFloor(u,v);
  assert.equal(skip,opacity===1&&x>.02&&x<.98);
  assert.equal(Math.fround(api.sample(u,v,376.031)),Math.fround(api.sample(u,v,skip?0:376.031)));
 }
 api.dispose();assert.equal(api.coversFloor(s.x+.5/s.ix,s.y+.5/s.iy),false);
 const closed=surveyGround(T,{},canvas,false);closed.update(24.98,58.48,true,23);assert.equal(closed.coversFloor(s.x+.5/s.ix,s.y+.5/s.iy),false);closed.dispose();
});
