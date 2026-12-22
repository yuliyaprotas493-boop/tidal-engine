import {voyageLog,mapView} from './passage-log.js'
import {passage,readPassage,fieldNotes,teachingRoute,flightProfile} from './passage.mjs'
export function startPassage({parseTrack,greatCircle,GAP,boot,localFile}){
 const $=id=>document.getElementById(id),box=$('journey'),screen=$('passageCanvas')
 let view=screen
 let demo=false,points,log
 let notes=[],running=false,render=null,route,ms,start,end,last=0,frame=0,pitch=-.18,drag,loading=false
 const status=$('passageStatus'),slider=$('passageRange'),toggle=$('passageToggle')
 box.showModal()
 function leave(){
  if(loading)return
  cancelAnimationFrame(frame);box.close()
  if(localFile)return location.reload()
  if(render)location.replace('?field=1')
  else boot()
 }
 $('passageExit').onclick=leave
 box.oncancel=e=>{e.preventDefault();leave()}
 function play(on){last=0;running=on;toggle.textContent=on?'暂停':ms>=end?'重飞':'继续'}
 function draw(now){
  const dt=last&&!document.hidden?Math.max(0,(now-last)/1000):0
  last=now
  if(running)ms=Math.min(end,ms+dt*1000*Number($('passageSpeed').value))
  if(ms===end)play(false)
  const stamp=Math.round(ms),p=route.at(stamp)
  log(stamp)
  if(p){p.ms=stamp;p.cameraHeight=flightProfile(points,stamp)}
  view.style.visibility=p?'visible':'hidden'
  if(p){
   const cover=render(p,running?Math.min(.09,dt):0,0,pitch,running?dt:0)
   const label=ms===end?(demo?'模拟结束':'记录结束 · 未确认降落'):Math.abs(p.bank)>.35?'改变航向':cover==='水面'?'经过水面':p.sun.up<-.1?'夜航':p.sun.up<0?'曙暮光':'日照'
   status.textContent=label+'　/　'+cover+'　·　'+(demo?'模拟':p.observed?'实测点':'球面估算')
   $('passageDistance').textContent=p.km.toFixed(1)+' / '+route.km.toFixed(1)+' km　'+(p.speed==null?'':p.speed.toFixed(1)+' km/h 段均地速')
  }else{status.textContent='缺少记录 · 不补画航迹';$('passageDistance').textContent=''}
  const encounter=notes.findLast(n=>n.ms<=ms)
  $('passageNote').textContent=p&&encounter&&ms-encounter.ms<1500000?new Date(encounter.ms).toISOString().slice(11,16)+' UTC · '+encounter.note:''
  slider.value=ms-start
  $('passageTime').textContent=new Date(ms).toISOString().slice(5,19).replace('T',' ')+' UTC'
  if(running)frame=requestAnimationFrame(draw)
 }
 function redraw(){cancelAnimationFrame(frame);frame=requestAnimationFrame(draw)}
 toggle.onclick=()=>{if(ms===end)ms=start;play(!running);redraw()}
 slider.oninput=()=>{play(false);ms=start+Number(slider.value);redraw()}
 document.addEventListener('visibilitychange',()=>{last=0})
 window.addEventListener('resize',()=>{if(render&&box.open)redraw()})
 screen.onpointerdown=e=>{drag=e.clientY;screen.setPointerCapture(e.pointerId)}
 screen.onpointerup=screen.onpointercancel=()=>drag=null
 screen.onpointermove=e=>{
  if(drag==null)return
  pitch=Math.max(-.39,Math.min(.03,pitch+(e.clientY-drag)*.002));drag=e.clientY
  if(!running)redraw()
 }
 box.onkeydown=e=>{e.stopPropagation();if(render&&e.code==='Space'&&e.target===view){e.preventDefault();toggle.click()}}
 const input=$('passageFile')
 input.onchange=()=>{if(input.files[0])launch(input.files[0])}
 $('passageDemo').onclick=()=>launch(localFile)
 if(localFile){
  $('passageLocal').hidden=true
  $('passageDemo').textContent='跟随 3104 启程'
  $('passageExit').hidden=true
  $('passageIntro').querySelector('small').textContent='个人离线版 · 内含原始定位，请勿公开转发'
  $('passageIntro').querySelector('p').textContent='从暮色追到清晨。沿着真实定位飞过 860 公里。定位之间为推算，终点不代表已降落。'
 }
 async function launch(file){
  if(loading)return
  input.value='';loading=true;input.disabled=true;$('passageDemo').disabled=true
  try{
   status.textContent='正在本机核验定位…'
   demo=!file
   const arr=demo?teachingRoute():(await readPassage(file,parseTrack)).arr
   points=arr
   $('passageID').textContent=demo?'教学模拟 · 非实测':'白额雁　/　3104'
   status.textContent='正在加载沿途地形…'
   route=passage(arr,greatCircle,GAP)
   start=ms=+arr[0].time;end=+arr.at(-1).time;slider.max=end-start
   let world
   if(!$('mapOnly').checked){
    try{
     const {makeWorld}=await import('./passage-world.js')
     world=await makeWorld(screen)
    }catch(error){console.warn('三维不可用，切换航图',error.message)}
   }
   if(!world){
    view=$('mapCanvas')
    world=await mapView(view,points)
    $('passageID').textContent+=' · 航图'
    $('passageCredits').textContent='航图模式 · 线条为定位之间的估算路径 · ESA WorldCover 2021 © ESA'
   }
   render=world.render;notes=fieldNotes(route,start,end,world.coverAt)
   log=voyageLog(arr,route,notes,demo)
   $('passageIntro').hidden=true;$('passageControls').hidden=false
   screen.hidden=view!==screen;view.hidden=false;play(true);view.focus();redraw()
  }catch(error){status.textContent=error.message;screen.hidden=true}
  finally{loading=false;input.disabled=false;$('passageDemo').disabled=false}
 }
}
