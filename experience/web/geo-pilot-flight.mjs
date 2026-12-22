// A transitional view into the same public SI-unit flight state. No measured or private trajectory.
import {pilotStep} from './pilot-input.mjs'
import {recoverGround} from './flight-dynamics.mjs'
import {localHeight} from './survey-ground.mjs'
import {solar} from './passage.mjs'
import {teachingWeather} from './passage-weather.mjs'
const wrap=x=>Math.atan2(Math.sin(x),Math.cos(x)),clamp=(x,a,b)=>Math.min(b,Math.max(a,x))
export function attachSurveyFlight({truth,raw,spec,draw,subjectAt,isLost=()=>false}){
 const fly=document.querySelector('#fly'),status=document.querySelector('#status'),held=new Set(),canvas=document.querySelector('#map');fly.disabled=false
 const controls=new Set(['KeyA','KeyD','ArrowLeft','ArrowRight','Space','ShiftLeft','ShiftRight','KeyW','KeyS','KeyE','KeyQ','ArrowUp','ArrowDown'])
 let moving=false,failed=false,last=0,flight,base,sim,tick=0,dx=0,dz=0,dy=0,elapsed=0
 const target=(e)=>e.target instanceof HTMLElement&&(e.target.isContentEditable||/^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName))
 const key=(e,on)=>{if(!moving||!controls.has(e.code)||target(e))return;e.preventDefault();on?held.add(e.code):held.delete(e.code)}
 addEventListener('keydown',e=>key(e,true));addEventListener('keyup',e=>key(e,false))
 function stop(){moving=false;held.clear();if(tick)cancelAnimationFrame(tick);tick=0;fly.textContent=flight?'继续试飞':'试飞实地';document.body.dataset.flying='no'}
 function reset(){if(failed)return false;stop();flight=null;base=null;delete canvas.dataset.flight;fly.textContent='试飞实地';return true}
 function failure(e){stop();failed=true;for(const b of document.querySelectorAll('#fly,#bird,#buttons button'))b.disabled=true;document.body.dataset.flightError=String(e);status.textContent='三维绘制已停止，飞行位置与时间已保留。'+(isLost()?'图形设备已断开。':'暂时无法绘制。')+' 可返回正常游玩入口。'}
 addEventListener('message',e=>{if(e.source===window && e.data==='tidal-native-device-state' && isLost())failure('device-lost')})
 addEventListener('blur',stop);document.addEventListener('visibilitychange',()=>{if(document.hidden)stop()})
function frame(t){
  if(!moving||failed)return;
  const committed=flight,oldSim=sim,oldElapsed=elapsed;flight={...committed};
  try {const dt=Math.min(.12,Math.max(0,(t-last)*.001));last=t;pilotStep(flight,held,dt,false,null);
  const u=(flight.lon-spec.w)/(spec.e-spec.w),v=(flight.lat-spec.s)/(spec.n-spec.s);
  if(u<.03||u>.97||v<.03||v>.97){flight=committed;stop();status.textContent='已到公开测绘窗口边缘，试飞暂停。';return}
  const floor=localHeight(raw,spec,u,v,spec.base,1);if(flight.altitude<=floor+6)recoverGround(flight,floor+6);
  const camera=base.camera.slice(),optical=base.optical.slice();const heading=flight.yaw,snYaw=Math.sin(heading),csYaw=Math.cos(heading);camera[0]=flight.lon+(dx*csYaw-dz*snYaw)/(111195*Math.cos(camera[6]*Math.PI/180));camera[1]=flight.lat+(-dx*snYaw-dz*csYaw)/111195;camera[2]=flight.altitude+dy;camera[3]=heading;
  const eyeGround=localHeight(raw,spec,(camera[0]-spec.w)/(spec.e-spec.w),(camera[1]-spec.s)/(spec.n-spec.s),spec.base,1);camera[2]=Math.max(eyeGround+.65,camera[2]);
  const delta=clamp((flight.flightPitch||0)*.65,-.54,.39),cs=Math.cos(delta),sn=Math.sin(delta);
  camera[4]+=delta;for(let i=0;i<4;i++){const a=base.camera[9+4+i],b=base.camera[9+8+i];camera[9+4+i]=cs*a-sn*b;camera[9+8+i]=sn*a+cs*b}
  sim+=dt*1000;const sun=solar(sim,flight.lat,flight.lon),wx=teachingWeather(flight.lat,flight.lon,sim,sun.up,true);camera[7]=sun.up;camera[8]=sun.az;
  optical[0]=(flight.lon-15)/18*1120;optical[1]=(flight.lat-51)/9*1000;optical[2]=wx.driftEastKm;optical[3]=wx.driftNorthKm;optical[4]=wx.cloudCover;optical[5]=wx.wetness;optical[6]=wx.rainMmH;optical[8]=wx.cloudBaseM*.001;
  elapsed+=dt;draw(camera,optical,true,{...flight,yaw:flight.yaw,pitch:flight.flightPitch,bank:flight.flightRoll,time:elapsed,glide:flight.glideBlend??.15});const agl=flight.altitude-floor;status.textContent='里萨 · 试飞 '+agl.toFixed(1)+' 米净空 · '+Math.round(flight.speed*3.6)+' 公里/时 · 实测地面，飞行与天气为教学模拟';
  canvas.dataset.flight=JSON.stringify({lon:flight.lon,lat:flight.lat,course:wrap(flight.yaw),altitude:flight.altitude,agl,speed:flight.speed,utcMs:sim});tick=requestAnimationFrame(frame)
  }catch(e){flight=committed;sim=oldSim;elapsed=oldElapsed;failure(e)}
 }
 fly.onclick=()=>{if(failed)return;if(moving){stop();return}if(!flight){base=truth[Number(document.body.dataset.pose)||0];const c=base.camera;const actor=subjectAt(Number(document.body.dataset.pose)||0);flight={lon:actor.lon,lat:actor.lat,yaw:actor.yaw,altitude:actor.altitude,speed:18};
 const east=(c[0]-actor.lon)*111195*Math.cos(c[6]*Math.PI/180),north=(c[1]-actor.lat)*111195,cs=Math.cos(c[3]),sn=Math.sin(c[3]);dx=east*cs-north*sn;dz=-east*sn-north*cs;dy=c[2]-actor.altitude;elapsed=.21;sim=Date.UTC(2014,9,5,9,45);}last=performance.now();moving=true;fly.textContent='暂停试飞';document.body.dataset.flying='yes';tick=requestAnimationFrame(frame)}
 return {reset,failure}
}
