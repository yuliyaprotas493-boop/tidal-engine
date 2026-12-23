import test from 'node:test'
import assert from 'node:assert/strict'
import {walkGeometry,riisaWalk,lon0,lat0} from '../experience/web/riisa-boardwalk.mjs'
class A{constructor(array){this.array=array}}
class G{constructor(){this.attributes={}}setAttribute(k,v){this.attributes[k]=v}setIndex(i){this.indices=i}dispose(){}}
const T={BufferGeometry:G,Float32BufferAttribute:A}
test('official entrance carries 1.2 m of geometric timber across the first mapped centreline; no terrain elevation is invented when missing',()=>{
 let hits=0;const {g,count}=walkGeometry(T,()=>{hits++;return 25},0,0,true)
 assert.ok(count>70&&hits===count*2);const [x0,y0,z0,x1,y1,z1]=g.attributes.position.array
 assert.ok(Math.abs(Math.hypot(x1-x0,z1-z0)-1.2)<1e-5)
 assert.equal(y0,25.04);assert.equal(y1,25.04)
 assert.equal(walkGeometry(T,()=>NaN,0,0,true).count,0)
 assert.equal(walkGeometry(T,()=>25,0,-900,true).count,0)
})
test('no objects for out-of-range, historical/unknown weather, camera high, or absent terrain',()=>{
 const w=riisaWalk(T,()=>assert.fail('allocated a mesh'),()=>assert.fail('read a surface'))
 const p={lat:lat0,lon:lon0,weather:{source:'teaching-simulation'}}
 assert.equal(w.update(p,190,true,1),0);assert.equal(w.update({...p,weather:null},7,true,1),0)
 assert.equal(w.update(p,7,false,1),0);assert.equal(w.update({...p,lat:60},7,true,1),0);w.dispose()
})
test('the source junction is covered but the short link of unclassified surface remains unmodelled',()=>{
 const {g}=walkGeometry(T,()=>25,0,0,true),v=g.attributes.position.array;
 function covers(x,y){for(let j=0;j<g.indices.length;j+=3){
   const p=g.indices.slice(j,j+3).map(i=>v.slice(3*i,3*i+3));if(p.some(k=>k[1]<25.03))continue;
   const d=p.map(([a,_,b],i)=>{const [c,__,e]=p[(i+1)%3];return (x-c)*(-b+e)-(a-c)*(y+e)});
   if(d.every(n=>n>=0)||d.every(n=>n<=0))return true
  }return false}
 assert.equal(covers(20,15.75),true);assert.equal(covers(0,0),true)
 assert.equal(covers(38.625,27.915),false);assert.equal(covers(39.08,27.58),false)
})

test('one mesh across quality levels, cheaper program for speed; no render when leaving the fixture',()=>{
 let mesh,builds=0;const surface=(g)=>{builds++;return mesh={geometry:g,material:{dispose(){}},userData:{},removeFromParent(){}}}
 const w=riisaWalk(T,surface,()=>25,''),p={lat:lat0,lon:lon0,weather:{source:'teaching-simulation'}};
 const n=w.update(p,6,true,1,true);assert.ok(n);assert.ok(mesh.material.defines.BOARD_FINE);const g=mesh.geometry
 assert.equal(w.update(p,6,true,1,false),n);assert.deepEqual(mesh.material.defines,{});assert.equal(mesh.geometry,g)
 assert.equal(w.update({...p,lon:26},6,false,2,false),0);assert.equal(mesh.visible,false);assert.equal(builds,1);w.dispose()
})
