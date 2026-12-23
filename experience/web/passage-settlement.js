import {surveyShader} from './survey-ground.mjs'
import {readWoodMask} from './wood-roof-mask.mjs'
import {roofIndex,visibleSiteIndices} from './passage-roofs.mjs'
import * as T from 'three'
import {GLTFLoader} from '../flight-studio/lib/GLTFLoader.js'
const west=25.84,east=26.075,south=58.92,north=59.05
const inside=(lon,lat)=>lon>west+.0006&&lon<east-.0006&&lat>south+.0004&&lat<north-.0004
const nx=(east-west)*111320*Math.cos((south+north)*Math.PI/360), nz=(north-south)*111320
export function settlements(scene,uniforms,common,canvas,enabled){
 let collision=null,writeVisibility=null,woodSource=null,woodMeta=null
 const unusedCast=uniforms.siteCast?.value;
 let caster=null
 function solarFootprint(renderer,p){
  uniforms.siteCastPower.value=0;
  if(!model||!publicSun(p))return;
  // Lazy allocation: no private/research flight, open farmland, night or distant atlas.
  const x=(p.lon-west)/(east-west)*nx,z=(north-p.lat)/(north-south)*nz;
  const cx=Math.round(x/80)*80,cz=Math.round(z/80)*80;
  const up=p.sun.up,elev=Math.asin(up),az=p.sun.az;
  const k=cx+','+cz+','+Math.round(uniforms.publicEncoding.value.z*4)+','+Math.round(elev*140)+','+Math.round(az*115);
  let nearby=null;
  if(!caster||caster.cell!==cx+','+cz){
   nearby=groups.filter(c=>Math.abs(c.x-cx)<1290&&Math.abs(c.z-cz)<1290);
   if(!nearby.length)return;
  }
  if(!caster){
   const target=new T.WebGLRenderTarget(512,512,{format:T.RedFormat,type:T.UnsignedByteType,depthBuffer:false,stencilBuffer:false,
     minFilter:T.LinearFilter,magFilter:T.LinearFilter});target.texture.generateMipmaps=false;
   const g=new T.BufferGeometry();g.setAttribute('position',model.geometry.getAttribute('position'));g.setAttribute('uv',model.geometry.getAttribute('uv'));
   const u={...uniforms,castDir:{value:new T.Vector2()}};
   const mat=new T.ShaderMaterial({uniforms:u,depthTest:false,depthWrite:false,side:T.DoubleSide,
    vertexShader:`${surveyShader}
uniform sampler2D relief;uniform float vertical;uniform vec4 siteCastRect;uniform vec2 castDir,scaleUV;
    void main(){
     vec2 sw=vec2((25.84-15.)/18.,(58.92-51.)/9.),span=vec2(.235/18.,.13/9.);
     vec2 st=sw+vec2(position.x,1.-position.z)*span,centre=sw+vec2(uv.x,1.-uv.y)*span;
     float terrain=surveyedGround(centre,texture2D(relief,centre).r*vertical),height=max(0.,position.y*128.-3.);
     vec2 hinted=st+castDir*scaleUV*height*.001;
     float distanceToLand=max(0.,height+terrain-surveyedGround(hinted,texture2D(relief,hinted).r*vertical));
     vec2 footprint=st+castDir*scaleUV*(distanceToLand*.001);
     gl_Position=vec4(2.*(footprint-siteCastRect.xy)*siteCastRect.zw,0.,1.);
    }`,fragmentShader:`void main(){gl_FragColor=vec4(1.);}`});
   const mesh=new T.Mesh(g,mat);mesh.frustumCulled=false;const scene=new T.Scene();scene.add(mesh);
   caster={g,mat,mesh,scene,u,target,cam:new T.Camera(),saved:new T.Color(),cell:'',key:'',active:null,ids:''}
  }
  const c=caster;
  if(c.key!==k){
   const cell=cx+','+cz;
   if(c.cell!==cell){
    const ids=nearby.map(v=>v.start).join(',');
    if(c.ids!==ids){
     const count=nearby.reduce((n,v)=>n+v.count,0);
     if(!c.active||c.active.array.length<count){
      // Static maximum excludes all distant model groups; buffers are allocated once per growth.
      const cap=groups.map(t=>t.count).sort((a,b)=>b-a).slice(0,9).reduce((x,y)=>x+y,0);
      c.active=new T.BufferAttribute(new Uint32Array(cap),1);c.active.setUsage(T.DynamicDrawUsage);c.g.setIndex(c.active);
     }
     let at=0;for(const v of nearby){c.active.array.set(bank.subarray(v.start,v.start+v.count),at);at+=v.count}
     c.active.clearUpdateRanges();c.active.addUpdateRange(0,at);c.active.needsUpdate=true;c.g.setDrawRange(0,at);c.ids=ids;
    }
    c.cell=cell;
   }
   const su=uniforms.scaleUV.value,st=uniforms.siteCastRect.value;
   st.set((west+cx/nx*(east-west)-15)/18,(north-cz/nz*(north-south)-51)/9,1/(1.20*su.x),1/(1.20*su.y));
   const shadowLen=Math.sqrt(Math.max(0,1-up*up))/Math.max(.14,up);
   c.u.castDir.value.set(-Math.sin(az)*shadowLen,-Math.cos(az)*shadowLen);
   const old=renderer.getRenderTarget(),alpha=renderer.getClearAlpha();renderer.getClearColor(c.saved);
   const auto=renderer.autoClear;renderer.autoClear=false;renderer.setRenderTarget(c.target);renderer.setClearColor(0,0);renderer.clear(true,false,false);renderer.render(c.scene,c.cam);renderer.autoClear=auto;
   renderer.setRenderTarget(old);renderer.setClearColor(c.saved,alpha);
   uniforms.siteCast.value=c.target.texture;c.key=k;
   canvas.dataset.shadowBuilds=String((Number(canvas.dataset.shadowBuilds)||0)+1)
  }
  const cloudy=p.weather?.source==='teaching-simulation'?p.weather.cloudCover:0;
  uniforms.siteCastPower.value=.50*T.MathUtils.smoothstep(up,.035,.21)*(1-.89*cloudy**2);
 }
 function publicSun(p){return enabled&&inside(p.lon,p.lat)&&p.sun?.up>.034&&uniforms.eye.value<1350}
 
 let model=null,active=null,bank=null,groups=[],asked=false,disposed=false,last='',epoch=0,retry=0,abort=null
 function objectAt(u,v,underlying){return model&&inside(15+u*18,51+v*9)?30:underlying(u,v)}
 const material=new T.ShaderMaterial({side:T.DoubleSide,uniforms,vertexShader:common+`
 varying vec3 point;varying vec3 local;varying vec2 finish;
 void main(){
  vec2 span=vec2(.235/18.,.13/9.),sw=vec2((25.84-15.)/18.,(58.92-51.)/9.);
  vec2 st=sw+vec2(position.x,1.-position.z)*span;
  vec2 centre=sw+vec2(uv.x,1.-uv.y)*span;
  vec2 q=(st-origin)/scaleUV,anchor=(centre-origin)/scaleUV;
  vec2 p=vec2(dot(q,vec2(heading.y,-heading.x)),dot(q,heading));
  vec2 a=vec2(dot(anchor,vec2(heading.y,-heading.x)),dot(anchor,heading));
  local=vec3((position.x-uv.x)*13550.,position.y*128.-3.,(position.z-uv.y)*14500.);
  point=vec3(p.x*1000.,groundHeight(centre,a)-eye+local.y,-p.y*1000.);
  vec2 anchorKey=floor(uv*65535.+.5);
  // This exact immutable surveyed feature is a public monument, not a household identifier.
  finish=vec2(fract(dot(anchorKey,vec2(.1031,.1173))),all(equal(anchorKey,vec2(53136.,43308.)))?1.:0.);
  gl_Position=projectionMatrix*viewMatrix*vec4(point,1.);
 }`,fragmentShader:common+`
 varying vec3 point;varying vec3 local;varying vec2 finish;
 void main(){
  vec3 n=normalize(cross(dFdx(point),dFdy(point)));if(dot(n,point)>0.)n=-n;
  float style=finish.x;bool monument=finish.y>.5;
  bool pitched=n.y>.3;
  vec3 albedo=pitched?mix(vec3(.078,.087,.090),vec3(.258,.125,.087),smoothstep(.28,.88,style)):mix(vec3(.236,.187,.145),vec3(.458,.442,.345),style);
  // Fine masonry and roofing are illustrations, not cadastral attributes.
  vec3 dn=normalize(cross(dFdx(local),dFdy(local))); vec2 tangent=normalize(dn.zx*vec2(1.,-1.)+vec2(.00001));
  vec2 wall=vec2(dot(local.xz,tangent),local.y);
  float nearFade=1.-smoothstep(.31,1.3,max(fwidth(wall.x),fwidth(wall.y)));
  if(monument){
   // The public church has a pale mineral wall, a steep nave roof, and a narrow west spire.
   // Window rhythm/material response are a schematic depiction, not a surveyed facade.
   float along=dot(local.xz,vec2(.925,-.380)),across=dot(local.xz,vec2(.380,.925));
   bool tower=along< -10.2;
   if(pitched){
    albedo=tower?vec3(.105,.126,.135):vec3(.30,.145,.086);
    float seam=.5+.5*cos(dot(local.xz,vec2(.925,-.380))*8.1);
    albedo*=1.+.085*(seam-.5)*nearFade;
   }else{
    float grain=noise(local.xz*.45+local.y*.035);
    albedo=mix(vec3(.51,.48,.413),vec3(.70,.665,.575),grain);
    if(!tower&&abs(across)>4.6&&along> -9.5&&along<16.){
     float a=abs(mod(along+11.6,7.4)-3.7),sill=2.40,cap=7.6;
     float windowDistance=max(max(a-.71,sill-local.y),local.y-cap+1.75*a);
     float e=min(.38,max(.07,fwidth(windowDistance)));float opening=1.-smoothstep(-e,e,windowDistance);
     float lintel=1.-smoothstep(.0,.25,abs(windowDistance)-.06);
     albedo=mix(albedo,vec3(.45,.415,.335),lintel*nearFade*.57);
     albedo=mix(albedo,vec3(.084,.110,.117),opening*(.78+.12*nearFade));
    }else if(tower&&local.y>12.&&local.y<22.){
     float aperture=1.-smoothstep(.28,.70,abs(fract(wall.x/8.+.46)-.5)*8.);
     float band=smoothstep(13.,14.,local.y)*(1.-smoothstep(17.8,18.8,local.y));
     albedo=mix(albedo,vec3(.09,.102,.096),band*aperture*.72);
    }
    albedo*=mix(.72,1.,smoothstep(.1,1.8,local.y));
   }
  }else if(!pitched){
   // Window repetition is restrained at distance. Colours denote material families only.
   vec3 mineral=mix(vec3(.36,.31,.226),vec3(.61,.574,.48),style);
   vec3 timber=mix(vec3(.128,.101,.074),vec3(.28,.171,.103),style);
   albedo=mix(mineral,timber,smoothstep(.60,.90,style));
   vec2 cell=wall/vec2(mix(2.85,5.20,style),mix(2.6,3.35,style)),unit=fract(cell);
   vec2 w=abs(unit-vec2(.49,.52)), hfw=max(fwidth(cell),vec2(.013));
   vec2 pane=1.-smoothstep(vec2(.156,.198)-hfw,vec2(.156,.198)+hfw,w);
   float glass=pane.x*pane.y*smoothstep(1.35,1.9,local.y)*nearFade;
   float sill=(1.-smoothstep(.16,.19,w.x))*(1.-smoothstep(.012,.035,abs(unit.y-.31)))*nearFade;
   albedo=mix(albedo,vec3(.052,.081,.090)*(1.+.32*rnd(floor(cell))),glass*(.57+.21*style));albedo*=1.+.09*sill;
   albedo*=mix(.73,1.,smoothstep(0.,1.5,local.y));
  }else{
   float seam=.5+.5*cos((local.x+local.z*.25)*7.8+style*18.);
   albedo*=1.+(seam-.5)*.10*nearFade;
  }
  float cover=weatherAir.w*smoothstep(.37,.90,weatherAir.x)*(.89+.11*clamp(weatherAir.z/4.8,0.,1.));
  float direct=max(0.,dot(n,sun))*smoothstep(-.01,.09,sun.y)*(1.-.91*cover);
  vec3 light=mix(vec3(.055,.09,.15),vec3(.32,.405,.48),daylight)+direct*mix(vec3(.91,.52,.26),vec3(.84,.80,.67),smoothstep(.04,.30,sun.y));
  vec3 dir=normalize(point);float dist=length(point)*.001;
  vec3 c=albedo*(light+daylight*cover*vec3(.035,.038,.040)); c=mix(c,horizon(dir)+airglow(dir),1.-exp(-airDepth(dist,.043)));
  #ifdef SKY_CLOUD_MEDIA
  c=throughDeck(dir,dist,c);
  #endif
  gl_FragColor=vec4(c,1.);
  #include <colorspace_fragment>
 }`})
 // Missing, stale and offline-mismatched assets never erase a yard tree: a
 // slow exact query against the actual loaded roof is the fallback.
 async function loadWoodMask(buf,meta,id){
  try{
   const [response,sha]=await Promise.all([fetch(globalThis.maps?.woodRoof||new URL('koeru-wood-roofs.bin.gz',import.meta.url),{signal:abort.signal}),crypto.subtle.digest('SHA-256',buf)])
   if(!response.ok||!response.body||disposed||id!==epoch)return null
   const data=await new Response(response.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()
   return readWoodMask(data,sha,meta)
  }catch{return null}
 }
 async function load(id){
  const response=await fetch(globalThis.maps?.village||new URL('tutorial-villages.glb.gz',import.meta.url),{signal:abort.signal});
  if(!response.ok||!response.body)throw Error('unavailable geometry');if(disposed||id!==epoch)return
  const buf=await new Response(response.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()
  if(disposed||id!==epoch)return
  // Do not hold the first visible roof for the woodland look-up. Only this
  // publicly loaded teaching town ever requests the optional, revision-bound mask.
  let maskJob=null
  if(woodMeta)maskJob=loadWoodMask(buf,woodMeta,id)
  const loaded=await new GLTFLoader().parseAsync(buf,'')
  const cells=[],chunks=[];let vertices=0,faces=0
  loaded.scene.traverse(m=>{
   if(!m.isMesh)return
   const g=m.geometry,id=Number(m.name.match(/site_(\d+)/)?.[1])
   if(!Number.isFinite(id)||!g.index||!g.attributes.uv)return
   const pos=g.attributes.position,uv=g.attributes.uv,idx=g.index
   cells.push({x:(id%16+.5)*1000,z:(Math.floor(id/16)+.5)*1000,start:faces,count:idx.count})
   chunks.push([pos,uv,idx,vertices,faces]);vertices+=pos.count;faces+=idx.count
  })
  if(disposed||id!==epoch||vertices>245000||faces>1000000||!vertices){loaded.scene.traverse(m=>{m.geometry?.dispose();m.material?.dispose()});return}
  const coords=new Uint16Array(vertices*3),anchors=new Uint16Array(vertices*2),indices=new Uint32Array(faces)
  for(const [p,uv,idx,base,start] of chunks){
   for(let i=0;i<p.count;i++){
    const a=(i+base)*3,b=(i+base)*2;
    coords[a]=Math.round(p.getX(i)*65535);coords[a+1]=Math.round(p.getY(i)*65535);coords[a+2]=Math.round(p.getZ(i)*65535);
    anchors[b]=Math.round(uv.getX(i)*65535);anchors[b+1]=Math.round(uv.getY(i)*65535)
   }
   for(let i=0;i<idx.count;i++)indices[start+i]=base+idx.getX(i)
  }
  loaded.scene.traverse(m=>{m.geometry?.dispose();m.material?.dispose()})
  const g=new T.BufferGeometry()
  g.setAttribute('position',new T.BufferAttribute(coords,3,true));g.setAttribute('uv',new T.BufferAttribute(anchors,2,true))
  active=new T.BufferAttribute(new Uint32Array(faces),1);active.setUsage(T.DynamicDrawUsage);g.setIndex(active);g.setDrawRange(0,0)
  model=new T.Mesh(g,material);model.frustumCulled=false;model.renderOrder=-1;scene.add(model)
  groups=cells;bank=indices;writeVisibility=visibleSiteIndices(groups,bank,active);collision=roofIndex(coords,anchors,bank,groups);
  const source=collision,zero=()=>0;
  woodSource={near:(u,v)=>u>(west-.001-15)/18&&u<(east+.001-15)/18&&v>(south-.001-51)/9&&v<(north+.001-51)/9,contains:(u,v)=>source(u,v,zero)!==null}
  if(maskJob)maskJob.then(mask=>{if(mask&&!disposed&&id===epoch&&collision===source){woodSource={mask};canvas.dataset.woodRoof='baked'}})
  canvas.dataset.village='ready'
 }
 function update(lon,lat,yaw){
  if(!enabled||disposed)return
  if(!asked&&performance.now()>=retry&&typeof DecompressionStream!=='undefined'&&lon>west-.04&&lon<east+.04&&lat>south-.025&&lat<north+.025){asked=true;abort=new AbortController();const id=++epoch;
   load(id).catch(()=>{if(!disposed&&id===epoch){asked=false;retry=performance.now()+30000}})
  }
  if(!model)return
  const x=(lon-west)/(east-west)*nx,z=(north-lat)/(north-south)*nz
  const key=Math.floor(x/125)+'/'+Math.floor(z/125)+'/'+Math.round(yaw*12);
  if(key===last)return
  last=key
  const end=writeVisibility(x,z,yaw);model.geometry.setDrawRange(0,end);model.visible=end>0
  canvas.dataset.siteTriangles=String(end/3)
 }
 function unload(){
  ++epoch;writeVisibility=null;collision=woodSource=null;delete canvas.dataset.woodRoof;if(caster){caster.g.dispose();caster.mat.dispose();caster.target.dispose();caster=null;uniforms.siteCast.value=unusedCast;uniforms.siteCastPower.value=0;delete canvas.dataset.shadowBuilds}abort?.abort();abort=null;asked=false;retry=0;bank=active=null;groups=[];last='';
  if(model){scene.remove(model);model.geometry.dispose();model=null}
  delete canvas.dataset.village;delete canvas.dataset.siteTriangles;
 }
 return {update,solarFootprint,objectAt,unload,woodFootprints:(meta)=>{woodMeta=meta;return woodSource},roofAt:(u,v,ground)=>collision?.(u,v,ground)??null,roofCeiling:(u0,v0,u1,v1,ground)=>collision?.upperBound(u0,v0,u1,v1,ground)??-Infinity,hasRoofs:()=>collision!==null,dispose(){disposed=true;unload();material.dispose()}}
}

