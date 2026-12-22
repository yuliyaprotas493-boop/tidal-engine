const test=require('node:test')
const assert=require('node:assert/strict')
const api=import('../experience/web/passage.mjs')
const point=(time,lon,lat=0)=>({time,lon,lat})
const linear=(a,b,t)=>point(a.time+t*(b.time-a.time),a.lon+t*(b.lon-a.lon),a.lat+t*(b.lat-a.lat))

test('回放按实际时长累计，实测与插值分开，倒拖不改累计距离',async()=>{
 const {passage}=await api
 const route=passage([point(0,0),point(1800000,1),point(5400000,1,1)],linear,5400000)
 assert.ok(Math.abs(route.km-222.39)<.01)
 assert.equal(route.at(1800000).observed,true)
 assert.equal(route.at(5400000).km,route.km)
 assert.equal(route.at(900000).observed,false)
 assert.equal(route.at(900000).lon,.5)
 assert.ok(Math.abs(route.at(1800001).yaw-route.at(1799999).yaw)<.001)
 assert.ok(route.at(900000).speed>route.at(3600000).speed)
})
test('断点不飞越、不计入里程，不生成地表事件',async()=>{
 const {passage,fieldNotes}=await api
 const route=passage([point(0,0),point(6600000,10)],linear,5400000)
 assert.equal(route.km,0)
 assert.equal(route.at(120000),null)
 assert.equal(route.at(6600000).observed,true)
 assert.ok(!fieldNotes(route,0,6600000,()=> '水面').some(n=>n.note.includes('水面')))
})
test('按经度计算日夜，保持地表提示跨帧一致',async()=>{
 const {solar,fieldNotes}=await api
 const ms=Date.UTC(2020,2,20,12)
 assert.ok(solar(ms,0,0).up>.99)
 assert.ok(solar(ms,0,180).up<-.99)
 const route={at:t=>({sun:{up:1},bank:0})}
 const notes=fieldNotes(route,0,600000,()=> '森林')
 assert.equal(notes.length,1)
 assert.equal(notes[0].ms,180000)
})
test('伪造数据不能进入历史航程',async()=>{
 const {readPassage}=await api
 await assert.rejects(readPassage(new Blob(['[]']),()=>({rows:[]})),/未通过/)
})

test('镜头参考高度逐段过渡，缺测不补，定位值不变',async()=>{
 const {flightProfile}=await api
 const a=[{time:0,height:500},{time:1000,height:900},{time:2000,height:null}]
 assert.equal(flightProfile(a,0),500)
 assert.equal(flightProfile(a,500),700)
 assert.equal(flightProfile(a,1000),900)
 assert.equal(flightProfile(a,1500),null)
 assert.equal(flightProfile(a,2000),null)
 assert.equal(flightProfile([a[0],{time:6000000,height:900}],3000000),null)
})
test('公开教学路线独立于历史定位，始终在底图范围内',async()=>{
 const {teachingRoute,passage}=await api
 const a=teachingRoute()
 assert.equal(a.length,12)
 assert.equal(a.at(-1).time-a[0].time,39600000)
 const route=passage(a,linear,5400000)
 for(let t=+a[0].time;t<=+a.at(-1).time;t+=60000){
  const p=route.at(t)
  assert.ok(p.lat>51&&p.lat<60&&p.lon>15&&p.lon<33)
 }
})

test('地形、分类和模拟材质的尺寸与通道符合着色器约定',()=>{
 const {readFileSync}=require('node:fs')
 const {join}=require('node:path')
 for(const [file,width,height,format=0] of [['relief.png',3072,2560],['land.png',3600,3000],['surface.png',1536,1536,2],['woodland.png',768,768,2]]){
  const bytes=readFileSync(join(__dirname,'../experience/web',file))
  assert.equal(bytes.subarray(0,8).toString('hex'),'89504e470d0a1a0a')
  assert.equal(bytes.readUInt32BE(16),width)
  assert.equal(bytes.readUInt32BE(20),height)
  assert.equal(bytes[24],8)
  assert.equal(bytes[25],format)
 }
})

test('帧间换速只影响切换后航程，振翅不跟随倍率',async()=>{
 const {flightClock}=await api
 const clock=flightClock(180)
 assert.deepEqual(clock.read(1000),{travel:0,seconds:0})
 clock.rate(1,1100)
 clock.rate(60,1200)
 const step=clock.read(1500)
 assert.equal(step.travel,36100)
 assert.equal(step.seconds,.5)
 clock.reset()
 assert.deepEqual(clock.read(90000),{travel:0,seconds:0})
 assert.deepEqual(clock.read(90500),{travel:30000,seconds:.5})
})
test('跟拍平滑过渡，环视和缩放有边界，减少动态直接到位',async()=>{
 const {escortCamera}=await api
 const r=escortCamera()
 r.aim(1.26,-.135,.76)
 assert.ok(r.step(.05,false))
 assert.ok(r.camera.side>0&&r.camera.side<1.26)
 r.drag(9,-9);r.zoom(.01)
 assert.equal(r.step(0,true),false)
 assert.deepEqual(r.camera,{side:1.55,pitch:-.38,range:.66})
 r.drag(-9,9);r.zoom(10);r.step(0,true)
 assert.deepEqual(r.camera,{side:-1.55,pitch:.015,range:1.65})
})

test('树丛筛选保留横竖屏及转弯时视野内的网格，排除水面',async()=>{
 const {visibleGroves,groveCapacity}=await api
 const out=new Float32Array(groveCapacity*2),codes=new Uint8Array(256)
 const sx=1/1120,sy=1/1000
 const count=(yaw,pitch,roll,aspect,eye)=>
  visibleGroves(out,codes,16,16,.5,.5,sx,sy,yaw,pitch,roll,aspect,eye)
 codes.fill(80)
 assert.equal(count(0,-.38,0,1.6,560),0)
 codes.fill(10)
 for(const [yaw,pitch,roll,aspect,eye] of [[0,-.18,0,1.6,560],[1.2,-.38,.057,.46,820],[-2.8,-.34,-.057,2,1450]]){
  const n=count(yaw,pitch,roll,aspect,eye)
  assert.ok(n>0&&n<groveCapacity/3)
  const cells=new Set()
  for(let k=0;k<n;k++){
   const a=out[k*2],b=out[k*2+1]
   cells.add((Math.floor(a*31000)-15500)+','+(Math.floor(b*28000)-14000))
  }
  // 独立投影网格中心，避开网格抖动和树梢可能跨越的视野边缘。
  let verified=0
  for(let i=-80;i<=80;i++)for(let j=-80;j<=80;j++){
   const x=(i+.5)/31000/sx,y=(j+.5)/28000/sy
   if(x*x+y*y>2.48**2)continue
   const f=x*Math.sin(yaw)+y*Math.cos(yaw),r=x*Math.cos(yaw)-y*Math.sin(yaw)
   const down=(eye-180)/1000
   const depth=f*Math.cos(pitch)-down*Math.sin(pitch)
   const up=-down*Math.cos(pitch)-f*Math.sin(pitch)
   const half=depth*Math.tan(.33)
   if(Math.abs(r*Math.cos(roll)+up*Math.sin(roll))+.07>half*aspect)continue
   if(Math.abs(up*Math.cos(roll)-r*Math.sin(roll))+.07>half)continue
   assert.ok(cells.has(i+','+j),'可见格丢失 '+[i,j])
   verified++
  }
  assert.ok(verified>10)
 }
})

test('伴飞姿态随高度趋势改变，缺测及跨缺口保持中性',async()=>{
 const {flightEffort}=await api
 const points=[{time:0,height:600},{time:1800000,height:950},{time:3600000,height:500}]
 assert.ok(flightEffort(points,900000)>.5)
 assert.ok(flightEffort(points,2700000)<-.5)
 assert.equal(flightEffort(points,0),0)
 points[1].height=null
 assert.equal(flightEffort(points,900000),0)
 assert.equal(flightEffort([points[0],{time:7200000,height:900}],3600000),0)
})

test('教学风场与云图位移方向一致，沿航向分量随转向反号',async()=>{
 const {passageWind}=await api
 for(let t=0;t<11;t+=.25){
  const w=passageWind(t,0),n=passageWind(t+.00001,0),r=passageWind(t,Math.PI)
  assert.ok(Math.abs((w.x-n.x)*1e5-w.cross)<.001)
  assert.ok(Math.abs((w.y-n.y)*1e5-w.tail)<.001)
  assert.ok(Math.abs(w.cross+r.cross)+Math.abs(w.tail+r.tail)<1e-10)
 }
})
test('七只同伴在极限转向及侧风下保持翼展间距，可重复取样',async()=>{
 const {passageWind,escortSlot}=await api
 for(let k=0;k<660;k++){
  const wind=passageWind(k/60,k*.2)
  for(const turn of [-1,0,1]){
   const at=i=>escortSlot(i,k*.1,wind,turn)
   const birds=Array.from({length:7},(_,i)=>at(i))
   assert.deepEqual(at(1),birds[1])
   for(const [i,a] of birds.entries()){
    assert.ok(a.z<-10&&Number.isFinite(a.beat))
    for(const b of birds.slice(i+1))assert.ok(Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z)>1.85)
   }
  }
 }
})

test('90 秒伴飞镜头连续，起止回到第三人称，不超出手动镜头范围',async()=>{
 const {tourShot}=await api
 assert.deepEqual(tourShot(0),[0,-.09,1])
 assert.deepEqual(tourShot(1),tourShot(0))
 let prev=tourShot(0)
 for(let k=1;k<=5400;k++){
  const shot=tourShot(k/5400),[a,p,r]=shot
  assert.ok(Math.abs(a)<=1.55&&p>=-.38&&p<=.015&&r>=.66&&r<=1.65)
  assert.ok(shot.every((x,i)=>Math.abs(x-prev[i])<.005))
  prev=shot
 }
})

test('短航段接长航段时过弯连续，左右倾斜回正，定位与里程不变',async()=>{
 const {passage}=await api
 const pts=[point(0,0),point(60000,.01),point(1860000,.01,.3)]
 const r=passage(pts,linear,5400000)
 const a=r.at(59999),b=r.at(60000),c=r.at(60001)
 assert.ok(Math.abs(a.yaw-c.yaw)<.001)
 assert.ok(Math.abs(a.bank-c.bank)<1e-7)
 assert.ok(Math.abs(r.at(30000).bank)<1e-9)
 assert.ok(Math.abs(r.at(90000).bank)<1e-9)
 assert.equal(b.lon,.01)
 assert.equal(b.lat,0)
 assert.ok(a.km<b.km&&b.km<c.km)
})

test('画质按窗口调整，偶发慢帧与暂停不降级，连续慢帧快速降级并逐级恢复',async()=>{
 const {flightBudget}=await api
 const read=flightBudget()
 const play=(n,dt)=>Array.from({length:n},()=>read(dt)).at(-1)
 read(.9)
 assert.equal(play(7,.016),1)
 play(7,.08)
 assert.equal(read(0),1)
 assert.equal(play(8,.12),.7)
 assert.equal(play(8,.12),.46)
 assert.equal(play(120,.016),.46)
 assert.equal(play(80,.016),.58)
 assert.equal(play(900,.016),1)
})
test('缩短林地绘制半径后保留相同的近景地理锚点',async()=>{
 const {visibleGroves,groveCapacity}=await api
 const out=new Float32Array(groveCapacity*2),codes=new Uint8Array(256).fill(10)
 function collect(radius){
  const n=visibleGroves(out,codes,16,16,.5,.5,1/1120,1/1000,.7,-.29,.03,1.6,560,radius)
  return new Set(Array.from({length:n},(_,i)=>out[2*i]+','+out[2*i+1]))
 }
 const full=collect(2.57),low=collect(1.79)
 assert.ok(low.size>100&&low.size<full.size)
 for(const cell of low)assert.ok(full.has(cell))
})

test('城镇仅按建成区布设，绘制上限有效，远景不延伸到水面',async()=>{
 const {townLots}=await api
 const w=3600,h=3000,codes=new Uint8Array(w*h).fill(80)
 const out=new Float32Array(4*128)
 const count=()=>townLots(out,codes,w,h,.5,.5,1/1120,1/1000,0,1.6,4)
 assert.equal(count(),0)
 for(let i=1491;i<=1498;i++)codes.fill(50,i*w+1796,i*w+1804)
 assert.equal(count(),128)
 for(let k=0;k<128;k++){
  const index=Math.floor((1-out[4*k+1])*h)*w+Math.floor(out[4*k]*w)
  assert.equal(codes[index],50)
 }
 const first=out.slice()
 count()
 assert.deepEqual(out,first)
})

test('塔特拉山为独立教学路线，地形与低地回放分开',async()=>{
 const {tatraRoute,teachingRoute}=await api
 const points=tatraRoute()
 assert.equal(+points.at(-1).time-points[0].time,5400000)
 assert.ok(points.every(p=>p.lat>48.4&&p.lat<50.2&&p.lon>18.8&&p.lon<21.2))
 assert.ok(teachingRoute().every(p=>p.lat>51))
 const data=require('node:fs').readFileSync(require('node:path').join(__dirname,'../experience/web/tatra.png'))
 assert.equal(data.readUInt32BE(16),1536)
 assert.equal(data.readUInt32BE(20),1536)
 assert.equal(data[25],0)
})

test('同伴在爬升和转向时缩短滑翔，下降时减少翼拍',async()=>{
 const {escortSlot}=await api
 const wing=(effort,bank)=>Math.abs(escortSlot(0,1.7,{tail:0,cross:0},bank,effort).beat)
 assert.ok(wing(1,0)>wing(-1,0))
 assert.ok(wing(-1,1)>wing(-1,0))
})

test('在线近景覆盖低地区域，跨越经纬边界时一次读取相邻四块',async()=>{
 const {coverWindow}=await import('../experience/web/local-ground.mjs')
 const {readFileSync}=require('node:fs'),{join}=require('node:path')
 const tiles=coverWindow(.5,2/3).tiles.map(t=>t.key).sort()
 assert.deepEqual(tiles,['56-23','56-24','57-23','57-24'])
 for(let y=51;y<60;y++)for(let x=15;x<33;x++){
  const b=readFileSync(join(__dirname,'../experience/web/landcover',y+'-'+x+'.png'))
  assert.equal(b.readUInt32BE(16),1500)
  assert.equal(b.readUInt32BE(20),1500)
 }
})
test('近景分类覆盖区域底图，林木和建筑中心避开水面',async()=>{
 const {visibleGroves,groveCapacity,townLots}=await api
 const out=new Float32Array(2*groveCapacity),codes=new Uint8Array(256)
 codes.fill(10)
 assert.equal(visibleGroves(out,codes,16,16,.5,.5,1/1120,1/1000,0,-.3,0,1.6,560,2.57,()=>80),0)
 codes.fill(50)
 assert.equal(townLots(out,codes,16,16,.5,.5,1/1120,1/1000,0,1.6,4,()=>80),0)
})

test('低飞跨格时峰值连续，平地与边缘保持高度',async()=>{
 const {terrainEnvelope}=await import('../experience/web/local-ground.mjs')
 const grid=new Float32Array(25).fill(.125)
 for(const x of [0,.5,1]) assert.equal(terrainEnvelope(grid,5,5,x,1),.25)
 grid[14]=1
 const height=x=>terrainEnvelope(grid,5,5,x,.5)
 assert.ok(Math.abs(height(.6-1e-8)-height(.6+1e-8))<1e-6)
 assert.equal(height(.6),1.125)
 assert.equal(height(.9),2)
})

test('地表渐入有界且窗口移动后源块仍对齐',async()=>{
 const {tileWeight,coverWindow}=await import('../experience/web/local-ground.mjs')
 assert.deepEqual([-.1,0,.425,.85,2].map(tileWeight),[0,0,.5,1,1])
 const a=coverWindow(1535/27000,.5),b=coverWindow(1537/27000,.5)
 assert.equal(b.left-a.left,96)
 for(const tile of a.tiles){
  const next=b.tiles.find(t=>t.key===tile.key)
  assert.equal(a.left+tile.x,b.left+next.x)
  assert.equal(tile.y,next.y)
 }
})

test('住宅沿巷道错落布置，转向后同一街区不重排',async()=>{
 const {townLots}=await api
 const w=3600,h=3000,codes=new Uint8Array(w*h)
 codes[1498*w+1800]=50
 const lots=new Float32Array(36*4)
 function layout(angle){
  const n=townLots(lots,codes,w,h,.5,.5,1/1120,1/1000,angle,1.6,4)
  return Array.from({length:n},(_,i)=>[lots[i*4]*w-1800,(1-lots[4*i+1])*h-1498])
 }
 const points=layout(0)
 assert.ok(points.length>5)
 assert.deepEqual(points,layout(.3))
 assert.equal(new Set(points.map(([x,y])=>Math.floor(x*6)+6*Math.floor(y*6))).size,points.length)
 for(const [x,y] of points)assert.ok(x>0&&y>0&&x<1&&y<1)
 assert.ok(new Set(points.map(([,y])=>y)).size>6)
})

test('手飞按时间积分，松键保留航向，暂停不移动',async()=>{
 const {steerFlight}=await api
 const init={lat:49,lon:20,yaw:0,speed:60,bank:0,altitude:1200}
 const a={...init},b={...init},keys=new Set(['KeyD','KeyE','KeyW'])
 steerFlight(a,keys,0,true)
 assert.deepEqual(a,{...init,edge:false,effort:.8})
 steerFlight(a,keys,1,true)
 for(let i=0;i<60;i++)steerFlight(b,keys,1/60,true)
 assert.ok(a.lon>20&&a.lat>49&&a.yaw>.5)
 assert.ok(Math.abs(a.yaw-b.yaw)<.012&&Math.abs(a.lon-b.lon)<.00004)
 assert.ok(Math.abs(a.altitude-1345)<.01&&Math.abs(a.speed-142)<.01)
 const heading=a.yaw
 steerFlight(a,new Set(),1,true)
 assert.ok(a.yaw>=heading&&a.bank<.01)
})

test('手飞限制在已加载地形内，低速与高空有界',async()=>{
 const {steerFlight}=await api
 const p={lat:59.97999,lon:26,yaw:0,speed:418,bank:0,altitude:4780}
 steerFlight(p,new Set(['KeyW','KeyE']),1,false)
 assert.equal(p.lat,59.98)
 assert.equal(p.edge,true)
 assert.equal(p.altitude,4800)
 assert.equal(p.speed,420)
 for(let i=0;i<40;i++)steerFlight(p,new Set(['KeyS','KeyQ']),1,false)
 assert.equal(p.speed,8)
 assert.equal(p.altitude,70)
})
