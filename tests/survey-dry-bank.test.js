import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import {patches,decodeRows,mappedWater} from '../experience/web/survey-ground.mjs'
const here=new URL('../experience/web/',import.meta.url),read=name=>readFileSync(new URL(name,here))
test('a known dry Riisa riverbank must not regain a coarse open-water material',()=>{
 const s=patches.find(p=>p.key==='bend'), a=decodeRows(gunzipSync(read('riisa-bend-1m.bin.gz')),s)
 const codeAt=(x,y)=>a[2*(y*s.W+x)+1]
 // Public ETAK envelope in this authenticated 1 m sheet; signed distance is not bathymetry.
 const x=133,y=109,code=codeAt(x,y),m=(code/255-.5)*32
 assert.equal(code,20);assert(m < -13 && m > -14)
 const u=s.x+(x+.5)/s.W/s.ix,v=s.y+(y+.5)/s.H/s.iy
 assert.equal(mappedWater(a,s,u,v),false)
 assert(codeAt(128,128)>151,'the mapped river centre remains water')
 assert(a.some((value,k)=>k%2===1 && value===0),'the saturated, unclassified exterior is retained')
 // The RGB encoding is fixed: the GPU must consume its documented confidence transition at the sentinel.
 assert.match(read('passage-world.js').toString(),/bankWeight\s*=\s*measuredWeight\s*\*\s*smoothstep\(\s*0\.,\s*1\.\s*\/\s*255\.,\s*measured\.g\s*\)/)
})
