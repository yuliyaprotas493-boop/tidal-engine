const {test}=require('node:test'),assert=require('node:assert/strict');
const tree=import('../experience/web/tree-sites.mjs'),trunk=import('../experience/web/trunk-space.mjs');
const rng=(()=>{let s=16403;return ()=>((s=(Math.imul(s,1664525)+1013904223)>>>0)/4294967296)})();
const rand=(a,b)=>a+(b-a)*rng();
function stand(){return Array.from({length:63},(_,i)=>({s:{id:'stem-'+i,sp:i%3,H:rand(3,34),R:rand(.15,8),g:rand(-12,52),phase:rand(-6,12)},x:rand(-48,48),z:rand(-48,48)}))}
const flatten=(trees,segments)=>trees.flatMap(m=>segments(m.s,m.x,m.z));
const grouped=(first)=>(a,b,r,g)=>first(a,b,r,g.candidates?.(a,b,r)??g);
test('lazy whole-stem sweep equals ordered ring/fork sweep at real-contact, tangent, overlap and empty queries',async()=>{
 const {trunkCandidates,trunkSegments}=await tree,{firstTrunk,resolveTrunkMove}=await trunk,sites=stand();
 // Exact co-located instances exercise original contact ordering and ties.
 sites.splice(0,2,{s:{id:'first',sp:2,H:16,R:4,g:0,phase:.27},x:0,z:0},{s:{id:'second',sp:2,H:16,R:4,g:0,phase:.27},x:0,z:0});
 const flat=flatten(sites,trunkSegments),group=trunkCandidates(sites);
 assert.deepEqual(Array.from(trunkCandidates(sites)),flat,'cached old collision imports still see the complete ordered segment stream');
 assert.equal(flat.some(q=>q.part?.startsWith('birch-leader')),true);
 let hits=0,misses=0;
 for(let i=0;i<2400;i++){
  let a=[rand(-60,60),rand(-16,75),rand(-60,60)],b=[a[0]+rand(-30,30),a[1]+rand(-8,8),a[2]+rand(-30,30)],r=[0,.16,.22,.34,.44,1.02,2.5][i%7];
  if(i%5===0){const q=flat[i%flat.length],t=rand(0,1),c=q.a.map((v,k)=>v+(q.b[k]-v)*t);a=[c[0]-r-q.ra-.07,c[1],c[2]];b=i%10===0?a:[c[0]+r+q.rb+.07,c[1],c[2]]}
  const p=firstTrunk(a,b,r,flat),q=grouped(firstTrunk)(a,b,r,group);assert.deepEqual(q,p);if(p)hits++;else misses++;
  if(i%4===0){const opts={publicFreeFlight:true,radius:r,sweep:grouped(firstTrunk)};assert.deepEqual(resolveTrunkMove(a,b,group,opts),resolveTrunkMove(a,b,flat,opts))}
 }
 assert.ok(hits>120&&misses>120,`meaningful cases, ${hits} hits ${misses} misses`);
 for(const r of [0,.34]){const a=[0,6,0],b=[9,6,0];assert.deepEqual(resolveTrunkMove(a,b,group,{radius:r}),resolveTrunkMove(a,b,flat,{radius:r}))}
 assert.equal(grouped(firstTrunk)([1,0,1],[1,0,1],0,trunkCandidates([])),null)
});
test('all original tapered fork segments remain candidates around extreme finite bounds and across offsets',async()=>{
 const {trunkCandidates,trunkSegments}=await tree,{firstTrunk}=await trunk;
 for(const shift of [0,1e12,-1e12])for(const sp of [0,1,2]){
  const sites=[{s:{id:sp,sp,H:24,R:6,g:100,phase:1.48},x:shift,z:-shift}],flat=flatten(sites,trunkSegments),group=trunkCandidates(sites);
  for(const seg of flat){for(const t of [0,.5,1]){const c=seg.a.map((x,k)=>x+(seg.b[k]-x)*t),path=[c[0]+.8,c[1],c[2]];assert.deepEqual(grouped(firstTrunk)(c,path,.22,group),firstTrunk(c,path,.22,flat));assert.deepEqual(grouped(firstTrunk)(path,c,.22,group),firstTrunk(path,c,.22,flat))}}
 }
});

test('a revised survey stem with the same id has its own solid and shifted height/orientation',async()=>{
 const {trunkCandidates,trunkSegments}=await tree,{firstTrunk}=await trunk,query=grouped(firstTrunk);
 const old={id:'same-root',H:12,R:3,g:0,sp:2,phase:.28},fresh={...old,g:30,H:18,phase:1.4};
 const oldSites=[{s:old,x:1,z:-2}],newSites=[{s:fresh,x:1,z:-2}],a=[-4,4,-2],b=[6,4,-2];
 const prev=trunkCandidates(oldSites),next=trunkCandidates(newSites);
 assert.ok(query(a,b,.22,prev));assert.equal(query(a,b,.22,next),null);
 for(const y of [34,36,41,45]){const p=[-4,y,-2],q=[6,y,-2];assert.deepEqual(query(p,q,.22,next),firstTrunk(p,q,.22,flatten(newSites,trunkSegments)))}
 assert.ok(query(a,b,.22,prev),'new published shape does not mutate prior snapshot');
});
