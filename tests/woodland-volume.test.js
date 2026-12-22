const {test}=require('node:test')
const assert=require('node:assert/strict')
const {readFileSync}=require('node:fs')
const {resolve}=require('node:path')
const woodlandModule=import('data:text/javascript;base64,'+readFileSync(resolve(__dirname,'../experience/web/passage-woodland.js')).toString('base64'))
class Attribute{
 constructor(a,n){this.array=a;this.itemSize=n}
 setUsage(){}
 setXYZW(i,...v){this.array.set(v,4*i)}
 clearUpdateRanges(){}
 addUpdateRange(i,n){this.range=[i,n]}
}
class Geometry{
 constructor(){this.attr={}}
 setAttribute(k,a){this.attr[k]=a}
 setIndex(idx){this.idx=idx}
}
const T={InstancedBufferAttribute:Attribute,Float32BufferAttribute:Attribute,InstancedBufferGeometry:Geometry}
test('林地近远分配逐株守恒，地面接触影仍保留全体，进入高空后无近切片',async()=>{
 const layers=[],{drawWoodland}=await woodlandModule
 const {positions,update}=drawWoodland(T,g=>layers.push(g),2000)
 const far=layers.find(g=>g.attr.cell),near=layers.find(g=>g.attr.grove)
 const src=new Float32Array(800*2)
 for(let i=0;i<800;i++){src[i*2]=.5+((i%29)-14)*.00002;src[i*2+1]=.5+(Math.floor(i/29)-14)*.000021}
 const keys=(a,n,stride)=>Array.from({length:n},(_,i)=>a[stride*i]+'/'+a[stride*i+1])
 const expected=keys(src,800,2).sort()
 for(const h of [700,100,78,112,750]){
  positions.array.set(src)
  const used=update(800,.5,.5,.0008,.001,h,.9)
  assert.equal(used+far.instanceCount,800)
  assert.deepEqual(keys(positions.array,800,2).sort(),expected)
  assert.deepEqual([...keys(far.attr.cell.array,far.instanceCount,2),...keys(near.attr.grove.array,used,4)].sort(),expected)
  assert.ok(h>=700?used===0:used>0&&used<=320)
  if(used)assert.equal(near.attr.grove.range[1],used*4)
 }
 assert.equal(update(0,.5,.5,.001,.001,78,1),0)
 assert.equal(far.instanceCount+near.instanceCount,0)
})
