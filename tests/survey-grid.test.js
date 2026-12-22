const test=require('node:test'),assert=require('node:assert/strict')
test('public DTM fan reuses its buffers, preserves its far triangles and has no seam',async()=>{
 const {PlaneGeometry}=await import('../experience/flight-studio/lib/three.core.min.js')
 const {remeshSurveyFan}=await import('../experience/web/survey-ground.mjs')
 const g=new PlaneGeometry(1,1,96,132)
 const uv=g.attributes.uv,xyz=g.attributes.position,idx=g.index
 const original=Array.from(idx.array)
 function snapshot(indices){
  const r=[];for(let i=0;i<indices.length;i+=3){
   const ids=indices.slice(i,i+3);if(Math.min(...ids.map(n=>uv.getY(n)))<Math.fround(26/132))continue
   r.push(...ids.map(n=>[uv.getX(n),uv.getY(n),xyz.getZ(n)].join(',')))
  }return r
 }
 const control=snapshot(original)
 const faces=remeshSurveyFan(g,true)
 assert.equal(faces.vertices,12887);assert.equal(faces.triangles,25280);assert.equal(g.drawRange.count,faces.triangles*3)
 assert.equal(g.attributes.uv,uv);assert.equal(g.attributes.position,xyz);assert.equal(g.index,idx)
 const active=Array.from(idx.array.slice(0,g.drawRange.count))
 assert.deepEqual(snapshot(active),control)
 const edges=new Map()
 function edge(a,b){if(a>b)[a,b]=[b,a];const key=a*15000+b;edges.set(key,(edges.get(key)||0)+1)}
 for(let i=0;i<active.length;i+=3){
  const [a,b,c]=active.slice(i,i+3);
  assert.ok(Math.max(a,b,c)<faces.vertices)
  const cross=(uv.getX(b)-uv.getX(a))*(uv.getY(c)-uv.getY(a))-(uv.getY(b)-uv.getY(a))*(uv.getX(c)-uv.getX(a))
  assert.ok(cross>0)
  edge(a,b);edge(b,c);edge(c,a)
 }
 for(const [n,count] of edges){const a=Math.floor(n/15000),b=n%15000;
  const exterior=[0,1].some(e=>uv.getX(a)===e&&uv.getX(b)===e||uv.getY(a)===e&&uv.getY(b)===e)
  assert.equal(count,exterior?1:2)
 }
 const restore=remeshSurveyFan(g,false)
 assert.equal(restore.triangles,25344);assert.equal(restore.vertices,12901);assert.equal(g.drawRange.count,original.length)
 // Full restoration is checked against the canonical PlaneGeometry itself, including
 // every ordered XY corner and the unused Z margin encoding, not against our own builder.
 const ref=new PlaneGeometry(1,1,96,132),v=ref.attributes.uv
 for(let j=0;j<original.length;j++){const n=idx.array[j],m=ref.index.array[j];assert.equal(uv.getX(n),v.getX(m));assert.equal(uv.getY(n),v.getY(m));assert.equal(xyz.getZ(n),0)}
})
