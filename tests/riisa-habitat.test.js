const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto')
const web=path.resolve(__dirname,'../experience/web')
test('fixed native Riisa raster is single-channel and matches the published science provenance',()=>{
 const png=fs.readFileSync(path.join(web,'riisa-worldcover-2021.png'))
 const m=JSON.parse(fs.readFileSync(path.join(web,'survey-tools/riisa-worldcover-2021.json')))
 assert.equal(crypto.createHash('sha256').update(png).digest('hex'),m.png_sha256)
 assert.equal(m.decoded_sha256,'ebfc2661f0c07aa77b05731ab53291ac4bc579cffdcfd439502947f97731721e')
 assert.deepEqual([png.readUInt32BE(16),png.readUInt32BE(20),png[24],png[25]],[1656,852,8,0])
 assert.equal(png.length,54523)
 assert.equal(Object.values(m.class_counts).reduce((a,b)=>a+b,0),1656*852)
 assert.equal(m.class_counts[90],372378);assert.equal(m.class_counts[80],12858);assert.equal(m.nodata,0)
 assert.equal(m.license,'CC-BY-4.0')
})
test('root masks switch on real class data and release with it; crown overhang is not a collision',async()=>{
 const {treeField,seedCell}=await import('../experience/web/tree-sites.mjs')
 const U=.55,V=.82,i=Math.floor(U*31000),j=Math.floor(V*28000)
 const uv=seedCell(i,j,false),meta=new Uint8Array(416*2*4)
 for(let id=0;id<208;id++){
   const a=(416+id*2)*4
   meta.set([id%2?228:30,128,160,68,80,0,90,0],a)
 }
 const grain=new Uint8Array(512*512);let active=null
 const f=treeField({alpine:false,grain,meta,floor:()=>45,cover:()=>10,habitat:()=>active})
 assert.equal(f.habitatMask(...uv),0)
 active=(x,y)=>x>=uv[0]?10:80
 const m=f.habitatMask(...uv)
 assert.ok(m!==0&&m!==0x3ffffff)
 let near=f.around(uv[0],uv[1],30)
 assert.ok(near.length>0)
 for(const {s} of near)assert.equal(active(s.u,s.v),10)
 active=null
 assert.equal(f.habitatMask(...uv),0)
})
