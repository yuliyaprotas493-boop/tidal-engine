import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {gunzipSync} from 'node:zlib'
import {roofIndex} from '../experience/web/passage-roofs.mjs'

const web=new URL('../experience/web/',import.meta.url)
test('static map and survey stay pinned, bounded, attributed and separated from bird observations',()=>{
 const pinned=JSON.parse(readFileSync(new URL('survey-tools/manifest.json',web)))
 for(const f of ['tutorial-villages.glb.gz','estonia-structure.webp']){
  const raw=readFileSync(new URL(f,web));assert.equal(createHash('sha256').update(raw).digest('hex'),pinned.sha256[f])
 }
 const raw=gunzipSync(readFileSync(new URL('tutorial-villages.glb.gz',web)))
 assert.equal(raw.toString('ascii',0,4),'glTF')
 const gltf=JSON.parse(raw.toString('utf8',20,20+raw.readUInt32LE(12)))
 assert.equal(gltf.nodes.length,175);assert.ok(gltf.nodes.every(n=>/^site_[0-9]+$/.test(n.name)))
 assert.ok(!gltf.images&&!gltf.skins&&!gltf.animations)
 const n=gltf.meshes.reduce((sum,m)=>sum+gltf.accessors[m.primitives[0].indices].count/3,0)
 assert.equal(n,113663);assert.match(pinned.licence,/maaruum.ee/)
})
test('local roof collision is barycentric, respects base DEM and does not lift empty neighbouring ground',()=>{
 const Q=65535, v=(h)=>Math.round((h+3)/128*Q)
 const xyz=[20000,v(5),20000,30000,v(15),20000,20000,v(25),30000]
 const lookup=roofIndex(xyz,[22000,22000,22000,22000,22000,22000],[0,1,2],[{start:0,count:3}])
 const u=x=>(25.84+x/Q*.235-15)/18,z=k=>(59.05-k/Q*.13-51)/9
 assert.ok(Math.abs(lookup(u(22000),z(23000),()=>100)-113)<.004)
 assert.equal(lookup(u(29000),z(29000),()=>100),null)
 assert.equal(lookup(0,0,()=>100),null)
})
test('private modes do not issue location-dependent WorldCover or public teaching geometry requests',()=>{
 const s=readFileSync(new URL('passage-world.js',web),'utf8'),u=readFileSync(new URL('passage-ui.js',web),'utf8')
 assert.match(s,/if\(publicTeaching&&!alpine\)nearby\.update/)
 assert.match(s,/const valleyActive=publicTeaching&&startInFlock&&!alpine&&mountainFlight/)
 assert.match(s,/function requestSite\(lon,lat\)\{\s*if\(!publicTeaching\|\|alpine\|\|valleyActive\)return/)
 assert.match(s,/settlements\(layer.scene,un,common,canvas,publicTeaching&&!alpine&&!valleyActive\)/)
 assert.match(s,/publicTeaching&&startInFlock\?wingmatePacket\(\):null/)
 assert.match(u,/world&&demo!==!file/);assert.match(u,/makeWorld\(screen,alpine,demo,playingGame,cpu,mountainFlight\)/)
})
