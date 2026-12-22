// Authoring pass for the two extracted flight actions; never change the studio source, standing or feeding.
// The original foot has no separate toe hinge: rotate the web around the sculpted base of the toes.
// Geometry/animation input is deliberately pinned: another rig needs a fresh reference check, not guessed indices.
import {Vector3,Quaternion,Matrix4,Matrix3,MathUtils} from '../../../flight-studio/lib/three.core.min.js'
const srcHash='0cff31a5f3062d3f6f9fd120be148474be54d96f7d2c7b07e11a6a35685d3f60'
const axis=new Vector3(0,0,1),rotation=d=>new Quaternion().setFromAxisAngle(axis,MathUtils.degToRad(d))
const channels=a=>new Map(a.listChannels().filter(c=>c.getTargetPath()==='rotation').map(c=>[c.getTargetNode(),c.getSampler()]))
export function tuckInFlight(doc,hash){
 if(hash!==srcHash)throw Error('Unrecognised barnacle-goose source: verify the authored foot/flight pose first')
 const r=doc.getRoot(),clips=r.listAnimations(),glide=clips.find(a=>a.getName()==='FlightGlide')
 if(clips.length!==2||!glide)throw Error('This authoring operation is for the two extracted flight clips only')
 const skin=r.listSkins()[0],nodes=skin.listJoints(),map=new Map(glide.listChannels().map(c=>[c.getTargetNode().getName()+':'+c.getTargetPath(),c.getSampler().getOutput()]))
 function first(n,channel,defaultValue){const a=map.get(n.getName()+':'+channel);return a?a.getElement(0,[]):defaultValue}
 function world(n){
  const q=new Quaternion().fromArray(first(n,'rotation',n.getRotation())),v=new Vector3().fromArray(first(n,'translation',n.getTranslation())),s=new Vector3().fromArray(first(n,'scale',n.getScale()))
  const local=new Matrix4().compose(v,q,s),p=n.getParentNode();return p?world(p).multiply(local):local
 }
 const feet=r.listMeshes().flatMap(m=>m.listPrimitives()).find(p=>p.getMaterial()?.getName()==='Feet_graphite')
 const pos=feet.getAttribute('POSITION'),nor=feet.getAttribute('NORMAL'),joint=feet.getAttribute('JOINTS_0'),weight=feet.getAttribute('WEIGHTS_0')
 // These contiguous selections are the 3 digit rays plus the connecting web in the hash-verified source.
 for(const [suffix,from,sign] of [['.L',405,-1],['.R',866,1]]){
  const idx=nodes.findIndex(n=>n.getName()==='Foot'+suffix),bind=new Matrix4().fromArray(skin.getInverseBindMatrices().getElement(idx,[]))
  const frame=world(nodes[idx]).multiply(bind),pivot=new Vector3(-.1316924,.0893050,sign*.056)
  const pose=new Matrix4().makeTranslation(...pivot.toArray()).multiply(new Matrix4().makeRotationFromQuaternion(rotation(-62))).multiply(new Matrix4().makeTranslation(-pivot.x,-pivot.y,-pivot.z))
  const xf=frame.clone().invert().multiply(pose).multiply(frame),normalXf=new Matrix3().getNormalMatrix(xf)
  for(let i=from;i<from+56;i++){
   const j=joint.getElement(i,[]),w=weight.getElement(i,[]);if(w.reduce((v,k,l)=>v+(j[l]===idx?k:0),0)<.999)throw Error('Digit no longer attached to its foot')
   pos.setElement(i,new Vector3().fromArray(pos.getElement(i,[])).applyMatrix4(xf).toArray())
   nor.setElement(i,new Vector3().fromArray(nor.getElement(i,[])).applyNormalMatrix(normalXf).toArray())
  }
 }
 const angle=n=>({Thigh:-29,Shank:6,Foot:-105})[n.getName().split('.')[0]]||0
 for(const clip of clips){
  const tracks=channels(clip),original=new Map([...tracks].map(([n,s])=>[n,new Float32Array(s.getOutput().getArray())]))
  for(const [n,s] of tracks){
   if(!angle(n))continue
   const p=n.getParentNode(),src=original.get(n),result=new Float32Array(src.length);let prev=null
   for(let j=0;j<src.length/4;j++){
    function frameQ(n){const data=original.get(n),q=data?new Quaternion().fromArray(data,4*j):new Quaternion().fromArray(n.getRotation()),p=n.getParentNode();return p?frameQ(p).multiply(q):q}
    const parent=frameQ(p),q=parent.clone().invert().multiply(rotation(angle(n)-angle(p))).multiply(parent).multiply(new Quaternion().fromArray(src,4*j)).normalize()
    if(prev&&q.dot(prev)<0)q.set(-q.x,-q.y,-q.z,-q.w);q.toArray(result,4*j);prev=q
   }
   result.set(result.subarray(0,4),result.length-4)
   s.setOutput(s.getOutput().clone().setArray(result))
  }
 }
}
