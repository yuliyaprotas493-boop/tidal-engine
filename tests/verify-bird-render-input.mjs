import * as T from 'three'
import {GLTFLoader} from '/experience/flight-studio/lib/GLTFLoader.js'
import {copyRig} from '/experience/flight-studio/flock.js'
import {profiles} from '/experience/flight-studio/ecology.mjs'
import {readBirdRenderSource,readCompanionIndexGroups} from '/experience/web/bird-render-input.js'
import {openPoseGroup} from '/experience/web/wingmate-pose.mjs'
export async function run(){
 const ok=(x,m)=>{if(!x)throw Error(m)}
 const [asset,idx]=await Promise.all([new GLTFLoader().loadAsync('/experience/flight-studio/models/white-fronted-goose.glb'),fetch('/experience/web/wingmate.idx').then(x=>x.arrayBuffer())]);
 const z=readBirdRenderSource(asset,idx),orig=[];asset.scene.traverse(o=>{if(o.isSkinnedMesh)orig.push(o)});
 const materials=z.materials.map((m,i)=>({i,name:m.name,texture:m.baseTexture?[m.baseTexture.image.width,m.baseTexture.image.height,m.baseTexture.colorSpace]:null,normal:m.normalTexture?[m.normalTexture.image.width,m.normalTexture.image.height,m.normalTexture.colorSpace]:null,ior:m.ior,specular:m.specularFactor}));
 const faces=z.primitives.map(p=>p.index.count/3);
 for(const [i,p] of z.primitives.entries()){const g=orig[i].geometry;for(const [key,attr] of [['position','position'],['joints','skinIndex'],['weights','skinWeight'],['uv','uv'],['normal','normal'],['color','color']]){
  const a=g.attributes[attr];ok(!a&&!p[key]||p[key]?.data===(a?.isInterleavedBufferAttribute?a.data.array:a?.array),'source attribute not shared '+key)
 }ok(p.index.data===g.index.array,'different source indices')}
 ok(z.materials.length===12&&z.materials[10].ior>1.35&&z.materials[10].ior<1.36,'thin-film eye optics missing')
 for(const i of [0,5])ok(z.materials[i].baseTexture?.colorSpace==='srgb'&&z.materials[i].normalTexture&&z.materials[i].normalTexture.colorSpace!=='srgb','missing linear normal/sRGB feather atlas');
 const lod=[z.lod.near.index.count,z.lod.middle.index.count];ok(lod[0]===17526&&lod[1]===4830,'bad LOD');ok(z.lod.near.position.data===z.lod.middle.position.data,'LOD vertex data duplicated');
 // A single-device renderer already has the 12 hero vertex buffers and their images.
 const gpuGroups=readCompanionIndexGroups(z,idx),direct=[0,0],cursor=[0,0];let comparisons=0;
 for(const group of gpuGroups){const src=orig[group.primitive].geometry.attributes;
  for(let l=0;l<2;l++){const compact=l?z.lod.middle:z.lod.near,from=l?group.middle:group.near;ok(from.buffer===idx,'copied index buffer');direct[l]+=from.length;
   for(const id of from){const dst=compact.index.data[cursor[l]++];for(const [attr,prop] of [['position','position'],['normal','normal'],['uv','uv'],['skinIndex','joints'],['skinWeight','weights']]){const a=src[attr],c=compact[prop];for(let k=0;k<c.channels;k++){ok(Math.abs((a?a.getComponent(id,k):0)-c.data[dst*c.channels+k])<1e-6,'changed original vertex '+prop);comparisons++}}}
  }
 }
 ok(direct[0]===lod[0]&&direct[1]===lod[1],'GPU LOD mapping mismatch');
 const plain=readBirdRenderSource(asset),unaligned=new Uint8Array(idx.byteLength+1);unaligned.set(new Uint8Array(idx),1);
 const ug=readCompanionIndexGroups(plain,unaligned.subarray(1));ok(ug.every((g,i)=>g.middle.every((n,k)=>n===gpuGroups[i].middle[k])),'unaligned bytes');
 for(const bad of [idx.slice(0,16),new Uint8Array(idx.byteLength+2),(()=>{const a=idx.slice(0);new DataView(a).setUint16(20,65535,true);return a})()]){let rejected=false;try{readCompanionIndexGroups(plain,bad)}catch{rejected=true}ok(rejected,'accepted invalid optional LOD')}
 // Simulate the existing transparent display: FlightLayer already placed the official scene in a world.
 asset.scene.rotation.y+=profiles['white-fronted-goose'][6];
 const group=await openPoseGroup(z.clips),rows=[];
 let maxSkinError=0,allValues=0;
 for(let count of [1,3,7]){
  // Each group owns up to eight persistent slots; do not reassign a freed actor to another clip template.
  const pool=count===1?group:await openPoseGroup(z.clips),a=[],b=[],ref=[];
  for(let i=0;i<count;i++){
   a.push(z.instantiate());b.push(z.instantiate(pool));
   const body=copyRig(asset.scene),root=new T.Group();root.matrixAutoUpdate=false;root.add(body);
   const mix=new T.AnimationMixer(body),ops=z.clips.map(c=>mix.clipAction(c).play()),meshes=[];body.traverse(o=>{if(o.isSkinnedMesh)meshes.push(o)});ref.push({root,mix,ops,meshes})
  }
  let delta=0,samples=0;
  for(let t=0;t<5;t++){
   for(let i=0;i<count;i++){
    const world=new T.Matrix4().compose(new T.Vector3(i*1.7+t*.29,-.3*i,5.4-t),new T.Quaternion().setFromEuler(new T.Euler(.1*t,-.2*i,.08*i)),new T.Vector3(1,1,1)),ta=t*.47-i*.21,tb=t*.75+.12*i,gw=[0,.32,1,.61,.12][t];
    a[i].prepare(world.elements,ta,tb,gw);b[i].prepare(world.elements,ta,tb,gw);
    const r=ref[i];r.root.matrix.copy(world);r.ops[0].time=T.MathUtils.euclideanModulo(ta,z.clips[0].duration);r.ops[1].time=T.MathUtils.euclideanModulo(tb,z.clips[1].duration);r.ops[0].weight=1-gw;r.ops[1].weight=gw;r.mix.update(0);r.root.updateMatrixWorld(true);r.meshes[0].skeleton.update();
   }
   for(let i=0;i<count;i++){
    const aa=a[i].finish(),bb=b[i].finish(),r=ref[i];ok(bb.backend==='rust'&&aa.backend==='three-cpu','pose backend unexpected');
    const original=r.meshes[0].skeleton.boneMatrices;for(let j=0;j<original.length;j++){delta+=original[j]!==aa.palette[j]||original[j]!==bb.palette[j]?1:0;samples++}
    for(let n=0;n<r.meshes.length;n++){
     const m=r.meshes[n],mt=bb.matrices[n],pr=z.primitives[n];ok(mt.model.every((v,k)=>v===m.matrixWorld.elements[k])&&mt.bindInverse.every((v,k)=>v===m.bindMatrixInverse.elements[k]),'world-or-bind differs');
     for(const frac of [.2,.8]){
      const j=Math.floor(frac*pr.position.count),pt=new T.Vector3().fromBufferAttribute(m.geometry.attributes.position,j),refPt=m.applyBoneTransform(j,pt.clone()).applyMatrix4(m.matrixWorld);
      const v=pt.applyMatrix4(new T.Matrix4().fromArray(mt.bind)),q=new T.Vector3(0,0,0);
      for(let k=0;k<4;k++){const w=m.geometry.attributes.skinWeight.getComponent(j,k),bone=m.geometry.attributes.skinIndex.getComponent(j,k);if(w)q.addScaledVector(v.clone().applyMatrix4(new T.Matrix4().fromArray(bb.palette,16*bone)),w)}
      q.applyMatrix4(new T.Matrix4().fromArray(mt.bindInverse)).applyMatrix4(new T.Matrix4().fromArray(mt.model));maxSkinError=Math.max(maxSkinError,q.distanceTo(refPt));
     }
    }
   }
  }
  ok(!delta,'palette mismatch '+delta);allValues+=samples;rows.push({instances:count,matricesCompared:samples,differences:delta});
  for(const x of [...a,...b])x.dispose();pool.dispose()
 }
 ok(maxSkinError<2e-5,'skin check '+maxSkinError);ok(!globalThis.$contexts.length,'opened a graphics device');ok(performance.getEntriesByType('resource').filter(x=>x.name.endsWith('white-fronted-goose.glb')).length===1,'model downloaded multiple times');
 return {zeroCopyIndexGroups:gpuGroups.length,comparedAttributeComponents:comparisons,graphicsContexts:globalThis.$contexts,publicGlbRequests:1,visiblePrimitives:z.primitives.length,sourceVertices:z.primitives.reduce((s,p)=>s+p.position.count,0),originalTriangles:faces.reduce((a,b)=>a+b,0),materials,nearMidIndexCounts:lod,sharedLodVertices:z.lod.near.position.count,rows,allValues,maxVertexWorldErrorM:maxSkinError}
}
