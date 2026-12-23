import {test} from 'node:test';
import assert from 'node:assert/strict';
import * as T from '../experience/flight-studio/lib/three.module.min.js';
import {understory} from '../experience/web/passage-land.js';
test('public native wet stands alone, never replacing water, old callers, dry grass or the three fine pond fringes',()=>{
 const U={grainMap:{value:null},origin:{value:new T.Vector2(.555,.833)},heading:{value:new T.Vector2(.7,.7)},scaleUV:{value:new T.Vector2(.00098,.001)},eyeAGL:{value:6}};
 const meshes=[],surface=(g,vert,frag,order)=>{const m=new T.Mesh(g,new T.ShaderMaterial({vertexShader:vert,fragmentShader:frag}));m.renderOrder=order;meshes.push(m);return m};
 let kind=1,revision=0,fringe=null;const wind={source:'teaching-simulation',windEastMps:2,windNorthMps:-1,monthUTC:9};
 const draw=understory(T,surface,U,false,()=>kind,()=>revision,()=>fringe);
 for(const wet of [true,1,0,90,90]){
  kind=wet;revision++;draw(.016,wind);
  const [reg,grass]=meshes;assert.equal(reg.geometry.attributes.position.count,48);
  if(wet===90){assert.ok(grass.geometry.instanceCount>1000);assert.equal(reg.geometry.instanceCount,0);assert.equal(grass.geometry.attributes.position.count,116);assert.equal(grass.geometry.index.count,192);assert.equal(grass.parent,reg);assert.equal(grass.material.vertexShader.includes('uniform float sedgeSeason;'),true)}
  else{assert.equal(meshes.length,1);assert.equal(!!reg.geometry.instanceCount,!!wet);assert.equal(reg.material.vertexShader.includes('uniform float sedgeSeason;'),false)}
 }
 // The existing measured fringe has its own 9-primitive low turf; do not put high stems back there.
 fringe=()=>true;revision++;draw(.016,wind);assert.equal(meshes[1].visible,false);assert.ok(meshes[0].children.find(x=>x.geometry.attributes.position.count===27)?.visible);
 kind=0;revision++;draw(.016,wind);assert.equal(meshes[0].geometry.instanceCount,0);assert.equal(meshes[1].visible,false);
 U.eyeAGL.value=90;kind=90;revision++;draw(.016,wind);assert.equal(meshes[1].visible,false);
});
