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
 // Two experienced virtual companions can relieve the player. IDs are individuals,
 // not slots. This is a teaching game, not an observed 3104 leadership sequence.
 const relay=snap.relay={point:0,count:0,phase:'idle'}
 let heldPoint=0,offer=0,swing=0,escorting=false
 let time=0,join=0,leave=0,lead=0,unlead=0,member=false,leading=false,blend=0
 // A body rolls around its own longitudinal axis. Each follower responds
 // a little later; only a close predicted encounter may displace its own lane.
 const motion=slots.map(()=>({yaw:yaw0,bank:0,off:0,v:0,hold:0,side:0}))
 // Public simulation only. Probe the surface already resident in the active renderer;
 // plan a climb in advance instead of clamping the bird to a height after impact.
 // The limits describe this game controller, not measured goose performance.
 const probes=[0,1,2.5,4,6,9],horizon=[4,7,10,14]
 const terrain=slots.map(()=>({extra:0,v:0,goal:0,pitch:0,next:-1,started:false}))
 let landTrim=0,avoidTurn=0,routeCheck=-1,preferred=1
 // Offset the individual's own line only when predicted solid timber occupies it.
 // The look-ahead follows a reachable, curved displacement rather than picking
 // an unobstructed end point and moving the bird into that lane in one frame.
 const timber=slots.map(()=>({x:0,v:0,aim:0,next:-1,hold:0}))
 let windE=0,windN=0
 const zero={east:0,up:0,north:0},pt=(s,u,n)=>({east:s,up:u,north:n})
 function settle(o,target,h){
  o.v+=clamp(8*(target-o.x)-4.4*o.v,-8,8)*h;o.v=clamp(o.v,-4.2,4.2);o.x+=o.v*h
 }
 function dodge(o,test,z,lon,lat,cc,sc,rate,dt,i,pathTurn,climbA){
  if(!test)o.aim=0
  if(test&&time>=o.next){
   o.next=time+.22+.009*i
   const check=test({lon,lat,heightM:z},true,time)
   o.near=!!check
   if(!check){o.aim=0;o.next=time+.55}else{
   function clearance(target,shift=0){
    let a=shift?pt(shift*cc,0,-shift*sc):zero,x=o.x,v=o.v
    for(let k=1;k<=5;k++){
     const t=k*.31
     for(let n=0;n<3;n++){const h=.31/3;v=clamp(v+clamp(8*(target-x)-4.4*v,-8,8)*h,-4.2,4.2);x+=v*h}
     const r=t*cruise,s=x-o.x+.5*r*pathTurn*t
     const b=pt(r*sc+(s+shift)*cc+windE*t,rate*t+climbA*Math.min(.5*t*t,.7*t),r*cc-(s+shift)*sc+windN*t)
     const hit=check(a,b,radius);if(hit<1)return (k-1+hit)*.31
     a=b
    }
    return 1.55
   }
   const radius=1.02
   if(!o.born){ // Select the initial lane BEFORE the first public frame. Never warp a flying bird.
    o.born=true
    if(time<=dt+1e-8&&clearance(0)<.72){let best=-1,sel=0
     for(const side of [.7,-.7,1.45,-1.45,2.2,-2.2]){
      o.x=side;const free=clearance(side,side)-.012*Math.abs(side)
      if(free>best){best=free;sel=side}
     }
     o.x=o.aim=sel;o.hold=time+.72
    }
   }
   const preferred=Math.abs(o.aim)>.1?Math.sign(o.aim):(i%2?1:-1)
   const free=clearance(0)
   if(free>=1.55&&time>=o.hold)o.aim=0
   else if((o.aim===0?free:clearance(o.aim))<1.55){
    let aim=o.aim,score=-Infinity
    for(const v of [o.aim,preferred*2.4,-preferred*2.4,preferred*4.6,-preferred*4.6,preferred*6.2,-preferred*6.2]){
     const safe=clearance(v),quality=safe-.018*Math.abs(v)-.02*Math.abs(v-o.aim);
     if(quality>score){aim=v;score=quality}if(v===o.aim&&safe>=1.55)break
    }
    o.aim=aim;o.hold=time+.52
   }}
  }
  if(!o.aim&&!o.x&&!o.v)return 0
  for(let rem=dt;rem>1e-8;rem-=1/30)settle(o,o.aim,Math.min(rem,1/30));
  return o.x
 }
 function gradient(read,lon,lat,z,yaw,probes,margin){
  const dx=(Math.sin(yaw)*cruise+windE)/mlon,dy=(Math.cos(yaw)*cruise+windN)/M
  let rate=-Infinity
  for(const t of probes){
   const ground=read(lon+dx*t,lat+dy*t)
   if(Number.isFinite(ground))rate=Math.max(rate,(ground+margin-z)/Math.max(.65,t-.45))
  }
  return rate
 }
 let trim=0,turnRate=0,de=0,dn=0
 function step(p,seconds,trackedId=null,readGround=null,treeSweep=null){
  // Pause/background handling belongs to the flight clock. Never catch up a
  // suspended simulation by jumping the whole flock forward in one frame.
  const dt=clamp(Number.isFinite(seconds)?seconds:0,0,WILD_MAX_STEP)
  windE=p.airMass?.windEastMps||0;windN=p.airMass?.windNorthMps||0
  // Geometric allowance for drift between the staggered 0.24-s terrain queries;
  // no change to calm-air approach heights. This is a game safety margin.
  const airGuard=Math.min(2.8,.30*Math.hypot(windE,windN))
  time+=dt
  const px=wrap((p.lon-lon0)*DEG)/DEG*mlon, pn=(p.lat-lat0)*M
  const along=13.5+cruise*time
  const cross=-3.25+.038*cruise*(1-Math.cos(.11*time))/.11
  const baseline=yaw0+Math.atan(.038*Math.sin(.11*time))
  const travelSpeed=cruise*Math.hypot(1,.038*Math.sin(.11*time))
  // Only an established point bird can guide the flock. Neighbours need time
  // to adopt a sustained, gentle turn; a sharp peel-away is not a command.
  // Redirect the formation gradually on an un-climbable ridge. Probe alternative
  // bearings only if the forward climb envelope is exceeded, not on flat water.
  const ref=slots[relay.point],nav=typeof readGround==='function'
  if(nav&&time>=routeCheck){
   routeCheck=time+.4
   const x=ref.lon??lon0,y=ref.lat??lat0,z=ref.altitude??h0
   const ahead=baseline+landTrim+trim,straight=gradient(readGround,x,y,z,ahead,horizon,9)
   if(straight>4.15){
    let best=straight,dir=0
    for(const side of [preferred,-preferred])for(const a of [.65,1.3,2.2]){
     const v=gradient(readGround,x,y,z,ahead+side*a,horizon,9)+a*.14
     if(v<best-.15){best=v;dir=side}
    }
    if(dir)preferred=dir
    avoidTurn=(dir||preferred)*.19
   }else avoidTurn=0
  }
  const priorLand=landTrim
  landTrim=wrap(landTrim+avoidTurn*dt)
  const baseCourse=baseline+landTrim
  const error=wrap(p.yaw-baseCourse-trim)
  const guides=leading&&snap.forward>-.7&&snap.forward<18&&
   Math.abs(snap.lateral)<7&&snap.distance<18&&Math.abs(error)<.70&&
   Math.abs(p.speed-travelSpeed)<Math.max(4,cruise*.28)&&Math.abs(p.altitude-(ref.altitude??h0))<7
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
  const midCourse=baseline+priorLand+wrap(landTrim-priorLand)*.5+oldTrim+wrap(trim-oldTrim)*.5
  de+=travelSpeed*dt*(Math.sin(midCourse)-Math.sin(baseline))
  dn+=travelSpeed*dt*(Math.cos(midCourse)-Math.cos(baseline))
  de+=windE*dt;dn+=windN*dt
  const ax=along*s+cross*c+de, an=along*c-cross*s+dn
  const course=baseCourse+trim
  const sc=Math.sin(course),cc=Math.cos(course),ah=h0+.65*Math.sin(.38*time)
  // The former point bird gives up its slot progressively, not all at once.
  blend+=(Number(leading)-blend)*(-Math.expm1(-dt*1.4))
  // Two birds trade neighbouring lanes on opposite arcs. Geometry and rendering
  // already consume these same seven world positions. No camera/focus enters here.
  let cs=1,sn=0,ds=0,dc=0
  if(swing){
   swing=Math.min(1,swing+dt/5)
   const angle=Math.PI*swing*swing*(3-2*swing),rate=Math.PI*6*swing*(1-swing)/5
   cs=Math.cos(angle);sn=Math.sin(angle);ds=rate*cs;dc=-rate*sn
   if(swing===1){relay.point=1-relay.point;if(escorting)relay.count++;swing=0;cs=1;sn=ds=dc=0}
  }
  let closest=slots[0]
  for(const q of slots){
   const i=q.id,slot=i<2&&relay.point?1-i:i,row=Math.ceil(slot/2),sign=slot%2?1:-1,t=time
   let side=(slot?sign*(row*3.05+blend*.6):-2.65*blend)+.15*Math.sin(.72*t+i*1.2)
   let f=-row*4.05-blend*(slot?1.65:2.2)+.12*Math.cos(.6*t+i)
   let lateralRate=0,alongRate=0
   if(swing&&i<2){
    const sign=slot?1:-1,x=(3.05+3.25*blend)*.5*sign,y=(-4.05+.55*blend)*.5*sign
    side+=x*(cs-1)-y*sn;f+=x*sn+y*(cs-1)
    lateralRate=x*dc-y*ds;alongRate=x*ds+y*dc
   }
   const m=motion[i],bx=ax+side*cc+f*sc-px,bn=an-side*sc+f*cc-pn
   const reference=ah+.24*Math.sin(.89*t+i*1.1),g=terrain[i]
   if(nav){
    // Probe each bird's own lane, including its lateral avoidance displacement.
    const lateral=m.off+timber[i].x,lon=lon0+(px+bx+lateral*cc)/mlon,lat=lat0+(pn+bn-lateral*sc)/M
    if(!g.started){const h=readGround(lon,lat);if(Number.isFinite(h))g.extra=Math.max(0,h+7+airGuard-reference);g.started=true}
    if(time>=g.next){
     g.next=time+.24
     const rate=gradient(readGround,lon,lat,reference+g.extra,course,probes,9+airGuard)
     // No valid ground: keep current terrain offset. No new data or invented
     // elevation; a surface returning later must again respect the climb limit.
     g.goal=rate===-Infinity?0:clamp(Math.max(-g.extra*.48,rate),-2.5,5.0)
    }
    for(let rem=dt;rem>1e-8;rem-=1/30){
     const h=Math.min(rem,1/30),v=g.v
     g.v+=clamp(g.goal-v,-2.5*h,2.5*h);g.extra=Math.max(0,g.extra+(v+g.v)*h*.5)
    }
   }
   // This visual attitude is not the path angle or measured body pitch. Only the
   // sustained vertical controller nudges the torso; its wingbeat bob is excluded.
   const pathAngle=g.v?Math.atan2(g.v,travelSpeed):0
   g.pitch+=(.7*pathAngle-g.pitch)*(-Math.expm1(-dt*2.5))
   q.pitchBody=g.pitch;q.climbPower=clamp((g.v-.35)/4.65,0,1)
   q.altitude=reference+g.extra;q.up=q.altitude-p.altitude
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
   const b=timber[i],startX=px+bx+m.off*cc,startN=pn+bn-m.off*sc
   const wood=dodge(b,treeSweep,q.altitude,lon0+(startX+b.x*cc)/mlon,lat0+(startN-b.x*sc)/M,cc,sc,g.v,dt,i,avoidTurn+turnRate,clamp(g.goal-g.v,-2.5,2.5))
   const wx=startX+wood*cc,wn=startN-wood*sc
   q.east=wx-px;q.north=wn-pn
   q.lat=lat0+wn/M;q.lon=lon0+wx/mlon
   const response=-Math.expm1(-dt/(.20+.15*row+.035*(i%2)))
   m.yaw+=wrap(course+Math.atan2(m.v+b.v+lateralRate,travelSpeed+alongRate)-m.yaw)*response
   m.bank+=(clamp(.035*Math.cos(.11*t)+(turnRate+avoidTurn)*1.8+(accel+clamp(8*(b.aim-b.x)-4.4*b.v,-8,8))/9.81,-.58,.58)-m.bank)*response
   q.heading=q.yaw=m.yaw+.011*Math.sin(.81*t+i)
   q.bank=m.bank+.009*Math.sin(.54*t+i);q.speed=swing&&i<2?Math.hypot(travelSpeed+alongRate,lateralRate):travelSpeed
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
  if(swing&&!member)escorting=false
  if(dt&&!swing){
   // Unlock through sustained leading, not by pointing at a bird or passing it
   // at diving speed. A gentle fall-back beside the new point is the handoff.
   const clear=!(Number.isFinite(p.clearance)&&p.clearance<35)&&!avoidTurn&&!timber[0].near&&!timber[1].near
   if(!member||!clear){heldPoint=offer=0}
   else if(leading&&aligned){heldPoint+=dt;if(heldPoint>=2)offer=4}
   else {heldPoint=0;offer=Math.max(0,offer-dt)}
   if(offer&&!leading&&aligned&&forward<-.7&&forward> -11&&Math.abs(lateral)<7&&p.speed<travelSpeed-.45){
    swing=Number.EPSILON;escorting=true;offer=heldPoint=0
   }
  }
  relay.phase=swing?'exchange':offer?'offered':'idle'
  snap.target=Number.isInteger(trackedId)&&slots[trackedId]?slots[trackedId]:closest
  snap.distance=closest.distance;snap.speedError=speed;snap.headingError=angle;snap.time=time
  snap.baseCourse=baseCourse;snap.guiding=guides;snap.turnRate=turnRate;snap.course=course;snap.forward=forward;snap.lateral=lateral;snap.dt=dt
  // If a player-only terrain recovery adjusts the chase eye during render,
  // recompute *only* the relative sight vectors. Never move the NPC twice.
  snap.observerAltitude=p.altitude
  return snap
 }
 snap.rebaseHeight=function(z){
  if(!Number.isFinite(z)||z===snap.observerAltitude)return
  let nearest=Infinity
  for(const q of slots){
   q.up=q.altitude-z;q.distance=Math.hypot(q.east,q.north,q.up)
   q.pitch=Math.atan2(q.up,Math.hypot(q.east,q.north));nearest=Math.min(nearest,q.distance)
  }
  snap.distance=nearest;snap.observerAltitude=z
 }
 // A slow render frame may move 4–6 m. Subdivide only while close to the
 // local timber field so a branch cannot enter and leave between decisions.
 // Interpolate the *observer* rather than moving the flock with the pilot.
 const prior={...start},interpolated={}
 let began=false
 function advance(p,seconds,id=null,ground=null,wood=null){
  const dt=clamp(Number.isFinite(seconds)?seconds:0,0,WILD_MAX_STEP)
  if(wood&&dt>1/24&&(timber.some(o=>o.near)||!began&&(wood.nearStart?wood.nearStart({lat:lat0,lon:lon0,heightM:h0}):wood({lat:lat0,lon:lon0,heightM:h0},true,0)))){
   const parts=Math.ceil(dt*30-1e-7)
   for(let j=1;j<=parts;j++){
    const k=j/parts
    for(const f of ['lat','altitude','speed'])interpolated[f]=prior[f]+(p[f]-prior[f])*k
    interpolated.lon=prior.lon+wrap((p.lon-prior.lon)*DEG)*k/DEG
    interpolated.yaw=prior.yaw+wrap(p.yaw-prior.yaw)*k;interpolated.vz=(prior.vz||0)+((p.vz||0)-(prior.vz||0))*k
    interpolated.clearance=p.clearance;interpolated.airMass=p.airMass
    step(j===parts?p:interpolated,dt/parts,id,ground,wood)
   }
   snap.dt=dt
  }else step(p,dt,id,ground,wood)
  // Report achieved horizontal travel AFTER map bounds/wood avoidance, not just the ideal vector sum.
  if(p.airMass&&dt>0)snap.groundSpeed=Math.hypot(wrap((p.lon-prior.lon)*DEG)/DEG*M*Math.cos((prior.lat+p.lat)*.5*DEG),(p.lat-prior.lat)*M)/dt
  else if(!p.airMass)snap.groundSpeed=null
  began=true
  prior.lon=p.lon;prior.lat=p.lat;prior.altitude=p.altitude;prior.yaw=p.yaw;prior.speed=p.speed;prior.vz=p.vz
  return snap
 }
 return {step:advance,airTransport:1}
}
