// The same public scientific map is consumed by WebGL, WebGPU and the 2D fallback.
const { test }=require('node:test')
const assert=require('node:assert/strict')
const { createHash }=require('node:crypto')
const { readFile }=require('node:fs/promises')
const { join }=require('node:path')
test('regional class bytes: one unchanged PNG, 10.8 million original north-up observations',async t=>{
 const base=join(__dirname,'..','experience','web')
 const bytes=await readFile(join(base,'land.png'))
 const {regionalCoverSource}=await import('../experience/web/passage-log.js')
 let count=0
 t.mock.method(globalThis,'fetch',async url=>{
  assert.ok(String(url).endsWith('/land.png'));count++;return new Response(bytes)
 })
 const {codes,width,height}=await regionalCoverSource()
 assert.equal(count,1);assert.equal(width,3600);assert.equal(height,3000)
 assert.ok(codes instanceof Uint8Array);assert.equal(codes.byteLength,10800000)
 assert.equal(createHash('sha256').update(codes).digest('hex'),'c07638aaab56bdfc62b4b9af47c0eea28a1b55b1e321c869bdde667bb1ebeb01')
})
