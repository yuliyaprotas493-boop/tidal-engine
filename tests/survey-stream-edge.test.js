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
