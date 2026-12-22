import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// Run the actual optional species calls. The older independently cached modules
// still implement the goose, but have neither the raptor predicate nor its draw.
const src=readFileSync(new URL('../experience/web/passage-world.js',import.meta.url),'utf8');
const pick=src.match(/,hunter=(marshTest[^\n]+)\n/)[1];
const draw=src.match(/hunterCount=(marshFlock\.drawRaptor[^\n]+)\n/)[1];
const hide=src.match(/marshFlock\.draw\(null\);(marshFlock\.drawRaptor[^}]+)/)[1];
const select=new Function('marshTest','p','up','weather','agl','study','return '+pick);
const paint=new Function('marshFlock','hunter','chase','groundAt','subjectHeight','heading','p','dt','return '+draw);
const clear=new Function('marshFlock',hide);
test('old cached wildlife modules preserve the flock without a raptor or a throw',()=>{
 for(const detect of [false,true]) for(const render of [false,true]){
  let painted=0,hidden=0;const oldOrNew=detect?{riisaRaptor:()=>({yes:1})}:{};
  const graphic=render?{drawRaptor(q){if(q){++painted;return 1}++hidden;return 0}}:{};
  const q=select(oldOrNew,{lat:58,lon:24,ms:0},1,{},30,{sample:()=>30});
  assert.equal(paint(graphic,q,0,()=>0,30,0,{},.1),Number(detect&&render));
  assert.equal(painted,Number(detect&&render));
  const wasHidden=hidden;clear(graphic);assert.equal(hidden-wasHidden,Number(render));
 }
});
