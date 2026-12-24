import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {gunzipSync,gzipSync} from 'node:zlib'
import {koeruCropCell,koeruCropVeto} from '../experience/web/study-cover.mjs'
const zip=await readFile(new URL('../experience/web/koeru-crop-root.bin.gz',import.meta.url))
const bits=gunzipSync(zip)
const uv=(lon,lat)=>[(lon-15)/18,(lat-51)/9]
const crop=uv(25.980792621709146,59.0036872161518)
const meadow=uv(26.008237063525453,58.993462828770795)
const road=uv(26.0383245,58.9584873),start=uv(26,59),riisa=uv(24.986125,58.486291666667)
test('one-bit candidate is bounded and conservative, no invented class',()=>{
 assert.equal(zip.byteLength,5144)
 assert.equal(bits.byteLength,176640)
 assert.equal(Array.from(bits).reduce((sum,k)=>sum+k.toString(2).replaceAll('0','').length,0),63542)
 const read=p=>{let i=koeruCropCell(...p);return i<0?0:(bits[i>>3]>>(i&7))&1}
 assert.equal(read(crop),1)
 for(const p of [meadow,road,start,riisa])assert.equal(read(p),0)
 for(const p of [[NaN,0],[0,0],uv(26.058,59),uv(25.98,58.945)])assert.equal(koeruCropCell(...p),-1)
})
test('lazy CPU only, no default/private/offline fallback fetch, late map is discarded',async()=>{
 const original=globalThis.fetch
 let calls=0,staged=0
 globalThis.maps={koeruCropRoot:'data:application/gzip;base64,'+zip.toString('base64')}
 globalThis.fetch=async()=>{calls++;return new Response(zip)}
 try{
  assert.equal(koeruCropVeto(false,()=>{}),null)
  const c=koeruCropVeto(true,()=>staged++)
  assert.ok(c)
  assert.equal(c.update(25.9807926,59.0036872,12,false),false);assert.equal(calls,0);assert.equal(c.test(...crop),false)
  assert.equal(c.update(24.986125,58.48629,12,true),false);assert.equal(calls,0)
  c.update(25.9807926,59.0036872,12,true)
  for(let i=0;i<50&&staged===0;i++)await new Promise(r=>setTimeout(r,5))
  assert.equal(calls,1);assert.equal(staged,1)
  assert.equal(c.update(25.9807926,59.0036872,12,true),true);assert.equal(c.test(...crop),true)
  for(const p of [meadow,road,start,riisa])assert.equal(c.test(...p),false)
  c.update(25.9807926,59.0036872,12,false);assert.equal(c.test(...crop),false)
  c.dispose()
  globalThis.maps={};assert.equal(koeruCropVeto(true,()=>{}),null)
  delete globalThis.maps;assert.equal(koeruCropVeto(true,()=>{}),null)
  assert.equal(calls,1)
 }finally{delete globalThis.maps;globalThis.fetch=original}
})

test('damaged, short, oversized or incorrect-hash gzip fails closed',async()=>{
 const original=globalThis.fetch,wrong=Buffer.from(bits);wrong[0]^=1
 globalThis.maps={koeruCropRoot:'data:fake'}
 const cases=[new Uint8Array([1,2,3]),gzipSync(bits.subarray(0,bits.length-1)),gzipSync(Buffer.alloc(bits.length+1)),gzipSync(wrong)]
 try{
  for(const body of cases){
   globalThis.fetch=async()=>new Response(body)
   let stages=0
   const c=koeruCropVeto(true,()=>stages++);c.update(25.98079,59.00368,12,true)
   await new Promise(r=>setTimeout(r,80))
   assert.equal(c.update(25.98079,59.00368,12,true),false);assert.equal(stages,0);assert.equal(c.test(...crop),false);c.dispose()
  }
 }finally{delete globalThis.maps;globalThis.fetch=original}
})
test('platform lacking gzip support does not request the optional mask',()=>{
 const prev=globalThis.DecompressionStream;globalThis.DecompressionStream=undefined
 globalThis.maps={koeruCropRoot:'data:fake'}
 try{assert.equal(koeruCropVeto(true,()=>{}),null)}
 finally{globalThis.DecompressionStream=prev;delete globalThis.maps}
})
