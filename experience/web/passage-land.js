// Material-only LOD for the existing ground fan. No flight state, mesh heights,
// cover codes, survey samples, camera limits or obstacle queries are altered.
// Geographic bounds are public teaching sites, never derived from a user file.
const regions=[
 {id:'koeru',box:[25.924,58.953,26.040,59.013],size:3584},
 {id:'riisa',box:[24.927,58.460,25.047,58.522],size:3072}
]
const quick=[25.961,58.978,26.026,59.022]
function near([w,s,e,n],x,y,pad){
 return x>w-1.95*pad&&x<e+1.95*pad&&y>s-pad&&y<n+pad
}
// Both rectangles must fit in the fully authored valley core. An enclosing
// circle is convex; checking its farthest axis-aligned corner suffices. The
// same kilometre scale is used in ravine(). These are fixed public sheets.
export function valleyCoversKoeru(frame){
 if(!Number.isFinite(frame?.x)||!Number.isFinite(frame?.y))return false
 return [regions[0].box,quick].every(([w,s,e,n])=>{
  const east=Math.max(Math.abs((w-15)/18-frame.x),Math.abs((e-15)/18-frame.x))*1120
  const north=Math.max(Math.abs((s-51)/9-frame.y),Math.abs((n-51)/9-frame.y))*1000
  return east*east+north*north<18.5*18.5 // 500m margin inside the 19km complete core
 })
}
export function landReference(T,un,r,canvas,allowed,ready,releaseBed){
 const empty=un.cover.value
 un.fieldOptics={value:empty};un.opticalReady={value:0}
 un.landRect={value:new T.Vector4()};un.landGrade={value:0}
 const packed=globalThis.maps
 const packedSite=regions.find(s=>packed?.siteLand?.site===s.id||(s.id==='koeru'&&packed?.sitePhoto?.site==='koeru'))
 const active=allowed&&(packed?!!packedSite:/^https?:/.test(import.meta.url))
 const reduced=globalThis.navigator?.connection?.saveData===true
 const maxSide=Math.min(r.capabilities.maxTextureSize,
  (globalThis.navigator?.deviceMemory||8)<4?1536:4096)
 let selected=null,ctl=null,started=0,retryAfter=0,coveredKoeru
 // Keep the decoded public ImageBitmap alive across GPU loss; close it only on
 // geographic release. The shared regional fallback is not owned by this layer.
 function invalidateGPU(){const tex=un.fieldOptics.value;if(tex!==empty){tex.dispose();tex.needsUpdate=true}}
 if(active)canvas.addEventListener?.('webglcontextlost',invalidateGPU)
 function detach(){
  const tex=un.fieldOptics.value
  if(tex!==empty){tex.image.close?.();tex.dispose();un.fieldOptics.value=empty}
 }
 function clear(){
  ctl?.abort();ctl=null;selected=null;retryAfter=0;detach()
  un.opticalReady.value=0;un.landGrade.value=0
  delete canvas.dataset.fieldOptics;delete canvas.dataset.landResponse
 }
 async function read(region,preview,signal){
  const name=preview?'koeru.webp':region.id+'-land.webp'
  let blob
  if(packed){
   const fixed=await import('./passage-orthophoto.js')
   blob=preview?fixed.packedOrthophoto(region.id,allowed):fixed.packedLandMaterial?.(region.id,allowed)
   if(!blob)throw Error('Selected public land material is not embedded')
  }else{
  const url=new URL('./cartography/topo/'+name,import.meta.url)
  const req=await fetch(url,{signal,credentials:'omit',referrerPolicy:'no-referrer'})
  if(!req.ok)throw Error('Public land material unavailable')
  blob=await req.blob()
  }
  const options={imageOrientation:'flipY',premultiplyAlpha:'none',colorSpaceConversion:'none'}
  if(!preview&&region.size>maxSide)Object.assign(options,{resizeWidth:maxSide,resizeHeight:maxSide,resizeQuality:'high'})
  const img=await createImageBitmap(blob,options)
  if(signal.aborted){img.close();return}
  const tex=new T.Texture(img);tex.flipY=false;tex.minFilter=T.LinearMipmapLinearFilter
  tex.magFilter=T.LinearFilter;tex.anisotropy=Math.min(8,r.capabilities.getMaxAnisotropy())
  tex.needsUpdate=true
  const [w,s,e,n]=preview?quick:region.box
  // One existing sampler, one live material. Always register the geographic
  // rectangle before the frame that first binds the corresponding samples.
  releaseBed()
  detach()
  un.landRect.value.set((w-15)/18,(s-51)/9,18/(e-w),9/(n-s))
  un.fieldOptics.value=tex;un.landGrade.value=preview?1:2
  started=performance.now();un.opticalReady.value=0
  if(region.id==='koeru')canvas.dataset.fieldOptics='koeru-photo-study'
  canvas.dataset.landResponse=region.id+(preview?'-preview':'-material')
  ready()
 }
 async function begin(region,signal){
  // While loading the higher LOD we can already use the small existing chart.
  if(region.id==='koeru'&&un.landGrade.value===0){
   try{await read(region,true,signal)}catch{/* the two inputs are independent */}
  }
  if(signal.aborted||(packed&&packed.siteLand?.site!==region.id)||(!packed&&reduced&&un.landGrade.value>0))return
  try{await read(region,false,signal)}
  catch{if(!signal.aborted)retryAfter=performance.now()+45000}
 }
 function update(lon,lat,still,valleyFrame){
  if(!active){if(selected)clear();return}
  // An explicitly selected offline site already contains its bytes. Keep its original optical path.
  if(coveredKoeru===undefined)coveredKoeru=!packed&&valleyCoversKoeru(valleyFrame)
  if(selected&&!near(selected.box,lon,lat,.061))clear()
  if(!selected)selected=packed?
   (near(packed.siteLand?packedSite.box:quick,lon,lat,.028)?packedSite:null):
   regions.find(s=>near(s.box,lon,lat,.028))
  if(!selected||(coveredKoeru&&selected.id==='koeru'))return
  if(!ctl||retryAfter&&performance.now()>retryAfter){
   retryAfter=0;ctl=new AbortController()
   begin(selected,ctl.signal)
  }
  if(un.landGrade.value)un.opticalReady.value=still?1:Math.max(un.opticalReady.value,Math.min(1,(performance.now()-started)/740))
 }
 return {update,dispose(){if(active)canvas.removeEventListener?.('webglcontextlost',invalidateGPU);clear()}}
}

// Keep the original red noise channel byte-for-byte. The second channel is
// crown height, not baked highlights. It can be looked up from either side
// of the solar bearing and downsampled with exactly the same footprint.
export function canopyChannel(grain){
 const data=new Uint8Array(grain.length*2)
 for(let i=0;i<grain.length;i++)data[i*2]=grain[i]
 let s=21853
 const sample=()=>{s=(Math.imul(s,1664525)+1013904223)>>>0;return s/4294967296}
 for(let k=0;k<8700;k++){
  const x=sample()*512,y=sample()*512,rx=1.45+4.1*sample(),ry=rx*(.73+.54*sample())
  const h=139+112*sample(),round=sample()>.48
  for(let j=Math.floor(y-ry);j<=y+ry;j++){
   const z=(j-y)/ry
   for(let i=Math.floor(x-rx);i<=x+rx;i++){
    const u=(i-x)/rx,t=1-u*u-z*z
    if(t<=0)continue
    const b=((j&511)*512+(i&511))*2
    const v=h*(round?Math.sqrt(t):t)*(.84+.16*data[b]/255)
    if(v>data[b+1])data[b+1]=v
   }
  }
 }
 return data
}

// Field codes and original crown/noise bytes never pass through an image decoder.
// Only a small photographic analogue of fine straw relief is decoded; no site
// image, geographic claim or simulated plant position is inferred from it.
export function packGrassOptics(rg,detail,n){
 if(!(rg instanceof Uint8Array)||rg.length!==2*512*512||n!==256||detail.length!==4*n*n)throw Error('bad grass microstructure');
 const out=new Uint8Array(512*512*4);
 for(let y=0;y<512;y++)for(let x=0;x<512;x++){
  const i=y*512+x,j=4*((y&255)*n+(x&255));
  out[4*i]=rg[2*i];out[4*i+1]=rg[2*i+1];out[4*i+2]=detail[j];out[4*i+3]=255;
 }return out;
}
export function grassOptics(T,uniforms,original,packed,ready){
 let live=null,busy=false,dead=false,retry=0,controller=null;
 return {request(){
  if(live||busy||dead||performance.now()<retry||packed&&!packed.swardRelief)return;
  busy=true; controller=new AbortController();
  (async()=>{
   const url=packed?.swardRelief||new URL('riisa-sward-relief.webp',import.meta.url);
   const res=await fetch(url,{signal:controller.signal});if(!res.ok)throw Error('stray grass response');
   const bitmap=await createImageBitmap(await res.blob());
   let bytes;
   try{if(bitmap.width!==256||bitmap.height!==256)throw Error('unexpected grass size');
    const c=document.createElement('canvas');c.width=c.height=256;
    const ctx=c.getContext('2d');ctx.drawImage(bitmap,0,0);bytes=ctx.getImageData(0,0,256,256).data;
   }finally{bitmap.close()}
   if(dead)return;
   const tex=new T.DataTexture(packGrassOptics(original.image.data,bytes,256),512,512,T.RGBAFormat);
   tex.wrapS=original.wrapS;tex.wrapT=original.wrapT;tex.magFilter=original.magFilter;tex.minFilter=original.minFilter;
   tex.anisotropy=original.anisotropy;tex.generateMipmaps=true;tex.needsUpdate=true;
   live=tex;uniforms.grainMap.value=tex;uniforms.swardReady.value=1;original.dispose();ready();
  })().catch(()=>{retry=performance.now()+90000}).finally(()=>{busy=false});
 },dispose(){dead=true;controller?.abort();if(live){live.dispose();uniforms.grainMap.value=original}uniforms.swardReady.value=0}};
}

// Matte stubble and erect blades describe one public grassland material.
// The two spatial shapes are porous tussocks and broader flattened straw, not
// individual geolocated plants. Coordinates repeat exactly after 2048 m.
const swardOptics=`
uniform vec4 swardPhase;uniform float swardReady;
vec2 swardMassUV(vec2 m){return mat2(4.,1.,-2.,3.)*m/2048.;}
vec3 swardFiber(vec3 base,float mass,float dry){
 // Polish a stalk out of its own ground reflectance. Broad hue and exposure
 // come from the surveyed surface, not a green/brown random field.
 float luma=dot(base,vec3(.23,.69,.08));
 // A grass shoot intercepts overhead light differently from its flat, measured
 // substrate: lower the gold return, preserving actual meter-scale variation.
 vec3 khaki=mix(vec3(.75,1.06,.54),vec3(1.13,.975,.66),clamp(.19+.59*dry-.13*(mass-.5),0.,1.));
 vec3 surface=mix(base,khaki*(.054+.68*luma),.69);
 return surface;

}
`
export const landForms=`
${swardOptics}
 // Distances here are geographic; camera yaw, roll and altitude do not drag
 // the planting direction, lighting pattern or grain through a field.
 float landBand(float stepKm,float footprint){
  return 1.-smoothstep(.24,.74,footprint/stepKm);
 }
 vec3 pasture(vec2 p,float coarse,float fine,float seeds,float waterTable){
  float grassSeed=texture2D(materials,p*.93+seeds*.004).g;
  float grow=smoothstep(.18,.82,.28*coarse+.38*seeds+.34*fine+.18*waterTable);
  vec3 dry=mix(vec3(.115,.093,.040),vec3(.265,.205,.081),coarse);
  vec3 green=mix(vec3(.034,.072,.028),vec3(.136,.204,.060),seeds);
  return mix(dry,green,grow)*(.74+.21*fine+.31*grassSeed);
 }
 vec3 rotationCrop(float x){
  // Stubble, ploughed earth and green cover have different responses, not
  // a single brown-green gradient applied uniformly to every region.
  vec3 a=mix(vec3(.040,.084,.025),vec3(.142,.219,.059),smoothstep(.0,.31,x));
  vec3 b=mix(vec3(.095,.055,.027),vec3(.248,.156,.071),smoothstep(.41,.71,x));
  vec3 stubble=mix(vec3(.182,.169,.058),vec3(.364,.273,.116),smoothstep(.67,1.,x));
  return mix(mix(a,b,smoothstep(.31,.43,x)),stubble,smoothstep(.62,.75,x));
 }
 vec3 farming(vec2 p,vec2 bend,float soil,float coarse,float detail,float footprint){
  // Dominant headings on the order of kilometres, changing-width strips
  // within them. Fade line pairs, tramlines and headlands independently.
  vec2 region=mat2(.928,.372,-.372,.928)*(p+.016*bend);
  float end=landBand(.074,footprint);
  float band=floor(region.y*4.65);
  float s=rnd(vec2(band,18.)),w=mix(.175,.69,s);
  float x=(region.x+s*.74)/w;
  vec2 key=vec2(floor(x),band);
  float a=rnd(key),b=rnd(key+98.);
  vec2 inset=abs(fract(vec2(x,region.y*4.65))-.5);
  vec2 edge=(.5-inset)*vec2(w,.215);
  float margin=min(edge.x,edge.y);
  float boundary=(1.-smoothstep(.0008,.0037+footprint*.6,margin))*landBand(.014,footprint);
  float angle=(b-.5)*.19+step(.63,a)*1.570796;
  float swath=dot(region,vec2(cos(angle),sin(angle)))+.0011*(coarse-.5);
  float stripe=cos(swath*321.);
  float doubleTrack=abs(abs(fract(swath*44.)-.5)-.047);
  float track=(1.-smoothstep(.007,.037+footprint*18.,doubleTrack))*landBand(.004,footprint);
  float head=(1.-smoothstep(.004,.014,margin))*landBand(.032,footprint);
  float type=clamp(.51+(soil-.50)*1.34+(a-.5)*.56*end,0.,1.);
  vec3 c=rotationCrop(type)*(.81+.19*coarse+.18*detail);
  c*=1.+(.064*stripe*landBand(.018,footprint)-.20*track)*(1.-head);
  c=mix(c,c*vec3(1.16,1.06,.85),head*.77);
  return mix(c,mix(vec3(.024,.048,.017),vec3(.143,.113,.057),b),boundary*.74);
 }
 // Heights of grouped crowns and single crowns, in two different bands.
 // Sample the lit face and the projected shadow independently. Close trees
 // are still the original instanced trees with their original positions.
 vec3 treeCover(vec2 p,vec2 light,float high,float coarse,float grove,float detail,float footprint){
  float standPatch=texture2D(materials,p*.094).g;
  vec2 uv=(p*1.82+vec2(standPatch,grove)*.027);
  float tip=texture2D(grainMap,uv).g;
  float up=texture2D(grainMap,uv+light*.0047).g;
  float shadow=texture2D(grainMap,uv+light*(.008/max(.38,high))).g;
  float lobe=.72*tip+.28*detail;
  float species=smoothstep(.26,.69,standPatch*.49+grove*.27+coarse*.24);
  vec3 pine=mix(vec3(.010,.026,.019),vec3(.044,.077,.033),standPatch);
  vec3 deciduous=mix(vec3(.062,.099,.021),vec3(.206,.123,.027),smoothstep(.58,.80,grove+.18*(detail-.5)));
  vec3 c=mix(pine,deciduous,species*.84);
  float beam=.29+.71*max(daylight,lunarPower);
  float relief=clamp(.53+1.16*lobe+beam*(.86*(tip-up)-.72*max(0.,shadow-tip)),.28,1.96);
  return c*mix(1.,relief,landBand(.026,footprint))*(.72+.43*grove+.29*detail);
 }
 float fineSoil(vec2 km,float footprint,float moist){
  // World-anchored small clods and tussocks. Integrate away at distance.
  float gain=landBand(.004,footprint);
  if(gain<.002)return 1.;
  float tufts=texture2D(materials,km*1.77).g;
  vec2 speck=texture2D(grainMap,km*17.71).rg;
  float surface=(tufts-.5)*.32+(speck.r-.5)*.42+(speck.g-.42)*.29;
  return 1.+gain*surface*(1.-.32*moist);
 }
`

// Short blades, swaying seed heads and tiny petal clusters live in the shared
// ground frame. Each tuft is separate three-dimensional geometry. The grid
// snaps to earth coordinates, not to camera pixels; no object list grows as
// the bird travels. Non-alpine wetlands only use the herbaceous variation.
export function understory(T,surface,un,alpine,herbage,revision,bogWindow,ridgeGround,ridgeSun){
 if(typeof herbage!=='function'||typeof revision!=='function')return ()=>{} // previous cached caller has no land mask
 const geom=new T.InstancedBufferGeometry(),vertices=[],traits=[]
 let seed=12187
 const rand=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296}
 function point(x,y,z,k){vertices.push(x,y,z);traits.push(k)}
 for(let i=0;i<9;i++){
  const ang=i*2.39996,a=Math.sin(ang),b=Math.cos(ang)
  const x=(rand()-.5)*.47,z=(rand()-.5)*.47
  const width=.024+.041*rand(),height=.17+.29*rand(),lean=.04+.18*rand()
  point(x-a*width,-.054,z+b*width,i*.061)
  point(x+a*width,-.054,z-b*width,i*.061)
  point(x+lean*b,height,z+lean*a,i*.061)
 }
 // A narrow stem and six lobes. The silhouette is not a texture facing the eye.
 point(-.009,-.02,.0,0);point(.009,-.02,0,0);point(.02,.58,.01,0)
 for(let i=0;i<6;i++){
  const angle=i*Math.PI/3,x=Math.cos(angle)*.066,z=Math.sin(angle)*.066
  point(.02,.518,.01,2)
  point(.02+x-.44*z,.563+.023*rand(),.01+z+.44*x,3)
  point(.02+x+.44*z,.563+.023*rand(),.01+z-.44*x,3)
 }
 geom.setAttribute('position',new T.Float32BufferAttribute(vertices,3))
 geom.setAttribute('organ',new T.Float32BufferAttribute(traits,1))
 geom.instanceCount=0
 // Optional geometry channel reuses the existing 16 triangles per dry clump.
 // Five curved leaves fold outward at unequal heights; one low straw lies almost flat.
 // Other habitats use the original geometry and flower traits without alteration.
 if(!alpine){
  const blade=[],org=(p,t)=>blade.push(...p,t);
  // These are five separately leaning *sheaves*, not five oversized blades.
  // Their narrow roots converge; the silhouette opens into curved, split stems.
  const make=(a,x,z,w,h,l,drop,id)=>{
   const dx=Math.cos(a),dz=Math.sin(a),c=(r,k,y)=>[x+r*dx-k*dz,y,z+r*dz+k*dx];
   const p=c(0,-w*.28,-.012),q=c(0,w*.28,-.014),v=c(l*.31,-w,h*.70),u=c(l*.45,w*.85,h*.81),t=c(l,w*.21,h*drop);
   for(const [pt,t0] of [[p,0],[q,0],[v,.56],[q,0],[u,.63],[v,.56],[v,.56],[u,.63],[t,1]])org(pt,id+t0*.9);
  };
  make(-.27,-.036,.004,.09,.280,.225,.70,0);
  make(1.66,-.019,.009,.072,.343,.206,.97,1);
  make(3.41,-.028,.022,.086,.221,.246,.43,2);
  make(4.72,.062,-.061,.070,.162,.183,.51,3);
  make(2.62,.048,-.053,.076,.225,.175,.86,4);
  org([.052,-.015,.079],5);org([.019,-.015,.101],5);org([.214,.049,.226],5.9);
  geom.setAttribute('swardBlade',new T.Float32BufferAttribute(blade,4));
 }
 const side=166,step=.49
 const offsets=new Float32Array(side*side*2)
 const tiles=new T.InstancedBufferAttribute(offsets,2).setUsage(T.DynamicDrawUsage)
 geom.setAttribute('plot',tiles)
 let saved='',visible=0,band=-1
 // The tuft shader's thinning sample is bilinear, repeat wrapped and LOD 0.
 // Reuse its existing RG8 pixels; a 3-code margin also covers normalized-texture filtering error.
 const tex=un.grainMap?.value,img=tex?.image
 const grain=img?.data instanceof Uint8Array&&img.data.length===512*512*2&&img.width===512&&img.height===512&&
  tex.format===T.RGFormat&&tex.type===T.UnsignedByteType&&tex.magFilter===T.LinearFilter&&
  tex.wrapS===T.RepeatWrapping&&tex.wrapT===T.RepeatWrapping&&!tex.flipY?img.data:null
 const rad2=new Float32Array(256),rows=[];
 let ridge=null;const canShade=alpine&&ridgeGround&&typeof ridgeSun==='function';
 if(alpine)un.herbDirect={value:new T.Vector3()};

 const meadowKeep=alpine?Uint8Array.from({length:256},(_,i)=>{
  const m=Math.min(1,Math.max(0,(i/255-.195)/(.76-.195)));
  return Math.min(255,Math.ceil(255*(.37+.63*m*m*(3-2*m)))+3);
 }):null
 function thresholds(h){
  const t=Math.min(1,Math.max(0,(Math.max(0,2*h-1)-29)/25)),coverage=1-t*t*(3-2*t)
  for(let b=0;b<256;b++){
   const threshold=Math.max(0,b-3)/255
   if(threshold>coverage){rad2[b]=-1;continue}
   const y=1-threshold/Math.max(coverage,1e-8)
   // Invert 1-smoothstep(27,54,r). The extra 3m contains full jitter and subcell camera drift.
   const r=27+27*(.5-Math.sin(Math.asin(1-2*y)/3))+3
   rad2[b]=r*r
  }
 }
 function thinningCode(i,j){
  const x=(i+192)&511,y=(j+78)&511,s=(y<<9)+x,t=((y+1)&511)*512+x,dx=x===511?-511:1
  return Math.floor(.152*(.488*grain[2*s]+.512*grain[2*(s+dx)])+.848*(.488*grain[2*t]+.512*grain[2*(t+dx)]))
 }
 // A byte per reached seed tile row, built on demand. Do not decode the same four noise texels for every moving frame.
 function codesFor(y){const j=y&511;if(rows[j])return rows[j]
  const codes=new Uint8Array(512);for(let i=0;i<512;i++)codes[i]=thinningCode(i,j)
  return rows[j]=codes
 }
 un.grassPhase={value:new T.Vector3()};un.grassFlow={value:new T.Vector2()}
 un.sedgeSeason={value:0};un.meadowMonth??={value:-2};un.meadowScreen??={value:360}
 const vertex=(wet=false)=>`
  ${wet?'uniform float sedgeSeason;uniform float meadowScreen;attribute vec4 sedgeEdge;':''}
  ${!wet&&!alpine?swardOptics+'attribute vec4 swardBlade;uniform sampler2D fieldOptics;uniform vec4 landRect;uniform float opticalReady,landGrade;':''}
  ${alpine?'uniform float meadowMonth,meadowScreen;uniform vec3 herbDirect;':''}
  attribute vec2 plot;
  attribute float organ;
  uniform vec3 grassPhase;
  uniform vec2 grassFlow;
  varying vec3 pigment; varying vec3 sprayUV;
  void main(){
   sprayUV=vec3(0.,0.,-1.);
   vec2 cell=floor(grassPhase.xy+heading*32.)+${alpine?'vec2(floor(plot.x),plot.y)':!wet?'vec2(floor(plot.x),plot.y)':'plot'};
   vec2 texUV=(mod(cell,512.)+.5)/512.;
   vec2 seed=textureLod(grainMap,texUV,0.).rg;
   float angle=6.283185*seed.r;
   vec2 axis=vec2(cos(angle),sin(angle));
   vec2 metres=vec2(1000.)/scaleUV/(vertical>600.?vec2(174000.,200000.):vec2(1120000.,1000000.));
   vec2 en=(cell-grassPhase.xy+.51+.445*axis)*.49*metres;
   float dist=length(en),forward=dot(en,heading);
   if(forward<.2||abs(dot(en,vec2(heading.y,-heading.x)))>forward*1.26+1.||dist>54.){
    gl_Position=vec4(2.,2.,2.,1.);return;
   }
   vec2 st=origin+en*.001*scaleUV;
   float ground=groundHeight(st,en*.001);
   vec2 uv=groundKm(st);
   ${alpine?`    vec2 geo=(st*vec2(2.4,1.8)+vec2(.8,-2.6))*vec2(12000.,-12000.);
    vec2 edge1=min(geo-vec2(24044.,21028.),vec2(24108.,21076.)-geo);
    vec2 edge2=min(geo-vec2(25198.,21375.),vec2(25278.,21455.)-geo);
    bool hala=min(edge1.x,edge1.y)>=0.;
    bool trueMeadow=meadowMonth>=0.&&(hala||min(edge2.x,edge2.y)>=0.);
`:''}
   float cluster=textureLod(materials,${wet?"uv*vec2(.85,1.24)":alpine?"(trueMeadow?uv*vec2(.36,.137):uv*.51)":"uv*.51"},0.).g;
   float vigor=.44+.73*cluster+.57*seed.g;
   float cover=(1.-smoothstep(27.,54.,dist))*(1.-smoothstep(29.,54.,eyeAGL));
   ${alpine?'cover*=1.-smoothstep(1620.,1850.,ground);':`
   float certainty;vec2 shore=surveyAt(st,certainty);cover*=1.-certainty*smoothstep(.44,.50,shore.g);
   `}
   float group=textureLod(grainMap,texUV+vec2(.196,.453),0.).r;
   bool bloom=organ>1.;
   ${!wet&&!alpine?'bool riisaGrass=fract(plot.x)>.20;if(riisaGrass)bloom=false;':''}
   float thinning=textureLod(grainMap,texUV+vec2(.376,.154),0.).r;
   if(cover<.038||thinning>cover||(bloom&&(group>.029+.27*smoothstep(.29,.70,cluster)||dist>49.))){
    gl_Position=vec4(2.,2.,2.,1.);return;
   }
   vec3 root=vec3(.026,.041,.012),tip=mix(vec3(.052,.100,.016),vec3(.149,.188,.037),seed.g);
   float t=max(0.,position.y)*1.92;
   pigment=mix(root,tip,min(1.,t))*(.58+.71*seed.r+.24*organ);
   if(bloom){
    vec3 petal=seed.r<.17?vec3(.38,.214,.91):seed.r<.30?vec3(.91,.871,.693):vec3(1.19,.639,.019);
    pigment=organ<2.5?vec3(.419,.177,.008):petal;
   }
   ${wet?`
    float stand=cluster;
    float mass=smoothstep(.23,.73,stand);
    vigor*=.40+.87*mass+.14*seed.g;
    float leaf=clamp(position.y*2.40,0.,1.),side=fract(abs(organ)*.731+seed.g*.23);
    float straw=smoothstep(.55,.91,side*.67+mass*.33+sedgeSeason*.44);
    vec3 green=mix(vec3(.084,.112,.043),vec3(.145,.189,.061),leaf);
    vec3 cured=mix(vec3(.113,.088,.039),vec3(.227,.191,.084),leaf);
    pigment=mix(green,cured,straw)*(.81+.30*seed.g);
   `:''}
   ${alpine?`
    float crownWidth=1.;
    if(trueMeadow){
      float stand=cluster;
      float projected=.032*projectionMatrix[1][1]*.5*meadowScreen/max(1.,length(vec2(dist,eyeAGL)));
      float resolved=smoothstep(.36,1.15,projected);
      float mound=smoothstep(.195,.76,seed.g);
      if(thinning>mix(.12+.56*mound,.37+.63*mound,resolved)){gl_Position=vec4(2.,2.,2.,1.);return;}
      crownWidth=mix(2.18,1.22,resolved)*(.72+.45*mound);
      float l=clamp(position.y*2.4,0.,1.),tall=smoothstep(.30,.74,stand);
      float fringe=smoothstep(.35,.86,.67*stand+.33*seed.g);
      // Native grass, not a new mesh. Short turf and taller tufts exchange
      // continuously; only the Hala summer sample has dark inflorescences.
      bool isStem=gl_VertexID>=27&&gl_VertexID<=29;
      bool flower=hala&&meadowMonth>.1&&group<fringe*.26*meadowMonth&&dist<48.;
      if((bloom||isStem)&&!flower){gl_Position=vec4(2.,2.,2.,1.);return;}
      float dry=smoothstep(.36,.82,.53*seed.g+.33*(1.-stand)+.14*organ);
      vec3 turf=mix(vec3(.089,.137,.052),vec3(.170,.149,.063),dry);
      float direction=.40+.56*abs(dot(axis,world(vec2(sun.x,-sun.z))));
      pigment=turf*(.53+.56*l)*(.85+.20*seed.g+.20*direction*l*daylight);
      if(bloom)pigment=mix(turf,vec3(.395,.142,.288),.60+.24*seed.g);
      vigor=(.40+.31*tall+.58*mound+.19*seed.r)*mix(.93,1.11,fringe);
    }`:''}
   vec2 gust=grassFlow*(.6+.38*sin(grassPhase.z*2.31+dot(uv,vec2(535.,127.)))+.17*sin(grassPhase.z*4.+angle));
   vec2 off=mat2(axis,vec2(-axis.y,axis.x))*position.xz${alpine?'*crownWidth':''}+gust*t*t;
   ${wet?'off*=.79+.67*cluster+.25*seed.r;':''}
   float herbY=position.y*vigor;
   ${!wet&&!alpine?`
   if(riisaGrass){
    vec2 m=swardPhase.xy+en*scaleUV*vec2(1120.,1000.);
    float mass=textureLod(grainMap,swardMassUV(m),0.).r;
    // Less visual cover is needed from explicit silhouettes once the unresolved bed
    // carries their population. No change to the existing CPU visibility/ground data.
    if(group>mix(.32,.77,mass)){gl_Position=vec4(2.,2.,2.,1.);return;}
    float id=floor(swardBlade.w),leaf=fract(swardBlade.w)/.9;
    // A few tall, loose clumps interrupt shorter sward; a whole clump crosses
    // several Auto framebuffer pixels even when no individual stalk is resolvable.
    float stand=.33*mass+.67*seed.g;
    float form=.37+1.04*smoothstep(.44,.75,stand)+.14*seed.r;
    if(id<5.){
     int k=gl_VertexID%9;
     float lateral=k==0||k==2||k==5||k==6?0.:k==8?.60:1.;
     sprayUV=vec3(lateral,leaf,seed.r+id*.17);
    }
    vec2 bend=grassFlow*(.10+.16*seed.r)*leaf*leaf;
    off=mat2(axis,vec2(-axis.y,axis.x))*swardBlade.xz*(.62+.66*form)+bend;
    herbY=swardBlade.y*form;
    vec2 fieldUV=(st-landRect.xy)*landRect.zw;vec3 base=vec3(.177,.159,.102);
    if(landGrade>1.5&&opticalReady>.001&&all(greaterThan(fieldUV,vec2(0.)))&&all(lessThan(fieldUV,vec2(1.)))){
     vec3 coeff=textureLod(fieldOptics,fieldUV,0.).rgb;
     vec3 localBase=coeff*coeff*mix(vec3(.89,1.04,.91),vec3(1.16,1.02,.89),smoothstep(.019,.117,coeff.r-coeff.b));
     base=mix(base,localBase,opticalReady);
    }
    vec3 blade=swardFiber(base,mass,.34+.42*seed.g+.047*id);
    float facet=abs(dot(axis,world(vec2(sun.x,-sun.z))));
    pigment=blade*(.44+.63*leaf+.32*leaf*facet*daylight);
   }`:''}
   en+=off;
   float y=ground-eye+herbY*cover-.03*(1.-cover);
   pigment*=mix(vec3(.095,.163,.23),vec3(.88,.93,.83),daylight)*(${!wet&&!alpine?'riisaGrass?.96:':''}(.67+.38*cluster));
   ${wet?`
    float yr=clamp(position.y*2.4,0.,1.);vec2 face=mat2(axis,vec2(-axis.y,axis.x))*normalize(position.xz+vec2(.001));
    vec2 light=world(vec2(sun.x,-sun.z));float nd=.41+.38*abs(dot(face,light));
    pigment*=.93+yr*.25+daylight*yr*(.18+.32*nd);
   `:''}
   ${alpine?'pigment*=1.-herbDirect*(fract(plot.x)*(512./255.));':''}
   pigment*=1.-.51*cloudLoss(uv,ground*.001,sun);
   if(vertical>600.){
    vec2 offset=(st-contactOrigin)*vec2(174.,200.)/2.56+.5;
    pigment*=1.-.55*textureLod(contact,offset,0.).r*lowPass;
   }
   vec3 xyz=vec3(dot(en,vec2(heading.y,-heading.x)),y,-dot(en,heading));
   gl_Position=projectionMatrix*viewMatrix*vec4(xyz,1.);${wet?`
   // Preserve the ribbon's centre, depth, original width and reed-tip colour.
   // Extend only its raster footprint by at most one pixel so an unresolved blade
   // is not alternately represented as one solid pixel and then no pixel at all.
   vec2 de=mat2(axis,vec2(-axis.y,axis.x))*sedgeEdge.xz*(.79+.67*cluster+.25*seed.r);
   vec3 dv=vec3(dot(de,vec2(heading.y,-heading.x)),sedgeEdge.y*vigor*cover,-dot(de,heading));
   vec4 delta=projectionMatrix*(viewMatrix*vec4(dv,0.));
   float w=max(.08,gl_Position.w);
   vec2 edge=delta.xy-gl_Position.xy*(delta.w/w);
   float px=length(edge*vec2(projectionMatrix[1][1]/projectionMatrix[0][0],1.))*(meadowScreen/w);
   float spread=1.+min(128.,1./max(.001,px));
   gl_Position.xy+=edge*(spread-1.);
   // Interpolate widths in pixels, not inverse widths: both taper to zero at the tip.
   sprayUV=vec3(.5*px*spread*sedgeEdge.w,.5*px,0.);
   `:''}
  }`
 const grassFragment=`varying vec3 pigment;varying vec3 sprayUV;
 void main(){
  vec3 result=pigment;
  if(sprayUV.z>=0.){
   // Coverage of a small fan of parallel culms: thick at the basal sheath,
   // open at the tip. Integrate analytically into the projected pixel rather
   // than drawing the individual fingers as fully opaque squares at distance.
   float y=sprayUV.y;
   float s=sprayUV.x*(3.3+1.8*fract(sprayUV.z*7.13))+.32*y*y+.21*sin(3.7*y+sprayUV.z);
   float fw=max(.015,fwidth(s)),width=mix(.44,.13,y);
   float density=mix(1.-smoothstep(width-.5*fw,width+.5*fw,abs(fract(s)-.5)),
      2.*width,smoothstep(.5,1.45,fw));
   if(density<.22)discard;
   result*=.85+.23*density;
  }
  gl_FragColor=vec4(result,1.);
  #include <colorspace_fragment>
 }`
 const grassMesh=surface(geom,vertex(),grassFragment,-1)
 let bog=null,wetCount=0,lastWindow=null,sedge=null,sedgeCount=0
 function localBlades(){
  // Only the shared 9 herbaceous triangles. Do not submit the tall flowering
  // stem or the 6 alpine petals at mapped bog margins. No second GPU program.
  const g=new T.InstancedBufferGeometry(),p=new Float32Array(vertices.slice(0,27*3))
  for(let k=0;k<p.length;k+=3){p[k]*=.88;if(p[k+1]>0)p[k+1]*=.70;p[k+2]*=.88}
  g.setAttribute('position',new T.BufferAttribute(p,3));g.setAttribute('organ',new T.Float32BufferAttribute(traits.slice(0,27),1))
  const xy=new Float32Array(offsets.length),attr=new T.InstancedBufferAttribute(xy,2).setUsage(T.DynamicDrawUsage)
  g.setAttribute('plot',attr);g.instanceCount=0
  const m=new T.Mesh(g,grassMesh.material);m.frustumCulled=false;m.renderOrder=grassMesh.renderOrder;grassMesh.add(m)
  return {g,xy,attr,m}
 }

 // A clump is a visual proxy for a family of filamentous wetland plants; no measured species or height is claimed.
 // Small clusters of tapered bent blades terminate at different heights. No textured billboards. Edge coverage is resolved from the original physical width.
 function wetBlades(){
  const vs=[],org=[],edges=[],ids=[],used=new Map(),noise=i=>{const v=Math.sin(i*91.43+2.18)*18484.35;return v-Math.floor(v)};
  const tri=(a,b,c,tag)=>{for(const v of [a,b,c]){let i=used.get(v);if(i===undefined){i=org.length;used.set(v,i);org.push(tag);vs.push(v[0],v[1],v[2]);edges.push(v[3],v[4],v[5],v[6])}ids.push(i)}};
  // Five basal groups interleave. Each long blade first rises and then sweeps
  // sideways to an irregular narrow tip. Short blades protect the roots without solid caps.
  for(let i=0;i<26;i++){
   const group=i%5,phase=6.283*noise(group+13);
   const a=phase+(noise(i+34)-.5)*4.+(i>11?.6:0),dx=Math.cos(a),dz=Math.sin(a),sx=-dz,sz=dx;
   const x=(noise(group+121)-.5)*.81+(noise(i+89)-.5)*.21,z=(noise(group+135)-.5)*.79+(noise(i+62)-.5)*.19;
   const tall=i<12,h=(tall?.28:.12)+(tall?.29:.17)*noise(i+111),r=.13+.28*noise(i+9),w=.012+.014*noise(i+47);
   const v=(reach,span,y)=>[x+dx*reach+sx*span,y,z+dz*reach+sz*span];
   const l=v(0,-w,-.025),u=v(0,w,-.025),m=v(r*.31,-w*.62,h*.85),n=v(r*.38,w*.53,h*.88);
   const tip=v(r,(noise(i+30)-.5)*.16,h*(.66+.53*noise(i+82))); const col=-1-(i%16)/16;
   for(const [a,b] of [[l,u],[m,n]]){const dx=(a[0]-b[0])/2,dy=(a[1]-b[1])/2,dz=(a[2]-b[2])/2;a.push(dx,dy,dz,-1);b.push(-dx,-dy,-dz,1)}
   tip.push(0,0,0,0);
   if(tall){tri(l,u,m,col);tri(u,n,m,col);tri(m,n,tip,col)}
   else {tri(l,u,m,col);tri(u,tip,m,col)}
  }
  const g=new T.InstancedBufferGeometry(),xy=new Float32Array((side/2)**2*2),attr=new T.InstancedBufferAttribute(xy,2).setUsage(T.DynamicDrawUsage);g.setIndex(ids);
  g.setAttribute('position',new T.Float32BufferAttribute(vs,3));g.setAttribute('organ',new T.Float32BufferAttribute(org,1));g.setAttribute('plot',attr);g.instanceCount=0;
  g.setAttribute('sedgeEdge',new T.Float32BufferAttribute(edges,4));
  // Convolve the *original* opaque width with a pixel box. A thick, resolved
  // interior is still opaque. A 1/4-pixel blade gives fractional coverage
  // against the actual lit terrain instead of a fixed replacement colour.
  const wetFragment=`varying vec3 pigment;varying vec3 sprayUV;
   void main(){float x=sprayUV.x,d=max(.0001,fwidth(x)),r=sprayUV.y;
    float a=clamp((min(x+.5*d,r)-max(x-.5*d,-r))/d,0.,1.);
    if(a<.008)discard;
    gl_FragColor=vec4(pigment,a);
    #include <colorspace_fragment>
   }`;
  const m=surface(g,vertex(true),wetFragment,grassMesh.renderOrder);
  // The opaque ground, trunks and birds retain depth. Only this sedge mesh
  // blends, double-sided, in one draw (Three otherwise dispatches both sides).
  m.material.transparent=true;m.material.forceSinglePass=true;m.material.depthWrite=false;
  grassMesh.add(m);return {m,g,xy,attr}
 }
 return (dt,weather)=>{
  geom.instanceCount=un.eyeAGL.value<55&&weather?side*side:0
  if(!geom.instanceCount){if(bog)bog.m.visible=false;if(sedge)sedge.m.visible=false;return}
  un.sedgeSeason.value=weather.monthUTC===9?.38:weather.monthUTC===10?.74:0
  const phase=un.grassPhase.value
  phase.x=un.origin.value.x*(alpine?174000:1120000)/step%512
  phase.y=un.origin.value.y*(alpine?200000:1000000)/step%512
  // Keep the authored density and jitter; submit only plausible roots and the visible sector.
  // Integer coordinates are always world locked; conservative reject has a 4m margin.
  const dx=alpine?174000:1120000,dy=alpine?200000:1000000,hx=un.heading.value.x,hy=un.heading.value.y
  const x=un.origin.value.x*dx/step,y=un.origin.value.y*dy/step,cx=Math.floor(x+hx*32),cy=Math.floor(y+hy*32)
  const arc=Math.round(Math.atan2(hx,hy)*64/Math.PI)
  const h=Math.floor(un.eyeAGL.value/2)
  if(grain&&h!==band){band=h;thresholds(h)}
  // Mirror the shader's float32 floor at a period seam; CPU double precision can pick a neighbour.
  const f32=Math.fround,sx=Math.floor(f32(f32(phase.x)+f32(hx)*32)),sy=Math.floor(f32(f32(phase.y)+f32(hy)*32))
  let token=0;
  if(canShade&&weather.source==='teaching-simulation'&&un.meadowMonth.value>=0&&un.publicEncoding.value.z>.999&&un.sun.value.y>.025&&meadowFootprint(cx,cy,step,side/2)){
    ridge??=meadowRidge(ridgeGround);
    const a=un.sun.value,c=un.cloudSun.value,scale=un.scaleUV.value;
    const normalized=c.x||c.y?Math.hypot(c.x,c.y):1,horiz=Math.sqrt(Math.max(0,1-a.y*a.y));
    token=ridge.prepare(cx,cy,a.y,c.x/normalized*horiz,c.y/normalized*horiz,scale.x,scale.y);
    // Direct/open totals use the existing terrain's directional and sky terms;
    // clouded conditions reduce the direct fraction; indirect sky stays on.
    const direct=a.y*ridgeSun(weather,un.eye.value-un.eyeAGL.value);
    const e=.90,dc=un.herbDirect.value;
    dc.set(1.56*direct/(.193*e+1.56*direct),1.411*direct/(.272*e+1.411*direct),1.22*direct/(.432*e+1.22*direct));
  }else if(alpine)un.herbDirect.value.set(0,0,0)
  const key=token+','+cx+','+cy+','+arc+','+band+','+(sx-(cx&511))+','+(sy-(cy&511))+','+revision()
  const fringe=!alpine&&bogWindow?.();if(fringe!==lastWindow){lastWindow=fringe;saved=''}
  if(key!==saved){
   sedgeCount=0
   const ex=1000/(dx*un.scaleUV.value.x),ny=1000/(dy*un.scaleUV.value.y);let at=0
   const em=step*ex,nm=step*ny,x0=cx+.5-x
   // Intersect each row once with the same padded camera half-planes and radius.
   const a0=-hx,a1=hy-1.26*hx,a2=-hy-1.26*hx
   for(let j=-side/2;j<side/2;j++){
    const ry=cy+j+.5,n=(ry-y)*nm,n2=n*n,edge=57*57-n2
    if(edge<0)continue
    let hi=Math.sqrt(edge),lo=-hi
    const b0=4+n*hy,b1=5+n*(hx+1.26*hy),b2=5+n*(-hx+1.26*hy)
    if(a0>0)hi=Math.min(hi,b0/a0);else if(a0<0)lo=Math.max(lo,b0/a0);else if(b0<0)continue
    if(a1>0)hi=Math.min(hi,b1/a1);else if(a1<0)lo=Math.max(lo,b1/a1);else if(b1<0)continue
    if(a2>0)hi=Math.min(hi,b2/a2);else if(a2<0)lo=Math.max(lo,b2/a2);else if(b2<0)continue
    const left=Math.max(-side/2,Math.ceil(lo/em-x0-1e-8)),right=Math.min(side/2-1,Math.floor(hi/em-x0+1e-8))
    if(left>right)continue
    const codes=grain&&codesFor(sy+j),v=ry*step/dy
    for(let i=left;i<=right;i++){
     const e=(x0+i)*em,r2=e*e+n2
     if(codes&&(h>=15||r2>30*30)&&r2>rad2[codes[(sx+i)&511]])continue
     const habitat=herbage((cx+i+.5)*step/dx,v);if(!habitat)continue
     if(habitat===91&&codes&&meadowKeep){
      const c=(sx+i)&511,mass=grain[2*(((sy+j)&511)*512+c)+1];
      if(codes[c]>meadowKeep[mass])continue;
     }
     if(habitat===90&&!(fringe&&fringe((cx+i+.5)*step/dx,v))){if(((cx+i)&1)||((cy+j)&1))continue;if(!sedge)sedge=wetBlades();sedge.xy[sedgeCount++]=i;sedge.xy[sedgeCount++]=j;continue}
     offsets[at++]=i+(token&&(habitat===91||habitat===92)?ridge.packed((cx+i+.5)*step,(cy+j+.5)*step):(!alpine&&habitat===30?.25:0));offsets[at++]=j
    }
   }
   if(sedgeCount){sedge.attr.clearUpdateRanges();sedge.attr.addUpdateRange(0,sedgeCount);sedge.attr.needsUpdate=true}
   wetCount=0
   // No new query per tuft outside the three verified ponds. At the ponds,
   // partition the existing, already culled clumps. No roots are invented.
   if(fringe&&at){
    let normal=0
    for(let z=0;z<at;z+=2){
     const i=Math.floor(offsets[z]),j=offsets[z+1],u=(cx+i+.5)*step/dx,v=(cy+j+.5)*step/dy
     if(fringe(u,v)){if(!bog)bog=localBlades();bog.xy[wetCount++]=i;bog.xy[wetCount++]=j}
     else{offsets[normal++]=offsets[z];offsets[normal++]=j}
    }
    at=normal
    if(wetCount){bog.attr.clearUpdateRanges();bog.attr.addUpdateRange(0,wetCount);bog.attr.needsUpdate=true}
   }
   visible=at/2;saved=key;if(at){tiles.clearUpdateRanges();tiles.addUpdateRange(0,at);tiles.needsUpdate=true}
  }
  if(sedge){sedge.g.instanceCount=sedgeCount/2;sedge.m.visible=sedgeCount>0}
  geom.instanceCount=visible
  if(bog){bog.g.instanceCount=wetCount/2;bog.m.visible=wetCount>0}
  phase.z+=Math.min(.1,dt)
  un.grassFlow.value.set(weather.windEastMps,weather.windNorthMps).multiplyScalar(.012).clampLength(0,.115)
 }
}

// ESA WorldCover v200 (2021); fixed public Tatra field. 25m area mixtures,
// not surveyed shore depths, current snow or a historical bird observation.
export function alpineCover(T,un,canvas,enabled,redraw){
 const W=1344,H=1200,rawBytes=2*W*H,geo=[19.88,49.085,20.34,49.355]
 un.tatraCover={value:un.biomes.value};un.tatraReady={value:0}
 let raw=null,texture=null,pending=null,retry=0,closed=false
 function inside(x,y,pad=0){return x>=geo[0]-pad&&x<geo[2]+pad&&y>=geo[1]-pad&&y<geo[3]+pad}
 function sample(u,v){
  const x=18.8+2.4*u,y=48.4+1.8*v
  if(!raw||!inside(x,y))return 0
  return raw[Math.floor((y-geo[1])/(geo[3]-geo[1])*H)*W+Math.floor((x-geo[0])/(geo[2]-geo[0])*W)]
 }
 function update(x,y){
  if(!enabled||closed||raw||pending||!inside(x,y,.18)||performance.now()<retry)return
  const packed=globalThis.maps,url=packed?.tatraHabitat
  if(packed&&!url)return
  const ctl=pending=new AbortController;canvas.dataset.alpineCover='loading'
  ;(async()=>{
   const r=await fetch(url||new URL('tatra-cover-2021.bin.gz',import.meta.url),{signal:ctl.signal,credentials:'omit',referrerPolicy:'no-referrer'})
   if(!r.ok||!r.body)throw Error('No Tatra habitat')
   const buf=await new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()
   if(buf.byteLength!==rawBytes||Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',buf)),v=>v.toString(16).padStart(2,'0')).join('')!=='20e65bdbb271c3a2bacb6278ae1618f690db6662699d47db7395141c8e1b7f55')throw Error('Invalid Tatra habitat')
   if(closed||ctl.signal.aborted)return
   raw=new Uint16Array(buf)
   texture=new T.DataTexture(raw,W,H,T.RGBAFormat,T.UnsignedShort4444Type)
   texture.magFilter=T.LinearFilter;texture.minFilter=T.LinearMipmapLinearFilter;texture.generateMipmaps=true;texture.needsUpdate=true
   un.tatraCover.value=texture;un.tatraReady.value=1;canvas.dataset.alpineCover='esa-2021';redraw()
  })().catch(()=>{if(!closed)canvas.dataset.alpineCover='regional-fallback';retry=performance.now()+30000}).finally(()=>{if(pending===ctl)pending=null})
 }
 return {update,sample,dispose(){closed=true;pending?.abort();raw=null;texture?.dispose()}}
}

// ESA WorldCover 2021 native cell centres. Exact grass support; unknown/water,
// scree, snow and forest centres get no meadow roots. Density THROUGH a mixed
// boundary is illustrative, not a surveyed individual plant distribution.
const meadowBoxes=[[24044,21028,64,48,'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAOAAAAAAAAAD8AAAAAAAAAP8AAAAAAACA/wAAAAAAAMD/AAAAAAAA4P8AAAAAAAD//wAAAAAAwP//AAAAAADg//8AAAAAAPj//wAAAAB4/v9/AAAAwP///z8AAADg////HwAAAOD///8AAAAA4P//fwAAAACA//8HAAAAAID//wcAAAAAgP//AwAAAACA//8BAAAAAID//wEAAAAAwP//AQAAAADg//8BAAAAAOD//wEAAAAA8P//AwAAAAD4//8BAAAAAP7//wEAAADw////AQAAAPj///8AAADg////fwAAAOD///8/AAAA4P///z8AAADg////HwAAAOD///8PAAAAgI///wcAAADAD/7/AwAAAOAf/wcAAAAA8P//BwAAAAD4//8DAAAAAP7/PwAAAAAA/v8fAAAAAID//wMAAAAA'],
[25198,21375,80,80,'AQAA4AEAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAMAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAPgBAAAAAAAAAAD4AQAAAABwAAAA+AEAAAAA/AAAAPgAAAAAAP4AAAB4MAAAAAD/AAAAAD4AAAAA/wMAAAD+AAAAgP8DAAAASAAAAID/AwAAAAB4AADA/wMAAAAAIAAA4P8BgA8AAIAAAPD/AcA/AAAAAAD4/wHg/wAAAAAA+P8B8P8AAAAAAPj/Afj/AAAAAAD4/wH8/wAAAAAA+P8D//8AAAAAAPj/g///AAAAAAD4/8///wAAAAAA+P/v//8AAAAAAPz/////AAAAAAD8/////wEAAAAA/P////8BAAAAAPz/////AQAAAADw/////wEAAAAA8P////8BAAAAAID/////AAAAAACA/////wMAAAAAgP////8DAAAAAID/////AwAAAACA/////wcAAAAAAB6A//kHAAAAAAAAAP/gBwAAAAAAAAB+wAcAAAAAAAAAPsAfAAAAAAAAAB7AHwAAAAAAAAAAwH8AAAAAAAAAAAB/AAAAAAAAAAAA/AAAAAAAAAAAAPwAAAAAAAAAAAD8AQAAADgAAAAA/AAAAAAeAAAAAPwAAAAADgAAAAB8AAAAAAdgAAAAfAAAAIAD/wEAAHAAAACAA/8BAAAgAAAAwM//AQAAAAAAAPD//wEAAIADAADw//8AAAAAAgAA8P9/AAAAAH4AAPj/HwAAAAB+AAD8/wcAAAAA/gEA/P8DAAAAAPwBAPD/AAAAAADwAQDwfwAAAIAPwAAAgD8AAACAHwAAAAAQAAAAgB8AAAAAAAAAAAAPAAAAAADgAAAABAAAAAAA8AEAAAAAAAAAAPgBAAAAAAA=']];
export function meadowGrass(u,v,published){
 const x=(.8+2.4*u)*12000,y=(2.6-1.8*v)*12000;
 for(const b of meadowBoxes){
  const i=x-b[0],j=y-b[1],W=b[2],H=b[3];
  if(i<0||j<0||i>=W||j>=H)continue;if(published&4095)return false;
  if(!b[5]){
   const bytes=Uint8Array.from(atob(b[4]),s=>s.charCodeAt(0));
   const bit=(x,y)=>x<0||x>=W||y<0||y>=H?0:(bytes[(x+W*y)>>3]>>((x+W*y)&7))&1;
   const mask=b[5]=new Uint16Array(W*H);
   for(let y=0;y<H;y++)for(let x=0;x<W;x++)if(bit(x,y)){
    let m=0;for(let k=0;k<9;k++)m|=bit(x+k%3-1,y+Math.floor(k/3)-1)<<k;
    mask[y*W+x]=m;
   }
  }
  const ix=Math.floor(i),iy=Math.floor(j),mask=b[5][iy*W+ix];
  if(!mask)return false;
  if(mask===511)return i>=1&&j>=1&&i<W-1&&j<H-1?91:92;
  const fx=i-ix,fy=j-iy,dx=(fx+.5)%1,dy=(fy+.5)%1,n=Number(fx>=.5)+3*Number(fy>=.5);
  let f=(((mask>>n)&1)*(1-dx)+((mask>>(n+1))&1)*dx)*(1-dy)+(((mask>>(n+3))&1)*(1-dx)+((mask>>(n+4))&1)*dx)*dy;
  f=Math.max(0,Math.min(1,(f-.50)/.50));f=f*f*(3-2*f);
  // Stable in the full ground frame and identical when turning or revisiting.
  let h=Math.imul(Math.floor(u*174000/.49),374761393)^Math.imul(Math.floor(v*200000/.49),668265263);h=Math.imul(h^(h>>>13),1274126177);
  return (h>>>0)/4294967296<f?92:false;
 }return null;
}

// Same eight geographic ground rays as the public alpine terrain's direct light.
// Only the fractional part of the existing instance offset carries the result.
// The whole-number cell, geometry, attributes, texture bindings and private paths stay unchanged.
// Test the full submitted root envelope (already shifted toward heading), not just the eye.
// 0.49m plot spacing in this projection; the geographic source uses native 1/12000° bins.
function meadowFootprint(cx,cy,step,halfSide){
 const ex=28800*step/174000,ny=21600*step/200000,x=9600+cx*ex,y=31200-cy*ny;
 const rx=halfSide*ex,ry=halfSide*ny;
 for(const b of meadowBoxes)if(x+rx>=b[0]&&x-rx<b[0]+b[2]&&y+ry>=b[1]&&y-ry<b[1]+b[3])return true;
 return false;
}
function meadowRidge(floor){
 const pitch=16,stamp=new Int32Array(64),keys=new Float64Array(64),vis=new Uint8Array(64);
 const dx=new Float64Array(8),dy=new Float64Array(8),dz=new Float64Array(8),fade=new Float64Array(8);
 let epoch=1,bx=Infinity,by=Infinity,pendingX=0,pendingY=0,last='',constant=0;
 const clamp=t=>Math.max(0,Math.min(1,t));
 function node(x,y){
  const i=(x&7)+((y&7)<<3),key=x+32768*y;if(stamp[i]===epoch&&keys[i]===key)return vis[i];
  const u=x*pitch/174000,v=y*pitch/200000,ground=floor(u,v);let air=1;
  for(let j=0;j<8&&air>0;j++){const t=clamp(.5+(ground+dz[j]-floor(u+dx[j],v+dy[j])+7)/fade[j]);air=Math.min(air,t*t*(3-2*t))}
  keys[i]=key;stamp[i]=epoch;return vis[i]=Math.round(255*(1-air))
 }
 return {prepare(cx,cy,sunY,east,north,sx,sy){
  const up=Math.round(sunY*4096),e=Math.round(east*4096),n=Math.round(north*4096),
    direction=up+','+e+','+n,ix=Math.floor(cx*.49/pitch),iy=Math.floor(cy*.49/pitch);
  if(last!==direction){
   for(let j=0;j<8;j++){const r=67*(j+1)*(j+1);dx[j]=r*(e/4096)*sx*.001;dy[j]=r*(n/4096)*sy*.001;dz[j]=r*(up/4096);fade[j]=2*(6+.017*r)}
   epoch++;last=direction;bx=Infinity;
  }
  pendingX=ix;pendingY=iy;return epoch;
 },packed(x,y){
  // Some windows have water, rock, or no retained herbs. Only the first submitted
  // native grass root makes the lattice; empty frames cause no elevation reads.
  if(pendingX!==bx||pendingY!==by){
   let low=255,high=0;
   for(let j=pendingY-3;j<=pendingY+4;j++)for(let i=pendingX-3;i<=pendingX+4;i++){const v=node(i,j);low=Math.min(low,v);high=Math.max(high,v)}
   constant=low===high?low:-1;bx=pendingX;by=pendingY
  }
  if(constant!==-1)return constant/512;
  const u=x/pitch,v=y/pitch,i=Math.floor(u),j=Math.floor(v),fx=u-i,fy=v-j;
  const row=(j&7)<<3,next=((j+1)&7)<<3,l=i&7,r=(i+1)&7;
  const a=vis[row+l],b=vis[row+r],c=vis[next+l],d=vis[next+r];
  return Math.round((a+(b-a)*fx)*(1-fy)+(c+(d-c)*fx)*fy)/512;
 }}
}
