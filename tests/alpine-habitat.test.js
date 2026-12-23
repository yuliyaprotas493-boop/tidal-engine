import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import {createHash} from 'node:crypto'
test('Tatra herbaceous grass, true lake, bare rock and snow occupy independent RGBA4 channels',()=>{
 const raw=gunzipSync(readFileSync(new URL('../experience/web/tatra-cover-2021.bin.gz',import.meta.url)))
 assert.equal(raw.length,1344*1200*2);assert.equal(createHash('sha256').update(raw).digest('hex'),'20e65bdbb271c3a2bacb6278ae1618f690db6662699d47db7395141c8e1b7f55')
 const at=(lat,lon)=>raw.readUInt16LE(2*(Math.floor((lat-49.085)/.27*1200)*1344+Math.floor((lon-19.88)/.46*1344)))
 assert.equal(at(49.197,20.070),0x0f00);assert.equal(at(49.207,20.039),0x0f00)
 assert.equal(at(49.235375,19.9732083),0xf000)
 assert.equal(at(49.1757875,20.0985342),0x00f0);assert.equal(at(49.2003125,20.2128497),0x000f)
})
