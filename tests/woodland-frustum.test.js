const { test }=require('node:test')
const assert=require('node:assert/strict')
test('no projected canopy rim is lost by the conservative physical-tree frustum',async()=>{
const {treeFrustum,treeInView}=await import('../experience/web/tree-sites.mjs')
const T=await import('../experience/flight-studio/lib/three.module.min.js')
let seed=16773;function rand(){ seed=(Math.imul(1664525,seed)+1013904223)>>>0;return seed/4294967296;}
let reject=0,visible=0,scenes=0,bound=0;
const cam=new T.PerspectiveCamera(.66*180/Math.PI,1,.08,9e4);
const point=new T.Vector3();
for(let i=0;i<24;i++){
 const h=(rand()-.5)*6.27,p=(rand()-.5)*1.6,r=(rand()-.5)*1,aspect=.5+rand()*2.1,f=treeFrustum(h,p,r,aspect);
 cam.aspect=aspect;cam.rotation.set(p,-h,r,'YXZ');cam.updateProjectionMatrix();cam.updateMatrixWorld(true);
 for(let j=0;j<64;j++){
  const x=(rand()-.5)*60,y=(rand()-.5)*25,z=(rand()-.5)*60,R=.12+6*rand(),H=.2+12*rand();
  if(!treeInView(f,x,y,z,R,H))reject++;else continue;
  for(let m=0;m<36;m++)for(const dh of [-H,-H*.5,0,H*.5,H]){
   point.set(x+R*Math.cos(m*Math.PI/18),y+dh,z+R*Math.sin(m*Math.PI/18)).project(cam);
   assert.ok(!(Math.abs(point.x)<=1&&Math.abs(point.y)<=1&&point.z>-1&&point.z<1),'rejected actual projected vertex');bound++;
  }
 }
 scenes++;
}
assert.equal(treeInView(treeFrustum(NaN,0,0,1),0,0,-3,1,2),true);
assert.equal(scenes,24);assert.ok(reject>600);assert.ok(bound>100000);

})
