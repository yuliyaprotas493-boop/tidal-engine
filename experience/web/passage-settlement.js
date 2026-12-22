import {roofIndex} from './passage-roofs.mjs'
import * as T from 'three'
import {GLTFLoader} from '../flight-studio/lib/GLTFLoader.js'
const west=25.84,east=26.075,south=58.92,north=59.05
const inside=(lon,lat)=>lon>west+.0006&&lon<east-.0006&&lat>south+.0004&&lat<north-.0004
const nx=(east-west)*111320*Math.cos((south+north)*Math.PI/360), nz=(north-south)*111320
export function settlements(scene,uniforms,common,canvas,enabled){
 let collision=null
 let model=null,active=null,bank=null,groups=[],asked=false,disposed=false,last='',epoch=0,retry=0,abort=null
 function objectAt(u,v,underlying){return model&&inside(15+u*18,51+v*9)?30:underlying(u,v)}
 const material=new T.ShaderMaterial({side:T.DoubleSide,uniforms,vertexShader:common+`
 varying vec3 point;varying vec3 local;varying float style;
 void main(){
  vec2 span=vec2(.235/18.,.13/9.),sw=vec2((25.84-15.)/18.,(58.92-51.)/9.);
  vec2 st=sw+vec2(position.x,1.-position.z)*span;
  vec2 centre=sw+vec2(uv.x,1.-uv.y)*span;
  vec2 q=(st-origin)/scaleUV,anchor=(centre-origin)/scaleUV;
  vec2 p=vec2(dot(q,vec2(heading.y,-heading.x)),dot(q,heading));
  vec2 a=vec2(dot(anchor,vec2(heading.y,-heading.x)),dot(anchor,heading));
  local=vec3((position.x-uv.x)*13550.,position.y*128.-3.,(position.z-uv.y)*14500.);
  point=vec3(p.x*1000.,groundHeight(centre,a)-eye+local.y,-p.y*1000.);
  style=fract(dot(floor(uv*65535.),vec2(.1031,.1173)));
  gl_Position=projectionMatrix*viewMatrix*vec4(point,1.);
 }`,fragmentShader:common+`
 varying vec3 point;varying vec3 local;varying float style;
 void main(){
  vec3 n=normalize(cross(dFdx(point),dFdy(point)));if(dot(n,point)>0.)n=-n;
  bool pitched=n.y>.3;
  vec3 albedo=pitched?mix(vec3(.078,.087,.090),vec3(.258,.125,.087),smoothstep(.28,.88,style)):mix(vec3(.236,.187,.145),vec3(.458,.442,.345),style);
  // Fine masonry and roofing are illustrations, not cadastral attributes.
  vec3 dn=normalize(cross(dFdx(local),dFdy(local))); vec2 tangent=normalize(dn.zx*vec2(1.,-1.)+vec2(.00001));
  vec2 wall=vec2(dot(local.xz,tangent),local.y);
  float nearFade=1.-smoothstep(.31,1.3,max(fwidth(wall.x),fwidth(wall.y)));
  if(!pitched){
   vec2 cell=wall/vec2(3.45,3.05),unit=fract(cell);
   vec2 w=abs(unit-vec2(.49,.52)), hfw=max(fwidth(cell),vec2(.013));
   vec2 pane=1.-smoothstep(vec2(.156,.198)-hfw,vec2(.156,.198)+hfw,w);
   float glass=pane.x*pane.y*smoothstep(1.35,1.9,local.y)*nearFade;
   float sill=(1.-smoothstep(.16,.19,w.x))*(1.-smoothstep(.012,.035,abs(unit.y-.31)))*nearFade;
   albedo=mix(albedo,vec3(.052,.081,.090)*(1.+.32*rnd(floor(cell))),glass*.88);albedo*=1.+.09*sill;
   albedo*=mix(.73,1.,smoothstep(0.,1.5,local.y));
  }else{
   float seam=.5+.5*cos((local.x+local.z*.25)*7.8+style*18.);
   albedo*=1.+(seam-.5)*.10*nearFade;
  }
  float direct=max(0.,dot(n,sun))*smoothstep(-.01,.09,sun.y);
  vec3 light=mix(vec3(.055,.09,.15),vec3(.32,.405,.48),daylight)+direct*mix(vec3(.91,.52,.26),vec3(.84,.80,.67),smoothstep(.04,.30,sun.y));
  vec3 dir=normalize(point);float dist=length(point)*.001;
  vec3 c=albedo*light; c=mix(c,horizon(dir)+airglow(dir),1.-exp(-.043*dist));
  gl_FragColor=vec4(c,1.);
  #include <colorspace_fragment>
 }`})
 async function load(id){
  const response=await fetch(globalThis.maps?.village||new URL('tutorial-villages.glb.gz',import.meta.url),{signal:abort.signal});
  if(!response.ok||!response.body)throw Error('unavailable geometry');if(disposed||id!==epoch)return
  const buf=await new Response(response.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()
  if(disposed||id!==epoch)return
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
  groups=cells;bank=indices;collision=roofIndex(coords,anchors,bank,groups);canvas.dataset.village='ready'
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
  let end=0;const ex=Math.sin(yaw),ez=-Math.cos(yaw)
  for(const t of groups){
   const dx=t.x-x,dz=t.z-z,depth=dx*ex+dz*ez,cross=dx*ez-dz*ex;
   if(depth< -900||dx*dx+dz*dz>3900*3900||Math.abs(cross)>1500+Math.max(0,depth)*1.05)continue
   active.array.set(bank.subarray(t.start,t.start+t.count),end);end+=t.count
  }
  active.clearUpdateRanges();active.addUpdateRange(0,end);active.needsUpdate=true;model.geometry.setDrawRange(0,end);model.visible=end>0
  canvas.dataset.siteTriangles=String(end/3)
 }
 function unload(){
  ++epoch;collision=null;abort?.abort();abort=null;asked=false;retry=0;bank=active=null;groups=[];last='';
  if(model){scene.remove(model);model.geometry.dispose();model=null}
  delete canvas.dataset.village;delete canvas.dataset.siteTriangles;
 }
 return {update,objectAt,unload,roofAt:(u,v,ground)=>collision?.(u,v,ground)??null,hasRoofs:()=>collision!==null,dispose(){disposed=true;unload();material.dispose()}}
}
