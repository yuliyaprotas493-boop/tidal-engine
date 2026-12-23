import test from 'node:test'
import assert from 'node:assert/strict'
import {ravine,valleyStand} from '../experience/web/passage-ravine.mjs'

test('valley floor, canopy exclusions and flight bounds share the launch frame',()=>{
 for(const angle of [0,-2.6]){
  const frame={x:.61,y:.88,z:Math.sin(angle),w:Math.cos(angle)}
  const coords=(x,y)=>[frame,frame.x+(frame.w*x+frame.z*y)/1120,frame.y+(frame.w*y-frame.z*x)/1000]
  let crest=0
  for(let y=-18;y<=18;y+=.25){
   let water=0
   for(let x=-5;x<=5;x+=.04){
    const point=coords(x,y),r=ravine(...point)
    assert.ok(r.height>=65&&r.height<2000)
    crest=Math.max(crest,r.height)
    if(r.bank<=0){
     assert.equal(r.height,65)
     assert.equal(valleyStand(...point),80)
     water++
    }
   }
   assert.ok(water>0)
  }
  assert.ok(crest>1200)
  assert.equal(ravine(...coords(28,0)),null)
  assert.equal(valleyStand(...coords(28,0)),0)
 }
})
