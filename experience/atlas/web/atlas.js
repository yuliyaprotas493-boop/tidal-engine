import {WindowGrid,decodeB64} from './stream.js';
import init,{open_atlas} from './tidal_atlas.js';
const el=id=>document.getElementById(id), canvas=el('view'), status=el('status');
const qParam=new URLSearchParams(location.search).get('q');
let lite=qParam==='low'||(qParam===null&&innerWidth<750);
const ultra=qParam==='ultra';
function qualityLabel(){
 const qp=new URLSearchParams(location.search);qp.set('q',lite?'high':'low');el('quality').href='?'+qp.toString(); // 只覆写q,保留routes/flock等参数
el('quality').textContent=lite?'切换精细画质':'切换节能画质';
}
qualityLabel();
function size(){
 const maxW=lite?960:(ultra?2560:1920), maxH=lite?600:(ultra?1440:1080);
 const ratio=Math.min(maxW/innerWidth,maxH/innerHeight,devicePixelRatio);
 canvas.width=Math.round(innerWidth*ratio);canvas.height=Math.round(innerHeight*ratio);
}
size();
let resize;

let targetHeight=1340;
const initial=[3020,3810,320,-.45,-.23];
let x,z,h,yaw,pitch,day=16.5,cycle=false,auto=false,elapsed=0,dirty=true;
let wakeFrame=()=>{}, firstManualAt=null;
function holdKey(key){if(!keys.size)firstManualAt=performance.now();keys.add(key);invalidate()}
function invalidate(){dirty=true;wakeFrame()}
const keys=new Set(),touch=new Map(),clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
let wild=null,layer=null,serial=0,coast=false,eco=null,previousHeading=null,chapWild=0 // chapWild=章节群飞标志(第十二/十三片):0=自由群飞按钮原入口不冒充章节,1=S1芬兰草甸样板,4=S4鸟群模拟
const controls={left:'KeyA',right:'KeyD',up:'KeyW',down:'KeyS'}
for(const [id,key] of Object.entries(controls)){
 const b=el(id);b.style.touchAction='none'
 b.onpointerdown=e=>{b.setPointerCapture(e.pointerId);holdKey(key)}
 b.onpointerup=b.onlostpointercapture=b.onpointercancel=()=>keys.delete(key)
}
function glide(){coast=!coast;el('coast').setAttribute('aria-pressed',String(coast))}
el('coast').onclick=glide
function stopFlock(){
 document.body.classList.remove('freeFlight');serial++;layer?.clear();wild=null;previousHeading=null;keys.clear()
 chapWild=0;el('chap1Tag').hidden=true;el('chap4Tag').hidden=true;el('ecoBird').setAttribute('aria-label','卡累利阿迁徙季物种'); // 退出群飞章节标注随之消失,当前章高亮清除,物种下拉标签复原
 el('wildlife').hidden=true;el('wild').textContent='自由群飞';el('wild').ariaPressed='false'
 chapSync()
 if(coast)glide()
 escortLabel() // 退出群飞/pose/exitEscort 等全部出口刷新页脚三态;enterEscort/startNight/startWild 其后另调 escortLabel 定最终态,同步无中间帧
}
async function showBirds(id){
 const ticket=++serial
 layer?.clear()
 const text=el('ecoText')
 text.textContent='载入鸟群…'
 try{
  const [lib,sim]=await Promise.all([import('../../flight-studio/flock.js'),import('../../flight-studio/ecology.mjs')])
  if(ticket!==serial)return
  eco=sim
  layer??=new lib.FlightLayer(el('flockCanvas'))
  await layer.load(id,lite)
  if(ticket===serial)invalidate()
 }catch(e){
  if(ticket!==serial)return
  console.error(e);text.textContent='鸟模加载失败，请从 experience 目录启动'
  el('wildlife').hidden=false
 }
}
function startWild(chap=0){
 chapHold=true;exitEscort();stopFlock();chapHold=false;chapWild=(chap===1||chap===4)?chap:0;el('chap1Tag').hidden=chapWild!==1;el('chap4Tag').hidden=chapWild!==4;el('ecoBird').setAttribute('aria-label',chapWild===1?'S1 芬兰草甸样板物种（模拟）':'卡累利阿迁徙季物种');document.body.classList.add("freeFlight")
 wild={id:el('ecoBird').value,x,z,h:clamp(h,300,1500),yaw,clock:0,steer:0}
 h=targetHeight=wild.h;pitch=-.21
 el('wildlife').hidden=false;el('wild').ariaPressed='true';el('wild').textContent='退出群飞'
 cycle=false;el('cycle').textContent='延时';el('cycle').setAttribute('aria-pressed','false'); // 群飞时钟行隐藏(freeFlight #clock),延时须随入群飞停,防天空自转无处关;与 enterEscort/startNight 同口径
 play(true);showBirds(wild.id);chapSync();escortLabel() // 群飞时 hudSync 不跑,章节高亮在此同步;页脚刷群飞三态文案(空格暂停/继续群飞+G滑翔),与 fly/ecoText 同口径
}
el('wild').onclick=()=>{if(wild){stopFlock();play(false)}else startWild()}
el('ecoBird').onchange=()=>startWild(chapWild===1&&el('ecoBird').value!=='barnacle-goose'?0:chapWild) // S4换物种保留标注;S1口径绑定白颊黑雁,换走即降级自由群飞(标注/高亮清除),换回不自动恢复S1,须再点S1入口
function play(on){
 if(escort){escortPaused=!on;escortLabel();invalidate();return}
 auto=on;el('fly').textContent=wild?(on?'暂停群飞':'继续群飞'):(on?'暂停巡航':'开始巡航');el('fly').ariaPressed=String(on);invalidate();
}
function pose(values){stopFlock();exitEscort();play(false);[x,z,h,yaw,pitch]=values;targetHeight=h;}
// 3104 伴飞（集成第一片）：航点示意段，非真实轨迹回放，私有轨迹不入公开仓。
const ESCORT_W=[[3020,3810,320],[2850,2700,400],[2600,1500,500],[2450,200,600],[2550,-1100,700],[2900,-2500,800],[3400,-3900,900],[3900,-5200,900]];
const ESCORT_SEG=[],ESCORT_CUM=[0];
for(let i=0;i<ESCORT_W.length-1;i++){const d=Math.hypot(ESCORT_W[i+1][0]-ESCORT_W[i][0],ESCORT_W[i+1][1]-ESCORT_W[i][1]);ESCORT_SEG.push(d);ESCORT_CUM.push(ESCORT_CUM[i]+d)}
const ESCORT_LEN=ESCORT_CUM[ESCORT_CUM.length-1];
let escort=false,escortPaused=false,escortS=0,escortYawOff=0,escortPitchOff=0,escortHScale=1,escortYawPrev=null;
let night=false,nightEntryP=0; // 夜航段(集成第六片+第十五片直达):S5月落后暗夜→S6黎明降落(示意),复用同一示意段几何,非真实轨迹/非3104个体数据/非跨洲航线;nightEntryP=本次夜航进入进度(0=S5起点/抵达面板继续夜航,.9=S6章节直达),供抵达小结如实写本次飞段
let climb=false; // 爬升段(集成第十四片):S2爬升(示意),起飞不在3104记录内,复用同一示意段几何低空爬升后衔接S3,非真实轨迹/非3104个体数据
const NIGHT_S6_P=.9; // S6章节直达落点:夜航段86%起为S6黎明降落段,直达落90%处(示意太阳时约05:20次日,剩约0.9km/12s飞到终点06:30),不冒充完整11小时夜航
const CLIMB_END=.12,CLIMB_ALT0=100; // 爬升占示意段前12%(约1.1km/15s);起始海拔100m:起点下方湖面约79m,约21m低空不贴湖面穿模,明显低于S3起点320m
function inClimb(){return climb&&!night&&escortS<ESCORT_LEN*CLIMB_END}
function escortAlt(){ // 相机目标高度单一源:escortStep与HUD同式,显示与实际相机一致
 const base=escortPoint(escortS).pos[2];let alt=base;
 if(inClimb()){const u=escortS/(ESCORT_LEN*CLIMB_END),w=u*u*(3-2*u);alt=CLIMB_ALT0+(base-CLIMB_ALT0)*w} // smoothstep混到航点高:单调爬升,衔接点与S3航点高相等无跳变
 const p=escortS/ESCORT_LEN,u2=clamp((p-CLIMB_END)/.13,0,1);
 const floor=climb&&!night?90+210*u2*u2*(3-2*u2):300; // 爬升期下限90m防滚轮调低钻湖面(79m);衔接后渐回300,滚轮低倍率不跳变
 return clamp(alt*escortHScale,floor,9000);
}
let audioOn=false; // 空间音频(集成第三片):默认关,合成示意音非真实录音
let arrivalOpen=false,arrivalPending=false; // 抵达面板(集成第四片)
function escortLabel(){
 el('sun').disabled=el('dusk').disabled=el('cycle').disabled=escort; // 伴飞中时间由航程派生:正午/暮光/延时禁用防误退伴飞,滑杆改段内定位
 ['cross','low','wide','cloud'].forEach(id=>el(id).disabled=escort); // 伴飞中机位预设禁用防误点静默退出伴飞(pose 内含 exitEscort),与正午/暮光/延时同口径
 ['cross','low','wide','cloud'].forEach(id=>el(id).title=escort?'伴飞中不可用:点此会退出伴飞,先点「退出伴飞」再用机位预设':'');
 el('reset').disabled=escort||!!wild; // 群飞保留复位可见但禁用:pose 内含 stopFlock,误点会静默退出群飞跳回初始机位/16:30,与伴飞防误退同口径;startWild/stopFlock 末尾 escortLabel 刷新
 el('reset').title=escort?'伴飞中不可用:点此会退出伴飞,先点「退出伴飞」再复位':wild?'群飞中不可用:点此会退出群飞,先点「退出群飞」再复位':'';
 el('wild').disabled=escort; // 伴飞中自由群飞禁用防误点静默退出伴飞(startWild 内含 exitEscort),与机位预设同口径;章节直达走 startWild(1/4) 不经此按钮,群飞中 escort=false「退出群飞」仍可点
 el('wild').title=escort?'伴飞中不可用:点此会退出伴飞,先点「退出伴飞」再进自由群飞':'';
 el('keysHint').textContent=escort?'拖动/A/D 转向 · 双指/滚轮/W/S 调高 · 空格暂停/继续伴飞 · G 反弹光 · 声音为合成示意音，非真实录音 · 背景音乐：白天欢快曲（Astra 作曲）/ 黄昏夜航归乡曲，均 tsov 编曲渲染':(wild?'拖动画面转向 · 滚轮或双指缩放高度 · A/D 转向 · W/S 升降 · 空格暂停/继续群飞 · G 滑翔 · 声音为合成示意音，非真实录音 · 背景音乐：白天欢快曲（Astra 作曲）/ 黄昏夜航归乡曲，均 tsov 编曲渲染':'拖动画面转向 · 滚轮或双指缩放高度 · W A S D 飞行 · 空格暂停巡航 · G 反弹光 · 声音为合成示意音，非真实录音 · 背景音乐：白天欢快曲（Astra 作曲）/ 黄昏夜航归乡曲，均 tsov 编曲渲染'); // 页脚键位三态:伴飞/群飞/巡航,群飞空格暂停/继续群飞+G滑翔与空格实际 play(!auto)、fly 按钮、ecoText 同口径,伴飞/巡航补G反弹光与按钮及G键同口径
 el('hour').title=escort?'伴飞中拖动:在示意段内定位(天空/位置/HUD同步),不退出伴飞':'拖动设定示意太阳时';
 el('sun').title=el('dusk').title=el('cycle').title=escort?'伴飞中不可用:时间随航程走,拖示意太阳时滑杆可段内定位':'';
 el('escort').textContent=escort?'退出伴飞':'3104 伴飞';
 el('escort').setAttribute('aria-pressed',String(escort));
 el('fly').textContent=escort?(escortPaused?'继续伴飞':'暂停伴飞'):(wild?(auto?'暂停群飞':'继续群飞'):(auto?'暂停巡航':'开始巡航')); // 群飞中开关声音调 escortLabel 不得把群飞文案误改巡航、与 play() 同口径
 el('fly').setAttribute('aria-pressed',String(escort?!escortPaused:auto));
 subtitleSync(); // 字幕/HUD显隐统一由 hudSync 管(面板开时同隐)
 hudSync();
 audioSync(); // 伴飞进/退/暂停即时同步音频,不等120ms tick
}
// 伴飞中示意太阳时滑杆段内定位:反解 escortDay(p)(S3 16.5+2.25p/夜航(18.75+11.75p)%24)改 escortS,
// 相机/天空/HUD 由 escortStep(0) 同步;示意段非真实轨迹,定位不改变示意口径。夜航死区(6.5,18.75)不定位防误跳终点。
function escortSeek(v){
 if(!escort)return;
 let p;
 if(night){
  if(v>6.5&&v<18.75){invalidate();return escortS} // frame 回写滑杆复位到当前示意太阳时
  p=clamp(((v-18.75+24)%24)/11.75,0,1);
  nightEntryP=p; // 抵达小结按定位后实际飞段如实写,不冒充飞完整夜航段
 }else p=clamp((v-16.5)/2.25,0,1);
 escortS=ESCORT_LEN*p;
 arrivalPending=false;escortYawPrev=null;hudSeg=-1;chapCache=-1;
 const wasPaused=escortPaused;
 escortStep(0); // 重定位相机/day/HUD;终点且未暂停走既有抵达转换(置暂停+弹面板)
 if(p>=1&&wasPaused&&!arrivalOpen)showArrival(); // 暂停拖到终点也抵达,不落入继续伴飞即重飞;wasPaused防与既有转换二次触发
 hudSync();invalidate();
 return escortS;
}
// 进度 HUD 与章节字幕（集成第五片）：数字全由 escortS/ESCORT_LEN 派生，不新增时钟、不写死。
// S3 黄昏伴飞示意段 16:30→18:45；夜航段（第六片）同一示意段几何复用，示意太阳时 18:45→次日 06:30 过午夜 wrap，
// S5 月落后暗夜（进度<86%，时钟约04:51前）→S6 黎明降落（示意）（≥86%）。非真实轨迹/非3104个体数据/非跨洲航线，
// 不冒充完整 11 小时夜航已实现。day 单一源：escortStep 与 hudSync 同式派生，滑杆/时钟/HUD 同帧同值。
let hudSeg=-1,hudTextCache='',hudFillCache=-1,hudShowCache=null;
function escortDay(p){return night?(18.75+11.75*p)%24:16.5+2.25*p} // 夜航 18:45+11.75h=次日06:30,wrap 过午夜
function escortSeg(){const p=escortS/ESCORT_LEN;if(night)return escortS>=ESCORT_LEN?6:p>=.86?5:4;return escortS>=ESCORT_LEN?3:p<.25?0:p<.75?1:2} // S2不新增seg值,由inClimb()派生章名/字幕/高亮
function subtitleSync(){
 if(!escort)return;
 const seg=escortSeg();hudSeg=seg+(inClimb()?10:0); // 爬升衔接S3时seg仍为0,缓存键带爬升相位才换字幕
 const snd=audioOn?' · 合成示意音（非真实录音）':'';
 el('subtitle').textContent=
  inClimb()?'S2 爬升（示意）· 起飞不在 3104 记录内，低空爬升衔接 S3（复用同一示意段几何，非真实轨迹/3104个体/跨洲航线）· 拖动/A/D 转向 · 双指/滚轮/W/S 调高 · 空格'+(escortPaused?'继续':'暂停')+snd:
  seg===6?'S6 黎明降落（示意）· 夜航终点（同一示意段几何复用，非真实轨迹/3104个体/跨洲航线）· 点「继续伴飞」回 S3 重飞'+snd:
  seg===5?'S6 黎明降落（示意）· '+(nightEntryP>0?'章节直达进入 · ':'')+'接近夜航终点（同一示意段几何复用，非真实轨迹/3104个体/跨洲航线）· 空格'+(escortPaused?'继续':'暂停')+snd:
  seg===4?'S5 月落后暗夜（示意）· 同一示意段几何复用（非真实轨迹/3104个体/跨洲航线）· 拖动/A/D 转向 · 滚轮/W/S 调高 · 空格'+(escortPaused?'继续':'暂停')+snd:
  seg===3?'S3 黄昏伴飞 · 示意段终点（非真实轨迹回放、非3104个体数据）· 点「继续伴飞」重飞，或在抵达面板点「继续夜航 · S5→S6（示意）」，也可从章节轨直达 S5/S6'+snd:
  seg===2?'S3 黄昏伴飞 · 接近示意段终点（非真实轨迹回放、非3104个体数据）· 抵达后可在面板继续夜航 S5→S6（示意），也可从章节轨直达 S5/S6 · 空格'+(escortPaused?'继续':'暂停')+snd:
  'S3 黄昏伴飞 · '+(seg===0?'出发段':'伴飞段')+'（示意段，非真实轨迹回放、非3104个体数据）· 拖动/A/D 转向 · 双指/滚轮/W/S 调高 · 空格'+(escortPaused?'继续':'暂停')+snd;
}
function hudSync(){
 const show=escort&&!arrivalOpen&&!routesOpen; // 面板开时隐藏,不抢焦点;关面板恢复(含终点100%)
 if(show!==hudShowCache){hudShowCache=show;el('hud').hidden=!show;el('subtitle').hidden=!show} // 显隐变了才写DOM
 chapSync(); // 迷你轨在 #hud 内，非伴飞/面板开时随 HUD 隐藏，不遮挡画面
 if(!show)return;
 if(escortSeg()+(inClimb()?10:0)!==hudSeg)subtitleSync(); // 进度跨段/爬升衔接S3即换章节字幕,不等下次按钮动作
 const p=clamp(escortS/ESCORT_LEN,0,1);
 const mins=Math.round(escortDay(p)*60)%1440; // 与 escortStep 同式;夜航过午夜 wrap,滑杆/HUD/天空同值
 const clock=[Math.floor(mins/60),mins%60].map(v=>String(v).padStart(2,'0')).join(':');
 const alt=Math.round(escortAlt()); // 与 escortStep 同源;爬升期低空高度如实显示,滚轮调高后暂停态也准
 const chap=night?(escortSeg()>=5?'S6 黎明降落（示意）':'S5 月落后暗夜（示意）'):inClimb()?'S2 爬升（示意）':'S3 黄昏伴飞（示意段）';
 const txt=chap+' · 段内已飞 '+(escortS/1000).toFixed(1)+' / '+(ESCORT_LEN/1000).toFixed(1)+' km · '+Math.round(p*100)+'% · 示意太阳时 '+clock+(night&&mins<1125?'（次日）':'')+' · 高度约 '+alt+' m'+(escortS>=ESCORT_LEN?(night?' · 已抵达夜航示意段终点':' · 已抵达示意段终点'):escortPaused?' · 已暂停':'');
 if(txt!==hudTextCache){hudTextCache=txt;el('hudText').textContent=txt} // 文字变了才写DOM,防每帧抖动
 const fill=Math.round(p*1000)/10;
 if(fill!==hudFillCache){hudFillCache=fill;el('hudFill').style.width=fill+'%'}
}

// 章节轨（集成第十一片+第十二片+第十三片+第十四片+第十五片）：S1–S6 全程可见。当前章纯由 escort/night/climb/escortSeg/wild+chapWild 派生，不新增时钟、不写死进度；
// S1 可点进芬兰草甸生态样板群飞（复用 startWild(1)，物种切白颊黑雁模拟成员，与 3104 白额雁夜航不是同一案例，非3104数据/非真实轨迹，
// 私有轨迹不入公开仓）；S3 可点直达伴飞（复用 enterEscort）；S4 可点进自由群飞模拟鸟群（复用 startWild(4)，成员标「模拟」，非真实个体/非3104数据/非真实轨迹，
// 3104 为真实追踪个体但不在此模拟群冒充）；S5 可点直达夜航段起点（startNight(0)，示意太阳时18:45起）、S6 可点直达黎明降落段（startNight(.9)，夜航段90%处），
// 不再要求先飞完 S3，抵达面板「继续夜航」原路径保留；S2 可点进爬升伴飞（复用 enterEscort(true)，起飞不在3104记录内、全程标示意，低空爬升衔接S3）；六章全部可直达。示意段非真实轨迹/非3104个体/非跨洲航线，不冒充完整11小时夜航。
let chapCache=-1,chapHold=false; // chapHold:startWild重启期间暂缓chapSync,防换物种高亮闪断(同步无绘制帧)
function currentChap(){if(wild&&chapWild)return chapWild;if(!escort)return 0;return night?(escortSeg()>=5?6:5):inClimb()?2:3} // S1/S4 章节群飞高亮;自由群飞按钮入口(chapWild=0)不冒充章节 // 夜航 seg4=S5、seg5/6=S6，与 hudSync 章名口径一致
function chapSync(){
 if(chapHold)return;
 const cur=currentChap();
 if(cur===chapCache)return; chapCache=cur;
 document.querySelectorAll('#chapMini span').forEach(s=>{const on=+s.dataset.chap===cur;s.classList.toggle('on',on);if(on)s.setAttribute('aria-current','step');else s.removeAttribute('aria-current')});
 for(let i=1;i<=6;i++){const b=el('chap'+i);if(!b)continue;if(i===cur)b.setAttribute('aria-current','step');else b.removeAttribute('aria-current')}
}
function exitEscort(){if(!escort)return;stopFlock();escort=false;escortPaused=false;night=false;climb=false;nightEntryP=0;arrivalPending=false;if(arrivalOpen)setArrival(false,false);escortLabel();invalidate()}
function toggleEscortPause(){
 if(escortS>=ESCORT_LEN&&escortPaused){escortS=0;night=false;climb=false;nightEntryP=0;escortYawOff=0;escortPitchOff=0;escortHScale=1;escortYawPrev=null} // 终点重飞一律回 S3 黄昏段(夜航终点同),行为不含糊
 escortPaused=!escortPaused;escortLabel();invalidate();
}
function enterEscort(climbStart=false){ // S3入口climbStart=false原行为不冒充S2;S2入口true低空爬升衔接S3
 stopFlock();showBirds("white-fronted-goose");
 auto=false;cycle=false;el('cycle').textContent='延时';el('cycle').setAttribute('aria-pressed','false');
 escort=true;escortPaused=false;escortS=0;night=false;climb=!!climbStart;nightEntryP=0;if(climb)h=targetHeight=CLIMB_ALT0; // 章节跳入直接落低空,不从高空 swoop 穿过爬升段
 arrivalPending=false;if(arrivalOpen)setArrival(false,false);audioNextWing=0;escortYawOff=0;escortPitchOff=0;escortHScale=1;escortYawPrev=null;hudSeg=-1; // 同enterNight:重进字幕缓存失效即刷
 escortLabel();invalidate();
}
function startNight(p){ // 夜航共享初始化(第十五片):抵达面板继续夜航/S5直达 p=0(18:45起),S6直达 p=NIGHT_S6_P;同一示意段几何复用,非真实轨迹/非3104个体/非跨洲航线,不冒充完整11小时夜航
 if(!escort||wild){stopFlock();showBirds("white-fronted-goose")} // 群飞/自由航览直达:清群飞章节标注并换白额雁伴飞群;已在伴飞(S2/S3/抵达)则保留现有鸟群不闪断
 auto=false;cycle=false;el('cycle').textContent='延时';el('cycle').setAttribute('aria-pressed','false');keys.clear();touch.clear();
 escort=true;night=true;climb=false;escortPaused=false;escortS=ESCORT_LEN*p;nightEntryP=p;
 arrivalPending=false;if(arrivalOpen)setArrival(false,false);audioNextWing=0;escortYawOff=0;escortPitchOff=0;escortHScale=1;escortYawPrev=null;hudSeg=-1;chapCache=-1; // 字幕/章节高亮缓存失效即刷,旧章不残留
 const q=escortPoint(escortS);x=q.pos[0];z=q.pos[1];h=targetHeight=escortAlt();yaw=q.yaw;pitch=-.23;day=escortDay(p); // 相机直落落点高度/朝向/示意太阳时,不从旧状态 swoop 穿模;HUD高度与相机同源 escortAlt
 escortLabel();invalidate();
}
function enterNight(){ // 抵达面板「继续夜航」原路径:只从 S3 示意段终点进入,不重复进;初始化与章节直达共用 startNight(0)
 if(!escort||night||escortS<ESCORT_LEN)return;
 setArrival(false,false);
 startNight(0);
}
// 空间音频（集成第三片）：WebAudio 合成风声/水声底噪+振翅脉冲，无录音素材，明标合成示意音。
// 默认关；仅声音按钮手势创建/恢复 AudioContext。参数由伴飞/高度/转向状态派生，钳位克制。
let audioCtx=null,audioNodes=null,audioTimer=0,audioGen=0,audioNextWing=0,audioResumeFailed=false,audioPending=null,audioVisTimer=0;
const AUDIO_MASTER_MAX=.45; // 主增益上限，防刺耳/爆音
function audioLabel(){
 el('sound').textContent=audioOn?'声音：开':'声音：关';
 el('sound').setAttribute('aria-pressed',String(audioOn));
}
function audioPan(ctx){return ctx.createStereoPanner?ctx.createStereoPanner():ctx.createGain()}
function audioSetPan(node,v){if(node.pan)node.pan.setTargetAtTime(clamp(v,-.8,.8),audioCtx.currentTime,.12)}
// 背景音乐（集成第六片+第八片双曲）：白天欢快曲《Sunshine Skipping》(Astra作曲)，黄昏伴飞/夜航归乡曲；均 tsov 编曲渲染循环 ogg，与合成环境声同由声音按钮控制。
// 懒创建：不开声不下载、不用到的曲不下载；play 被拒/加载失败只静默该曲，不影响合成声。音量克制 0.35，面板 duck 一半，切换交叉淡变约1.2秒。
const BGM_VOL=.35;
const BGM_SRC={sun:'bgm-sunshine-loop.ogg',home:'bgm-escort-v3.ogg'};
let bgmTracks={},bgmCur=null,bgmWant=false,bgmDucked=false,bgmGen=0;
function bgmPick(){return (escort||night)?'home':(day>=6&&day<17?'sun':'home')} // 伴飞/夜航归乡；自由航览按示意太阳时，白天欢快、黄昏夜里归乡
function bgmTarget(){return bgmDucked?BGM_VOL*.5:BGM_VOL}
function bgmTrack(key){
 if(!bgmTracks[key]){const a=new Audio(BGM_SRC[key]);a.loop=true;a.preload='auto';a.volume=0;bgmTracks[key]={a,timer:0}}
 return bgmTracks[key];
}
function bgmFade(tr,to,dur,done){
 clearInterval(tr.timer);tr.timer=0;
 const from=tr.a.volume,t0=performance.now();
 if(dur<=0||(to===0&&from===0)){tr.a.volume=clamp(to,0,1);if(done)done();return}
 tr.timer=setInterval(()=>{
  const k=Math.min(1,(performance.now()-t0)/dur);
  tr.a.volume=clamp(from+(to-from)*k,0,1);
  if(k>=1){clearInterval(tr.timer);tr.timer=0;if(done)done()}
 },30);
}
function bgmPlay(key,dur=1200){ // 起播/交叉淡入一曲；其余曲淡出后暂停保留进度
 const g=bgmGen,tr=bgmTrack(key);
 bgmCur=key;
 for(const k in bgmTracks){if(k!==key){const o=bgmTracks[k];if(!o.a.paused||o.a.volume>0)bgmFade(o,0,dur,()=>{if(bgmCur!==k)o.a.pause()})}}
 if(tr.a.paused)tr.a.volume=0; // 被拒/外部暂停后重试从0淡入不硬切；淡出途中切回平滑接续
 try{
  const p=tr.a.play(); // promise 未结算即关声/切曲：resolve 后按当前意图立即暂停，不误播
  if(p&&p.then)p.then(()=>{if((!bgmWant||bgmCur!==key)&&!tr.timer)tr.a.pause()}) // 淡出途中不硬停,淡完回调暂停
   .catch(()=>{if(g===bgmGen&&bgmCur===key&&tr.a.paused)bgmFade(tr,0,0)}); // 被拒归零停定时器，下次重试仍淡入
 }catch(e){bgmFade(tr,0,0)} // 同步抛错清淡入定时器不残留
 bgmFade(tr,bgmTarget(),dur);
}
function bgmStart(){ // 声音开启/回前台：手势或已授权上下文内调用，按当前阶段选曲淡入约1.2秒
 if(document.hidden)return; // 后台不误起播,回前台再调
 bgmWant=true;bgmGen++;
 bgmDucked=!!(routesOpen||arrivalOpen); // 起播前同步 duck，面板已开直接淡入到一半音量
 bgmPlay(bgmPick());
}
function bgmSync(){ // audioSync 每120ms：阶段/太阳时变了就交叉切换；同曲不重启淡变
 if(!bgmWant||document.hidden)return;
 bgmDuck(routesOpen||arrivalOpen);
 const key=bgmPick();
 if(key!==bgmCur)bgmPlay(key);
}
function bgmStop(immediate=false){ // 关声音/隐藏：淡出约0.6秒后暂停保留进度；immediate 立即停
 bgmWant=false;bgmGen++;
 for(const k in bgmTracks){const tr=bgmTracks[k];
  if(immediate){bgmFade(tr,0,0);tr.a.pause()}
  else if(!tr.a.paused)bgmFade(tr,0,600,()=>{if(!bgmWant)tr.a.pause()}); // 淡出途中重开则不暂停
 }
}
function bgmDuck(on){ // 面板开合 duck：仅变化时淡变当前曲，不重启交叉淡变
 on=!!on;if(on===bgmDucked)return;bgmDucked=on;
 if(bgmWant&&bgmCur&&bgmTracks[bgmCur]&&!bgmTracks[bgmCur].a.paused)bgmFade(bgmTracks[bgmCur],bgmTarget(),250);
}
function audioSync(){
 if(audioOn&&!document.hidden)bgmSync(); // 选曲切换+duck 不被合成声挂起状态阻塞
 if(!audioOn||!audioCtx||!audioNodes||document.hidden||audioCtx.state!=='running')return;
 const t=audioCtx.currentTime,n=audioNodes;
 const alt=Number.isFinite(h)?h:targetHeight;
 const hN=clamp((alt-300)/2100,0,1);
 let speedN=0;
 if(escort&&!escortPaused){const remain=ESCORT_LEN-escortS;speedN=remain<400?Math.max(.15,remain/400):1}
 else if(auto)speedN=.4;
 const pausedBed=escort&&escortPaused?.45:1; // 暂停:振翅停,底噪保留低音量
 const duck=(routesOpen||arrivalOpen)?.35:1; // 路线/抵达面板打开时压低,不关声
 n.master.gain.setTargetAtTime(AUDIO_MASTER_MAX*duck,t,.15);
 n.windGain.gain.setTargetAtTime(clamp((.035+.075*hN+.05*speedN)*pausedBed,0,.16),t,.25);
 n.waterGain.gain.setTargetAtTime(clamp((.05*(1-hN)+.012)*(escort&&escortPaused?.6:1),0,.07),t,.25);
 n.windFilter.frequency.setTargetAtTime(clamp(320+480*hN+200*speedN,240,1100),t,.3);
 n.wingGain.gain.setTargetAtTime(escort&&!escortPaused&&escortS<ESCORT_LEN?1:0,t,.03); // 暂停/退出/终点:已预排振翅拍快速淡出,不残响
 const pan=escort&&Number.isFinite(escortYawOff)?clamp(Math.sin(escortYawOff)*.8,-.8,.8):0; // 正弦声像,大角度不钉单耳 // 拖动转向改变声像;退出伴飞回正
 audioSetPan(n.wingPan,pan);audioSetPan(n.windPan,pan*.5);
}
function audioWingBeat(at){
 const ctx=audioCtx,n=audioNodes;
 const src=ctx.createBufferSource();src.buffer=n.buffer;
 const bp=ctx.createBiquadFilter();bp.type='bandpass';bp.frequency.value=900;bp.Q.value=.8;
 const g=ctx.createGain();g.gain.setValueAtTime(0,at);
 g.gain.linearRampToValueAtTime(.14,at+.012);
 g.gain.exponentialRampToValueAtTime(.001,at+.17);g.gain.linearRampToValueAtTime(0,at+.19);
 src.connect(bp);bp.connect(g);g.connect(n.wingGain);
 src.start(at,Math.random()*2,.2);src.stop(at+.2);
 src.onended=()=>{src.disconnect();bp.disconnect();g.disconnect()};
}
function audioTick(){
 if(!audioOn||!audioCtx||document.hidden||audioCtx.state!=='running')return;
 audioSync();
 if(!(escort&&!escortPaused&&escortS<ESCORT_LEN))return; // 振翅只在伴飞进行时;暂停/退出即停排新拍
 const period=1/3.4; // 大雁振翅约3.4拍/秒(合成示意)
 if(audioNextWing<audioCtx.currentTime)audioNextWing=audioCtx.currentTime+.03;
 while(audioNextWing<audioCtx.currentTime+.28){audioWingBeat(audioNextWing);audioNextWing+=period}
}
function audioTeardown(nodes,ctx){
 for(const s of nodes.sources){try{s.stop()}catch(e){}}
 for(const s of [...nodes.sources,...nodes.all]){try{s.disconnect()}catch(e){}}
 if(ctx&&ctx.state!=='closed')ctx.close().catch(()=>{});
}
function audioResume(ctx,gesture=false){ // 回调核代次/ctx,防关声后异步覆写文案
 const g=audioGen;
 ctx.resume().then(()=>{
  if(!audioOn||audioCtx!==ctx||audioGen!==g)return;
  if(ctx.state==='running'){audioResumeFailed=false;audioLabel();if(document.hidden)ctx.suspend().catch(()=>{});else audioSync()}
  else{if(gesture)audioResumeFailed=true;(el('sound').textContent='声音：待恢复',el('sound').setAttribute('aria-pressed','true'))} // 被动失败不锁死,首点仍可重试
 }).catch(()=>{
  if(!audioOn||audioCtx!==ctx||audioGen!==g)return;
  if(gesture)audioResumeFailed=true;(el('sound').textContent='声音：待恢复',el('sound').setAttribute('aria-pressed','true'));
 });
}
function audioFlushPending(){if(!audioPending)return;const p=audioPending;audioPending=null;clearTimeout(p.timer);audioTeardown(p.nodes,p.ctx)}
function audioOff(immediate=false){
 audioOn=false;audioResumeFailed=false;audioGen++;audioLabel();escortLabel();bgmStop(immediate);
 clearInterval(audioTimer);audioTimer=0;
 const ctx=audioCtx,nodes=audioNodes;audioCtx=null;audioNodes=null;
 if(!ctx||!nodes)return;
 if(immediate){audioTeardown(nodes,ctx);return} // pagehide直关,不等淡出
 const t=ctx.currentTime,g=nodes.master.gain;
 if(g.cancelAndHoldAtTime){g.cancelAndHoldAtTime(t);g.linearRampToValueAtTime(0,t+.12)}
 else g.setTargetAtTime(0,t,.03); // 无cancelAndHold时指数淡出,防.value跳变爆音
 const pending={nodes,ctx,timer:0};audioPending=pending;
 pending.timer=setTimeout(()=>{if(audioPending===pending){audioPending=null;audioTeardown(nodes,ctx)}},200);
}
function audioOnStart(){
 audioFlushPending(); // 快关快开先释放旧ctx,不叠加
 const AC=window.AudioContext||window.webkitAudioContext;
 if(!AC)throw Error('no AudioContext');
 const ctx=new AC(); // 必须在用户手势内创建
 const master=ctx.createGain();master.gain.value=0;master.connect(ctx.destination);
 const len=Math.floor(ctx.sampleRate*4),buffer=ctx.createBuffer(1,len,ctx.sampleRate),data=buffer.getChannelData(0);
 let last=0,peak=0;for(let i=0;i<len;i++){const w=Math.random()*2-1;last=(last+.02*w)/1.02;data[i]=last*3.2;peak=Math.max(peak,Math.abs(data[i]))}if(peak>.9)for(let i=0;i<len;i++)data[i]*=.9/peak;const fade=Math.floor(ctx.sampleRate*.05);for(let k=0;k<fade;k++){const w=k/fade;data[len-fade+k]=data[len-fade+k]*(1-w)+data[k]*w} // 循环接缝交叉淡化防咔哒 // 粉红化噪声并归一,柔和不刺耳
 const mkNoise=()=>{const s=ctx.createBufferSource();s.buffer=buffer;s.loop=true;s.loopStart=.05;return s}; // loopStart跳过接缝淡化头,回卷连续
 const windSrc=mkNoise(),windFilter=ctx.createBiquadFilter(),windGain=ctx.createGain(),windPan=audioPan(ctx);
 windFilter.type='lowpass';windFilter.frequency.value=420;windGain.gain.value=0;
 windSrc.connect(windFilter);windFilter.connect(windGain);windGain.connect(windPan);windPan.connect(master);
 const lfo=ctx.createOscillator(),lfoGain=ctx.createGain();
 lfo.frequency.value=.08;lfoGain.gain.value=140;lfo.connect(lfoGain);lfoGain.connect(windFilter.frequency);
 const waterSrc=mkNoise(),waterFilter=ctx.createBiquadFilter(),waterGain=ctx.createGain();
 waterFilter.type='bandpass';waterFilter.frequency.value=700;waterFilter.Q.value=.7;waterGain.gain.value=0;
 waterSrc.connect(waterFilter);waterFilter.connect(waterGain);waterGain.connect(master);
 const wingPan=audioPan(ctx),wingGain=ctx.createGain();wingGain.gain.value=0;wingGain.connect(wingPan);wingPan.connect(master);
 windSrc.start();waterSrc.start(0,1.7);lfo.start(); // 水声错相,避免同源染色
 audioCtx=ctx;audioNodes={master,buffer,windFilter,windGain,windPan,waterGain,wingPan,wingGain,
  sources:[windSrc,waterSrc,lfo],
  all:[master,windFilter,windGain,windPan,lfoGain,waterFilter,waterGain,wingPan,wingGain]};
 audioOn=true;audioResumeFailed=false;audioNextWing=0;audioLabel();escortLabel();
 audioResume(ctx);
 master.gain.setTargetAtTime(AUDIO_MASTER_MAX*((routesOpen||arrivalOpen)?.35:1),ctx.currentTime,.25); // 淡入
 bgmStart(); // 同手势内起 BGM（iOS 要求），与合成声一起淡入
 audioSync();audioTimer=setInterval(audioTick,120);
}
el('sound').onclick=()=>{
 if(audioOn&&audioCtx&&audioCtx.state!=='running'&&!audioResumeFailed){audioResume(audioCtx,true);bgmStart();return} // 待恢复先重试(合成声+BGM);重试已失败再点则关声,不锁死
 if(audioOn){audioOff();return}
 try{audioOnStart()}catch(e){audioOff(true);el('sound').textContent='声音不可用';el('sound').setAttribute('aria-pressed','false')} // 起声中途抛错也清理合成声+BGM不残留
};
document.addEventListener('visibilitychange',()=>{
 if(!audioOn||!audioCtx)return;
 if(document.hidden){ // 合成声先淡出再挂起防截断微爆;BGM 立即停(后台定时器节流,淡出回调会迟到误播)
  bgmStop(true);
  const ctx=audioCtx;audioNodes.master.gain.setTargetAtTime(0,ctx.currentTime,.03);
  clearTimeout(audioVisTimer);
  audioVisTimer=setTimeout(()=>{if(document.hidden&&audioOn&&audioCtx===ctx)ctx.suspend().catch(()=>{})},180);
 }
 else{clearTimeout(audioVisTimer);audioResume(audioCtx);bgmStart()} // 回前台且声音开才恢复 BGM
});
addEventListener('pagehide',()=>{if(audioOn)audioOff(true);bgmStop(true);audioFlushPending()}); // 淡出途中离页也立即停,不自行出声
function escortPoint(s){
 let i=0;while(i<ESCORT_SEG.length-1&&s>ESCORT_CUM[i+1])i++;
 const u=clamp((s-ESCORT_CUM[i])/ESCORT_SEG[i],0,1);
 const a=ESCORT_W[Math.max(0,i-1)],b=ESCORT_W[i],c=ESCORT_W[i+1],d=ESCORT_W[Math.min(ESCORT_W.length-1,i+2)];
 const cr=(p0,p1,p2,p3)=>{const t2=u*u,t3=t2*u;return .5*(2*p1+(-p0+p2)*u+(2*p0-5*p1+4*p2-p3)*t2+(-p0+3*p1-3*p2+p3)*t3)};
 const dv=(p0,p1,p2,p3)=>{const t2=u*u;return .5*((-p0+p2)+2*(2*p0-5*p1+4*p2-p3)*u+3*(-p0+3*p1-3*p2+p3)*t2)};
 return{pos:[cr(a[0],b[0],c[0],d[0]),cr(a[1],b[1],c[1],d[1]),cr(a[2],b[2],c[2],d[2])],
        yaw:Math.atan2(dv(a[0],b[0],c[0],d[0]),-dv(a[1],b[1],c[1],d[1]))};
}
// 伴飞键盘相机（集成第十七片）：A/D 转向、W/S 调高，与拖动(escortYawOff)/滚轮(escortHScale)同源,空间音频声像随 escortYawOff 同步;伴飞中按 WASD 不再静默退出伴飞。暂停/终点也生效,seek 的 dt=0 无副作用。
function escortKeys(dt){
 if(!escort||!(dt>0))return[escortYawOff,escortHScale];
 const turn=Number(keys.has('KeyD'))-Number(keys.has('KeyA'));
 if(turn)escortYawOff+=turn*dt*.8;
 const lift=Number(keys.has('KeyW'))-Number(keys.has('KeyS'));
 if(lift)escortHScale=clamp(escortHScale*Math.exp(lift*dt*.7),.45,2.2); // 与滚轮 altitude() 同钳位
 return[escortYawOff,escortHScale];
}
function escortStep(dt){
 if(!escort)return;
 escortKeys(dt);
 if(!escortPaused){
  const remain=ESCORT_LEN-escortS;
  let sp=75;if(remain<400)sp*=Math.max(.15,remain/400);
  escortS=Math.min(ESCORT_LEN,escortS+sp*dt);
 }
 const q=escortPoint(escortS);
 x=q.pos[0];z=q.pos[1];targetHeight=escortAlt(); // 爬升期低空剖面,衔接后航点高;与HUD同源
 let ty=q.yaw+escortYawOff;if(escortYawPrev!==null){while(ty-escortYawPrev>Math.PI)ty-=2*Math.PI;while(ty-escortYawPrev<-Math.PI)ty+=2*Math.PI}escortYawPrev=ty;yaw=ty;pitch=clamp(-.23+escortPitchOff,-1.55,.24);
 day=escortDay(escortS/ESCORT_LEN); // S3 16:30→18:45;夜航 18:45→次日06:30 wrap,真驱动天空黄昏→暗夜→黎明
 hudSync();
 if(escortS>=ESCORT_LEN&&!escortPaused){escortPaused=true;escortLabel();showArrival()} // 抵达:自动停住并弹面板(只此转换触发一次;关面板后停终点不重弹,重飞到终点再弹)
 invalidate();
}
pose(initial);
el('reset').onclick=()=>{pose(initial);elapsed=0;setHour(16.5)};
el('wide').onclick=()=>pose([-10600,-5100,6050,-.53,-.73]);
el('cross').onclick=()=>{pose([-10800,-15300,2400,0,-.34]);play(true)};
el('low').onclick=()=>pose([3020,3810,320,-.45,-.23]);
el('fly').onclick=()=>escort?toggleEscortPause():play(!auto);
el('escort').onclick=()=>escort?exitEscort():enterEscort();
// 迁徙路线面板（集成第二片）：只开合面板与复用 enterEscort，不重写伴飞逻辑。

// 地球总览（集成第八片）：正射投影示意地球+北欧放大镜内3104示意路线弧，纯canvas无外部地图库/瓦片/图片。
// 起终点仅区域示意锚点，数值不上屏，不代表3104真实轨迹/精确位置，非跨洲航线全程。放大镜为示意放大，非比例尺图。
let globeDrawn=false;
function drawGlobe(){
 const cv=el('globeCanvas'); if(!cv||!cv.getContext)return;
 const ctx=cv.getContext('2d'); if(!ctx)return;
 const W=cv.width,H=cv.height,D=Math.PI/180;
 const LAND=[[[-9,43],[-2,49],[0,51],[5,58],[8,57],[12,55],[18,56],[21,59],[28,59],[30,60],[32,64],[35,67],[45,68],[60,69],[75,72],[90,75],[110,74],[130,72],[150,70],[170,66],[178,65],[162,60],[156,51],[142,50],[140,40],[129,33],[122,31],[120,25],[108,12],[103,6],[100,8],[97,16],[92,21],[88,22],[80,13],[76,8],[72,20],[66,25],[57,27],[52,26],[50,29],[48,30],[43,12],[40,15],[35,28],[34,31],[36,36],[30,36],[27,37],[22,37],[19,42],[12,44],[8,44],[3,43],[-2,37],[-6,36],[-9,37]],
 [[5,58],[5,60],[6,62],[9,63],[12,65],[14,67],[18,69],[25,71],[31,70],[35,68],[33,66],[32,64],[31,62],[30,60],[28,59],[24,59],[22,60],[21,61],[22,63],[23,65],[24,66],[22,65],[20,63],[18,61],[17,59],[18,56],[14,55],[12,56],[8,57]],
 [[-6,35],[10,37],[20,32],[32,31],[35,24],[38,20],[43,12],[51,12],[48,5],[40,-5],[39,-15],[35,-24],[32,-29],[20,-35],[17,-32],[12,-18],[13,-10],[9,-1],[9,4],[-8,4],[-13,8],[-17,15],[-16,21],[-10,29]]];
 const inPoly=(x,y,poly)=>{let s=false;for(let i=0,j=poly.length-1;i<poly.length;j=i++){
  const xi=poly[i][0],yi=poly[i][1],xj=poly[j][0],yj=poly[j][1];
  if((yi>y)!==(yj>y)&&x<(xj-xi)*(y-yi)/(yj-yi)+xi)s=!s}return s};
 const mkProj=(cx,cy,R,la0,lo0)=>{const s0=Math.sin(la0*D),c0=Math.cos(la0*D);return(la,lo)=>{
  const f=la*D,l=lo*D-lo0*D,c=s0*Math.sin(f)+c0*Math.cos(f)*Math.cos(l);
  if(c<=0.015)return null;
  return [cx+R*Math.cos(f)*Math.sin(l),cy-R*(c0*Math.sin(f)-s0*Math.cos(f)*Math.cos(l)),c]}};
 const landDots=(proj,stepLa,stepLo,rad,alpha,laMin=-34,laMax=76,loMin=-24,loMax=180)=>{ctx.fillStyle='#ede8d6';
  for(let la=laMin;la<=laMax;la+=stepLa)for(let lo=loMin;lo<=loMax;lo+=stepLo){
   if(!LAND.some(p=>inPoly(lo,la,p)))continue;
   const p=proj(la,lo); if(!p)continue;
   ctx.globalAlpha=alpha*(.25+.75*p[2]);ctx.beginPath();ctx.arc(p[0],p[1],rad,0,6.29);ctx.fill()}
  ctx.globalAlpha=1};
 const graticule=(proj,step)=>{ctx.strokeStyle='#ede8d62e';ctx.lineWidth=1;
  for(let lo=-180;lo<180;lo+=step){ctx.beginPath();let pen=false;
   for(let la=-80;la<=80;la+=2){const p=proj(la,lo);if(p){pen?ctx.lineTo(p[0],p[1]):ctx.moveTo(p[0],p[1]);pen=true}else pen=false}ctx.stroke()}
  for(let la=-60;la<=80;la+=step){ctx.beginPath();let pen=false;
   for(let lo=-180;lo<=180;lo+=2){const p=proj(la,lo);if(p){pen?ctx.lineTo(p[0],p[1]):ctx.moveTo(p[0],p[1]);pen=true}else pen=false}ctx.stroke()}};
 // 主地球
 const cx=225,cy=245,R=205,proj=mkProj(cx,cy,R,52,28);
 ctx.clearRect(0,0,W,H);
 ctx.beginPath();ctx.arc(cx,cy,R,0,6.29);ctx.fillStyle='#14333b';ctx.fill();
 ctx.strokeStyle='#ede8d6aa';ctx.lineWidth=2;ctx.stroke();
 landDots(proj,1.7,1.7,2,.75); graticule(proj,20);
 const A=[62,23],B=[64.5,31.5]; // 区域示意锚点，非个体轨迹
 const pm=proj(63.2,27.2);
 if(pm){ctx.beginPath();ctx.arc(pm[0],pm[1],13,0,6.29);ctx.strokeStyle='#efcb94';ctx.lineWidth=2.5;ctx.stroke();
  ctx.beginPath();ctx.arc(pm[0],pm[1],3.5,0,6.29);ctx.fillStyle='#efcb94';ctx.fill()}
 // 北欧放大镜：同一正射投影放大，示意路线弧在此画
 const ix=545,iy=215,ir=150,iproj=mkProj(ix,iy,1050,63,27);
 if(pm){ctx.beginPath();ctx.moveTo(pm[0]+11,pm[1]-7);const la2=Math.atan2(pm[1]-iy,pm[0]-ix);ctx.lineTo(ix+ir*Math.cos(la2),iy+ir*Math.sin(la2));
  ctx.strokeStyle='#efcb9488';ctx.lineWidth=1.5;ctx.setLineDash([5,5]);ctx.stroke();ctx.setLineDash([])}
 ctx.save();ctx.beginPath();ctx.arc(ix,iy,ir,0,6.29);ctx.clip();
 ctx.fillStyle='#173a42';ctx.fillRect(ix-ir,iy-ir,ir*2,ir*2);
 landDots(iproj,.32,.75,2.2,.9,48,76,-12,72); graticule(iproj,5);
 const vec=([la,lo])=>[Math.cos(la*D)*Math.cos(lo*D),Math.cos(la*D)*Math.sin(lo*D),Math.sin(la*D)];
 const va=vec(A),vb=vec(B),om=Math.acos(Math.min(1,Math.max(-1,va[0]*vb[0]+va[1]*vb[1]+va[2]*vb[2])));
 const arcPt=t=>{const s=Math.sin(om)||1,a=Math.sin((1-t)*om)/s,b=Math.sin(t*om)/s;
  const v=[a*va[0]+b*vb[0],a*va[1]+b*vb[1],a*va[2]+b*vb[2]];
  const p=iproj(Math.asin(v[2])/D,Math.atan2(v[1],v[0])/D);
  return p?[p[0],p[1]-Math.sin(t*Math.PI)*52]:null};
 ctx.strokeStyle='#efcb94';ctx.lineWidth=4.5;ctx.setLineDash([11,7]);ctx.beginPath();
 let pen=false;for(let i=0;i<=48;i++){const p=arcPt(i/48);if(p){pen?ctx.lineTo(p[0],p[1]):ctx.moveTo(p[0],p[1]);pen=true}else pen=false}
 ctx.stroke();ctx.setLineDash([]);ctx.restore();
 ctx.beginPath();ctx.arc(ix,iy,ir,0,6.29);ctx.strokeStyle='#efcb94';ctx.lineWidth=2.5;ctx.stroke();
 const pa=arcPt(0),pb=arcPt(1);
 ctx.textBaseline='middle';ctx.textAlign='center';
 const marker=(p,n)=>{ctx.beginPath();ctx.arc(p[0],p[1],11,0,6.29);ctx.fillStyle='#efcb94';ctx.fill();
  ctx.lineWidth=2.5;ctx.strokeStyle='#faf9ed';ctx.stroke();
  ctx.font='700 16px system-ui,sans-serif';ctx.fillStyle='#183231';ctx.fillText(n,p[0],p[1]+1)};
 if(pa)marker(pa,'1'); if(pb)marker(pb,'2');
 ctx.font='600 20px system-ui,sans-serif';ctx.textAlign='left';ctx.fillStyle='#faf9ed';
 ctx.fillText('1 芬兰草甸（S1 示意）',ix-132,iy+ir+34);
 ctx.fillText('2 卡累利阿湖区（示意段）',ix-132,iy+ir+66);
 ctx.textAlign='center';ctx.font='19px system-ui,sans-serif';ctx.fillStyle='#e2e6db';
 ctx.fillText('地球总览 · 北欧放大（示意）',cx,H-22);
 ctx.font='17px system-ui,sans-serif';
 ctx.fillText('示意路线 · 非 3104 真实轨迹 · 非跨洲航线全程',ix,H-22,ir*2+40);
 globeDrawn=true;
}
let routesOpen=false;
function setRoutes(open,restoreFocus=true){
 if(routesOpen===open)return;
 routesOpen=open;
 el('routesBackdrop').hidden=!open;
 hudSync();
 el('routes').setAttribute('aria-expanded',String(open));
 document.querySelectorAll('header,footer').forEach(n=>n.inert=open);
 const willArrive=!open&&arrivalPending; // 关路线即补弹抵达:跳过焦点/duck瞬切,直达抵达面板
 if(!willArrive)audioSync(); // 面板开合即时压低/恢复,不等tick
 if(open){keys.clear();touch.clear();if(!globeDrawn)drawGlobe();chapCache=-1;chapSync();el('routesClose').focus()}
 else if(willArrive){arrivalPending=false;showArrival()}
 else if(restoreFocus)el('routes').focus();
}
el('routes').onclick=()=>setRoutes(!routesOpen);
el('routesClose').onclick=()=>setRoutes(false);
el('routesBackdrop').onclick=e=>{if(e.target===el('routesBackdrop'))setRoutes(false)};
el('route3104').onclick=()=>{arrivalPending=false;setRoutes(false,false);enterEscort();document.activeElement?.blur()}; // 先清抵达排队,防关路线面板瞬间闪弹
el('chap3').onclick=()=>{arrivalPending=false;setRoutes(false,false);enterEscort();document.activeElement?.blur()}; // 与「开始伴飞」同一入口
el('chap2').onclick=()=>{arrivalPending=false;setRoutes(false,false);enterEscort(true);document.activeElement?.blur()}; // S2爬升(示意):低空爬升衔接S3,起飞不在3104记录内
el('chap1').onclick=()=>{arrivalPending=false;setRoutes(false,false);el('ecoBird').value='barnacle-goose';startWild(1);el('ecoBird').focus()}; // S1 芬兰草甸样板:切白颊黑雁模拟群飞,样板标注常显至退出/换物种,焦点落物种下拉可播报
el('chap4').onclick=()=>{arrivalPending=false;setRoutes(false,false);startWild(4);document.activeElement?.blur()}; // S4 鸟群:复用自由群飞,模拟标注常显至退出
el('chap5').onclick=()=>{arrivalPending=false;setRoutes(false,false);startNight(0);document.activeElement?.blur()}; // S5直达夜航段起点(示意18:45起),不要求先飞完S3;同一示意段几何复用
el('chap6').onclick=()=>{arrivalPending=false;setRoutes(false,false);startNight(NIGHT_S6_P);document.activeElement?.blur()}; // S6直达黎明降落段(夜航段90%处),飞到终点抵达面板正常,再飞一次回S3
// 抵达面板（集成第四片）：终点自动弹；与路线面板互斥（路线面板开着时排队，关路线面板后补弹）。
// 科研数字出处：项目研究报告主结论（Movebank 真轨迹）——六物种科研统计口径：
// 追踪 409 只、检出 283 只、入圈 5,184 次；虚假繁荣未确认、无跨物种稳健去重区间
// （仅 1h 窗口六物种全优于不去重，2h 已劣）。与 3104 单个体体验示意段隔离，
// 非 3104 个体数据；示意段非真实轨迹，不以示意飞行冒充真实观测。
// 入圈为真轨迹模拟站统计、含重复计数，非野外实测入圈数。
function setArrival(open,restoreFocus=true){
 if(arrivalOpen===open)return;
 arrivalOpen=open;
 el('arrivalBackdrop').hidden=!open;
 hudSync();
 document.querySelectorAll('header,footer').forEach(n=>n.inert=open);
 audioSync(); // 面板开合即时 duck/恢复;抵达时振翅已停(终点暂停),底噪低音量保留
 if(open){keys.clear();touch.clear();el('arrivalRefly').focus()}
 else if(restoreFocus)el('fly').focus(); // 焦点回「继续伴飞」:空格即重飞,不落escort按钮误退伴飞
}
function showArrival(){
 if(!escort||escortS<ESCORT_LEN)return;
 if(routesOpen){arrivalPending=true;return} // 两面板不叠开
 // 示意段小结由现有航线参数算出:全长 ESCORT_LEN;时长按 escortStep 速度剖面(75 m/s,末400m减速至15%)积分
 const dur=(ESCORT_LEN-400)/75+(400/75)*Math.log(400/60)+60/11.25;
 el('arrivalKicker').textContent=night?'S6 黎明降落（示意）· 夜航示意段终点':'S3 黄昏伴飞 · 示意段终点';
 const entryMins=Math.round(escortDay(nightEntryP)*60)%1440,entryClock=[Math.floor(entryMins/60),entryMins%60].map(v=>String(v).padStart(2,'0')).join(':');
 el('arrivalSummary').textContent=night
  ?(nightEntryP>0
   ?'S6 章节直达 · 自夜航示意段约 '+Math.round(nightEntryP*100)+'% 处（示意太阳时 '+entryClock+'（次日））进入 · 本次飞约 '+((ESCORT_LEN*(1-nightEntryP))/1000).toFixed(1)+' km · 抵达示意太阳时 06:30（黎明）；夜航示意段全长约 '+(ESCORT_LEN/1000).toFixed(1)+' km（同一示意段几何复用），本次未飞完整夜航段'
   :'夜航示意段全长约 '+(ESCORT_LEN/1000).toFixed(1)+' km（同一示意段几何复用）· 伴飞约 '+Math.round(dur)+' 秒 · 示意太阳时 18:45 → 次日 06:30（暗夜→黎明）')
  :'示意段全长约 '+(ESCORT_LEN/1000).toFixed(1)+' km · 伴飞约 '+Math.round(dur)+' 秒 · 示意太阳时 16:30 → 18:45（黄昏→暮光）';
 el('arrivalChapter').textContent=night
  ?'夜航段为同一示意段几何复用，非真实轨迹回放、非3104个体数据、不是跨洲航线，不冒充完整 11 小时夜航已实现或真实观测；私有轨迹不入公开仓。3104 白额雁是体验首例、非唯一。「再飞一次」回到 S3 黄昏段重飞。'
  :'本段为示意段，非真实轨迹回放，私有轨迹不入公开仓；3104 白额雁是体验首例、非唯一。章节衔接：点「继续夜航 · S5→S6（示意）」进入月落后暗夜→黎明降落（同一示意段几何复用，非真实轨迹、非3104个体数据、不是跨洲航线）。';
 el('arrivalNight').hidden=night; // 夜航终点不再显示继续夜航,防循环;Tab 圈选择器已排除 hidden
 setArrival(true);
}
el('arrivalRefly').onclick=()=>{setArrival(false,false);toggleEscortPause();document.activeElement?.blur()}; // 复用现有重飞(终点暂停态空格同款;夜航终点亦回 S3)
el('arrivalNight').onclick=()=>{enterNight();document.activeElement?.blur()};
el('arrivalRoutes').onclick=()=>{setArrival(false,false);setRoutes(true)}; // 返回地球/路线总览:关抵达面板,打开路线选择面板
el('arrivalClose').onclick=()=>setArrival(false); // 关闭:留在终点画面自由看,空格或「继续伴飞」可重飞
el('arrivalBackdrop').onclick=e=>{if(e.target===el('arrivalBackdrop'))setArrival(false)};
if(new URLSearchParams(location.search).get('routes')==='1')setRoutes(true); // 主站「地球·迁徙路线总览/返回地球」直达:落地自动打开地球总览面板
function lapse(on){if(on)exitEscort();cycle=on;el('cycle').ariaPressed=String(on);el('cycle').textContent=on?'暂停':'延时';invalidate()}
function setHour(value){exitEscort();day=value;lapse(false)}
el('hour').oninput=e=>escort?escortSeek(+e.target.value):setHour(+e.target.value); // 伴飞中段内定位不退出;非伴飞原行为
el('cycle').onclick=()=>lapse(!cycle);
el('cloud').onclick=()=>pose([5900,3100,2300,-1.18,-.16]);
el('dusk').onclick=()=>setHour(18.75);
el('sun').onclick=()=>setHour(12);
onkeydown=e=>{
 if(e.code==='Escape'&&arrivalOpen){e.preventDefault();setArrival(false);return}
 if(e.code==='Tab'&&arrivalOpen){
  const btns=[...el('arrivalPanel').querySelectorAll('button:not([disabled]):not([hidden])')]; // 夜航终点隐藏的继续夜航按钮不进 Tab 圈
  const i=btns.indexOf(document.activeElement);
  e.preventDefault();
  btns[(i+(e.shiftKey?-1:1)+btns.length)%btns.length].focus();
  return;
 }
 if(arrivalOpen)return; // 面板开时空格/WASD不作用于画面(按钮自身空格/回车不受影响)
 if(e.code==='Escape'&&routesOpen){e.preventDefault();setRoutes(false);return}
 if(e.code==='Tab'&&routesOpen){
  const btns=[...el('routesPanel').querySelectorAll('button:not([disabled])')];
  const i=btns.indexOf(document.activeElement);
  e.preventDefault();
  btns[(i+(e.shiftKey?-1:1)+btns.length)%btns.length].focus();
  return;
 }
 if(routesOpen)return;
 if(e.code==='Space' && !(e.target instanceof HTMLButtonElement)){e.preventDefault();if(!e.repeat)(escort?toggleEscortPause():play(!auto))}
 if(wild&&e.code==='KeyG'&&!e.ctrlKey&&!e.metaKey&&!e.altKey){if(!e.repeat)glide();return}
 if((e.ctrlKey||e.metaKey||e.altKey)&&['KeyW','KeyS','KeyA','KeyD'].includes(e.code))return; // 修饰组合键不入 keys 防卡键,也不落入下行误退伴飞
 if((wild||escort)&&['KeyW','KeyS','KeyA','KeyD'].includes(e.code)){holdKey(e.code);return} // 伴飞中 WASD 为键盘相机(escortKeys),不退出伴飞;非伴飞非群飞走下行原分支
 if(['KeyW','KeyS','KeyA','KeyD'].includes(e.code)){exitEscort();play(false);holdKey(e.code)}
};
onkeyup=e=>keys.delete(e.code);
onblur=()=>{keys.clear();touch.clear()};
function altitude(f){if(wild){wild.h=clamp(wild.h*f,300,1500);targetHeight=wild.h;invalidate();return}if(escort){escortHScale=clamp(escortHScale*f,.45,2.2);hudSync()}else{targetHeight=clamp(targetHeight*f,300,9000)}invalidate()}
canvas.onwheel=e=>{e.preventDefault();if(routesOpen||arrivalOpen)return;altitude(Math.exp(e.deltaY*.0013))};
canvas.onpointerdown=e=>{if(routesOpen||arrivalOpen)return;canvas.setPointerCapture(e.pointerId);touch.set(e.pointerId,e)};
canvas.onpointerup=canvas.onpointercancel=canvas.onlostpointercapture=e=>touch.delete(e.pointerId);
canvas.onpointermove=e=>{
 if(routesOpen||arrivalOpen)return;
 const prev=touch.get(e.pointerId);if(!prev)return;
 if(touch.size===2){
  const other=[...touch.values()].find(p=>p.pointerId!==e.pointerId);
  const span=p=>Math.max(1,Math.hypot(p.clientX-other.clientX,p.clientY-other.clientY));
  altitude(span(prev)/span(e));
 }else if(wild){
  wild.yaw+=(e.clientX-prev.clientX)*.004
  wild.h=clamp(wild.h-(e.clientY-prev.clientY)*1.2,300,1500)
 }else if(escort){
  escortYawOff+=(e.clientX-prev.clientX)*.004;
  escortPitchOff=clamp(escortPitchOff-(e.clientY-prev.clientY)*.003,-1.2,.45);
 }else{
  yaw+=(e.clientX-prev.clientX)*.004;
  pitch=clamp(pitch-(e.clientY-prev.clientY)*.003,-1.55,.24);
 }
 touch.set(e.pointerId,e);invalidate();
};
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
 const [meta,,horizonMap,lightMap,bounceMap,impAlb,impNrm,gndAlb,gndNrm,cloudVol]=await Promise.all([
  fetch('source.json').then(r=>r.json()),
  loadWasm(),
  loadMap('horizon'),
  loadMap('light'),
  loadMap('bounce'),
  loadMap('impostor_albedo'),
  loadMap('impostor_normal'),
  loadMap('ground_albedo'),
  loadMap('ground_normal'),
  loadMap('cloud_volume'),
 ]);
 const saved=location.hash.slice(1).split(',').map(Number);
 if([6,7].includes(saved.length)&&saved.every(Number.isFinite)&&Math.abs(saved[0])<=28500&&Math.abs(saved[1])<=28500&&Math.abs(saved[3])<1e5){
  pose(saved);altitude(1);h=targetHeight;pitch=clamp(pitch,-1.55,.24);day=clamp(saved[5],0,24);elapsed=clamp(saved[6]||0,0,1e6);
 }
 // Begin the first *verified* tile batch while the GPU pipelines are compiling.
 // No tile reaches the GPU until the usual atomic update inside frame().
 const grid=new WindowGrid(null,meta);
 const gpu=open_atlas(canvas,lite,horizonMap,lightMap,bounceMap,impAlb,impNrm,gndAlb,gndNrm,cloudVol);
 const ecology=import('../../flight-studio/ecology.mjs').catch(()=>null);
 grid.update(x,z);
 try { grid.atlas=await gpu; }
 catch(e){ for(const tile of grid.pending?.tiles??[])tile.controller.abort(); throw e; }
 const atlas=grid.atlas;
 const api=await ecology
 if(api){eco=api;grid.sampleLand=eco.sampleTile}
 if(new URLSearchParams(location.search).has('flock'))startWild()

 const bounce=el('bounce');
 bounce.onclick=()=>{
  const on=bounce.getAttribute('aria-pressed')!=='true';
  atlas.bounce(on);
  bounce.setAttribute('aria-pressed',String(on));
  invalidate();
 };
 addEventListener('keydown',e=>{
  if(!wild&&e.code==='KeyG'&&!routesOpen&&!arrivalOpen&&!e.repeat&&!e.ctrlKey&&!e.metaKey&&!e.altKey)bounce.click();
 });
 el('quality').onclick=e=>{
  if(e.ctrlKey||e.metaKey||e.shiftKey||e.altKey)return;
  e.preventDefault();
  const url=el('quality').href;
  lite=!lite;
  atlas.quality(lite);
  if(wild||escort)showBirds(wild?.id||"white-fronted-goose");
  clearTimeout(resize);
  size();atlas.resize(canvas.width,canvas.height);
  history.replaceState(null,'',url);
  qualityLabel();
  el('quality').hash=location.hash;
  invalidate();
 };
 addEventListener('resize',()=>{
  clearTimeout(resize);
  resize=setTimeout(()=>{size();atlas.resize(canvas.width,canvas.height);invalidate()},150);
 });
 const [lat,lon]=meta.center, cos=Math.cos(lat*Math.PI/180);
 let last=0,waiting=false,settle=8,parked=false;
 // Only an idle (not failed) renderer can wake. Do not integrate the time it spent asleep.
 wakeFrame=()=>{if(parked){parked=false;last=performance.now();requestAnimationFrame(frame)}};
 function frame(now){
  const dt=last?clamp((now-last)/1000,0,.15):0;
  if(!waiting&&!dirty&&settle<=0){
   if(!cycle&&!auto&&!(escort&&!escortPaused)&&!keys.size){parked=true;return}
   if(dt<(lite?1/25:1/60)){requestAnimationFrame(frame);return}
  }
  last=now;
  const zooming=Math.abs(targetHeight-h)>.5;
  h=zooming?h+(targetHeight-h)*(1-Math.exp(-dt*6)):targetHeight;
  // A fresh manual input starts with at most one nominal visual frame, even if the GPU
  // was busy before its first draw. Held movement and all timeline clocks retain their dt.
  const manualStart=firstManualAt!==null&&!auto&&!escort&&!wild&&keys.size;
  const moveDt=manualStart?clamp((performance.now()-firstManualAt)/1000,0,1/60):dt;
  if(manualStart&&!waiting&&moveDt>0)firstManualAt=null;
  const speed=waiting?0:clamp(h*.28,140,840)*moveDt;
  if(escort&&!waiting)escortStep(dt);
  const lift=Number(keys.has('KeyW'))-Number(keys.has('KeyS'))
  if(wild&&eco){
   if(auto&&!waiting)eco.fly(wild,dt,{turn:Number(keys.has('KeyD'))-Number(keys.has('KeyA')),lift,coast},eco.groundAt(grid,x,z))
   x=wild.x;z=wild.z;h=targetHeight=wild.h;yaw=wild.yaw
  }
  const forward=escort||wild?0:(auto?1:Number(keys.has('KeyW'))-Number(keys.has('KeyS'))),right=escort||wild?0:(Number(keys.has('KeyD'))-Number(keys.has('KeyA')));
  if((auto||cycle||(escort&&!escortPaused))&&!waiting)elapsed+=dt;
  if(cycle&&!waiting)day=(day+dt*.5)%24;
  el('hour').value=day;
  const minutes=Math.round(day*60)%1440;
  el('time').textContent=[Math.floor(minutes/60),minutes%60].map(v=>String(v).padStart(2,'0')).join(':');
  x+=speed*(Math.sin(yaw)*forward+Math.cos(yaw)*right);
  z+=speed*(-Math.cos(yaw)*forward+Math.sin(yaw)*right);
  if(Math.max(Math.abs(x),Math.abs(z))>28500){if(!escort)play(false);x=clamp(x,-28500,28500);z=clamp(z,-28500,28500)}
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
  if(!dirty&&layer?.flock&&(escort||wild)){
   const heading=escort?escortPoint(escortS).yaw:yaw
   const active=escort?!escortPaused:auto
   const step=active?dt:0
   const steer=wild?wild.steer:previousHeading===null?0:eco.turn(previousHeading,heading)/Math.max(.001,dt*.44)
   previousHeading=heading
   layer.draw({w:canvas.width,h:canvas.height,alt:h,dt:step,steer,lift,coast,hover:wild?.hover,yaw:heading,look:yaw-heading,pitch,hour:day})
   if(wild){
    el('ecoText').textContent='迁徙季示意 · '+eco.habitat(eco.groundAt(grid,x,z))+' · '+(auto?wild.behavior||'巡航':'已暂停')+' · '+layer.flock.members.length+' 只 · A/D 转向 W/S 升降 G 滑翔'
   }
  }
  if(!dirty){status.hidden=true;canvas.dataset.ready='1';canvas.dataset.frames=String(Number(canvas.dataset.frames||0)+1)}
  if(dirty||zooming||cycle||auto||(escort&&!escortPaused)||keys.size){settle=lite?0:8}else if(settle>0){settle--}
  dirty=dirty||zooming;
  canvas.dataset.zooming=String(zooming);
  requestAnimationFrame(frame);
 }
 requestAnimationFrame(frame);
}
run().catch(e=>{status.textContent=String(e);console.error(e)});
