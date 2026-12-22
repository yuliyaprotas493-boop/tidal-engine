// Simulation only. No input path mutates a research fix, a flock bird, or recorded time.
export const wrap=a=>Math.atan2(Math.sin(a),Math.cos(a))
const clamp=(v,l,h)=>Math.max(l,Math.min(h,v))
export function sight(){
 let free=null,bearing=0,wanted=null,id=null,dwell=0,lost=0,intent=false
 return {
  get target(){return id},get manual(){return !!free},
  clear(){free=null;id=wanted=null;dwell=lost=0;intent=false},
  release(){id=wanted=null;dwell=lost=0;intent=false},
  turn(dx,dy,cam,heading,w,h){
   if(!dx&&!dy)return
   free??={az:heading+cam.side,pitch:cam.pitch,range:cam.range}
   free.az=wrap(free.az+3.05*dx/Math.max(1,w))
   free.pitch=clamp(free.pitch-1.85*dy/Math.max(1,h),-1.24,1.17)
   if(dx*dx+dy*dy>.4){if(id!==null&&dx*dx+dy*dy>9){id=wanted=null;dwell=lost=0}intent=true}
  },
  zoom(f){if(free)free.range=clamp(free.range*f,.66,1.65)},
  step(heading,rig){bearing=heading;if(free){const cur=rig.camera?.side||0;rig.aim(cur+wrap(free.az-bearing-cur),free.pitch,free.range)}},
  // The renderer supplies the actual NDC of each bird. Nothing behind the camera can be selected.
  see(slots,dt,w,h){
   if(!intent||id!==null||!dt)return
   const px=Math.max(10,Math.min(19,Math.min(w,h)*.032));let best=null,r=px
   for(const s of slots){if(!s.visible||!Number.isFinite(s.screenX)||!Number.isFinite(s.screenY))continue
    const d=Math.hypot(.5*w*s.screenX,.5*h*s.screenY);if(d<r){r=d;best=s.id}}
   if(best===null||wanted!==best){wanted=best;dwell=0;return}
   dwell+=Math.min(.20,dt);if(dwell>=.50){id=best;intent=false}
  },
  follow(t,dt){
   if(!free||id===null)return
   if(!t?.visible||t.id!==id){lost+=Math.min(.2,dt);if(lost>.85){id=wanted=null;lost=dwell=0}return}
   lost=0
   if(!Number.isFinite(t.screenX)||!Number.isFinite(t.screenY))return
   // Bounded optical corrections; the player's position is never copied to the subject's position.
   const f=1-Math.exp(-3*dt)
   free.az=wrap(free.az+clamp(t.screenX*.53,-.3,.3)*f)
   free.pitch=clamp(free.pitch+clamp(t.screenY*.34,-.22,.22)*f,-1.24,1.17)
  }
 }
}
export function pilotStep(p,held,seconds,alpine,assist){
 const down=k=>held.has(k)?1:0
 const axis=(a,b,c,d)=>Math.sign(down(a)+down(b)-down(c)-down(d))
 const turn=axis('KeyD','ArrowRight','KeyA','ArrowLeft'),lift=axis('KeyE','ArrowUp','KeyQ','ArrowDown')
 const throttle=down('KeyW')-down('KeyS'), [west,east,south,north]=alpine?[18.82,21.18,48.42,50.18]:[15.02,32.98,51.02,59.98]
 p.edge=false
 for(let rem=Math.min(.32,Math.max(0,seconds));rem>0;rem-=1/60){
  const dt=Math.min(1/60,rem), active=!!assist&& !turn&&!lift&&!throttle
  let yaw=turn,climb=lift*Math.min(13,p.speed*.46),acc=throttle*8
  if(active){
   // Approach a moving bird, then settle into parallel flight without snapping into its slot.
   const near=clamp((assist.distance-6)/19,0,1),course=assist.yaw+wrap(assist.bearing-assist.yaw)*near
   yaw=clamp(wrap(course-p.yaw)*1.5,-.64,.64)
   climb=clamp((assist.altitude-p.altitude)*.38,-8,8)
   const sp=clamp(assist.speed+clamp((assist.distance-9)*.15,-2,7),8,42)
   acc=clamp((sp-p.speed)*.8,-5,5)
  }
  p.bank+=(yaw-p.bank)*(1-Math.exp(-dt*4.5))
  p.yaw=wrap(p.yaw+.80*p.bank*dt)
  p.speed=clamp(p.speed+acc*dt,8,45)
  p.vz=(p.vz||0)+(climb-(p.vz||0))*(1-Math.exp(-dt*4))
  p.altitude=clamp(p.altitude+p.vz*dt,-400,5000)
  const arc=p.speed*dt/111195
  let lat=p.lat+Math.cos(p.yaw)*arc,lon=p.lon+Math.sin(p.yaw)*arc/Math.cos(p.lat*Math.PI/180)
  p.lat=clamp(lat,south,north);p.lon=clamp(lon,west,east);p.edge||=lat!==p.lat||lon!==p.lon
 }
 p.effort=clamp((p.vz||0)/12+throttle*.18,-1,1)
}
