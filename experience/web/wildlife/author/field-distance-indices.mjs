// Standard glTF accessor indices referencing the *same* published vertex streams.
// The auxiliary meshes are never attached to the scene. Ordinary glTF viewers
// show the complete field bird. Players supporting proximity LOD read indices only.
export function fieldDistanceIndices(doc,simplifier){
 const source=doc.getRoot().listMeshes()[0];
 for(const [name,targets] of [['far',[460,270]],['mid',[720,800]]]){
  const aux=doc.createMesh('Field index bank '+name).setExtras({fieldRange:name,source:0});
  for(const [part,k] of [[0,0],[6,1]]){
   const base=source.listPrimitives()[part],p=base.getAttribute('POSITION'),xyz=new Float32Array(3*p.getCount()),v=[];
   for(let i=0;i<p.getCount();i++){p.getElement(i,v);xyz.set(v,3*i)}
   const [idx]=simplifier.simplify(Uint32Array.from(base.getIndices().getArray()),xyz,3,3*targets[k],name==='far'?.075:.026);
   if(!idx.length)throw Error('Empty field index range');
   const access=doc.createAccessor().setType('SCALAR').setArray(Uint16Array.from(idx)).setBuffer(p.getBuffer());
   const alt=doc.createPrimitive().setMaterial(base.getMaterial()).setIndices(access).setExtras({sourcePrimitive:part});
   for(const semantic of base.listSemantics())alt.setAttribute(semantic,base.getAttribute(semantic));
   aux.addPrimitive(alt);
  }
 }
}
