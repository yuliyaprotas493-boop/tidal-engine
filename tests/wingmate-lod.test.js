const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),p=require('node:path')
const base=p.resolve(__dirname,'..')
test('each shared companion triangle is a valid original vertex; wings, eyes, bill and feet stay present without a second GLB',()=>{
 const idx=fs.readFileSync(p.join(base,'experience/web/wingmate.idx')),glb=fs.readFileSync(p.join(base,'experience/flight-studio/models/white-fronted-goose.glb'))
 const g=JSON.parse(glb.toString('utf8',20,20+glb.readUInt32LE(12)))
 assert.equal(idx.toString('ascii',0,4),'WNG1');const ps=g.meshes[0].primitives;assert.equal(idx.readUInt32LE(4),ps.length)
 let at=8,tris=0
 for(const pr of ps){
  const vertices=g.accessors[pr.attributes.POSITION].count,n=idx.readUInt32LE(at+4)
  assert.equal(idx.readUInt32LE(at),vertices);assert.equal(n%3,0);assert(n>=24)
  at+=8;tris+=n/3
  for(let i=0;i<n;i++,at+=2)assert(idx.readUInt16LE(at)<vertices)
  assert.notEqual(pr.attributes.JOINTS_0,undefined);assert.notEqual(pr.attributes.WEIGHTS_0,undefined)
 }
 assert.equal(at,idx.length);assert(idx.length<=40000);assert(tris>4000&&tris<6000)
 assert(g.animations.some(a=>a.name==='FlightBeat'));assert(g.animations.some(a=>a.name==='FlightGlide'))
})
