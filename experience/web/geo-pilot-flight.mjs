// A transitional view into the same public SI-unit flight state. No measured or private trajectory.
import {pilotStep} from './pilot-input.mjs'
import {recoverGround} from './flight-dynamics.mjs'
import {localHeight} from './survey-ground.mjs'
import {solar} from './passage.mjs'
import {teachingWeather} from './passage-weather.mjs'
const wrap=x=>Math.atan2(Math.sin(x),Math.cos(x)),clamp=(x,a,b)=>Math.min(b,Math.max(a,x))
export function attachSurveyFlight({truth,raw,spec,draw}){
 const fly=document.querySelector('#fly'),status=document.querySelector('#status'),held=new Set(),canvas=document.querySelector('#map');fly.disabled=false
 const controls=new Set(['KeyA','KeyD','ArrowLeft','ArrowRight','Space','ShiftLeft','ShiftRight','KeyW','KeyS','KeyE','KeyQ','ArrowUp','ArrowDown'])
 let moving=false,last=0,flight,base,sim,tick=0
 const target=(e)=>e.target instanceof HTMLElement&&(e.target.isContentEditable||/^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName))
 const key=(e,on)=>{if(!moving||!controls.has(e.code)||target(e))return;e.preventDefault();on?held.add(e.code):held.delete(e.code)}
 addEventListener('keydown',e=>key(e,true));addEventListener('keyup',e=>key(e,false))
 function stop(){moving=false;held.clear();if(tick)cancelAnimationFrame(tick);tick=0;fly.textContent='试飞实地';document.body.dataset.flying='no'}
 addEventListener('blur',stop);document.addEventListener('visibilitychange',()=>{if(document.hidden)stop()})
 function frame(t){
  if(!moving)return;const dt=Math.min(.12,Math.max(0,(t-last)*.001));last=t;const old={lon:flight.lon,lat:flight.lat};pilotStep(flight,held,dt,false,null);
  const u=(flight.lon-spec.w)/(spec.e-spec.w),v=(flight.lat-spec.s)/(spec.n-spec.s);
  if(u<.03||u>.97||v<.03||v>.97){Object.assign(flight,old);stop();status.textContent='已到公开测绘窗口边缘，试飞暂停。';return}
  const floor=localHeight(raw,spec,u,v,spec.base,1);if(flight.altitude<=floor+6)recoverGround(flight,floor+6);
  const camera=base.camera.slice(),optical=base.optical.slice();camera[0]=flight.lon;camera[1]=flight.lat;camera[2]=flight.altitude;camera[3]=flight.yaw;
  const delta=clamp((flight.flightPitch||0)*.65,-.54,.39),cs=Math.cos(delta),sn=Math.sin(delta);
  camera[4]+=delta;for(let i=0;i<4;i++){const a=base.camera[9+4+i],b=base.camera[9+8+i];camera[9+4+i]=cs*a-sn*b;camera[9+8+i]=sn*a+cs*b}
  sim+=dt*1000;const sun=solar(sim,flight.lat,flight.lon),wx=teachingWeather(flight.lat,flight.lon,sim,sun.up,true);camera[7]=sun.up;camera[8]=sun.az;
  optical[0]=(flight.lon-15)/18*1120;optical[1]=(flight.lat-51)/9*1000;optical[2]=wx.driftEastKm;optical[3]=wx.driftNorthKm;optical[4]=wx.cloudCover;optical[5]=wx.wetness;optical[6]=wx.rainMmH;optical[8]=wx.cloudBaseM*.001;
  draw(camera,optical);const agl=flight.altitude-floor;status.textContent='里萨 · 试飞 '+agl.toFixed(1)+' 米净空 · '+Math.round(flight.speed*3.6)+' 公里/时 · 实测地面，飞行与天气为教学模拟';
  canvas.dataset.flight=JSON.stringify({lon:flight.lon,lat:flight.lat,course:wrap(flight.yaw),altitude:flight.altitude,agl,speed:flight.speed});tick=requestAnimationFrame(frame)
 }
 fly.onclick=()=>{if(moving){stop();return}base=truth[Number(document.body.dataset.pose)||0];const c=base.camera;flight={lon:c[0],lat:c[1],yaw:c[3],altitude:c[2],speed:18};sim=Date.UTC(2014,9,5,9,45);last=performance.now();moving=true;fly.textContent='暂停试飞';document.body.dataset.flying='yes';tick=requestAnimationFrame(frame)}
 return stop
}
