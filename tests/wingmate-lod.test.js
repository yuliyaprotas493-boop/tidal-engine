const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),p=require('node:path')
const base=p.resolve(__dirname,'..')
test('each shared companion triangle is a valid original vertex; wings, eyes, bill and feet stay present without a second GLB',()=>{
 const idx=fs.readFileSync(p.join(base,'experience/web/wingmate.idx')),glb=fs.readFileSync(p.join(base,'experience/flight-studio/models/white-fronted-goose.glb'))
 const g=JSON.parse(glb.toString('utf8',20,20+glb.readUInt32LE(12)))
 assert.equal(idx.toString('ascii',0,4),'WNG2');const ps=g.meshes[0].primitives;assert.equal(idx.readUInt32LE(4),ps.length)
 let at=8,tris=0,middle=0
 for(const pr of ps){
  const vertices=g.accessors[pr.attributes.POSITION].count,n=idx.readUInt32LE(at+4),m=idx.readUInt32LE(at+8)
  assert.equal(idx.readUInt32LE(at),vertices);assert.equal(n%3,0);assert(n>=24)
  at+=12;tris+=n/3;middle+=m/3;assert.equal(m%3,0);assert(m>0&&m<=n);const shared=new Set()
  for(let i=0;i<n;i++,at+=2){const x=idx.readUInt16LE(at);assert(x<vertices);shared.add(x)}
  for(let i=0;i<m;i++,at+=2)assert(shared.has(idx.readUInt16LE(at)))
  assert.notEqual(pr.attributes.JOINTS_0,undefined);assert.notEqual(pr.attributes.WEIGHTS_0,undefined)
 }
 assert.equal(at,idx.length);assert(idx.length<=46000&&middle>=1000&&middle<=1700);assert(tris>4000&&tris<6000)
 assert(g.animations.some(a=>a.name==='FlightBeat'));assert(g.animations.some(a=>a.name==='FlightGlide'))
})
