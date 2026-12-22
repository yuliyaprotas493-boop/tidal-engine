// Reversible artwork for the pale autumn visitor only. This is not an individual plumage record.
export function fieldForm(doc,srcHash,T){
 if(srcHash!=='a51a97e69cf11c66b58984d735a63f8980f9612c246c13d166fa3cf72076caba')throw Error('Review original field rig and axis/colour assignments before deriving a new version');
 const root=doc.getRoot(),smooth=(a,b,x)=>{let t=Math.max(0,Math.min(1,(x-a)/(b-a)));return t*t*(3-2*t)};
 for(const mesh of root.listMeshes())for(const p of mesh.listPrimitives()){
  const body=mesh.getName().includes('BodyNeckHead');const remiges=mesh.getName().includes('Feather')&&p.getMaterial().getName().startsWith('Feather ');if(!body&&!remiges)continue;
  const pos=p.getAttribute('POSITION'),normal=p.getAttribute('NORMAL'),color=p.getAttribute('COLOR_0'),P=[],N=[],C=[];
  // Local +Z is billward. A dark belly on the light teaching morph stops before the upper breast and pale rump.
  // The outer edge follows the curved belly, not a flat stripe projected through the back.
  for(let i=0;i<pos.getCount();i++){
   pos.getElement(i,P);normal.getElement(i,N);color.getElement(i,C);
   const [x,y,z]=P,side=Math.abs(x)/.094;
   if(remiges){
    // Underside of the already curved carpal surface; leave the dorsal coverts and outer digits intact.
    const wrist=Math.exp(-(((Math.abs(x)-.421)/.066)**2+((z-.066+.19*(Math.abs(x)-.421))/.046)**2)*1.32);
    const ventral=smooth(.12,.72,-N[1]);const mark=smooth(.18,.87,wrist)*ventral;
    for(let j=0;j<3;j++)C[j]=C[j]*(1-mark)+[.060,.042,.032][j]*mark;
    // Existing tail rectrices are one physical sheet. The artist's light morph uses a pale
    // base and a dark distal fan band, wrapped around the fan rather than sliced along Z.
    if(Math.abs(x)<.071&&z<-.17&&y>.292&&y<.345){
     const fan=Math.hypot(x,z+.14),rib=.89+.11*Math.cos(275*x+48*z)**2,
      terminal=smooth(.185,.204,fan),base=smooth(.045,.092,fan);
     for(let j=0;j<3;j++){
      const pigment=([.72,.695,.64][j]*(1-terminal)+[.065,.056,.05][j]*terminal)*rib;
      C[j]=C[j]*(1-base*.87)+pigment*base*.87;
     }
    }
    color.setElement(i,C);continue;
   }
   const rim=.021*Math.sin(104*x+1.65*Math.sin(45*z))+.007*Math.sin(138*z+36*x);
   const mask=smooth(-.211,-.147,z+rim)*(1-smooth(-.040,.085,z+rim+.058*side*side))
      *(1-smooth(.283,.365,y+.008*side))*(1-smooth(.51,.90,N[1]));
   const feather=.73+.27*Math.cos(124*x+3*Math.sin(37*z))**2;
   for(let j=0;j<3;j++)C[j]=C[j]*(1-mask)+[.079,.055,.040][j]*feather*mask;
   color.setElement(i,C);
  }
 }
 const {Quaternion,Vector3}=T,axis=new Vector3(1,0,0),rot=angle=>new Quaternion().setFromAxisAngle(axis,angle*Math.PI/180);
 for(const clip of root.listAnimations()){
  const tracks=new Map(clip.listChannels().filter(c=>c.getTargetPath()==='rotation').map(c=>[c.getTargetNode(),c.getSampler()]));
  const old=new Map([...tracks].map(([n,s])=>[n,{t:s.getInput().getArray(),q:s.getOutput().getArray().slice()}]));
  function raw(n,t){const r=old.get(n);if(!r)return new Quaternion().fromArray(n.getRotation());
   let i=0;while(i+1<r.t.length&&r.t[i+1]<=t)i++;
   let a=new Quaternion().fromArray(r.q,4*i);if(i+1===r.t.length)return a;
   return a.slerp(new Quaternion().fromArray(r.q,4*(i+1)),Math.max(0,Math.min(1,(t-r.t[i])/(r.t[i+1]-r.t[i]))));}
  function frame(n,t){const q=raw(n,t),parent=n.getParentNode();return parent?frame(parent,t).multiply(q):q}
  const h=clip.getName()==='Hover';
  const delta=n=>{const name=n?.getName()||'';if(name==='head'&&h)return 13;
   if(!name.startsWith('leg.'))return 0;
   return (h?{femur:32,tibia:29,tarsus:47,digits:49}:{femur:55,tibia:48,tarsus:74,digits:78})[name.split('.')[2]]||0};
  for(const [n,s] of tracks){
   const parent=n.getParentNode(),diff=delta(n)-delta(parent);if(!diff)continue;
   const r=old.get(n),out=new Float32Array(r.q.length);let prev=null;
   for(let i=0;i<r.t.length;i++){
    const pq=frame(parent,r.t[i]),v=pq.clone().invert().multiply(rot(diff)).multiply(pq).multiply(raw(n,r.t[i])).normalize();
    if(prev&&v.dot(prev)<0)v.set(-v.x,-v.y,-v.z,-v.w);v.toArray(out,4*i);prev=v;
   }
   s.setOutput(s.getOutput().clone().setArray(out));
  }
 }
}
