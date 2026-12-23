import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import {createWildFlock} from '../experience/web/wild-flock.mjs'
import {decodeRows,localHeight} from '../experience/web/survey-ground.mjs'
import {meadowRoute} from '../experience/web/passage.mjs'
const [start,next]=meadowRoute(),M=111195,cos=Math.cos(start.lat*Math.PI/180)
const yaw=Math.atan2((next.lon-start.lon)*cos,next.lat-start.lat),sn=Math.sin(yaw),cs=Math.cos(yaw)
const home=()=>({lat:start.lat,lon:start.lon,altitude:start.height,yaw,speed:20})
const along=(x,y)=>(x-start.lon)*M*cos*sn+(y-start.lat)*M*cs
const run=(read,hz=30,other=0)=>{
 const p=home(),f=createWildFlock(p);p.yaw+=other;p.altitude+=other*100
 let low=Infinity,minStep=Infinity,maxVertical=0,maxTurn=0,change=0,seen=0,prev=null,r
 const sample=(x,y)=>{seen++;return read(x,y)}
 for(let i=0;i<hz*75;i++){
  r=f.step(p,1/hz,null,sample)
  for(const q of r.slots){
   const g=read(q.lon,q.lat);if(Number.isFinite(g))low=Math.min(low,q.altitude-g)
   if(prev){const z=(q.altitude-prev[q.id][0])*hz;maxVertical=Math.max(maxVertical,Math.abs(z));minStep=Math.min(minStep,Math.hypot((q.lon-prev[q.id][1])*cos*M,(q.lat-prev[q.id][2])*M)*hz)}
  }
  prev=r.slots.map(q=>[q.altitude,q.lon,q.lat])
  maxTurn=Math.max(maxTurn,Math.abs(Math.atan2(Math.sin(r.course-yaw),Math.cos(r.course-yaw))))
 }
 const saved=prev.map(q=>q.slice());r.rebaseHeight(p.altitude+30)
 assert.deepEqual(r.slots.map(q=>[q.altitude,q.lon,q.lat]),saved)
 assert(r.slots.every(q=>Math.abs(q.up-(q.altitude-p.altitude-30))<1e-9))
 return {low,minStep,maxVertical,maxTurn,seen,prev}
}
test('seven public teaching geese clear 75s of the actual Tatra meadow raster, with finite climb and no plan rewrites from an ordinary player',()=>{
 const s={W:1344,H:1200,base:0,step:16,fine:true}
 const raw=gunzipSync(readFileSync(new URL('../experience/web/tatra-ground.bin.gz',import.meta.url)))
 const z=decodeRows(raw.subarray(0,2*s.W*s.H),s)
 const ground=(x,y)=>localHeight(z,s,(x-19.88)/.46,(y-49.085)/.27,0,1)
 for(const hz of [15,30,60]){
  const v=run(ground,hz);assert(v.low>5.5);assert(v.maxVertical<5.6);assert(v.minStep>13);assert(v.seen/75<220)
 }
 const a=run(ground),b=run(ground,30,1.7);assert.deepEqual(a.prev,b.prev)
})
test('a flat water surface does not turn the flock; a bank can be flown over and an impassable escarpment is skirted without a height snap',()=>{
 const all=[()=>1119,(x,y)=>1119+Math.max(0,8-Math.abs(along(x,y)-140)/4),(x,y)=>1119+Math.min(140,Math.max(0,along(x,y)-200)*2)]
 const [lake,bank,cliff]=all.map(g=>run(g))
 for(const v of [lake,bank,cliff]){assert(v.low>5.5);assert(v.maxVertical<5.6);assert(v.minStep>12)}
 assert(lake.maxTurn<.05);assert(bank.maxTurn<.05);assert(cliff.maxTurn>.8)
})
test('missing or mixed-version surface retains old flight; pause and later terrain changes cannot teleport the simulation',()=>{
 const a=home(),b=home(),f=createWildFlock(a),u=createWildFlock(b),read=()=>NaN
 let x,y
 for(let i=0;i<70;i++){x=f.step(a,.05);y=u.step(b,.05,null,read)}
 assert.deepEqual(x.slots,y.slots)
 const h=y.slots.map(q=>q.altitude)
 for(let i=0;i<6;i++)u.step(b,0,null,()=>a.altitude+100)
 assert.deepEqual(y.slots.map(q=>q.altitude),h)
 u.step(b,.05,null,()=>a.altitude+100);assert(y.slots.every((q,i)=>Math.abs(q.altitude-h[i])<.3))
})
