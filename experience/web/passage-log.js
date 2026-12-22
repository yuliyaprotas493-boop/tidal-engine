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
export async function regionalCoverSource(){
 const image=new Image()
 image.src=new URL('land.png',import.meta.url).href
 await image.decode()
 const sheet=document.createElement('canvas'),w=sheet.width=image.width,h=sheet.height=image.height,c=sheet.getContext('2d',{willReadFrequently:true})
 c.drawImage(image,0,0)
 const pixels=c.getImageData(0,0,w,h).data,codes=new Uint8Array(w*h)
 for(let i=0;i<codes.length;i++)codes[i]=pixels[i*4]
 sheet.width=sheet.height=1
 return {codes,width:w,height:h}
}
export async function mapView(canvas,points,route,publicDetail=false,source=null){
 const {createChart}=await import('./passage-cartography.js')
 const src=source??await regionalCoverSource(), chart=createChart(canvas,points,route,src,{publicDetail})
 const names={10:'森林',20:'灌丛',30:'草地',40:'农田',50:'建成区',60:'裸地',70:'雪冰',80:'水面',90:'湿地',95:'红树林',100:'苔藓/地衣'}
 const coverAt=p=>names[chart.coverAt(p)]||'地表未知'
 return {...src,coverAt,render(p){chart.draw(p,p.ms);return coverAt(p)},dispose:chart.dispose}
}

// Keep both cached UI generations working: pre-chart clients call the result synchronously;
// the first native-chart release awaits it. Only an explicitly public new caller may request detail.
const oldCharts=new WeakMap()
export function makeInset(canvas,points,route,world,mountain,publicDetail,onChange){
 oldCharts.get(canvas)?.();let removed=false,chart=null,latest=null,near=null
 const dispose=()=>{removed=true;chart?.dispose()};oldCharts.set(canvas,dispose)
 const ready=import('./passage-cartography.js').then(({createChart})=>{
  chart=createChart(canvas,points,route,world,{mountain,publicDetail:publicDetail===true,onChange,inset:true})
  if(removed)chart.dispose();else if(latest)paint(...latest)
  return chart
 })
 function paint(p,ms,zoom){latest=[p,ms,zoom];if(!chart||removed)return
  chart.draw(p,ms);if(near!==!!zoom){near=!!zoom;chart.focus(near)}
 }
 ready.catch(()=>{});paint.then=ready.then.bind(ready);return paint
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
