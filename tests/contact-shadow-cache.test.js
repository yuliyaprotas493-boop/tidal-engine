import test from 'node:test'
import assert from 'node:assert/strict'
import {contactShadows} from '../experience/web/passage.mjs'

// Direct imprint is the old renderer. Compare the whole R8 mask, not a checksum.
function reference(ox,oy,trees,n,houses,m){
 const mask=new Uint8Array(512*512)
 for(const [points,count,stride] of [[trees,n,2],[houses,m,4]]){
  for(let k=0;k<count*stride;k+=stride){
   const x=256+Math.round((points[k]-ox)/(1/1120)*200)
   const y=256+Math.round((points[k+1]-oy)/(1/1000)*200)
   if(x<5||y<5||x>=507||y>=507)continue
   const w=stride===2?1:.54+.23*points[k+2]
   for(let j=-4;j<=4;j++)for(let i=-4;i<=4;i++){
    const pos=(y+j)*512+x+i,v=Math.max(0,1-(i*i/w+j*j)/18)
    mask[pos]=Math.max(mask[pos],235*v*v)
   }
  }
 }
 return mask
}
const position=(px,py)=>[(px-256)/1120/200,(py-256)/1000/200]

test('identical raster does not upload; recycled buffers, clipping, width changes and removals still invalidate',()=>{
 const mask=new Uint8Array(512*512),refresh=contactShadows(mask)
 const trees=new Float32Array([...position(20,20),...position(46,47),...position(22,19),...position(1,1)]),
  houses=new Float32Array([...position(21,19),1.25,0])
 function step(expected,ox=0,oy=0,n=4,h=1){
  assert.equal(refresh(ox,oy,trees,n,houses,h),expected)
  assert.deepEqual(mask,reference(ox,oy,trees,n,houses,h))
 }
 step(true);step(false);step(false,.19/1120/200)
 trees.set(position(47,47),2);step(true)
 houses[2]=2.84;step(true);step(false)
 step(true,0,0,0,0);step(false,0,0,0,0);assert.ok(mask.every(v=>v===0))
 trees.set([NaN,Infinity]);step(true)
})
test('overlap, fractional origin and typed-array expansion match the original byte for byte',()=>{
 const a=new Uint8Array(512*512),refresh=contactShadows(a),g=new Float32Array(4096*2),h=new Float32Array(137*4)
 for(let i=0;i<4096;i++)g.set(position((i*41)%497+5,(i*179)%497+5),2*i)
 for(let i=0;i<137;i++)h.set([...position(20+i%21,18+i%19),i/27,0],4*i)
 for(let j=0;j<18;j++){const ox=(j%6)/1120/200,oy=(j%3)/1000/200,n=j%2?4096:73,m=j%5?137:0
  refresh(ox,oy,g,n,h,m);assert.deepEqual(a,reference(ox,oy,g,n,h,m))}
})
