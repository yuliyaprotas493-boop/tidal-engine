const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),{gzipSync}=require('node:zlib')
const web=path.join(__dirname,'../experience/web'),model=path.join(web,'../flight-studio/models/white-fronted-goose.glb')
const asset=fs.readFileSync(model),packed='data:application/gzip;base64,'+gzipSync(asset).toString('base64')
test('portable public bird: decode lazily and once; complete official GLB unchanged on native and fallback paths',async()=>{
 const {packedBirdURL}=await import('../experience/web/offline-bird.mjs'),original=globalThis.DecompressionStream
 for(const compat of [false,true]){
  const maps={packedBird:packed};let loads=0,n=0
  try{
   if(compat)globalThis.DecompressionStream=undefined
   else globalThis.DecompressionStream=class extends original{constructor(...a){super(...a);n++}}
   const url=packedBirdURL(maps,asset.length,async()=>{loads++;return import('../experience/web/vendor/fflate-gunzip-0.8.4.mjs')})
   assert.equal(maps.bird,undefined);assert.equal(n,0);assert.equal(loads,0)
   const p=url();assert.equal(p,url())
   const out=await Promise.all([p,url(),url()]);assert.equal(new Set(out).size,1)
   assert.equal(n,Number(!compat));assert.equal(loads,Number(compat))
   assert.ok(!('packedBird' in maps));assert.equal(maps.bird,await url())
   assert.deepEqual(Buffer.from(await (await fetch(maps.bird)).arrayBuffer()),asset)
   URL.revokeObjectURL(maps.bird)
  }finally{globalThis.DecompressionStream=original}
 }
})
test('incomplete GLB is rejected and never assigned to the renderer',async()=>{
 const {packedBirdURL}=await import('../experience/web/offline-bird.mjs'),maps={packedBird:packed}
 await assert.rejects(packedBirdURL(maps,asset.length+1)(),/不完整/);assert.equal(maps.bird,undefined)
})
