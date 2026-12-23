// White-fronted goose, public free flight only. Tuned play controls, not measured telemetry.
// 'floor' is the current surveyed grass surface, never an observation from a research track.
const clamp=(x,l,h)=>Math.max(l,Math.min(h,x)),near=(x,t,v)=>x+clamp(t-x,-v,v)
const approachMemo=new WeakMap()
export const contactHeight=.12
export function restClearance(p){
 const st=p?.stopover;if(!st||!['approach','flare','rest','launch'].includes(st.phase))return 6
 if(!Number.isFinite(st.floor)||!Number.isFinite(p.altitude))return 6
 // Only the individual bird’s trajectory opens the last six metres. A roof/obstacle still uses
 // its ordinary clearance in the renderer. During a go-around never snap the bird up.
 return st.phase==='rest'?contactHeight:clamp(p.altitude-st.floor,contactHeight,6)
}
export function stopoverStep(p,c,dt,readSite){
 if(!(dt>0&&Number.isFinite(dt))||!readSite&&!p.stopover)return false
 let s=p.stopover
 const brake=c.throttle<-.5&&!c.lift&&!c.turn,up=c.lift>0
 const permitted=site=>site?.canLand&&site.kind==='grassland'&&Number.isFinite(site.groundM)
 const w=p.weather?.source==='teaching-simulation'?p.weather:null
 const cross=w?(w.windEastMps||0)*Math.cos(p.yaw)-(w.windNorthMps||0)*Math.sin(p.yaw):0
 const tail=w?(w.windEastMps||0)*Math.sin(p.yaw)+(w.windNorthMps||0)*Math.cos(p.yaw):0
 // Gameplay approach envelope, not a measured species flight limit.
 const windOK=Math.abs(cross)<9&&tail<8&&(!w||!(w.gustMps>17))
 if(!s){
  if(!brake||!Number.isFinite(p.clearance)||p.clearance>14||p.clearance<2||p.speed>19||p.speed<5||p.vz< -4.5)return false
  if(!windOK)return false
  let memo=approachMemo.get(p)
  if(memo&&memo.api===readSite&&Math.abs(p.lat-memo.lat)<1.1e-5&&Math.abs(p.lon-memo.lon)<2e-5&&Math.abs(p.yaw-memo.yaw)<.10&&memo.ttl>0){memo.ttl-=dt}
  else{memo={api:readSite,lat:p.lat,lon:p.lon,yaw:p.yaw,ttl:.12,site:readSite(p.lon,p.lat,p.yaw,p)};approachMemo.set(p,memo)}
  const site=memo.site
  if(!permitted(site))return false
  if(Math.abs(p.altitude-site.groundM-p.clearance)>1.2)return false
  s=p.stopover={phase:'approach',floor:site.groundM,fold:0,feet:0,t:0,obs:0,site,ttl:.12,east:p.lon,north:p.lat}
 }
 // Revalidate the actual location plus forward corridor, never steer towards an invisible waypoint.
 // Resting costs no repeated habitat scans. Airborne checks are spatially throttled by the caller.
 s.ttl-=dt
 if(s.phase!=='rest'&&s.phase!=='launch'&&(s.ttl<=0||Math.abs(p.lat-s.north)>1.5e-5||Math.abs(p.lon-s.east)>2.6e-5)){
  s.site=readSite?.(p.lon,p.lat,p.yaw,p);s.ttl=.12;s.east=p.lon;s.north=p.lat
 }
 const safe=permitted(s.site)&&windOK&&typeof readSite==='function'
 if(safe)s.floor=s.site.groundM
 p.flightRoll=near(p.flightRoll||0,0,1.8*dt)
 if(s.phase==='approach'||s.phase==='flare'){
  if(!safe||up||c.throttle>0||((c.throttle===0||c.turn)&&p.altitude-s.floor>contactHeight+.05)){s.phase='launch';s.t=0}
 }
 if(s.phase==='rest'&&up){s.phase='launch';s.t=0}
 s.t+=dt
 const agl=Math.max(0,p.altitude-s.floor)
 if(s.phase==='rest'){
  // The final substep can travel a fraction beyond the last verified support. Do not integrate
  // that millimetric height difference every render; the local live floor anchors the feet.
  p.altitude=s.floor+contactHeight
  p.speed=p.airspeed=p.vz=p.effort=p.bank=0;p.flightPitch=0;p.glideBlend=1
  s.obs+=dt;s.fold=near(s.fold,1,1.5*dt);s.feet=1
  return true
 }
 if(s.phase==='launch'){
  s.fold=near(s.fold,0,1.8*dt)
  p.effort=1;p.glideBlend=near(p.glideBlend??1,0,2*dt)
  p.speed=near(p.speed,16,3.7*dt)
  // On the ground the first strokes unfold and build forward speed, followed by lift.
  const v=clamp((p.speed-2.5)*.48,.0,4.1)
  p.vz=near(p.vz||0,v,3.9*dt);p.altitude+=p.vz*dt
  p.altitude=Math.max(s.floor+contactHeight,p.altitude);p.airspeed=Math.hypot(p.speed,p.vz)
  p.flightPitch=near(p.flightPitch||0,Math.atan2(p.vz,Math.max(2,p.speed)),.8*dt)
  s.feet=near(s.feet,agl<.55?1:0,1.45*dt)
  if(p.altitude-s.floor>=6.25&&p.speed>=9){delete p.stopover;p.terrainPitchFloor=null}
  return true
 }
 if(agl<2.1&&s.phase==='approach'){s.phase='flare';s.t=0}
 const flare=s.phase==='flare'
 const touching=agl<=contactHeight+.0003
 const target=touching?0:flare?clamp(.9+5.2*Math.max(0,(agl-contactHeight)/1.95),.9,6.4):clamp(6.3+.52*agl,6.3,12.4)
 p.speed=near(p.speed,target,(flare?3.7:2.5)*dt)
 // Bounded vertical response, shallow at the feet; no lateral snap, fixed entry or boost.
 const sink=flare?-clamp(.16+.55*(agl-contactHeight),.14,1.05):-clamp(.95+.09*agl,.95,2.16)
 p.vz=near(p.vz||0,sink,2.4*dt);p.altitude=Math.max(s.floor+contactHeight,p.altitude+p.vz*dt)
 p.airspeed=Math.hypot(p.speed,p.vz);p.glideBlend=near(p.glideBlend??1,flare?.30:.74,1.8*dt)
 p.effort=flare?.36:.16;p.bank=near(p.bank||0,0,.8*dt)
 p.flightPitch=near(p.flightPitch||0,flare?(.10+.08*(1-clamp(agl/2.1,0,1))):Math.atan2(p.vz,p.speed),.7*dt)
 s.feet=near(s.feet,clamp((5.3-agl)/4,0,1),1.15*dt)
 if(p.altitude-s.floor<=contactHeight+.0001){
  p.vz=0;p.speed=near(p.speed,0,5.0*dt);p.airspeed=p.speed
  s.fold=near(s.fold,1,1.1*dt)
  if(p.speed<.09){s.phase='rest';s.t=0;p.speed=p.airspeed=0;p.flightPitch=0;p.glideBlend=1}
 }
 return true
}
