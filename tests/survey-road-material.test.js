const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),zlib=require('node:zlib'),crypto=require('node:crypto')
const W=__dirname+'/../experience/web/'
test('fixed Koeru annotation leaves legacy road geometry bit-identical and does not use widths as measured material',async()=>{
 const {decodeStreets,streetCoatings,roadIsBound}=await import('../experience/web/passage-streets.js')
 global.Path2D=class{moveTo(){}lineTo(){}}
 const gzip=fs.readFileSync(W+'koeru-streets.bin.gz'),raw=zlib.gunzipSync(gzip),b=raw.buffer.slice(raw.byteOffset,raw.byteOffset+raw.byteLength)
 assert.equal(crypto.createHash('sha256').update(raw).digest('hex'),'ebfd98c988f6c1f5e754166ca4c9b0f15cf31a15a42f6b8f79d7d86b76063d99')
 const coats=streetCoatings(gzip.subarray(0,1024),b.byteLength),r=decodeStreets(b,coats).data,old=decodeStreets(b).data
 const counts=[0,0,0,0];r.forEach(x=>counts[x.coating]++);assert.deepEqual(counts,[0,1131,990,823])
 assert.equal(r.filter((x,i)=>roadIsBound(x)!==roadIsBound(old[i])).length,636)
 assert.equal(zlib.gunzipSync(gzip).byteLength,114284);assert.equal(r.length,old.length)
 assert.equal(streetCoatings(gzip.subarray(0,12),b.byteLength),null)
 assert.equal(streetCoatings(gzip.subarray(0,1024),b.byteLength+1),null)
 assert.equal(streetCoatings(zlib.gzipSync(raw).subarray(0,1024),b.byteLength),null)
 const mismatch={count:1,bits:new Uint8Array([1])};assert.ok(decodeStreets(b,mismatch).data.every(x=>x.coating===undefined))
})
test('remove only real known-width constructed/gravel road cores, not verges or earthen local tracks',async()=>{
 const {decodeStreets,streetCoatings,roadRootWindow}=await import('../experience/web/passage-streets.js')
 global.Path2D=class{moveTo(){}lineTo(){}}
 const zip=fs.readFileSync(W+'koeru-streets.bin.gz'),raw=zlib.gunzipSync(zip),b=raw.buffer.slice(raw.byteOffset,raw.byteOffset+raw.byteLength)
 const f=decodeStreets(b,streetCoatings(zip.subarray(0,1024),b.byteLength)),M=111320,X=M*Math.cos(58.985*Math.PI/180)
 const u=(26.0383245-15)/18,v=(58.9584873-51)/9,x=(26.0383245-25.84)*X,z=(59.05-58.9584873)*M
 const m=roadRootWindow(f,x,z),next=roadRootWindow(f,x+32,z)
 assert.ok(m&&next);assert.equal(m(u,v),true);assert.equal(m(u+4/X/18,v),false);assert.equal(m(u-4/X/18,v),false)
 for(let i=-12;i<=12;i+=.5)for(let j=-12;j<=12;j+=.5)assert.equal(next(u+i/X/18,v+j/M/9),m(u+i/X/18,v+j/M/9))
 const lon=26.03778081,lat=58.9596735,earth=roadRootWindow(f,(lon-25.84)*X,(59.05-lat)*M)
 assert.equal(earth?.((lon-15)/18,(lat-51)/9)||false,false)
 assert.equal(roadRootWindow(decodeStreets(b),x,z),null)
 assert.equal(roadRootWindow(f,x+22000,z+22000),null)
})
