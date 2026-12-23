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
// Is a part of this surveyed patch framed? A lens test, not image/plant recognition.
// The five classes beneath the bird are a separate prerequisite; a GPS radius
// alone cannot earn a photograph. No GPU readback or scene-wide visibility pass.
const N=111195,tanY=Math.tan(.66/2),scanX=[0,-.48,.48,-.78,.78],scanY=[-.66,-.32,.04,.38,-.84]
export function framedHabitat(p,mark,classes,floor){
 const f=p?.renderEye,q=f?.rotation,e=f?.eye,agl=p?.visualClearanceM
 if(!f?.valid||!(agl>0)||!mark||!q||q.length!==4||!e||typeof floor!=='function'||
    ![e.east,e.north,e.up,q[0],q[1],q[2],q[3],f.headingCos,f.headingSin,f.birdHeightM,f.aspect,agl,p.lon,p.lat].every(Number.isFinite)||f.aspect<=0)return false
 const E=N*Math.cos(p.lat*Math.PI/180),en=e.east+(p.lon-mark.lon)*E,nn=e.north+(p.lat-mark.lat)*N,eyeH=f.birdHeightM+e.up
 const [i,j,k,w]=q,cs=f.headingCos,sn=f.headingSin,r=mark.radiusM
 let hits=0
 for(const sy of scanY)for(const sx of scanX){
  const x=sx*tanY*f.aspect,y=sy*tanY,tx=2*(-j-k*y),ty=2*(k*x+i),tz=2*(i*y-j*x)
  const up=y+w*ty+k*tx-i*tz
  if(up>=-.025)continue
  const X=x+w*tx+j*tz-k*ty,Z=-1+w*tz+i*ty-j*tx,dx=X*cs-Z*sn,dy=-X*sn-Z*cs
  let t=agl/-up,a=en+t*dx,b=nn+t*dy
  // Flat floodplain initial guess. Only contenders enter two measured-height iterations.
  if(a*a+b*b>(r+12)*(r+12))continue
  let valid=true
  for(let n=0;n<2;n++){
   const h=floor(mark.lon+a/E,mark.lat+b/N)
   if(!Number.isFinite(h)){valid=false;break}
   const next=(eyeH-h)/-up
   if(!(next>0)){valid=false;break}
   const stable=Math.abs(t-next)<.28;t=next;a=en+t*dx;b=nn+t*dy
   if(stable)break
  }
  if(!valid||a*a+b*b>r*r||classes[studyCell(mark.lon+a/E,mark.lat+b/N)]!==mark.code)continue
  const mid=floor(mark.lon+(en+.5*t*dx)/E,mark.lat+(nn+.5*t*dy)/N)
  if(Number.isFinite(mid)&&mid<eyeH+.5*t*up+.12&&++hits>=2)return true
 }
 return false
}
export function habitatScout(){
 const marks=RIISA_MARKS,photos=new Set()
 const flown=[];let distance=0,lastLon=null,lastLat=null
 let seen=null,dwell=0,latest=null,done=false,sourceReady=false,frameHint=''
 const target=()=>done?null:marks.find(x=>!photos.has(x.id))
 function clear(){dwell=0;seen=latest=null}
 return {get frameHint(){return frameHint},get trail(){return flown},get meters(){return distance},get target(){return target()},get count(){return photos.size},get done(){return done},
  step(p,classes,dt,eligible,_pitch,floor){
   latest=null;frameHint=''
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
   if(done||!eligible||!sourceReady||!Number.isFinite(p?.clearance)||p.clearance<0||p.clearance>45){clear();return}
   const out=riisaPlaceProof({publicManual:true,cellAt:studyCell,codeAt:(x,y)=>classes[studyCell(x,y)]},p.lon,p.lat)
   if(!out||out.role==='return'&&(photos.size!==2||p.clearance>30)||photos.has(out.id)){clear();return}
   if(out.id!==seen){seen=out.id;dwell=0}
   dwell+=Number.isFinite(dt)?Math.max(0,Math.min(.25,dt)):0
   if(dwell<.55)return
   if(out.role==='return'){done=true;clear();return}
   const mark=marks.find(m=>m.id===out.id)
   if(framedHabitat(p,mark,classes,floor))latest=out
   else frameHint='镜头未拍到'+out.label+' · 稍向下或转向观察地'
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
   const status=!sourceReady?'等待当地测绘':latest?'已取到地貌 · P 留影':frameHint?frameHint:near&&p.clearance>(m.role==='return'?30:45)?'按下降键降低高度':m.role==='return'?'低飞通过即完成':near?'稳定低飞，拍下脚下生境':'低飞靠近 · M 看图'
   return (latest?latest.label:m.label)+' · '+(latest?'':dir+' '+Math.round(leg.meters)+'米 · ')+status+'　'+photos.size+'/2'
  }
 }
}
