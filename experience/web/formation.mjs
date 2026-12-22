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
export function flightResult(s){
 const ratio=s.inside/Math.max(.001,s.time)
 return {won:ratio>=.6&&s.aligned,percent:Math.round(ratio*100)}
}

export function flockGame(box){
 const $=id=>document.getElementById(id),keys=new Map()
 const hud=$('flockHud'),hint=$('flockHint'),bar=$('flockEnergy')
 let state
 const held=k=>Array.from(keys.values()).includes(k)
 function reset(){
  keys.clear()
  state=newFlight()
  hud.hidden=false
  $('flockActions').hidden=false
  $('flockAgain').hidden=true
  $('flockPause').textContent='暂停'
 }
 const controls={ArrowLeft:'left',KeyA:'left',ArrowRight:'right',KeyD:'right',ArrowUp:'push',KeyW:'push'}
 function input(e){
  const action=controls[e.code]
  if(!action||hud.hidden||!box.open||e.ctrlKey||e.metaKey)return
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
   const s=advanceFlight(state,dt,axis,held('push'),wind,p.bank)
   p.pilot=s
   const {won,percent}=flightResult(s)
   const done=progress>=1
   $('flockProgress').value=progress
   bar.value=s.energy
   $('flockPause').textContent=running?'暂停':'继续'
   $('flockPause').hidden=done
   $('flockActions').hidden=done
   $('flockAgain').hidden=!done
   const cue=s.x>3.6?'向左归队':s.x< -3.6?'向右归队':s.tired?'休息恢复体力':s.gap>5?'振翅追赶':s.boost?'松开振翅，保存体力':'保持队形'
   hint.textContent=done?(won?'结伴抵达':'未能跟群抵达')+' · 最长跟群 '+Math.floor(s.best)+' 秒':
    running?wind.label+' · '+cue:'已暂停'
   $('flockStats').textContent='跟群 '+percent+'% / 目标 60%　落后 '+Math.round(s.gap)+' m'
   hud.dataset.aligned=String(s.aligned)
   hud.dataset.offset=s.x.toFixed(2)
   hud.dataset.boost=String(s.boost)
  }}
}
