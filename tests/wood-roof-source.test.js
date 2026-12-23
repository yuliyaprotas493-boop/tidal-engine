const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),{resolve}=require('node:path'),{gunzipSync}=require('node:zlib'),{createHash}=require('node:crypto')
const web=resolve(__dirname,'../experience/web'),raw=gunzipSync(fs.readFileSync(resolve(web,'koeru-wood-roofs.bin.gz'))),buffer=gunzipSync(fs.readFileSync(resolve(web,'tutorial-villages.glb.gz'))),sha=createHash('sha256').update(buffer).digest(),meta=new Uint8Array(3328)
for(let i=0;i<208;i++){meta[1664+8*i]=raw[40+2*i];meta[1665+8*i]=raw[41+2*i]}
test('same surveyed footprint removes the tree rooted through the roof but not its courtyard neighbours',async()=>{
 const {readWoodMask}=await import('../experience/web/wood-roof-mask.mjs'),lookup=readWoodMask(raw,sha,meta);assert.equal(typeof lookup,'function')
 const bits=lookup(18997,24774);assert.equal((bits>>>20)&1,1);assert.equal((bits>>>6)&1,0);assert.equal((bits>>>14)&1,0);assert.equal(lookup(0,0),0)
})
test('mismatched building geometry, shifted planting palette and malformed masks fail closed',async()=>{
 const {readWoodMask}=await import('../experience/web/wood-roof-mask.mjs'),m=Uint8Array.from(meta);m[1664]^=1
 assert.equal(readWoodMask(raw,new Uint8Array(32),meta),null);assert.equal(readWoodMask(raw,sha,m),null);assert.equal(readWoodMask(raw.subarray(1),sha,meta),null)
 const clone=Buffer.from(raw);clone.writeUInt32LE(0xffffffff,clone.length-4);assert.equal(readWoodMask(clone,sha,meta),null)
})
test('public regional mask is optional and never embedded or requested for private sessions',()=>{
 const pack=fs.readFileSync(resolve(web,'pack_private.py'),'utf8'),settle=fs.readFileSync(resolve(web,'passage-settlement.js'),'utf8'),world=fs.readFileSync(resolve(web,'passage-world.js'),'utf8')
 assert.match(pack,/if public:[\s\S]{0,500}maps\['woodRoof'\]/);assert.match(settle,/if\(!enabled\|\|disposed\)return/);assert.match(world,/settlements\([^\n]+publicTeaching&&!alpine&&!valleyActive\)/)
})
