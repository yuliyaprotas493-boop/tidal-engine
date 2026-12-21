import {WindowGrid} from './stream.js';
import init,{open_atlas} from './tidal_atlas.js';
const el=id=>document.getElementById(id), canvas=el('view'), status=el('status');
let lite=new URLSearchParams(location.search).get('q')==='low'||(!location.search&&innerWidth<750);
function qualityLabel(){
 el('quality').href=lite?'?q=high':'?q=low';
el('quality').textContent=lite?'切换精细画质':'切换节能画质';
}
qualityLabel();
function size(){
 const ratio=Math.min((lite?960:2560)/innerWidth,(lite?600:1440)/innerHeight,devicePixelRatio);
 canvas.width=Math.round(innerWidth*ratio);canvas.height=Math.round(innerHeight*ratio);
}
size();
let resize;

let targetHeight=1340;
const initial=[5900,3100,1200,-1.18,-.20];
let x,z,h,yaw,pitch,day=16.5,cycle=false,auto=false,elapsed=0,dirty=true;
const keys=new Set(),touch=new Map(),clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
function play(on){
 auto=on;el('fly').textContent=on?'暂停巡航':'开始巡航';el('fly').ariaPressed=String(on);dirty=true;
}
function pose(values){play(false);[x,z,h,yaw,pitch]=values;targetHeight=h;}
pose(initial);
el('reset').onclick=()=>{pose(initial);elapsed=0;setHour(16.5)};
el('wide').onclick=()=>pose([-10600,-5100,6050,-.53,-.73]);
el('cross').onclick=()=>{pose([-10800,-15300,2400,0,-.34]);play(true)};
el('low').onclick=()=>pose([3020,3810,320,-.45,-.23]);
el('fly').onclick=()=>play(!auto);
function lapse(on){cycle=on;el('cycle').ariaPressed=String(on);el('cycle').textContent=on?'暂停':'延时';dirty=true}
function setHour(value){day=value;lapse(false)}
el('hour').oninput=e=>setHour(+e.target.value);
el('cycle').onclick=()=>lapse(!cycle);
el('cloud').onclick=()=>pose([5900,3100,2300,-1.18,-.16]);
el('dusk').onclick=()=>setHour(18.75);
el('sun').onclick=()=>setHour(12);
onkeydown=e=>{
 if(e.code==='Space' && e.target!==el('fly')){e.preventDefault();if(!e.repeat)play(!auto)}
 if(['KeyW','KeyS','KeyA','KeyD'].includes(e.code)){play(false);keys.add(e.code)}
};
onkeyup=e=>keys.delete(e.code);
onblur=()=>{keys.clear();touch.clear()};
function altitude(f){targetHeight=clamp(targetHeight*f,300,9000);dirty=true}
canvas.onwheel=e=>{e.preventDefault();altitude(Math.exp(e.deltaY*.0013))};
canvas.onpointerdown=e=>{canvas.setPointerCapture(e.pointerId);touch.set(e.pointerId,e)};
canvas.onpointerup=canvas.onpointercancel=canvas.onlostpointercapture=e=>touch.delete(e.pointerId);
canvas.onpointermove=e=>{
 const prev=touch.get(e.pointerId);if(!prev)return;
 if(touch.size===2){
  const other=[...touch.values()].find(p=>p.pointerId!==e.pointerId);
  const span=p=>Math.max(1,Math.hypot(p.clientX-other.clientX,p.clientY-other.clientY));
  altitude(span(prev)/span(e));
 }else{
  yaw+=(e.clientX-prev.clientX)*.004;
  pitch=clamp(pitch-(e.clientY-prev.clientY)*.003,-1.55,.24);
 }
 touch.set(e.pointerId,e);dirty=true;
};
function decodeB64(text){
 const b=atob(text.replace(/\s/g,''));
 const a=new Uint8Array(b.length);
 for(let i=0;i<b.length;i++)a[i]=b.charCodeAt(i);
 return a;
}
async function loadMap(name){
 const r=await fetch('maps/'+name+'.bin.gz.b64');
 if(!r.ok)throw Error('静态光照图加载失败 '+name);
 const bytes=decodeB64(await r.text());
 const buf=await new Response(new Response(bytes).body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
 return new Uint8Array(buf);
}
async function loadWasm(){
 const r=await fetch('tidal_atlas_bg.wasm.b64');
 if(r.ok)return init(decodeB64(await r.text()));
 const bin=await fetch('tidal_atlas_bg.wasm');
 if(!bin.ok)throw Error('WASM 加载失败');
 return init(await bin.arrayBuffer());
}
async function run(){
 if(!navigator.gpu)throw Error('请使用支持 WebGPU 的浏览器，通过本机启动脚本打开。');
 status.hidden=false;status.textContent='正在加载物理光照、八面体林冠与北欧 PBR 地表…';
 const [meta,,horizonMap,lightMap,bounceMap,impAlb,impNrm,gndAlb,gndNrm]=await Promise.all([
  fetch('source.json').then(r=>r.json()),
  loadWasm(),
  loadMap('horizon'),
  loadMap('light'),
  loadMap('bounce'),
  loadMap('impostor_albedo'),
  loadMap('impostor_normal'),
  loadMap('ground_albedo'),
  loadMap('ground_normal'),
 ]);
 const saved=location.hash.slice(1).split(',').map(Number);
 if([6,7].includes(saved.length)&&saved.every(Number.isFinite)&&Math.abs(saved[0])<=28500&&Math.abs(saved[1])<=28500&&Math.abs(saved[3])<1e5){
  pose(saved);altitude(1);h=targetHeight;pitch=clamp(pitch,-1.55,.24);day=clamp(saved[5],0,24);elapsed=clamp(saved[6]||0,0,1e6);
 }
 const atlas=await open_atlas(canvas,lite,horizonMap,lightMap,bounceMap,impAlb,impNrm,gndAlb,gndNrm);
 const grid=new WindowGrid(atlas,meta);
 const bounce=el('bounce');
 bounce.onclick=()=>{
  const on=bounce.getAttribute('aria-pressed')!=='true';
  atlas.bounce(on);
  bounce.setAttribute('aria-pressed',String(on));
  dirty=true;
 };
 addEventListener('keydown',e=>{
  if(e.code==='KeyG'&&!e.repeat&&!e.ctrlKey&&!e.metaKey&&!e.altKey)bounce.click();
 });
 el('quality').onclick=e=>{
  if(e.ctrlKey||e.metaKey||e.shiftKey||e.altKey)return;
  e.preventDefault();
  const url=el('quality').href;
  lite=!lite;
  atlas.quality(lite);
  clearTimeout(resize);
  size();atlas.resize(canvas.width,canvas.height);
  history.replaceState(null,'',url);
  qualityLabel();
  el('quality').hash=location.hash;
  dirty=true;
 };
 addEventListener('resize',()=>{
  clearTimeout(resize);
  resize=setTimeout(()=>{size();atlas.resize(canvas.width,canvas.height);dirty=true},150);
 });
 const [lat,lon]=meta.center, cos=Math.cos(lat*Math.PI/180);
 let last=0,waiting=false,settle=8;
 function frame(now){
  const dt=last?Math.min(.15,(now-last)/1000):0;
  if(!dirty&&!cycle&&!auto&&!keys.size&&settle<=0||!dirty&&settle<=0&&dt<(lite?1/25:1/60)){requestAnimationFrame(frame);return}
  last=now;
  const zooming=Math.abs(targetHeight-h)>.5;
  h=zooming?h+(targetHeight-h)*(1-Math.exp(-dt*6)):targetHeight;
  const speed=waiting?0:clamp(h*.28,140,840)*dt;
  const forward=auto?1:Number(keys.has('KeyW'))-Number(keys.has('KeyS')),right=Number(keys.has('KeyD'))-Number(keys.has('KeyA'));
  if((auto||cycle)&&!waiting)elapsed+=dt;
  if(cycle&&!waiting)day=(day+dt*.5)%24;
  el('hour').value=day;
  const minutes=Math.round(day*60)%1440;
  el('time').textContent=[Math.floor(minutes/60),minutes%60].map(v=>String(v).padStart(2,'0')).join(':');
  x+=speed*(Math.sin(yaw)*forward+Math.cos(yaw)*right);
  z+=speed*(-Math.cos(yaw)*forward+Math.sin(yaw)*right);
  if(Math.max(Math.abs(x),Math.abs(z))>28500){play(false);x=clamp(x,-28500,28500);z=clamp(z,-28500,28500)}
  try{
    waiting=!grid.update(x,z);
    if(waiting){dirty=true;status.hidden=false;status.textContent='正在校验相邻地形…';requestAnimationFrame(frame);return}
  }catch(e){
    play(false);keys.clear();waiting=false;
    status.hidden=false;status.textContent=String(e)+' · 点此重试';
    status.onclick=()=>{status.onclick=null;requestAnimationFrame(frame)};
    return;
  }
  const origin=grid.center;
  canvas.dataset.window=[origin.x,origin.z,grid.moves,grid.uploads,grid.peak].join(',');
  el('quality').hash=[x,z,h,yaw,pitch,day,elapsed].join(',');
  const north=Math.atan(Math.sinh(Math.asinh(Math.tan(lat*Math.PI/180))-z/(6378137*cos)))*180/Math.PI;
  el('coord').innerHTML=north.toFixed(4)+'° N　'+(lon+x/(111319.49*cos)).toFixed(4)+'° E<br>海拔 '+Math.round(h)+' m　航向 '+String((Math.round(yaw*180/Math.PI)%360+360)%360).padStart(3,'0')+'°';
  try{dirty=!atlas.draw(x-origin.x*grid.step,z-origin.z*grid.step,h,yaw,pitch,elapsed,day,origin.x,origin.z)}
  catch(e){status.hidden=false;status.textContent=String(e);console.error(e);return}
  if(!dirty){status.hidden=true;canvas.dataset.ready='1';canvas.dataset.frames=String(Number(canvas.dataset.frames||0)+1)}
  if(dirty||zooming||cycle||auto||keys.size){settle=lite?0:8}else if(settle>0){settle--}
  dirty=dirty||zooming;
  canvas.dataset.zooming=String(zooming);
  requestAnimationFrame(frame);
 }
 requestAnimationFrame(frame);
}
run().catch(e=>{status.textContent=String(e);console.error(e)});
