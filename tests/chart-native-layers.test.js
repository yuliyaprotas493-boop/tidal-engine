const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),zlib=require('node:zlib'),crypto=require('node:crypto')
const web=path.join(__dirname,'../experience/web'),map=path.join(web,'cartography'),read=p=>fs.readFileSync(path.join(map,p)),json=p=>JSON.parse(read(p))
test('teaching basemaps declare real coverage, bounded sizes and world-aligned geometry',()=>{
 const rows=json('build/road-outputs.json'),sizes=Object.values(rows);assert.equal(sizes.reduce((a,r)=>a+r.tileXY.length,0),51)
 for(const [k,r] of Object.entries(rows)){
  const b=read('topo/route-'+k+'.json.gz'),d=JSON.parse(zlib.gunzipSync(b));assert.equal(b.length,r.bytes);assert(b.length<130000)
  assert.deepEqual(d.bounds,r.bounds);assert.equal(d.q,10000);assert(d.paths.primary?.startsWith('M'));assert(d.places.length);assert(!d.places.some(([x,y,name])=>!Number.isFinite(x+y)||!name))
 }
 for(const r of json('build/ortho-outputs.json')){const b=read('topo/'+r.id+'.webp');assert.equal(b.toString('ascii',8,12),'WEBP');assert.equal(crypto.createHash('sha256').update(b).digest('hex'),r.sha256);assert.equal(r.captureDate,null);assert(r.nativeGroundSamplingMetres>4&&r.nativeGroundSamplingMetres<6)}
 const terrain=JSON.parse(zlib.gunzipSync(read('topo/tatra-contours.json.gz')));assert(terrain.paths.major.length>10000);assert(terrain.labels.every(([, ,height])=>height%500===0))
 const credit=String(read('credits.html'));assert(credit.includes('openstreetmap.org/copyright')&&credit.includes('opendata-licence'))
})
