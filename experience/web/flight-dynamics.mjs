// Public free-flight simulation only. Tuned controls, not measured goose telemetry.
// SI metres/seconds, radians: course clockwise from north; pitch positive up.
// p.speed is horizontal transport speed; p.airspeed is speed along the flight path.
const clamp=(x,a,b)=>Math.min(b,Math.max(a,x))
const wrap=x=>Math.atan2(Math.sin(x),Math.cos(x))
const move=(a,b,max)=>a+clamp(b-a,-max,max)
const smooth=(a,b,t)=>a+(b-a)*t
const finite=Number.isFinite
const G=9.81, TRIM=-.062, MIN=8,MAX=43
const sat=x=>clamp(x,-1,1)
export function advanceFlight(p,c,seconds){
 if(!(seconds>0&&finite(seconds)))return p
 const turn=sat(c.turn||0),lift=sat(c.lift||0),throttle=sat(c.throttle||0)
 const active=c.assist&&!turn&&!lift&&!throttle&&!c.lookAround
 // Keep flying the last commanded course/slope while the pilot looks away.
 // The observation camera may face anywhere and must never nudge the bird.
 if(!c.lookAround){
  p.driveCourse=finite(c.viewHeading)?c.viewHeading:null
  p.drivePitch=finite(c.viewPitch)?c.viewPitch:null
 }
 const steer=finite(p.driveCourse),gaze=finite(p.drivePitch)
 p.airspeed??=clamp(Math.hypot(p.speed||20,p.vz||0),MIN,MAX)
 p.flightPitch??=Math.atan2(p.vz||0,p.speed||20)
 p.glideBlend??=1;p.bank??=0
 for(let rem=Math.min(seconds,.32);rem>1e-9;rem-=1/60){
  const dt=Math.min(rem,1/60),v=Math.max(MIN,p.airspeed),b=p.bank
  // Signed keyboard turn always wins. Merely glancing around never commands course.
  let yaw=turn||(steer?clamp(wrap(p.driveCourse-p.yaw)*1.8,-1,1):0)
  let target=TRIM, power=Math.max(0,throttle),brake=Math.max(0,-throttle)
  if(gaze){
   const a=p.drivePitch,extra=Math.max(0,Math.abs(a)-.040)
   target+=Math.sign(a)*extra
  }
  if(lift)target=lift>0?Math.max(target,.47*lift):Math.min(target,.62*lift)
  if(active){
   const t=c.assist,near=clamp((t.distance-6)/19,0,1),course=t.yaw+wrap(t.bearing-t.yaw)*near
   yaw=clamp(wrap(course-p.yaw)*1.5,-.64,.64)
   const desiredV=clamp(t.speed+clamp((t.distance-9)*.15,-2,7),8,42)
   const targetVz=clamp((t.altitude-p.altitude)*.38,-8,8)
   target=Math.asin(clamp(targetVz/v,-.66,.66))
   power=clamp((desiredV-v)*.34+.14,0,1);brake=clamp((v-desiredV)*.26,0,1)
  }
  // No free energy from holding the nose up: near stall, let the flight path settle.
  if(!lift&&!active)target-=clamp((13-v)/5,0,1)*.34
  target-=Math.abs(b)*.024
  if(finite(p.terrainPitchFloor))target=Math.max(target,p.terrainPitchFloor)
  target=clamp(target,-1.19,.60)
  // One banking/glide state for navigation and the visible skeleton. Rotations
  // and pullouts take time; looking vertically down is not a teleport.
  p.bank=smooth(b,yaw,1-Math.exp(-4.5*dt))
  const yawRate=p.bank*clamp(.84*Math.sqrt(20/v),.55,1.04)
  if(yawRate)p.yaw=wrap(p.yaw+yawRate*dt)
  p.flightRoll=Math.atan((p.speed||v)*yawRate/G)
  const rate=target>p.flightPitch?.98:.76
  p.flightPitch=move(p.flightPitch,target,Math.min(rate*dt,Math.abs(target-p.flightPitch)*(1-Math.exp(-3.6*dt))))
  // Gravity along the path plus a light drag polar; an active climb supplies
  // wingbeat power but trades speed first. No-input level camera is a true glide.
  const gamma=p.flightPitch, sin=Math.sin(gamma),cos=Math.cos(gamma)
  const drag=.19+.30*(v/20)**2+.12*(20/v)**2+.28*p.bank*p.bank+brake*5.5
  const climbPower=lift>0?lift*clamp(4.6+(20-v)*.32,2,7):active?Math.max(0,G*Math.sin(target)+.62):0
  const drive=(power*5.7+climbPower)*clamp((MAX-v)/9,0,1)
  p.airspeed=clamp(v+(drive-drag-G*sin)*dt,MIN,MAX)
  p.speed=p.airspeed*cos;p.vz=p.airspeed*sin
  p.altitude=clamp(p.altitude+p.vz*dt,-400,5000)
  const work=clamp(Math.max(power,lift,active?climbPower/5:0),0,1)
  p.effort=work
  p.glideBlend=smooth(p.glideBlend,1-work,1-Math.exp(-3.0*dt))
 }
 return p
}
// Apply only an independently sampled contact/obstacle response, after
// rendering. Does not affect the historical teaching path or invent terrain.
export function recoverGround(p,safeAltitude,horizontalLimit){
 if(finite(safeAltitude)){
  p.altitude=Math.max(p.altitude,safeAltitude)
  if((p.vz||0)<0){p.vz=0;p.flightPitch=0;p.airspeed=clamp(p.speed||MIN,MIN,MAX)}
 }
 if(finite(horizontalLimit)&&p.speed>horizontalLimit){
  p.speed=Math.max(0,horizontalLimit)
  p.airspeed=Math.min(MAX,Math.hypot(p.speed,p.vz||0))
 }
 return p
}
