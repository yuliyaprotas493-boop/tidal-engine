import {passageWind} from './passage.mjs'

// 教学关卡。位置是相对雁阵的局部米数，体力和跟群判定均为玩法参数。
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v))
export function newFlight(){
 return {x:0,v:0,gap:3,energy:100,inside:0,time:0,streak:0,best:0,boost:false,tired:false,aligned:false}
}
export function advanceFlight(s,seconds,axis,push,wind,bank){
 const n=Math.ceil(seconds*60)
 for(let i=0;i<n;i++){
  const dt=seconds/n
  if(s.energy<=0)s.tired=true
  if(s.energy>=24)s.tired=false
  s.boost=push&&!s.tired
  const gust=Math.sin(s.time*1.3)*.31+Math.sin(s.time*.49)*.44
  const target=axis*4.8+wind.cross*.16+gust-1.1*bank
  s.v+=(target-s.v)*(1-Math.exp(-dt*3.6))
  s.x=clamp(s.x+s.v*dt,-14,14)
  const off=Math.abs(s.x)
  const drain=.48+.045*Math.max(0,-wind.tail)+Math.min(off/8,1)*.85
  s.gap=clamp(s.gap+dt*(drain-(s.boost?4.6:0)),0,34)
  s.aligned=off<=3.6&&s.gap<=7
  s.energy=clamp(s.energy+dt*(s.boost?-15:s.aligned?8:4.5),0,100)
  s.time+=dt
  s.streak=s.aligned?s.streak+dt:0
  if(s.aligned)s.inside+=dt
  s.best=Math.max(s.best,s.streak)
 }
 return s
}
// Free-flight credit comes only from an actual, speed/heading-matched encounter.
// The previous rail challenge remains available to older callers. Never advance
// challenge time on a paused simulation or simply because a reticle is locked.
export function scoreWildFlight(s,wild,seconds,running){
 const dt=running?clamp(seconds,0,wild.dt):0
 s.aligned=wild.role==='member'||wild.role==='leader'
 s.time+=dt
 if(s.aligned){s.inside+=dt;s.streak+=dt;s.best=Math.max(s.best,s.streak)}
 else if(dt)s.streak=0
 s.gap=wild.distance
 return s
}
export function flightResult(s){
 const ratio=s.inside/Math.max(.001,s.time)
 return {won:ratio>=.6&&s.aligned,percent:Math.round(ratio*100)}
}

export function flockGame(box){
 const $=id=>document.getElementById(id),keys=new Map()
 const hud=$('flockHud'),hint=$('flockHint'),bar=$('flockEnergy')
 let state,wildMode=false
 const held=k=>Array.from(keys.values()).includes(k)
 function reset(){
  keys.clear()
  state=newFlight();wildMode=false
  hud.hidden=false
  $('flockActions').hidden=false
  $('flockAgain').hidden=true
  $('flockPause').textContent='暂停'
 }
 const controls={ArrowLeft:'left',KeyA:'left',ArrowRight:'right',KeyD:'right',ArrowUp:'push',KeyW:'push'}
 function input(e){
  const action=controls[e.code]
  if(!action||wildMode||hud.hidden||!box.open||e.ctrlKey||e.metaKey)return
  e.preventDefault()
  if(e.type==='keydown')keys.set(e.code,action)
  else keys.delete(e.code)
 }
 box.addEventListener('keydown',input)
 box.addEventListener('keyup',input)
 for(const b of hud.querySelectorAll('[data-flight]')){
  b.onpointerdown=e=>{
   e.preventDefault()
   b.setPointerCapture(e.pointerId)
   keys.set(e.pointerId,b.dataset.flight)
  }
  b.onpointerup=b.onpointercancel=b.onlostpointercapture=e=>keys.delete(e.pointerId)
 }
 window.addEventListener('blur',()=>keys.clear())
 document.addEventListener('visibilitychange',()=>keys.clear())
 return {reset,hide(){hud.hidden=true;keys.clear()},
  paint(p,dt,progress,running){
   const wind=passageWind((p.ms-Date.UTC(2014,8,30,17))/3600000,p.yaw)
   const axis=Number(held('right'))-Number(held('left'))
   const wild=p.wildFlock
   wildMode=!!wild
   const s=wild?scoreWildFlight(state,wild,dt,running):advanceFlight(state,dt,axis,held('push'),wind,p.bank)
   // The free-flight bird already has a world-space pose; don't steer it twice.
   if(!wild)p.pilot=s
   const {won,percent}=flightResult(s)
   const done=progress>=1
   $('flockProgress').value=progress
   bar.value=s.energy
   $('flockPause').textContent=running?'暂停':'继续'
   $('flockPause').hidden=done
   $('flockActions').hidden=done||wildMode
   if(wildMode)bar.removeAttribute('value')
   $('flockAgain').hidden=!done
   const cue=s.x>3.6?'向左归队':s.x< -3.6?'向右归队':s.tired?'休息恢复体力':s.gap>5?'振翅追赶':s.boost?'松开振翅，保存体力':'保持队形'
   hint.textContent=done?(won?'结伴抵达':'未能跟群抵达')+' · 最长跟群 '+Math.floor(s.best)+' 秒':
    running?wind.label+' · '+cue:'已暂停'
   $('flockStats').textContent='跟群 '+percent+'% / 目标 60%　落后 '+Math.round(s.gap)+' m'
   if(wild){
    const role={solo:'独飞',approach:'接近雁阵',member:'跟队飞行',leader:'领飞'}[wild.role]
    if(!done)hint.textContent=running?role+' · '+(wild.role==='solo'?'靠近同伴并与它同向飞行':wild.role==='leader'?'保持在队首':'可追至队首领飞'):'已暂停'
    $('flockStats').textContent='实际跟群 '+percent+'% / 目标 60%　最近同伴 '+Math.round(wild.distance)+' m'
    const relay=wild.relay
    if(relay){
     if(!done&&running&&!relay.count&&wild.role==='member'&&relay.phase==='idle'&&!(p.clearance<35))hint.textContent='加速 W 到队首领稳，再减速 S 退到侧后换领'
     if(!done&&running&&s.aligned&&relay.phase!=='idle')hint.textContent=relay.phase==='exchange'?'同伴正在接领 · 守住侧后方':'你已领稳 · 用 S 略减速，退到同伴侧后方交班'
     if(relay.count)$('flockStats').textContent+='　换领 '+relay.count+' 次'
     hud.dataset.relay=relay.phase
    }else delete hud.dataset.relay
    // Gameplay telemetry: moving air changes the ground track, never lift or a made-up energy bar.
    const air=p.airMass
    if(air&&running&&!done&&Number.isFinite(wild.groundSpeed)){
     const sn=Math.sin(p.yaw),cs=Math.cos(p.yaw),e=air.windEastMps,n=air.windNorthMps
     const tail=e*sn+n*cs,across=e*cs-n*sn
     const sailing=p.glideBlend>.65&&p.vz<-.35&&!p.avoid
     const flow=Math.hypot(e,n)<.5?'静风':Math.abs(across)>Math.abs(tail)?(across>0?'横风右漂':'横风左漂'):(tail>0?'顺风':'逆风')
     $('flockStats').append('　'+(sailing?'滑翔 · ':'')+'模拟'+flow+'　地速 '+Math.round(wild.groundSpeed)+' / 空速 '+Math.round(p.airspeed??p.speed)+' 米/秒')
    }
    hud.dataset.role=wild.role
   }else {delete hud.dataset.role;delete hud.dataset.relay}
   hud.dataset.aligned=String(s.aligned)
   hud.dataset.offset=s.x.toFixed(2)
   hud.dataset.boost=String(s.boost)
  }}
}
