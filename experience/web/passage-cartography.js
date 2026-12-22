// North-up, local cartography only. Route coordinates are never sent to any provider.
// Native-resolution land classes are categories, not aerial imagery.
const M=111195,rad=Math.PI/180,clamp=(x,a,b)=>Math.min(b,Math.max(a,x))
const paints={0:[32,48,62],10:[44,78,67],20:[79,100,76],30:[132,147,97],40:[181,160,113],50:[153,125,119],60:[145,144,135],70:[213,224,228],80:[44,93,121],90:[77,119,113],95:[61,99,82],100:[143,149,126]}
const colors=new Uint8Array(256*4)
for(let i=0;i<256;i++)colors.set([...(paints[i]||paints[0]),255],i*4)
function nice(n){const k=10**Math.floor(Math.log10(Math.max(n,.00001)));return ([1,2,5,10].find(x=>x*k>=n)||10)*k}
export function chartProjection(lon,lat,mpp,w,h){
 const sx=Math.max(.05,Math.cos(lat*rad))*M/mpp,sy=M/mpp
 return {screen:(x,y)=>[(x-lon)*sx+w/2,(lat-y)*sy+h/2],geo:(x,y)=>[lon+(x-w/2)/sx,lat-(y-h/2)/sy],sx,sy}
}
export function createChart(el,points,route,src,{mountain=false,publicDetail=false,inset=false,onChange}={}){
 const {width,height,codes}=src,[west,south,east,north]=mountain?[18.8,48.4,21.2,50.2]:[15,51,33,60]
 const g=el.getContext('2d'),bg=document.createElement('canvas'),ctx=bg.getContext('2d')
 const xs=points.map(p=>p.lon),ys=points.map(p=>p.lat),middle=[(Math.min(...xs)+Math.max(...xs))/2,(Math.min(...ys)+Math.max(...ys))/2]
 let topo=null,loadingTopo=false,failedTopo=false,showTopo=false
 let lon=middle[0],lat=middle[1],mpp=1,widthCss=0,heightCss=0,ratio=1,hardCap=1,fitScale=1,mode=inset?'overview':'follow',last=null,stamp=0,dirty=true,frame=0,closed=false,near=!inset,currentDetail=0
 const cache=new Map(),pending=new Set(),failed=new Set(),pt=new Map(),abort=new AbortController(),sig=abort.signal
 // A separate, immutable index: a missing fix breaks the path and never creates a made-up segment.
 const trace=[];for(let i=0;i<points.length;i++){const p=points[i];if(i){const a=points[i-1];if(+p.time-+a.time>5400000)trace.push(null);else if(route)for(let j=1;j<8;j++){const ms=+a.time+(+p.time-+a.time)*j/8,mid=route.at(ms);if(mid)trace.push({lon:mid.lon,lat:mid.lat,ms})}}trace.push({lon:p.lon,lat:p.lat,ms:+p.time})}
 const minMpp=publicDetail&&!mountain&&!import.meta.url.startsWith('data:')?4:Math.max(8,(north-south)*M/height/4)
 const baseCode=(x,y)=>{const i=Math.floor((x-west)/(east-west)*width),j=Math.floor((north-y)/(north-south)*height);return i>=0&&i<width&&j>=0&&j<height?codes[j*width+i]:0}
 const detailEnabled=publicDetail&&!mountain&&!import.meta.url.startsWith('data:')
 function redraw(){if(!closed&&!frame)frame=requestAnimationFrame(()=>{frame=0;if(!el.hidden&&el.getClientRects().length)draw(last,stamp)})}
 function requestTile(key){
  if(!detailEnabled||pending.has(key)||cache.has(key)||failed.has(key)||pending.size>=3)return
  const img=new Image();pending.add(key)
  img.onload=()=>{pending.delete(key);if(closed)return;if(img.naturalWidth!==1500||img.naturalHeight!==1500){failed.add(key);return}
   const a=document.createElement('canvas');a.width=a.height=1500;const q=a.getContext('2d',{willReadFrequently:true});q.drawImage(img,0,0);const dat=q.getImageData(0,0,1500,1500).data,idx=new Uint8Array(1500*1500)
   for(let n=0;n<idx.length;n++)idx[n]=dat[n*4];a.width=a.height=1
   if(cache.size>=4)cache.delete(cache.keys().next().value);cache.set(key,idx);dirty=true;redraw()
  };img.onerror=()=>{pending.delete(key);failed.add(key)}
  img.src=new URL('./landcover/'+key+'.png',import.meta.url).href
 }
 function limits(){lon=clamp(lon,west,east);lat=clamp(lat,south,north);mpp=clamp(mpp,minMpp,Math.max(2500,fitScale*2))}
 function dims(){
  const r=el.getBoundingClientRect(),w=Math.max(1,Math.round(r.width)),h=Math.max(1,Math.round(r.height))
  if(w<=1||h<=1)return false
  const dpr=Math.min(window.devicePixelRatio||1,2.5,Math.sqrt(1700000/(w*h)))
  if(w!==widthCss||h!==heightCss||ratio!==dpr){const first=!widthCss;widthCss=w;heightCss=h;ratio=dpr
   hardCap=Math.max(1,Math.min(w,h));fitScale=Math.max(20,(Math.max(...xs)-Math.min(...xs))*M*Math.cos(middle[1]*rad)*1.22/w,(Math.max(...ys)-Math.min(...ys))*M*1.22/h)
   if(first||mode==='overview')mpp=near?Math.min(fitScale,25000/h):fitScale
   bg.width=el.width=Math.max(1,Math.round(w*dpr));bg.height=el.height=Math.max(1,Math.round(h*dpr));limits();dirty=true
  }return true
 }
 function projection(){return chartProjection(lon,lat,mpp,widthCss,heightCss)}
 function zoom(f,x=widthCss/2,y=heightCss/2){if(!dims())return;const old=projection().geo(x,y);mpp*=f;limits();const newer=projection().geo(x,y);lon+=old[0]-newer[0];lat+=old[1]-newer[1];limits();mode='explore';near=mpp<fitScale*.93;dirty=true;redraw();onChange?.(near)}
 function pan(dx,dy){if(!widthCss)return;const pr=projection();lon-=dx/pr.sx;lat+=dy/pr.sy;limits();mode='explore';dirty=true;redraw()}
 function focus(on=true){if(!dims())return;mode=on?'follow':'overview';near=on;lon=on&&last?last.lon:middle[0];lat=on&&last?last.lat:middle[1];mpp=on?Math.min(fitScale,14000/heightCss):fitScale;limits();dirty=true;redraw();onChange?.(near)}
 // One fixed, local public extract. Never send the viewport (or track) to WFS / a tile provider.
 async function loadTopo(){
  if(topo||loadingTopo||failedTopo||closed||!detailEnabled)return
  loadingTopo=true
  try{const r=await fetch(new URL('./cartography/teaching.svg',import.meta.url),{signal:sig,credentials:'same-origin'});if(!r.ok)throw Error('no chart')
   const svg=new DOMParser().parseFromString(await r.text(),'image/svg+xml'),data={}
   for(const k of ['fields','woods','water','roads','tracks','buildings']){const d=svg.getElementById(k)?.getAttribute('d');if(!d)throw Error('invalid chart');data[k]=new Path2D(d)}
   if(!closed){topo=data;dirty=true;redraw()}
  }catch{failedTopo=true}finally{loadingTopo=false}
 }
 function vectorInk(pr){
  const [left,top]=pr.screen(25.84,59.05),[right,bottom]=pr.screen(26.075,58.92),k=8192
  if(!detailEnabled||mpp>155||left>=widthCss||right<=0||top>=heightCss||bottom<=0){showTopo=false;return}
  if(!topo){loadTopo();showTopo=false;return}
  const sx=(right-left)/k,sy=(bottom-top)/k;ctx.save()
  // True-size earth features; thin lines have a minimum legible 0.65 CSS pixel, not a measured road width.
  ctx.setTransform(sx*bg.width/widthCss,0,0,sy*bg.height/heightCss,left*bg.width/widthCss,top*bg.height/heightCss)
  const stroke=(k,c,w)=>{ctx.lineWidth=w/Math.sqrt(sx*sy);ctx.strokeStyle=c;ctx.stroke(topo[k])};ctx.lineJoin='round';ctx.lineCap='round'
  if(mpp<85){stroke('fields','#69563883',.55);stroke('woods','#284d457f',.6)}
  stroke('water','#73bccc',Math.max(.8,3/mpp))
  if(mpp<65){stroke('tracks','#ceceb07d',.72)}
  stroke('roads','#5c534b',Math.max(1.65,8/mpp));stroke('roads','#f0dba3',Math.max(.85,4/mpp))
  if(mpp<38){ctx.fillStyle='#68453f';ctx.fill(topo.buildings,'evenodd')}
  ctx.restore();showTopo=true
 }
 function rebuild(){
  const pr=projection(),lo=pr.geo(0,heightCss),hi=pr.geo(widthCss,0),W=bg.width,H=bg.height,tiles=[]
  // Restrict fetching to the *visibly selected* teaching-map viewport, not private history/hidden UI.
  // At far scales avoid downloading 162 tiles to paint a thumbnail.
  if(detailEnabled&&mpp<190){
   const x0=Math.max(west,Math.floor(lo[0])),x1=Math.min(east-1,Math.floor(hi[0])),y0=Math.max(south,Math.floor(lo[1])),y1=Math.min(north-1,Math.floor(hi[1]))
   for(let y=y0;y<=y1;y++)for(let x=x0;x<=x1;x++)tiles.push({x,y,k:y+'-'+x})
   if(tiles.length<=4)for(const t of tiles.sort((a,b)=>Math.hypot(a.x+.5-lon,a.y+.5-lat)-Math.hypot(b.x+.5-lon,b.y+.5-lat)))requestTile(t.k)
   else tiles.length=0
  }
  const data=ctx.createImageData(W,H),px=data.data,idx=new Int32Array(W),tileX=new Int32Array(W),bx=new Int32Array(W)
  for(let i=0;i<W;i++){const x=lo[0]+(i+.5)/W*(hi[0]-lo[0]);idx[i]=Math.floor((x-west)/(east-west)*width);tileX[i]=Math.floor(x);bx[i]=Math.min(1499,Math.max(0,Math.floor((x-tileX[i])*1500)))}
  const a=tiles.filter(t=>cache.has(t.k));currentDetail=a.length
  for(let j=0,k=0;j<H;j++){
   const y=hi[1]-(j+.5)/H*(hi[1]-lo[1]),row=Math.floor((north-y)/(north-south)*height),tileY=Math.floor(y),by=Math.min(1499,Math.max(0,Math.floor((tileY+1-y)*1500)))*1500
   let tx=null,tile=null;const valid=row>=0&&row<height
   for(let i=0;i<W;i++,k+=4){if(tileX[i]!==tx){tx=tileX[i];tile=a.length?cache.get(tileY+'-'+tx):null}
    const code=tile?tile[by+bx[i]]:(valid&&idx[i]>=0&&idx[i]<width?codes[row*width+idx[i]]:0),base=code*4
    px[k]=colors[base];px[k+1]=colors[base+1];px[k+2]=colors[base+2];px[k+3]=255
   }
  }
  ctx.putImageData(data,0,0);vectorInk(pr);dirty=false
 }
 function line(points,proj,color,wide,dash=[],until=Infinity,tail=null){
  g.beginPath();let started=false
  for(const q of points){if(!q){started=false;continue}if(q.ms>until)break;const [x,y]=proj.screen(q.lon,q.lat);g[started?'lineTo':'moveTo'](x,y);started=true}
  if(tail&&started){const [x,y]=proj.screen(tail.lon,tail.lat);g.lineTo(x,y)}
  g.lineWidth=wide;g.strokeStyle=color;g.setLineDash(dash);g.stroke();g.setLineDash([])
 }
 function draw(position,ms){last=position;stamp=ms;if(closed||!dims())return
  if(mode==='follow'&&last){const d=projection().screen(last.lon,last.lat);if(Math.abs(d[0]-widthCss/2)>widthCss*.12||Math.abs(d[1]-heightCss/2)>heightCss*.12){lon=last.lon;lat=last.lat;limits();dirty=true}}
  if(dirty)rebuild()
  g.setTransform(1,0,0,1,0,0);g.drawImage(bg,0,0);g.setTransform(bg.width/widthCss,0,0,bg.height/heightCss,0,0)
  const pr=projection(),W=widthCss,H=heightCss,cs=Math.max(10,Math.min(14,hardCap*.055));g.lineJoin='round';g.lineCap='round'
  if(!inset||W>180){const step=nice(mpp*W*.35/M),[w,s]=pr.geo(0,H),[e,n]=pr.geo(W,0),dec=Math.max(0,-Math.floor(Math.log10(step)))
   g.save();g.strokeStyle='rgba(220,239,236,.24)';g.lineWidth=.75;g.beginPath();g.setLineDash([2,5])
   for(let lon=Math.ceil(w/step)*step;lon<=e;lon+=step){const [x]=pr.screen(lon,lat);g.moveTo(x,0);g.lineTo(x,H)}
   for(let lat=Math.ceil(s/step)*step;lat<=n;lat+=step){const [,y]=pr.screen(lon,lat);g.moveTo(0,y);g.lineTo(W,y)}
   g.stroke();g.setLineDash([]);g.font='11px system-ui';g.fillStyle='#eeeede';g.strokeStyle='#173138';g.lineWidth=3
   for(let x0=Math.ceil(w/step)*step;x0<e;x0+=step){const [x]=pr.screen(x0,lat);if(x>39&&x<W-50){const t=x0.toFixed(dec)+'°E';g.strokeText(t,x+2,13);g.fillText(t,x+2,13)}}
   g.restore()
  }
  line(trace,pr,'#142027',3);line(trace,pr,'#f6edcf',1.6,[4,4]);line(trace,pr,'#fdc760',2.5,[],ms,position?.manual?null:position)
  g.fillStyle='#f2eddc';g.strokeStyle='#263d43';g.lineWidth=1
  for(const pt of points){const [x,y]=pr.screen(pt.lon,pt.lat);if(x<0||x>W||y<0||y>H)continue;g.beginPath();g.arc(x,y,2.3,0,7);g.fill();g.stroke()}
  if(position){const [x,y]=pr.screen(position.lon,position.lat);g.save();g.translate(x,y);g.rotate(position.yaw);g.beginPath();g.moveTo(0,-8);g.lineTo(5.5,6);g.lineTo(0,3);g.lineTo(-5.5,6);g.closePath();g.fillStyle='#ffcb64';g.strokeStyle='#122c38';g.lineWidth=2;g.fill();g.stroke();g.restore()}
  const n=nice(mpp*W*.14),l=n/mpp;g.fillStyle='#112533db';g.fillRect(4,H-23,l+14,19);g.fillRect(4,4,34,18);g.fillStyle='#fff6dc';g.font='600 '+cs+'px system-ui';g.fillText('北 ↑',8,17);g.fillText(n>=1000?(n/1000)+' km':n+' m',9,H-10);g.fillRect(9,H-7,l,1.5)
  el.dataset.metersPerCssPixel=mpp.toFixed(3);el.dataset.chartCenter=lat.toFixed(5)+','+lon.toFixed(5);el.dataset.chartMode=mode;const source=(currentDetail?'WorldCover 2021 · 区域细分地类':mountain?'地形高程分区示意':'WorldCover 2021 · 区域概览地类')+(showTopo?' + ETAK 2026 局部地物':'')
  if(el.dataset.mapSource!==source){el.dataset.mapSource=source;el.dispatchEvent(new Event('mapsource'))}
 }
 function at(e){const r=el.getBoundingClientRect();return [e.clientX-r.left,e.clientY-r.top]}
 function gesture(){const a=[...pt.values()];return a.length===2?[(a[0][0]+a[1][0])/2,(a[0][1]+a[1][1])/2,Math.hypot(a[1][0]-a[0][0],a[1][1]-a[0][1])]:null}
 el.addEventListener('pointerdown',e=>{if(e.button!==0||pt.size>=2)return;e.stopPropagation();el.focus({preventScroll:true});el.setPointerCapture(e.pointerId);pt.set(e.pointerId,at(e))},{signal:sig})
 el.addEventListener('pointermove',e=>{if(!pt.has(e.pointerId))return;e.preventDefault();const old=pt.get(e.pointerId),prev=gesture(),next=at(e);pt.set(e.pointerId,next);const now=gesture()
  if(prev&&now){pan(now[0]-prev[0],now[1]-prev[1]);if(prev[2]>3&&now[2]>3)zoom(prev[2]/now[2],now[0],now[1])}else pan(next[0]-old[0],next[1]-old[1])
 },{signal:sig})
 for(const type of ['pointerup','pointercancel','lostpointercapture'])el.addEventListener(type,e=>pt.delete(e.pointerId),{signal:sig})
 el.addEventListener('wheel',e=>{e.preventDefault();zoom(Math.exp(clamp(e.deltaY,-180,180)*.004),...at(e))},{passive:false,signal:sig})
 el.addEventListener('keydown',e=>{if(['+','=','-','Home','ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(e.key)){e.preventDefault();e.stopPropagation();if(e.key==='Home')focus(true);else if(e.key==='+'||e.key==='=')zoom(.65);else if(e.key==='-')zoom(1/.65);else pan(e.key==='ArrowRight'?-48:e.key==='ArrowLeft'?48:0,e.key==='ArrowDown'?-48:e.key==='ArrowUp'?48:0)}},{signal:sig})
 function dispose(){closed=true;abort.abort();cancelAnimationFrame(frame);cache.clear();pending.clear();bg.width=bg.height=1}
 return {draw,zoom,focus,pan,dispose,coverAt:p=>baseCode(p.lon,p.lat)}
}
