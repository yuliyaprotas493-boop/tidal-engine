const clock=ms=>new Date(ms).toISOString().slice(11,16)
export function voyageLog(points,route,notes,demo){
 const $=id=>document.getElementById(id)
 const start=+points[0].time,end=+points.at(-1).time
 const high=points.filter(p=>Number.isFinite(p.height)).sort((a,b)=>b.height-a.height)[0]
 const plot=$('journeyPlot'),ctx=plot.getContext('2d')
 const x=t=>14+360*(t-start)/(end-start),y=h=>96-76*h/(high?.height||1)
 const segments=points.slice(1).map((p,i)=>({ms:+p.time,speed:route.at(+p.time).speed,from:+points[i].time}))
 const fastest=segments.filter(s=>s.speed!=null).sort((a,b)=>b.speed-a.speed)[0]
 const moments=[{ms:start,note:demo?'示范起点':'首个定位'}]
 if(high)moments.push({ms:+high.time,note:'最高记录 · 椭球高 '+high.height.toFixed(1)+' 米'})
 if(fastest)moments.push({ms:fastest.from,note:'最快一段 · 均速 '+fastest.speed.toFixed(1)+' 公里/时'})
 for(const word of ['水面','森林','曙光']){
  const n=notes.find(n=>n.note.includes(word))
  if(n)moments.push(n)
 }
 const log=$('journeyMoments')
 log.replaceChildren()
 for(const m of moments.sort((a,b)=>a.ms-b.ms)){
  const btn=document.createElement('button')
  btn.textContent=clock(m.ms)+'　'+m.note
  btn.onclick=()=>{
   const slider=$('passageRange')
   slider.value=m.ms-start;slider.dispatchEvent(new Event('input'))
   $('passageToggle').click()
  }
  log.append(btn)
 }
 $('journeyTotal').textContent=route.km.toFixed(1)+' 公里 · '+Number(((end-start)/3600000).toFixed(2))+' 小时 · '+points.length+(demo?' 个模拟航点':' 次定位')
 $('journeyEnd').textContent=demo?'示范飞行结束':'最后一次定位，旅程仍未可知'
 return ms=>{
  $('journeyReport').hidden=ms!==end
  const i=points.findLastIndex(p=>+p.time<=ms)
  const a=points[i]
  $('journeyFix').textContent=(demo?'模拟航点 ':'最近定位 ')+(i+1)+' / '+points.length+'　'+clock(+a.time)+' UTC　'+(a.height==null?'高度缺失':'椭球高 '+a.height.toFixed(0)+' m')
  ctx.clearRect(0,0,388,112)
  ctx.lineWidth=2
  ctx.strokeStyle='#abc2c866';ctx.beginPath()
  points.forEach((p,j)=>{
   if(!Number.isFinite(p.height))return
   const draw=j&&Number.isFinite(points[j-1].height)&&p.time-points[j-1].time<=5400000
   ctx[draw?'lineTo':'moveTo'](x(+p.time),y(p.height))
  });ctx.stroke()
  for(const p of points){
   if(!Number.isFinite(p.height))continue
   ctx.fillStyle=+p.time<=ms?'#ffd599':'#96acb6'
   ctx.beginPath();ctx.arc(x(+p.time),y(p.height),3.5,0,Math.PI*2);ctx.fill()
  }
  ctx.fillStyle='#fff5df';ctx.fillRect(x(ms)-1,8,2,94)
 }
}

// 无三维加速时直接在同一张真实分类底图上追踪。轨迹尾迹只画已走过的部分。
export async function mapView(canvas,points){
 const image=new Image()
 image.src=new URL('land.png',import.meta.url).href
 await image.decode()
 const sheet=document.createElement('canvas')
 const w=sheet.width=image.width,h=sheet.height=image.height
 const c=sheet.getContext('2d'),g=canvas.getContext('2d')
 c.drawImage(image,0,0)
 const pixels=c.getImageData(0,0,w,h),data=pixels.data,codes=new Uint8Array(w*h)
 const palette={0:0x243644,10:0x204338,20:0x516548,30:0x7b895b,40:0xa99261,50:0x9a8476,60:0xb29c89,80:0x1b546b,90:0x547570}
 for(let i=0;i<codes.length;i++){
  const k=codes[i]=data[i*4],color=palette[k]??palette[0]
  data[4*i]=color>>16;data[4*i+1]=(color>>8)&255;data[4*i+2]=color&255
 }
 c.putImageData(pixels,0,0)
 const x=p=>(p.lon-15)*w/18,y=p=>(60-p.lat)*h/9
 const names={10:'森林',20:'灌丛',30:'草地',40:'农田',50:'建成区',60:'裸地',80:'水面',90:'湿地'}
 const coverAt=p=>names[codes[Math.floor(y(p))*w+Math.floor(x(p))]]||'地表未知'
 function render(p){
  if(canvas.width!==innerWidth||canvas.height!==innerHeight){canvas.width=innerWidth;canvas.height=innerHeight}
  const z=Math.max(innerWidth/800,innerHeight/640)
  g.fillStyle='#152b39';g.fillRect(0,0,innerWidth,innerHeight)
  g.save();g.translate(innerWidth/2,innerHeight*.46)
  g.scale(z,z);g.translate(-x(p),-y(p))
  g.drawImage(sheet,0,0)
  g.fillStyle='rgba(5,12,31,'+Math.max(0,Math.min(.5,-p.sun.up))+')'
  g.fillRect(0,0,w,h)
  g.strokeStyle='#ffdb91';g.lineWidth=2/z;g.beginPath()
  for(const [i,a] of points.entries()){
   if(+a.time>p.ms)break
   if(i&&a.time-points[i-1].time>5400000)g.moveTo(x(a),y(a))
   else g.lineTo(x(a),y(a))
  }
  g.lineTo(x(p),y(p));g.stroke()
  g.translate(x(p),y(p));g.scale(1/z,1/z);g.rotate(p.yaw)
  g.fillStyle='#fff9d6';g.strokeStyle='#091d2a';g.lineWidth=2
  g.beginPath();g.moveTo(0,-18);g.lineTo(12,12);g.lineTo(0,6);g.lineTo(-12,12);g.closePath()
  g.fill();g.stroke();g.restore()
  return coverAt(p)
 }
 return {coverAt,render}
}
