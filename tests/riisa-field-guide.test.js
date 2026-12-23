const test=require('node:test'),assert=require('node:assert/strict');
const api=import('../experience/web/riisa-field-guide.mjs'), grass=()=>({publicManual:true,codeAt:()=>30,waterAt:()=>false,cellAt:()=>123,floorAt:()=>23.7,clearAt:()=>true});
test('radius is not evidence: real class, neighbours and water veto; no queries on private or outside',async()=>{
 const {RIISA_MARKS:p,riisaPlaceProof:proof}=await api;const [v,w,r]=p,s=grass();
 assert.equal(proof(s,v.lon,v.lat).id,'grass');assert.equal(proof(s,w.lon,w.lat),null);
 assert.equal(proof({...s,codeAt:()=>90},w.lon,w.lat).id,'mire');assert.equal(proof(s,r.lon,r.lat).role,'return');
 assert.equal(proof({...s,waterAt:()=>true},v.lon,v.lat),null);assert.equal(proof({...s,codeAt:a=>a>v.lon?90:30},v.lon,v.lat),null);
 const spy={...s,codeAt(){throw Error('unexpected read')}};
 assert.equal(proof({...spy,publicManual:false},v.lon,v.lat),null);assert.equal(proof(spy,0,0),null);
});
