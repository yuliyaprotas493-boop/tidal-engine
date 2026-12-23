// 使用定位时间构建唯一时间轴。距离为大圆弧段之和。
const rad=Math.PI/180
const clamp=x=>Math.max(0,Math.min(1,x))
export function solar(ms,lat,lon){
 const d=new Date(ms),day=(ms-Date.UTC(d.getUTCFullYear(),0,1))/86400000
 const g=2*Math.PI*(day-.5)/365
 const eq=229.18*(.000075+.001868*Math.cos(g)-.032077*Math.sin(g)-.014615*Math.cos(2*g)-.040849*Math.sin(2*g))
 const dec=.006918-.399912*Math.cos(g)+.070257*Math.sin(g)-.006758*Math.cos(2*g)+.000907*Math.sin(2*g)-.002697*Math.cos(3*g)+.00148*Math.sin(3*g)
 const h=((day%1)*360+lon+eq/4-180)*rad,p=lat*rad
 return {up:Math.sin(p)*Math.sin(dec)+Math.cos(p)*Math.cos(dec)*Math.cos(h),
  az:Math.atan2(-Math.sin(h),Math.tan(dec)*Math.cos(p)-Math.sin(p)*Math.cos(h))}
}
export function passage(points,arc,gap){
 const legs=[]
 let km=0
 for(let i=1;i<points.length;i++){
  const a=points[i-1],b=points[i],dt=b.time-a.time
  if(!(dt>0))throw Error('定位时间未递增')
  const x=(b.lon-a.lon)*rad,p=a.lat*rad,q=b.lat*rad
  const length=dt>gap?0:12742.0176*Math.asin(Math.sqrt(clamp(Math.sin((q-p)/2)**2+Math.cos(p)*Math.cos(q)*Math.sin(x/2)**2)))
  const yaw=Math.atan2(Math.sin(x)*Math.cos(q),Math.cos(p)*Math.sin(q)-Math.sin(p)*Math.cos(q)*Math.cos(x))
  legs.push({a,b,dt,length,yaw,km});km+=length
 }
 return {km,at(ms){
  let i=legs.findIndex(l=>ms<=+l.b.time)
  if(i<0)i=legs.length-1
  const {a,b,dt,length,yaw,km}=legs[i],t=clamp((ms-a.time)/dt)
  if(dt>gap&&t>0&&t<1)return null
  const pos=t===0?a:t===1?b:arc(a,b,t)
  const next=legs[i+(t>.5?1:-1)]
  const delta=next&&next.dt<=gap&&dt<=gap?next.yaw-yaw:0
  // 相邻两段共用同一过弯时长，短航段前后两个弯互不覆盖。
  const span=Math.min(300000,dt*.5,(next?.dt??dt)*.5)
  const f=clamp(1-Math.min(t,1-t)*dt/span)
  const turn=.5-.5*Math.cos(f*Math.PI*.5)
  const lean=Math.sin(f*Math.PI*.5)**2
  const bend=Math.atan2(Math.sin(delta),Math.cos(delta))
  return {...pos,km:km+length*t,observed:t===0||t===1,speed:dt<=gap?length*3600000/dt:null,
   yaw:yaw+bend*turn,bank:bend*(t>.5?1:-1)*lean*2,sun:solar(ms,pos.lat,pos.lon)}
 }}
}

// 只从指定原始档案提取候选定位。最终仍须通过完整 23 点摘要核对。
export async function readPassage(file,parse){
 const bytes=await file.arrayBuffer()
 const digest=async data=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',data)),b=>b.toString(16).padStart(2,'0')).join('')
 if(!globalThis.crypto?.subtle)throw Error('请通过 localhost 或 HTTPS 验证记录')
 let text=new TextDecoder().decode(bytes)
 if(text.startsWith('event-id,visible,timestamp,')){
  if(await digest(bytes)!=='a082db589c27564fe79f872ede02fedf84bc084afd4c59e5cd002a382893759b')throw Error('原始档案版本不匹配，请使用核验过的 3104 摘录')
  const rows=[]
  for(const line of text.split('\n')){
   if(!line.includes('"3104"'))continue
   const a=line.split(',',13)
   if(a[12]!=='"3104"'||a[9]!=='"gps"'||a[10]!=='"Anser albifrons"'||a[1]!=='true')continue
   const time=Date.parse(a[2].replace(' ','T')+'Z')
   if(time>=Date.UTC(2014,8,30,17)&&time<Date.UTC(2014,9,1,4,1))rows.push([time,+a[4],+a[3],+a[6]])
  }
  text=JSON.stringify(rows.sort((a,b)=>a[0]-b[0]))
 }
 const result=parse(text)
 if(await digest(new TextEncoder().encode(JSON.stringify(result.rows)))!=='c173eaa69ce7991a3228418802cf18547174cbba301bce58661f25f990cf53ef')throw Error('未通过 3104 原始片段校验')
 return result
}

// 只报告沿估算路径连续采到的地表，短暂跳色不产生叙事。
export function fieldNotes(route,start,end,coverAt){
 const notes=[]
 let run=0,last='',night=false
 for(let ms=start;ms<=end;ms+=60000){
  const p=route.at(ms)
  if(!p){run=0;last='';continue}
  const cover=coverAt(p)
  run=cover===last?run+1:1;last=cover
  let note=''
  if(run===4&&cover!=='地表未知')note='连续四次分钟取样经过'+cover
  if(p.sun.up<-.21&&!night){night=true;note='太阳已低于地平线约 12°，进入深夜光照区间'}
  if(night&&p.sun.up>-.105){night=false;note='曙光出现，太阳回到地平线下约 6°'}
  if(Math.abs(p.bank)>.55&&Math.abs(p.bank)<.9)note=p.bank>0?'估算航向向右调整':'估算航向向左调整'
  if(note&&notes.at(-1)?.note!==note)notes.push({ms,note})
 }
 return notes
}

// 独立的波罗的海内陆教学路线，不从任何个体定位重采样。
export function teachingRoute(){
 return [[59,26,500],[58.3,25.2,790],[57.6,24.8,1120],[56.96,24.11,650],
  [56.4,24,680],[55.9,23.6,960],[55.2,23.1,1350],[54.7,22.4,800],
  [54,22,560],[53.5,21.6,450],[52.9,21,530],[52.2,20.6,430]].map(([lat,lon,height],i)=>
   ({lat,lon,height,time:new Date(Date.UTC(2014,8,30,17+i))}))
}

// 只在相邻的有效测量之间引导镜头，绝不把镜头高度当作离地测量。
export function flightProfile(arr,ms){
 const i=arr.findLastIndex(p=>+p.time<=ms)
 if(i<0)return null
 const a=arr[i],b=arr[i+1]
 if(ms===+a.time)return a.height??null
 if(!b||b.time-a.time>5400000||!Number.isFinite(a.height)||!Number.isFinite(b.height))return null
 const t=(ms-a.time)/(b.time-a.time)
 return a.height+(b.height-a.height)*t*t*(3-2*t)
}

// 记录时间按倍速推进，鸟的骨骼使用真实经过的秒数。拖动和后台恢复不补帧。
export function flightClock(rate){
 let last=null,travel=0,seconds=0
 function advance(now){
  if(last!==null){
   const elapsed=Math.max(0,now-last)
   travel+=elapsed*rate
   seconds+=elapsed/1000
  }
  last=Math.max(last??now,now)
 }
 return {
  rate(value,now){
   if(last!==null)advance(now)
   rate=value
  },
  reset(){last=null;travel=seconds=0},
  read(now,flightLimit=Infinity){
   advance(now)
   // A playable challenge must not finish while its pilot/companions are waiting for the GPU.
   // Scale the already rate-weighted travel, including any mid-frame rate change. Unbounded
   // callers keep exact wall-time playback for the scientific timeline and authored tours.
   const handled=Math.min(seconds,flightLimit)
   const step={travel:handled===seconds?travel:travel*(handled/seconds),seconds:Math.min(handled,1)}
   travel=seconds=0
   return step
  }
 }
}

// 相对镜头朝向，左右转动不会改写航点或航速。
export function escortCamera(){
 const camera={side:0,pitch:-.09,range:1}
 const goal={...camera}
 const limit=(v,a,b)=>Math.min(b,Math.max(a,v))
 return {
  camera,
  aim(side,pitch,range){Object.assign(goal,{side,pitch,range})},
  drag(dx,dy,orbit=false){
   goal.side=orbit?goal.side+dx:limit(goal.side+dx,-1.55,1.55)
   goal.pitch=limit(goal.pitch+dy,orbit?-.82:-.38,orbit ? .24:.015)
  },
  zoom(factor){goal.range=limit(goal.range*factor,.66,1.65)},
  step(dt,snap){
   const f=snap?1:1-Math.exp(-8*dt)
   let moving=false
   for(const k of Object.keys(camera)){
    camera[k]+=(goal[k]-camera[k])*f
    if(Math.abs(camera[k]-goal[k])<.0001)camera[k]=goal[k]
    else moving=true
   }
   return moving
  }
 }
}

// 在地理网格内给每簇树固定位置。先剔除不可见区域，再上传实例坐标。
export const groveCapacity=161*161
function jitter(x,y){
 let n=Math.imul(x,0x1f123bb5)^Math.imul(y,0x5f356495)
 n=Math.imul(n^(n>>>16),0x45d9f3b)
 // 给单精度坐标留出边界，避免在显卡上取整到相邻格。
 return .005+.99*((n^(n>>>16))>>>0)/4294967296
}
export function visibleGroves(out,codes,width,height,u,v,sx,sy,yaw,pitch,roll,aspect,eye,radius=2.57,sample,alpine=false){
 const cols=alpine?4800:31000,rows=alpine?5600:28000
 const east=Math.sin(yaw),north=Math.cos(yaw)
 const cp=Math.cos(pitch),sp=Math.sin(pitch)
 const cr=Math.cos(roll),sr=Math.sin(roll)
 const f=Math.tan(.33),fx=f*aspect
 const cx=Math.floor(u*cols),cy=Math.floor(v*rows)
 let n=0
 // 高程在 0–510 米之间。预留树冠宽度、曲率和滚转引起的投影偏差。
 const below=eye*.001-(alpine?1.52:.55)
 const zMax=radius*cp+Math.max(0,-sp)*(eye*.001+.02)
 if(below*cp+sp*radius>zMax*f+.04+radius*Math.abs(sr))return 0
 const extentX=Math.min(80,Math.ceil(radius*sx*cols)+1)
 const extentY=Math.min(80,Math.ceil(radius*sy*rows)+1)
 const limit=(radius+.08)**2,cellX=1/(cols*sx),cellY=1/(rows*sy)
 // Clip whole column ranges to the same horizontal frustum used below. Expand
 // each plane by a jitter cell; the original per-tree checks remain authoritative.
 const flank=cp*fx+Math.abs(sr)*Math.abs(sp)
 const fringe=Math.max(0,-sp)*(eye*.001+.02)*fx+.04+Math.abs(sr)*eye*.001
 const ax=north*cr-east*flank,ay=-east*cr-north*flank
 const bx=-north*cr-east*flank,by=east*cr-north*flank
 const ca=fringe+Math.max(0,-ax)*cellX+Math.max(0,-ay)*cellY
 const cb=fringe+Math.max(0,-bx)*cellX+Math.max(0,-by)*cellY
 for(let i=cx-extentX;i<=cx+extentX;i++){
  const dx0=(i/cols-u)/sx
  if(Math.abs(dx0)>radius+.05)continue
  let lo=cy-extentY,hi=cy+extentY
  // A guard row protects rounding at tangent and nearly parallel boundaries.
  if(Math.abs(ay)>1e-8){
   const j=(v+sy*(ca-ax*dx0)/ay)*rows
   if(ay>0)hi=Math.min(hi,Math.ceil(j)+1);else lo=Math.max(lo,Math.floor(j)-1)
  }
  if(Math.abs(by)>1e-8){
   const j=(v+sy*(cb-bx*dx0)/by)*rows
   if(by>0)hi=Math.min(hi,Math.ceil(j)+1);else lo=Math.max(lo,Math.floor(j)-1)
  }
  for(let j=lo;j<=hi;j++){
   const dy0=(j/rows-v)/sy
   if(dx0*dx0+dy0*dy0>limit||dx0*east+dy0*north<-.07)continue
   const a=(i+jitter(i,j))/cols,b=(j+jitter(i+8,j+8))/rows
   const dx=(a-u)/sx,dy=(b-v)/sy
   const front=dx*east+dy*north
   if(front<0||dx*dx+dy*dy>radius*radius+.0051)continue
   const right=dx*north-dy*east
   const depth=front*cp+Math.max(0,-sp)*(eye*.001+.02)
   const low=below*cp+front*sp
   if(low*cr+right*sr>depth*f+.04)continue
   if(Math.abs(right*cr)>depth*fx+.04+Math.abs(sr)*(eye*.001+front*Math.abs(sp)))continue
   if((sample?.(a,b)||codes[Math.floor((1-b)*height)*width+Math.floor(a*width)])!==10)continue
   out[2*n]=a;out[2*n+1]=b;n++
  }
 }
 return n
}

// 高度趋势只驱动演绎姿态。用前后各两分钟缓和航点处的变化。
export function flightEffort(points,ms){
 const a=flightProfile(points,ms-120000),b=flightProfile(points,ms+120000)
 if(!Number.isFinite(a)||!Number.isFinite(b)||flightProfile(points,ms)==null)return 0
 return Math.tanh((b-a)/32)
}

// 教学风场。纹理偏移的负导数为风速，按航向分解，不修改地速或定位。
export function passageWind(hours,yaw){
 const t=hours*1.7,b=hours*2.4
 const east=3.8+10*Math.cos(t),north=-1.2+9*Math.sin(b)
 const cross=east*Math.cos(yaw)-north*Math.sin(yaw)
 const tail=east*Math.sin(yaw)+north*Math.cos(yaw)
 return {x:-3.8*hours-10*Math.sin(t)/1.7,y:1.2*hours+9*(Math.cos(b)-1)/2.4,
  cross,tail,label:Math.abs(cross)>Math.abs(tail)?(cross>0?'左侧来风':'右侧来风'):tail>0?'顺风':'逆风'}
}

// Shared per-bird pose in visual time, not an observation. Keep the public scenario's
// wind direction fixed in world space. Do not introduce a new clock or sample a second rig.
function wingStroke(i,t,side,windFactor,bank,effort,out){
 const load=Math.max(-1,Math.min(1,effort-.3*windFactor))
 const glide=(1-Math.max(0,load))*(1-Math.min(1,Math.abs(bank)))*
  clamp((Math.sin(.91*t+side*.45)-.55+.22*Math.max(0,-load))*3)
 const phase=t*(21+i*.16)+i*2.4
 const wave=Math.sin(phase),beat=wave*(.56-.09*windFactor)*(1-.92*glide)*(1+.14*load)
 if(out){out.wave=wave;out.beat=beat;out.phase=phase;out.glide=glide;out.glideTime=t+.083*i}
 return beat
}
export function wildWingStroke(bird,time,weather,out={}){
 if(weather?.source!=='teaching-simulation')return null
 const tail=weather.windEastMps*Math.sin(bird.heading)+weather.windNorthMps*Math.cos(bird.heading)
 if(!Number.isFinite(tail)||!Number.isFinite(bird.bank))return null
 const i=bird.id
 wingStroke(i,time-.29*Math.ceil(i/2),i===0?0:i%2?1:-1,Math.tanh(tail/8),bird.bank,bird.climbPower??0,out)
 return out
}

// The original scripted escort keeps exactly the same layout and wing stroke.
export function escortSlot(i,time,wind,bank,effort=0){
 const row=Math.ceil(i/2),side=i===0?0:i%2?1:-1
 const t=time-.29*row,phase=i*2.4,factor=Math.tanh(wind.tail/8)
 const spacing=2.55+.28*factor
 const sway=Math.sin(t*.83+phase)
 const ahead=22-row*3.1+.37*Math.cos(t*.81+phase)
 return {
  x:side*row*spacing+.27*sway+ahead*(.012*wind.cross+.17*bank*(1-row*.13)),
  y:1.48-.63*row-.14*row*effort+.24*Math.sin(t*.97+phase)+side*row*bank*.28,z:-ahead,
  beat:wingStroke(i,t,side,factor,bank,effort,null)}
}

// Pixel density is independent of world simulation, flock size and the scene's frame budget.
// Manual raster tiers allocate physical pixels. Neither increases the automatic/low-end GPU budget.
export function flightResolution(cssWidth,cssHeight,dpr,deviceScale,mode='auto',inspect=false,relief=false){
 const width=Math.max(1,cssWidth),height=Math.max(1,cssHeight)
 const dpi=Math.max(1,Number(dpr)||1),base=Math.min(dpi,1600/width,Math.sqrt(1300000/(width*height)))
 const large=mode==='large',detail=Math.max(base,Math.min(dpi,3,(large?2880:2160)/Math.max(width,height),
  Math.sqrt((large?3686400:2073600)/(width*height))))
 const moving=base*Math.min(1,Math.max(.46,deviceScale))
 // Balanced keeps silhouettes legible on low-DPR screens; truly slow devices can still choose
 // the original throughput-first range. Never exceed the old automatic full-resolution budget.
 const scale=large||mode==='detail'||inspect?detail:mode==='speed'||relief?moving:
  Math.min(base,Math.max(moving,Math.min(.72,base),base*.63))
 return [Math.max(1,Math.round(width*scale)),Math.max(1,Math.round(height*scale))]
}

// Distinguish persistent overload at the bottom of the pixel budget from an isolated
// compile, resize, paused redraw, or hidden-tab gap. The regular governor proves headroom.
export function flightPixelRelief(){
 let pressure=0,active=false
 return (seconds,q)=>{
  if(!(seconds>0)||!Number.isFinite(seconds))return active
  const t=Math.min(seconds,.14)
  if(active){if(q>=.7){active=false;pressure=0}}
  else if(q<=.58&&seconds>1/16){pressure+=t;if(pressure>=3.5)active=true}
  else pressure=Math.max(0,pressure-2*t)
  return active
 }
}

// 连续轨道镜头，机位变化不改变航线与时钟。
export function tourShot(progress){
 const keys=[[0,0,-.09,1],[.12,.22,-.13,1.23],[.24,1.16,-.11,.82],
  [.38,0,-.23,1.36],[.52,-.21,-.045,1],[.66,-1.14,-.12,.81],
  [.79,-.16,-.24,1.29],[.91,.12,-.075,.79],[1,0,-.09,1]]
 const t=Math.max(0,Math.min(1,progress))
 const i=Math.max(1,keys.findIndex(k=>k[0]>=t)),a=keys[i-1],b=keys[i]
 const u=(t-a[0])/(b[0]-a[0])
 return [1,2,3].map(j=>a[j]+(b[j]-a[j])*u*u*(3-2*u))
}

// 短窗口识别持续卡顿。慢速恢复，避免单帧抖动引起画布反复分配。
export function flightBudget(){
 const scales=[1,.84,.7,.58,.46]
 let level=0,count=0,total=0,fast=0,slow=0,credit=0,wait=3,trial=0,lastHeavy=false
 return seconds=>{
  if(!(seconds>0&&Number.isFinite(seconds))){
   count=total=fast=slow=credit=trial=0;lastHeavy=false
   return scales[level]
  }
  total+=Math.min(.14,seconds)
  fast+=seconds<.025;slow+=seconds>.04
  if(++count===8){
   const heavy=total>.32
   if(heavy&&(slow>=3||lastHeavy)){
    // Consecutive expensive frames warrant an immediate downshift. A failed
    // upshift backs off rather than resizing the canvas every three seconds.
    if(trial>0)wait=Math.min(12,wait*2)
    level=Math.min(scales.length-1,level+(total>.72?2:1))
    trial=credit=0
   }else{
    if(trial>0&&(trial-=total)<=0)wait=3
    // A lone shader/streaming hitch is not a sustained GPU limit: count
    // genuinely fast frames, not the long hitch, towards upshift headroom.
    if(fast>=7&&total<.24)credit+=Math.min(total,fast*.022)
    else credit=Math.max(0,credit-total*2)
    if(level>0&&credit>wait){level--;credit=0;trial=1.2}
   }
   lastHeavy=heavy;count=total=fast=slow=0
  }
  return scales[level]
 }
}

// 独立教学航线，横越高塔特拉山。高度是镜头设计值。
// Public scenic flight, not an observation or an alternate 3104 track.
// The valley run is real-time. Its rise clears the timber belt before the
// camera reveals the high cirque; ordinary Tatra crossing is left intact.
export function meadowRoute(){
 const epoch=Date.UTC(2014,5,14,6,21)
 return [[0,0,1128],[5,59,1137],[11,139,1163],[19,260,1204],
  [32,479,1259],[49,802,1336],[63,1097,1412],[75,1361,1493]]
  .map(([t,m,height])=>({
   lat:49.218088-.886995*m/111195,lon:20.101272+.46178*m/72624,
   height,time:new Date(epoch+t*1000)
  }))
}
export function meadowShot(t){
 const ease=x=>{x=clamp(x);return x*x*(3-2*x)}
 const rise=ease((t-.045)/.42),turn=ease((t-.31)/.69)
 // Only this authored public shot: open beside the trunk, facing the cirque.
 // Preserve all coordinates and rejoin the original lens by 10.5 s of 75.
 const open=1-ease(t/.14)
 return [-.034+.124*rise-.235*turn+.20*open,.053-.079*rise+.052*turn-.035*open,1.19+.25*rise-.32*turn-.40*open]
}

export function tatraRoute(){
 return [[49.53,19.92,1510],[49.41,19.96,1850],[49.33,20.01,2410],
  [49.24,20.08,2790],[49.15,20.14,2760],[49.05,20.21,2100],[48.96,20.29,1770]]
  .map(([lat,lon,height],i)=>({lat,lon,height,time:new Date(Date.UTC(2014,8,30,5,15*i))}))
}

// 只在分类为建成区的像素内布置街区，按近到远的方环遍历。
export function townLots(out,codes,w,h,u,v,sx,sy,heading,aspect,radius,sample){
 const x0=Math.floor(u*w),y0=Math.floor((1-v)*h)
 const east=Math.sin(heading),north=Math.cos(heading)
 const rings=Math.ceil(radius*Math.max(w*sx,h*sy))+1
 let count=0
 function block(x,y){
  if(x<0||y<0||x>=w||y>=h)return
  const town=codes[y*w+x]===50
  if(!town&&!sample)return
  const dx=((x+.5)/w-u)/sx,dy=(1-(y+.5)/h-v)/sy
  const front=dx*east+dy*north,right=dx*north-dy*east
  if(front<-.25||Math.abs(right)>.75+Math.max(0,front)*aspect*.42||dx*dx+dy*dy>(radius+.28)**2)return
  const dense=town&&x>0&&x<w-1&&(codes[y*w+x-1]===50||codes[y*w+x+1]===50)
  // 同一地块共享巷道走向，沿巷留出间距，村落比城区更疏。
  const vertical=jitter(x,y)>.5
  const lane=2+Math.floor(jitter(x+31,y)*2)
  const scatter=dense ? .12 : .27
  for(let k=0;k<36&&count*4<out.length;k++){
   const col=k%6,row=Math.floor(k/6)
   const cross=vertical?col:row
   const seed=jitter(x*36+k,y)
   if(seed>(dense ? .84 : .43))continue
   const i=count*4
   const setback=cross===lane?-.12:cross===lane+1 ? .12 : 0
   const dx=scatter*(jitter(x*36+k,y+81)-.5)+(vertical?setback:0)
   const dy=scatter*(jitter(x*36+k,y+53)-.5)+(vertical?0:setback)
   out[i]=(x+(col+.5+dx)/6)/w
   out[i+1]=1-(y+(row+.5+dy)/6)/h
   if((sample?.(out[i],out[i+1])||codes[y*w+x])!==50)continue
   count++
   out[i+2]=jitter(y*36+k,x)
   out[i+3]=dense?1:0
  }
 }
 for(let r=0;r<=rings&&count*4<out.length;r++){
  for(let k=-r;k<=r;k++){
   block(x0+k,y0-r)
   if(r)block(x0+k,y0+r)
   if(Math.abs(k)<r){block(x0-r,y0+k);block(x0+r,y0+k)}
  }
 }
 return count
}

// 手飞独立积分，历史航点与挑战进度都留在接管前。
export function steerFlight(state,keys,seconds,alpine){
 const clamp=(x,a,b)=>Math.max(a,Math.min(b,x))
 const axis=(a,b)=>Number(keys.has(a))-Number(keys.has(b))
 const turn=axis('KeyD','KeyA'),lift=axis('KeyE','KeyQ')
 const [west,east,south,north]=alpine?[18.82,21.18,48.42,50.18]:[15.02,32.98,51.02,59.98]
 state.edge=false
 for(let remaining=Math.min(1,seconds);remaining>0;remaining-=.033){
  const dt=Math.min(.033,remaining)
  state.bank+=(turn-state.bank)*(1-Math.exp(-5*dt))
  state.yaw+=state.bank*dt*.85
  state.speed=clamp(state.speed+dt*axis('KeyW','KeyS')*82,8,420)
  state.altitude=clamp(state.altitude+lift*dt*145,70,4800)
  const arc=state.speed*dt/111195
  const lat=state.lat+Math.cos(state.yaw)*arc
  const lon=state.lon+Math.sin(state.yaw)*arc/Math.cos(state.lat*Math.PI/180)
  state.lat=clamp(lat,south,north)
  state.lon=clamp(lon,west,east)
  state.edge ||= state.lat!==lat||state.lon!==lon
 }
 state.effort=lift*.8
 return state
}

// Contact-shadow mask: one byte per ground texel, not per screen pixel.
// Remember the exact ordered, clipped stamp centres and the continuous lot widths.
// Do not compare input references: visible instances reuse and mutate typed arrays.
// Max compositing is unchanged; different order may repaint but cannot skip a change.
export function contactShadows(marks,alpine=false){
 // Store packed integer texel offsets (up to 512²−1), not global coordinates.
 let centers=new Int32Array(256),sizes=new Float64Array(64),lastTrees=-1,lastLots=-1
 const offsets=[],ink=[]
 for(let j=-4;j<=4;j++)for(let i=-4;i<=4;i++){
  const z=Math.max(0,1-(i*i+j*j)/18),v=Math.trunc(235*z*z)
  if(v){offsets.push(j*512+i);ink.push(v)}
 }
 function grow(a){const b=new a.constructor(a.length*2);b.set(a);return b}
 return function refresh(ox,oy,groves,n,plots,m){
  let total=0,nTrees=0,nLots=0,dirty=false
  function collect(points,count,stride){
   const sx=1/(alpine?174:1120),sy=1/(alpine?200:1000)
   for(let k=0;k<count*stride;k+=stride){
    const x=256+Math.round((points[k]-ox)/sx*200),y=256+Math.round((points[k+1]-oy)/sy*200)
    if(!(x>=5&&y>=5&&x<507&&y<507))continue
    const c=y*512+x
    if(total===centers.length)centers=grow(centers)
    if(centers[total]!==c){dirty=true;centers[total]=c}total++
    if(stride===4){
     if(nLots===sizes.length)sizes=grow(sizes)
     if(sizes[nLots]!==points[k+2]){dirty=true;sizes[nLots]=points[k+2]}nLots++
    }
   }
  }
  collect(groves,n,2);nTrees=total;collect(plots,m,4)
  if(!dirty&&nTrees===lastTrees&&nLots===lastLots)return false
  lastTrees=nTrees;lastLots=nLots;marks.fill(0)
  for(let k=0;k<nTrees;k++){
   const c=centers[k];for(let j=0;j<offsets.length;j++){const index=c+offsets[j],v=ink[j];if(marks[index]<v)marks[index]=v}
  }
  for(let k=0;k<nLots;k++){
   const c=centers[k+nTrees],w=.54+.23*sizes[k]
   for(let j=-4;j<=4;j++)for(let i=-4;i<=4;i++){
    const index=c+j*512+i,z=Math.max(0,1-(i*i/w+j*j)/18)
    marks[index]=Math.max(marks[index],235*z*z)
   }
  }
  return true
 }
}
