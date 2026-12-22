import {passage,readPassage,fieldNotes} from './passage.mjs'
export function startPassage({parseTrack,greatCircle,GAP,boot}){
 const $=id=>document.getElementById(id),box=$('journey'),screen=$('passageCanvas')
 let notes=[],running=false,render=null,route,ms,start,end,last=0,frame=0,pitch=-.18,drag,loading=false
 const status=$('passageStatus'),slider=$('passageRange'),toggle=$('passageToggle')
 box.showModal()
 function leave(){
  if(loading)return
  cancelAnimationFrame(frame);box.close()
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
  const p=route.at(Math.round(ms))
  screen.style.visibility=p?'visible':'hidden'
  if(p){
   const cover=render(p,running?Math.min(.09,dt):0,0,pitch,running?dt:0)
   const label=ms===end?'记录结束 · 未确认降落':Math.abs(p.bank)>.35?'改变航向':cover==='水面'?'经过水面':p.sun.up<-.1?'夜航':p.sun.up<0?'曙暮光':'日照'
   status.textContent=label+'　/　'+cover+'　·　'+(p.observed?'实测点':'球面估算')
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
 box.onkeydown=e=>{e.stopPropagation();if(render&&e.code==='Space'&&e.target===screen){e.preventDefault();toggle.click()}}
 $('passageFile').onchange=async e=>{
  const file=e.target.files[0];if(!file||loading)return
  e.target.value='';loading=true;e.target.disabled=true
  try{
   status.textContent='正在本机核验定位…'
   const {arr}=await readPassage(file,parseTrack)
   status.textContent='记录已核验，正在加载沿途地形…'
   route=passage(arr,greatCircle,GAP)
   start=ms=+arr[0].time;end=+arr.at(-1).time;slider.max=end-start
   const {makeWorld}=await import('./passage-world.js')
   const world=await makeWorld(screen);render=world.render;notes=fieldNotes(route,start,end,world.coverAt)
   $('passageIntro').hidden=true;$('passageControls').hidden=false
   screen.hidden=false;play(true);screen.focus();redraw()
  }catch(error){status.textContent=error.message;screen.hidden=true}
  finally{loading=false;e.target.disabled=false}
 }
}
