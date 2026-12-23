// Absolute LOCAL joint rotations for the existing 62-joint white-fronted goose. No extra model, clip, network or GPU work in ordinary flight.
// Feet extend during the flare. Folded forearm returns the wrist toward the shoulder; the hand and primaries lie back over the tail.
const pose=[["thigh.L","feet",0.0116392,-0.6137771,0.7589819,-0.2169993],["tarsus.L","feet",-0.3371855,0.0960862,-0.0492737,0.9352248],["ankle.L","feet",-0.4813063,0.1041864,0.0373494,0.8695369],["digits.L","feet",-1.5e-06,0.9971284,0.075729,1.5e-05],["thigh.R","feet",-0.0116388,-0.6137773,0.7589818,0.216999],["tarsus.R","feet",-0.3371854,-0.0960864,0.0492741,0.9352248],["ankle.R","feet",-0.4813071,-0.1041919,-0.0373457,0.869536],["digits.R","feet",2.2e-06,0.9971284,0.0757296,-2.09e-05],["neck","fold",0.4487643,0.0,0.0,0.8936502],["neck_upper","fold",0.1135834,-0.0,0.0,0.9935285],["head","fold",-0.4524041,0.0,-0.0,0.891813]]
// The flight mesh has a continuous inner wing web. A rigid elbow rotation alone
// leaves it hanging down like a board. Model the sliding feather fan on the curved flank,
// using the tangent at each ORIGINAL bind joint. Computed once on demand; no vertex buffers.
function foldedMatrix(bind,name){
 const m=bind.elements,side=m[12]>=0?1:-1;let x=m[12],y=m[13],z=m[14];
 if(name.startsWith('upperwing')){x+=side*.073;z+=.018}
 if(name.startsWith('forewing')){x+=side*.043;z+=.015}
 const t=(Math.abs(x)-.055)/.69,c=(z+.056)/.28,h=y-(.095-.040*t),P=Math.PI
 const X=side*(.094+.036*Math.sin(.96*P*t)-.031*t*t+.022*Math.sin(P*c-.23)-.54*h)
 const Y=.106+.022*Math.sin(P*t)-.038*t*t-.085*c+.30*h
 const Z=-.064+.319*t+.145*c-.009*c*c
 const a=(.036*.96*P*Math.cos(.96*P*t)-.062*t-.54*.040)/.69,b=side*(-.54),d=side*.022*P*Math.cos(P*c-.23)/.28
 const e=side*(.022*P*Math.cos(P*t)-.076*t+.30*.040)/.69,f=.30,g=-.085/.28
 const k=side*.319/.69,l=(.145-.018*c)/.28
 return bind.clone().set(a,b,d,X-a*x-b*y-d*z,e,f,g,Y-e*x-f*y-g*z,k,0,l,Z-k*x-l*z,0,0,0,1).multiply(bind)
}
export function bindGroundPose(body){
 const find=n=>body.getObjectByName(n)||body.getObjectByName(n.replaceAll('.',''))
 const rows=[];for(const [n,k,...q] of pose){const joint=find(n);if(joint?.isBone)rows.push([joint,k,joint.quaternion.clone().fromArray(q),joint.quaternion.clone()])}
 const wings=[];let skin
 body.traverse(o=>{if(!skin&&o.isSkinnedMesh)skin=o.skeleton})
 for(let i=0;i<(skin?.bones.length||0);i++){
  const j=skin.bones[i],name=j.name
  if(!/^(upperwing|forewing|hand|remex|alula)/.test(name))continue
  let d=0;for(let b=j;b;b=b.parent)d++
  const bind=skin.boneInverses[i].clone().invert()
  wings.push({j,d,base:j.matrix.clone(),target:foldedMatrix(bind,name),want:j.matrix.clone()})
 }
 wings.sort((a,b)=>a.d-b.d)
 return {rows,wings,body,tmp:body.matrix.clone()}
}
export function restoreGroundPose(r){
 if(!r?.touched)return
 for(const [j,,,old] of r.rows)j.quaternion.copy(old)
 for(const o of r.wings)o.j.matrixAutoUpdate=true
 r.touched=false
}
export function applyGroundPose(r,s){
 if(!r)return
 for(const o of r.wings)o.j.matrixAutoUpdate=true
 if(!s)return
 r.touched=true
 for(const [j,k,q,old] of r.rows){old.copy(j.quaternion);const w=Math.max(0,Math.min(1,s[k]||0));if(w)j.quaternion.slerp(q,w)}
 const w=Math.max(0,Math.min(1,s.fold||0));if(!w)return
 // Fold the original flight fan onto the flank; local quaternion-only rotation
 // would leave the continuous flight web hanging vertically between the elbow and wrist.
 // Each of the existing joint palettes still produces the skinning. No second mesh or texture.
 r.body.updateWorldMatrix(true,true)
 for(const o of r.wings){
  o.base.copy(o.j.matrixWorld)
  o.want.multiplyMatrices(r.body.matrixWorld,o.target)
  const b=o.base.elements,a=o.want.elements
  for(let i=0;i<16;i++)a[i]=b[i]+(a[i]-b[i])*w
 }
 for(const o of r.wings){o.j.matrixAutoUpdate=false;o.j.matrix.multiplyMatrices(r.tmp.copy(o.j.parent.matrixWorld).invert(),o.want);o.j.matrixWorld.copy(o.want);o.j.matrixWorldNeedsUpdate=true}
}
