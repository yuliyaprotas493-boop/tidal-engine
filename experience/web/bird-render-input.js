// Read-only public white-fronted-goose rendering data. No renderer, canvas, GPUDevice, second asset or clock.
// Pass the GLTFLoader result the application already owns. A new pose instance shares its geometry and textures.
import * as T from 'three'
import {copyRig} from '../flight-studio/flock.js'
import {profiles} from '../flight-studio/ecology.mjs'
import {readWingmateGeometry,WINGMATE_PARTS} from './wingmates.js'

function data(a){
 if(!a)return null
 if(a.isGLBufferAttribute)throw Error('GPU-only attribute is not readable')
 const x=a.isInterleavedBufferAttribute?a.data.array:a.array
 return {data:x,channels:a.itemSize,count:a.count,normalized:a.normalized,
  byteStride:(a.isInterleavedBufferAttribute?a.data.stride:a.itemSize)*x.BYTES_PER_ELEMENT,
  byteOffset:(a.isInterleavedBufferAttribute?a.offset:0)*x.BYTES_PER_ELEMENT}
}
function texture(t){
 if(!t)return null
 if(t.matrixAutoUpdate)t.updateMatrix()
 return {image:t.image,flipY:t.flipY,colorSpace:t.colorSpace,wrapS:t.wrapS,wrapT:t.wrapT,
  magFilter:t.magFilter,minFilter:t.minFilter,anisotropy:t.anisotropy,generateMipmaps:t.generateMipmaps,uvChannel:t.channel,uvTransform:t.matrix.elements}
}
function material(m){
 return {name:m.name,baseColor:[m.color.r,m.color.g,m.color.b,m.opacity],baseTexture:texture(m.map),
  normalTexture:texture(m.normalMap),normalScale:[m.normalScale?.x??1,m.normalScale?.y??1],
  roughness:m.roughness,metalness:m.metalness,roughnessTexture:texture(m.roughnessMap),metalnessTexture:texture(m.metalnessMap),
  emissive:m.emissive?[m.emissive.r,m.emissive.g,m.emissive.b]:[0,0,0],emissiveTexture:texture(m.emissiveMap),
  emissiveIntensity:m.emissiveIntensity??1,occlusionTexture:texture(m.aoMap),occlusionStrength:m.aoMapIntensity??1,
  alpha:m.transparent?'BLEND':m.alphaTest>0?'MASK':'OPAQUE',alphaCutoff:m.alphaTest,depthWrite:m.depthWrite,doubleSided:m.side===T.DoubleSide,
  vertexColors:m.vertexColors,ior:m.ior??1.5,specularFactor:m.specularIntensity??1,
  specularColor:m.specularColor?.toArray()??[1,1,1],specularTexture:texture(m.specularIntensityMap),specularColorTexture:texture(m.specularColorMap)}
}
function geometry(g){
 return {index:data(g.index),position:data(g.attributes.position),normal:data(g.attributes.normal),uv:data(g.attributes.uv),
  tangent:data(g.attributes.tangent),color:data(g.attributes.color),joints:data(g.attributes.skinIndex),weights:data(g.attributes.skinWeight),
  part:data(g.attributes.featherPart)}
}
export function readBirdRenderSource(asset,indexBytes=null){
 if(!asset?.scene?.isObject3D||!Array.isArray(asset.animations))throw Error('Pass the already decoded public glTF scene')
 const clips=['FlightBeat','FlightGlide'].map(n=>T.AnimationClip.findByName(asset.animations,n))
 if(clips.some(c=>!c))throw Error('Missing authored flight clips')
 const meshes=[];asset.scene.traverse(o=>{if(o.isSkinnedMesh)meshes.push(o)})
 if(!meshes.length||new Set(meshes.map(m=>m.skeleton)).size!==1||meshes[0].skeleton.bones.length!==62)throw Error('Expected one shared 62-joint white-fronted goose skin')
 const materials=meshes.map(m=>material(m.material))
 const primitives=meshes.map((m,i)=>({name:m.name,material:i,...geometry(m.geometry)}))
 let lod=null
 if(indexBytes){
  const q=readWingmateGeometry(asset.scene,indexBytes)
  // Material indices on shared near/middle vertices refer to this table, not primitive order.
  lod={near:geometry(q.geo),middle:geometry(q.middle),materials:q.part.map(p=>material(p.material))}
 }
 function instantiate(poseGroup=null){
  const body=copyRig(asset.scene),orbit=new T.Group(),parts=[]
  body.traverse(o=>{if(o.isSkinnedMesh)parts.push(o)})
  const sk=parts[0].skeleton
  // GLTFLoader's scene wrapper is identity. A caller may have already placed this same asset in its live scene.
  body.position.set(0,0,0);body.scale.set(1,1,1);body.rotation.set(0,profiles['white-fronted-goose'][6],0);orbit.matrixAutoUpdate=false;orbit.add(body)
  const mixer=new T.AnimationMixer(body),ops=clips.map(c=>mixer.clipAction(c).play())
  const matrices=parts.map(m=>({model:m.matrixWorld.elements,bind:m.bindMatrix.elements,bindInverse:m.bindMatrixInverse.elements}))
  const frame={backend:'three-cpu',palette:sk.boneMatrices.subarray(0,62*16),matrices}
  let closed=false
  function prepare(world,beat,glide,weight){
   if(closed)throw Error('Pose instance closed')
   if(world?.length!==16||!Number.isFinite(beat)||!Number.isFinite(glide)||!Number.isFinite(weight)||weight<0||weight>1)throw Error('Invalid pose input')
   for(let i=0;i<16;i++)if(!Number.isFinite(world[i]))throw Error('Nonfinite world matrix')
   orbit.matrix.fromArray(world)
   // Inputs are clip-time seconds, not wall time: wrap both independently exactly as the live renderer does.
   beat=T.MathUtils.euclideanModulo(beat,clips[0].duration);glide=T.MathUtils.euclideanModulo(glide,clips[1].duration)
   if(poseGroup?.pose(sk,beat,glide,weight))frame.backend='rust'
   else{frame.backend='three-cpu';ops[0].time=beat;ops[1].time=glide;ops[0].weight=1-weight;ops[1].weight=weight;mixer.update(0)}
   orbit.updateMatrixWorld(true)
  }
  function finish(){if(closed)throw Error('Pose instance closed');sk.update();return frame}
  return {frame,prepare,finish,update(world,beat,glide,weight){prepare(world,beat,glide,weight);return finish()},
   dispose(){if(!closed){closed=true;mixer.stopAllAction();mixer.uncacheRoot(body);sk.dispose();orbit.clear()}}}
 }
 return {clips,materials,primitives,lod,instantiate}
}

// GPU-neutral companion indices refer to the ORIGINAL primitive's vertex buffer.
// Keep the hero attributes, maps, linear colours and bind matrices; do not remap vertices.
const LITTLE_ENDIAN=new Uint8Array(new Uint16Array([1]).buffer)[0]===1
export function readCompanionIndexGroups(source,bytes){
 if(!source?.primitives||!source.materials)throw Error('Expected readBirdRenderSource output')
 const b=ArrayBuffer.isView(bytes)?new Uint8Array(bytes.buffer,bytes.byteOffset,bytes.byteLength):new Uint8Array(bytes)
 const v=new DataView(b.buffer,b.byteOffset,b.byteLength)
 const byName=new Map(source.primitives.map((p,primitive)=>[source.materials[p.material].name,{primitive,count:p.position.count,material:p.material}]))
 if(v.byteLength<8||v.getUint32(0)!==0x574e4732||v.getUint32(4,true)!==WINGMATE_PARTS.length||byName.size!==WINGMATE_PARTS.length)throw Error('Incompatible companion index/source pair')
 let cursor=8
 function take(n){
  if(n%3!==0||n>(b.byteLength-cursor)/2)throw Error('Invalid companion triangle range')
  const offset=cursor;cursor+=n*2
  if(LITTLE_ENDIAN&&(offset+b.byteOffset)%2===0)return new Uint16Array(b.buffer,b.byteOffset+offset,n)
  return Uint16Array.from({length:n},(_,i)=>v.getUint16(offset+2*i,true))
 }
 const groups=WINGMATE_PARTS.map(name=>{
  const p=byName.get(name)
  if(!p||cursor+12>b.byteLength||p.count!==v.getUint32(cursor,true))throw Error('Companion index does not match material/vertex count')
  const n=v.getUint32(cursor+4,true),m=v.getUint32(cursor+8,true);cursor+=12
  const near=take(n),middle=take(m)
  const present=new Uint8Array(p.count)
  for(const i of near){if(i>=p.count)throw Error('Companion vertex outside primitive');present[i]=1}
  for(const i of middle)if(i>=p.count||!present[i])throw Error('Middle companion vertex not in near set')
  return {primitive:p.primitive,material:p.material,near,middle}
 })
 if(cursor!==b.byteLength)throw Error('Extra companion index bytes')
 return groups
}
