// Current public ETAK road centrelines and reported widths. Not 2014 imagery.
// An on-demand local footprint only: no names, private coordinates, URLs from a user or remote tiles.
const W=25.84,S=58.92,E=26.075,N=59.05,M=111320,X=M*Math.cos((N+S)*Math.PI/360)
const span=1440,size=768,step=160
export function decodeStreets(b){
 const v=new DataView(b)
 if(v.byteLength>400000||v.byteLength<4||v.getUint32(0)!==0x524f4431)throw Error('Invalid public road geometry')
 const data=[],bins=new Map()
 for(let i=4;i<v.byteLength;){
  if(v.byteLength-i<4)throw Error('Truncated public road')
  const width=v.getUint8(i)/4,kind=v.getUint8(i+1),n=v.getUint16(i+2,true);i+=4
  if(n<2||i+4*n>v.byteLength||![20,30,40,50,60,70,80].includes(kind)||width>50)throw Error('Invalid road section')
  const path=new Path2D();let xmin=Infinity,xmax=-Infinity,zmin=Infinity,zmax=-Infinity
  for(let j=0;j<n;j++){
   const x=v.getUint16(i,true)/2,z=v.getUint16(i+2,true)/2;i+=4
   if(x<0||x>(E-W)*X+.5||z<0||z>(N-S)*M+.5)throw Error('Outside public bounds')
   j?path.lineTo(x,z):path.moveTo(x,z);xmin=Math.min(x,xmin);xmax=Math.max(x,xmax);zmin=Math.min(z,zmin);zmax=Math.max(z,zmax)
  }
  const row={path,xmin,xmax,zmin,zmax,width:width||2,kind};data.push(row)
  for(let z=Math.floor(zmin/512);z<=Math.floor(zmax/512);z++)for(let x=Math.floor(xmin/512);x<=Math.floor(xmax/512);x++){
   const key=x+32*z;let bin=bins.get(key);if(!bin){bin=[];bins.set(key,bin)}bin.push(row)
  }
 }
 return {data,bins}
}
export function roadDetail(T,uniforms,canvas,allowed){
 const backup=uniforms.siteRoad.value
 let close=false,field=null,tex=null,board=null,pen=null,abort=null,disposed=false,next=0,marked='',epoch=0
 function release(){epoch++;abort?.abort();abort=null;field=null;tex?.dispose();tex=null;
  if(board){board.width=board.height=1;board=pen=null}
  uniforms.siteRoad.value=backup;uniforms.roadRect.value.z=0;marked='';delete canvas.dataset.roadDetail}
 function request(){
  const controller=new AbortController();abort=controller;const id=epoch
  ;(async()=>{
    const uri=globalThis.maps?.streets||new URL('koeru-streets.bin.gz',import.meta.url)
    const r=await fetch(uri,{signal:controller.signal});if(!r.ok||!r.body)throw Error('No public road data')
    const buf=await new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()
    if(disposed||id!==epoch)return;field=decodeStreets(buf)
   })().catch(()=>{if(id===epoch)next=performance.now()+30000}).finally(()=>{if(id===epoch)abort=null})
 }
 function update(p){
  if(!allowed||disposed)return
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
   // Palette/shoulders are illustrative. No lane paint, private access or pavement is claimed from centre-lines.
   const k=r.width+':'+r.kind;let a=ink.get(k);if(!a){a={path:new Path2D(),width:r.width,kind:r.kind};ink.set(k,a)}a.path.addPath(r.path)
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
   pen.lineWidth=a.width;pen.strokeStyle='rgb(255,'+(a.width>=5?210:42)+',255)';pen.stroke(a.path)
  }
  tex.needsUpdate=true;marked=key
  uniforms.roadRect.value.set((W+left/X-15)/18,(N-(top+windowM)/M-51)/9,18*X/windowM,9*M/windowM)
  canvas.dataset.roadDetail=String(set.size)
 }
 return {update,dispose(){disposed=true;release()}}
}

