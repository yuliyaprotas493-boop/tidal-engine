import test from 'node:test'
import assert from 'node:assert/strict'
import {advanceFlight,recoverGround} from '../experience/web/flight-dynamics.mjs'
const pose=()=>({yaw:.24,bank:0,altitude:1600,speed:20})
const sim=(p,c,t,rate=60)=>{for(let i=0;i<Math.round(t*rate);i++)advanceFlight(p,c,1/rate);return p}
const path=p=>.5*p.airspeed**2+9.81*p.altitude
test('unpowered neutral glide: slow sink, wings spread, total mechanical energy decays',()=>{
 const p=sim(pose(),{viewPitch:0},1);let energy=path(p), y=p.altitude
 for(let i=0;i<60;i++){advanceFlight(p,{viewPitch:0},1/60);assert.ok(path(p)<=energy+.0001);energy=path(p)}
 assert.ok(p.altitude<y-1&&p.vz> -2);assert.equal(p.glideBlend,1);assert.equal(p.effort,0)
})
test('steep gaze dives progressively: energy exchanges altitude for airspeed, never teleports',()=>{
 const p=sim(pose(),{},2),oldY=p.altitude,oldV=p.airspeed
 advanceFlight(p,{viewPitch:-1.3},1/60);assert.ok(Math.abs(p.vz)<3&&Math.abs(oldY-p.altitude)<.05)
 sim(p,{viewPitch:-1.3},3);assert.ok(p.airspeed>oldV+8&&p.vz< -25&&p.altitude<oldY-30)
 assert.ok(Math.abs(p.speed**2+p.vz**2-p.airspeed**2)<1e-7)
 const dive={...p};sim(p,{viewPitch:.45},3)
 assert.ok(p.vz>4&&p.flightPitch>.2&&p.altitude<dive.altitude)
})
test('Space-equivalent powered climb, Shift descent, independent from WASD yaw',()=>{
 const p=pose();sim(p,{lift:1},1.2);assert.ok(p.altitude>1606&&p.effort>.9&&p.glideBlend<.1)
 const y=p.altitude;sim(p,{lift:-1},2.6);assert.ok(p.altitude<y-6&&p.vz< -8&&p.glideBlend>.9);assert.equal(p.yaw,.24)
})
test('look-around differs by zero: mouse-only camera cannot drive altitude/course',()=>{
 const a=pose(),b=pose()
 sim(a,{lookAround:true,viewHeading:2,viewPitch:-1.3},6)
 sim(b,{lookAround:true,viewHeading:-1.8,viewPitch:1.0},6);assert.deepEqual(a,b)
 const c=sim(pose(),{turn:1,viewHeading:-2,viewPitch:0},1);assert.ok(c.yaw>.80)
})
test('terrain contact consumes vertical dive energy; existing horizontal speed limit wins',()=>{
 const p=sim(pose(),{viewPitch:-1},5),prior=p.altitude
 recoverGround(p,prior+1,12);assert.equal(p.altitude,prior+1);assert.equal(p.speed,12);assert.equal(p.vz,0);assert.equal(p.flightPitch,0)
 const state={...p};advanceFlight(p,{},0);assert.deepEqual(state,p)
})
test('30Hz and 60Hz views share identical physics at the same elapsed time',()=>{
 const a=sim(pose(),{viewPitch:-.73,viewHeading:.4},4,30),b=sim(pose(),{viewPitch:-.73,viewHeading:.4},4,60)
 for(const k of ['yaw','bank','altitude','speed','airspeed','vz','flightPitch'])assert.ok(Math.abs(a[k]-b[k])<1e-8,k)
})
test('forecast terrain recovery lifts via ordinary finite-rate flight; no instant altitude jump',()=>{
 const p=sim(pose(),{viewPitch:-1},2),start={...p}
 p.terrainPitchFloor=.16;advanceFlight(p,{viewPitch:-1},1/60)
 assert.ok(p.flightPitch>start.flightPitch&&Math.abs(p.altitude-start.altitude)<1&&p.vz<0)
 sim(p,{viewPitch:-1},2);assert.ok(p.flightPitch>.1&&p.vz>0)
})
test('starting Alt-look mid-dive does not pull out or turn the bird',()=>{
 const dive={viewHeading:.25,viewPitch:-.9}
 const a=sim(pose(),dive,1.5),b={...a}
 sim(a,{lookAround:true,viewHeading:-2,viewPitch:1.0},1.5)
 sim(b,dive,1.5)
 for(const k of ['yaw','bank','flightPitch','airspeed','altitude'])assert.equal(a[k],b[k],k)
})
