const {test}=require('node:test'),assert=require('node:assert/strict')
const {join}=require('node:path'),{readFileSync:read}=require('node:fs')
const {spawnSync}=require('node:child_process')
const web=join(__dirname,'../experience/web')
test('only the selected public site exposes a full optical material distinct from its chart preview',async()=>{
 const {packedLandMaterial}=await import('../experience/web/passage-orthophoto.js')
 const valid=['koeru','riisa']
 for(const site of valid){
  const raw=read(join(web,'cartography/topo',site+'-land.webp')), preview=read(join(web,'cartography/topo',site+'.webp'))
  const pack={siteLand:{site,webp:raw.toString('base64')},sitePhoto:{site,webp:preview.toString('base64')}}
  const blob=packedLandMaterial(site,true,pack)
  assert.ok(blob&&blob.size>preview.byteLength)
  assert.deepEqual(Buffer.from(await blob.arrayBuffer()),raw)
  assert.equal(packedLandMaterial(site,true,pack),blob)
  assert.equal(packedLandMaterial(site,false,pack),null)
  assert.equal(packedLandMaterial(site==='riisa'?'koeru':'riisa',true,pack),null)
  assert.equal(packedLandMaterial(site,true,{sitePhoto:pack.sitePhoto}),null)
 }
 const py=spawnSync('python3',['-c',`from pathlib import Path
from offline_images import site_land_material
for key in (None,'tatra','not-a-site','../photo',''):
 assert site_land_material(Path('/does-not-exist'),key,True) is None
for key in ('koeru','riisa'):
 assert site_land_material(Path('/does-not-exist'),key,False) is None`],{cwd:web,encoding:'utf8'})
 assert.equal(py.status,0,py.stderr)
})
