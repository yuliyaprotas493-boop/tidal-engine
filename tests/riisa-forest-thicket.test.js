import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {gunzipSync} from 'node:zlib'
import {createHash} from 'node:crypto'
import {bothModels} from '../experience/web/survey-tools/bake_thicket.mjs'
import {walkPlantClear,lon0,lat0,E,N} from '../experience/web/riisa-boardwalk.mjs'

const web=new URL('../experience/web/',import.meta.url)
test('the compact model rebuilds from branches and leaves; relief cannot invent new photographed data',async()=>{
 const src=await readFile(new URL('passage-thicket.js',web),'utf8')
 const data=gunzipSync(await readFile(new URL('riisa-thicket.bin.gz',web)))
 const joint=bothModels()
 assert.equal(data.length,681632);assert.deepEqual(data,joint);assert.ok(src.includes(createHash('sha256').update(data).digest('hex')))
 assert.ok(joint.some(v=>v>128)&&joint.some(v=>v===0))
})
test('vegetation keeps the width of measured wooden surfaces; no navigation changes',()=>{
 const xy=(x,y)=>[lon0+x/E,lat0+y/N]
 assert.equal(walkPlantClear(...xy(0,0),.4),false)
 assert.equal(walkPlantClear(...xy(20000,20000),1.3),true)
 // A segment clearly narrower than the separation of its bounding box corners.
 const ax=-5.25,ay=-4.75,bx=-2.50,by=-2.50,x=(ax+bx)*.5,y=(ay+by)*.5
 assert.equal(walkPlantClear(...xy(x,y),0),false)
 assert.equal(walkPlantClear(...xy(x-2.0,y+2.0),.5),true)
})
test('only an eligible modern Riisa class-10 approach may start the optional model',async()=>{
 const w=await readFile(new URL('passage-world.js',web),'utf8'),o=w.indexOf('const brushHere='),d=w.indexOf("import('./passage-thicket.js')",o)
 assert.ok(d>o);for(const k of ['publicTeaching&&!alpine&&!valleyActive','teaching-simulation','riisa-dtm5','canopy.code','studyAt(u,v)===10','globalThis.maps.forestThicket'])assert.ok(w.slice(o,d).includes(k),k)
 const pack=await readFile(new URL('pack_private.py',web),'utf8')
 assert.match(pack,/if public and terrain_args==\['riisa'\]:files.extend\(\[web\/'riisa-boardwalk.mjs',web\/'passage-thicket.js'\]/)
})
