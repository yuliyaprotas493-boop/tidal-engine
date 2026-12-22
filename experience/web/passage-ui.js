import {flockGame} from './formation.mjs'
import {makeInset,voyageLog,mapView} from './passage-log.js'
import {passage,readPassage,fieldNotes,tatraRoute,teachingRoute,flightProfile,flightEffort,flightClock,tourShot,escortCamera} from './passage.mjs'
export function startPassage({parseTrack,greatCircle,GAP,boot,localFile,initial,position}){
 const $=id=>document.getElementById(id),box=$('journey'),screen=$('passageCanvas')
 const game=flockGame(box),exitLabel=$('passageExit').textContent,credits=$('passageCredits').textContent
 let alpine=false,playingGame=false
 let view=screen
 let demo=false,points,log
 let notes=[],running=false,render=null,route,ms,start,end,frame=0,drag,loading=false
 const status=$('passageStatus'),slider=$('passageRange'),toggle=$('passageToggle')
 const speed=$('passageSpeed'),clock=flightClock(+speed.value),rig=escortCamera()
 const steady=matchMedia('(prefers-reduced-motion: reduce)')
 let cameraTime=0,preset=0
 speed.onchange=()=>clock.rate(+speed.value,performance.now())
 let record=null,world=null
 let touring=false,sound,audible=false
 const air=$('airToggle')
 air.onclick=()=>{
  try{
   sound??=airSound()
   sound.resume()
   audible=!audible
   air.textContent=audible?'风声开':'风声关'
   air.setAttribute('aria-pressed',String(audible))
   sound.update(audible&&running)
  }catch{air.textContent='音频不可用';air.disabled=true}
 }
 const clean=$('viewOnly')
 function scenery(on){
  box.classList.toggle('view-only',on)
  clean.textContent=on?'显示仪表':'观景'
  clean.setAttribute('aria-pressed',String(on))
  if(!on&&render&&!running&&ms!==end&&box.open)redraw()
 }
 clean.onclick=()=>{scenery(!box.classList.contains('view-only'));view.focus()}
 screen.ondblclick=()=>clean.click()
 const tools=$('flightTools'),map=$('flightInset'),help=$('flightHelp')
 let paintMap,lastMap=-Infinity,resume=false,zoom=false
 function scaleMap(on){
  zoom=on
  $('mapScale').setAttribute('aria-pressed',String(on))
  $('mapScale').setAttribute('aria-label',on?'查看全程':'放大附近航线')
 }
 $('mapScale').onclick=()=>{
  scaleMap(!zoom);updateMap(route.at(ms),ms,Infinity);view.focus()
 }
 function setMap(on){
  map.hidden=!on
  $('mapKey').setAttribute('aria-expanded',String(on))
  if(on){
   paintMap??=makeInset($('insetPlot'),points,route,world,alpine)
   updateMap(route.at(ms),ms,Infinity)
  }
 }
 function updateMap(p,stamp,now){
  if(map.hidden||running&&now-lastMap<100)return
  lastMap=Number.isFinite(now)?now:-Infinity
  paintMap(p,stamp,zoom)
  $('insetText').textContent=p?Math.round(p.km)+' km · '+Math.round(100*p.km/route.km)+'%':'定位缺失'
 }
 function setHelp(on){
  if(on===!help.hidden)return
  help.hidden=!on
  $('helpKey').setAttribute('aria-expanded',String(on))
  if(on){
   setMap(false)
   resume=running
   if(running)play(false)
   $('cameraKeys').hidden=playingGame||view!==screen
   $('gameKeys').hidden=!playingGame
   $('hideKeys').hidden=playingGame
   $('helpClose').focus()
  }else{
   if(resume&&!running&&ms!==end){play(true);redraw()}
   resume=false;view.focus()
  }
 }
 function dismissTools(){
  resume=false;setHelp(false);setMap(false)
  tools.hidden=true;paintMap=null;scaleMap(false)
 }
 $('mapKey').onclick=()=>{setHelp(false);setMap(map.hidden);view.focus()}
 $('helpKey').onclick=()=>setHelp(help.hidden)
 $('helpClose').onclick=()=>setHelp(false)
 $('resetView').onclick=()=>{setHelp(false);preset=-1;shot.click()}
 $('quickPause').onclick=()=>{toggle.click();view.focus()}
 function leave(){
  if(loading)return
  dismissTools()
  if(alpine||playingGame){
   if(alpine){
    world?.dispose();world=null;alpine=touring=false
    box.classList.remove('view-only')
    clean.textContent='观景';clean.setAttribute('aria-pressed','false')
    rig.aim(0,-.09,1);rig.step(0,true);shot.textContent='第三人称';preset=0
    $('journeyReport').hidden=true
   }
   cancelAnimationFrame(frame);play(false);game.hide()
   box.classList.remove('piloting')
   playingGame=false;render=null;record=null;speed.value='180'
   $('passageIntro').hidden=false;$('passageControls').hidden=true
   screen.hidden=air.hidden=escort.hidden=clean.hidden=true
   $('passageExit').textContent=exitLabel
   $('passageID').textContent='潮汐重影　/　3104'
   status.textContent='白额雁 · 请选择航程'
   return
  }
  cancelAnimationFrame(frame);play(false);box.close();scenery(false);clean.hidden=true
  if(localFile)return location.reload()
  boot(render?record:null,Math.round(ms))
 }
 $('passageExit').onclick=leave
 box.oncancel=e=>{
  e.preventDefault()
  if(!help.hidden)setHelp(false)
  else if(!map.hidden)setMap(false)
  else leave()
 }
 function play(on){clock.reset();clock.rate(+speed.value,performance.now());running=on;$('quickPause').textContent=on?'暂停':'继续';sound?.update(on&&audible&&!document.hidden);toggle.textContent=on?'暂停':ms>=end?'重飞':'继续'}
 function draw(now){
  const step=running&&!document.hidden?clock.read(now):{travel:0,seconds:0}
  const before=ms
  ms=Math.min(end,ms+step.travel)
  if(touring&&!steady.matches){
   const camera=tourShot((ms-start)/(end-start))
   if(alpine){camera[0]*=.35;camera[1]=Math.max(-.19,camera[1]-.048)}
   rig.aim(...camera)
  }
  const moving=rig.step(cameraTime?Math.max(0,(now-cameraTime)/1000):0,steady.matches||!!drag||touring)
  cameraTime=now
  if(ms===end){play(false);scenery(false)}
  clean.hidden=ms===end
  tools.hidden=ms===end
  if(ms===end)dismissTools()
  const stamp=Math.round(ms),p=route.at(stamp)
  updateMap(p,stamp,now)
  // 全屏观景不重绘隐藏的高程图，恢复仪表或抵达终点时立即同步。
  const panel=!playingGame&&!box.classList.contains('view-only')
  if(panel)log(stamp)
  if(p){p.ms=stamp;p.effort=flightEffort(points,stamp);p.cameraHeight=flightProfile(points,stamp)}
  view.style.visibility=p?'visible':'hidden'
  if(p){
   if(playingGame)game.paint(p,(ms-before)/440000,(ms-start)/(end-start),running)
   const {pitch,side,range}=rig.camera
   p.escort=companions;p.side=side;p.range=range
   sound?.update(audible&&running&&!document.hidden,p.effort,Math.abs(p.bank))
   const cover=render(p,step.seconds,0,pitch,step.seconds)
   if(view===screen)screen.dataset.camera=[side,pitch,range].map(v=>v.toFixed(3)).join(',')
   if(panel){
    const label=ms===end?(demo?'模拟结束':'记录结束 · 未确认降落'):Math.abs(p.bank)>.35?'改变航向':p.effort>.32?'高度上升':p.effort<-.32?'高度下降':cover==='水面'?'经过水面':p.sun.up<-.1?'夜航':p.sun.up<0?'曙暮光':'日照'
    status.textContent=(companions?screen.dataset.wind+" · ":"")+label+'　/　'+cover+'　·　'+(demo?'模拟':p.observed?'实测点':'球面估算')
    $('passageDistance').textContent=p.km.toFixed(1)+' / '+route.km.toFixed(1)+' km　'+(p.speed==null?'':p.speed.toFixed(1)+' km/h 段均地速')
   }
  }else{status.textContent='缺少记录 · 不补画航迹';$('passageDistance').textContent=''}
  const encounter=notes.findLast(n=>n.ms<=ms)
  $('passageNote').textContent=p&&encounter&&ms-encounter.ms<1500000?new Date(encounter.ms).toISOString().slice(11,16)+' UTC · '+encounter.note:''
  slider.value=ms-start
  $('passageTime').textContent=new Date(ms).toISOString().slice(5,19).replace('T',' ')+' UTC'
  if(running||moving)frame=requestAnimationFrame(draw)
 }
 function redraw(){cancelAnimationFrame(frame);frame=requestAnimationFrame(draw)}
 toggle.onclick=()=>{if(ms===end)ms=start;play(!running);redraw()}
 slider.oninput=()=>{play(false);ms=start+Number(slider.value);redraw()}
 document.addEventListener('visibilitychange',()=>{clock.reset();cameraTime=0;sound?.update(audible&&running&&!document.hidden)})
 window.addEventListener('resize',()=>{if(render&&box.open)redraw()})
 const escort=$('escortMode')
 let companions=false
 function formation(on){
  companions=on
  escort.setAttribute('aria-pressed',String(on))
  escort.textContent=on?'切回单飞':'模拟雁阵'
  $('passageID').textContent=alpine?'塔特拉山 · 模拟航线':(demo?'教学模拟 · 非实测':'白额雁　/　3104')+(view!==screen?' · 航图':on?' · 雁阵与风为模拟':'')
 }
 escort.onclick=()=>{formation(!companions);view.focus();redraw()}
 const shot=$('passageShot')
 const shots=[[0,-.09,1],[1.26,-.135,.76],[-1.26,-.135,.76],[0,-.21,.68]]
 const titles=['第三人称','右侧','左侧','近景']
 shot.onclick=()=>{
  touring=false
  preset=(preset+1)%shots.length
  rig.aim(...shots[preset]);shot.textContent=titles[preset]
  cameraTime=performance.now();view.focus();redraw()
 }
 function custom(){
  touring=false
  preset=-1;shot.textContent='复位'
  cameraTime=performance.now()
  if(!running)redraw()
 }
 screen.onpointerdown=e=>{
  if(playingGame||!e.isPrimary)return
  drag={x:e.clientX,y:e.clientY};screen.setPointerCapture(e.pointerId)
 }
 screen.onpointerup=screen.onpointercancel=screen.onlostpointercapture=e=>{if(e.isPrimary)drag=null}
 screen.onpointermove=e=>{
  if(playingGame||!drag||!e.isPrimary)return
  rig.drag((e.clientX-drag.x)*3/innerWidth,(e.clientY-drag.y)*.65/innerHeight)
  drag={x:e.clientX,y:e.clientY};custom()
 }
 screen.onwheel=e=>{
  e.preventDefault()
  if(playingGame)return
  rig.zoom(Math.exp(Math.sign(e.deltaY)*.1));custom()
 }
 box.onkeydown=e=>{
  e.stopPropagation()
  if(!render||e.repeat||e.altKey||e.ctrlKey||e.metaKey||e.isComposing)return
  if(e.key==='Escape'&&(!help.hidden||!map.hidden)){
   e.preventDefault()
   if(!help.hidden)setHelp(false)
   else setMap(false)
   return
  }
  if(e.target.matches('input:not([type=range]),select,textarea,[contenteditable=true]'))return
  if(ms!==end&&e.code==='KeyM'){$('mapKey').click();return}
  if(ms!==end&&(e.key==='?'||e.code==='Slash')){$('helpKey').click();return}
  if(!help.hidden)return
  if(e.code==='KeyR'&&!playingGame&&view===screen){$('resetView').click();return}
  if(playingGame){
   if(e.code==='Space'&&e.target===view){e.preventDefault();$('flockPause').click()}
   return
  }
  if(e.code==='KeyF'&&view===screen&&!e.ctrlKey&&!e.metaKey)escort.click()
  if(e.code==='KeyC'&&view===screen&&!e.ctrlKey&&!e.metaKey)shot.click()
  if(e.code==='KeyH'&&!clean.hidden&&!e.ctrlKey&&!e.metaKey)clean.click()
  if(e.code==='Space'&&e.target===view){e.preventDefault();toggle.click()}
  if(e.key==='Escape'&&box.classList.contains('view-only')){e.preventDefault();scenery(false)}
 }
 $('tatraStart').onclick=()=>{
  if(loading)return
  world?.dispose?.();world=null;view=screen
  alpine=true;touring=true;speed.value='60';$('mapOnly').checked=false
  launch(null)
 }
 $('gameStart').onclick=()=>{
  if(loading)return
  $('mapOnly').checked=false
  if(view!==screen){world=null;view=screen}
  rig.aim(0,-.09,1);rig.step(0,true)
  playingGame=true;touring=false;speed.value='440'
  launch(null)
 }
 $('flockPause').onclick=()=>{
  if(ms===end)return
  play(!running);view.focus();redraw()
 }
 $('flockAgain').onclick=()=>{
  game.reset();ms=start;play(true);view.focus();redraw()
 }
 const input=$('passageFile')
 input.onchange=()=>{if(input.files[0])launch(input.files[0])}
 $('tourStart').onclick=()=>{
  if(loading)return
  touring=true;speed.value='440';launch(localFile)
 }
 $('passageDemo').onclick=()=>{if(!loading){touring=false;launch(localFile)}}
 if(localFile){
  $('gameStart').hidden=$('tatraStart').hidden=true
  $('passageLocal').hidden=true
  $('passageDemo').textContent='跟随 3104 启程'
  $('passageExit').hidden=true
  $('passageIntro').querySelector('small').textContent='个人离线版 · 内含原始定位，请勿公开转发'
  $('passageIntro').querySelector('p').textContent='从暮色追到清晨。沿着真实定位飞过 860 公里。定位之间为推算，终点不代表已降落。'
 }
 function open(data,at){
  if(box.open)return
  box.showModal()
  if(render&&record===data){
   if(data&&Number.isFinite(at))ms=Math.max(start,Math.min(end,at))
   play(ms<end);view.focus();redraw()
  }else if(data)launch(null,data,at)
  else if(render){
   render=null;record=null;air.hidden=escort.hidden=true;screen.hidden=view.hidden=true
   $('passageIntro').hidden=false;$('passageControls').hidden=true
   $('journeyReport').hidden=true
   status.textContent='白额雁 · 请选择航程'
  }
 }
 open(initial??null,position)
 return open
 async function launch(file,data=null,at){
  if(loading)return
  dismissTools()
  input.value='';loading=true;input.disabled=true;$('passageDemo').disabled=true
  try{
   status.textContent='正在本机核验定位…'
   demo=!file&&!data
   record=demo?null:data??await readPassage(file,parseTrack)
   const arr=alpine?tatraRoute():demo?teachingRoute():record.arr
   points=arr
   $('passageID').textContent=demo?'教学模拟 · 非实测':'白额雁　/　3104'
   status.textContent='正在加载沿途地形…'
   route=passage(arr,greatCircle,GAP)
   start=ms=+arr[0].time;end=+arr.at(-1).time;slider.max=end-start
   if(Number.isFinite(at))ms=Math.max(start,Math.min(end,at))
   if($('mapOnly').checked!==(view!==screen)){world=null;view=screen}
   if(!world&&!$('mapOnly').checked){
    try{
     const {makeWorld}=await import('./passage-world.js')
     world=await makeWorld(screen,alpine)
    }catch(error){console.warn('三维不可用，切换航图',error.message)}
   }
   if((playingGame||alpine)&&!world){
    alpine=touring=false
    playingGame=false
    throw Error('此模式需要三维加速。可选轻量航图体验模拟航线。')
   }
   if(!world){
    view=$('mapCanvas')
    world=await mapView(view,points)
   }
   if(view!==screen){
    $('passageID').textContent+=' · 航图'
    $('passageCredits').textContent='航图模式 · 线条为定位之间的估算路径 · ESA WorldCover 2021 © ESA'
   }
   if(playingGame){
    game.reset();box.classList.add('piloting')
    $('passageExit').textContent='退出挑战'
   }
   air.hidden=false
   escort.hidden=shot.hidden=view!==screen
   formation(demo&&view===screen)
   if(alpine){
    $('passageExit').textContent='返回首页'
    $('passageCredits').textContent='AWS Terrain Tiles / Mapzen · 山地植被、积雪与飞行路线为模拟'
   }else if(view===screen)$('passageCredits').textContent=credits
   if(playingGame)$('passageID').textContent='雁阵挑战 · 模拟'
   if(touring&&view===screen){
    shot.textContent=steady.matches?'第三人称':'自动跟飞'
    scenery(true)
   }
   render=world.render;notes=fieldNotes(route,start,end,world.coverAt)
   log=voyageLog(arr,route,notes,demo)
   $('passageIntro').hidden=true;$('passageControls').hidden=false
   screen.hidden=view!==screen;view.hidden=false;play(ms<end);view.focus();redraw()
  }catch(error){playingGame=false;game.hide();box.classList.remove('piloting');status.textContent=error.message;screen.hidden=true}
  finally{loading=false;input.disabled=false;$('passageDemo').disabled=false}
 }
}

// 仅在用户操作后启动。风噪为合成示意，不使用外部录音。
function airSound(){
 const ctx=new AudioContext(),src=ctx.createBufferSource()
 const buffer=ctx.createBuffer(1,ctx.sampleRate*4,ctx.sampleRate)
 const data=buffer.getChannelData(0)
 for(let i=0;i<data.length;i++)data[i]=Math.random()*2-1
 src.buffer=buffer;src.loop=true
 const tone=ctx.createBiquadFilter(),gain=ctx.createGain()
 tone.type='lowpass';tone.Q.value=.3;gain.gain.value=0
 src.connect(tone).connect(gain).connect(ctx.destination)
 src.start()
 return {
  resume:()=>ctx.resume(),
  update(on,effort=0,bank=0){
   const t=ctx.currentTime
   tone.frequency.setTargetAtTime(480+180*bank+130*effort,t,.35)
   gain.gain.setTargetAtTime(on ? .27+.06*effort:0,t,.09)
  }
 }
}
