const test=require('node:test'),assert=require('node:assert/strict')
const woods=()=>import('../experience/web/passage-woodland.js')
test('woodland light stays on a fixed survey lattice and steps by 64 shadow texels',async()=>{
 const {woodSunGrid}=await woods(),u=(24.9864-15)/18,v=(58.48829-51)/9;
 const sx=1/(2001510*Math.cos(58.491*Math.PI/180)),a=woodSunGrid(u,v,sx),east=woodSunGrid(u+.003,v,sx),north=woodSunGrid(u,v+.001,sx);
 assert.equal(a[3],east[3]);assert.equal(a[2],north[2]);
 for(const [i,j,scale] of [[0,2,2001510*Math.cos(58.491*Math.PI/180)],[1,3,1000755]]){
  const b=i===0?east:north, delta=(b[j]-a[j])*scale*256/84;
  assert.ok(Math.abs(delta-(b[i]-a[i])*64)<1e-6)
 }
})
test('real roof shadows, unsurveyed sites, missing weather, night, and high flights do not request any foliage caster',async()=>{
 const {forestSun}=await woods(),u=(24.9864-15)/18,v=(58.48829-51)/9;
 const weather={source:'teaching-simulation',cloudBaseM:850,cloudCover:0,rainMmH:0};
 const T={Vector4:class{}},prior={},U={siteCast:{value:prior},siteCastPower:{value:0},eye:{value:30}};
 const sky={az:2,up:.7},canopy={active:true};let queries=0;
 const {STAND}=await import("../experience/web/stand-survey.mjs"),{cloudDirectRatio}=await import("../experience/web/passage-weather.mjs");
 const x=forestSun(T,U,{}, {around(){queries++;return[]}},()=>20,canopy,{},{region:STAND,direct:cloudDirectRatio});
 for(const [h,s,w] of [[6,sky,null],[6,sky,{}],[6,sky,{source:'teaching-simulation'}],[6,{az:3,up:-.5},weather],[70,sky,weather]])x.update(u,v,h,s,w,2);
 x.update(0,0,6,sky,weather,2);assert.equal(queries,0);
 U.siteCastPower.value=.8;x.update(u,v,6,sky,weather,2);U.siteCastPower.value=0;
 canopy.active=false;x.update(u,v,6,sky,weather,2);assert.equal(queries,0);
 canopy.active=true;x.update(u,v,6,sky,weather,2);x.release();x.update(u,v,6,sky,weather,2);
 assert.equal(queries,1);assert.equal(U.woodSunGain.value,0);assert.equal(U.siteCast.value,prior);
 x.dispose();assert.equal(U.siteCast.value,prior)
})
test('a mixed deployment never statically requires the new optional export',()=>{
 const text=require('node:fs').readFileSync(require('node:path').join(__dirname,'../experience/web/passage-world.js'),'utf8');
 assert.match(text,/import \* as woodlandOptics from '.\/passage-woodland.js'/);
 assert.match(text,/woodlandOptics\.forestSun\?\.\(/);
 assert.doesNotMatch(text,/import\s*\{[^}]*\bforestSun\b[^}]*\}\s*from ['"]\.\/passage-woodland.js/)
})
test('a restored device recomputes the same forest shadow lattice, without drawing or reacquiring assets during loss',async()=>{
 const {forestSun}=await woods(),{STAND}=await import('../experience/web/stand-survey.mjs');
 const u=(24.9864-15)/18,v=(58.48829-51)/9,T={Vector4:class{}},target=new EventTarget(),prior={};
 const U={siteCast:{value:prior},siteCastPower:{value:0},eye:{value:30}};
 const sun={az:2,up:.7},weather={source:'teaching-simulation',cloudBaseM:850,cloudCover:0,rainMmH:0};
 let queries=0;const x=forestSun(T,U,{}, {around(){queries++;return[]}},()=>20,{active:true},{domElement:target},{region:STAND,direct:()=>1});
 const frame=()=>{x.release();x.update(u,v,6,sun,weather,1)};
 frame();frame();assert.equal(queries,1);
 target.dispatchEvent(new Event('webglcontextlost'));frame();frame();assert.equal(queries,1);assert.equal(U.siteCast.value,prior);
 target.dispatchEvent(new Event('webglcontextrestored'));frame();frame();assert.equal(queries,2);
 x.dispose();assert.equal(U.woodSunGain.value,0);assert.equal(U.siteCast.value,prior)
})
