const test=require('node:test'),a=require('node:assert/strict');
async function fixture(){const {ravine,sceneHabitat}=await import('../experience/web/passage-ravine.mjs');const {acousticScene}=await import('../experience/web/passage-sound.js');const frame={x:.61,y:.88,z:Math.sin(-2.6),w:Math.cos(-2.6)};
const uv=(x,y)=>[frame.x+(x*frame.w+y*frame.z)/1120,frame.y+(-x*frame.z+y*frame.w)/1000];
const h=(x,y,geo='农田')=>sceneHabitat(frame,...uv(x,y),geo),r=(x,y)=>ravine(frame,...uv(x,y));
const p={visualClearanceM:6,weather:{source:'teaching-simulation',windEastMps:8,windNorthMps:1,gustMps:12}};
return {r,h,s:(local,label,enabled=true)=>acousticScene({...p,sceneHabitat:local},label,enabled)}}
test('illustrative bird position, not the geographic chart or the orbit eye, controls the channel and shore',async()=>{
 const {r,h,s}=await fixture(),wet=h(-.11,0),left=h(-.5,0),right=h(.45,0),edge=h(.007,0)
 a.ok(r(-.11,0).bank<-.11);a.equal(wet.geographic,'农田');a.equal(wet.label,'水面');a.equal(wet.water,1)
 a.equal(left.label,'森林');a.equal(right.label,'草地');a.equal(edge.label,'河岸');a.ok(edge.water>.4&&edge.water<.6)
 const sw=s(wet,wet.label);a.ok(sw.ripple>0);a.equal(sw.foliage,0);a.ok(s(left,left.label).foliage>s(right,right.label).foliage);a.equal(s(left,left.label).ripple,0)
 a.deepEqual(s(wet,wet.label,false),s(null,'农田',false))
})
test('channel fades into geographic acoustic cover continuously and is entirely absent outside 27 km',async()=>{
 const {h,r,s}=await fixture(),far=h(20.6,0,'水面'),raw=s(null,'水面');a.equal(far.label,'河谷过渡带');a.equal(far.blend,r(20.6,0).weight)
 a.ok(Math.abs(s(far,far.label).ripple-raw.ripple*(1-far.blend))<1e-8)
 a.equal(h(28,0),null);a.deepEqual(s(h(28,0),'水面'),raw)
 const a1=h(26.99,0,'森林'),x=s(a1,a1.label),y=s(null,'森林');a.ok(Math.abs(x.foliage-y.foliage)<.00001)
})
test('the full-width generated river excludes geographic meadow roots without deleting dry grass',async()=>{
 const {dryRavineRoots,sceneHabitat}=await import('../experience/web/passage-ravine.mjs'),yaw=-2.6,f={x:(26-15)/18,y:(59-51)/9,z:Math.sin(yaw),w:Math.cos(yaw)},g=new Uint8Array(512*512).fill(128),dry=dryRavineRoots(f,g)
 function uv(x,y){return [f.x+(x*f.w+y*f.z)/1120,f.y+(-x*f.z+y*f.w)/1000]}
 for(const [x,y,expected] of [[-.904003,-15.76,false],[-.3,-15.76,true],[.45,0,true],[-.11,0,false],[28,0,true]]){
  const [u,v]=uv(x,y);a.equal(dry(u,v),expected);a.equal(dry(u,v),expected)
  if(!expected)a.equal(sceneHabitat(f,u,v,'草地',g).label,'水面')
 }
})
