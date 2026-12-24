// One fixed, public ESA WorldCover 2021 v200 study window; not a 2014 observation.
// Source pixels are categorical. North is row zero on both CPU and GPU. Never average IDs.
export const RIISA=Object.freeze({id:'esa-worldcover-2021-v200-riisa',west:24.922,south:58.458,east:25.060,north:58.529,width:1656,height:852})
const SIZE=RIISA.width*RIISA.height
const valid=new Uint8Array(256);for(const k of [0,10,20,30,40,50,60,70,80,90,95,100])valid[k]=1

// West and north edges included; east and south belong to the next tile.
export function studyCell(lon,lat){
 const s=RIISA
 if(!(lon>=s.west&&lon<s.east&&lat<=s.north&&lat>s.south))return -1
 return Math.min(s.height-1,Math.floor((s.north-lat)*12000))*s.width+Math.min(s.width-1,Math.floor((lon-s.west)*12000))
}

function nearby(lon,lat,marginM){
 const s=RIISA
 return lon>=s.west-marginM/58200&&lon<=s.east+marginM/58200&&lat>=s.south-marginM/111320&&lat<=s.north+marginM/111320
}

async function imageClasses(signal){
 // A file:// teaching pack may embed the exact published bytes; never fall through to the network.
 const embedded=globalThis.maps?.riisaCover
 if(!embedded&&/^(data|blob|file):/.test(import.meta.url))throw Error('Study layer not bundled')
 const url=embedded||new URL('./riisa-worldcover-2021.png',import.meta.url)
 const result=await fetch(url,{signal,credentials:'omit',referrerPolicy:'no-referrer',cache:'default'})
 if(!result.ok)throw Error('Study layer unavailable')
 const file=await result.blob()
 const bitmap=await createImageBitmap(file,{colorSpaceConversion:'none',premultiplyAlpha:'none'})
 let canvas
 try{
  const {width:w,height:h}=RIISA
  if(bitmap.width!==w||bitmap.height!==h)throw Error('Unexpected study raster size')
  canvas=document.createElement('canvas');canvas.width=w;canvas.height=h
  const ctx=canvas.getContext('2d',{willReadFrequently:true});ctx.drawImage(bitmap,0,0)
  const rgba=ctx.getImageData(0,0,w,h).data,raw=new Uint8Array(SIZE)
  for(let i=0,j=0;i<SIZE;i++,j+=4){
   const k=rgba[j]
   if(k!==rgba[j+1]||k!==rgba[j+2]||rgba[j+3]!==255||!valid[k])throw Error('Invalid study class')
   raw[i]=k
  }
  return raw
 }finally{bitmap.close();if(canvas)canvas.width=canvas.height=1}
}

// In-flight work is generation-scoped: late decode cannot resurrect a departed map.
// CPU and GPU switch in the same render update, not independently in asynchronous callbacks.
export function studyLoader(enabled,load,publish,clock=()=>performance.now(),onStaged=()=>{},region={size:SIZE,near:nearby,cell:studyCell},handoff=null){
 let job=null,staged=null,active=null,notBefore=0,failures=0,closed=false,blend=0,lastPaint=0
 if(enabled===true&&handoff instanceof Uint8Array&&handoff.length===region.size){active=handoff;blend=1;lastPaint=clock();publish(active)}
 function clear(){if(job){job.abort();job=null}staged=null;if(active){publish(null);active=null}blend=0;failures=0;notBefore=0}
 function update(lon,lat,agl,dt=0,inspect=false){
  if(enabled!==true||closed)return 0
  if(!Number.isFinite(agl)||!region.near(lon,lat,3300)||agl>4000){if(job||staged||active||failures)clear();return 0}
  if(staged){publish(staged);active=staged;staged=null;lastPaint=clock()}
  if(active){
   // Publishing a verified map is visual, not a simulation or UTC clock operation.
   // An explicit inspection settles the transition; other zero-dt probes do not.
   const now=clock(),wall=Math.max(0,(now-lastPaint)*.001);lastPaint=now
   blend=inspect===true?1:Math.min(1,blend+Math.min(.25,Math.max(wall,dt||0))/.60)
   return blend*blend*(3-2*blend)
  }
  if(!job&&failures<3&&clock()>=notBefore&&region.near(lon,lat,1550)&&agl<=2400){
   const request=job=new AbortController()
   Promise.resolve().then(()=>load(request.signal)).then(raw=>{
    if(request!==job||closed)return
    if(!(raw instanceof Uint8Array)||raw.length!==region.size)throw Error('Incomplete study layer')
    staged=raw;job=null;onStaged()
   }).catch(()=>{if(request===job&&!closed){job=null;failures++;notBefore=clock()+(failures===1?2000:12000)}})
  }
  return 0
 }
 return {get classes(){return active},update,sample(lon,lat){if(!active)return 0;const i=region.cell(lon,lat);return i<0?0:active[i]},dispose(){closed=true;clear()}}
}
export function riisaStudyCover(T,publicTeaching,onStaged,handoff=null,canvas=null){
 // No upper-layer allocation or network on private playback; one shared 1x1 unknown.
 const tex=(data,width,height)=>{const t=new T.DataTexture(data,width,height,T.RedFormat,T.UnsignedByteType)
  t.flipY=false;t.generateMipmaps=false;t.magFilter=t.minFilter=T.NearestFilter;t.unpackAlignment=1;t.needsUpdate=true;return t}
 const none=tex(new Uint8Array(1),1,1)
 const uniforms={studyCover:{value:none},studyBlend:{value:0}}
 // Relinquish renderer-owned subscriptions while its context is lost. The
 // north-up classification bytes stay attached, including the unknown texel.
 function invalidateGPU(){
  const atlas=uniforms.studyCover.value
  none.dispose();none.needsUpdate=true
  if(atlas!==none){atlas.dispose();atlas.needsUpdate=true}
 }
 canvas?.addEventListener?.('webglcontextlost',invalidateGPU)
 const state=studyLoader(publicTeaching,imageClasses,data=>{
  const previous=uniforms.studyCover.value
  uniforms.studyCover.value=data?tex(data,RIISA.width,RIISA.height):none
  if(previous!==none)previous.dispose()
 },undefined,onStaged,undefined,handoff)
 return {uniforms,get classes(){return state.classes},sample:state.sample,update(lon,lat,visualAGL,dt,inspect){uniforms.studyBlend.value=state.update(lon,lat,visualAGL,dt,inspect)},
  dispose(){canvas?.removeEventListener?.('webglcontextlost',invalidateGPU);state.dispose();none.dispose()}}
}


// Contemporary public Koeru: one-bit conservative interior arable veto, CPU only.
// Zero is no decision, never "no vegetation". No scientific classification,
// positive grass, Riisa study texture, shader, native GPU or collision changes.
const KOERU_CROP=Object.freeze({west:25.974,south:58.946,east:26.057,north:59.013,width:960,height:1472})
const CROP_BYTES=KOERU_CROP.width*KOERU_CROP.height/8
export function koeruCropCell(u,v){
 const x=(15+18*u-KOERU_CROP.west)/(KOERU_CROP.east-KOERU_CROP.west),
 y=(KOERU_CROP.north-(51+9*v))/(KOERU_CROP.north-KOERU_CROP.south);
 return x>=0&&x<1&&y>=0&&y<1?Math.floor(y*KOERU_CROP.height)*KOERU_CROP.width+Math.floor(x*KOERU_CROP.width):-1
}
export function koeruCropVeto(enabled,onStaged){
 const embedded=globalThis.maps?.koeruCropRoot
 if(!enabled||typeof DecompressionStream!=='function'||!globalThis.crypto?.subtle||
  (!embedded&&(globalThis.maps||!/^https?:/.test(import.meta.url))))return null
 const s=KOERU_CROP,near=(lon,lat,m)=>lon>=s.west-m/57280&&lon<=s.east+m/57280&&lat>=s.south-m/111320&&lat<=s.north+m/111320
 const state=studyLoader(true,async signal=>{
  const r=await fetch(embedded||new URL('./koeru-crop-root.bin.gz',import.meta.url),{signal,credentials:'omit',referrerPolicy:'no-referrer'})
  if(!r.ok||!r.body)throw Error('Crop root unavailable')
  const raw=new Uint8Array(CROP_BYTES),reader=r.body.pipeThrough(new DecompressionStream('gzip')).getReader();let written=0
  try{
   for(;;){const {value,done}=await reader.read();if(done)break
    if(value.byteLength>CROP_BYTES-written){await reader.cancel();throw Error('Oversized crop root')}
    raw.set(value,written);written+=value.byteLength
   }
  }finally{reader.releaseLock()}
  if(written!==CROP_BYTES||Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',raw)),v=>v.toString(16).padStart(2,'0')).join('')!=='27bff48278e50ca15e1aad830b8525e93dbd5e516ad6ec8b8304de459f4f6392')throw Error('Invalid crop root')
  return raw
 },()=>{},undefined,onStaged,{size:CROP_BYTES,near,cell:()=>-1})
 return {update(lon,lat,agl,mapped){
   state.update(lon,lat,mapped?agl:NaN)
   return state.classes!==null
  },test(u,v){
   const i=koeruCropCell(u,v),data=state.classes
   return Boolean(data&&i>=0&&(data[i>>3]&(1<<(i&7))))
  },dispose:state.dispose}
}

// CPU chart and 3-D teaching scene share the validated categorical decoder.
export {imageClasses as readStudyClasses}
