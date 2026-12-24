import {advanceFlight} from './flight-dynamics.mjs'
// Simulation only. No input path mutates a research fix, a flock bird, or recorded time.
export const wrap=a=>Math.atan2(Math.sin(a),Math.cos(a))
const clamp=(v,l,h)=>Math.max(l,Math.min(h,v))
export function sight(){
 let free=null,bearing=0,wanted=null,id=null,dwell=0,lost=0,intent=false
 function observe(t,dt){
  if(id===null)return false
  if(!t?.visible||t.id!==id||!Number.isFinite(t.screenX)||!Number.isFinite(t.screenY)){
   lost+=Math.max(0,Math.min(.2,dt||0));if(lost>.85){id=wanted=null;lost=dwell=0;intent=false}
   return false
  }
  lost=0;return true
 }
 return {
  get az(){return free?.az},get pitch(){return free?.pitch},restore(az,pitch,range){free={az,pitch,range};id=wanted=null;intent=false;dwell=lost=0},get target(){return id},get manual(){return !!free},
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
  confirm(slots,cam,heading,w,h){
   // No snapping to an unseen or simply closest bird. F and a touch tap use the same actual reticle.
   let best=null,dist=Math.max(13,Math.min(24,Math.min(w,h)*.037))
   for(const s of slots){if(!s.visible||!Number.isFinite(s.screenX)||!Number.isFinite(s.screenY))continue
    const d=Math.hypot(s.screenX*w*.5,s.screenY*h*.5);if(d<dist){dist=d;best=s.id}}
   if(best===null)return null
   free??={az:heading+cam.side,pitch:cam.pitch,range:cam.range};id=wanted=best;intent=false;dwell=lost=0;return id
  },
  observe,
  follow(t,dt){
   if(!free||!observe(t,dt))return
   // Bounded optical corrections; the player's position is never copied to the subject's position.
   const f=1-Math.exp(-3*dt)
   free.az=wrap(free.az+clamp(t.screenX*.53,-.3,.3)*f)
   free.pitch=clamp(free.pitch+clamp(t.screenY*.34,-.22,.22)*f,-1.24,1.17)
  }
 }
}
export function pilotStep(p,held,seconds,alpine,assist,driveAim=null,lookAround=false,requestRest=null){
 const pressed=(...codes)=>codes.some(c=>held.has(c))?1:0
 const turn=pressed('KeyD','ArrowRight')-pressed('KeyA','ArrowLeft'),lift=pressed('Space','KeyE','ArrowUp')-pressed('ShiftLeft','ShiftRight','KeyQ','ArrowDown')
 const throttle=pressed('KeyW')-pressed('KeyS'),[west,east,south,north]=alpine?[18.82,21.18,48.42,50.18]:[15.02,32.98,51.02,59.98]
 const controls={turn,lift,throttle,assist,lookAround,viewPitch:driveAim?.pitch,viewHeading:driveAim?.heading}
 // The ordinary controller has no dependency on landing assets. Ask once per display sample,
 // only when an unassisted slow bird actually brakes low (or is already in its ground cycle).
 const ground=(p.stopover||throttle<-.5&&!turn&&!lift&&p.clearance>=2&&p.clearance<=14&&p.speed>=5&&p.speed<=19&&p.vz>=-4.5)?requestRest?.(p):null
 const eastWind=p.airMass?.windEastMps||0,northWind=p.airMass?.windNorthMps||0
 p.edge=false
 for(let rem=Math.min(.32,Math.max(0,seconds));rem>1e-9;rem-=1/60){
  const dt=Math.min(1/60,rem)
  if(!ground?.(p,controls,dt))advanceFlight(p,controls,dt)
  const arc=p.speed*dt/111195,scale=Math.cos(p.lat*Math.PI/180)
  const lat=p.lat+Math.cos(p.yaw)*arc+northWind*dt/111195,lon=p.lon+Math.sin(p.yaw)*arc/scale+eastWind*dt/(111195*scale)
  p.lat=clamp(lat,south,north);p.lon=clamp(lon,west,east);p.edge||=lat!==p.lat||lon!==p.lon
 }
}

// Mixed offline/cache builds must agree with the flock before enabling wind transport.
pilotStep.airTransport=1
