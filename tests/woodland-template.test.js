import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {woodlandTemplate} from '../experience/web/tree-sites.mjs'
test('botanical geometry fingerprints match the original Three #53 representation for all three species',()=>{
 const a=woodlandTemplate(),h=createHash('sha256');let bytes=0
 const add=(typed)=>{const data=Buffer.from(typed.buffer,typed.byteOffset,typed.byteLength);bytes+=data.length;h.update(data)}
 for(let i=0;i<3;i++){add(new Float32Array(a.shape[i]));add(new Int8Array(a.normal[i]))}
 add(new Float32Array(a.part));add(new Uint16Array(a.indices));assert.equal(bytes,173290)
 assert.equal(a.shape[0].length/3,2737);assert.equal(a.indices.length/3,2424)
 assert.equal(h.digest('hex'),'5b05fb8650c57831b17b4002cd3569cf7b950338c33c06794797e4527bd89a94')
})
