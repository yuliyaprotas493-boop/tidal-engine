import {recoverGround} from './flight-dynamics.mjs'
import {flightScore} from './passage-score.js'
import {teachingWeather,riisaLesson} from './passage-weather.mjs'
import {sight,pilotStep} from './pilot-input.mjs'
import {createWildFlock} from './wild-flock.mjs'
import {flockGame} from './formation.mjs'
import {voyageLog,mapView,fieldAlbum} from './passage-log.js'
import * as optionalPassage from './passage.mjs'
const {meadowRoute,meadowShot}=optionalPassage
const meadowReady=typeof meadowRoute==='function'&&typeof meadowShot==='function'
import {solar,passage,readPassage,fieldNotes,tatraRoute,teachingRoute,flightProfile,flightEffort,flightClock,tourShot,escortCamera} from './passage.mjs'
// In CSS pixels: the small sight remains a transparent view marker, with a
// forgiving touch radius. A tap is not a drag, long press or second finger.
export function reticleTouchStart(e,rect){
 return e.isPrimary===true&&e.pointerType==='touch'&&Number.isFinite(e.timeStamp)&&Math.hypot(e.clientX-rect.left-rect.width*.5,e.clientY-rect.top-rect.height*.5)<=24
}
export function reticleTouchEnd(e,contact){
 return e.type==='pointerup'&&e.pointerType==='touch'&&e.pointerId===contact.id&&contact.tapAim===true&&e.timeStamp>=contact.pressAt&&e.timeStamp-contact.pressAt<=450&&
  Math.hypot(e.clientX-contact.startX,e.clientY-contact.startY)<=4
}
export function startPassage({parseTrack,greatCircle,GAP,localFile,firstGL,nativeLesson=false}){
 const $=id=>document.getElementById(id),box=$('journey');let screen=$('passageCanvas')
 // A handoff belongs to the last drawn public bird on this route and at this time.
 const handoff={route:null,stamp:null,height:null,pending:null}
 const game=flockGame(box),credits=$('passageCredits').textContent
 let alpine=false,valley=false,playingGame=false,habitat=null
 let scoutWanted=false,scout=null
 let view=screen
 let demo=false,points,log
 let notes=[],running=false,render=null,route,ms,start,end,frame=0,drag,loading=false
 // Quality lives in the active flight menu, not the archived Rust station. No per-frame DOM writes.
 const sharpLabel=document.createElement('label'),quality=document.createElement('select'),sizeNote=document.createElement('small')
 let shownRelief=false
 const options={auto:'自动 · 平衡',detail:'清晰优先 · 最高 1080p',large:'大屏精细 · 最高 1440p',speed:'流畅优先'}
 sharpLabel.textContent='三维画质　';quality.setAttribute('aria-label','三维画质')
 for(const [k,v] of Object.entries(options))quality.add(new Option(v,k))
 try{const m=localStorage.getItem('tidal-flight-quality');if(Object.hasOwn(options,m))quality.value=m}catch{}
 sharpLabel.append(quality);sharpLabel.style.display='inline-block';sharpLabel.style.marginTop='10px'
 const flightMenu=$('passageIntro')
 flightMenu.querySelector('small').after(sharpLabel,sizeNote)
 function qualityNote(){
  sizeNote.textContent=(view===screen&&render?'上帧 '+screen.width+' × '+screen.height+' 像素。':'')+
   (quality.value==='large'?'最高约 369 万绘制像素；只建议大屏显卡使用，变慢请切回自动。':quality.value==='detail'?'最高约 207 万绘制像素；弱显卡可能变慢。':quality.value==='speed'?'流畅优先可降低飞行中的分辨率。':'自动兼顾轮廓和流畅度；觉得模糊可选清晰优先。')+' 暂停和留影会重新精绘。'
 }
 quality.onchange=()=>{try{localStorage.setItem('tidal-flight-quality',quality.value)}catch{}qualityNote();if(render&&flightMenu.hidden)redraw()}
 qualityNote()
 const status=$('passageStatus'),slider=$('passageRange'),toggle=$('passageToggle')
 const speed=$('passageSpeed'),clock=flightClock(+speed.value),rig=escortCamera()
 const steady=matchMedia('(prefers-reduced-motion: reduce)')
 const manual=$('manualFlight'),readout=$('manualStats'),held=new Set()
 const scoutLine=document.createElement('span'),scoutHeight=document.createElement('span');scoutLine.className='scout-line';scoutHeight.className='scout-height'
 let pilot=null,wild=null,flockView=null,lastBearing=0,assistId=null,freeAz=null,freePitch=null,priorAim=null,driveAim=null
 const pads=new Map(),steering={has:code=>held.has(code)||!!pads.get(code)?.ids.size}
 function releaseDrag(){const id=drag?.id;drag=null;if(id!=null&&screen.hasPointerCapture(id))screen.releasePointerCapture(id)}
 function freelook(){return held.has('AltLeft')||held.has('AltRight')}
 function clearKeys(){if(freelook()){unhold('AltLeft');unhold('AltRight')}held.clear()}
 function clearHeld(){handoff.pending=null;clearKeys();releaseDrag();for(const {key,ids} of pads.values()){for(const id of ids)if(key.hasPointerCapture(id))key.releasePointerCapture(id);ids.clear()}freeAz=freePitch=priorAim=null}
 function unhold(code){const was=freelook();held.delete(code);if(was&&!freelook()){if(pilot&&freeAz!==null){look.restore(freeAz,freePitch,rig.camera.range);driveAim=priorAim}freeAz=freePitch=null}}
 const look=sight(),reticle=$('flightReticle')
 // A second touch anywhere on the active flight dialog invalidates a tap,
 // including another HUD control; drag ownership still belongs to the first.
 box.addEventListener('pointerdown',e=>{if(drag&&e.pointerType==='touch'&&e.pointerId!==drag.id)drag.tapAim=false},{capture:true})
 for(const key of $('manualPad').querySelectorAll('button')){
  const ids=new Set();pads.set(key.dataset.steer,{key,ids})
  key.onpointerdown=e=>{
   e.preventDefault()
   key.setPointerCapture(e.pointerId)
   look.release();assistId=null;ids.add(e.pointerId)
  }
  key.onpointerup=key.onpointercancel=key.onlostpointercapture=e=>ids.delete(e.pointerId)
 }
 // Both world-space solvers must understand EN wind; mixed cache generations stay in still air.
 function setChallengeAir(w){
  if(!demo||!playingGame||pilotStep.airTransport!==1||wild?.airTransport!==1)return
  pilot.airMass=w?.source==='teaching-simulation'&&Number.isFinite(w.windEastMps)&&Number.isFinite(w.windNorthMps)?w:null
 }
 function takeControl(on,drawn=false){
  if(!drawn)clearHeld()
  if(on){
   if(pilot)return
   const p=route.at(ms)
   if(!p||ms===end||view!==screen||!demo)return
   // A scrub can change the time before its queued public lesson frame obtains the local terrain height.
   // Finish that frame first: no extra seek render inside a key event and no invented 1 km altitude.
   if(!playingGame&&!drawn&&(handoff.route!==route||handoff.stamp!==Math.round(ms))){
    handoff.pending={route,stamp:Math.round(ms)};redraw();return
   }
   // A new challenge starts from its own route even if another scene was just on screen.
   const shown=!playingGame&&handoff.route===route&&handoff.stamp===Math.round(ms)?handoff.height:null
   const altitude=shown??flightProfile(points,ms)??(playingGame?1000:null)
   if(!Number.isFinite(altitude))return
   pilot={lat:p.lat,lon:p.lon,yaw:p.yaw,bank:0,elapsed:0,speed:20,altitude}
   wild=createWildFlock(pilot);flockView=null;look.clear();driveAim=null
   if(playingGame&&demo&&pilotStep.airTransport===1&&wild.airTransport===1)setChallengeAir(teachingWeather(p.lat,p.lon,ms,p.sun?.up,true))
   touring=false
   scaleMap(true)
  }else{pilot=wild=flockView=null;look.clear();assistId=null}
  reticle.hidden=!pilot;box.classList.toggle('wild-flight',!!pilot)
  releaseMap()
  box.classList.toggle('manual',!!pilot)
  manual.textContent=pilot?'返回教学回放 G':'自由飞 G'
  manual.setAttribute('aria-pressed',String(!!pilot))
  readout.hidden=!pilot;readout.classList.toggle('scout-readout',!!scout&&!!pilot)
  lowKey.hidden=!!pilot||!demo||alpine||view!==screen
  if(render&&intro.hidden){view.focus();redraw()}
 }
 manual.onclick=()=>takeControl(!pilot&&!handoff.pending)
 box.addEventListener('keyup',e=>unhold(e.code))
 window.addEventListener('blur',clearHeld)
 document.addEventListener('visibilitychange',clearHeld)
 let low=false,descent=0
 const lowKey=$('lowFlight')
 function lowFlight(on){
  low=on
  lowKey.textContent=on?'升高 L':'低飞 L'
  lowKey.setAttribute('aria-pressed',String(on))
  speed.disabled=on
  clock.rate(low?3:+speed.value,performance.now())
 }
 lowKey.onclick=()=>{lowFlight(!low);view.focus()}
 let cameraTime=0,preset=0
 speed.onchange=()=>clock.rate(+speed.value,performance.now())
 let record=null,world=null
 let touring=false,sound,soundCtx,soundInit,audible=false
 let lastAcousticTime=-Infinity,quietTimer
 const air=$('airToggle')
 let heardGesture=false
 const score=flightScore({notify:(key,ok)=>{if(key){air.dataset.music=ok?key:'unavailable';air.title=ok?'原版配乐：'+(key==='home'?'伴飞／夜航':'日间飞行')+'；N 切换，Shift+N 恢复自动。':'原配乐未能播放，仍可使用环境声。'}else delete air.dataset.music}})
 function soundGate(){const on=audible&&demo&&running&&!document.hidden&&view===screen
  sound?.gate(on);score.gate(on)}
 function autoSound(e){if(heardGesture||!e.isTrusted||!running||!demo||view!==screen||air.hidden)return
  heardGesture=true;let off=false;try{off=localStorage.getItem('tidal-flight-sound')==='off'}catch{}if(!off&&!audible)air.click()}
 air.textContent='声音关 · B';air.title='原版配乐与教学环境声 · B 开关，N 切曲；不是现场录音';air.setAttribute('aria-pressed','false')
 air.onclick=async()=>{
  const on=!audible;audible=on;heardGesture=true;try{localStorage.setItem('tidal-flight-sound',on?'on':'off')}catch{};soundGate()
  air.setAttribute('aria-pressed','false');air.textContent=on?'正在开启声景':'声音关 · B'
  clearTimeout(quietTimer)
  if(!on){soundGate();quietTimer=setTimeout(()=>{if(!audible)soundCtx?.suspend().catch(()=>{})},500);return}
  try{
   // Open/resume inside the original trusted click, before waiting on module loading.
   soundCtx??=new (window.AudioContext||window.webkitAudioContext)()
   const resume=soundCtx.resume()
   soundInit??=import('./passage-sound.js').then(m=>m.acousticGraph(soundCtx)).catch(e=>{soundInit=null;throw e})
   ;[sound]=await Promise.all([soundInit,resume])
   if(soundCtx.state!=='running')throw Error('音频未获播放许可')
   air.setAttribute('aria-pressed',String(audible));air.textContent=audible?'声音开 · B':'声音关 · B';soundGate();if(audible)redraw()
  }catch{air.textContent=audible?'配乐开 · 环境声不可用':'声音关 · B';air.setAttribute('aria-pressed',String(audible));soundGate()}
 }
 window.addEventListener('pagehide',()=>{score.gate(false);sound?.gate(false);soundCtx?.suspend().catch(()=>{})})
 window.addEventListener('pageshow',e=>{if(e.persisted&&audible&&running)soundCtx?.resume().then(soundGate).catch(()=>{})})
 const clean=$('viewOnly')
 function scenery(on){
  box.classList.toggle('view-only',on)
  clean.textContent=on?'显示仪表':'观景';clean.setAttribute('aria-label',clean.textContent);clean.title=clean.textContent+' · H'
  clean.setAttribute('aria-pressed',String(on))
  if(!on&&render&&!running&&ms!==end&&box.open)redraw()
 }
 clean.onclick=()=>{scenery(!box.classList.contains('view-only'));if(intro.hidden)view.focus();else clean.focus()}
 screen.ondblclick=()=>clean.click()
 const tools=$('flightTools'),map=$('flightInset'),help=$('flightHelp')
 // The same scenery action moves to the top instrument strip. Keep both
 // H and touch available without covering the throttle on short screens.
 const header=box.querySelector('header');header.insertBefore($('helpKey'),$('passageID'));clean.setAttribute('aria-keyshortcuts','H');clean.setAttribute('aria-label','观景')
 // Read-only local HUD, independent of the expanded cartography. Dynamic
 // markup/styles keep prior cached HTML shells and portable packs usable.
 const mini=document.createElement('figure'),miniPlot=document.createElement('canvas'),miniText=document.createElement('figcaption')
 mini.id='flightMinimap';mini.hidden=true;miniPlot.width=miniPlot.height=128
 miniPlot.setAttribute('role','img');miniPlot.setAttribute('aria-label','北向飞行小地图')
 miniText.textContent='航向地图';mini.append(miniPlot,miniText);box.insertBefore(mini,tools)
 /* Feather Icons 4.29.2, selected outline masks only. https://github.com/feathericons/feather/tree/v4.29.2
The MIT License (MIT)

Copyright (c) 2013-2023 Cole Bemis

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
*/
 const hudStyle=document.createElement('style')
 hudStyle.textContent=`
 #journey #flightMinimap{position:absolute;left:var(--mini-left);top:var(--mini-top);width:var(--mini-width);margin:0;z-index:3;border:1px solid #b6ddd34a;border-radius:9px;overflow:hidden;background:#091d2bcc;box-shadow:0 1px 8px #001a25aa;pointer-events:none;box-sizing:border-box}
 #journey #flightMinimap canvas{display:block;width:100%;aspect-ratio:1;height:auto;pointer-events:none}
 #journey #flightMinimap figcaption{font-size:10px;line-height:1.25;padding:4px 5px;color:#d7e3dc;white-space:normal;font-variant-numeric:tabular-nums}
 #journey.flight-map-hud{--mini-left:clamp(8px,3vw,22px);--mini-top:clamp(62px,11vh,90px);--mini-width:clamp(100px,15vw,158px)}
 #journey.flight-map-hud #flightTools[aria-label]{left:calc(var(--mini-left) + var(--mini-width) + 9px);top:var(--mini-top);display:flex;flex-wrap:wrap;align-items:flex-start;gap:4px;pointer-events:none;max-width:calc(100vw - var(--mini-left) - var(--mini-width) - 19px)}
 #journey.flight-map-hud #flightTools>button{min-width:32px;min-height:33px;padding:4px 8px;white-space:nowrap}
 #journey #flightOptions{display:flex;gap:6px;flex-wrap:wrap;margin:8px 0}
 #journey #flightOptions button{position:static;padding:5px 9px;font-size:12px}
 #journey #flightInset{pointer-events:none;box-sizing:border-box}
 #journey #flightInset #insetPlot{pointer-events:none!important;cursor:default}
 #journey #flightInset:not(.chart-interactive) .chart-actions>:not(#chartInteract){display:none}
 #journey #flightInset.chart-interactive{pointer-events:auto}
 #journey #flightInset.chart-interactive #insetPlot{pointer-events:auto!important;cursor:grab}
 #journey #flightInset #chartInteract{pointer-events:auto;padding:4px 8px;min-height:33px}
 #journey.flight-map-hud:has(#flightInset:not([hidden])) #flightMinimap{visibility:hidden}
 #journey.flight-map-hud #flightTools #flightInset:not([hidden]){position:absolute;top:100%;left:calc(-1 * (var(--mini-width) + 9px));width:min(40vw,43dvh,385px);max-width:calc(47vw - var(--mini-left));max-height:calc(100dvh - var(--mini-top) - 135px);overflow:auto;background:#0a2030e8}
 #journey.flight-map-hud #flightTools #flightInset .chart-actions{flex-wrap:wrap}
 #journey.flight-map-hud.scouting:has(#flightInset:not([hidden])) #manualStats{visibility:visible}
 @media(max-height:500px){
  #journey.flight-map-hud{--mini-width:clamp(84px,24dvh,112px);--mini-top:60px}
  #journey #flightMinimap figcaption{font-size:9px;padding:3px 4px}
  #journey.flight-map-hud #flightTools #flightInset:not([hidden]){display:grid;grid-template-columns:min(27dvh,130px) minmax(72px,118px);grid-template-rows:auto auto auto;gap:3px 5px;width:max-content;max-width:calc(47vw - var(--mini-left));max-height:calc(100dvh - var(--mini-top) - 128px)}
  #journey.flight-map-hud #flightTools #flightInset #insetPlot{grid-column:1;grid-row:1 / 4}
  #journey.flight-map-hud #flightTools #flightInset>:not(canvas){grid-column:2}
 }
 @media(max-width:540px) and (orientation:portrait){#journey.flight-map-hud{--mini-width:116px;--mini-top:76px}}
 #journey{--ico-eye:url("data:image/svg+xml,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20width%3D%2224%22%20height%3D%2224%22%20viewBox%3D%220%200%2024%2024%22%20fill%3D%22none%22%20stroke%3D%22black%22%20stroke-width%3D%221.8%22%20stroke-linecap%3D%22round%22%20stroke-linejoin%3D%22round%22%3E%3Cpath%20d%3D%22M1%2012s4-8%2011-8%2011%208%2011%208-4%208-11%208-11-8-11-8z%22%3E%3C%2Fpath%3E%3Ccircle%20cx%3D%2212%22%20cy%3D%2212%22%20r%3D%223%22%3E%3C%2Fcircle%3E%3C%2Fsvg%3E");--ico-eye-off:url("data:image/svg+xml,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20width%3D%2224%22%20height%3D%2224%22%20viewBox%3D%220%200%2024%2024%22%20fill%3D%22none%22%20stroke%3D%22black%22%20stroke-width%3D%221.8%22%20stroke-linecap%3D%22round%22%20stroke-linejoin%3D%22round%22%3E%3Cpath%20d%3D%22M17.94%2017.94A10.07%2010.07%200%200%201%2012%2020c-7%200-11-8-11-8a18.45%2018.45%200%200%201%205.06-5.94M9.9%204.24A9.12%209.12%200%200%201%2012%204c7%200%2011%208%2011%208a18.5%2018.5%200%200%201-2.16%203.19m-6.72-1.07a3%203%200%201%201-4.24-4.24%22%3E%3C%2Fpath%3E%3Cline%20x1%3D%221%22%20y1%3D%221%22%20x2%3D%2223%22%20y2%3D%2223%22%3E%3C%2Fline%3E%3C%2Fsvg%3E");--ico-users:url("data:image/svg+xml,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20width%3D%2224%22%20height%3D%2224%22%20viewBox%3D%220%200%2024%2024%22%20fill%3D%22none%22%20stroke%3D%22black%22%20stroke-width%3D%221.8%22%20stroke-linecap%3D%22round%22%20stroke-linejoin%3D%22round%22%3E%3Cpath%20d%3D%22M17%2021v-2a4%204%200%200%200-4-4H5a4%204%200%200%200-4%204v2%22%3E%3C%2Fpath%3E%3Ccircle%20cx%3D%229%22%20cy%3D%227%22%20r%3D%224%22%3E%3C%2Fcircle%3E%3Cpath%20d%3D%22M23%2021v-2a4%204%200%200%200-3-3.87%22%3E%3C%2Fpath%3E%3Cpath%20d%3D%22M16%203.13a4%204%200%200%201%200%207.75%22%3E%3C%2Fpath%3E%3C%2Fsvg%3E");--ico-map:url("data:image/svg+xml,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20width%3D%2224%22%20height%3D%2224%22%20viewBox%3D%220%200%2024%2024%22%20fill%3D%22none%22%20stroke%3D%22black%22%20stroke-width%3D%221.8%22%20stroke-linecap%3D%22round%22%20stroke-linejoin%3D%22round%22%3E%3Cpolygon%20points%3D%221%206%201%2022%208%2018%2016%2022%2023%2018%2023%202%2016%206%208%202%201%206%22%3E%3C%2Fpolygon%3E%3Cline%20x1%3D%228%22%20y1%3D%222%22%20x2%3D%228%22%20y2%3D%2218%22%3E%3C%2Fline%3E%3Cline%20x1%3D%2216%22%20y1%3D%226%22%20x2%3D%2216%22%20y2%3D%2222%22%3E%3C%2Fline%3E%3C%2Fsvg%3E");--ico-camera:url("data:image/svg+xml,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20width%3D%2224%22%20height%3D%2224%22%20viewBox%3D%220%200%2024%2024%22%20fill%3D%22none%22%20stroke%3D%22black%22%20stroke-width%3D%221.8%22%20stroke-linecap%3D%22round%22%20stroke-linejoin%3D%22round%22%3E%3Cpath%20d%3D%22M23%2019a2%202%200%200%201-2%202H3a2%202%200%200%201-2-2V8a2%202%200%200%201%202-2h4l2-3h6l2%203h4a2%202%200%200%201%202%202z%22%3E%3C%2Fpath%3E%3Ccircle%20cx%3D%2212%22%20cy%3D%2213%22%20r%3D%224%22%3E%3C%2Fcircle%3E%3C%2Fsvg%3E");--ico-pause:url("data:image/svg+xml,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20width%3D%2224%22%20height%3D%2224%22%20viewBox%3D%220%200%2024%2024%22%20fill%3D%22none%22%20stroke%3D%22black%22%20stroke-width%3D%221.8%22%20stroke-linecap%3D%22round%22%20stroke-linejoin%3D%22round%22%3E%3Crect%20x%3D%226%22%20y%3D%224%22%20width%3D%224%22%20height%3D%2216%22%3E%3C%2Frect%3E%3Crect%20x%3D%2214%22%20y%3D%224%22%20width%3D%224%22%20height%3D%2216%22%3E%3C%2Frect%3E%3C%2Fsvg%3E");--ico-play:url("data:image/svg+xml,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20width%3D%2224%22%20height%3D%2224%22%20viewBox%3D%220%200%2024%2024%22%20fill%3D%22none%22%20stroke%3D%22black%22%20stroke-width%3D%221.8%22%20stroke-linecap%3D%22round%22%20stroke-linejoin%3D%22round%22%3E%3Cpolygon%20points%3D%225%203%2019%2012%205%2021%205%203%22%3E%3C%2Fpolygon%3E%3C%2Fsvg%3E");--ico-help-circle:url("data:image/svg+xml,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20width%3D%2224%22%20height%3D%2224%22%20viewBox%3D%220%200%2024%2024%22%20fill%3D%22none%22%20stroke%3D%22black%22%20stroke-width%3D%221.8%22%20stroke-linecap%3D%22round%22%20stroke-linejoin%3D%22round%22%3E%3Ccircle%20cx%3D%2212%22%20cy%3D%2212%22%20r%3D%2210%22%3E%3C%2Fcircle%3E%3Cpath%20d%3D%22M9.09%209a3%203%200%200%201%205.83%201c0%202-3%203-3%203%22%3E%3C%2Fpath%3E%3Cline%20x1%3D%2212%22%20y1%3D%2217%22%20x2%3D%2212.01%22%20y2%3D%2217%22%3E%3C%2Fline%3E%3C%2Fsvg%3E");--ico-menu:url("data:image/svg+xml,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20width%3D%2224%22%20height%3D%2224%22%20viewBox%3D%220%200%2024%2024%22%20fill%3D%22none%22%20stroke%3D%22black%22%20stroke-width%3D%221.8%22%20stroke-linecap%3D%22round%22%20stroke-linejoin%3D%22round%22%3E%3Cline%20x1%3D%223%22%20y1%3D%2212%22%20x2%3D%2221%22%20y2%3D%2212%22%3E%3C%2Fline%3E%3Cline%20x1%3D%223%22%20y1%3D%226%22%20x2%3D%2221%22%20y2%3D%226%22%3E%3C%2Fline%3E%3Cline%20x1%3D%223%22%20y1%3D%2218%22%20x2%3D%2221%22%20y2%3D%2218%22%3E%3C%2Fline%3E%3C%2Fsvg%3E");--ico-arrow-left:url("data:image/svg+xml,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20width%3D%2224%22%20height%3D%2224%22%20viewBox%3D%220%200%2024%2024%22%20fill%3D%22none%22%20stroke%3D%22black%22%20stroke-width%3D%221.8%22%20stroke-linecap%3D%22round%22%20stroke-linejoin%3D%22round%22%3E%3Cline%20x1%3D%2219%22%20y1%3D%2212%22%20x2%3D%225%22%20y2%3D%2212%22%3E%3C%2Fline%3E%3Cpolyline%20points%3D%2212%2019%205%2012%2012%205%22%3E%3C%2Fpolyline%3E%3C%2Fsvg%3E");--ico-arrow-right:url("data:image/svg+xml,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20width%3D%2224%22%20height%3D%2224%22%20viewBox%3D%220%200%2024%2024%22%20fill%3D%22none%22%20stroke%3D%22black%22%20stroke-width%3D%221.8%22%20stroke-linecap%3D%22round%22%20stroke-linejoin%3D%22round%22%3E%3Cline%20x1%3D%225%22%20y1%3D%2212%22%20x2%3D%2219%22%20y2%3D%2212%22%3E%3C%2Fline%3E%3Cpolyline%20points%3D%2212%205%2019%2012%2012%2019%22%3E%3C%2Fpolyline%3E%3C%2Fsvg%3E");--ico-arrow-up:url("data:image/svg+xml,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20width%3D%2224%22%20height%3D%2224%22%20viewBox%3D%220%200%2024%2024%22%20fill%3D%22none%22%20stroke%3D%22black%22%20stroke-width%3D%221.8%22%20stroke-linecap%3D%22round%22%20stroke-linejoin%3D%22round%22%3E%3Cline%20x1%3D%2212%22%20y1%3D%2219%22%20x2%3D%2212%22%20y2%3D%225%22%3E%3C%2Fline%3E%3Cpolyline%20points%3D%225%2012%2012%205%2019%2012%22%3E%3C%2Fpolyline%3E%3C%2Fsvg%3E");--ico-arrow-down:url("data:image/svg+xml,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20width%3D%2224%22%20height%3D%2224%22%20viewBox%3D%220%200%2024%2024%22%20fill%3D%22none%22%20stroke%3D%22black%22%20stroke-width%3D%221.8%22%20stroke-linecap%3D%22round%22%20stroke-linejoin%3D%22round%22%3E%3Cline%20x1%3D%2212%22%20y1%3D%225%22%20x2%3D%2212%22%20y2%3D%2219%22%3E%3C%2Fline%3E%3Cpolyline%20points%3D%2219%2012%2012%2019%205%2012%22%3E%3C%2Fpolyline%3E%3C%2Fsvg%3E");--ico-plus:url("data:image/svg+xml,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20width%3D%2224%22%20height%3D%2224%22%20viewBox%3D%220%200%2024%2024%22%20fill%3D%22none%22%20stroke%3D%22black%22%20stroke-width%3D%221.8%22%20stroke-linecap%3D%22round%22%20stroke-linejoin%3D%22round%22%3E%3Cline%20x1%3D%2212%22%20y1%3D%225%22%20x2%3D%2212%22%20y2%3D%2219%22%3E%3C%2Fline%3E%3Cline%20x1%3D%225%22%20y1%3D%2212%22%20x2%3D%2219%22%20y2%3D%2212%22%3E%3C%2Fline%3E%3C%2Fsvg%3E");--ico-minus:url("data:image/svg+xml,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20width%3D%2224%22%20height%3D%2224%22%20viewBox%3D%220%200%2024%2024%22%20fill%3D%22none%22%20stroke%3D%22black%22%20stroke-width%3D%221.8%22%20stroke-linecap%3D%22round%22%20stroke-linejoin%3D%22round%22%3E%3Cline%20x1%3D%225%22%20y1%3D%2212%22%20x2%3D%2219%22%20y2%3D%2212%22%3E%3C%2Fline%3E%3C%2Fsvg%3E");--ico-volume-2:url("data:image/svg+xml,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20width%3D%2224%22%20height%3D%2224%22%20viewBox%3D%220%200%2024%2024%22%20fill%3D%22none%22%20stroke%3D%22black%22%20stroke-width%3D%221.8%22%20stroke-linecap%3D%22round%22%20stroke-linejoin%3D%22round%22%3E%3Cpolygon%20points%3D%2211%205%206%209%202%209%202%2015%206%2015%2011%2019%2011%205%22%3E%3C%2Fpolygon%3E%3Cpath%20d%3D%22M19.07%204.93a10%2010%200%200%201%200%2014.14M15.54%208.46a5%205%200%200%201%200%207.07%22%3E%3C%2Fpath%3E%3C%2Fsvg%3E");--ico-volume-x:url("data:image/svg+xml,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20width%3D%2224%22%20height%3D%2224%22%20viewBox%3D%220%200%2024%2024%22%20fill%3D%22none%22%20stroke%3D%22black%22%20stroke-width%3D%221.8%22%20stroke-linecap%3D%22round%22%20stroke-linejoin%3D%22round%22%3E%3Cpolygon%20points%3D%2211%205%206%209%202%209%202%2015%206%2015%2011%2019%2011%205%22%3E%3C%2Fpolygon%3E%3Cline%20x1%3D%2223%22%20y1%3D%229%22%20x2%3D%2217%22%20y2%3D%2215%22%3E%3C%2Fline%3E%3Cline%20x1%3D%2217%22%20y1%3D%229%22%20x2%3D%2223%22%20y2%3D%2215%22%3E%3C%2Fline%3E%3C%2Fsvg%3E");--ico-sun:url("data:image/svg+xml,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20width%3D%2224%22%20height%3D%2224%22%20viewBox%3D%220%200%2024%2024%22%20fill%3D%22none%22%20stroke%3D%22black%22%20stroke-width%3D%221.8%22%20stroke-linecap%3D%22round%22%20stroke-linejoin%3D%22round%22%3E%3Ccircle%20cx%3D%2212%22%20cy%3D%2212%22%20r%3D%225%22%3E%3C%2Fcircle%3E%3Cline%20x1%3D%2212%22%20y1%3D%221%22%20x2%3D%2212%22%20y2%3D%223%22%3E%3C%2Fline%3E%3Cline%20x1%3D%2212%22%20y1%3D%2221%22%20x2%3D%2212%22%20y2%3D%2223%22%3E%3C%2Fline%3E%3Cline%20x1%3D%224.22%22%20y1%3D%224.22%22%20x2%3D%225.64%22%20y2%3D%225.64%22%3E%3C%2Fline%3E%3Cline%20x1%3D%2218.36%22%20y1%3D%2218.36%22%20x2%3D%2219.78%22%20y2%3D%2219.78%22%3E%3C%2Fline%3E%3Cline%20x1%3D%221%22%20y1%3D%2212%22%20x2%3D%223%22%20y2%3D%2212%22%3E%3C%2Fline%3E%3Cline%20x1%3D%2221%22%20y1%3D%2212%22%20x2%3D%2223%22%20y2%3D%2212%22%3E%3C%2Fline%3E%3Cline%20x1%3D%224.22%22%20y1%3D%2219.78%22%20x2%3D%225.64%22%20y2%3D%2218.36%22%3E%3C%2Fline%3E%3Cline%20x1%3D%2218.36%22%20y1%3D%225.64%22%20x2%3D%2219.78%22%20y2%3D%224.22%22%3E%3C%2Fline%3E%3C%2Fsvg%3E");--ico-rotate-ccw:url("data:image/svg+xml,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20width%3D%2224%22%20height%3D%2224%22%20viewBox%3D%220%200%2024%2024%22%20fill%3D%22none%22%20stroke%3D%22black%22%20stroke-width%3D%221.8%22%20stroke-linecap%3D%22round%22%20stroke-linejoin%3D%22round%22%3E%3Cpolyline%20points%3D%221%204%201%2010%207%2010%22%3E%3C%2Fpolyline%3E%3Cpath%20d%3D%22M3.51%2015a9%209%200%201%200%202.13-9.36L1%2010%22%3E%3C%2Fpath%3E%3C%2Fsvg%3E");--ico-target:url("data:image/svg+xml,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20width%3D%2224%22%20height%3D%2224%22%20viewBox%3D%220%200%2024%2024%22%20fill%3D%22none%22%20stroke%3D%22black%22%20stroke-width%3D%221.8%22%20stroke-linecap%3D%22round%22%20stroke-linejoin%3D%22round%22%3E%3Ccircle%20cx%3D%2212%22%20cy%3D%2212%22%20r%3D%2210%22%3E%3C%2Fcircle%3E%3Ccircle%20cx%3D%2212%22%20cy%3D%2212%22%20r%3D%226%22%3E%3C%2Fcircle%3E%3Ccircle%20cx%3D%2212%22%20cy%3D%2212%22%20r%3D%222%22%3E%3C%2Fcircle%3E%3C%2Fsvg%3E");--ico-move:url("data:image/svg+xml,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20width%3D%2224%22%20height%3D%2224%22%20viewBox%3D%220%200%2024%2024%22%20fill%3D%22none%22%20stroke%3D%22black%22%20stroke-width%3D%221.8%22%20stroke-linecap%3D%22round%22%20stroke-linejoin%3D%22round%22%3E%3Cpolyline%20points%3D%225%209%202%2012%205%2015%22%3E%3C%2Fpolyline%3E%3Cpolyline%20points%3D%229%205%2012%202%2015%205%22%3E%3C%2Fpolyline%3E%3Cpolyline%20points%3D%2215%2019%2012%2022%209%2019%22%3E%3C%2Fpolyline%3E%3Cpolyline%20points%3D%2219%209%2022%2012%2019%2015%22%3E%3C%2Fpolyline%3E%3Cline%20x1%3D%222%22%20y1%3D%2212%22%20x2%3D%2222%22%20y2%3D%2212%22%3E%3C%2Fline%3E%3Cline%20x1%3D%2212%22%20y1%3D%222%22%20x2%3D%2212%22%20y2%3D%2222%22%3E%3C%2Fline%3E%3C%2Fsvg%3E");--ico-navigation:url("data:image/svg+xml,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20width%3D%2224%22%20height%3D%2224%22%20viewBox%3D%220%200%2024%2024%22%20fill%3D%22none%22%20stroke%3D%22black%22%20stroke-width%3D%221.8%22%20stroke-linecap%3D%22round%22%20stroke-linejoin%3D%22round%22%3E%3Cpolygon%20points%3D%223%2011%2022%202%2013%2021%2011%2013%203%2011%22%3E%3C%2Fpolygon%3E%3C%2Fsvg%3E");--ico-x:url("data:image/svg+xml,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20width%3D%2224%22%20height%3D%2224%22%20viewBox%3D%220%200%2024%2024%22%20fill%3D%22none%22%20stroke%3D%22black%22%20stroke-width%3D%221.8%22%20stroke-linecap%3D%22round%22%20stroke-linejoin%3D%22round%22%3E%3Cline%20x1%3D%2218%22%20y1%3D%226%22%20x2%3D%226%22%20y2%3D%2218%22%3E%3C%2Fline%3E%3Cline%20x1%3D%226%22%20y1%3D%226%22%20x2%3D%2218%22%20y2%3D%2218%22%3E%3C%2Fline%3E%3C%2Fsvg%3E");}

 /* Flight HUD: a restrained navigation instrument, not a row of web pills.
    Temporary menu and archive controls retain their functions and labels. */
 #journey #flightTools :is(button),#journey #flightOptions button,#journey #passageExit,#journey #flockHud button{
  display:inline-flex;align-items:center;justify-content:center;gap:5px;box-sizing:border-box;
  color:#e1eae8;background:#0c202db5;border:1px solid #bfd5d43b;border-radius:6px;box-shadow:0 1px 3px #05141b42;
  padding:5px 8px;font:500 11px/1.22 system-ui;letter-spacing:.015em;white-space:normal;text-align:center;
 }
 #journey #flightTools :is(button):is(:hover,:focus-visible),#journey #flightOptions button:is(:hover,:focus-visible),#journey #passageExit:is(:hover,:focus-visible){
  background:#294755e6;color:#fff;border-color:#cceae28a
 }
 #journey #flightTools[aria-label] button:is([aria-expanded=true],[aria-pressed=true]),#journey #flightOptions button[aria-pressed=true]{
  background:#284d4edc;border-color:#a6dfd599;color:#dff9ec
 }
 #journey #flightTools button:disabled,#journey #flightOptions button:disabled{color:#9dacab;border-color:#657d7e36;background:#172b34ad;opacity:.72}
 #journey :is(#mapKey,#helpKey,#quickPause,#fieldShutter,#manualFlight,#lowFlight,#airToggle,#flightLight,#passageExit,#flockAgain,#chartInteract,#chartIn,#chartOut,#mapScale,#resetView,#viewOnly,#escortMode,#manualPad button)::before{
  content:'';display:block;flex:none;width:15px;height:15px;background:currentColor;
  -webkit-mask:var(--hud-icon) center/contain no-repeat;mask:var(--hud-icon) center/contain no-repeat;
  pointer-events:none
 }
 #journey #mapKey{--hud-icon:var(--ico-map)}
 #journey #flightTools #helpKey{--hud-icon:var(--ico-help-circle);font-size:0;min-width:34px}
 #journey #quickPause{--hud-icon:var(--ico-pause)}
 #journey #quickPause[data-hud-paused=true]{--hud-icon:var(--ico-play)}
 #journey #fieldShutter{--hud-icon:var(--ico-camera)}
 #journey #manualFlight{--hud-icon:var(--ico-navigation)}
 #journey #manualFlight[aria-pressed=true]{--hud-icon:var(--ico-rotate-ccw)}
 #journey #lowFlight{--hud-icon:var(--ico-arrow-down)}
 #journey #lowFlight[aria-pressed=true]{--hud-icon:var(--ico-arrow-up)}
 #journey #flightOptions #airToggle{--hud-icon:var(--ico-volume-x)}
 #journey #flightOptions #airToggle[aria-pressed=true]{--hud-icon:var(--ico-volume-2)}
 #journey.menu-open #flightOptions #airToggle:not([hidden]){display:inline-flex}
 #journey #flightOptions #flightLight{--hud-icon:var(--ico-sun)}
 #journey #flightOptions #escortMode{--hud-icon:var(--ico-users);margin:0}
 #journey.menu-open #flightOptions #escortMode:not([hidden]){display:inline-flex}
 #journey #flightTools #viewOnly{--hud-icon:var(--ico-eye);position:static;min-width:34px;min-height:34px;padding:5px 7px;opacity:1}
 #journey #flightTools #viewOnly[aria-pressed=true]{--hud-icon:var(--ico-eye-off)}
 #journey #passageExit{--hud-icon:var(--ico-menu);padding:6px 10px}
 #journey #flockAgain{--hud-icon:var(--ico-rotate-ccw)}
 #journey #chartInteract{--hud-icon:var(--ico-move)}
 #journey #chartInteract[aria-pressed=true]{--hud-icon:var(--ico-x)}
 #journey #flightTools #chartIn{--hud-icon:var(--ico-plus);font-size:0}
 #journey #flightTools #chartOut{--hud-icon:var(--ico-minus);font-size:0}
 #journey #mapScale{--hud-icon:var(--ico-target)}
 #journey #resetView{--hud-icon:var(--ico-rotate-ccw)}
 #journey #helpClose::before{display:none}
 #journey #flightTools[aria-label] button:active,#journey #manualPad button:active,#journey #flightOptions button:active{background:#38615dbd;border-color:#d4f2dca0;color:#fff}
 #journey.flight-map-hud #flightTools[aria-label]{gap:4px}
 #journey.flight-map-hud #flightTools>button{min-height:34px;min-width:33px;padding:5px 7px}
 #journey.flight-map-hud.manual #flightTools #quickPause{display:inline-flex}
 #journey #flightHelp:not([hidden]){pointer-events:auto}
 #journey.flight-map-hud #flightTools #helpKey{min-width:34px;padding:5px 8px}
 #journey.flight-map-hud #flightTools #fieldShutter{white-space:normal}
 #journey.flight-map-hud #flightMinimap{border-radius:6px;border-color:#d5e5df66;box-shadow:0 1px 5px #06131b70;background:#102832dc}
 #journey.flight-map-hud #flightMinimap figcaption{color:#d6e3dc;font-size:10px;line-height:1.3;padding:4px 5px}
 #journey.flight-map-hud #flightInset{border-radius:6px;border-color:#c6ddd456;box-shadow:0 1px 6px #06131b6a}
 #journey.flight-map-hud #flightInset figcaption{font-size:11px;color:#dae8df;line-height:1.35;white-space:pre-line;overflow-wrap:anywhere}
 #journey.flight-map-hud header{background:linear-gradient(#071620ad,transparent)}
 #journey.flight-map-hud header #passageID{font:600 clamp(11px,1.8vw,14px)/1.45 system-ui;letter-spacing:.075em;color:#e7debd}
 #journey.flight-map-hud #manualStats{border-radius:6px;border:1px solid #b3cfcd30;background:#0b1e28ae;color:#edf2e8}
 #journey.flight-map-hud.wild-flight.piloting #flockHud{
  bottom:12px;width:min(64vw,440px);padding:6px 9px 7px;color:#e3eee7;text-shadow:0 1px 2px #06141e;
  background:linear-gradient(0deg,#091e2bc8,#11263177);border:1px solid #c3e0d636;border-radius:7px;
  box-shadow:0 1px 4px #05111950;font:11px/1.32 system-ui
 }
 #journey.flight-map-hud.wild-flight.piloting #flockHud #flockHint{font-size:12px;line-height:1.3;color:#e7e0c2;font-weight:600;margin:3px 0 2px}
 #journey.flight-map-hud.wild-flight.piloting #flockHud[data-aligned=true] #flockHint{color:#bdeada}
 #journey.flight-map-hud.wild-flight.piloting #flockStats{font-size:10.5px;line-height:1.35;font-variant-numeric:tabular-nums;color:#dce9e3}
 #journey.flight-map-hud.wild-flight.piloting #flockProgress{height:3px;appearance:none;border:0;border-radius:2px;background:#c5d3cc36;accent-color:#c9e6d0}
 #journey.flight-map-hud.wild-flight.piloting #flockProgress::-webkit-progress-bar{background:#c5d3cc36;border-radius:2px}
 #journey.flight-map-hud.wild-flight.piloting #flockProgress::-webkit-progress-value{background:#c9e6d0;border-radius:2px}
 #journey.flight-map-hud.wild-flight.piloting #flockProgress::-moz-progress-bar{background:#c9e6d0;border-radius:2px}
 /* Redundant pause is available on K and the visible top command. The old
    control remains present in non-HUD/archive/end modes. */
 #journey.flight-map-hud.wild-flight.piloting #flockHud #flockPause{display:none!important}
 @media(any-pointer:coarse){
  #journey.flight-map-hud #flightTools>button,#journey.flight-map-hud #flightTools #helpKey,#journey #flightInset button,#journey #flightOptions button{
   min-width:44px;min-height:44px;padding:5px 7px
  }
  #journey.flight-map-hud #passageExit{min-height:44px}
  /* True touch controls: left thumb turns, right thumb manages altitude
     and pace. Empty central space remains a canvas, never a hit target. */
  #journey.manual #manualPad[aria-label]{
   display:grid;position:absolute;bottom:10px;left:12px;right:12px;transform:none;pointer-events:none;
   grid-template-columns:48px 48px minmax(0,1fr) 48px 48px;grid-template-rows:48px 48px;gap:5px
  }
  #journey.manual #manualPad[aria-label] button{
   width:48px;height:48px;min-width:44px;min-height:44px;box-sizing:border-box;pointer-events:auto;
   border-radius:9px;border:1px solid #bfd7d45c;background:#0b202db5;color:#f1f4eb;box-shadow:0 1px 3px #01101964;
   display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;padding:3px;
   font:500 10px/1.05 system-ui;letter-spacing:.02em;white-space:nowrap
  }
  #journey #manualPad button::before{width:20px;height:20px}
  #journey #manualPad [data-steer=KeyA]{grid-column:1;grid-row:2;--hud-icon:var(--ico-arrow-left)}
  #journey #manualPad [data-steer=KeyD]{grid-column:2;grid-row:2;--hud-icon:var(--ico-arrow-right)}
  #journey #manualPad [data-steer=KeyQ]{grid-column:4;grid-row:2;--hud-icon:var(--ico-arrow-down)}
  #journey #manualPad [data-steer=KeyE]{grid-column:4;grid-row:1;--hud-icon:var(--ico-arrow-up)}
  #journey #manualPad [data-steer=KeyS]{grid-column:5;grid-row:2;--hud-icon:var(--ico-minus)}
  #journey #manualPad [data-steer=KeyW]{grid-column:5;grid-row:1;--hud-icon:var(--ico-plus)}
  #journey.manual #manualPad[aria-label] button:active{background:#3b6a61db;border-color:#d0e9cf;color:#fff}
  #journey.manual #manualStats{bottom:117px}
  #journey.flight-map-hud.wild-flight.piloting #flockHud{bottom:116px;width:min(calc(100vw - 24px),390px)}
 }
 @media(any-pointer:coarse) and (orientation:landscape){
  #journey.flight-map-hud.wild-flight.piloting #flockHud{bottom:11px;width:min(calc(100vw - 236px),390px)}
  #journey.flight-map-hud #manualStats.scout-readout{bottom:11px;left:50%;transform:translateX(-50%);width:min(calc(100vw - 236px),390px);max-width:min(calc(100vw - 236px),390px);padding:6px 8px;text-align:center;font-size:11px;line-height:1.3}
  #journey.flight-map-hud #flightTools #flightInset:not([hidden]){max-height:calc(100dvh - var(--mini-top) - 169px)}
  #journey.flight-map-hud #flightInset #insetAttribution{font-size:9px;line-height:1.2;overflow-wrap:anywhere}
  #journey #flightTools #viewOnly{min-width:44px;min-height:44px;font-size:0;gap:0}
 }
 @media(any-pointer:coarse) and (orientation:landscape) and (max-width:520px){
  #journey.flight-map-hud.wild-flight.piloting #flockHud{width:calc(100vw - 236px)}
  #journey.flight-map-hud.wild-flight.piloting #flockStats{font-size:10px}
 }
 @media(prefers-reduced-motion:reduce){
  #journey #flightTools button,#journey #manualPad button{transition:none}
 }

 /* Core commands are lightweight HUD annotations, not solid web tiles. */
 #journey.flight-map-hud #flightTools[aria-label]>button{
  background:transparent;border-color:transparent;box-shadow:none;border-radius:4px;
  color:#eef1e7;text-shadow:0 1px 3px #071926,0 0 7px #092032;
  padding:5px 6px;min-height:34px;font-size:11px;font-weight:600
 }
 #journey.flight-map-hud #flightTools[aria-label]>button::before{
  width:15px;height:15px;filter:drop-shadow(0 1px 1px #05141d)
 }
 #journey.flight-map-hud #flightTools[aria-label]>button:is(:hover,:focus-visible){
  background:#17384b61;border-color:#dce9e859;box-shadow:none
 }
 #journey.flight-map-hud #flightTools[aria-label]>button:is([aria-expanded=true],[aria-pressed=true]){
  background:#173d4861;border-color:#b4dfd5a0;color:#d9f4e5;
  box-shadow:inset 0 -1px #b4dfd594
 }
 #journey.flight-map-hud #flightTools[aria-label]>button:active{background:#456b648e;border-color:#c6eade}
 #journey header #passageExit{background:#0d24355e;border-color:#b4d0d23b;box-shadow:none;border-radius:5px;text-shadow:0 1px 3px #071926}
 #journey header #helpKey{--hud-icon:var(--ico-help-circle);display:inline-flex;align-items:center;justify-content:center;float:right;box-sizing:border-box;width:34px;height:34px;margin:0 5px 0 0;padding:0;font-size:0;background:transparent;border:1px solid transparent;border-radius:4px;color:#e7f0e8;box-shadow:none}
 #journey header #helpKey::before{filter:drop-shadow(0 1px 2px #06131e)}
 #journey header #helpKey:is(:hover,:focus-visible),#journey header #helpKey[aria-expanded=true]{background:#234753a3;border-color:#b5ddd775}
 #journey #flightOptions #viewOnly{--hud-icon:var(--ico-eye);position:static;min-height:34px;padding:5px 7px;opacity:1}
 #journey #flightOptions #viewOnly[aria-pressed=true]{--hud-icon:var(--ico-eye-off)}
 #journey.menu-open #flightOptions #viewOnly:not([hidden]){display:inline-flex}
 @media(pointer:fine){
  #journey.flight-map-hud #flightTools :is(#mapKey,#quickPause)::after{
   content:attr(aria-keyshortcuts);font:600 9px/1.3 ui-monospace,monospace;padding:1px 3px;
   color:#c8ded9;border:1px solid #b7d6ce5c;border-radius:2px;background:#081d2950;letter-spacing:0;
  }
 }
 #journey.flight-map-hud #flightMinimap{box-shadow:none;border-color:#d5e5df42;background:#132d365c}
 #journey.flight-map-hud #flightMinimap figcaption{white-space:pre-line;padding:3px 4px;font-size:10px;line-height:1.17;color:#eef3e8;text-shadow:0 1px 2px #081b24;background:#0b253281}
 #journey.flight-map-hud #manualStats{background:linear-gradient(90deg,transparent,#091d2968,transparent);border:0;box-shadow:none;border-radius:0;text-shadow:0 1px 3px #06141d,0 0 5px #06141d;padding:3px 7px}
 #journey.flight-map-hud #manualStats .scout-line{display:block;color:#f1f2df;font-size:11px;font-weight:600;line-height:1.27}
 #journey.flight-map-hud #manualStats .scout-height{display:block;color:#d6e2c9;font-size:10px;font-weight:500;line-height:1.24;font-variant-numeric:tabular-nums}
 #journey.flight-map-hud.wild-flight.piloting #flockHud{
  background:linear-gradient(90deg,transparent,#091b285e,transparent);border:0;border-radius:0;box-shadow:none;padding:3px 7px 4px;
  text-shadow:0 1px 3px #05141d,0 0 5px #05141d
 }
 #journey.flight-map-hud.wild-flight.piloting #flockHud #flockHint{margin:3px 0 1px;font-size:12px}
 #journey.flight-map-hud.wild-flight.piloting #flockProgress{width:74%;margin:auto;height:2px}
 #journey.flight-map-hud #flightInset{box-shadow:none;border-color:#c3ddd14f;background:#0b2333b9}
 #journey.flight-map-hud #flightInset #chartInteract{background:transparent;border-color:#bfd5d461;box-shadow:none;font-size:10.5px}
 #journey.flight-map-hud #flightInset #chartInteract[aria-pressed=true]{background:#284c4ed0;border-color:#bce5d1}
 /* Desktop M map reserves most of the panel for cartography. Attribution
    stays visible and links to full sources/permissions; X alone owns input. */
 @media(pointer:fine) and (min-width:680px){
  #journey.flight-map-hud #flightTools #flightInset:not([hidden]){
   display:grid;grid-template-columns:min(48dvh,calc(47vw - var(--mini-left) - 112px),325px) minmax(86px,100px);
   grid-template-rows:auto auto 1fr;align-items:start;gap:4px 8px;width:max-content;
   max-width:calc(47vw - var(--mini-left));max-height:calc(100dvh - var(--mini-top) - 125px)
  }
  #journey.flight-map-hud #flightTools #flightInset #insetPlot{grid-column:1;grid-row:1 / 4}
  #journey.flight-map-hud #flightTools #flightInset>:not(canvas){grid-column:2}
  #journey.flight-map-hud #flightInset #insetText{margin:3px 0}
  #journey.flight-map-hud #flightInset #insetAttribution{margin:0;pointer-events:auto}
 }

 @media(any-pointer:coarse){
  #journey.flight-map-hud #flightTools[aria-label]>button,#journey header #helpKey{min-width:44px;min-height:44px}
  #journey header #helpKey{width:44px;height:44px}
  #journey.flight-map-hud #flightInset #chartInteract{min-width:44px;min-height:44px}
  #journey.manual #manualPad[aria-label] button{background:#0b202d7f;border-color:#bad5d43d;box-shadow:none;text-shadow:0 1px 3px #05121d}
  #journey.manual #manualPad[aria-label] button::before{filter:drop-shadow(0 1px 1px #061521)}
 }
 @media(any-pointer:coarse) and (orientation:landscape) and (max-height:500px){
  #journey.flight-map-hud #flightMinimap figcaption{font-size:9px;line-height:1.2}
  #journey.flight-map-hud #flightTools #flightInset:not([hidden]){padding:4px;gap:2px 5px}
  #journey.flight-map-hud #flightInset .chart-actions{margin:0}
  #journey.flight-map-hud #flightInset #insetText{font-size:10px;line-height:1.2}
  #journey.flight-map-hud #flightInset #insetAttribution{font-size:9px;line-height:1.12;margin:0}
 }

 `
 document.head.append(hudStyle)
 const flightOptions=document.createElement('div');flightOptions.id='flightOptions';flightOptions.append(air,$('escortMode'),clean);flightMenu.append(flightOptions)
 // Visual study only, on the public challenge. Do not retime the simulation,
 // the acoustic score, weather, recorded tracks, or the named field lessons.
 const lighting=document.createElement('button')
 const lightNames=['随航','斜阳示意','白昼示意']
 const sceneParams=new URLSearchParams(location.search)
 const mountainFlight=sceneParams.get('terrain')!=='original'
 let lightMode=Math.max(0,['route','gold','day'].indexOf(sceneParams.get('light')??(mountainFlight?'day':'route')))
 lighting.id='flightLight';lighting.type='button';lighting.hidden=true
 lighting.title='切换随航、斜阳和白昼光照。只改变画面，不改变航程时间和天气。'
 function lightLabel(){lighting.textContent='光照 · '+lightNames[lightMode]}
 lightLabel();flightOptions.append(lighting)
 lighting.onclick=()=>{lightMode=(lightMode+1)%lightNames.length;lightLabel();redraw()}
 // GitHub Pages/CDNs may refresh a module before a previously cached HTML shell.
 // Upgrade the immediately preceding inset structure; do not make the whole flight depend on a new button.
 const plot=$('insetPlot'),oldScale=plot.closest('#mapScale')
 if(oldScale){
  oldScale.before(plot);plot.tabIndex=0;plot.style.cssText+=';pointer-events:auto;touch-action:none;cursor:grab'
  const toolbar=document.createElement('div');toolbar.className='chart-actions';oldScale.replaceWith(toolbar);toolbar.append(oldScale);toolbar.style.cssText='display:flex;gap:4px;pointer-events:auto'
  oldScale.style.cssText='width:auto;padding:3px 8px'
  for(const [id,label,glyph] of [['chartIn','放大航图','＋'],['chartOut','缩小航图','−']]){
   const button=document.createElement('button');button.id=id;button.type='button';button.ariaLabel=label;button.textContent=glyph;toolbar.prepend(button)
  }
  for(const [id,parent] of [['insetAttribution',map],['mapAttribution',box]]){
   const a=document.createElement('a');a.id=id;a.hidden=true;a.target='_blank';a.rel='noopener noreferrer';a.href='https://geoportaal.maaruum.ee/opendata-licence';a.textContent='ETAK · 爱沙尼亚土地与空间发展局 · 2026';a.title='Estonian Topographic Database · Republic of Estonia Land and Spatial Development Board · 2026-12-22'
   a.style.cssText='color:#e4efdf;background:#102332dd;font:10px/1.45 system-ui;pointer-events:auto;'+(parent===box?'position:absolute;bottom:2px;right:2px;z-index:3':'');parent.append(a)
  }
 }

 const chartInteract=document.createElement('button')
 chartInteract.id='chartInteract';chartInteract.type='button';chartInteract.setAttribute('aria-keyshortcuts','X');chartInteract.setAttribute('aria-pressed','false');chartInteract.textContent='操作地图 X'
 ;(map.querySelector('.chart-actions')||$('mapScale').parentElement).append(chartInteract)
 $('mapKey').textContent='大图';$('mapKey').title='开关大航图；飞行不停，X 交互地图'
 plot.tabIndex=-1
 let paintMap,mapPending=null,lastMap=-Infinity,mapRetryAt=0,resume=false,zoom=false
 let chartInteraction=false,returnLock=false,miniMap=null,miniSource=null,miniPending=null,miniRetryAt=0,lastMini=-Infinity
 function changeChartInput(on,restore=false){
  on=Boolean(on&&!map.hidden)
  if(on===chartInteraction)return
  chartInteraction=on;map.classList.toggle('chart-interactive',on);plot.tabIndex=on?0:-1
  chartInteract.setAttribute('aria-pressed',String(on));chartInteract.textContent=on?'退出地图 X':'操作地图 X'
  if(on){returnLock=document.pointerLockElement===screen;unlock();releaseDrag();plot.focus({preventScroll:true})}
  else{
   paintMap?.releaseInput?.();const lock=returnLock;returnLock=false
   if(restore&&view===screen){screen.focus({preventScroll:true});if(lock)capture()}
  }
  if(!map.hidden&&route)updateCaption(pilot||route.at(ms))
 }
 chartInteract.onclick=()=>changeChartInput(!chartInteraction,true)
 const helpMap=help.querySelector('b')
 if(helpMap?.nextSibling?.nodeName==='BR'&&helpMap.nextSibling.nextSibling?.nodeType===3)helpMap.nextSibling.nextSibling.textContent='小地图常驻 · M 浏览大航图（继续飞行） · X 操作 / 退出；触屏点操作地图后拖动'
 function releaseMini(){
  miniMap?.dispose();miniMap=miniPending=miniSource=null;miniRetryAt=0;lastMini=-Infinity;mini.hidden=true;box.classList.remove('flight-map-hud')
 }
 function updateMini(p,now,stamp){
  const layout=!!p&&!!world&&view===screen&&intro.hidden&&help.hidden&&!tools.hidden
  const show=layout&&!box.classList.contains('view-only')
  if(miniSource&&miniSource!==world)releaseMini()
  if(mini.hidden===show)mini.hidden=!show
  if(box.classList.contains('flight-map-hud')!==layout)box.classList.toggle('flight-map-hud',layout)
  if(!show||running&&now-lastMini<125)return
  lastMini=now
  if(!miniMap){
   if(miniPending||performance.now()<miniRetryAt)return
   const token=miniPending={},source=miniSource=world
   // The first real frame has rendered; chart import and small background
   // never compete with launching the flight or request any new map tile.
   requestAnimationFrame(()=>{
    if(miniPending!==token||world!==source)return
    import('./passage-cartography.js').then(({createFlightMinimap})=>{
     if(miniPending!==token||world!==source)return
     if(typeof createFlightMinimap==='function')miniMap=createFlightMinimap(miniPlot,source,{mountain:alpine,publicDetail:demo&&!localFile})
     // A previously cached module lacks the small HUD. Keep a truthful
     // compass until refresh; never boot the full map or pull its imagery.
     else miniMap={draw(p,o){
      const g=miniPlot.getContext('2d'),w=miniPlot.width,h=miniPlot.height
      g.clearRect(0,0,w,h);g.fillStyle='#132a35';g.fillRect(0,0,w,h)
      g.fillStyle='#e1e9e2';g.textAlign='center';g.font='11px system-ui';g.fillText('N',w/2,14)
      g.save();g.translate(w/2,h/2);g.rotate(p.yaw);g.fillStyle='#ffe1a2';g.beginPath();g.moveTo(0,-14);g.lineTo(8,9);g.lineTo(0,5);g.lineTo(-8,9);g.closePath();g.fill();g.restore()
      return {source:(o.schematic?'生成河谷 · ':'')+'航向示意 · 旧图层',bearing:(Math.round(p.yaw*180/Math.PI)%360+360)%360,nearby:null}
     },dispose(){}}
     miniPending=null;if(!miniMap){miniRetryAt=performance.now()+10000;miniText.textContent=screen.dataset.landform==='river-valley'?'生成河谷 · 旧图层不可用':'小地图暂不可用 · M 大图'}else if(!running&&render)redraw()
    }).catch(()=>{if(miniPending===token){miniPending=null;miniRetryAt=performance.now()+5000;miniText.textContent='小地图暂不可用 · M 大图'}})
   })
   return
  }
  const schematic=screen.dataset.landform==='river-valley',target=scout?.target??null
  let info
  try{info=miniMap.draw(p,{wild:flockView,selected:assistId,target,span:scout?700:pilot?alpine?1200:500:2500,schematic,ms:stamp})}
  catch{miniMap?.dispose();miniMap=null;miniRetryAt=performance.now()+10000;miniText.textContent='小地图暂不可用 · M 大图';return}
  const heading=info?String(info.bearing).padStart(3,'0')+'°':''
  const label=info?info.source+' · '+heading+(info.trackDistance!=null?' · 跟飞 '+info.trackDistance+'m':info.nearby==null?'':' · 同伴 '+info.nearby+'m'):schematic?'生成河谷 · 航向示意':'航向地图'
  const source=info?.source||'航向地图'
  const shortSource=source.includes('生成河谷')?(source.includes('旧图层')?'生成河谷 · 旧图层示意':'生成河谷示意'):source.includes('旧图层')?'旧图层示意':source.includes('本地')?'本地/区域地类':source.includes('区域地类')?'区域地类':source.includes('高程')?'高程示意':source
  const short=info?shortSource+'\n'+heading+(info.trackDistance!=null?' · 随'+info.trackDistance+'m':info.nearby==null?'':' · 群'+info.nearby+'m'):label
  if(miniText.textContent!==short)miniText.textContent=short
  const fullTitle=label+(schematic?' · 生成景观，不是真实地貌':' · 地类或高程分类，不是实拍');if(mini.title!==fullTitle){miniPlot.setAttribute('aria-label','北向小地图：'+fullTitle);mini.title=fullTitle}
 }
 function scaleMap(on){
  zoom=on
  $('mapScale').setAttribute('aria-pressed',String(on))
  $('mapScale').textContent=on?'全程':'跟随';$('mapScale').setAttribute('aria-label',on?'查看全程':'跟随当前位置')
 }
 $('mapScale').onclick=()=>{
  paintMap?.focus(!zoom);updateMap(pilot||route.at(ms),ms,Infinity)
 }
 for(const [id,credit] of [['insetPlot','insetAttribution'],['mapCanvas','mapAttribution']]){
  const el=$(id);el.addEventListener('mapsource',()=>{const source=el.dataset.mapSource,labels=[]
   if(source.includes('OpenStreetMap'))labels.push('© OpenStreetMap contributors')
   if(source.includes('正射')||source.includes('ETAK'))labels.push('© 爱沙尼亚土地与空间发展局 · 提取 2026-12-22')
   if(id==='insetPlot'&&source.includes('WorldCover'))labels.push('ESA WorldCover 2021 · 地类分类')
   const attribution=$(credit);attribution.hidden=!labels.length
   if(labels.length){attribution.href='./cartography/credits.html';attribution.title='公共教学地图 · 许可、来源和实际覆盖，不同于2014年实测';attribution.dataset.fullCredit=labels.join(' / ');attribution.textContent=attribution.dataset.fullCredit;attribution.setAttribute('aria-label',attribution.dataset.fullCredit)}
   if(id==='insetPlot'&&paintMap&&!map.hidden&&route){const p=pilot||route.at(ms);updateCaption(p)}
  })
 }
 function updateCaption(p){
  const el=$('insetText'),source=$('insetPlot').dataset.mapSource||'正在绘制航图',generated=view===screen&&screen.dataset.landform==='river-valley'
  const status=scout&&pilot?scout.guide(pilot):pilot?'自由飞行 · 模拟':p?Math.round(p.km)+' km · '+Math.round(100*p.km/route.km)+'%':'定位缺失'
  const full=status+' ｜ '+source+(generated?' ｜ 原地理底图，非生成河谷':'')
  const compact=view===screen&&!chartInteraction
  let text=full
  if(compact){
   const shortSource=generated?'原地理图 · 非生成河谷':source.includes('官方正射')?'官方正射 · 非2014':source.includes('里萨原生10米')?'里萨地类 · 10米级':source.includes('区域细分地类')?'区域细分地类':source.includes('高程分区')?'高程分区示意':source.includes('区域概览地类')?'区域地类概览':'航图 · 来源见详情'
   const shortStatus=scout&&pilot?(scout.done?'寻径已完成':(scout.target?.label||'返回草地')+' · '+scout.count+'/2'):pilot?'自由飞 · 模拟':status
   text=shortStatus+'\n'+shortSource
  }
  if(el.textContent!==text)el.textContent=text
  if(el.title!==full){el.title=full;el.setAttribute('aria-label',full)}
  const credit=$('insetAttribution'),fullCredit=credit.dataset.fullCredit
  if(fullCredit){
   const shortCredit=[fullCredit.includes('OpenStreetMap')?'© OpenStreetMap':'',fullCredit.includes('爱沙尼亚土地')?'© ETAK':''].filter(Boolean).join(' / ')||(fullCredit.includes('WorldCover')?'ESA WorldCover':'')
   const creditText=compact&&shortCredit?shortCredit:fullCredit
   if(credit.textContent!==creditText)credit.textContent=creditText
  }
 }
 function releaseMap(){changeChartInput(false);paintMap?.dispose();mapPending=paintMap=null;mapRetryAt=0;$('insetAttribution').hidden=true;releaseMini()}
 $('chartIn').onclick=()=>paintMap?.zoom(.55);$('chartOut').onclick=()=>paintMap?.zoom(1/.55)
 function setMap(on,restore=false){
  if(!on){changeChartInput(false,restore);if(!paintMap)mapPending=null}
  map.hidden=!on;$('mapKey').setAttribute('aria-expanded',String(on))
  if(on){mapRetryAt=0;if(view!==screen)changeChartInput(true);updateMap(pilot||route.at(ms),ms,Infinity)}
 }
 function updateMap(p,stamp,now){
  if(map.hidden||running&&now-lastMap<100)return
  lastMap=Number.isFinite(now)?now:-Infinity
  const el=$('insetPlot')
  if(!paintMap){
   // Device handoff briefly has no world; the redraw on recovery retries without another M press.
   const source=world
   if(!source){$('insetText').textContent='等待飞行画面恢复后绘制航图…';return}
   if(!mapPending&&performance.now()>=mapRetryAt){const token=mapPending={};$('insetText').textContent='正在绘制航图…'
    import('./passage-cartography.js').then(({createChart})=>mapPending===token?createChart(el,points,route,source,{mountain:alpine,publicDetail:demo&&!localFile,onChange:scaleMap,inset:true,expedition:()=>scout}):null).then(chart=>{
     if(!chart)return
     if(mapPending!==token){chart.dispose();return}
     paintMap=chart;mapPending=null;const pos=pilot||route.at(ms);if(map.hidden)return
     chart.draw(pos,ms);if(zoom)chart.focus(true);updateCaption(pos)
    },()=>{if(mapPending===token){mapPending=null;mapRetryAt=performance.now()+5000;$('insetText').textContent='航图模块未载入，重新打开可重试。'}})
   }return
  }
  paintMap.draw(p,stamp)
  updateCaption(p)
 }
 function setHelp(on){
  if(on===!help.hidden)return
  if(on)unlock();help.hidden=!on
  $('helpKey').setAttribute('aria-expanded',String(on))
  if(on){
   setMap(false)
   resume=running
   if(running)play(false)
   $('cameraKeys').hidden=view!==screen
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
  tools.hidden=true;releaseMap();scaleMap(false)
 }
 $('mapKey').onclick=()=>{setHelp(false);setMap(map.hidden,true);if(!chartInteraction&&view===screen)screen.focus({preventScroll:true})}
 $('helpKey').onclick=()=>setHelp(help.hidden)
 $('helpClose').onclick=()=>setHelp(false)
 $('resetView').onclick=()=>{setHelp(false);preset=-1;shot.click()}
 $('quickPause').onclick=()=>{toggle.click();view.focus()}
 const intro=$('passageIntro')
 const album=fieldAlbum(intro,tools,redraw,entry=>{
  const v=entry.viewpoint;takeControl(false)
  wasRunning=false;leave();play(false)
  ms=entry.ms;touring=false
  if(view===screen){
   formation(v.escort);lowFlight(v.low);descent=v.descent
   rig.aim(v.side,v.pitch,v.range);rig.step(0,true);preset=-1;shot.textContent='手记机位'
  }
  view.focus();redraw()
 })
 let wasRunning=false
 function leave(){
  if(loading||recovering)return
  if(!intro.hidden){
   if(!render)return
   box.classList.remove('menu-open');intro.hidden=true
   play(wasRunning&&ms<end);view.focus();redraw()
   return
  }
  unlock();wasRunning=running||resume
  dismissTools();cancelAnimationFrame(frame);play(false)
  intro.hidden=false;box.classList.add('menu-open');qualityNote()
  $('continueFlight').hidden=false;$('continueFlight').focus()
 }
 $('continueFlight').onclick=leave
 $('passageExit').onclick=leave
 box.oncancel=e=>{
  e.preventDefault()
  if(performance.now()-releasedAt<180)return
  if(document.pointerLockElement===screen){leave();return}
  if(!help.hidden)setHelp(false)
  else if(!map.hidden)setMap(false)
  else leave()
 }
 let recovering=false,backendNotice='';
 function play(on){if(on&&(recovering||world?.kind==='recovery-chart'))return;if(!on)unlock();clearHeld();clock.reset();clock.rate(low?3:+speed.value,performance.now());running=on;$('quickPause').dataset.hudPaused=String(!on);$('quickPause').textContent=on?'暂停':'继续';soundGate();toggle.textContent=on?'暂停':ms>=end?'重飞':'继续'}
 function draw(now){
  if(!intro.hidden||recovering||!render)return
  const step=running&&!document.hidden?clock.read(now,playingGame&&pilot ? .25 : Infinity):{travel:0,seconds:0}
  const asked=handoff.pending?.route===route&&handoff.pending?.stamp===Math.round(ms)
  if(asked)step.travel=step.seconds=0
  const simDt=pilot?Math.min(.25,step.seconds):step.seconds
  descent+=((low?1:0)-descent)*(1-Math.exp(-step.seconds*1.5))
  if(pilot){
   pilot.elapsed+=simDt*1000
   // The flight sight guides the glide. Alt observation and a passive reticle never take over an individual.
   if(assistId!==null&&assistId!==look.target)assistId=null
   const focus=assistId===null?null:flockView?.slots.find(o=>o.id===assistId&&o.visible&&Number.isFinite(o.screenX)&&Number.isFinite(o.screenY))
   const nearForest=world?.moveForest&&Number.isFinite(pilot.clearance)&&pilot.clearance<74,prior=nearForest?{lat:pilot.lat,lon:pilot.lon,altitude:pilot.altitude}:null
   pilotStep(pilot,steering,simDt,alpine,flockView?.role==='leader'?null:focus,driveAim,freelook(),demo&&habitat&&!playingGame&&view===screen&&(pilot.stopover||assistId===null&&!['member','leader'].includes(flockView?.role))?world?.restFlight:null)
   if(prior&&simDt>0){const turn=(steering.has('KeyD')||steering.has('ArrowRight')?1:0)-(steering.has('KeyA')||steering.has('ArrowLeft')?1:0),m=world.moveForest(prior,pilot,simDt,{publicFreeFlight:demo,turning:turn});if(m.avoid||m.contacts.length){recoverGround(pilot,null,m.pose.speed);pilot.lat=m.pose.lat;pilot.lon=m.pose.lon;pilot.altitude=m.pose.altitude;pilot.yaw=m.pose.yaw}}
   flockView=wild.step(pilot,simDt,look.target,world?.flockGround,world?.flockTimber)
   // Challenge time has its own simulated itinerary; free flight never edits the research/teaching clock.
   if(playingGame)ms=Math.min(end,ms+step.travel)
  }
  else ms=Math.min(end,ms+step.travel)
  if(touring&&!steady.matches){
   const camera=(valley?meadowShot:tourShot)((ms-start)/(end-start))
   if(alpine&&!valley){camera[0]*=.35;camera[1]=Math.max(-.19,camera[1]-.048)}
   rig.aim(...camera)
  }
  lastBearing=pilot?.yaw??route.at(ms)?.yaw??lastBearing
  look.step(lastBearing,rig)
  const moving=rig.step(cameraTime?Math.max(0,(now-cameraTime)/1000):0,steady.matches||!!drag||touring)
  cameraTime=now
  if(ms===end){play(false);lowFlight(false);scenery(false)}
  clean.hidden=ms===end
  tools.hidden=ms===end
  const jr=$('journeyReport');if(ms!==end)delete jr.dataset.closed;jr.hidden=ms!==end||playingGame||jr.dataset.closed==='1';if(ms===end&&!playingGame){$('journeyEnd').textContent=demo?'示意航线结束 · 非真实轨迹':'记录结束 · 未确认降落';$('journeyTotal').textContent=demo?'本段为示意/模拟航线，非 3104 真实轨迹回放；下方真实观测统计为六物种科研口径，与本段隔离。':'记录终点不代表已降落，定位点之间为推算。'}
  if(ms===end)dismissTools()
  const stamp=Math.round(ms),p=route.at(stamp)
  if(pilot&&p)Object.assign(p,pilot,{manual:true,sun:solar(playingGame?stamp:stamp+pilot.elapsed,pilot.lat,pilot.lon)})
  updateMap(p,stamp,now)
  // 全屏观景不重绘隐藏的高程图，恢复仪表或抵达终点时立即同步。
  const panel=!pilot&&!playingGame&&!box.classList.contains('view-only')
  if(panel)log(stamp)
  if(p){p.ms=stamp;p.effort=flightEffort(points,stamp);p.cameraHeight=flightProfile(points,stamp)}
  view.style.visibility=p?'visible':'hidden'
  if(!p){sound?.gate(false);score.gate(false)}
  if(p){
   if(pilot){if(!playingGame)p.ms+=pilot.elapsed;p.effort=pilot.effort;p.wildFlock=flockView}
   if(habitat&&!pilot)p.habitatCamera=true
   if(valley&&!pilot)p.meadowCamera=true
   p.weather=teachingWeather(p.lat,p.lon,p.ms,p.sun?.up,demo)
   // One locally uniform public challenge air mass, shared by all eight birds next tick.
   // With mixed cached modules fly still air on BOTH sides rather than separating the player.
   if(pilot&&playingGame)setChallengeAir(p.weather)
   if(demo&&view===screen)score.scene(p.sun?.up,!!pilot?['member','leader'].includes(flockView?.role):companions,((p.ms/3600000+p.lon/15)%24+24)%24)
   if(playingGame)game.paint(p,simDt,(ms-start)/(end-start),running)
   lighting.hidden=!(playingGame&&demo&&view===screen&&!localFile)
   p.lightStudy=lighting.hidden?0:lightMode
   const {pitch,side,range}=rig.camera
   p.descent=descent;p.escort=!!pilot||companions;p.side=side;p.range=range
   p.displayMode=quality.value;p.inspectFrame=album.requested||(!running&&!moving&&!drag)
   let cover;try{cover=render(p,step.seconds,0,pitch,step.seconds)}catch(e){if(world?.kind==='native-riisa'){void restoreWebGL(String(e));return}throw e}
   if(!pilot&&demo&&view===screen){
    // A cached older renderer exposes only the rounded eye and its known chase-arm offset.
    const h=p.renderEye?.birdHeightM??(Number(screen.dataset.eye)-p.renderEye?.eye?.up)
    handoff.height=Number.isFinite(h)?h:null
    handoff.route=route;handoff.stamp=stamp
   }
   if(sound&&audible&&now-lastAcousticTime>=80){sound.scene(p,cover,demo&&view===screen);lastAcousticTime=now;soundGate()}
   const relief=view===screen&&quality.value==='auto'&&screen.dataset.pixelRelief==='1'
   if(relief!==shownRelief){shownRelief=relief;$('passageExit').textContent=relief?'飞行菜单 · 低帧保护':'飞行菜单'}
   if(pilot&&flockView){
    const cw=screen.clientWidth,ch=screen.clientHeight
    look.see(flockView.slots,step.seconds,cw,ch)
    const aimed=flockView.slots.find(o=>o.id===look.target)
    const inSight=!!aimed?.visible&&Number.isFinite(aimed.screenX)&&Number.isFinite(aimed.screenY);
    if(assistId!==null)look.follow(aimed,step.seconds);
    else if(look.observe)look.observe(aimed,step.seconds);
    else if(!inSight&&look.target!==null)look.release(); // a previous cached sight has no passive observer
    if(assistId!==look.target)assistId=null
    const visible=inSight&&aimed.id===look.target;
    reticle.classList.toggle('tracking',visible)
    reticle.classList.toggle('following',visible&&assistId!==null)
    screen.dataset.flockRole=flockView.role
    screen.dataset.flockTarget=look.target??'';screen.dataset.followAssist=assistId??''
   }else{reticle.classList.remove('tracking','following');delete screen.dataset.flockRole;delete screen.dataset.flockTarget;delete screen.dataset.followAssist}
   if(scout&&pilot)scout.step(p,world?.studyClasses,simDt,demo&&view===screen,pitch,world?.flockGround)
   if(album.requested){
    const trip=scout,proof=trip?.photo()
    if(trip&&!trip.done&&(!proof||!help.hidden)){album.decline(trip.frameHint||'还未到观察点')}else{
    const kind=(p.sceneHabitat?"生成河谷 · 手飞模拟":pilot?"自由飞行模拟":demo?(alpine?'塔特拉教学模拟':'教学模拟'):'本地定位回放')+' · '+(view===screen?'三维示意':'航图估算')+' · 非实拍'
    // 只恢复观察模式；游戏进度与体力不可被照片倒带。
    album.record(view,pilot?p.ms:stamp,proof?'里萨寻径 · '+proof.label+' · 游戏留影（非实拍）':kind,playingGame||pilot?null:{side,pitch,range,low,descent,escort:companions},proof?()=>{if(trip===scout){trip.save(proof);redraw()}}:null)
    }
   }
   if(pilot){
    if(p.avoid||Number.isFinite(p.terrainSpeed))recoverGround(pilot,p.avoid?p.altitude:null,p.terrainSpeed)
    pilot.weather=p.weather;pilot.altitude=p.altitude;pilot.clearance=p.clearance;pilot.terrainPitchFloor=Number.isFinite(p.terrainPitchFloor)?p.terrainPitchFloor:null
    const relay=!playingGame&&!scout&&p.clearance>=35&&(flockView?.role==='leader'||flockView?.role==='member')?flockView.relay:null
    const team=relay?.phase==='exchange'?'同伴接领 · 保持侧后位':relay?.phase==='offered'?'领稳了 · 减速退到侧后':flockView?.role==='leader'?'领飞 · 自主转向':flockView?.role==='member'?(relay?.count?'已归队 · 换领 '+relay.count+' 次':relay?'已归队 · 加速可领飞':'已自然归队'):null
    if(!scout)readout.textContent=(pilot.edge?'地图边缘 · 请转向':Number.isFinite(p.terrainSpeed)?'前方陡坡 · 减速避地':p.avoid?'前方地势升高 · 避地':team?team:assistId!==null?'跟飞辅助 · F 或转向取消':look.target!=null?'已瞄准 · F 确认跟飞':'手飞模拟')+'　'+Math.round(p.clearance)+' 米净空　'+Math.round(pilot.speed)+' 米/秒'+(screen.dataset.wetlandBirds?' · 白颊黑雁过境（生境模拟）':'')
    if(scout){const guide=album.take.disabled&&album.take.textContent==='手记已满'&&!scout.done?'手记已满 · 到飞行菜单删除一张再留影':scout.guide(p),height='净空'+Math.round(p.clearance)+'米'
     if(scoutLine.parentNode!==readout)readout.replaceChildren(scoutLine,scoutHeight)
     const compact=guide.replace(' · M 看图','')
     if(scoutLine.textContent!==compact)scoutLine.textContent=compact
     if(scoutHeight.textContent!==height)scoutHeight.textContent=height
     const full=guide+' · '+height;if(readout.title!==full){readout.title=full;readout.setAttribute('aria-label',full)}
     screen.dataset.scout=String(scout.count)+(scout.done?'/complete':'');screen.dataset.shutterReady=scout.photo()?.id||''}
    if(playingGame)$('flockStats').append(' · 离地 '+Math.round(p.clearance)+' 米'+(p.sceneHabitat?' · '+cover:''))
    if(!pilot.stopover&&demo&&habitat&&world?.restFlight&&p.clearance<19&&Math.hypot((p.lon-24.986125)*58120,(p.lat-58.486291666667)*111195)<75&&!['member','leader'].includes(flockView?.role)){const hint=' · 南草地：按住减速停歇';if(scoutLine.parentNode===readout)scoutLine.textContent+=hint;else readout.textContent+=hint}
    if(pilot.stopover){const phase=pilot.stopover.phase;screen.dataset.stopover=phase;readout.textContent=(scout?.done?'寻径完成 · ':'')+({approach:'减速进近 · 持续刹车',flare:'展足拉平',rest:'草地停歇 · 爬升再起飞',launch:'展翼起飞'})[phase]+' · 公共生境模拟'}else delete screen.dataset.stopover
    screen.dataset.motion=[pilot.airspeed,pilot.vz,pilot.flightPitch,pilot.glideBlend].map(x=>Number(x??0).toFixed(3)).join(',')
    screen.dataset.flight=[p.lat,p.lon,p.yaw,p.altitude,pilot.speed,p.clearance].join(',')
   }else {delete screen.dataset.flight;delete screen.dataset.stopover;if(scout)scout.step(null,null,0,false,0)}
   if(view===screen)screen.dataset.camera=[side,pitch,range].map(v=>v.toFixed(3)).join(',')
   updateMini(p,now,stamp)
   if(panel){
    const label=ms===end?(demo?'模拟结束':'记录结束 · 未确认降落'):Math.abs(p.bank)>.35?'改变航向':p.effort>.32?'高度上升':p.effort<-.32?'高度下降':cover==='水面'?'经过水面':p.sun.up<-.1?'夜航':p.sun.up<0?'曙暮光':'日照'
    status.textContent=(companions?screen.dataset.wind+" · ":"")+label+'　/　'+cover+'　·　'+(demo?'模拟':p.observed?'实测点':'球面估算')+(demo&&view===screen&&screen.dataset.wetlandBirds?' · 白颊黑雁过境（生境模拟）':'')
    $('passageDistance').textContent=p.km.toFixed(1)+' / '+route.km.toFixed(1)+' km　'+(p.speed==null?'':p.speed.toFixed(1)+' km/h 段均地速')
   }
  }else{updateMini(null,now,stamp);if(album.requested)album.record(null);status.textContent='缺少记录 · 不补画航迹';$('passageDistance').textContent=''}
  const encounter=notes.findLast(n=>n.ms<=ms)
  $('passageNote').textContent=p&&encounter&&ms-encounter.ms<1500000?new Date(encounter.ms).toISOString().slice(11,16)+' UTC · '+encounter.note:''
  slider.value=ms-start
  $('passageTime').textContent=new Date(ms).toISOString().slice(5,19).replace('T',' ')+' UTC'
  if(backendNotice){status.textContent=backendNotice;backendNotice=''}
  if(asked){
   handoff.pending=null
   if(handoff.route===route&&handoff.stamp===stamp){takeControl(true,true);if(pilot)return}
  }
  if(running||moving)frame=requestAnimationFrame(draw)
 }
 function redraw(){cancelAnimationFrame(frame);frame=requestAnimationFrame(draw)}
 toggle.onclick=()=>{if(ms===end){lowFlight(false);descent=0;ms=start}play(!running);redraw()}
 slider.oninput=()=>{play(false);ms=start+Number(slider.value);redraw()}
 // A ready public survey repaints a paused view once, without resuming flight.
 let deferredSurvey=false
 function surveyPaint(){if(!render||view!==screen||!box.open||running)return
  if(document.hidden){deferredSurvey=true;return}redraw()
 }
 screen.addEventListener('tidal-survey-ready',surveyPaint)
 screen.addEventListener('tidal-wildlife-ready',surveyPaint)
 document.addEventListener('visibilitychange',()=>{clock.reset();cameraTime=0;soundGate();if(!document.hidden&&deferredSurvey){deferredSurvey=false;surveyPaint()}})
 window.addEventListener('resize',()=>{if(render&&box.open)redraw()})
 const escort=$('escortMode')
 let companions=false
 function formation(on){
  companions=on
  escort.setAttribute('aria-pressed',String(on))
  escort.textContent=on?'切回单飞':'模拟雁阵'
  $('passageID').textContent=playingGame&&view===screen?(mountainFlight?'雁阵挑战 · 生成河谷':'雁阵挑战 · 原地形模拟'):habitat?'里萨湿地 · 教学模拟':alpine?'塔特拉山 · 模拟航线':(demo?'教学模拟 · 非实测':'白额雁　/　3104')+(view!==screen?' · 航图':on?' · 雁阵与风为模拟':'')
 }
 escort.onclick=()=>{formation(!companions);view.focus();redraw()}
 const shot=$('passageShot')
 const shots=[[0,-.09,1],[1.26,-.135,.76],[-1.26,-.135,.76],[0,-.21,.68]]
 const titles=['第三人称','右侧','左侧','近景']
 // 操作雁阵时别用 72° 广侧机位：保留前路和编队在屏内。
 const chaseShots=[shots[0],[.57,-.15,.82],[-.57,-.15,.82]]
 const chaseTitles=['第三人称','右后伴飞','左后伴飞']
 const helpShot=document.createElement('button')
 helpShot.type='button';helpShot.textContent='切换镜头'
 helpShot.onclick=()=>{setHelp(false);shot.click()}
 $('resetView').before(helpShot)
 const hints=document.createElement('p');hints.textContent='B 声音 · N 切原配乐，Shift+N 自动 · P 留影 · C/V 镜头 · R 正后方 · ＋/− 推拉镜头 · 按住 Alt＋鼠标／方向键 独立环顾 · F 或触屏轻点中央准星 确认/取消跟飞 · [ ] 回放倍速。M 开关大航图（继续飞行）；X 进入／退出地图操作。仅操作地图时方向键平移、＋/−缩放、Home 跟随；触屏点「操作地图」才可拖动或双指缩放。Space 爬升、Shift 下降；松键滑翔，低头俯冲。K 暂停，Esc 菜单/返回；? 或 F1 帮助。'
 help.prepend(hints)

 shot.onclick=()=>{
  look.clear();assistId=null;driveAim=null;touring=false
  const active=playingGame||pilot?chaseShots:shots
  preset=(preset+1)%active.length
  rig.aim(...active[preset]);shot.textContent=(active===chaseShots?chaseTitles:titles)[preset]
  cameraTime=performance.now();view.focus();redraw()
 }
 function custom(){
  touring=false
  preset=-1;shot.textContent='复位'
  cameraTime=performance.now()
  if(!running)redraw()
 }
 let wasDrag=false,wasTouch=false,wasLocked=false,releasedAt=-Infinity,releasingUI=false,captureAt=-Infinity
 function capture(){captureAt=performance.now();if(!intro.hidden||!help.hidden||chartInteraction||view!==screen||!matchMedia('(pointer:fine)').matches)return;try{screen.requestPointerLock?.()?.catch?.(()=>{})}catch{}}
 function unlock(){if(document.pointerLockElement===screen){releasingUI=true;document.exitPointerLock?.()}}
 document.addEventListener('pointerlockchange',()=>{
  const locked=document.pointerLockElement===screen
  if(wasLocked&&!locked){releasedAt=performance.now();clearHeld();if(!releasingUI&&!document.hidden&&intro.hidden&&help.hidden&&map.hidden)leave()}
  releasingUI=false
  wasLocked=locked;drag=null
 })
 screen.onclick=e=>{
  autoSound(e);if(!intro.hidden||!help.hidden||chartInteraction||view!==screen||e.detail!==1||wasDrag||wasTouch||e.pointerType==='touch'||wasLocked||!matchMedia('(pointer:fine)').matches)return
  // Unlocked drag works where keyboard-/click-requested pointer capture is unavailable.
  capture()
 }
 function moveSight(dx,dy){
  if(!dx&&!dy)return
  look.turn(dx,dy,rig.camera,lastBearing,screen.clientWidth,screen.clientHeight)
  if(pilot&&!freelook()){driveAim={heading:look.az,pitch:look.pitch};if(assistId!==null&&Math.hypot(dx,dy)>4){assistId=null;look.release()}}
  custom()
 }
 function toggleFollow(){
  if(!pilot||view!==screen)return
  if(assistId!==null){assistId=null;look.release()}
  else if(flockView)assistId=look.confirm(flockView.slots,rig.camera,lastBearing,screen.clientWidth,screen.clientHeight)
  redraw()
 }
 const padDown=()=>[...pads.values()].some(p=>p.ids.size)
 const tapAllowed=()=>pilot&&view===screen&&intro.hidden&&help.hidden&&ms!==end&&!padDown()
 screen.onpointerdown=e=>{
  // The first contact on the canvas owns the view, even when a pad finger is primary.
  if(drag||e.button!==0||document.pointerLockElement===screen)return
  const tapAim=tapAllowed()&&reticleTouchStart(e,screen.getBoundingClientRect())
  screen.focus();drag={id:e.pointerId,x:e.clientX,y:e.clientY,startX:e.clientX,startY:e.clientY,pressAt:e.timeStamp,tapAim:!!tapAim};wasDrag=false;wasTouch=e.pointerType==='touch'
  screen.setPointerCapture(e.pointerId)
 }
 screen.onpointerup=screen.onpointercancel=screen.onlostpointercapture=e=>{
  if(drag?.id!==e.pointerId)return
  const tap=!wasDrag&&tapAllowed()&&reticleTouchEnd(e,drag);drag=null
  if(tap){e.preventDefault();toggleFollow()}
 }
 screen.onpointermove=e=>{
  if(!intro.hidden||!help.hidden)return
  // A cursor warped to the centre on entry may report its entire previous screen offset as movement.
  if(document.pointerLockElement===screen){if(e.pointerType!=='mouse')return;if(performance.now()-captureAt<150&&(Math.abs(e.movementX)>screen.clientWidth*.1||Math.abs(e.movementY)>screen.clientHeight*.1))return;moveSight(e.movementX,e.movementY);return}
  if(drag?.id!==e.pointerId)return
  const x=e.clientX,y=e.clientY
  if(Math.hypot(x-drag.startX,y-drag.startY)>4){
   wasDrag=true;drag.tapAim=false;
   if(assistId!==null&&!freelook()){assistId=null;look.release()}
  }
  // Hold the tiny displacement only inside a potential touch tap. A real
  // drag receives its complete accumulated movement, including the first pixels.
  if(drag.tapAim&&!wasDrag)return
  moveSight(x-drag.x,y-drag.y);drag.x=x;drag.y=y
  // An unlocked pointer is a UI cursor. Moving it to a button never tilts the horizon.
 }
 screen.onwheel=e=>{
  e.preventDefault();const f=Math.exp(Math.sign(e.deltaY)*.1)
  look.zoom(f);rig.zoom(f);custom()
 }
 box.onkeydown=e=>{
  e.stopPropagation()
  if(recovering||!intro.hidden||!render||e.ctrlKey||e.metaKey||e.isComposing)return
  const key=e.code,act=fn=>{e.preventDefault();fn()}
  if(key==='Escape'&&(!help.hidden||!map.hidden)){act(()=>{if(!help.hidden)setHelp(false);else{setMap(false,true);view.focus()}});return}
  if(e.target.matches('input,select,textarea,[contenteditable=true]'))return
  if(help.hidden&&(key==='AltLeft'||key==='AltRight')&&pilot){act(()=>{if(!freelook()){priorAim=driveAim;freeAz=lastBearing+rig.camera.side;freePitch=rig.camera.pitch}held.add(key)});return}
  if((key==='Slash'||key==='F1')&&!e.repeat){act(()=>$('helpKey').click());return}
  if(!help.hidden)return
  if(key==='KeyM'&&!e.repeat&&ms!==end){act(()=>$('mapKey').click());return}
  if(key==='KeyX'&&!e.repeat&&!map.hidden){act(()=>changeChartInput(!chartInteraction,true));return}
  // An explicitly focused chart owns its own arrow/+/-/Home events.
  // A visible map never owns the player's flight, reticle or camera.
  if((key==='Enter'||key==='NumpadEnter')&&view===screen&&e.target===screen&&!e.repeat){act(()=>{autoSound(e);capture()});return}
  const walking=['Space','ShiftLeft','ShiftRight','KeyW','KeyS','KeyA','KeyD','KeyQ','KeyE','ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(key)
  if(e.altKey&&key.startsWith('Arrow')&&view===screen){act(()=>moveSight((key==='ArrowRight'?1:key==='ArrowLeft'?-1:0)*screen.clientWidth*.027,(key==='ArrowDown'?1:key==='ArrowUp'?-1:0)*screen.clientHeight*.036));return}
  if(e.altKey&&!walking&&!(key==='KeyP'&&pilot&&freelook()&&view===screen))return
  if(e.repeat){if(pilot&&walking)e.preventDefault();return}
  if(key==='KeyB'&&!air.hidden){act(()=>air.click());return}
  if(key==='KeyN'&&!air.hidden){act(()=>{if(e.shiftKey){unhold('ShiftLeft');unhold('ShiftRight');score.reset()}else score.next();if(!audible)air.click()});return}
  if(key==='KeyP'&&!tools.hidden){act(()=>album.take.click());return}
  if(key==='Space'&&e.target!==view&&e.target.closest('button,a,[role=button]'))return
  // A live public 3D lesson accepts the same first flight key as an active challenge.
  // K remains pause; Space retains playback semantics for charts, archives and stopped playback.
  const firstFlight=demo&&view===screen&&e.target===screen&&running&&!manual.hidden&&ms<end
  if(key==='KeyK'||(key==='Space'&&!pilot&&!firstFlight)){if(e.target!==view&&e.target.closest('button,a,[role=button]'))return;act(()=>toggle.click());return}
  if(key==='KeyG'&&!manual.hidden&&ms!==end){act(()=>manual.click());return}
  if((pilot||!manual.hidden)&&ms!==end&&walking){act(()=>{autoSound(e);if(!pilot&&!handoff.pending)takeControl(true);if(pilot||handoff.pending){assistId=null;look.release();if(['KeyA','KeyD','ArrowLeft','ArrowRight'].includes(key)){
    // A yaw key cancels mouse steering, not a bird-relative shoulder shot selected with C.
    driveAim=null;if(look.manual)rig.aim(0,rig.camera.pitch,rig.camera.range);look.clear()
   }held.add(key)}});return}
  if(key==='KeyF'&&view===screen){act(()=>{
   if(!pilot){escort.click();return}
   toggleFollow()
  });return}
  if(key==='KeyL'&&!lowKey.hidden&&ms!==end){act(()=>lowKey.click());return}
  if(key==='KeyR'&&view===screen){act(()=>$('resetView').click());return}
  if((key==='KeyC'||key==='KeyV')&&view===screen&&ms!==end){act(()=>shot.click());return}
  if(['Equal','Minus','NumpadAdd','NumpadSubtract'].includes(key)&&view===screen){act(()=>{const f=key==='Equal'||key==='NumpadAdd'?.9:1/.9;look.zoom(f);rig.zoom(f);custom()});return}
  if(key==='KeyH'&&!clean.hidden){act(()=>clean.click());return}
  if((key==='BracketLeft'||key==='BracketRight')&&!pilot&&!speed.disabled){act(()=>{speed.selectedIndex=Math.max(0,Math.min(speed.length-1,speed.selectedIndex+(key==='BracketLeft'?-1:1)));speed.onchange()});return}
 }
 function choose(mode,file){
  if(loading||recovering)return
  reticle.hidden=false;score.gate(false);score.reset();assistId=null
  sound?.gate(false);lastAcousticTime=-Infinity
  unlock()
  scoutWanted=mode==='riisa-scout'&&!file&&!localFile;scout=null;box.classList.remove('scouting');delete screen.dataset.scout;delete screen.dataset.shutterReady
  habitat=scoutWanted?'riisa-clear':!file&&['riisa-clear','riisa-shower'].includes(mode)?mode:null
  valley=mode==='meadow'&&!file
  const nextAlpine=mode==='mountain'||valley
  const nextGame=mode==='game'
  const mapOnly=!nextAlpine&&!nextGame&&$('mapOnly').checked
  if((world?.kind==='native-riisa'&&(!habitat||file||mapOnly))||(world&&demo!==!file)||(mountainFlight&&playingGame!==nextGame)||nextAlpine!==alpine||view!==screen||mapOnly){
   const native=world?.kind==='native-riisa';world?.dispose?.();world=null;if(native)replaceDrawingSurface();view=screen
  }
  $('mapAttribution').hidden=true;album.newTrip();render=null;takeControl(false);record=null
  game.hide();box.classList.remove('piloting','menu-open','view-only')
  intro.hidden=true;screen.hidden=$('mapCanvas').hidden=true
  $('journeyReport').hidden=true;$('passageControls').hidden=true
  air.hidden=escort.hidden=clean.hidden=true
  clean.textContent='观景';clean.setAttribute('aria-pressed','false')
  rig.aim(0,-.09,1);rig.step(0,true);shot.textContent='第三人称';preset=0
  lowFlight(false);descent=0
  playingGame=nextGame;alpine=nextAlpine;touring=alpine||mode==='tour'
  speed.value=habitat||valley?'1':alpine?'60':playingGame||touring?'440':'180'
  $('mapOnly').checked=mapOnly
  launch(file)
 }
 $('tatraStart').onclick=()=>choose('mountain')
 if(!localFile){
  const valleyRun=document.createElement('button')
  valleyRun.id='meadowStart';valleyRun.textContent='雪山草甸 · 75 秒'
  valleyRun.disabled=!meadowReady
  if(!meadowReady)valleyRun.title='本页仍使用旧版航线，刷新后可进入雪山草甸。'
  valleyRun.onclick=()=>choose('meadow')
  $('tatraStart').after(' ',valleyRun)
 }
 if(!localFile){
  const lesson=document.createElement('div'),title=document.createElement('small');title.textContent='里萨湿地 · 同一条路线的两种天气：';lesson.append(title)
  for(const [key,desc] of [['riisa-clear','晴朗'],['riisa-shower','横风过雨']]){
   const button=document.createElement('button');button.type='button';button.textContent=desc+' · 75 秒';button.dataset.habitat=key;button.onclick=()=>choose(key);lesson.append(button)
  }
  if((!['file:','data:','blob:'].includes(location.protocol)||globalThis.maps?.riisaGround)){
   const b=document.createElement('button');b.type='button';b.id='riisaScout';b.textContent='里萨寻径 · 低飞采风';b.onclick=()=>choose('riisa-scout');lesson.prepend(b,' ')
  }
  lesson.style.margin='8px 0';flightMenu.querySelector('small').after(lesson)
 }
 $('gameStart').onclick=()=>choose('game')
 $('flockPause').onclick=()=>{
  if(ms===end)return
  play(!running);view.focus();redraw()
 }
 $('flockAgain').onclick=()=>{
  takeControl(false);lowFlight(false);descent=0;game.reset();ms=start;takeControl(true);play(true);view.focus();redraw()
 }
 const input=$('passageFile')
 input.onchange=()=>{if(input.files[0])choose('track',input.files[0])}
 $('tourStart').onclick=()=>choose('tour',localFile)
 $('passageDemo').onclick=()=>choose('demo',localFile)
 if(localFile){
  $('gameStart').hidden=$('tatraStart').hidden=true
  $('passageLocal').hidden=true
  $('passageDemo').textContent='跟随 3104 启程'

  $('passageIntro').querySelector('small').textContent='个人离线版 · 内含原始定位，请勿公开转发'
  $('passageIntro').querySelector('p').textContent='从暮色追到清晨。沿着真实定位飞过 860 公里。定位之间为推算，终点不代表已降落。'
 }
 box.showModal()
 const query=new URLSearchParams(location.search);
 const scene=query.get('habitat')
 choose(localFile?'tour':query.get('route')==='3104'?'demo':scene==='meadow'?(meadowReady?'meadow':'game'):scene==='tatra'?'mountain':
  scene==='riisa-scout'?'riisa-scout':scene==='riisa'?(query.get('sky')==='shower'?'riisa-shower':'riisa-clear'):'game',localFile)
 function replaceDrawingSurface(){
  const prev=screen,next=prev.cloneNode(false)
  for(const k of Object.keys(next.dataset))delete next.dataset[k]
  for(const k of ['onclick','ondblclick','onpointerdown','onpointerup','onpointercancel','onlostpointercapture','onpointermove','onwheel'])next[k]=prev[k]
  next.addEventListener('tidal-survey-ready',surveyPaint);next.addEventListener('tidal-wildlife-ready',surveyPaint)
  prev.replaceWith(next);screen=next;if(view===prev)view=next;firstGL=undefined;drag=null
 }
 async function openWebGL(cpu=null){
  const gl=firstGL===undefined?screen.getContext('webgl2',{alpha:true,antialias:false}):firstGL;firstGL=undefined
  if(!gl||gl.isContextLost())throw Error('WebGL2 不可用')
  const {makeWorld}=await import('./passage-world.js')
  const w=await makeWorld(screen,alpine,demo,playingGame,cpu,mountainFlight);screen.dataset.renderer='webgl2';return w
 }
 async function restoreWebGL(reason){
  if(recovering||world?.kind!=='native-riisa')return
  const resume=running,hadFocus=document.activeElement===screen
  play(false);recovering=true;nativeLesson=false;cancelAnimationFrame(frame);unlock()
  status.textContent='正在用普通三维恢复同一次飞行…';screen.dataset.recovering='true'
  const cpu=world.handoffCPU?.();world.dispose();world=null;render=null;replaceDrawingSurface()
  try{world=await openWebGL(cpu);render=world.render;screen.hidden=false;screen.dataset.recoveryReason=reason;
   backendNotice='已切换至普通三维；保留原航线、时间、飞行状态与镜头。';recovering=false;play(resume);if(hadFocus)view.focus();redraw()
  }catch(e){
   try{
    // The session still owns its last geographic pose. Do not run hand-flight without a collision surface.
    const chart=$('mapCanvas');world=await mapView(chart,points,route,demo&&!localFile,cpu?.regional);world.kind='recovery-chart'
    view=chart;screen.hidden=true;view.hidden=false;render=world.render;recovering=false;play(false)
    for(const el of [manual,air,escort,shot,lowKey])el.hidden=true
    reticle.hidden=true;backendNotice='三维设备暂不可用；已在航图保留当前位置与时间，手飞已暂停。'
    $('passageID').textContent='里萨教学 · 航图 · 已保留飞行';redraw();view.focus()
   }catch(error){recovering=false;play(false);status.textContent='三维和航图均暂不可用。飞行已暂停，位置和时间仍保留。';box.classList.add('menu-open');intro.hidden=false;$('continueFlight').hidden=true;$('flightError').textContent=status.textContent}
  }
 }
 async function launch(file){
  if(loading||recovering)return
  dismissTools()
  $('flightError').textContent=''
  input.value='';loading=true;input.disabled=true;$('passageDemo').disabled=true
  try{
   status.textContent='正在本机核验定位…'
   demo=!file
   record=demo?null:await readPassage(file,parseTrack)
   if(scoutWanted){if($('mapOnly').checked)throw Error('寻径需要三维手飞。取消轻量航图模式后重试。')
    try{const mod=await import('./habitat-scout.mjs');if(!album.photoReceipt)throw Error();scout=mod.habitatScout()}catch{throw Error('寻径组件未载入。请刷新后重试，或选原来的教学航线。')}
   }
   const arr=habitat?riisaLesson(habitat==='riisa-shower'):valley?meadowRoute():alpine?tatraRoute():demo?teachingRoute():record.arr
   points=arr
   $('passageID').textContent=demo?'教学模拟 · 非实测':'白额雁　/　3104'
   status.textContent='正在加载沿途地形…'
   route=passage(arr,greatCircle,GAP)
   start=ms=+arr[0].time;end=+arr.at(-1).time;slider.max=end-start
   if(!world&&!$('mapOnly').checked){
    try{
     // Reuse the initial real context. Offline entry and retries probe here; 2D never imports the renderer.
     if(nativeLesson&&habitat&&demo&&!localFile){
       // Decide before locking a context; actual errors fall back only after the first device is retired.
       try{const {nativeGameWorld}=await import('./geo-game-world.mjs');world=await nativeGameWorld(screen,{lost:why=>void restoreWebGL(why)})}
       catch(error){nativeLesson=false;replaceDrawingSurface();console.warn('实地WebGPU不可用，使用普通三维',String(error))}
     }
     if(!world)world=await openWebGL()
    }catch(error){console.warn('三维不可用，切换航图',error.message)}
   }
   if(scoutWanted&&!world)throw Error('当前没有可用的三维画面。可选轻量航图浏览，但不记录寻径进度。')
   if(playingGame&&!world)playingGame=false
   if(alpine&&!world){
    alpine=touring=false
    playingGame=false
    throw Error('此模式需要三维加速。可选轻量航图体验模拟航线。')
   }
   if(!world){
    view=$('mapCanvas')
    world=await mapView(view,points,route,demo&&!localFile)
   }
   if(view!==screen){
    $('passageID').textContent+=' · 航图'
    $('passageCredits').textContent='航图模式 · 线条为定位之间的估算路径 · ESA WorldCover 2021 © ESA'
   }
   if(playingGame){
    game.reset();box.classList.add('piloting')

   }
   manual.hidden=!demo||view!==screen||playingGame||!!scout
   lowKey.hidden=!demo||alpine||view!==screen
   air.hidden=!demo||view!==screen
   if(air.hidden){audible=false;air.textContent='声音关 · B';air.setAttribute('aria-pressed','false');soundGate()}
   escort.hidden=shot.hidden=view!==screen
   formation(demo&&view===screen&&!valley)
   if(alpine){

    if(valley)$('passageID').textContent='雪山草甸 · 塔特拉山 · 模拟'
    $('passageCredits').textContent='AWS Terrain Tiles / Mapzen · ESA WorldCover 2021 地类参考；植被、雪况与航线为模拟'
   }else if(view===screen)$('passageCredits').textContent=credits
   if(playingGame){
    $('passageID').textContent=mountainFlight?'雁阵挑战 · 生成河谷':'雁阵挑战 · 原地形模拟'
    if(mountainFlight)$('passageCredits').textContent='三维河道、河岸和林地为生成地貌，非当地实景。M 航图显示该坐标的原地理底图。'
   }
   if(habitat){$('passageID').textContent='里萨湿地 · 75秒公开教学 · 非实测';$('passageCredits').textContent='Soomaa · RMK Riisa / ESA WorldCover 2021 · 公开教学，非2014年实测。草地、湿地和水面按当前位置读取；鸟群和天气为模拟'}
   if(touring&&view===screen){
    shot.textContent=steady.matches?'第三人称':'自动跟飞'
    scenery(true)
   }
   if(scout){box.classList.add('scouting');$('passageID').textContent='里萨寻径 · 生境采风';$('passageCredits').textContent='低飞穿过草地和湿地，各按 P 留一张游戏照片，再飞回南侧草地。M 看目标，K 暂停。ESA WorldCover 2021，不是历史观察记录。'}
   render=world.render;notes=fieldNotes(route,start,end,world.coverAt)
   log=voyageLog(arr,route,notes,demo)
   $('passageIntro').hidden=true;$('passageControls').hidden=false;clean.hidden=false
   screen.hidden=view!==screen;view.hidden=false;if(playingGame)takeControl(true);play(ms<end);view.focus();if(scout)takeControl(true);redraw()
  }catch(error){
   game.hide();box.classList.remove('piloting');screen.hidden=true
   intro.hidden=false;$('continueFlight').hidden=true
   $('flightError').textContent=error.message;box.classList.add('menu-open')
  }
  finally{loading=false;input.disabled=false;$('passageDemo').disabled=false}
 }
}
