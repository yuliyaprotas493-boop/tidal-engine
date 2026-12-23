// Near companions use the existing adult reference mesh, maps and animation.
// The compact index table picks authored vertices. One shared geometry; one
// independently animated palette and one draw per visible near bird.
import * as T from 'three'
import {copyRig} from '../flight-studio/flock.js'
export const WINGMATE_PARTS=Object.freeze(['Plumage / hand-painted contours','Inner coverts','Rachis','Bill nail','Tarsus and palm','Plumage / feather vane atlas','Covert field / matte continuous upper & underwing','Bill / keratin, tomia and nares','Eye / warm shadowed upper and lower lid','Eye / medial canthus','Eye / transparent film over umber iris','Scapulars and coverts']);const expected=WINGMATE_PARTS
export function readWingmateGeometry(source,bytes){
 const lookup=new Map();source.traverse(o=>{if(o.isSkinnedMesh)lookup.set(o.material.name,o)})
 const part=expected.map(name=>lookup.get(name));if(part.some(p=>!p))throw Error('incompatible bird material table')
 const v=new DataView(bytes);if(v.getUint32(0)!==0x574e4732||v.getUint32(4,true)!==part.length)throw Error('incompatible wingmate index table')
 const position=[],normal=[],color=[],uv=[],joints=[],weights=[],kind=[],index=[],midIdx=[]
 let offset=8
 for(let k=0;k<part.length;k++){
  const src=part[k],a=src.geometry.attributes,n=v.getUint32(offset,true),count=v.getUint32(offset+4,true),mid=v.getUint32(offset+8,true);offset+=12
  if(n!==a.position.count||(count%3||mid%3)||offset+2*(count+mid)>bytes.byteLength)throw Error('incompatible wingmate vertex table')
  const remap=new Map(),mat=src.material
  for(let j=0;j<count;j++){
   const id=v.getUint16(offset,true);offset+=2;if(id>=n)throw Error('source vertex out of bounds')
   let ri=remap.get(id)
   if(ri===undefined){
    ri=kind.length;remap.set(id,ri)
    for(const [name,dest] of [['position',position],['normal',normal]]){const x=a[name];dest.push(x.getX(id),x.getY(id),x.getZ(id))}
    const c=a.color,base=mat.color;color.push(base.r*(c?c.getX(id):1),base.g*(c?c.getY(id):1),base.b*(c?c.getZ(id):1))
    const u=a.uv;uv.push(u?u.getX(id):0,u?u.getY(id):0);kind.push(k)
    for(const [name,dest] of [['skinIndex',joints],['skinWeight',weights]]){const x=a[name];dest.push(x.getX(id),x.getY(id),x.getZ(id),x.getW(id))}
   }index.push(ri)
  }
  for(let j=0;j<mid;j++){const ri=remap.get(v.getUint16(offset,true));offset+=2;if(ri===undefined)throw Error('wingmate LOD does not share its source vertices');midIdx.push(ri)}
 }
 if(offset!==bytes.byteLength)throw Error('extra wingmate index data')
 const geo=new T.BufferGeometry()
 for(const [name,data,n,attr] of [['position',position,3,T.Float32BufferAttribute],['normal',normal,3,T.Float32BufferAttribute],['color',color,3,T.Float32BufferAttribute],['uv',uv,2,T.Float32BufferAttribute],['skinIndex',joints,4,T.Uint16BufferAttribute],['skinWeight',weights,4,T.Float32BufferAttribute],['featherPart',kind,1,T.Uint8BufferAttribute]])geo.setAttribute(name,new attr(data,n))
 geo.setIndex(index)
 const middle=new T.BufferGeometry()
 for(const [name,attr] of Object.entries(geo.attributes))middle.setAttribute(name,attr)
 middle.setIndex(midIdx)
 return {geo,middle,part}
}
function plumage(part,alpha,dither){
 const mat=new T.MeshStandardMaterial({vertexColors:true,side:T.DoubleSide,roughness:.83,map:part[0].material.map,normalMap:part[0].material.normalMap})
 mat.normalScale.copy(part[0].material.normalScale)
 mat.onBeforeCompile=s=>{
  const maps=[[5,'vane'],[6,'field'],[7,'beak'],[10,'eye']]
  for(const [i,n] of maps)s.uniforms[n+'Tex']={value:part[i].material.map}
  const eye=part[10].material,i=eye.ior??1.5,k=eye.specularIntensity??1
  s.uniforms.companionEye={value:new T.Vector3(eye.roughness,((i-1)/(i+1))**2*k,k)}
  s.uniforms.vaneNormal={value:part[5].material.normalMap};s.uniforms.companionFade=alpha
  s.vertexShader=s.vertexShader.replace('#include <common>','#include <common>\nattribute float featherPart; varying float detailPart;').replace('#include <begin_vertex>','#include <begin_vertex>\ndetailPart=featherPart;')
  s.fragmentShader=s.fragmentShader.replace('#include <common>','#include <common>\nvarying float detailPart; uniform vec3 companionEye; uniform float companionFade; uniform sampler2D vaneNormal; '+maps.map(([,n])=>'uniform sampler2D '+n+'Tex;').join(' '))
   .replace('#include <map_fragment>','if(companionFade<.99999&&'+dither+'>=companionFade)discard; if(detailPart<.5) diffuseColor*=texture2D(map,vMapUv); '+maps.map(([i,n])=>'else if(abs(detailPart-'+i+'.)<.1) diffuseColor*=texture2D('+n+'Tex,vMapUv);').join(' '))
   .replace('#include <normal_fragment_maps>',`if(detailPart<.5||abs(detailPart-5.)<.1){vec3 m=(detailPart<.5?texture2D(normalMap,vNormalMapUv):texture2D(vaneNormal,vNormalMapUv)).xyz*2.-1.;m.xy*=normalScale;normal=normalize(tbn*m);}`)
   .replace('#include <roughnessmap_fragment>','#include <roughnessmap_fragment>\nif(abs(detailPart-7.)<.1)roughnessFactor=.53; if(abs(detailPart-10.)<.1)roughnessFactor=companionEye.x;')
   .replace('#include <lights_physical_fragment>','#include <lights_physical_fragment>\nif(abs(detailPart-10.)<.1){material.specularColor=vec3(companionEye.y);material.specularF90=companionEye.z;}')
 }
 return mat
}
export function nearWingmates(layer,bytes,dither){
 const asset=layer.companionSource
 if(!asset)throw Error('shared source bird not loaded')
 const resources=readWingmateGeometry(asset.scene,bytes),actors=new Map()
 // Draw visible companions first; do not let an optional accelerator delay a frame.
 const setting=new URLSearchParams(location.search).get('boneCore');
 let core=null,closed=false,firstBird=null,launched=false,scheduled=false;
 const eligible=/^https?:$/.test(location.protocol)&&!globalThis.maps?.bird&&!globalThis.maps?.packedBird&&typeof WebAssembly!=='undefined'&&
  setting!=='js'&&(setting==='rust'||!navigator.connection?.saveData);
 const idle=fn=>typeof requestIdleCallback==='function'?requestIdleCallback(fn):setTimeout(fn,32);
 function afterPaint(){
  if(!eligible||closed||launched||scheduled)return;
  const frame=layer.r.info.render.frame;
  if(firstBird===null){firstBird=frame;return}
  if(frame-firstBird<3)return;
  scheduled=true;idle(()=>{
   scheduled=false;if(closed||!Array.from(actors.values()).some(a=>a.spatial.visible))return;
   launched=true;
   const clips=['FlightBeat','FlightGlide'].map(n=>T.AnimationClip.findByName(asset.animations,n));
   import('./wingmate-pose.mjs').then(m=>m.openPoseGroup(clips)).then(c=>{
    if(closed){c.dispose();return}idle(()=>{
     const first=actors.values().next().value;
     if(closed||!first||!c.warm(first.mesh.skeleton)){c.dispose();return}
     core=c;
    });
   }).catch(()=>{});
  });
 }
 function make(id){
  const {geo,part}=resources,root=copyRig(asset.scene),old=[]
  root.traverse(o=>{if(o.isSkinnedMesh)old.push(o)})
  const fade={value:1},mat=plumage(part,fade,dither),s=old[0],mesh=new T.SkinnedMesh(geo,mat)
  mesh.userData.tidalCompanionId=id;mesh.bind(s.skeleton,s.bindMatrix);mesh.bindMode=s.bindMode;mesh.frustumCulled=false
  mesh.position.copy(s.position);mesh.quaternion.copy(s.quaternion);mesh.scale.copy(s.scale);s.parent.add(mesh)
  for(const o of old)o.removeFromParent()
  const spatial=new T.Group();spatial.add(root);layer.scene.add(spatial)
  const mixer=new T.AnimationMixer(root)
  const beatClip=T.AnimationClip.findByName(asset.animations,'FlightBeat'),glideClip=T.AnimationClip.findByName(asset.animations,'FlightGlide')
  const beat=mixer.clipAction(beatClip).play(),glide=mixer.clipAction(glideClip).play()
  const a={spatial,mesh,mat,fade,mixer,beat,glide,beatSec:beatClip.duration,glideSec:glideClip.duration,mix:0}
  actors.set(id,a);return a
 }
 return {
  draw(q,point,attitude,time,dt,screenPx,inView,stroke){
   let a=actors.get(q.id)
   // Projected size, not player-to-bird range. FOV, device scale and an
   // offscreen camera pass all matter. The far flock always stays usable.
   if(!inView||screenPx<10){if(a){a.spatial.visible=false;a.mix=0}return 0}
   if(!a&&screenPx<=16)return 0
   if(!a)a=make(q.id)
   const target=T.MathUtils.smoothstep(screenPx,12,35)
   a.mix=dt>0&&target>a.mix?Math.min(target,a.mix+5*dt):target
   const k=a.fade.value=a.mix;a.spatial.visible=k>0;if(!k)return 0
   // Only one bird draw. Both LODs use the same skinned vertices and maps.
   // The spread between thresholds prevents oscillation during wingbeats.
   // Restrict fine detail to genuinely close companions; a wide 720p
   // formation should not spend the full wing budget on every middle bird.
   // Keep it whenever either angular size or the absolute image warrants it.
   const footprint=Math.min(screenPx,Math.max(.54*screenPx,screenPx*360/Math.max(360,layer.canvas.height)))
   const high=a.high===undefined?footprint>=174:a.high?footprint>148:footprint>=194
   a.high=high;a.mesh.geometry=high?resources.geo:resources.middle
   a.spatial.position.copy(point);a.spatial.rotation.set(q.pitchBody||0,attitude,-q.bank,'YXZ')
   const row=Math.ceil(q.id/2),side=q.id===0?0:q.id%2?1:-1,t=time-.29*row
   const phase=stroke?.phase??(t*(21+q.id*.16)+q.id*2.4)
   const glide=stroke?.glide??T.MathUtils.clamp((Math.sin(.91*t+side*.45)-.55)*3,0,1)
   a.beat.weight=1-glide;a.glide.weight=glide
   a.beat.time=T.MathUtils.euclideanModulo(phase/(2*Math.PI),1)*a.beatSec
   a.glide.time=T.MathUtils.euclideanModulo(stroke?.glideTime??(t+.083*q.id),a.glideSec)
   if(!launched)afterPaint();
   if(!core?.pose(a.mesh.skeleton,a.beat.time,a.glide.time,glide))a.mixer.update(0);
   return k
  },
  hide(){for(const a of actors.values()){a.spatial.visible=false;a.mix=0}},
  dispose(){closed=true;core?.dispose();for(const a of actors.values()){a.mixer.stopAllAction();a.mixer.uncacheRoot(a.spatial.children[0]);a.spatial.removeFromParent();a.mat.dispose();a.mesh.skeleton.dispose()}actors.clear();resources.middle.dispose();resources.geo.dispose()}
 }
}
