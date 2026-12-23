const {test}=require('node:test'),assert=require('node:assert/strict');
test('neighbour horizon axes follow the grove, not the independently rotated silhouette of each tree',async()=>{
 const T=await import('../experience/flight-studio/lib/three.module.min.js');
 const {calcStems,standSeed,seedCell}=await import('../experience/web/tree-sites.mjs');
 const {drawWoodland}=await import('../experience/web/passage-woodland.js');
 const grain=new Uint8Array(512*512),meta=new Uint8Array(416*2*4),[u,v]=seedCell(17183,23308),seed=standSeed(u,v,grain),floor=()=>12;
 for(let i=0;i<26;i++){let a=(416+2*(26*seed.atlas+i))*4;meta.set([128,128,210,0,51,0,(i*11)&255,0],a);meta.set([212,45,47,199],(150+26*seed.atlas+i)*4)}
 const calc={grain,meta,floor},stems=calcStems(u,v,calc);assert.equal(stems.length,26);assert.ok(new Set(stems.map(s=>s.phase)).size>20);
 for(const s of stems)assert.equal(s.standAngle,seed.angle);
 const canopy={active:true,code:()=>63};
 for(const publicModel of [true,false]){
  const trees=drawWoodland(T,(g,vertex,fragment)=>new T.Mesh(g,new T.ShaderMaterial({vertexShader:vertex,fragmentShader:fragment})),16,false,{...calc,cover:(a,b)=>(a===u&&b===v?10:0),eye:()=>17,canopy:publicModel?canopy:null});
  const g=trees.closeGeom;trees.positions.array.set([u,v]);trees.update(1,u,v,.001,.001,6,1,0,0,0,1);
  const n=g.instanceCount;assert.ok(n>0);
  const basis=g.getAttribute('groundTangent'),arc=g.getAttribute('stemArc');
  assert.equal(basis.itemSize,publicModel?4:2);assert.equal(arc.normalized,publicModel);
  for(let i=0;i<n;i++){if(publicModel){assert.ok(Math.abs(basis.getZ(i)-Math.cos(seed.angle))<1e-6);assert.ok(Math.abs(basis.getW(i)-Math.sin(seed.angle))<1e-6)}
   for(const [k,f] of [[212,'getX'],[45,'getY'],[47,'getZ'],[199,'getW']])assert.ok(Math.abs(arc[f](i)-k/255)<1e-6)}
 }
});
