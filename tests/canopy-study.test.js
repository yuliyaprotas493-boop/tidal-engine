const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto')
const dir=path.join(__dirname,'../experience/web'),next=()=>new Promise(r=>setImmediate(r))
test('2023 林冠来源：已知零与未知互斥，群落网格基于相同根位置',async()=>{
 const {STAND,canopyMetres,standCell}=await import('../experience/web/stand-survey.mjs'),{seedCell}=await import('../experience/web/tree-sites.mjs')
 const a=fs.readFileSync(path.join(dir,'riisa-canopy-2023.bin'));assert.equal(crypto.createHash('sha256').update(a).digest('hex'),STAND.sha256)
 const known=a.filter(x=>x>1);assert.equal(known.length,3864);assert.equal(a.filter(x=>x===0).length,845);assert.equal(a.filter(x=>x===1).length,611)
 for(let y=0;y<STAND.height;y++)for(let x=0;x<STAND.width;x++){assert.equal(standCell(...seedCell(STAND.i0+x,STAND.j0+y)),y*STAND.width+x)}
 assert.equal(canopyMetres(0,31),31);assert.equal(canopyMetres(1,31),0);assert.equal(canopyMetres(65,31),16)
})
test('林冠只在演示近区解析，暂停后一次采用，离开释放，私有与未知保留原模型',async()=>{
 const {standSurvey}=await import('../experience/web/stand-survey.mjs');let calls=0,staged=0
 const arr=Uint8Array.from(fs.readFileSync(path.join(dir,'riisa-canopy-2023.bin'))),loader=async()=>{calls++;return arr}
 const priv=standSurvey(false,()=>staged++,loader),live=standSurvey(true,()=>staged++,loader)
 priv.update(24.98,58.49,7,.1);live.update(2,40,8,.1);await next();assert.equal(calls,0)
 live.update(24.98,58.49,7,0,true);await next();assert.equal(calls,1);assert.equal(staged,1);assert.equal(live.active,false)
 live.update(24.98,58.49,7,0,true);assert.equal(live.revision,1);assert.equal(live.active,true)
 live.update(5,33,7,0,true);assert.equal(live.active,false);assert.equal(live.code(.2,.2),0);assert.equal(live.revision,2);priv.dispose();live.dispose()
})
test('Changing an overstory height never moves roots or invents a measured crown radius; all-empty and no-data remain distinct',async()=>{
 const {calcStems}=await import('../experience/web/tree-sites.mjs')
 const meta=new Uint8Array(3328).fill(127),grain=new Uint8Array(512*512).fill(128),settings={meta,grain,floor:()=>17}
 const sample=c=>calcStems(.55,.83,{...settings,canopy:c==null?null:{code:()=>c}})
 const base=sample(null),untrusted=sample(0),taller=sample(240),lower=sample(24)
 assert.deepEqual(untrusted,base);assert.deepEqual(sample(1),[]);assert.equal(taller.length,26)
 for(let i=0;i<26;i++){for(const s of [taller[i],lower[i]])assert.deepEqual([s.u,s.v,s.g,s.sp,s.id],[base[i].u,base[i].v,base[i].g,base[i].sp,base[i].id])
  assert.equal(taller[i].R,base[i].R);assert(lower[i].R<base[i].R);assert(Math.abs(taller[i].H-59.75*127/255)<.0001)}
})
