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
 // A body rolls around its own longitudinal axis. Each follower responds
 // a little later; only a close predicted encounter may displace its own lane.
 const motion=slots.map(()=>({yaw:yaw0,bank:0,off:0,v:0,hold:0,side:0}))
 let trim=0,turnRate=0,de=0,dn=0
 function step(p,seconds,trackedId=null){
  // Pause/background handling belongs to the flight clock. Never catch up a
  // suspended simulation by jumping the whole flock forward in one frame.
  const dt=clamp(Number.isFinite(seconds)?seconds:0,0,WILD_MAX_STEP)
  time+=dt
  const px=wrap((p.lon-lon0)*DEG)/DEG*mlon, pn=(p.lat-lat0)*M
  const along=13.5+cruise*time
  const cross=-3.25+.038*cruise*(1-Math.cos(.11*time))/.11
  const baseCourse=yaw0+Math.atan(.038*Math.sin(.11*time))
  const travelSpeed=cruise*Math.hypot(1,.038*Math.sin(.11*time))
  // Only an established point bird can guide the flock. Neighbours need time
  // to adopt a sustained, gentle turn; a sharp peel-away is not a command.
  const error=wrap(p.yaw-baseCourse-trim)
  const guides=leading&&snap.forward>-.7&&snap.forward<18&&
   Math.abs(snap.lateral)<7&&snap.distance<18&&Math.abs(error)<.70&&
   Math.abs(p.speed-travelSpeed)<Math.max(4,cruise*.28)&&Math.abs(p.altitude-h0)<7
  // Recover the leader's line as well as their heading. With heading alone a
  // moderate bend leaves the flock on a parallel line outside joining range.
  const intercept=guides?clamp(snap.lateral/30,-.22,.22):0
  const targetRate=clamp(guides ? 1.3*(error+intercept) : -.24*wrap(trim),-.18,.18)
  turnRate+=(targetRate-turnRate)*(-Math.expm1(-dt/(guides ? .42 : .82)))
  const oldTrim=trim
  trim=wrap(trim+turnRate*dt)
  if(!guides&&Math.abs(trim)<1e-7&&Math.abs(turnRate)<1e-7){trim=0;turnRate=0}
  // Integrate the displaced course; do not teleport to the original line
  // when the human-controlled bird leaves or the flock regains autonomy.
  const midCourse=baseCourse+(oldTrim+wrap(trim-oldTrim)*.5)
  de+=travelSpeed*dt*(Math.sin(midCourse)-Math.sin(baseCourse))
  dn+=travelSpeed*dt*(Math.cos(midCourse)-Math.cos(baseCourse))
  const ax=along*s+cross*c+de, an=along*c-cross*s+dn
  const course=baseCourse+trim
  const sc=Math.sin(course),cc=Math.cos(course),ah=h0+.65*Math.sin(.38*time)
  // The former point bird gives up its slot progressively, not all at once.
  blend+=(Number(leading)-blend)*(-Math.expm1(-dt*1.4))
  let closest=slots[0]
  for(const q of slots){
   const i=q.id,row=Math.ceil(i/2),sign=i%2?1:-1,t=time
   const side=(i?sign*(row*3.05+blend*.6):-2.65*blend)+.15*Math.sin(.72*t+i*1.2)
   const f=-row*4.05-blend*(i?1.65:2.2)+.12*Math.cos(.6*t+i)
   const m=motion[i],bx=ax+side*cc+f*sc-px,bn=an-side*sc+f*cc-pn
   q.altitude=ah+.24*Math.sin(.89*t+i*1.1);q.up=q.altitude-p.altitude
   const right=bx*cc-bn*sc,front=bx*sc+bn*cc,ownYaw=wrap(p.yaw-course)
   const vx=-p.speed*Math.sin(ownYaw),vf=travelSpeed-p.speed*Math.cos(ownYaw)
   const v2=vx*vx+vf*vf,tau=v2>.5?clamp(-(right*vx+front*vf)/v2,0,1.35):0
   const miss=right+vx*tau,gap=front+vf*tau,dz=q.up-(p.vz||0)*tau
   const risk=clamp(1-Math.abs(miss)/2.5,0,1)*clamp(1-Math.abs(gap)/3.2,0,1)*clamp(1-Math.abs(dz)/1.65,0,1)
   if(dt&&risk>.14){
    if(!m.hold)m.side=Math.abs(miss)>.65?Math.sign(miss):i%2?1:-1
    m.hold=.75
   }else m.hold=Math.max(0,m.hold-dt)
   const target=m.side*Math.max(risk,m.hold?Math.abs(m.off)/2.9*.8:0)*2.9
   let accel=0
   for(let rem=dt;rem>1e-8;rem-=1/30){
    const h=Math.min(rem,1/30);accel=clamp(10*(target-m.off)-5*m.v,-5.8,5.8)
    m.v=clamp(m.v+accel*h,-2.8,2.8);m.off+=m.v*h
   }
   const wx=px+bx+m.off*cc,wn=pn+bn-m.off*sc
   q.east=wx-px;q.north=wn-pn
   q.lat=lat0+wn/M;q.lon=lon0+wx/mlon
   const response=-Math.expm1(-dt/(.20+.15*row+.035*(i%2)))
   m.yaw+=wrap(course+Math.atan2(m.v,travelSpeed)-m.yaw)*response
   m.bank+=(clamp(.035*Math.cos(.11*t)+turnRate*1.8+accel/9.81,-.58,.58)-m.bank)*response
   q.heading=q.yaw=m.yaw+.011*Math.sin(.81*t+i)
   q.bank=m.bank+.009*Math.sin(.54*t+i);q.speed=travelSpeed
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
  snap.baseCourse=baseCourse;snap.guiding=guides;snap.turnRate=turnRate;snap.course=course;snap.forward=forward;snap.lateral=lateral;snap.dt=dt
  return snap
 }
 return {step}
}
