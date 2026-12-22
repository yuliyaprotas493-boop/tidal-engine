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
 return {coverAt,render,codes,width:w,height:h}
}

// 北向朝上。底图复用已经解码的地表数据，首次打开时才生成。
export function makeInset(canvas,points,route,world,alpine,center){
 const {codes,width,height}=world
 const lon=points.map(p=>p.lon),lat=points.map(p=>p.lat)
 const midX=center?.lon??(Math.min(...lon)+Math.max(...lon))/2
 const midY=center?.lat??(Math.min(...lat)+Math.max(...lat))/2
 const factor=Math.cos(midY*Math.PI/180)
 const span=center?(alpine ? .22:.48):Math.max(.01,(Math.max(...lon)-Math.min(...lon))*factor,Math.max(...lat)-Math.min(...lat))*1.22
 const size=canvas.width,scale=size/span
 const x=p=>size/2+(p.lon-midX)*factor*scale,y=p=>size/2-(p.lat-midY)*scale
 const bg=document.createElement('canvas')
 bg.width=bg.height=size
 const c=bg.getContext('2d'),g=canvas.getContext('2d')
 const pixels=c.createImageData(size,size)
 const colors={10:0x23453e,20:0x475a42,30:0x68704d,40:0x877451,50:0xad8660,60:0x928b83,80:0x153c55,90:0x45615d}
 const [west,north,dx,dy]=alpine?[18.8,50.2,2.4,1.8]:[15,60,18,9]
 for(let j=0;j<size;j++){
  const row=Math.floor((north-midY+(j-size/2)/scale)/dy*height)
  for(let i=0;i<size;i++){
   const col=Math.floor((midX-west+(i-size/2)/scale/factor)/dx*width)
   const rgb=col>=0&&col<width&&row>=0&&row<height?colors[codes[row*width+col]]:0
   const v=rgb||0x152b39,k=(j*size+i)*4
   pixels.data[k]=v>>16;pixels.data[k+1]=(v>>8)&255;pixels.data[k+2]=v&255;pixels.data[k+3]=255
  }
 }
 c.putImageData(pixels,0,0)
 c.fillStyle='#04122266';c.fillRect(0,0,size,size)
 const path=[]
 for(let i=0;i<points.length;i++){
  const a=points[i]
  if(i){
   const b=points[i-1]
   if(a.time-b.time>5400000)path.push(null)
   else for(let k=1;k<8;k++){
    const ms=+b.time+(a.time-b.time)*k/8
    path.push({...route.at(ms),ms})
   }
  }
  path.push({...a,ms:+a.time})
 }
 function trace(ctx,until,p){
  ctx.beginPath()
  let start=true
  for(const q of path){
   if(!q){start=true;continue}
   if(q.ms>until)break
   ctx[start?'moveTo':'lineTo'](x(q),y(q));start=false
  }
  if(!start&&p)ctx.lineTo(x(p),y(p))
  ctx.stroke()
 }
 c.strokeStyle='#fffc';c.lineWidth=4;c.setLineDash([7,6]);trace(c,Infinity)
 c.font='bold 25px system-ui';c.fillStyle='white'
 for(const [p,name] of [[points[0],'起'],[points.at(-1),'终']]){
  c.fillStyle='#fff';c.fillText(name,x(p)+(x(p)>size/2?-33:10),y(p)+8)
 }
 return (p,ms,zoom)=>{
  const scaleUp=zoom&&p?2:1
  g.save()
  const offset=a=>Math.min(size,Math.max(0,2*a-size/2))
  const left=scaleUp>1?offset(x(p)):0,top=scaleUp>1?offset(y(p)):0
  g.translate(-left,-top)
  g.scale(scaleUp,scaleUp)
  g.drawImage(bg,0,0)
  g.strokeStyle='#ffcb71';g.lineWidth=6;trace(g,ms,p?.manual?null:p)
  g.restore()
  g.font='bold 26px system-ui';g.fillStyle='white';g.fillText('北 ↑',12,30)
  if(!p)return
  g.save();g.translate(x(p)*scaleUp-left,y(p)*scaleUp-top);g.rotate(p.yaw)
  g.beginPath();g.moveTo(0,-19);g.lineTo(13,13);g.lineTo(0,7);g.lineTo(-13,13);g.closePath()
  g.strokeStyle='#091929';g.lineWidth=5;g.stroke();g.fillStyle='#ffdf88';g.fill()
  g.restore()
 }
}

// 相册仅驻留本标签页。只在按下快门后复制已绘完的帧，不开启 preserveDrawingBuffer。
export function fieldAlbum(menu,tools,requestFrame,revisit){
 const take=document.createElement('button')
 take.id='fieldShutter';take.type='button';take.textContent='留影 P'
 take.title='记录下一幅实际画面，可在飞行菜单查看';take.setAttribute('aria-keyshortcuts','P')
 tools.insertBefore(take,tools.querySelector('figure'))
 const shelf=document.createElement('details')
 shelf.innerHTML='<summary>我的飞行手记（0）</summary><p><small>仅保存在本标签页，不上传。最多六张；刷新前可下载。照片记录模拟画面，不是鸟类实拍。</small></p><select style="max-width:100%" aria-label="选择观察照片" hidden></select><figure hidden style="margin:8px 0"><img alt="当时实际显示的伴飞画面" style="display:block;width:100%;max-height:40vh;object-fit:contain"><figcaption></figcaption></figure><div hidden><button type="button" data-jump>回到此时刻（暂停）</button> <a download style="color:#ffda9d;display:inline-block;padding:9px 5px">保存图片</a> <button type="button" data-remove>删除此张</button> <button type="button" data-back>返回飞行</button></div>'
 menu.append(shelf)
 const one=s=>shelf.querySelector(s),list=one('select'),image=one('img'),info=one('figcaption'),jump=one('[data-jump]'),save=one('a')
 const records=[]
 let generation=0,requested=false,encoding=false
 function refresh(){
  const x=records[list.selectedIndex]
  one('summary').textContent='我的飞行手记（'+records.length+'）'
  take.disabled=encoding||records.length>=6
  take.textContent=encoding?'记录中…':records.length>=6?'手记已满':records.length?'留影 P · '+records.length:'留影 P'
  list.hidden=one('figure').hidden=one('div').hidden=!x
  if(!x){image.removeAttribute('src');save.removeAttribute('href');return}
  image.src=x.url;save.href=x.url;save.download='潮汐重影-'+x.kind+'-'+new Date(x.ms).toISOString().replace(/:/g,'-')+'.jpg'
  jump.hidden=x.trip!==generation||!x.viewpoint
  info.textContent=x.note+(jump.hidden?'':' · 可回到这时刻；当时的画面以照片为准')
 }
 one('[data-back]').onclick=()=>menu.querySelector('#continueFlight')?.click()
 list.onchange=refresh
 jump.onclick=()=>{const x=records[list.selectedIndex];if(x?.trip===generation&&x.viewpoint)revisit(x)}
 one('[data-remove]').onclick=()=>{
  const i=list.selectedIndex;if(i<0)return
  const [x]=records.splice(i,1);list.remove(i)
  URL.revokeObjectURL(x.url);refresh()
 }
 take.onclick=()=>{if(take.disabled)return;requested=true;requestFrame()}
 return {take,get requested(){return requested},
  newTrip(){generation++;requested=false;refresh()},
  record(canvas,ms,kind,viewpoint){
   requested=false
   if(!canvas){take.textContent='无定位，未留影';return}
   if(encoding||records.length>=6)return
   const copy=document.createElement('canvas'),scale=Math.min(1,1280/Math.max(canvas.width,canvas.height))
   const w=copy.width=Math.max(1,Math.round(canvas.width*scale)),h=Math.max(1,Math.round(canvas.height*scale))
   copy.height=h+38
   const g=copy.getContext('2d'),stamp=new Date(ms).toISOString().slice(0,19).replace('T',' ')+' UTC'
   const note=stamp+' · '+kind,trip=generation
   encoding=true;refresh()
   try{
    g.drawImage(canvas,0,0,w,h)
    g.fillStyle='#10202a';g.fillRect(0,h,w,38);g.fillStyle='#fff'
    g.font='12px sans-serif';g.fillText(stamp,8,h+15,w-16);g.fillText(kind,8,h+31,w-16)
    copy.toBlob(blob=>{
     encoding=false
     if(!blob){refresh();take.textContent='留影失败，可重试';return}
     const x={ms,kind,note,trip,viewpoint,url:URL.createObjectURL(blob)}
     records.push(x);list.add(new Option(note));list.selectedIndex=records.length-1;refresh()
    },'image/jpeg',.84)
   }catch{encoding=false;refresh();take.textContent='留影失败，可重试'}
  }}
}
