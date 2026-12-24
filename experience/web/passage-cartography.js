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
export function createChart(el,points,route,src,{mountain=false,publicDetail=false,inset=false,onChange,expedition}={}){
 const {width,height,codes}=src,[west,south,east,north]=mountain?[18.8,48.4,21.2,50.2]:[15,51,33,60]
 const g=el.getContext('2d'),bg=document.createElement('canvas'),ctx=bg.getContext('2d'),ras=document.createElement('canvas'),rc=ras.getContext('2d')
 const xs=points.map(p=>p.lon),ys=points.map(p=>p.lat),middle=[(Math.min(...xs)+Math.max(...xs))/2,(Math.min(...ys)+Math.max(...ys))/2]
 let topo=null,loadingTopo=false,failedTopo=false,showTopo=false
 let lon=middle[0],lat=middle[1],mpp=1,widthCss=0,heightCss=0,ratio=1,hardCap=1,fitScale=1,mode=inset?'overview':'follow',last=null,stamp=0,dirty=true,frame=0,closed=false,near=!inset,currentDetail=0
 const cache=new Map(),pending=new Set(),failed=new Set(),pt=new Map(),abort=new AbortController(),sig=abort.signal
 // A separate, immutable index: a missing fix breaks the path and never creates a made-up segment.
 const trace=[];for(let i=0;i<points.length;i++){const p=points[i];if(i){const a=points[i-1];if(+p.time-+a.time>5400000)trace.push(null);else if(route)for(let j=1;j<8;j++){const ms=+a.time+(+p.time-+a.time)*j/8,mid=route.at(ms);if(mid)trace.push({lon:mid.lon,lat:mid.lat,ms})}}trace.push({lon:p.lon,lat:p.lat,ms:+p.time})}
 const originalMin=publicDetail&&!mountain&&/^https?:/.test(import.meta.url)?4:Math.max(8,(north-south)*M/height/4)
 const baseCode=(x,y)=>{const i=Math.floor((x-west)/(east-west)*width),j=Math.floor((north-y)/(north-south)*height);return i>=0&&i<width&&j>=0&&j<height?codes[j*width+i]:0}
 const detailEnabled=publicDetail&&!mountain&&/^https?:/.test(import.meta.url)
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
 function limits(scale=true){lon=clamp(lon,west,east);lat=clamp(lat,south,north);mpp=clamp(mpp,scale?minimumScale():Math.min(mpp,minimumScale()),Math.max(2500,fitScale*2))}
 function dims(){
  const r=el.getBoundingClientRect(),w=Math.max(1,Math.round(r.width)),h=Math.max(1,Math.round(r.height))
  if(w<=1||h<=1)return false
  // Ink and labels use real display pixels up to a 4K canvas; the sampled categorical
  // overview does not need a 4K per-pixel JS loop just to fill large same-class areas.
  const dpr=Math.min(window.devicePixelRatio||1,3,Math.sqrt(8294400/(w*h)))
  if(w!==widthCss||h!==heightCss||ratio!==dpr){const first=!widthCss;widthCss=w;heightCss=h;ratio=dpr
   hardCap=Math.max(1,Math.min(w,h));fitScale=Math.max(20,(Math.max(...xs)-Math.min(...xs))*M*Math.cos(middle[1]*rad)*1.22/w,(Math.max(...ys)-Math.min(...ys))*M*1.22/h)
   if(first||mode==='overview')mpp=near?Math.min(fitScale,25000/h):fitScale
   bg.width=el.width=Math.max(1,Math.round(w*dpr));bg.height=el.height=Math.max(1,Math.round(h*dpr));const rScale=Math.min(dpr,1,Math.sqrt(900000/(w*h)));ras.width=Math.max(1,Math.round(w*rScale));ras.height=Math.max(1,Math.round(h*rScale));limits();dirty=true
  }return true
 }
 function projection(){return chartProjection(lon,lat,mpp,widthCss,heightCss)}
 function zoom(f,x=widthCss/2,y=heightCss/2){if(!dims())return;const old=projection().geo(x,y);mpp*=f;limits();const newer=projection().geo(x,y);lon+=old[0]-newer[0];lat+=old[1]-newer[1];limits();mode='explore';near=mpp<fitScale*.93;dirty=true;redraw();onChange?.(near)}
 function pan(dx,dy){if(!widthCss)return;const pr=projection();lon-=dx/pr.sx;lat+=dy/pr.sy;limits(false);mode='explore';dirty=true;redraw()}
 function focus(on=true){if(!dims())return;mode=on?'follow':'overview';near=on;lon=on&&last?last.lon:middle[0];lat=on&&last?last.lat:middle[1];mpp=on?Math.min(fitScale,(expedition?.()?700:14000)/heightCss):fitScale;limits();dirty=true;redraw();onChange?.(near)}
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
 // Cartographic data is shipped on our own origin; a private replay never asks for a spatial resource.
 // These provider-independent coverage windows describe the product, not a position-dependent online query.
 const localCharts=[['koeru',25.961,58.978,26.026,59.022],['riisa',24.952,58.478,25.000,58.505]]
 const publicRoadTiles={"middle":[589125,590147,590148,590149,591170,591171,592191,592192,592193,592194,593213,593214,593215,594233,594234,594235,594236,594237,595257],"north":[595255,595256,596277,596278,596279,597297,597298,597299,597300,598320,598321,598322,599342,599343,599344],"south":[584016,584017,585037,585038,585039,585040,586059,586060,586061,587082,587083,588103,588104,588105,589126,589127],"tatra":[581982]}
 const remoteInk=publicDetail&&/^https?:/.test(import.meta.url),readyLayers=new Map(),loadingLayers=new Set(),lastFailure=new Map()
 const packSite=publicDetail&&!mountain&&['koeru','riisa'].includes(globalThis.maps?.sitePhoto?.site)?globalThis.maps.sitePhoto.site:null
 let regionalInk=false,photoInk=false,highContours=false,roadInk=false
 function inside(x,y,b){return x>=b[1]&&x<=b[3]&&y>=b[2]&&y<=b[4]}

 // Shared public 10-m-class source; 0 remains unknown. Keep this deferred even in public mode.
 let fineData=null,fineBox=null,fineCell=null,finePending=false,fineRetryAt=0,fineVisible=false
 function requestFineCover(lo,hi){
  if(mountain||!remoteInk||closed||mpp>130||fineData||finePending||performance.now()<fineRetryAt||
     lo[0]>=25.060||hi[0]<=24.922||lo[1]>=58.529||hi[1]<=58.458)return
  finePending=true
  import('./study-cover.mjs').then(async m=>{
   const cached=src.studyClasses;const raw=cached instanceof Uint8Array&&cached.length===m.RIISA.width*m.RIISA.height?cached:await m.readStudyClasses(sig);if(closed)return
   fineData=raw;fineBox=m.RIISA;fineCell=m.studyCell;dirty=true;redraw()
  }).catch(()=>{fineRetryAt=performance.now()+15000}).finally(()=>{finePending=false})
 }
 function minimumScale(){if(!remoteInk)return packSite&&localCharts.some(b=>b[0]===packSite&&inside(lon,lat,b))?3:originalMin
  if(mountain)return 30
  if(inside(lon,lat,['',24.922,58.458,25.060,58.529])&&!localCharts.some(b=>inside(lon,lat,b)))return 8
  if(localCharts.some(b=>inside(lon,lat,b))||inside(lon,lat,['',25.84,58.92,26.075,59.05]))return 3
  return 16 // regional land-cover cells are ~37×74m: do not offer spurious street-level resolution
 }
 async function layer(name,photo=false){
  const packed=photo&&name===packSite
  if(readyLayers.has(name)||loadingLayers.has(name)||(lastFailure.get(name)||0)>Date.now()||closed||(!remoteInk&&!packed))return
  loadingLayers.add(name)
  try{let value
   if(packed){
     const {packedOrthophoto}=await import('./passage-orthophoto.js')
     value=await createImageBitmap(packedOrthophoto(name,publicDetail))
   }else{
     const url=new URL('./cartography/topo/'+name+(photo?'.webp':'.json.gz'),import.meta.url)
     const res=await fetch(url,{signal:sig,credentials:'same-origin'});if(!res.ok)throw Error('chart unavailable')
     if(photo)value=await createImageBitmap(await res.blob())
     else{const data=await new Response(res.body.pipeThrough(new DecompressionStream('gzip'))).json();if(data.version!==1||!data.bounds||!data.q)throw Error('unsupported chart')
     value={...data,paths:Object.fromEntries(Object.entries(data.paths).map(([k,v])=>[k,new Path2D(v)]))}
     }
   }
   if(closed){value.close?.();return}readyLayers.set(name,value);dirty=true;redraw()
  }catch{if(!closed)lastFailure.set(name,Date.now()+15000)}finally{loadingLayers.delete(name)}
 }
 function cartoBackdrop(pr){
  regionalInk=photoInk=highContours=roadInk=false;if(!remoteInk&&!packSite)return
  const W=widthCss,H=heightCss,ux=bg.width/W,uy=bg.height/H
  function bounds(b){const [x,y]=pr.screen(b[0],b[3]),[x1,y1]=pr.screen(b[2],b[1]);return [x,y,x1-x,y1-y]}
  const visible=([x,y,w,h])=>x<W&&y<H&&x+w>0&&y+h>0
  function vec(data,styles){const [x,y,w,h]=bounds(data.bounds),sx=w/((data.bounds[2]-data.bounds[0])*data.q),sy=h/((data.bounds[3]-data.bounds[1])*data.q)
   ctx.save();ctx.setTransform(ux*sx,0,0,uy*sy,x*ux,y*uy);ctx.lineCap='round';ctx.lineJoin='round'
   for(const [key,ink,width,fill] of styles){const p=data.paths[key];if(!p)continue;if(fill){ctx.fillStyle=fill;ctx.fill(p,'evenodd')}ctx.strokeStyle=ink;ctx.lineWidth=width/Math.sqrt(sx*sy);ctx.stroke(p)}
   ctx.restore()
  }
  function caption(list,terrain){ctx.save();ctx.setTransform(ux,0,0,uy,0,0);ctx.font=(terrain?'10':'12')+'px system-ui';ctx.strokeStyle='#132733eb';ctx.fillStyle=terrain?'#f7deb2':'#f4eecf';ctx.lineWidth=2.8;ctx.lineJoin='round';const seen=new Set()
   for(const [x,y,n,rank] of list){const [a,b]=pr.screen(x,y);if(a<16||b<20||a>W-45||b>H-14||(!terrain&&mpp>1200&&rank>4))continue;const id=Math.floor(a/96)+','+Math.floor(b/35);if(seen.has(id))continue;seen.add(id);const t=terrain?n+' m':n;ctx.strokeText(t,a+4,b);ctx.fillText(t,a+4,b)}
   ctx.restore()
  }
  // Natural Earth is regional cartography at 1:10 million, not a source of street-scale positions.
  if(remoteInk&&mpp>90){const name='baltic-region',v=readyLayers.get(name);if(!v)layer(name);else{
   vec(v,[['lakes','#729eb1',.7,'#37738b'],['coast','#98babd',.9],['rivers','#79b8cd',.85],['roads','#b4aa8f',.7],['highway','#ebcf96',1.25]]);caption(v.cities||[],false);regionalInk=true}}
  if(mountain&&mpp<400){const name='tatra-contours',v=readyLayers.get(name);if(!v)layer(name);else{
   const strokes=[['major','#d6b68c',1.15]];if(mpp<155)strokes.unshift(['minor','#b6a1888f',.70]);vec(v,strokes);caption(v.labels||[],true);highContours=true}}
  if(!mountain&&mpp<=75){for(const [key,w,s,e,n] of localCharts){const b=bounds([w,s,e,n]);if(!visible(b))continue
   const image=readyLayers.get(key);if(!image){layer(key,true);continue}
   ctx.save();ctx.setTransform(ux,0,0,uy,0,0);ctx.imageSmoothingEnabled=true;ctx.imageSmoothingQuality='high';ctx.drawImage(image,...b);ctx.restore();photoInk=true
  }}
  // Offline-derived shared z10 extract. Fixed public map asset names, no coordinate queries.
  if(remoteInk&&mpp<=235&&!(mpp<75&&inside(lon,lat,['',25.84,58.92,26.075,59.05]))){
   const gx=x=>Math.floor((x+180)/360*1024),gy=y=>Math.floor((1-Math.asinh(Math.tan(Math.max(-85,Math.min(85,y))*rad))/Math.PI)*512)
   const sw=pr.geo(0,H),ne=pr.geo(W,0),x0=gx(sw[0]),x1=gx(ne[0]),y0=gy(ne[1]),y1=gy(sw[1])
   for(const [group,tiles] of Object.entries(publicRoadTiles)){if(!tiles.some(v=>{const x=v>>10,y=v&1023;return x>=x0&&x<=x1&&y>=y0&&y<=y1}))continue
    const key='route-'+group,data=readyLayers.get(key);if(!data){layer(key);continue}
    if(!photoInk)vec(data,[['hydroArea','#5d8d9b',.65,'#3a6a81']])
    vec(data,[['hydro','#68a8c0',1.1],['primary','#4e4b43',2.7],['primary','#d2b994',1.35],['motor','#4d4640',3.1],['motor','#eed089',1.9]])
    caption(data.places||[],false);roadInk=true
   }
  }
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
  const pr=projection(),lo=pr.geo(0,heightCss),hi=pr.geo(widthCss,0),W=ras.width,H=ras.height,tiles=[]
  // Restrict fetching to the *visibly selected* teaching-map viewport, not private history/hidden UI.
  // At far scales avoid downloading 162 tiles to paint a thumbnail.
  if(detailEnabled&&mpp<190){
   const x0=Math.max(west,Math.floor(lo[0])),x1=Math.min(east-1,Math.floor(hi[0])),y0=Math.max(south,Math.floor(lo[1])),y1=Math.min(north-1,Math.floor(hi[1]))
   for(let y=y0;y<=y1;y++)for(let x=x0;x<=x1;x++)tiles.push({x,y,k:y+'-'+x})
   if(tiles.length<=4)for(const t of tiles.sort((a,b)=>Math.hypot(a.x+.5-lon,a.y+.5-lat)-Math.hypot(b.x+.5-lon,b.y+.5-lat)))requestTile(t.k)
   else tiles.length=0
  }
  requestFineCover(lo,hi);fineVisible=false
  const f=fineBox&&fineData&&mpp<=130&&lo[0]<fineBox.east&&hi[0]>fineBox.west&&lo[1]<fineBox.north&&hi[1]>fineBox.south?fineBox:null
  const fx=f?new Int32Array(W):null
  const data=rc.createImageData(W,H),px=data.data,idx=new Int32Array(W),tileX=new Int32Array(W),bx=new Int32Array(W)
  for(let i=0;i<W;i++){const x=lo[0]+(i+.5)/W*(hi[0]-lo[0]);if(f)fx[i]=x>=f.west&&x<f.east?Math.min(f.width-1,Math.floor((x-f.west)*12000)):-1;idx[i]=Math.floor((x-west)/(east-west)*width);tileX[i]=Math.floor(x);bx[i]=Math.min(1499,Math.max(0,Math.floor((x-tileX[i])*1500)))}
  const a=tiles.filter(t=>cache.has(t.k));currentDetail=a.length
  for(let j=0,k=0;j<H;j++){
   const y=hi[1]-(j+.5)/H*(hi[1]-lo[1]),row=Math.floor((north-y)/(north-south)*height),tileY=Math.floor(y),by=Math.min(1499,Math.max(0,Math.floor((tileY+1-y)*1500)))*1500
   const frow=f&&y<=f.north&&y>f.south?Math.min(f.height-1,Math.floor((f.north-y)*12000))*f.width:-1
   let tx=null,tile=null;const valid=row>=0&&row<height
   for(let i=0;i<W;i++,k+=4){if(tileX[i]!==tx){tx=tileX[i];tile=a.length?cache.get(tileY+'-'+tx):null}
    const native=frow>=0&&fx[i]>=0?fineData[frow+fx[i]]:0
    if(native)fineVisible=true
    const code=native||(tile?tile[by+bx[i]]:(valid&&idx[i]>=0&&idx[i]<width?codes[row*width+idx[i]]:0)),base=code*4
    px[k]=colors[base];px[k+1]=colors[base+1];px[k+2]=colors[base+2];px[k+3]=255
   }
  }
  rc.putImageData(data,0,0);ctx.setTransform(1,0,0,1,0,0);ctx.imageSmoothingEnabled=false;ctx.drawImage(ras,0,0,bg.width,bg.height);ctx.imageSmoothingEnabled=true
  cartoBackdrop(pr);vectorInk(pr);dirty=false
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
  const trip=publicDetail?expedition?.():null
  if(!trip){line(trace,pr,'#142027',3);line(trace,pr,'#f6edcf',1.6,[4,4]);line(trace,pr,'#fdc760',2.5,[],ms,position?.manual?null:position)
  g.fillStyle='#f2eddc';g.strokeStyle='#263d43';g.lineWidth=1
  for(const pt of points){const [x,y]=pr.screen(pt.lon,pt.lat);if(x<0||x>W||y<0||y>H)continue;g.beginPath();g.arc(x,y,2.3,0,7);g.fill();g.stroke()}}
  if(trip?.trail.length){g.save();g.beginPath();for(const [i,q] of trip.trail.entries()){const [x,y]=pr.screen(q.lon,q.lat);if(i)g.lineTo(x,y);else g.moveTo(x,y)}g.strokeStyle='#243b37';g.lineWidth=4;g.stroke();g.strokeStyle='#ffd57f';g.lineWidth=2;g.stroke();g.restore()}
  const mark=trip?.target
  if(mark){const [x,y]=pr.screen(mark.lon,mark.lat);if(x>=0&&x<W&&y>=0&&y<H){
   g.save();g.strokeStyle='#123237';g.fillStyle='#bcffdb';g.lineWidth=3;g.beginPath();g.arc(x,y,Math.max(5,mark.radiusM/mpp),0,Math.PI*2);g.stroke();g.strokeStyle='#bcffdb';g.lineWidth=1.4;g.stroke();g.font='600 12px system-ui';g.strokeStyle='#123237';g.lineWidth=3;const tx=clamp(x+7,3,W-70);g.strokeText(mark.label,tx,y-7);g.fillText(mark.label,tx,y-7);g.restore()
  }}
  if(position){const [x,y]=pr.screen(position.lon,position.lat);g.save();g.translate(x,y);g.rotate(position.yaw);g.beginPath();g.moveTo(0,-8);g.lineTo(5.5,6);g.lineTo(0,3);g.lineTo(-5.5,6);g.closePath();g.fillStyle='#ffcb64';g.strokeStyle='#122c38';g.lineWidth=2;g.fill();g.stroke();g.restore()}
  const n=nice(mpp*W*.14),l=n/mpp;g.fillStyle='#112533db';g.fillRect(4,H-23,l+14,19);g.fillRect(4,4,34,18);g.fillStyle='#fff6dc';g.font='600 '+cs+'px system-ui';g.fillText('北 ↑',8,17);g.fillText(n>=1000?(n/1000)+' km':n+' m',9,H-10);g.fillRect(9,H-7,l,1.5)
  el.dataset.metersPerCssPixel=mpp.toFixed(3);el.dataset.chartCenter=lat.toFixed(5)+','+lon.toFixed(5);el.dataset.chartMode=mode;const source=(fineVisible?'WorldCover 2021 · 里萨原生10米级地类（非航片）':currentDetail?'WorldCover 2021 · 区域细分地类':mountain?'地形高程分区示意':'WorldCover 2021 · 区域概览地类')+(regionalInk?' + Natural Earth 1:1000万':'')+(photoInk?' + 官方正射影像（约5米；非2014）':'')+(roadInk?' + OpenStreetMap 区域道路 / 河湖':'')+(showTopo?' + ETAK 局部测绘地物':'')+(highContours?' + 100米等高线':'')+(!photoInk&&!showTopo&&mpp<80?' · 无街巷级或卫星细图':'')
  el.dataset.featureScale=photoInk?'orthophoto':showTopo?'survey':highContours?'contours':roadInk?'mapped-roads':regionalInk?'regional':'cover';if(el.dataset.mapSource!==source){el.dataset.mapSource=source;el.dispatchEvent(new Event('mapsource'))}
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
 function releaseInput(){for(const id of pt.keys())if(el.hasPointerCapture?.(id))el.releasePointerCapture(id);pt.clear()}
 function dispose(){closed=true;releaseInput();abort.abort();cancelAnimationFrame(frame);cache.clear();pending.clear();for(const resource of readyLayers.values())resource.close?.();readyLayers.clear();fineData=fineBox=fineCell=null;bg.width=bg.height=ras.width=ras.height=1}
 return {draw,zoom,focus,pan,dispose,releaseInput,coverAt:p=>{const i=fineCell?fineCell(p.lon,p.lat):-1;return (i>=0&&fineData?fineData[i]:0)||baseCode(p.lon,p.lat)}}
}

// Local, read-only flight HUD. Reuse the chart's north-up projection and class
// palette, but never instantiate the detail/orthophoto map or request its data.
// The background is a fixed small overscan raster; only the inexpensive marks
// move on ordinary 8-Hz updates. Coordinates stay in the live browser.
export function hudEdge(x,y,w,h,margin=8){
 const dx=x-w*.5,dy=y-h*.5,rx=Math.max(1,w*.5-margin),ry=Math.max(1,h*.5-margin)
 const k=Math.max(Math.abs(dx)/rx,Math.abs(dy)/ry,1)
 return {x:w*.5+dx/k,y:h*.5+dy/k,outside:k>1,angle:Math.atan2(dx,-dy)}
}
export function createFlightMinimap(el,src,{mountain=false,publicDetail=false}={}){
 const g=el.getContext('2d'),ras=document.createElement('canvas'),rc=ras.getContext('2d'),N=96,overscan=1.5
 ras.width=ras.height=N
 const [west,south,east,north]=mountain?[18.8,48.4,21.2,50.2]:[15,51,33,60]
 const valid=Number.isInteger(src?.width)&&Number.isInteger(src?.height)&&src.width>0&&src.height>0&&src.codes instanceof Uint8Array&&src.codes.length===src.width*src.height
 let fineMeta=null,fineLoading=false,fineFailed=false,background=null,closed=false,builds=0
 function fineSource(){
  const raw=publicDetail&&!mountain&&src?.studyClasses
  if(raw instanceof Uint8Array&&!fineMeta&&!fineLoading&&!fineFailed){
   fineLoading=true
   // The game owns this raster; do not request an absent study image just
   // for a small HUD. The helper is already included in the offline pack.
   import('./study-cover.mjs').then(({RIISA,studyCell})=>{if(!closed&&raw.length===RIISA.width*RIISA.height){fineMeta={RIISA,studyCell};background=null}}).catch(()=>{fineFailed=true}).finally(()=>{fineLoading=false})
  }
  return fineMeta&&raw instanceof Uint8Array&&raw.length===fineMeta.RIISA.width*fineMeta.RIISA.height?raw:null
 }
 function rebuild(p,span,fine){
  const pr=chartProjection(p.lon,p.lat,span*overscan/N,N,N),img=rc.createImageData(N,N)
  let i=0,usedFine=false
  for(let y=0;y<N;y++)for(let x=0;x<N;x++,i+=4){
   const [lon,lat]=pr.geo(x+.5,y+.5),v=fine?fine[fineMeta.studyCell(lon,lat)]||0:0
   if(v)usedFine=true
   const j=Math.floor((lon-west)/(east-west)*src.width),k=Math.floor((north-lat)/(north-south)*src.height)
   const code=v||(j>=0&&k>=0&&j<src.width&&k<src.height?src.codes[k*src.width+j]:0),at=code*4
   img.data[i]=colors[at];img.data[i+1]=colors[at+1];img.data[i+2]=colors[at+2];img.data[i+3]=255
  }
  rc.putImageData(img,0,0);background={lon:p.lon,lat:p.lat,span,fine,pr,usedFine};builds++
 }
 function mark(pr,q,W,H,color,selected=false,target=false,radius=0){
  if(!q||![q.lon,q.lat].every(Number.isFinite))return
  const [px,py]=pr.screen(q.lon,q.lat),edge=hudEdge(px,py,W,H,10),{x,y,outside,angle}=edge
  if(outside&&!target&&!selected)return
  g.save();g.translate(x,y);g.strokeStyle='#0a1b24';g.lineWidth=2
  g.fillStyle=color
  if(outside){g.rotate(angle);g.beginPath();g.moveTo(0,-6);g.lineTo(4,4);g.lineTo(0,2);g.lineTo(-4,4);g.closePath();g.stroke();g.fill()}
  else if(target||selected){const nearPlayer=selected&&!target&&Math.hypot(px-W*.5,py-H*.5)<6;g.beginPath();g.arc(0,0,Math.max(nearPlayer?7:4.5,Math.min(W*.25,radius)),0,Math.PI*2);g.stroke();g.strokeStyle=color;g.lineWidth=1.5;g.stroke();if(!nearPlayer){g.beginPath();g.arc(0,0,2.1,0,Math.PI*2);g.fill()}}
  else {g.beginPath();g.arc(0,0,2.1,0,Math.PI*2);g.stroke();g.fill()}
  g.restore()
 }
 return {
  draw(p,{wild=null,target=null,selected=null,span=700,schematic=false}={}){
   if(closed||!p||![p.lon,p.lat,p.yaw].every(Number.isFinite))return null
   const box=el.getBoundingClientRect(),W=Math.round(box.width),H=Math.round(box.height);if(W<2||H<2)return null
   const scale=Math.min(2,window.devicePixelRatio||1,256/Math.max(W,H)),w=Math.round(W*scale),h=Math.round(H*scale)
   if(el.width!==w||el.height!==h){el.width=w;el.height=h}
   const geo=valid&&!schematic,fine=geo?fineSource():null
   // The coarse Baltic raster has ~37–74 m or much larger cells depending
   // on the shipped source. A useful map must cover several *real* cells,
   // not magnify a uniform classification into apparent street detail.
   // Keep the existing close scale where a genuine local survey is present.
   const cellIndex=fine?fineMeta.studyCell(p.lon,p.lat):-1
   const localFine=cellIndex>=0&&fine[cellIndex]!==0
   const cellM=geo&&!localFine?Math.max((east-west)*M*Math.max(.05,Math.cos(p.lat*rad))/src.width,(north-south)*M/src.height):0
   span=clamp(Math.max(span,cellM*7),180,5000)
   const mpp=span/W,pr=chartProjection(p.lon,p.lat,mpp,W,H)
   g.setTransform(w/W,0,0,h/H,0,0)
   let source='航向示意'
   if(geo){
    const d=background?.pr.screen(p.lon,p.lat)
    if(!background||background.span!==span||background.fine!==fine||Math.abs(d[0]-N*.5)>N*.12||Math.abs(d[1]-N*.5)>N*.12)rebuild(p,span,fine)
    const [x,y]=background.pr.screen(p.lon,p.lat),sw=N/overscan,sh=sw*H/W
    g.imageSmoothingEnabled=false;g.drawImage(ras,x-sw*.5,y-sh*.5,sw,sh,0,0,W,H);g.imageSmoothingEnabled=true
    g.fillStyle='#0b172b24';g.fillRect(0,0,W,H);source=mountain?'高程分区示意':background.usedFine?'本地／区域地类':'区域地类概览'
   }else{
    g.fillStyle='#132a35';g.fillRect(0,0,W,H);g.strokeStyle='#8ebdbb24';g.lineWidth=1
    const step=nice(span*.2)/mpp
    g.beginPath();for(let x=W*.5-step;x>0;x-=step){g.moveTo(x,0);g.lineTo(x,H);g.moveTo(W-x,0);g.lineTo(W-x,H)}
    for(let y=H*.5-step;y>0;y-=step){g.moveTo(0,y);g.lineTo(W,y);g.moveTo(0,H-y);g.lineTo(W,H-y)}g.stroke()
    if(schematic)source='生成河谷 · 航向示意'
   }
   const slots=Array.isArray(wild?.slots)?wild.slots:[]
   for(const q of slots)if(q.id!==selected)mark(pr,q,W,H,'#bfe9e2')
   const tracked=slots.find(q=>q.id===selected)
   if(!tracked&&!target&&wild?.target)mark(pr,wild.target,W,H,'#c5f1eb',true)
   if(target)mark(pr,target,W,H,'#ffd18c',false,true,(target.radiusM||0)/mpp)
   // North-up map: this arrow is the bird's actual course, not the freely
   // orbiting camera's heading. It remains at the player centre while moving.
   g.save();g.translate(W*.5,H*.5);g.rotate(p.yaw);g.beginPath();g.moveTo(0,-8);g.lineTo(5.5,6);g.lineTo(0,3.2);g.lineTo(-5.5,6);g.closePath();g.lineWidth=2;g.strokeStyle='#132431';g.fillStyle='#ffe1a2';g.stroke();g.fill();g.restore()
   if(tracked)mark(pr,tracked,W,H,'#90f7c7',true)
   g.font='600 10px system-ui';g.textAlign='center';g.textBaseline='middle';g.fillStyle='#e5eee9';g.strokeStyle='#132431';g.lineWidth=3;g.strokeText('N',W*.5,8);g.fillText('N',W*.5,8)
   const metres=nice(span*.16),length=metres/mpp;g.textAlign='left';g.fillStyle='#0d202bdc';g.fillRect(4,H-18,length+26,14);g.fillStyle='#f4efde';g.fillRect(8,H-8,length,1.3);g.font='9px system-ui';g.fillText(metres>=1000?metres/1000+'km':metres+'m',8,H-13)
   const bearing=(Math.round(p.yaw*180/Math.PI)%360+360)%360
   const nearby=Number.isFinite(wild?.distance)?Math.round(wild.distance):null
   const trackDistance=Number.isFinite(tracked?.distance)?Math.round(tracked.distance):null
   const info={source,bearing,nearby,trackDistance,selected:tracked?.id??null,markers:slots.length,target:target?.id??null,rasterBuilds:builds,span}
   el.dataset.source=source;el.dataset.bearing=String(bearing);el.dataset.selected=String(info.selected??'');el.dataset.markers=String(info.markers);el.dataset.target=String(info.target??'');el.dataset.rasterBuilds=String(builds);el.dataset.span=String(span)
   return info
  },
  dispose(){closed=true;background=fineMeta=null;ras.width=ras.height=1}
 }
}
