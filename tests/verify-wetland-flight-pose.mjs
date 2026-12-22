// Run from the local checkout with its ordinary Three import map, without opening a GPU device.
// The original file is read by this authoring check only, never downloaded by the playing scene.
import * as T from 'three'
import {GLTFLoader} from '/experience/flight-studio/lib/GLTFLoader.js'
export async function run(){
 const load=new GLTFLoader(),source=await load.loadAsync('/experience/flight-studio/models/barnacle-goose.glb')
 const r=await fetch('/experience/web/wildlife/barnacle-goose.glb.gz'),packed=await r.arrayBuffer()
 const bytes=new Uint8Array(packed,0,2),raw=bytes[0]===31&&bytes[1]===139?await new Response(new Blob([packed]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer():packed
 const final=await load.parseAsync(raw,'')
 const require=(v,m)=>{if(!v)throw Error(m)}
 function read(g,name){
  const feet=[];g.scene.traverse(m=>{if(m.isSkinnedMesh&&m.material.name==='Feet_graphite')feet.push(m)})
  require(feet.length===1,'Expected one web/foot primitive');const mesh=feet[0],sk=mesh.skeleton;require(sk.bones.length===22,'Changed joint count')
  const c=T.AnimationClip.findByName(g.animations,name),mixer=new T.AnimationMixer(g.scene);mixer.clipAction(c).play()
  const neutral=sk.bones.filter(b=>!(/^(Thigh|Shank|Foot)/.test(b.name))).sort((a,b)=>a.name.localeCompare(b.name));require(neutral.length===16,'Unexpected leg joints')
  return f=>{mixer.setTime(c.duration*f);g.scene.updateMatrixWorld(true);sk.update()
   const pt=new T.Vector3();let rear=Infinity,bottom=Infinity;
   for(let i=0;i<mesh.geometry.attributes.position.count;i++){mesh.getVertexPosition(i,pt).applyMatrix4(mesh.matrixWorld);rear=Math.min(rear,pt.x);bottom=Math.min(bottom,pt.y)}
   return {rear,bottom,normal:neutral.map(b=>b.matrixWorld.elements.slice())}
  }
 }
 const rows=[]
 for(const n of ['FlightBeat','FlightGlide']){
  const a=read(source,n),b=read(final,n);let raised=Infinity,back=Infinity,other=0
  for(let i=0;i<=40;i++){const u=a(i/40),v=b(i/40);raised=Math.min(raised,v.bottom-u.bottom);back=Math.min(back,u.rear-v.rear);for(let k=0;k<u.normal.length;k++)for(let j=0;j<16;j++)other=Math.max(other,Math.abs(u.normal[k][j]-v.normal[k][j]))}
  require(raised>.065&&back>.08,'Feet must move behind the belly, not just shrink or disappear: '+[n,raised,back]);require(other<.001,'Changed non-leg skeleton: '+other)
  rows.push({clip:n,frames:41,minFootLiftM:raised,minRearExtensionM:back,maxOtherJointMatrixDifference:other})
 }
 require(final.animations.length===2,'No ground posture belongs to field-flight extraction');return rows
}
