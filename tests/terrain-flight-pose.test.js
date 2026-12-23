import test from 'node:test'
import assert from 'node:assert/strict'
import {createWildFlock} from '../experience/web/wild-flock.mjs'
import {wildWingStroke} from '../experience/web/passage.mjs'
const M=111195,start={lat:50,lon:20,yaw:0,speed:20,altitude:1010}
const weather={source:'teaching-simulation',windEastMps:0,windNorthMps:0}
test('only a sustained simulated terrain climb pitches the individual and reduces passive gliding; the wingbeat clock is unchanged',()=>{
 const p={...start},flock=createWildFlock(start)
 const ground=(x,y)=>1000+Math.min(40,Math.max(0,(y-50)*M*.19),Math.max(0,(550-(y-50)*M)*.25))
 p.altitude+=80;p.yaw=1.8
 let climb=false,lower=false,calm=false,previous=0,maxStep=0
 for(let k=0;k<4500;k++){
  const q=flock.step(p,1/60,null,ground).slots[0],t=(k+1)/60
  const motion=wildWingStroke(q,t,weather),neutral=wildWingStroke({...q,climbPower:0},t,weather)
  assert.equal(motion.phase,neutral.phase);assert(motion.glide<=neutral.glide+1e-9)
  maxStep=Math.max(maxStep,Math.abs(q.pitchBody-previous));previous=q.pitchBody
  if(q.pitchBody>.075&&neutral.glide>.7&&motion.glide<neutral.glide-.35)climb=true
  if(q.pitchBody<-.04&&q.climbPower===0)lower=true
  if(t>60&&Math.abs(q.pitchBody)<.002&&q.climbPower===0)calm=true
 }
 assert(climb);assert(lower);assert(calm);assert(maxStep<.005)
})
test('at a safe constant cruise height there is no extra torso motion or effort; weatherless records have no synthesized stroke',()=>{
 const f=createWildFlock(start),p={...start},g=()=>950
 for(let k=0;k<350;k++){const r=f.step(p,.04,null,g);for(const q of r.slots){
  assert.equal(q.pitchBody,0);assert.equal(q.climbPower,0)
  assert.equal(wildWingStroke(q,k*.04,null),null)
  assert.deepEqual(wildWingStroke(q,k*.04,weather),wildWingStroke({...q,climbPower:undefined},k*.04,weather))
 }}
})
