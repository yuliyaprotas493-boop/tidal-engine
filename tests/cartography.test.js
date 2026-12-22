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
test('offline package includes the interactive chart code and embeds no private/remote cartography',()=>{
 const pack=fs.readFileSync(path.join(root,'pack_private.py'),'utf8')
 assert(pack.includes("'passage-cartography.js'"));assert(!pack.includes("web/'cartography'"))
})
