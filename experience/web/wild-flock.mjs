// Local teaching simulation only; never write these autonomous birds into a GPS route.
// Angles: absolute bearing clockwise from true north, pitch positive above horizon.
// Local up/east/north in metres; speed in m/s. The anchor is sampled from the
// session origin and elapsed simulation time, never from the live player's yaw.
export const WILD_MAX_STEP=.32
const DEG=Math.PI/180, M=111195
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x))
const wrap=a=>Math.atan2(Math.sin(a),Math.cos(a))
export function createWildFlock(start){
 const lat0=start.lat,lon0=start.lon,yaw0=start.yaw,h0=start.altitude,cruise=start.speed
 if(![lat0,lon0,yaw0,h0,cruise].every(Number.isFinite)||cruise<=0)throw Error('finite teaching flight pose required')
 const mlon=M*Math.max(.01,Math.cos(lat0*DEG)),s=Math.sin(yaw0),c=Math.cos(yaw0)
 const slots=Array.from({length:7},(_,id)=>({id,screenX:null,screenY:null,visible:false}))
 const snap={slots,target:slots[0],role:'solo',distance:Infinity,speedError:0,headingError:0,time:0}
 let time=0,join=0,leave=0,lead=0,unlead=0,member=false,leading=false,blend=0
 function step(p,seconds,trackedId=null){
  // Pause/background handling belongs to the flight clock. Never catch up a
  // suspended simulation by jumping the whole flock forward in one frame.
  const dt=clamp(Number.isFinite(seconds)?seconds:0,0,WILD_MAX_STEP)
  time+=dt
  const px=wrap((p.lon-lon0)*DEG)/DEG*mlon, pn=(p.lat-lat0)*M
  const along=13.5+cruise*time
  const cross=-3.25+.038*cruise*(1-Math.cos(.11*time))/.11
  const ax=along*s+cross*c, an=along*c-cross*s
  const course=yaw0+Math.atan(.038*Math.sin(.11*time))
  const sc=Math.sin(course),cc=Math.cos(course),ah=h0+.65*Math.sin(.38*time)
  const travelSpeed=cruise*Math.hypot(1,.038*Math.sin(.11*time))
  // NPC leader yields a real slot smoothly when the player earns the point.
  // The flock's route itself stays independent even when the player is leading.
  blend+=(Number(leading)-blend)*(-Math.expm1(-dt*1.4))
  let closest=slots[0]
  for(const q of slots){
   const i=q.id,row=Math.ceil(i/2),sign=i%2?1:-1,t=time
   const side=(i?sign*(row*3.05+blend*.6):-2.65*blend)+.15*Math.sin(.72*t+i*1.2)
   const f=-row*4.05-blend*(i?1.65:2.2)+.12*Math.cos(.6*t+i)
   const wx=ax+side*cc+f*sc, wn=an-side*sc+f*cc
   q.east=wx-px;q.north=wn-pn;q.altitude=ah+.24*Math.sin(.89*t+i*1.1);q.up=q.altitude-p.altitude
   q.lat=lat0+wn/M;q.lon=lon0+wx/mlon
   q.heading=q.yaw=course+.011*Math.sin(.81*t+i)
   q.bank=.035*Math.cos(.11*t)+.009*Math.sin(.54*t+i);q.speed=travelSpeed
   q.distance=Math.hypot(q.east,q.north,q.up);q.bearing=Math.atan2(q.east,q.north)
   q.pitch=Math.atan2(q.up,Math.hypot(q.east,q.north))
   if(q.distance<closest.distance)closest=q
  }
  const angle=Math.abs(wrap(p.yaw-course)),speed=Math.abs(p.speed-travelSpeed)
  const aligned=angle<.55&&speed<Math.max(3,cruise*.22)&&Math.abs(closest.up)<5
  const near=closest.distance<=12
  join=aligned&&near?join+dt:0
  const far=closest.distance>18||Math.abs(closest.up)>9||angle>.92||speed>Math.max(7,cruise*.46)
  leave=far?leave+dt:0
  if(!member&&join>=1.1)member=true
  if(member&&leave>=.55){member=false;leading=false;lead=0;unlead=0}
  const forward=(px-ax)*sc+(pn-an)*cc, lateral=(px-ax)*cc-(pn-an)*sc
  const point=member&&aligned&&forward>1.1&&forward<13&&Math.abs(lateral)<4.5
  lead=point?lead+dt:0
  if(!leading&&lead>=1.15)leading=true
  const lost=!member||forward<-.7||forward>18||Math.abs(lateral)>7||angle>.78
  unlead=lost?unlead+dt:0
  if(leading&&unlead>=.55)leading=false
  snap.role=leading?'leader':member?'member':near&&aligned?'approach':'solo'
  snap.target=Number.isInteger(trackedId)&&slots[trackedId]?slots[trackedId]:closest
  snap.distance=closest.distance;snap.speedError=speed;snap.headingError=angle;snap.time=time
  snap.course=course;snap.forward=forward;snap.lateral=lateral;snap.dt=dt
  return snap
 }
 return {step}
}
