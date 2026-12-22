// Offline and specific to the source already checked by tuckInFlight.
// Retain points/shafts, motion weights, wingtip spacing and all standing source assets.
import {BufferAttribute,BufferGeometry,Quaternion,Vector3} from '../../../flight-studio/lib/three.core.min.js'

function geometricNormals(positions,indices){
 const g=new BufferGeometry()
 g.setAttribute('position',new BufferAttribute(positions,3))
 g.setIndex(new BufferAttribute(indices,1))
 g.computeVertexNormals()
 return g.getAttribute('normal').array
}
export function roundSecondaryVanes(root){
 const p=root.listMeshes()[0]?.listPrimitives()[0],pos=p?.getAttribute('POSITION'),normal=p?.getAttribute('NORMAL')
 if(p?.getMaterial()?.getName()!=='Plumage_original_atlas'||pos?.getCount()!==7982||normal?.getCount()!==7982)throw Error('Unexpected wing surface. Inspect source feather tracts again.')
 const xyz=pos.getArray(),original=new Float32Array(xyz),idx=p.getIndices().getArray(),affected=new Set()
 // 15 secondaries and first 6 inner primaries/side. Each vane is 8 rows x 3:
 // its rooted front row and distal tip remain fixed; broaden the two outer barbs
 // of three distal rows. Fade towards the free digits instead of rounding a whole wing.
 const read=i=>new Vector3().fromArray(original,3*i)
 for(const first of [3505,6590])for(let feather=0;feather<21;feather++){
  const start=first+24*feather,tip=read(start+22),root=read(start+1),s=feather<15?1:1-(feather-15)/6
  if(Math.sign(tip.z)!==Math.sign(root.z)||tip.x>=root.x)throw Error('Unexpected remex orientation')
  // Transport all shading normals on each edited vane, not the cheeks, coverts or wing surface.
  for(let j=start;j<start+24;j++)affected.add(j)
  for(let r=4;r<=6;r++)for(const c of [0,2]){
   const i=start+3*r+c,e=read(i),centre=read(start+3*r+1),w=s*((r-3)/3)**2
   e.addScaledVector(tip.clone().sub(centre),.67*w).addScaledVector(read(i).sub(centre),.4*w).toArray(xyz,3*i)
  }
 }
 const old=geometricNormals(original,idx),cur=geometricNormals(xyz,idx),norm=normal.getArray(),a=new Vector3(),b=new Vector3(),n=new Vector3(),q=new Quaternion()
 for(const i of affected){
  a.fromArray(old,3*i);b.fromArray(cur,3*i);if(a.lengthSq()<.99||b.lengthSq()<.99)continue
  n.fromArray(norm,3*i).applyQuaternion(q.setFromUnitVectors(a,b)).normalize().toArray(norm,3*i)
 }
}
