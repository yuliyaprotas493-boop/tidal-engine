// Current public ETAK road centrelines and reported widths. Not 2014 imagery.
// An on-demand local footprint only: no names, private coordinates, URLs from a user or remote tiles.
const W=25.84,S=58.92,E=26.075,N=59.05,M=111320,X=M*Math.cos((N+S)*Math.PI/360)
const span=1440,size=768,step=160
// A tiny optional RFC 1952 KS extra field tags this exact set of road geometries.
 // Old files, unknown/malformed annotations and unsupported streams fall back
 // to the original palette. They must not block the teaching terrain.
export function streetCoatings(h,rawLength){
 if(h.length<22||h[0]!==31||h[1]!==139||h[2]!==8||!(h[3]&4))return null
 const d=new DataView(h.buffer,h.byteOffset,h.byteLength),len=d.getUint16(10,true)
 if(len+12>h.length||h[12]!==75||h[13]!==83||d.getUint16(14,true)!==len-4)return null
 const n=d.getUint16(16,true)
 return n&&len===10+Math.ceil(n/4)&&rawLength===d.getUint32(18,true)?{count:n,bits:h.subarray(22,12+len)}:null
}
export function roadIsBound(r){return r.coating===1||(!r.coating&&r.width>=5)}
export function decodeStreets(b,coatings=null){
 const v=new DataView(b)
 if(v.byteLength>400000||v.byteLength<4||v.getUint32(0)!==0x524f4431)throw Error('Invalid public road geometry')
 const data=[],bins=new Map()
 for(let i=4;i<v.byteLength;){
  if(v.byteLength-i<4)throw Error('Truncated public road')
  const width=v.getUint8(i)/4,kind=v.getUint8(i+1),n=v.getUint16(i+2,true);i+=4
  if(n<2||i+4*n>v.byteLength||![20,30,40,50,60,70,80].includes(kind)||width>50)throw Error('Invalid road section')
  const off=i,path=new Path2D();let xmin=Infinity,xmax=-Infinity,zmin=Infinity,zmax=-Infinity
  for(let j=0;j<n;j++){
   const x=v.getUint16(i,true)/2,z=v.getUint16(i+2,true)/2;i+=4
   if(x<0||x>(E-W)*X+.5||z<0||z>(N-S)*M+.5)throw Error('Outside public bounds')
   j?path.lineTo(x,z):path.moveTo(x,z);xmin=Math.min(x,xmin);xmax=Math.max(x,xmax);zmin=Math.min(z,zmin);zmax=Math.max(z,zmax)
  }
  const row={path,xmin,xmax,zmin,zmax,width:width||2,kind,measured:!!width,off,n};data.push(row)
  for(let z=Math.floor(zmin/512);z<=Math.floor(zmax/512);z++)for(let x=Math.floor(xmin/512);x<=Math.floor(xmax/512);x++){
   const key=x+32*z;let bin=bins.get(key);if(!bin){bin=[];bins.set(key,bin)}bin.push(row)
  }
 }
 if(coatings?.count===data.length)for(let i=0;i<data.length;i++)data[i].coating=(coatings.bits[i>>2]>>((i&3)*2))&3
 return {data,bins,view:v,tagged:coatings?.count===data.length}
}
// Fixed 160 m square for the ground-level grass view (~54 m radius), not an
// extra GPU texture or a whole-country map. Kinds 3 (earth/possibly grass)
// and unknown widths never clear grass. Edges retain a natural verge.
export function roadRootWindow(field,x,z){
 const cell=8,side=20,cx=Math.round(x/32)*32,cz=Math.round(z/32)*32,L=cx-80,A=cz-80,V=field.view
 const bins=new Array(side*side),rows=new Set()
 for(let j=Math.max(0,Math.floor((A-25)/512));j<=Math.floor((A+185)/512);j++)
  for(let i=Math.max(0,Math.floor((L-25)/512));i<=Math.floor((L+185)/512);i++)
   for(const row of field.bins.get(i+32*j)||[])rows.add(row)
 let segments=0
 for(const r of rows){
  if(!r.measured||(r.coating!==1&&r.coating!==2))continue
  // The CPU tests a 49 cm tuft-cell centre. Its shader jitter is <=22 cm.
  // Limit exclusion to the reliably inside strip; no surveyed shoulder class implied.
  const rad=r.width/2-(r.coating===1?.24:Math.min(.65,.15*r.width))
  if(rad<=0||r.xmax+rad<L||r.xmin-rad>L+160||r.zmax+rad<A||r.zmin-rad>A+160)continue
  let aa=V.getUint16(r.off,true)*.5-L,bb=V.getUint16(r.off+2,true)*.5-A
  for(let i=1;i<r.n;i++){
   const at=r.off+4*i,u=V.getUint16(at,true)*.5-L,v=V.getUint16(at+2,true)*.5-A,dx=u-aa,dz=v-bb
   const xx=Math.max(0,Math.floor((Math.min(aa,u)-rad)/cell)),yy=Math.max(0,Math.floor((Math.min(bb,v)-rad)/cell))
   const ex=Math.min(side-1,Math.floor((Math.max(aa,u)+rad)/cell)),ey=Math.min(side-1,Math.floor((Math.max(bb,v)+rad)/cell))
   if(xx<=ex&&yy<=ey){const e={x:aa,z:bb,dx,dz,k:1/(dx*dx+dz*dz),r:rad*rad},r2=(rad+5.66)**2;segments++
    for(let j=yy;j<=ey;j++)for(let k=xx;k<=ex;k++){
     const x=(k+.5)*cell-aa,z=(j+.5)*cell-bb,t=Math.max(0,Math.min(1,(x*dx+z*dz)*e.k))
     if((x-t*dx)**2+(z-t*dz)**2<=r2)(bins[k+side*j]??=[]).push(e)
    }
   }
   aa=u;bb=v
  }
 }
 if(!segments)return null
 return (u,v)=>{
  const x=(15-W+u*18)*X-L,z=(N-51-v*9)*M-A,i=Math.floor(x/cell),j=Math.floor(z/cell)
  if(i<0||j<0||i>=side||j>=side)return false
  const list=bins[i+side*j];if(!list)return false
  for(const e of list){const dx=x-e.x,dz=z-e.z,t=Math.max(0,Math.min(1,(dx*e.dx+dz*e.dz)*e.k))
   if((dx-t*e.dx)**2+(dz-t*e.dz)**2<e.r)return true
  }
  return false
 }
}
export function roadDetail(T,uniforms,canvas,allowed){
 const backup=uniforms.siteRoad.value
 let roots=null,rootKey='',rootRevision=0
 function rootView(p){
  const active=field&&field.tagged&&uniforms.eyeAGL.value<55&&p.lon>=W&&p.lon<=E&&p.lat>=S&&p.lat<=N
  if(!active){if(rootKey){rootKey='';roots=null;rootRevision++}return}
  const x=(p.lon-W)*X,z=(N-p.lat)*M,key=Math.round(x/32)+','+Math.round(z/32)
  if(key!==rootKey){rootKey=key;roots=roadRootWindow(field,x,z);rootRevision++}
 }
 let close=false,field=null,tex=null,board=null,pen=null,abort=null,disposed=false,next=0,marked='',epoch=0
 function release(){roots=null;rootKey='';rootRevision++;epoch++;abort?.abort();abort=null;field=null;tex?.dispose();tex=null;
  if(board){board.width=board.height=1;board=pen=null}
  uniforms.siteRoad.value=backup;uniforms.roadRect.value.z=0;marked='';delete canvas.dataset.roadDetail}
 function request(){
  const controller=new AbortController();abort=controller;const id=epoch
  ;(async()=>{
    const uri=globalThis.maps?.streets||new URL('koeru-streets.bin.gz',import.meta.url)
    const r=await fetch(uri,{signal:controller.signal});if(!r.ok||!r.body)throw Error('No public road data')
    // Inspect at most one KiB as it arrives, while passing each chunk to the
    // native decompressor. No second download, payload buffer or decode.
    const h=new Uint8Array(1024);let used=0,stream=r.body
    if(typeof TransformStream!=='undefined')stream=stream.pipeThrough(new TransformStream({transform(chunk,ctrl){
     if(used<h.length){const n=Math.min(h.length-used,chunk.length);h.set(chunk.subarray(0,n),used);used+=n}ctrl.enqueue(chunk)
    }}))
    const buf=await new Response(stream.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()
    if(disposed||id!==epoch)return;field=decodeStreets(buf,streetCoatings(h.subarray(0,used),buf.byteLength))
   })().catch(()=>{if(id===epoch)next=performance.now()+30000}).finally(()=>{if(id===epoch)abort=null})
 }
 function update(p){
  if(!allowed||disposed)return
  rootView(p)
  if(p.lon<W-.03||p.lon>E+.03||p.lat<S-.02||p.lat>N+.02){if(field||abort||tex)release();return}
  // Do not compete for first frame/hero assets. At regional cruising height
  // the existing filtered survey suffices; the measured lines are a near-field detail.
  if(!uniforms.landmarkReady.value||Number.isFinite(uniforms.eyeAGL.value)&&uniforms.eyeAGL.value>780){
   if(marked){uniforms.roadRect.value.z=0;marked=''}return
  }
  if(!field){if(!abort&&performance.now()>=next&&typeof DecompressionStream!=='undefined')request();return}
  if(p.lon<W||p.lon>E||p.lat<S||p.lat>N){uniforms.roadRect.value.z=0;marked='';return}
  // Slow low flight resolves a 2m path to about three texels using the SAME canvas.
  const a=uniforms.eyeAGL.value;if(Number.isFinite(a)){if(a<27&&(p.speed||0)<66)close=true;else if(a>42||(p.speed||0)>84)close=false}
  const windowM=close?500:span,snap=close?64:step
  const cx=Math.round((p.lon-W)*X/snap)*snap,cz=Math.round((N-p.lat)*M/snap)*snap,key=cx+','+cz+':'+windowM
  if(marked===key)return
  if(!board){
   board=document.createElement('canvas');board.width=board.height=size;pen=board.getContext('2d',{alpha:false})
   if(!pen){release();next=Infinity;return}
   tex=new T.CanvasTexture(board);tex.anisotropy=2;tex.minFilter=T.LinearMipmapLinearFilter;tex.magFilter=T.LinearFilter;
   uniforms.siteRoad.value=tex
  }
  const left=cx-windowM/2,top=cz-windowM/2,px=size/windowM
  const ink=new Map(),set=new Set()
  for(let z=Math.max(0,Math.floor((top-22)/512));z<=Math.floor((top+windowM+22)/512);z++)
   for(let x=Math.max(0,Math.floor((left-22)/512));x<=Math.floor((left+windowM+22)/512);x++)
    for(const row of field.bins.get(x+32*z)||[])set.add(row)
  for(const r of set){
   if(r.xmax<left-22||r.xmin>left+windowM+22||r.zmax<top-22||r.zmin>top+windowM+22)continue
   // Modern ETAK material, where present, selects the existing material response;
   // no evidence here for lane paint, pavement chemistry, or historic condition.
   const bound=roadIsBound(r),k=r.width+':'+r.kind+':'+Number(bound);let a=ink.get(k);if(!a){a={path:new Path2D(),width:r.width,bound};ink.set(k,a)}a.path.addPath(r.path)
  }
  pen.setTransform(1,0,0,1,0,0);pen.fillStyle='black';pen.fillRect(0,0,size,size)
  pen.setTransform(px,0,0,px,-left*px,-top*px);pen.lineCap='round';pen.lineJoin='round'
  const lines=[...ink.values()].sort((a,b)=>a.width-b.width)
  // Blue is a separate, purely visual verge footprint. Draw *all* verges
  // before any road so that intersections cannot erase adjacent corridors.
  // Never expand R or the widths/centre lines read from the survey.
  pen.strokeStyle='rgb(0,0,255)'
  for(const a of lines){
   pen.lineWidth=a.width+Math.min(5.4,1.75+.43*a.width);pen.stroke(a.path)
  }
  for(const a of lines){
   pen.lineWidth=a.width;pen.strokeStyle='rgb(255,'+(a.bound?210:42)+',255)';pen.stroke(a.path)
  }
  tex.needsUpdate=true;marked=key
  uniforms.roadRect.value.set((W+left/X-15)/18,(N-(top+windowM)/M-51)/9,18*X/windowM,9*M/windowM)
  canvas.dataset.roadDetail=String(set.size)
 }
 return {update,get roots(){return roots},get rootRevision(){return rootRevision},dispose(){disposed=true;release()}}
}

