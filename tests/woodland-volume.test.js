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

test('中景只隐藏本帧确已送出的近树，且两半掩码仍拒绝屋顶/非林地',async()=>{
 const {drawWoodland}=await woodlandModule,{seedCell}=await import(site);
 const [i,j]=[17185,23302],[a,b]=seedCell(i,j),layers=[],grain=new Uint8Array(512*512),meta=new Uint8Array(416*2*4);
 // All eight stand seeds use 26 visible stems, from tiny to tall, in both mask halves.
 for(let seed=0;seed<8;seed++)for(let k=0;k<26;k++){
  const at=(416+2*(26*seed+k))*4;meta.set([125+(k%7),126+(k%5),84+(k%9)*13,0,30,128,70,0],at);
 }
 const banned=(1<<2)|(1<<21),dims={eye:9};
 const args={grain,meta,floor:()=>0,eye:()=>dims.eye,cover:(x,y)=>x===a&&y===b?10:0,footprints:()=>({mask:()=>banned})};
 const {positions,field,closeGeom,update}=drawWoodland(T,g=>layers.push(g),2000,false,args);
 const mid=layers.find(g=>g.attr.grove),sx=1/(2001.51*Math.cos((51+9*b)*Math.PI/180)),sy=1/1000.755;
 const expectedAtlas=(await import(site)).standSeed(a,b,grain).atlas;
 let sawPartial=false,sawAll=false,sawNone=false;
 for(const north of [22,29.45,29.30,29.15,29,28.85,28.7,28.5,26,33,90]){
  const u=a,v=b-north/1000755;positions.array.set([a,b]);
  const count=update(1,u,v,sx,sy,9,1,0,-.07,0,1.67,false,false);assert.equal(count,1);
  const low=mid.attr.grove.array[2]|0,tag=mid.attr.genome.array[0]|0,mask=(low&8191)|((tag>>>3)<<13);
  assert.equal(tag&7,expectedAtlas);assert.equal(mask&banned,banned);
  const trees=field.around(u,v,35);let reference=banned,physical=0;
  for(const {s,x,z} of trees){
   if(Math.hypot(x,z,s.g+.52*s.H-dims.eye)>29)continue;
   reference|=1<<s.k;physical++;
  }
  assert.equal(closeGeom.instanceCount,physical);assert.equal(mask,reference);
  sawPartial||=physical>0&&physical<24;sawAll||=physical===24;sawNone||=physical===0;
 }
 assert.ok(sawPartial&&sawAll&&sawNone,'mixed boundary, fully near, fully middle');
 // No second eye-distance veto after the CPU selected a middle instance.
 assert.doesNotMatch(source,/if\(length\(ctr\)<=29\./);
});
