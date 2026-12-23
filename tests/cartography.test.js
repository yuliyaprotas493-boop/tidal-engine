const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path')
const root=path.join(__dirname,'../experience/web')
test('WGS84 chart projects east right and north up; cursor transforms invert to double precision',async()=>{
 const {chartProjection}=await import('../experience/web/passage-cartography.js')
 for(const s of [4,74,1800])for(const [w,h] of [[390,844],[950,650],[146,146]]){
  const p=chartProjection(26,59,s,w,h)
  assert.deepEqual(p.screen(26,59),[w/2,h/2]);assert(p.screen(26.1,59)[0]>w/2);assert(p.screen(26,59.1)[1]<h/2)
  for(const [x,y] of [[0,0],[w,h],[51,97]]){const q=p.screen(...p.geo(x,y));assert(Math.abs(q[0]-x)<1e-8&&Math.abs(q[1]-y)<1e-8)}
 }
})
test('teaching land survey is a fixed geometry-only derivative with attribution, not imported trajectory data',()=>{
 const svg=fs.readFileSync(path.join(root,'cartography/teaching.svg'),'utf8'),credits=fs.readFileSync(path.join(root,'cartography/README.md'),'utf8')
 for(const group of ['fields','woods','roads','tracks','water','buildings'])assert(new RegExp('<path id="'+group+'" d="M[0-9]').test(svg))
 assert(!/<script|href=|foreignObject|sys_id|latitude|longitude/i.test(svg));assert(credits.includes('opendata-licence'));assert(credits.includes('2026-12-22'));assert(svg.length<500000)
})
test('private and unselected default packages never stage the public site photo',()=>{
 const pack=fs.readFileSync(path.join(root,'pack_private.py'),'utf8')
 assert(pack.includes("'passage-cartography.js'"))
 const r=require('node:child_process').spawnSync('python3',['-c',`from pathlib import Path
from offline_images import site_photo
web=Path('/nonexistent')
assert site_photo(web,'koeru',False) is None and site_photo(web,'riisa',False) is None
assert site_photo(web,None,True) is None and site_photo(web,'../x',True) is None
`],{cwd:root,encoding:'utf8'});assert.equal(r.status,0,r.stderr)
})
test('public fixed-site orthophoto is shared once; other-site and private lookups cannot obtain it',async()=>{
 const {packedOrthophoto}=await import('../experience/web/passage-orthophoto.js')
 for(const site of ['koeru','riisa']){
  const original=fs.readFileSync(path.join(root,'cartography/topo',site+'.webp'))
  const pack={sitePhoto:{site,webp:original.toString('base64')}}
  const first=packedOrthophoto(site,true,pack)
  assert.equal(packedOrthophoto(site,true,pack),first)
  assert.deepEqual(Buffer.from(await first.arrayBuffer()),original)
  assert.equal(packedOrthophoto(site,false,pack),null)
  assert.equal(packedOrthophoto(site==='riisa'?'koeru':'riisa',true,pack),null)
  assert.equal(packedOrthophoto(site,true,{}),null)
 }
 assert.equal(packedOrthophoto('../anything',true,{}),null)
})
