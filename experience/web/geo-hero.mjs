// Load the same public, fully rigged glTF once, only when requested. Three's loader/mixer
// are CPU adapters here: no WebGL context or off-screen 3D renderer is created.
import {GLTFLoader} from '../flight-studio/lib/GLTFLoader.js'
import {Euler,Vector3,Matrix4,Quaternion} from 'three'
import {readBirdRenderSource,readCompanionIndexGroups} from './bird-render-input.js'
import {openPoseGroup} from './wingmate-pose.mjs'
const unit=new Vector3(1,1,1)
function read(a,i,k,defaultValue=0){
 if(!a||k>=a.channels)return defaultValue
 const x=a.data,n=x.BYTES_PER_ELEMENT,v=x[(a.byteStride*i+a.byteOffset)/n+k]
 if(!a.normalized)return v
 if(x instanceof Uint8Array)return v/255
 if(x instanceof Uint16Array)return v/65535
 if(x instanceof Int8Array)return Math.max(-1,v/127)
 if(x instanceof Int16Array)return Math.max(-1,v/32767)
 throw Error('Unsupported normalized public glTF accessor')
}
function vertices(g,m){
 const n=g.position.count,raw=new ArrayBuffer(72*n),f=new Float32Array(raw),j=new Uint16Array(raw)
 for(let i=0;i<n;i++){const b=18*i,h=b*2
  for(let k=0;k<3;k++){f[b+k]=read(g.position,i,k);f[b+3+k]=read(g.normal,i,k)}
  for(let k=0;k<2;k++)f[b+6+k]=read(g.uv,i,k)
  for(let k=0;k<4;k++){f[b+8+k]=m.vertexColors?read(g.color,i,k,1):1;j[h+24+k]=read(g.joints,i,k);f[b+14+k]=read(g.weights,i,k)}
 }
 const idx=Uint32Array.from({length:g.index?.count??n},(_,i)=>g.index?read(g.index,i,0):i)
 return [new Uint8Array(raw),idx]
}
async function readHero(){
 const url=new URL('../flight-studio/models/white-fronted-goose.glb',import.meta.url)
 return new GLTFLoader().loadAsync(url.href)
}
async function readIndices(){
 const r=await fetch(new URL('./wingmate.idx',import.meta.url),{credentials:'omit'})
 if(!r.ok)throw Error('教学雁阵原索引不可用')
 return r.arrayBuffer()
}
// The playable route needs both. The standalone surface study still requests neither until its Bird button.
export function parsePlayableBird(bytes,base){return new GLTFLoader().parseAsync(bytes,base)}
export async function loadHero(render,prepared){
 const asset=prepared?.asset??await readHero(),source=readBirdRenderSource(asset)
 const group=await openPoseGroup(source.clips).catch(()=>null),actor=source.instantiate(group)
 const maps=new Map(),fallback=[],white=new Uint8Array([255,255,255,255]),neutral=new Uint8Array([128,128,255,255])
 const m0=[1,0,0,0,1,0,0,0,1];function getMap(t,srgb){
  if(!t){const i=srgb?1:0;return fallback[i]??=render.bird_map(1,1,srgb,srgb?white:neutral)}
  if(t.uvChannel!==0||!t.uvTransform.every((x,i)=>Math.abs(x-m0[i])<1e-7))throw Error('Unsupported original UV transform')
  if(maps.has(t.image))return maps.get(t.image)
  const c=new OffscreenCanvas(t.image.width,t.image.height),ctx=c.getContext('2d',{willReadFrequently:true})
  if(t.flipY){ctx.translate(0,c.height);ctx.scale(1,-1)}ctx.drawImage(t.image,0,0)
  const w=c.width,h=c.height,bytes=ctx.getImageData(0,0,w,h).data;c.width=c.height=1
  // Keep the original GPU write and byte order without copying this decoded image through the WASM heap.
  const id=typeof render.bird_upload==='function'?render.bird_upload(w,h,srgb,(queue,texture)=>{
   queue.writeTexture({texture},bytes,{bytesPerRow:w*4},[w,h])
  }):render.bird_map(w,h,srgb,new Uint8Array(bytes.buffer,bytes.byteOffset,bytes.byteLength))
  maps.set(t.image,id);return id
 }
 let tris=0;for(const g of source.primitives){const m=source.materials[g.material]
  if(m.alpha!=='OPAQUE'||m.metalness>0||!m.doubleSided||m.roughnessTexture||m.occlusionTexture||m.emissiveTexture)throw Error('Public subject changed: revalidate PBR inputs')
  const f0=Math.pow((m.ior-1)/(m.ior+1),2)*m.specularFactor
  const [raw,idx]=vertices(g,m);tris+=render.bird_part(raw,idx,getMap(m.baseTexture,true),getMap(m.normalTexture,false),[...m.baseColor,m.roughness,...m.normalScale,f0])
 }
 const q=new Quaternion(),eul=new Euler(0,0,0,'YXZ'),pos=new Vector3(),world=new Matrix4(),packet=new Float32Array(65*16);
 const rigs=new Map(),stride=65*16,poses=new Float32Array(7*stride),high=[],mid=[];
 let checked=false,indexBytes,alive=true
 function pack(frame,a,at){const m=frame.matrices[0];a.set(m.model,at);a.set(m.bind,at+16);a.set(m.bindInverse,at+32);a.set(frame.palette,at+48)}
 // Longitude/latitude are doubles; build local metres before conversion to the GPU palette.
 function prepare(a,camera,s,beat,glide,weight){
  const yaw=camera[3],cs=Math.cos(yaw),sn=Math.sin(yaw),east=(s.lon-camera[0])*111195*Math.cos(camera[6]*Math.PI/180),north=(s.lat-camera[1])*111195
  pos.set(east*cs-north*sn,s.altitude-camera[2],-east*sn-north*cs)
  q.setFromEuler(eul.set(s.pitchBody||0,yaw-s.yaw,-(s.bank||0),'YXZ'));world.compose(pos,q,unit);a.prepare(world.elements,beat,glide,weight)
 }
 const subject={};
 return {asset,tris,get indexBytes(){return indexBytes},primitives:source.primitives.length,maps:maps.size,
 async withFlock(){
  const bytes=prepared?.indices??await readIndices();if(!alive)return
  const meta=new Uint32Array(4*source.primitives.length)
  for(const i of readCompanionIndexGroups(source,bytes))meta.set([i.near.byteOffset/2,i.near.length,i.middle.byteOffset/2,i.middle.length],4*i.primitive)
  render.bird_lods(new Uint8Array(bytes),meta);indexBytes=bytes
 },
 frame(camera,s){
  Object.assign(subject,s,{pitchBody:s.pitch});prepare(actor,camera,subject,s.time||0,s.time||0,s.glide??.28)
  high.length=mid.length=0
  if(indexBytes&&s.flock)for(const o of s.flock.slots){
   if(!o.inRender)continue;
   let a=rigs.get(o.id);if(!a){a=source.instantiate(group);rigs.set(o.id,a)}
   const row=Math.ceil(o.id/2),side=o.id===0?0:o.id%2?1:-1,t=(s.time||0)-.29*row;
   const beat=(o.stroke?.phase??(t*(21+o.id*.16)+o.id*2.4))/(2*Math.PI)*source.clips[0].duration,glide=o.stroke?.glideTime??(t+.083*o.id)
   const k=o.stroke?.glide??Math.min(1,Math.max(0,(Math.sin(.91*t+side*.45)-.55)*3));prepare(a,camera,o,beat,glide,k)
   ;(o.nearLOD?high:mid).push(a)
  }
  // prepare all eight before finishing any; Rust computes the active palettes in one call.
  const frame=actor.finish(),first=frame.matrices[0];
  if(!checked){for(const m of frame.matrices)for(const k of ['model','bind','bindInverse'])if(m[k].some((x,j)=>Math.abs(x-first[k][j])>1e-8))throw Error('Distinct mesh transforms need separate uniforms');checked=true}
  pack(frame,packet,0);render.bird_pose(packet)
  let at=0;for(const batch of [high,mid])for(const a of batch){pack(a.finish(),poses,at);at+=stride}
  if(indexBytes)render.companion_poses(poses.subarray(0,at),high.length,mid.length)
  return frame.backend
 },hide(){render.bird_pose(new Float32Array(0))},dispose(){alive=false;for(const a of rigs.values())a.dispose();actor.dispose();group?.dispose()}}
}
