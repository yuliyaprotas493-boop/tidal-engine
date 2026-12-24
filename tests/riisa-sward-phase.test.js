import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const shader=readFileSync(new URL('../experience/web/passage-world.js',import.meta.url),'utf8');
test('both 2048m modulo boundaries preserve the measured-straw detail phase and lengths in both travel directions',()=>{
 const m=shader.match(/vec2 sweep=mat2\(([^)]*)\)\*\(m\/([0-9.]+)\)/);
 assert.ok(m,'check the actual low-frequency straw matrix and origin period');
 const [a,b,c,d]=m[1].split(',').map(Number),p=Number(m[2]);assert.equal(p,2048);
 for(const basis of [a,b,c,d])assert.ok(Number.isInteger(basis));
 const apply=([x,y])=>[(a*x+c*y)/p,(b*x+d*y)/p];
 const mod=(x,n)=>((x%n)+n)%n;
 const wrapped=(o,e)=>apply([mod(o[0],p)+e[0],mod(o[1],p)+e[1]]);
 const here=[.401,-.692],eps=.001;
 for(const axis of [0,1])for(const dir of [-1,1])for(const sign of [-1,1]){
  const old=[135.5,-302.75],next=[...old],e0=[...here],e1=[...here];
  old[axis]=sign*p-dir*eps;next[axis]=sign*p+dir*eps;
  e1[axis]-=2*dir*eps;
  const u0=wrapped(old,e0),u1=wrapped(next,e1);
  u0.forEach((v,k)=>assert.ok(Math.abs((u1[k]-v)-Math.round(u1[k]-v))<1e-9));
 }
 // Preserve the pre-fix projected spatial wavelengths; rounding must not
 // achieve continuity by eliminating or enlarging the grass structures.
 const previous=[.041,.093,-.069,.057];[a,b,c,d].forEach((x,i)=>assert.ok(Math.abs((x/p)/previous[i]-1)<.004));
 for(const [x,y] of [[1,0],[0,1],[.8,.6],[-.6,.8]]){
  const now=apply([x,y]),then=[previous[0]*x+previous[2]*y,previous[1]*x+previous[3]*y];
  assert.ok(Math.abs(Math.hypot(...then)/Math.hypot(...now)-1)<.004);
 }
});
