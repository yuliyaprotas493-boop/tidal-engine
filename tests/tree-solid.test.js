const {test,before}=require('node:test'),assert=require('node:assert/strict')
let firstTrunk,resolveTrunkMove,followArm,taperedContact,makeTreeSweep
before(async()=>{({firstTrunk,resolveTrunkMove,followArm,taperedContact}=await import('../experience/web/trunk-space.mjs'));({makeTreeSweep}=await import('../experience/web/forest-pilot.mjs'))})
const tree={id:'real-stand-3:stem-11',a:[0,0,0],b:[0,8,0],ra:.50,rb:.50},S=[tree]
test('crossing beyond both sides in one frame hits the first actual circumference',()=>{
 let h=firstTrunk([-10,4,0],[10,4,0],.25,S);assert.equal(h.id,tree.id);assert(Math.abs(h.t-9.25/20)<1e-8);assert.deepEqual(h.normal,[-1,0,0])})
test('above the tree and brushing outside the solid stem is free (leaves are not walls)',()=>{
 for(const [a,b] of [[[-5,10,0],[5,10,0]],[[-5,4,.9],[5,4,.9]],[[-5,4,.76],[5,4,.76]]])assert.equal(firstTrunk(a,b,.25,S),null)})
test('fast glancing contact slides and keeps distance; subsequent outward step never sticks',()=>{
 const a=[-2,3,.45],d=[2,3,.58],p=resolveTrunkMove(a,d,S,{publicFreeFlight:true})
 assert(p.contacts.length);assert(p.position[2]>.9);assert(!firstTrunk(p.position,p.position,.34,S))
 const away=[p.position[0],3,p.position[2]+1];assert.deepEqual(resolveTrunkMove(p.position,away,S,{publicFreeFlight:true}).position,away)})
test('standing inside and moving tangent recovers out of trunk, no division by zero',()=>{
 const r=resolveTrunkMove([0,2,0],[0,3,0],S,{publicFreeFlight:true});assert(r.contacts.length);assert(r.position[0]>.83);assert(Math.abs(r.position[1]-3)<.00001)})
test('historical/free-off ignores all collision overrides and does not overwrite input',()=>{
 const p=[-2,2,0],q=[2,2,0],r=resolveTrunkMove(p,q,S);assert.deepEqual(r.position,q);assert.notEqual(r.position,q);assert.deepEqual(p,[-2,2,0])})
test('spring arm snaps inward, exits gradually, never teleports the bird or changes its heading',()=>{
 const a=[-3,3,0],q=[3,3,0],r=followArm(a,q,6,.1,S)
 assert(r.length<2.4&&r.length>2);assert.equal(r.hit,tree.id);const out=followArm(a,q,r.length,.1,[])
 assert(out.length>r.length&&out.length<6);assert.deepEqual(a,[-3,3,0])})
test('taper and lean use actual ring axes and radii, not infinite upright cylinders',()=>{
 const s={id:1,a:[0,.15,0],b:[2,6,-1],ra:.45,rb:.10};
 assert(taperedContact([-3,4,-.65],[3,4,-.65],.18,s));assert(!taperedContact([-3,4,1.25],[3,4,1.25],.18,s));assert(!taperedContact([1.2,6.65,-1],[3,6.65,-1],.1,s))
})
test('E/up/north camera API converts north to -Z, uses actual height and ignores private replay',()=>{
 const floor=()=>89, bird={lat:59.1,lon:25.5,heightM:95}
 const sample={s:{u:.4,v:.5,H:12,R:3,g:88,sp:0,phase:0,id:'trunkN'},x:0,z:-2}
 const field={around:()=>[sample]},p={east:0,up:0,north:0},n={east:0,up:0,north:4},s={east:0,up:0,north:-4};
 let sweep=makeTreeSweep(bird,field,floor,false,true);assert(sweep(p,n,.19)<.51);assert.equal(sweep(p,s,.19),1);assert.equal(makeTreeSweep(bird,field,floor)(p,n,.19),1)
})

test('closed round cap selects the first approaching root, not the later exit',()=>{
 const cap={a:[0,0,0],b:[0,0,0],ra:.1,rb:.5,id:'cap'},r=.25
 const h=taperedContact([-2,0,0],[2,0,0],r,cap)
 assert.equal(h.t,.3125);assert.deepEqual(h.normal,[-1,0,0]);assert.equal(h.depth,0)
 assert.equal(taperedContact([-2,.75,0],[2,.75,0],r,cap),null)
 assert.equal(taperedContact([.75,0,0],[1,0,0],r,cap),null)
 assert.equal(taperedContact([.75,0,0],[0,0,0],r,cap).t,0)
})
