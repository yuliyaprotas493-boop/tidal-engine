import {test} from 'node:test'
import assert from 'node:assert/strict'
import {descentWindow,terrainEnvelope} from '../experience/web/local-ground.mjs'

test('the legacy descent envelope samples the same north-up peaks over tile edges and clamps',()=>{
 const w=1536,h=1280,raw=Uint8Array.from({length:w*h},(_,i)=>((i*31>>3)^((i/w|0)*53))&255)
 const previous=globalThis.document,reads=[];let x=0,y=0
 const ctx={
  setTransform(a,b,c,d,e,f){x=-e;y=-f},drawImage(){},
  getImageData(_,__,n,m){reads.push([n,m]);const data=new Uint8ClampedArray(4*n*m)
   for(let j=0;j<m;j++)for(let i=0;i<n;i++)if(x+i<w&&y+j<h)data[(j*n+i)*4]=raw[(y+j)*w+x+i]
   return {data}
  }
 }
 globalThis.document={createElement(){return {getContext:()=>ctx}}}
 try{
  const at=descentWindow({});assert.equal(reads.length,0)
  for(let i=0;i<8000;i++){
   const a=((Math.imul(i,1723)>>>0)%(w*4+16)-8)/4,b=((Math.imul(i,521)>>>0)%(h*4+16)-8)/4
   const u=(a+.5)/w,v=1-(b+.5)/h
   assert.equal(at(u,v),terrainEnvelope(raw,w,h,u,v))
  }
  for(const [u,v] of [[0,0],[1,0],[0,1],[1,1],[-.01,1.01],[32/w,32/h],[128/w,64/h]])assert.equal(at(u,v),terrainEnvelope(raw,w,h,u,v))
  const before=reads.length;for(let i=0;i<20;i++)at(128/w,64/h);assert.equal(reads.length,before)
  assert.ok(reads.every(([n,m])=>n===35&&m===35))
 }finally{if(previous)globalThis.document=previous;else delete globalThis.document}
})
