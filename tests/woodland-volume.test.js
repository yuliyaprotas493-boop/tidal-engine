const {test}=require('node:test')
const assert=require('node:assert/strict')
const {readFileSync}=require('node:fs')
const {resolve}=require('node:path')
const source=readFileSync(resolve(__dirname,'../experience/web/passage-woodland.js'),'utf8')
const site='data:text/javascript;base64,'+readFileSync(resolve(__dirname,'../experience/web/tree-sites.mjs')).toString('base64')
const woodlandModule=import('data:text/javascript;base64,'+Buffer.from(source.replace('./tree-sites.mjs',site)).toString('base64'))
class Attribute{
 constructor(a,n,normalized=false){this.array=a;this.itemSize=n;this.normalized=normalized}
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
const T={InstancedBufferAttribute:Attribute,Float32BufferAttribute:Attribute,Int8BufferAttribute:Attribute,InstancedBufferGeometry:Geometry}
test('林地近远分配逐株守恒，地面接触影仍保留全体，进入高空后无近切片',async()=>{
 const layers=[],{drawWoodland}=await woodlandModule
 const {positions,update}=drawWoodland(T,g=>layers.push(g),2000,false,{grain:new Uint8Array(512*512),meta:new Uint8Array(416*2*4),floor:()=>0,eye:()=>0,cover:()=>0})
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

test('林冠是无损 WebP，尺寸含紧裁标记行，且体积不超过替换前的 PNG',()=>{
 const a=readFileSync(resolve(__dirname,'../experience/web/woodland.webp'))
 assert.equal(a.toString('ascii',0,4),'RIFF')
 assert.equal(a.toString('ascii',8,16),'WEBPVP8L')
 assert.equal(a[20],0x2f)
 const size=a.readUInt32LE(21)
 assert.equal((size&0x3fff)+1,768);assert.equal(((size>>>14)&0x3fff)+1,834)
 assert.ok(a.length<=225118)
})


test('近树材质使用六个紧凑法线字节；三树种根尖收进斜切的土体', async()=>{
 const {drawWoodland}=await woodlandModule
 const {closeGeom:g}=drawWoodland(T,()=>{},20,false,{
   grain:new Uint8Array(512*512),meta:new Uint8Array(416*2*4),
   floor:()=>0,eye:()=>0,cover:()=>0
 })
 const a=g.attr,parts=a.partData.array,N=parts.length/4
 assert.ok(N<3000 && g.idx.length/3<2500)
 for(const [p,n] of [['position','nSpruce'],['pinePos','nPine'],['birchPos','nBirch']]){
   assert.equal(a[n].itemSize,2)
   assert.equal(a[n].normalized,true)
   assert.equal(a[n].array.length,2*N)
   assert.equal(a[p].array.length,3*N)
   assert.ok(a[n].array.every(v=>Number.isInteger(v)&&Math.abs(v)<=127))
   assert.ok(new Set(a[n].array).size>100)
   let tips=0,shoulders=0
   for(let i=0;i<N;i++)if(parts[4*i+2]===-2){
     const u=parts[i*4],y=a[p].array[i*3+1]
     if(u===1){
       tips++
       // Seed objects sit 0.37m below the real DEM, root starts 0.30m from
       // that origin. Ground tangent cancels in this relative-to-soil test.
       for(const radius of [.1,1,5])assert.ok(-.37+.30+y*radius<-.06)
     }
     if(u===0&&parts[i*4+1]===.5&&y>0)shoulders++
   }
   assert.equal(tips,21);assert.equal(shoulders,7)
 }
})
