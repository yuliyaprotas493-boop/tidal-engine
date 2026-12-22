import test from 'node:test'
import assert from 'node:assert/strict'
import {visibleSiteIndices} from '../experience/web/passage-roofs.mjs'
test('a reused public building index buffer emits the previous exact visible sequence and keeps pending uploads',()=>{
 const groups=[];let first=0
 for(let z=0;z<8;z++)for(let x=0;x<8;x++){
  const count=(1+(11*x+7*z)%9)*3;groups.push({x:(x+.5)*1000,z:(z+.5)*1000,start:first,count});first+=count
 }
 const bank=Uint32Array.from({length:first},(_,i)=>(i*32801)%71291),ranges=[],cpu=new Uint32Array(first),gpu=new Uint32Array(first)
 const attr={array:cpu,addUpdateRange:(start,count)=>ranges.push([start,count])}
 const write=visibleSiteIndices(groups,bank,attr),truth=[]
 for(let n=0;n<800;n++){
  const j=Math.floor(n/2),x=j%17===0?1e6:3600+1900*Math.cos(j*.031),z=4200+1300*Math.sin(j*.04),yaw=j*.073
  const count=write(x,z,yaw);truth.length=0
  for(const cell of groups){const dx=cell.x-x,dz=cell.z-z,d=dx*Math.sin(yaw)-dz*Math.cos(yaw),s=-dx*Math.cos(yaw)-dz*Math.sin(yaw);
   if(d>=-900&&dx*dx+dz*dz<=3900**2&&Math.abs(s)<=1500+Math.max(0,d)*1.05)truth.push(...bank.subarray(cell.start,cell.start+cell.count))}
  assert.deepEqual([...cpu.subarray(0,count)],truth)
  if(n%2&&ranges.length){const previous=ranges.length;assert.equal(write(x,z,yaw),count);assert.equal(ranges.length,previous)}
  // A renderer may consume multiple queued updates in one pass, including an intervening empty view.
  if(n%3!==0)continue
  for(const [a,sz] of ranges.splice(0))gpu.set(cpu.subarray(a,a+sz),a)
  assert.deepEqual([...gpu.subarray(0,count)],truth)
 }
})
