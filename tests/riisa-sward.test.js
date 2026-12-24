import {test} from 'node:test';
import assert from 'node:assert/strict';
import * as T from '../experience/flight-studio/lib/three.module.min.js';
import {understory,packGrassOptics} from '../experience/web/passage-land.js';
function sample(){
 const made=[],u={grainMap:{value:null},origin:{value:new T.Vector2(.555,.833)},heading:{value:new T.Vector2(.7,.7)},scaleUV:{value:new T.Vector2(.00098,.001)},eyeAGL:{value:7}};
 let native=0,rev=0;
 const update=understory(T,(g,v,f,order)=>{const m=new T.Mesh(g,new T.ShaderMaterial({vertexShader:v,fragmentShader:f}));m.renderOrder=order;made.push(m);return m},u,false,()=>native,()=>rev);
 return {made,step(n){rev++;native=n;update(.016,{windEastMps:3,windNorthMps:-2,monthUTC:10})}};
}
test('native grass replaces existing dry triangles, without adding draws or shifting/culling original roots',()=>{
 const s=sample();s.step(1);const g=s.made[0].geometry,n=g.instanceCount;assert.ok(n>300);
 const coords0=g.attributes.plot.array.slice(0,n*2);
 s.step(30);assert.equal(g.instanceCount,n);assert.equal(s.made.length,1);
 const coords=g.attributes.plot.array;
 for(let i=0;i<n*2;i+=2){assert.equal(coords[i],coords0[i]+.25);assert.equal(coords[i+1],coords0[i+1])}
 s.step(90);assert.equal(g.instanceCount,0);assert.equal(s.made.length,2);assert.ok(s.made[1].geometry.instanceCount>0);
 s.step(0);assert.equal(g.instanceCount,0);assert.equal(s.made[1].visible,false);
});
test('short turf has five continuous bent sheaves and one fallen wisp in the original triangle budget',()=>{
 const s=sample();s.step(30);const g=s.made[0].geometry,p=g.attributes.swardBlade;
 assert.equal(p.count,48);assert.equal(p.count,g.attributes.position.count);
 for(let k=0;k<5;k++){const i=k*9;assert.ok(p.getY(i)<0&&p.getY(i+1)<0);assert.ok(p.getY(i+2)>.055);assert.ok(p.getY(i+8)<.36);assert.ok(p.getY(i+8)>0);assert.ok(p.getY(i+2)<.30);
  for(const [a,b] of [[1,3],[2,5],[2,6],[4,7]])for(const f of ['getX','getY','getZ','getW'])assert.equal(p[f](i+a),p[f](i+b));
 }
 assert.ok(p.getY(47)<.06);
});

test('the optional grass microstructure preserves every field/crown byte and repeats at its stated size',()=>{
 const rg=Uint8Array.from({length:2*512*512},(_,i)=>(i*91+57)&255);
 const rgba=Uint8ClampedArray.from({length:4*256*256},(_,i)=>(i*11+23)&255);
 const a=packGrassOptics(rg,rgba,256);
 for(let j=0;j<512;j++)for(let k=0;k<512;k++){
  const i=j*512+k,o=4*i;
  assert.equal(a[o],rg[2*i]);assert.equal(a[o+1],rg[2*i+1]);assert.equal(a[o+2],rgba[4*((j&255)*256+(k&255))]);assert.equal(a[o+3],255);
 }
 assert.throws(()=>packGrassOptics(rg,rgba,512));assert.throws(()=>packGrassOptics(rg.subarray(1),rgba,256));
});
