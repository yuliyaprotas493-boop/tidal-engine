// An optional player-created photo flight. No uploads, persistence or historical sightings.
import {RIISA,studyCell} from './study-cover.mjs'
import {RIISA_MARKS,riisaPlaceProof} from './riisa-field-guide.mjs'
export function courseLeg(p,mark){
 if(!p||!mark)return null
 const north=(mark.lat-p.lat)*111195,east=(mark.lon-p.lon)*111195*Math.cos(p.lat*Math.PI/180)
 const yaw=Math.atan2(east,north),delta=yaw-p.yaw
 const turn=Math.atan2(Math.sin(delta),Math.cos(delta))*180/Math.PI
 return {meters:Math.hypot(east,north),turn,bearing:(Math.round(yaw*180/Math.PI)+360)%360}
}
export function habitatScout(){
 const marks=RIISA_MARKS,photos=new Set()
 const flown=[];let distance=0,lastLon=null,lastLat=null
 let seen=null,dwell=0,latest=null,done=false,sourceReady=false
 const target=()=>done?null:marks.find(x=>!photos.has(x.id))
 function clear(){dwell=0;seen=latest=null}
 return {get trail(){return flown},get meters(){return distance},get target(){return target()},get count(){return photos.size},get done(){return done},
  step(p,classes,dt,eligible,pitch){
   latest=null
   if(eligible&&p&&!done&&dt>0&&Number.isFinite(p.lon)&&Number.isFinite(p.lat)){
    const d=(x,y)=>Math.hypot((p.lon-x)*58130,(p.lat-y)*111195)
    if(lastLon!==null)distance+=d(lastLon,lastLat)
    lastLon=p.lon;lastLat=p.lat
    if(!flown.length||d(flown.at(-1).lon,flown.at(-1).lat)>=6){
     if(flown.length>=256)flown.splice(0,1)
     flown.push({lon:p.lon,lat:p.lat})
    }
   }
   sourceReady=classes instanceof Uint8Array&&classes.length===RIISA.width*RIISA.height
   if(done||!eligible||!sourceReady||!Number.isFinite(p?.clearance)||p.clearance<0||p.clearance>45||pitch>.22){clear();return}
   const out=riisaPlaceProof({publicManual:true,cellAt:studyCell,codeAt:(x,y)=>classes[studyCell(x,y)]},p.lon,p.lat)
   if(!out||out.role==='return'&&(photos.size!==2||p.clearance>30)||photos.has(out.id)){clear();return}
   if(out.id!==seen){seen=out.id;dwell=0}
   dwell+=Number.isFinite(dt)?Math.max(0,Math.min(.25,dt)):0
   if(dwell<.55)return
   if(out.role==='return'){done=true;clear()}else latest=out
  },
  photo(){return latest},
  // Called only when the real shutter has saved this exact frame (even if the bird has since moved).
  save(proof){if(done||!proof||proof.role!=='photo'||!marks.some(m=>m.role==='photo'&&m.id===proof.id&&m.code===proof.code))return false
   const previous=photos.size;photos.add(proof.id);clear();return photos.size>previous},
  guide(p){
   if(done)return '寻径完成 · 飞过'+Math.round(distance)+'米 · 飞行菜单里有你的两张手记'
   if(!p)return '里萨寻径 · 低飞留影两种生境，再飞回南侧草地'
   const m=target(),leg=courseLeg(p,m),near=leg.meters<m.radiusM+8
   const dir=Math.abs(leg.turn)<18?'正前':Math.abs(leg.turn)>155?'后方':(leg.turn<0?'左转':'右转')+Math.abs(Math.round(leg.turn))+'°'
   const status=!sourceReady?'等待当地测绘':latest?'可低头取景 · P 留影':near&&p.clearance>(m.role==='return'?30:45)?'按下降键降低高度':m.role==='return'?'低飞通过即完成':near?'稳定低飞，拍下脚下生境':'低飞靠近 · M 看图'
   return (latest?latest.label:m.label)+' · '+(latest?'':dir+' '+Math.round(leg.meters)+'米 · ')+status+'　'+photos.size+'/2'
  }
 }
}
