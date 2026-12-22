// Public Estonian ALS bare-earth DTM and an optional Tatra Terrarium sheet.
// Only the Estonian sheets are EH2000. Neither is a 2014 bird altitude.
// Fixed same-origin assets only. An imported track cannot start this loader.
import {readWoodMask} from './wood-roof-mask.mjs'
const shorelineSHA={riisa:'2ec051469b3e98b5a7fc90713d54c5f773f14a147010c303fc06b476387a2d6f',koeru:'5ca192987fc75ec3e8507f8e1207fe2c5935138cf75af75a0fbf41141ef1c000'}
const specs=[
 ['riisa',24.947,58.459,25.025,58.499,896,896,15.8,.047],
 ['koeru',25.974,58.946,26.057,59.013,960,1472,80.7,.121]
]
export const sheets=specs.map(([key,w,s,e,n,W,H,base,step])=>({key,w,s,e,n,W,H,base,step,
 x:(w-15)/18,y:(s-51)/9,ix:18/(e-w),iy:9/(n-s),metresLon:111195*Math.cos((s+n)*Math.PI/360)}))
// Same window, filter and release path, in the alpine UV frame.
// No bank-distance layer: G stores the low four height bits.
const mountain={key:'tatra',w:19.88,s:49.085,e:20.34,n:49.355,W:1344,H:1200,
 x:(19.88-18.8)/2.4,y:(49.085-48.4)/1.8,ix:2.4/.46,iy:1.8/.27,
 base:0,step:16,fine:true,metresLon:72600}
const cap=(v,n)=>Math.max(0,Math.min(n-1,v)),sat=v=>Math.max(0,Math.min(1,v))
// Load only public, fixed study sheets. Distances are for a camera streaming
// guard, not a datum or an observation. The spatial fade finishes before unload;
// keeping the decoded bytes a little longer avoids re-requests at the threshold.
export function sheetDistance2(s,lon,lat){
 const dx=Math.max(0,s.w-lon,lon-s.e)*s.metresLon,dy=Math.max(0,s.s-lat,lat-s.n)*111195
 return dx*dx+dy*dy
}
export function sheetInfluence(distance2){
 if(distance2<=300*300)return 1
 if(distance2>=1250*1250)return 0
 const t=(Math.sqrt(distance2)-300)/950
 return 1-t*t*(3-2*t)
}
export function decodeRows(a,s){
 const count=s.W*s.H
 if(a.length!==2*count)throw Error('Invalid public ground dimensions')
 for(let i=0;i<count;i+=s.W)for(let j=i+1;j<i+s.W;j++)a[j]=(a[j]+a[j-1])&255
 const rg=new Uint8Array(count*2);for(let i=0;i<count;i++){rg[i*2]=a[i];rg[i*2+1]=a[count+i]}
 return rg
}
export function localHeight(a,s,x,y,base,ready){
 if(!ready||x<=0||y<=0||x>=1||y>=1)return base
 const px=cap(x*s.W-.5,s.W),py=cap(y*s.H-.5,s.H),i=Math.floor(px),j=Math.floor(py),
 f=px-i,g=py-j,k=j*s.W+i,next=Math.min(i+1,s.W-1)-i,up=(Math.min(j+1,s.H-1)-j)*s.W
 const v=(a[2*k]*(1-f)+a[2*(k+next)]*f)*(1-g)+(a[2*(k+up)]*(1-f)+a[2*(k+up+next)]*f)*g
 const low=s.fine?(a[2*k+1]*(1-f)+a[2*(k+next)+1]*f)*(1-g)+(a[2*(k+up)+1]*(1-f)+a[2*(k+up+next)+1]*f)*g:0
 // 2% perimeter smoothly registers to the regional mosaic; this ring is a blend.
 const t=sat(Math.min(x,y,1-x,1-y)*50),fuse=t*t*(3-2*t)*ready
 return base+(s.base+v*s.step+low-base)*fuse
}
export function mappedWater(a,s,u,v){
 const x=(u-s.x)*s.ix,y=(v-s.y)*s.iy
 if(x<.02||x>.98||y<.02||y>.98)return false
 const j=Math.floor(x*s.W),k=Math.floor(y*s.H)
 return a[2*(k*s.W+j)+1]>151 // Conservative: only over 3m inside the official bank.
}
// The optional static mask removes only root centres well inside mapped water.
export function wetRootMask(tail,key,meta){
 const hex=shorelineSHA[key];return hex&&readWoodMask(tail,Uint8Array.from(hex.match(/../g),b=>parseInt(b,16)),meta)
}
// Keep the roof and water checks on the one contract used by all three visual LODs and collision.
export function combinedFootprints(roofSource,waterSource,isWater){
 let lastRoof,lastWater,joined
 return ()=>{
  const r=roofSource(),w=waterSource()
  if(!w)return r
  if(!r)return w
  if(r===lastRoof&&w===lastWater)return joined
  lastRoof=r;lastWater=w
  return joined=r.mask?{mask:(i,j)=>r.mask(i,j)|w.mask(i,j)}:{
   near:(u,v)=>r.near(u,v)||!!w.mask(Math.floor(u*31000),Math.floor(v*28000)),
   contains:(u,v)=>isWater(u,v)||(r.near(u,v)&&r.contains(u,v))}
 }
}
export const surveyShader=`
uniform sampler2D publicDEM;
uniform vec4 publicRect;
uniform vec3 publicEncoding;
uniform float groundLowBits;
// RG: one shared lookup for the measured height and the signed bank distance.
vec2 surveyAt(vec2 st,out float weight){
 weight=0.;
 if(publicEncoding.z<=0.)return vec2(0.);
 vec2 q=(st-publicRect.xy)*publicRect.zw;
 float edge=min(min(q.x,q.y),min(1.-q.x,1.-q.y));if(edge<=0.)return vec2(0.);
 weight=smoothstep(0.,.02,edge)*publicEncoding.z;
 return textureLod(publicDEM,q,0.).rg;
}
float surveyedGround(vec2 st,float regional){
 if(publicEncoding.z<=0.)return regional;
 vec2 q=(st-publicRect.xy)*publicRect.zw;
 float edge=min(min(q.x,q.y),min(1.-q.x,1.-q.y));
 if(edge<=0.)return regional;
 vec2 rg=textureLod(publicDEM,q,0.).rg;
 float z=publicEncoding.x+dot(rg,vec2(publicEncoding.y,groundLowBits));
 return mix(regional,z,smoothstep(0.,.02,edge)*publicEncoding.z);
}`
export function surveyGround(T,un,canvas,allowed,onStaged=()=>{},handoff=null,alpine=false){
 let active=null,wanted=null,abort=null,pending=false,retry=0,start=0,disposed=false
 const stub=new T.DataTexture(new Uint8Array(1),1,1,T.RedFormat);stub.needsUpdate=true
 un.groundLowBits={value:alpine?255:0};un.publicDEM={value:stub};un.publicRect={value:new T.Vector4()};un.publicEncoding={value:new T.Vector3()}
 function clear(){
  abort?.abort();abort=null;pending=false;active?.texture.dispose();active=null;un.publicDEM.value=stub;un.publicEncoding.value.z=0
 }
 function adopt(s,a,tail,complete){
   const texture=new T.DataTexture(a,s.W,s.H,T.RGFormat);texture.magFilter=texture.minFilter=T.LinearFilter;texture.unpackAlignment=1;texture.needsUpdate=true
   active={s,a,texture,tail,tested:false,roots:null};start=performance.now()-(complete?2000:0);un.publicDEM.value=texture;un.publicRect.value.set(s.x,s.y,s.ix,s.iy);un.publicEncoding.value.set(s.base,255*s.step,complete?1:0)
   canvas.dataset.groundSurvey=s.key+(s.fine?'-terrain12':'-dtm5');if(!complete)onStaged()
 }
 // A renderer handoff reuses only the verified CPU bytes. No old GPU objects cross devices.
 if(allowed&&!alpine&&handoff){const s=sheets.find(v=>v.key===handoff.key)
  if(s&&handoff.dem instanceof Uint8Array&&handoff.dem.length===2*s.W*s.H&&handoff.tail instanceof Uint8Array){wanted=s;adopt(s,handoff.dem,handoff.tail,true)}}
 function update(lon,lat,inspect=false){
  if(!allowed||disposed)return
  // Peaks are visible tens of kilometres before the bird enters the grid.
  let s=alpine?mountain:wanted,dist=alpine?0:s?sheetDistance2(s,lon,lat):Infinity
  if(dist>=1450*1450){
   // Preserve the original cold-fetch rectangle: a pilot only passing nearby
   // never starts a download solely because this retention guard is wider.
   s=sheets.find(c=>lon>=c.w-.003&&lon<=c.e+.003&&lat>=c.s-.002&&lat<=c.n+.002)??null
   dist=s?sheetDistance2(s,lon,lat):Infinity
  }
  if(s!==wanted){clear();wanted=s;retry=0;canvas.dataset.groundSurvey='regional'}
  if(active){const now=performance.now();if(inspect===true)start=Math.min(start,now-2000);const t=sat((now-start)/2000);un.publicEncoding.value.z=t*t*(3-2*t)*sheetInfluence(dist);return}
  if(!s||pending||performance.now()<retry)return
  // A packed offline file has no implicit network fallback. Only named embedded assets count.
  const embedded=globalThis.maps, uri=embedded?.[s.key+'Ground']
  if(embedded&&!uri)return
  const url=uri||new URL(s.key+'-ground.bin.gz',import.meta.url).href
  const ctrl=new AbortController();abort=ctrl;pending=true
  ;(async()=>{
   const r=await fetch(url,{signal:ctrl.signal,credentials:'omit',referrerPolicy:'no-referrer'});if(!r.ok||!r.body)throw Error('ground unavailable')
   const raw=new Uint8Array(await new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()),end=2*s.W*s.H
   const a=decodeRows(raw.subarray(0,end),s),tail=raw.slice(end)
   if(disposed||ctrl.signal.aborted||wanted!==s)return
   adopt(s,a,tail,false)
  })().catch(()=>{if(!ctrl.signal.aborted){retry=performance.now()+30000;canvas.dataset.groundSurvey='regional-fallback'}}).finally(()=>{if(abort===ctrl)pending=false})
 }
 return {update, get revision(){return active?active.s.key+':'+Math.floor(8*un.publicEncoding.value.z):''},
  roots(meta){if(alpine||!active||un.publicEncoding.value.z<.75)return null
   if(!active.tested){const mask=wetRootMask(active.tail,active.s.key,meta);active.tested=true;active.roots=mask?{mask}:null}
   return active.roots},
  water(u,v){return !alpine&&!!active&&un.publicEncoding.value.z>.75&&mappedWater(active.a,active.s,u,v)},sample(u,v,regional){if(!active)return regional;const {s,a}=active;return localHeight(a,s,(u-s.x)*s.ix,(v-s.y)*s.iy,regional,un.publicEncoding.value.z)},
  // Safe conservative bound for short camera sweeps inside the detail window.
  // Returning too high only activates the real CPU surface test, never lifts the bird.
  ceiling(w,s,e,n){const a=active?.s;return a&&w<a.e&&e>a.w&&s<a.n&&n>a.s?a.base+a.step*255+(a.fine?15:0):-Infinity},
  dispose(){disposed=true;clear();stub.dispose()}}
}
// The fan descends from the eye to 53 km. A rectangular 96×132 grid wasted most
// of its near vertices across the spare width and stepped ~70 m forward at 400 m.
// Reuse its *existing* position/UV/index buffers; this pass never adds a draw or
// texture sample. Every region at/after legacy row 26 uses the original triangles.
export function remeshSurveyFan(mesh, detailed){
 const nx=96, ny=132, join=26, M=76, pos=mesh.attributes.position,uv=mesh.attributes.uv;
 const idx=mesh.index.array, rows=[];let nv=0,nt=0;
 function makeRow(n,t,warp){
  const start=nv;rows.push([start,n]);
  for(let x=0;x<=n;x++){
   const u=x/n,a=2*u-1;uv.setXY(nv,u,t);
   // Z is an unused attribute slot of this screen-facing geographic fan: it
   // redistributes only its lateral safety margin; never changes a DTM height.
   pos.setXYZ(nv++,u-.5,t-.5,warp?.5*warp*(a*a*a-a):0);
  }
 }
 if(detailed)for(let i=0;i<M;i++){
  const f=i/M, e=Math.min(1,(1-f*f)/.23);makeRow(32,join*f/ny,e*e*(3-2*e));
 }
 for(let k=detailed?join:0;k<=ny;k++)makeRow(nx,k/ny,0);
 // Preserve the original winding, diagonal and far-to-near submission order.
 // Stitch the one 32→96 transition exactly. Each shared edge has two faces.
 function tri(a,b,c){idx[nt++]=a;idx[nt++]=b;idx[nt++]=c}
 for(let i=rows.length-2;i>=0;i--){
  const [l,n]=rows[i],[h,m]=rows[i+1],mul=m/n;
  for(let j=0;j<n;j++){
   for(let k=0;k<mul;k++)tri(h+j*mul+k,l+j,h+j*mul+k+1);
   tri(l+j,l+j+1,h+(j+1)*mul);
  }
 }
 mesh.setDrawRange(0,nt);mesh.index.needsUpdate=true;uv.needsUpdate=true;pos.needsUpdate=true;
 return {vertices:nv,triangles:nt/3};
}
