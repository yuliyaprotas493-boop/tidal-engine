// Optional visitors use the same camera and lights as the player. The public
// terrain is already in memory. No identity or scientific records are created.
import * as T from 'three';
import {GLTFLoader} from '../flight-studio/lib/GLTFLoader.js';
import {copyRig} from '../flight-studio/flock.js';
import {projectWorldOffset} from './passage-camera.js';
import {flockSlot,easeVisitor} from './passage-flyway.mjs';

async function source(signal,hunter=false){
 const embed=hunter?globalThis.maps?.meadowRaptor:globalThis.maps?.wetlandGoose;
 if(!embed&&/^(file|data|blob):/.test(import.meta.url))throw Error('Optional visitor is not bundled');
 const url=embed||new URL(hunter?'./wildlife/rough-legged-hawk.glb.gz':'./wildlife/barnacle-goose.glb.gz',import.meta.url);
 const r=await fetch(url,{signal});if(!r.ok)throw Error('Optional wetland bird unavailable');
 let bytes=await r.arrayBuffer();
 const signature=new Uint8Array(bytes,0,Math.min(bytes.byteLength,2));
 if(signature[0]===31&&signature[1]===139)bytes=await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
 if(bytes.byteLength<12||bytes.byteLength>(hunter?900:512)*1024)throw Error('Unexpected wetland model size');
 const glb=new DataView(bytes);if(glb.getUint32(0,true)!==0x46546c67||glb.getUint32(4,true)!==2||glb.getUint32(8,true)!==bytes.byteLength)throw Error('Invalid wetland GLB');
 return new GLTFLoader().parseAsync(bytes,'');
}
function free(root){
 const all=new Set();
 root.traverse(o=>{if(!o.isMesh)return;all.add(o.geometry);if(o.skeleton)all.add(o.skeleton);
  for(const mat of [].concat(o.material||[])){all.add(mat);for(const t of Object.values(mat))if(t?.isTexture)all.add(t)}});
 for(const obj of all)obj?.dispose();
}
export function wetlandFlock(layer,ready){
 const host=new T.Group(),projected=new T.Vector3(),point=new T.Vector3(),actors=[];
 let halted=false,pending=false,retryAt=0;
 const solo=new T.Group();solo.visible=false;solo.name='Simulated meadow hunter';layer.scene.add(solo);
 let hawk=null,huntPending=false,huntRetry=0;const steerH={side:0,rise:0,roll:0,sign:1};
 const react=[1,-1,1].map(sign=>({side:0,rise:0,roll:0,sign}));
 const controller=new AbortController();
 host.name='Simulated Riisa wetland visitors';layer.scene.add(host);host.visible=false;
 function load(){
  if(pending||halted||actors.length||performance.now()<retryAt)return;
  pending=true;
  source(controller.signal).then(asset=>{
   if(halted){free(asset.scene);return}
   const beat=T.AnimationClip.findByName(asset.animations,'FlightBeat'),glide=T.AnimationClip.findByName(asset.animations,'FlightGlide');
   if(!beat||!glide){free(asset.scene);throw Error('missing wild bird actions')}
   for(let i=0;i<3;i++){
    const root=i===2?asset.scene:copyRig(asset.scene),pivot=new T.Group(),mixer=new T.AnimationMixer(root);
    root.rotation.y+=Math.PI/2;pivot.add(root);host.add(pivot);
    actors.push({pivot,root,mixer,beat:mixer.clipAction(beat).play(),glide:mixer.clipAction(glide).play()});
   }
   ready?.();
  }).catch(()=>{if(!halted)retryAt=performance.now()+60000}).finally(()=>{pending=false});
 }
 function loadHunter(){
  if(huntPending||halted||hawk||performance.now()<huntRetry)return;
  huntPending=true;
  source(controller.signal,true).then(asset=>{
   if(halted){free(asset.scene);return}
   const clips=['FlightBeat','FlightGlide','Hover'].map(n=>T.AnimationClip.findByName(asset.animations,n));
   if(clips.some(c=>!c)){free(asset.scene);throw Error('Missing hunting flight action')}
   const root=asset.scene,mixer=new T.AnimationMixer(root);root.rotation.y+=Math.PI;solo.add(root);
   hawk={root,mixer,actions:clips.map(c=>mixer.clipAction(c).play())};ready?.();
  }).catch(()=>{if(!halted)huntRetry=performance.now()+60000}).finally(()=>{huntPending=false});
 }
 return {draw(pass,chase,heightAt,subjectY,heading,pilot=null,dt=0){
  host.visible=false;if(!pass)return 0;
  const fy=heightAt(pass.east,pass.north);if(!Number.isFinite(fy))return 0;
  let visible=0;
  for(let i=0;i<3;i++){
   const q=flockSlot(pass,i),steer=easeVisitor(react[i],q,pass,fy+q.ag-subjectY,pilot,dt);
   q.east+=steer.side*Math.cos(pass.heading);q.north-=steer.side*Math.sin(pass.heading);
   const dy=fy+q.ag-subjectY+steer.rise,distance=Math.hypot(q.east,dy,q.north);
   projectWorldOffset(point,q.east,dy,q.north,chase);projected.copy(point).project(layer.camera);
   // Test each visitor. The tail bird can still be in frame after the leader has gone.
   const inside=distance>1&&distance<=235&&projected.z>=-1&&projected.z<=1&&Math.abs(projected.x)<=1.16&&Math.abs(projected.y)<=1.16;
   const a=actors[i];if(a)a.pivot.visible=inside;
   if(!inside)continue;
   if(!a){load();continue}
   a.pivot.position.copy(point);a.pivot.rotation.set(0,heading-q.heading,-q.bank-steer.roll,'YXZ');
   a.beat.weight=1-q.glide;a.glide.weight=q.glide;a.mixer.setTime(q.beat);visible++;
  }
  host.visible=visible>0;return visible;
 },drawRaptor(q,chase,heightAt,subjectY,heading,pilot=null,dt=0){
  solo.visible=false;if(!q)return 0;
  const floor=heightAt(q.east,q.north);if(!Number.isFinite(floor))return 0;
  const dy=floor+q.ag-subjectY,steer=easeVisitor(steerH,q,q,dy,pilot,dt);
  const east=q.east+steer.side*Math.cos(q.heading),north=q.north-steer.side*Math.sin(q.heading);
  projectWorldOffset(point,east,dy+steer.rise,north,chase);projected.copy(point).project(layer.camera);
  if(Math.hypot(east,dy,north)>210||projected.z<=-1||projected.z>=1||Math.abs(projected.x)>1.08||Math.abs(projected.y)>1.08)return 0;
  if(!hawk){loadHunter();return 0}
  solo.visible=true;solo.position.copy(point);solo.rotation.set(0,heading-q.heading,-q.bank-steer.roll,'YXZ');
  const [beat,glide,hover]=hawk.actions;hover.weight=q.hover;beat.weight=(1-q.hover)*q.beat;glide.weight=1-hover.weight-beat.weight;
  hawk.mixer.setTime(q.time);return 1;
 },dispose(){if(hawk){hawk.mixer.stopAllAction();hawk.mixer.uncacheRoot(hawk.root)}free(solo);solo.removeFromParent();halted=true;controller.abort();for(const a of actors){a.mixer.stopAllAction();a.mixer.uncacheRoot(a.root)}free(host);host.removeFromParent()}};
}
