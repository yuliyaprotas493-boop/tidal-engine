import test from 'node:test'
import assert from 'node:assert/strict'
import {pilotStep} from '../experience/web/pilot-input.mjs'
import {contactHeight,restClearance,stopoverStep} from '../experience/web/ground-flight.mjs'
const floor=21.816,init=()=>({lat:58.4865,lon:24.986125,yaw:Math.PI,altitude:floor+8,clearance:8,speed:13,vz:-.5,airspeed:13.01,flightPitch:-.03,flightRoll:.1})
const A=(p,keys,dt,site)=>{p.clearance=p.altitude-floor;pilotStep(p,new Set(keys),dt,false,null,null,false,site?()=>(p,c,dt)=>stopoverStep(p,c,dt,site):null)}
const open=()=>({kind:'grassland',canLand:true,groundM:floor})
for(const fps of [60,15,5])test('approach, flare, stop, wait and take off without snapping: '+fps,()=>{
 const p=init(),start=p.lat,ph=new Set();let calls=0;const site=()=>{calls++;return open()}
 for(let i=0;i<fps*24;i++){const before=p.altitude,z=p.lat;A(p,['KeyS'],1/fps,site);if(p.stopover)ph.add(p.stopover.phase);assert.ok(Math.abs(p.altitude-before)<3/fps);assert.ok((z-p.lat)*111195<14/fps);assert.ok(p.altitude>=floor+contactHeight-1e-8)}
 assert.deepEqual([...ph],['approach','flare','rest']);assert.ok((start-p.lat)*111195>20);assert.ok(calls<140)
 assert.equal(p.speed,0);assert.equal(p.stopover.fold,1);assert.ok(Math.abs(restClearance(p)-contactHeight)<1e-6)
 const parked=[p.lat,p.lon,p.altitude],n=calls;for(let i=0;i<fps*4;i++)A(p,[],1/fps,site)
 assert.deepEqual([p.lat,p.lon,p.altitude],parked);assert.equal(calls,n)
 let seen=false;for(let i=0;i<fps*6;i++){const z=p.altitude;A(p,['Space'],1/fps,site);assert.ok(Math.abs(p.altitude-z)<(p.stopover?4.15:Math.max(5,Math.abs(p.vz)+1))/fps);seen||=p.stopover?.phase==='launch'}
 assert.ok(seen);assert.equal(p.stopover,undefined);assert.ok(p.altitude>floor+6);assert.ok(p.speed>9)
})
test('uncertified terrain, excessive crosswind and null private interface do not engage',()=>{
 for(const [site,w] of [[null,null],[()=>({...open(),groundM:NaN}),null],[()=>({...open(),kind:'wetland'}),null],[open,{source:'teaching-simulation',windEastMps:12}]]){
 const p=init();p.weather=w;A(p,['KeyS'],.2,site);assert.equal(p.stopover,undefined);assert.equal(restClearance(p),6)}
})
test('loss of safe corridor aborts, does not snap the bird to six metres',()=>{
 const p=init();for(let i=0;i<200;i++)A(p,['KeyS'],1/60,open);const z=p.altitude
 for(let i=0;i<12;i++)A(p,['KeyS'],1/60,()=>({canLand:false}))
 assert.equal(p.stopover.phase,'launch');assert.ok(Math.abs(p.altitude-z)<.5);assert.ok(restClearance(p)<6)
})

test('ordinary flight never requests optional stopover code, including slow frames and overhead braking',()=>{
 let reads=0;const request=()=>{reads++;return null},p=init()
 for(const [clearance,keys] of [[60,['KeyS']],[8,[]],[8,['KeyS','KeyD']],[8,['KeyS','Space']]]){p.clearance=clearance;pilotStep(p,new Set(keys),.25,false,null,null,false,request)}
 assert.equal(reads,0)
 Object.assign(p,init());pilotStep(p,new Set(['KeyS']),.25,false,null,null,false,request)
 assert.equal(reads,1);assert.equal(p.stopover,undefined)
})

test('a planted foot does not integrate tiny final-step survey offsets on each display frame',()=>{
 const p=init();for(let i=0;i<1500;i++)A(p,['KeyS'],1/60,open)
 assert.equal(p.stopover.phase,'rest');const lon=p.lon,lat=p.lat,liveFloor=floor+.00028821
 for(let i=0;i<3600;i++){
  A(p,[],1/60,open);p.altitude=Math.max(p.altitude,liveFloor+restClearance(p))
  assert.equal(p.altitude,liveFloor+contactHeight);assert.deepEqual([p.lon,p.lat],[lon,lat])
 }
})
