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
