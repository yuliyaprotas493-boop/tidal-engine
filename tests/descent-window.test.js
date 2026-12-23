import {test} from 'node:test'
import assert from 'node:assert/strict'
import {descentWindow,terrainEnvelope} from '../experience/web/local-ground.mjs'

test('the legacy descent envelope samples the same north-up peaks over tile edges and clamps',()=>{
 const w=1536,h=1280,raw=Uint8Array.from({length:w*h},(_,i)=>((i*31>>3)^((i/w|0)*53))&255)
 const previous=globalThis.document,reads=[];const image={width:2*w,height:2*h}
 globalThis.document={createElement(){const canvas={};canvas.getContext=()=>({
  drawImage(src,...coords){
   if(src===image){
    assert.equal(coords[2],80);assert.equal(coords[3],80)
    canvas.x=coords[0]/2;canvas.y=coords[1]/2
   }else{assert.deepEqual(coords,[0,0,40,40]);canvas.x=src.x;canvas.y=src.y}
  },
  getImageData(_,__,n,m){reads.push([n,m]);const data=new Uint8ClampedArray(4*n*m),x=canvas.x,y=canvas.y
   for(let j=0;j<m;j++)for(let i=0;i<n;i++)data[(j*n+i)*4]=raw[(y+j)*w+x+i]
   return {data}
  }
 });return canvas}}
 try{
  const at=descentWindow(image);assert.equal(reads.length,0)
  for(let i=0;i<8000;i++){
   const a=((Math.imul(i,1723)>>>0)%(w*4+16)-8)/4,b=((Math.imul(i,521)>>>0)%(h*4+16)-8)/4
   const u=(a+.5)/w,v=1-(b+.5)/h
   assert.equal(at(u,v),terrainEnvelope(raw,w,h,u,v))
  }
  for(const [u,v] of [[0,0],[1,0],[0,1],[1,1],[-.01,1.01],[32/w,32/h],[128/w,64/h]])assert.equal(at(u,v),terrainEnvelope(raw,w,h,u,v))
  const before=reads.length;for(let i=0;i<20;i++)at(128/w,64/h);assert.equal(reads.length,before)
  assert.ok(reads.every(([n,m])=>n===40&&m===40))
 }finally{if(previous)globalThis.document=previous;else delete globalThis.document}
})
