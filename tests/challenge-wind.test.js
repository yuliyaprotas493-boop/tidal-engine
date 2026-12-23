import assert from 'node:assert/strict'
import test from 'node:test'
import {readFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import {pilotStep} from '../experience/web/pilot-input.mjs'
import {createWildFlock} from '../experience/web/wild-flock.mjs'
import {teachingWeather} from '../experience/web/passage-weather.mjs'
import {meadowRoute,flightClock} from '../experience/web/passage.mjs'
import {decodeRows,localHeight} from '../experience/web/survey-ground.mjs'
const M=111195,rad=Math.PI/180,cos=Math.cos(58.49*rad),keys=new Set()
const air=(e,n)=>({source:'teaching-simulation',windEastMps:e,windNorthMps:n})
function flight(wind,yaw=0,hz=60,seconds=10){
 const p={lat:58.49,lon:24.98,altitude:500,bank:0,yaw,speed:20},f=createWildFlock(p);let s,joined=false;const dt=1/hz
 p.airMass=wind
 for(let i=0;i<seconds*hz;i++){pilotStep(p,keys,dt,false);s=f.step(p,dt);joined||=s.role==='member'}
 return {p,s,joined}
}
test('body aerodynamics stay exactly the same. Wind changes distance over the map and not sink, effort or flight heading',()=>{
 for(const yaw of [0,Math.PI,.5*Math.PI])for(const hz of [15,60,120]){
  const base=flight(null,yaw,hz),still=flight(air(0,0),yaw,hz)
  for(const k of ['lat','lon','altitude','airspeed','glideBlend','effort','yaw','speed'])assert.equal(base.p[k],still.p[k])
  for(const w of [air(0,6),air(0,-6),air(6,0),air(-6,0),air(2,4)]){
   const a=flight(w,yaw,hz)
   for(const k of ['altitude','airspeed','glideBlend','effort','yaw','speed'])assert.equal(base.p[k],a.p[k])
   assert(Math.abs((a.p.lat-base.p.lat)*M-w.windNorthMps*10)<.0001)
   assert(Math.abs((a.p.lon-base.p.lon)*M*cos-w.windEastMps*10)<.01)
   for(const [i,q] of a.s.slots.entries()){
    const b=base.s.slots[i];assert(Math.hypot(q.east-b.east,q.north-b.north)<.015)
    assert.equal(q.altitude,b.altitude);assert.equal(q.id,b.id)
   }
   assert.equal(a.joined,base.joined);assert(Math.abs(a.s.forward-base.s.forward)<.015)
  }
 }
})
test('one tagged weather vector from the public lesson; no wind during pause, opposing winds cannot break map bounds',()=>{
 for(const utc of [Date.UTC(2014,9,5,9,45),Date.UTC(2014,8,21,9)]){
  const w=teachingWeather(58.49,24.98,utc,.45,true);assert(w.windEastMps||w.windNorthMps);const {p,s}=flight(w)
  const f=createWildFlock(p),q=f.step(p,0),saved=q.slots.map(x=>[x.lat,x.lon,x.altitude]),before=[p.lat,p.lon,p.altitude]
  for(let i=0;i<40;i++){pilotStep(p,keys,0,false);f.step(p,0)}assert.deepEqual([p.lat,p.lon,p.altitude],before);assert.deepEqual(q.slots.map(x=>[x.lat,x.lon,x.altitude]),saved)
  assert.equal(s.slots.length,7)
 }
 const p={lat:59.97999,lon:32.97999,speed:24,yaw:0,altitude:500,bank:0,airMass:air(5,4)}
 pilotStep(p,keys,.32,false);assert(p.edge);assert.equal(p.lat,59.98);assert.equal(p.lon,32.98)
 assert.equal(teachingWeather(58.49,24.98,0,-.2,false),null)
})
test('terrain look-ahead uses actual ground drift (stress test on published Tatra raster; not enabled in this lesson)',()=>{
 const [a,b]=meadowRoute(),cs=Math.cos(a.lat*rad),yaw=Math.atan2((b.lon-a.lon)*cs,b.lat-a.lat)
 const sheet={W:1344,H:1200,base:0,step:16,fine:true}
 const raw=gunzipSync(readFileSync(new URL('../experience/web/tatra-ground.bin.gz',import.meta.url))),z=decodeRows(raw.subarray(0,2*sheet.W*sheet.H),sheet)
 const ground=(x,y)=>localHeight(z,sheet,(x-19.88)/.46,(y-49.085)/.27,0,1)
 for(const w of [air(0,0),air(8,0),air(0,6),air(-4,3)]){
  const p={...a,altitude:a.height,yaw,speed:20,airMass:w},f=createWildFlock(p)
  let low=Infinity
  for(let k=0;k<2250;k++)for(const q of f.step(p,1/30,null,ground).slots){const h=ground(q.lon,q.lat);if(Number.isFinite(h))low=Math.min(low,q.altitude-h)}
  assert(low>5,[w,low])
 }
})
test('a common air mass preserves the two genuine leader exchanges, including reticle identity and score',()=>{
 for(const hz of [15,60])for(const wind of [air(0,0),air(7.1,3.8),air(-5,-2),air(5,-4)]){
  const p={lat:58.49,lon:24.98,altitude:565,bank:0,yaw:0,speed:20,clearance:440,airMass:wind},f=createWildFlock(p),dt=1/hz;let s=f.step(p,0,4),mode=0,seen=0
  for(let i=0;i<46*hz;i++){
   if(!mode&&s.role==='member')mode=1
   if(mode===1&&s.forward>2.3)mode=2
   if(mode===2&&s.relay.phase==='offered')mode=3
   if(mode===3&&s.relay.phase==='exchange')mode=4
   p.speed=mode===1?23.7:mode===3?16.7:20
   p.yaw=s.course+Math.max(-.15,Math.min(.15,(2.6-s.lateral)*.07||0))
   const e=Math.sin(p.yaw)*p.speed+wind.windEastMps,n=Math.cos(p.yaw)*p.speed+wind.windNorthMps
   p.lat+=dt*n/M;p.lon+=dt*e/(M*Math.cos(p.lat*rad))
   s=f.step(p,dt,4);assert.equal(s.target.id,4)
   assert(Math.abs(s.groundSpeed-Math.hypot(n,e))<.001,'actual ground speed, not body speed')
   if(s.relay.count>seen){seen++;assert.equal(s.relay.point,seen%2);mode=1;if(seen===2)break}
  }
  assert.equal(seen,2)
 }
})

test('a slow rendered challenge spends only the time flown; real replay and pauses keep their original clock',()=>{
 const f=flightClock(440),tour=flightClock(440)
 assert.deepEqual(f.read(0,.25),{travel:0,seconds:0})
 tour.read(0)
 // 2 seconds at 440x followed by 2 seconds at 110x: preserve the weighted rate.
 f.rate(110,2000);tour.rate(110,2000)
 assert.deepEqual(f.read(4000,.25),{travel:68750,seconds:.25})
 assert.deepEqual(tour.read(4000),{travel:1100000,seconds:1})
 assert.deepEqual(f.read(4200,.25),tour.read(4200))
 f.reset();assert.deepEqual(f.read(60000,.25),{travel:0,seconds:0})
 // 90 seconds of the same simulated itinerary at common and deliberately low rates.
 for(const dt of [1000/60,100,1000]){
  const c=flightClock(440);c.read(0,.25);let travelled=0,flown=0
  for(let now=dt;flown<90-1e-8;now+=dt){const s=c.read(now,.25);travelled+=s.travel;flown+=s.seconds}
  assert(Math.abs(travelled-440000*flown)<.001)
 }
})
