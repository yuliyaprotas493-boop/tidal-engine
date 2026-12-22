const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path')
test('the shadow samples exist on their declared skinned primitives, not a duplicate of the bird',()=>{
 const here=path.join(__dirname,'../experience'),file=fs.readFileSync(path.join(here,'flight-studio/models/white-fronted-goose.glb'))
 const g=JSON.parse(file.subarray(20,20+file.readUInt32LE(12)).toString()),world=fs.readFileSync(path.join(here,'web/passage-world.js'),'utf8')
 const names=JSON.parse(world.match(/const samples=(\[.*?\]);/)[1]),points=JSON.parse(world.match(/const points=(\[.*?\]),faces=/)[1]),polys=JSON.parse(world.match(/,faces=(\[.*?\]);/)[1])
 const prim=g.meshes.flatMap(m=>m.primitives)
 for (const [mat,count] of names){const p=prim.find(p=>g.materials[p.material].name===mat);assert.ok(p&&p.attributes.JOINTS_0!=null&&p.attributes.WEIGHTS_0!=null);assert.equal(g.accessors[p.attributes.POSITION].count,count)}
 for(const [k,i] of points)assert.ok(names[k]&&i>=0&&i<names[k][1])
 for(const face of polys)for(const p of face)assert.ok(points[p])
 assert.ok(points.length<128 && polys.length<96)
})
