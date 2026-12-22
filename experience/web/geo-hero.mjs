// Load the same public, fully rigged glTF once, only when requested. Three's loader/mixer
// are CPU adapters here: no WebGL context or off-screen 3D renderer is created.
import {GLTFLoader} from '../flight-studio/lib/GLTFLoader.js'
import {Euler,Vector3,Matrix4,Quaternion} from 'three'
import {readBirdRenderSource} from './bird-render-input.js'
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
export async function loadHero(render){
 const url=new URL('../flight-studio/models/white-fronted-goose.glb',import.meta.url)
 const asset=await new GLTFLoader().loadAsync(url.href),source=readBirdRenderSource(asset)
 const group=await openPoseGroup(source.clips).catch(()=>null),actor=source.instantiate(group)
 const maps=new Map(),fallback=[],white=new Uint8Array([255,255,255,255]),neutral=new Uint8Array([128,128,255,255])
 const m0=[1,0,0,0,1,0,0,0,1];function getMap(t,srgb){
  if(!t){const i=srgb?1:0;return fallback[i]??=render.bird_map(1,1,srgb,srgb?white:neutral)}
  if(t.uvChannel!==0||!t.uvTransform.every((x,i)=>Math.abs(x-m0[i])<1e-7))throw Error('Unsupported original UV transform')
  if(maps.has(t.image))return maps.get(t.image)
  const c=new OffscreenCanvas(t.image.width,t.image.height),ctx=c.getContext('2d',{willReadFrequently:true})
  if(t.flipY){ctx.translate(0,c.height);ctx.scale(1,-1)}ctx.drawImage(t.image,0,0)
  const bytes=new Uint8Array(ctx.getImageData(0,0,c.width,c.height).data.buffer);const id=render.bird_map(c.width,c.height,srgb,bytes);c.width=c.height=1;maps.set(t.image,id);return id
 }
 let tris=0;for(const g of source.primitives){const m=source.materials[g.material]
  if(m.alpha!=='OPAQUE'||m.metalness>0||!m.doubleSided||m.roughnessTexture||m.occlusionTexture||m.emissiveTexture)throw Error('Public subject changed: revalidate PBR inputs')
  const f0=Math.pow((m.ior-1)/(m.ior+1),2)*m.specularFactor
  const [raw,idx]=vertices(g,m);tris+=render.bird_part(raw,idx,getMap(m.baseTexture,true),getMap(m.normalTexture,false),[...m.baseColor,m.roughness,...m.normalScale,f0])
 }
 const q=new Quaternion(),eul=new Euler(0,0,0,'YXZ'),pos=new Vector3(),world=new Matrix4(),packet=new Float32Array(65*16);
 let checked=false
 return {tris,primitives:source.primitives.length,maps:maps.size,frame(camera,s){
  const yaw=camera[3],cs=Math.cos(yaw),sn=Math.sin(yaw),east=(s.lon-camera[0])*111195*Math.cos(camera[6]*Math.PI/180),north=(s.lat-camera[1])*111195
  pos.set(east*cs-north*sn,s.altitude-camera[2],-east*sn-north*cs)
  // +Z or -Z in the source model is already accounted for by its published species profile.
  q.setFromEuler(eul.set(s.pitch||0,yaw-s.yaw,-(s.bank||0),'YXZ'));world.compose(pos,q,unit)
  const frame=actor.update(world.elements,s.time||0,s.time||0,s.glide??.28),first=frame.matrices[0];
  if(!checked){
   for(const m of frame.matrices)for(const k of ['model','bind','bindInverse'])if(m[k].some((x,j)=>Math.abs(x-first[k][j])>1e-8))throw Error('Distinct mesh transforms require distinct uniform bindings')
   checked=true
  }
  packet.set(first.model);packet.set(first.bind,16);packet.set(first.bindInverse,32);packet.set(frame.palette,48);render.bird_pose(packet);return frame.backend
 },hide(){render.bird_pose(new Float32Array(0))},dispose(){actor.dispose();group?.dispose()}}
}
