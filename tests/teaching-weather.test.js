import test from 'node:test'
import assert from 'node:assert/strict'
import {teachingWeather as weather,riisaLesson} from '../experience/web/passage-weather.mjs'
import {solar} from '../experience/web/passage.mjs'
const t0=Date.UTC(2014,8,25)
test('private, unknown time and non-geographic points never acquire measured weather',()=>{
 assert.equal(weather(59,26,t0,.1,false),null);assert.equal(weather(59,26,NaN,.1,true),null);assert.equal(weather(91,26,t0,.1,true),null)
})
test('one evolving public weather field survives rewind and camera turns; accepted weather is not a historical observation',()=>{
 let min=100,max=0,sawRain=false,sawSpread=false,peak=0;
 for(let i=1;i<=96*12;i++){
  const t=t0+900000*i,up=solar(t,58.488544,24.981708).up;
  const a=weather(58.488544,24.981708,t,up,true),b=weather(58.488544,24.981708,t+1000,up,true);
  assert.deepEqual(a,weather(58.488544,24.981708,t,up,true));
  assert.equal(a.source,'teaching-simulation');assert.ok(a.wetness>=0&&a.wetness<=1&&a.rainMmH>=0&&a.rainMmH<=5);
  assert.ok(Math.abs((b.driftEastKm-a.driftEastKm)*1000+a.windEastMps)<.002);
  assert.ok(Math.abs((b.driftNorthKm-a.driftNorthKm)*1000+a.windNorthMps)<.002);
  min=Math.min(min,a.visibilityKm);max=Math.max(max,a.visibilityKm);
  if(a.rainMmH>4)sawRain=true;if(a.airVisibilityKm-a.visibilityKm>4)sawSpread=true;peak=Math.max(peak,a.cloudCover);
 }
 assert.ok(min<2&&max>45&&sawRain&&sawSpread&&peak>.9)
 const ft=Date.UTC(2014,8,25,17);const f=weather(59.273,25.716,ft,solar(ft,59.273,25.716).up,true);assert.ok(f.visibilityKm<1 && f.airVisibilityKm>5)
})

test('Riisa uses the same 75-second authored geometry under two real daylight sun directions and two simulated weathers',()=>{
 const a=riisaLesson(false),b=riisaLesson(true)
 assert.deepEqual(a.map(p=>[p.lat,p.lon,p.height]),b.map(p=>[p.lat,p.lon,null]))
 for(const r of [a,b]){
  assert.equal(r.at(-1).time-r[0].time,75000)
  assert.ok(r.every(p=>p.height===null),'there is no measured bird height on an authored habitat exercise')
 }
 const state=r=>{const p=r[0],t=+p.time,s=solar(t,p.lat,p.lon);assert.ok(s.up>.4);return weather(p.lat,p.lon,t,s.up,true)}
 assert.equal(state(a).rainMmH,0);assert.ok(state(b).rainMmH>4)
})
