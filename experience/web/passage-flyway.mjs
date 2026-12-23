// An authored wetland passage, not a wildlife detection or a path from bird 3104.
// This local corridor is tied to landscape coordinates, not spawned from the camera.
const LAT=58.48883,LON=24.98363,PERIOD=900,SPREAD=48;
const northScale=111320,eastScale=northScale*Math.cos(LAT*Math.PI/180);
const mod=(v,b)=>((v%b)+b)%b;
export function riisaPassage(lat,lon,stamp,solarUp,weather,clearance){
 if(![lat,lon,stamp,solarUp,clearance].every(Number.isFinite)||weather?.source!=='teaching-simulation')return null;
 if(Math.abs(lat-LAT)>.014||Math.abs(lon-LON)>.026||clearance<0||clearance>310||solarUp<-.064)return null;
 const {monthUTC:m,cloudCover:cc,rainMmH:rain,visibilityKm:visibility,windEastMps:e,windNorthMps:n}=weather;
 if(![m,cc,rain,visibility,e,n].every(Number.isFinite)||m!==new Date(stamp).getUTCMonth()+1||![9,10].includes(m)||rain>2.1||visibility<1.8)return null;
 const seconds=stamp/1000,cycle=Math.floor(seconds/PERIOD),phase=mod(seconds,PERIOD)-13;
 if(Math.abs(phase)>SPREAD)return null;
 // Deterministic passage between open marsh and the edge of the cover. Flight
 // behaviour is illustrative; moisture/visibility limit the shot, not the science.
 const jitter=Math.sin(cycle*2.399963)*.085,angle=-1.79+jitter,v=12.5+.3*Math.sin(cycle*.715);
 const ve=Math.sin(angle)*v+.19*e,vn=Math.cos(angle)*v+.19*n;
 const east=(lon-LON)*eastScale,north=(lat-LAT)*northScale;
 const x=phase*ve-east,z=phase*vn-north;
 if(Math.hypot(x,z)>525)return null;
 return {east:x,north:z,ag:65+.8*Math.sin(phase*.12+.4),heading:Math.atan2(ve,vn),
  ve,vn,wingTime:phase+SPREAD,turn:.035*Math.cos(phase*.10),clear:visibility,epoch:cycle};
}
// Lead + two offset wingmates, phases intentionally not simultaneous.
export function flockSlot(pass,i){
 const [back,side]=[[0,0],[3.9,2.25],[7.1,-4.1]][i];
 const sin=Math.sin(pass.heading),cos=Math.cos(pass.heading),t=pass.wingTime;
 return {east:pass.east-back*sin+side*cos,north:pass.north-back*cos-side*sin,
  ag:pass.ag+.34*i+.07*Math.sin(t*4.2+i*1.7),heading:pass.heading,bank:pass.turn+.016*Math.sin(t*.8+i),
  beat:t*(1+i*.012)+i*.19,glide:.12+.48*(.5+.5*Math.sin(t*.55+i*.71))**3};
}

// Local, bounded reaction to a predicted close pass in free play only. The base
// route remains fixed in the world; a diverging player does not tow the flock.
export function easeVisitor(state,slot,pass,dy,pilot,dt){
 if(!pilot||!(dt>0)){if(!pilot)state.side=state.rise=state.roll=0;return state}
 const step=Math.min(.12,dt),sn=Math.sin(pass.heading),cs=Math.cos(pass.heading);
 const de=pass.ve-pilot.speed*Math.sin(pilot.yaw),dn=pass.vn-pilot.speed*Math.cos(pilot.yaw),du=Number.isFinite(pilot.vz)?-pilot.vz:0;
 const speed2=de*de+dn*dn+du*du;
 const tau=speed2?Math.max(0,Math.min(.95,-(slot.east*de+slot.north*dn+dy*du)/speed2)):0;
 const e=slot.east+de*tau,n=slot.north+dn*tau,u=dy+du*tau;
 const margin=Math.max(0,1-Math.hypot(e,n,u)/5.5);
 const side=e*cs-n*sn,sign=Math.abs(side)>.18?Math.sign(side):state.sign;
 const k=1-Math.exp(-step*(margin>0?3.2:1.3)),prev=state.side;
 state.side+=(sign*2.6*margin*margin-state.side)*k;
 state.rise+=(1.15*margin*margin-state.rise)*k;
 state.roll+=(Math.max(-.15,Math.min(.15,(state.side-prev)/step*.05))-state.roll)*(1-Math.exp(-step*4));
 return state;
}

// Public October wetland lesson: an authored hunter, not telemetry or a recorded sighting.
// ESA WorldCover 2021 native grassland cell (648,450). Never use the player's ground class
// as a stand-in for the field under a remote animal.
const FIELD_LAT=58.491458333333334,FIELD_LON=24.976041666666667,FIELD_E=111320*Math.cos(FIELD_LAT*Math.PI/180);
const clamp01=x=>Math.min(1,Math.max(0,x)),ss=x=>{const t=clamp01(x);return t*t*(3-2*t)};
function ramp(t,k){const x=Math.max(0,t);return x<k?x*x/(2*k):x-k*.5}
function rampDx(t,k){return clamp01(t/k)}
export function riisaRaptor(lat,lon,utc,up,w,agl,sampleCover){
 if(w?.source!=='teaching-simulation'||!Number.isFinite(utc)||!Number.isFinite(lat)||!Number.isFinite(lon)||!Number.isFinite(up)||!Number.isFinite(agl)||up<.13||agl<0||agl>220)return null;
 if(Math.abs(lat-FIELD_LAT)>.013||Math.abs(lon-FIELD_LON)>.025||w.monthUTC!==new Date(utc).getUTCMonth()+1||![9,10].includes(w.monthUTC))return null;
 const wind=Math.hypot(w.windEastMps,w.windNorthMps);if(!Number.isFinite(wind)||!Number.isFinite(w.rainMmH)||!Number.isFinite(w.visibilityKm)||w.rainMmH>1.5||w.visibilityKm<3||wind>15)return null;
 const sec=utc/1000,epoch=Math.floor(sec/1200),s=mod(sec,1200)-350;if(Math.abs(s)>135||sampleCover?.(FIELD_LON,FIELD_LAT)!==30)return null;
 // A continuous approach, a brief wind-facing kite, then depart. Legs/feet have an
 // independent near-vertical hover pose. The hunting location does not track the player.
 const beta=Math.sin(epoch*2.39996)*.55,a=1.04+.18*beta,ce=Math.sin(a),cn=Math.cos(a);
 const before=-s-5,after=s-11,inSpeed=10.3,outSpeed=13.5,into=inSpeed*ramp(before,12),away=outSpeed*ramp(after,16);
 const x=into*ce-away*.93+2.2*Math.sin(.18*s+beta);
 const n=into*cn+away*.37+1.7*Math.sin(.21*s+.8+beta);
 const ve=-inSpeed*rampDx(before,12)*ce-outSpeed*rampDx(after,16)*.93+.396*Math.cos(.18*s+beta);
 const vn=-inSpeed*rampDx(before,12)*cn+outSpeed*rampDx(after,16)*.37+.357*Math.cos(.21*s+.8+beta);
 const e=x-(lon-FIELD_LON)*FIELD_E,nn=n-(lat-FIELD_LAT)*111320;
 if(Math.hypot(e,nn)>275)return null;
 const slow=ss((6-Math.hypot(ve,vn))/5),aero=ss((wind-2.6)/3.7);
 return {east:e,north:nn,ag:36+.9*Math.sin(.13*s+beta)+Math.min(12,away*.035),heading:Math.atan2(ve-w.windEastMps,vn-w.windNorthMps),
  ve,vn,bank:.15*Math.sin(.18*s+beta)*(1-slow),hover:slow*aero,beat:.17+.45*slow*(1-aero)+.16*Math.sin(.47*s+beta)**2,
  time:s+140,epoch};
}
