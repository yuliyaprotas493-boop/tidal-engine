import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {gunzipSync,gzipSync} from 'node:zlib'
import {patches,sheets,decodeRows,localHeight,surveyGround} from '../experience/web/survey-ground.mjs'
const V=class{constructor(...a){this.set(...a)}set(x,y,z,w){Object.assign(this,{x,y,z,w})}}
class Texture{constructor(bytes,width,height){Object.assign(this,{bytes,width,height,dead:false})}dispose(){this.dead=true}}
const T={Vector3:V,Vector4:V,DataTexture:Texture},web=new URL('../experience/web/',import.meta.url), read=n=>readFileSync(new URL(n,web))
const pos=s=>[(s.w+s.e)/2,(s.s+s.n)/2], sleep=()=>new Promise(r=>setTimeout(r,6))
async function wait(f){for(let i=0;i<150&&!f();i++)await sleep();assert.ok(f())}
test('public child never loads before low flight, uses native samples, fades on climb and releases its extra atlas rows', async()=>{
 const fetch0=globalThis.fetch,source=sheets[0],p=patches.find(p=>p.key==='bend'),[lon,lat]=pos(p),calls=[],un={},c={dataset:{}}
 globalThis.fetch=async url=>{const n=new URL(url).pathname.split('/').pop();calls.push(n);return new Response(read(n))}
 const a=surveyGround(T,un,c,true)
 try{a.update(lon,lat,true);await wait(()=>c.dataset.groundSurvey==='riisa-dtm5');a.update(lon,lat,true,1400);assert.deepEqual(calls,['riisa-ground.bin.gz'])
 const u=(lon-15)/18,v=(lat-51)/9,parent=a.sample(u,v,0),pt=un.publicDEM.value
 a.update(lon,lat,true,26);await wait(()=>c.dataset.bankDetail==='bend-1m');a.update(lon,lat,true,26)
 const atlas=un.publicDEM.value;assert.deepEqual([atlas.width,atlas.height],[896,1152]);assert.ok(pt.dead);assert.equal(un.bankDetailFit.value.w,1)
 const rg=decodeRows(Uint8Array.from(gunzipSync(read('riisa-bend-1m.bin.gz'))),p)
 const fine=localHeight(rg,p,.5,.5,0,1);assert.ok(Math.abs(a.sample(u,v,0)-fine)<1e-6);assert.equal(a.water(u,v),true)
 let prev=1;for(let agl=135;agl<=244;agl++){a.update(lon,lat,true,parent+agl);const t=un.bankDetailFit.value.w;assert.ok(t<=prev&&prev-t<.016);assert.ok(Math.abs(a.sample(u,v,0)-(parent+(fine-parent)*t))<1e-6);prev=t}
 a.update(lon,lat,true,1400);assert.equal(a.sample(u,v,0),parent);assert.ok(atlas.dead);assert.equal(un.publicDEM.value,pt);assert.equal(c.dataset.bankDetail,undefined);assert.equal(calls.length,2)
 }finally{a.dispose();globalThis.fetch=fetch0}
})
test('private and unselected offline sessions never request a bank; a stale or damaged optional bank leaves the valid parent drawable',async()=>{
 const old=globalThis.fetch,oldMaps=globalThis.maps,un={},c={dataset:{}},[lon,lat]=pos(patches[0]),requests=[];let corrupted=0;
 globalThis.fetch=async url=>{requests.push(String(url));if(String(url).includes('-1m.bin.gz')){corrupted++;return new Response(gzipSync(new Uint8Array(2*256*256)))}return new Response(read('riisa-ground.bin.gz'))}
 const a=surveyGround(T,un,c,true),privateWorld=surveyGround(T,{}, {dataset:{}},false)
 try{privateWorld.update(lon,lat,true,20);assert.equal(requests.length,0)
 globalThis.maps={riisaGround:'data:application/gzip;base64,AA=='};a.update(lon,lat,true,20);await wait(()=>c.dataset.groundSurvey==='riisa-dtm5')
 for(let j=0;j<10;j++)a.update(lon,lat,true,20);assert.equal(requests.length,1)
 delete globalThis.maps; a.update(lon,lat,true,20);await wait(()=>corrupted===1);for(let j=0;j<10;j++)await sleep();a.update(lon,lat,true,20)
 assert.equal(c.dataset.bankDetail,undefined);assert.equal(un.publicDEM.value.height,896);assert.equal(requests.length,2);assert.ok(un.publicEncoding.value.z===1)
 }finally{a.dispose();privateWorld.dispose();globalThis.fetch=old;if(oldMaps)globalThis.maps=oldMaps;else delete globalThis.maps}
})

test('only verified, ready natural bog-pool banks produce short grass; unload and private revoke it',async()=>{
 const saved=globalThis.fetch,why=[],s=patches.find(p=>p.key==='pool'),[lon,lat]=pos(s),c={dataset:{}}
 globalThis.fetch=async url=>{const n=String(url).split('/').at(-1);why.push(n);return new Response(read(n))}
 const a=surveyGround(T,{},c,true);try{
  assert.equal(a.bogRoots,null);a.update(lon,lat,true,1400);await wait(()=>c.dataset.groundSurvey==='riisa-dtm5')
  assert.equal(a.bogRoots,null);a.update(lon,lat,true,31);await wait(()=>c.dataset.bankDetail==='pool-1m')
  a.update(lon,lat,true,31);const at=a.bogRoots;assert.equal(typeof at,'function')
  const rg=decodeRows(gunzipSync(read('riisa-pool-1m.bin.gz')),s)
  for(const [k,accept] of [[0,false],[70,true],[128,true],[150,false],[190,false]]){
   const n=Array.from({length:s.W*s.H},(_,i)=>i).find(i=>(i%256)>8&&(i%256)<248&&(i>>8)>8&&(i>>8)<248&&Math.abs(rg[i*2+1]-k)<2)
   assert.notEqual(n,undefined);assert.equal(at(s.x+((n%256)+.5)/256/s.ix,s.y+((n>>8)+.5)/256/s.iy),accept)
  }
  assert.equal(at(0,0),false);a.update(lon,lat,true,1400);assert.equal(a.bogRoots,null);assert.equal(at(s.x,s.y),false)
  assert.deepEqual(why,['riisa-ground.bin.gz','riisa-pool-1m.bin.gz'])
 }finally{a.dispose();globalThis.fetch=saved}
 const no=surveyGround(T,{}, {dataset:{}},false);try{no.update(lon,lat,true,31);assert.equal(no.bogRoots,null)}finally{no.dispose()}
})

test('measured-bank clumps split one root list; no extra shader, new root, or expensive work outside the sheet',async()=>{
 const G=await import('../experience/flight-studio/lib/three.module.min.js'),{understory}=await import('../experience/web/passage-land.js')
 const mat=new G.MeshBasicMaterial(),u={grainMap:{value:null},origin:{value:new G.Vector2},heading:{value:new G.Vector2},scaleUV:{value:new G.Vector2(.00098,.001)},eyeAGL:{value:6}}
 let mesh,window=null,queries=0;const cut=(x,y)=>{queries++;return x>u.origin.value.x},wind={windEastMps:1,windNorthMps:0}
 const frame=understory(G,g=>(mesh=new G.Mesh(g,mat)),u,false,()=>true,()=>1,()=>window)
 const roots=m=>Array.from({length:m.geometry.instanceCount},(_,i)=>m.geometry.attributes.plot.getX(i)+':'+m.geometry.attributes.plot.getY(i))
 u.origin.value.set(.55365,.831);for(const yaw of [.36,1.91,2.92]){
  u.heading.value.set(Math.sin(yaw),Math.cos(yaw));window=null;frame(.01,wind)
  const a=roots(mesh);assert.ok(a.length>3000);assert.equal(mesh.geometry.attributes.position.count,48)
  window=cut;frame(.01,wind)
  const b=[...roots(mesh),...roots(mesh.children[0])].sort()
  assert.deepEqual(b,a.sort());assert.equal(new Set(b).size,a.length);assert.equal(mesh.children[0].material,mesh.material)
  assert.equal(mesh.children[0].geometry.attributes.position.count,27);assert.ok(mesh.children[0].geometry.instanceCount>0)
 }
 const n=queries;frame(0,wind);assert.equal(queries,n) // stationary camera cost is zero.
 window=null;frame(0,wind);assert.equal(queries,n);assert.equal(mesh.children[0].visible,false)
 u.eyeAGL.value=80;frame(0,wind);assert.equal(mesh.geometry.instanceCount,0);assert.equal(mesh.children[0].visible,false)
 mesh.traverse(x=>x.geometry.dispose());mat.dispose()
})
