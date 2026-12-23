import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const root=process.env.MEADOW_JS?process.env.MEADOW_JS:new URL('../experience/web/passage-land.js',import.meta.url);
const lib=await import('data:text/javascript;base64,'+Buffer.from(await readFile(root)).toString('base64')),sample=lib.meadowGrass;
const uv=(x,y)=>[(x/12000-.8)/2.4,(2.6-y/12000)/1.8];
test('native Hala and public route crop centre classes, true holes and source boundaries',()=>{
 // Independently counted in the original 2021 N48E018 COG.
 for(const [x,y,w,h,expected] of [[24044,21028,64,48,880],[25198,21375,80,80,1208]]){
  let ok=0;
  for(let j=0;j<h;j++)for(let i=0;i<w;i++){
   const p=uv(x+i+.5,y+j+.5),r=sample(...p,15<<12);
   if(r)ok++;assert.equal(sample(...p,(15<<12)|0x10),false);
   assert.equal(sample(...p,(15<<12)|0xf00),false);assert.equal(sample(...p,(15<<12)|0xf),false);
   assert.equal(sample(...p,15<<12),r);
  }
  assert.equal(ok,expected);
  for(const [dx,dy] of [[-.001,4],[5,-.001],[w+.001,0],[0,h+.001]])assert.equal(sample(...uv(x+dx,y+dy),0),null);
 }
});
test('exact full-density cap cannot discard a root approved by the grass vertex shader',()=>{
 for(let raw=0;raw<256;raw++){
  let v=Math.min(1,Math.max(0,(raw/255-.195)/(.76-.195)));const mound=v*v*(3-2*v),cap=Math.min(255,Math.ceil(255*(.37+.63*mound))+3);
  for(let byte=0;byte<256;byte+=2)for(const resolved of [0,.3,.7,1]){
   let glMax=.12+.56*mound+resolved*((.37+.63*mound)-(.12+.56*mound));
   if(byte/255<=glMax)assert.ok(byte<=cap);
  }
 }
});
