import test from 'node:test'
import assert from 'node:assert/strict'
import {localRain} from '../experience/web/passage-rain.js'
test('dry, private and above-cloud first frames make no GPU objects; wet frames reuse the mesh',()=>{
 let builds=0,adds=0,last
 class Geometry{constructor(){builds++} setAttribute(){} setDrawRange(_start,n){this.count=n}}
 class V{set(...v){this.v=v}}
 class Mat{constructor(p){Object.assign(this,p)}}
 class Mesh{constructor(g,m){this.geometry=g;this.material=m}}
 const T={BufferGeometry:Geometry,BufferAttribute:class{},Vector3:V,ShaderMaterial:Mat,LineSegments:Mesh}
 const upd=localRain(T,{add(o){adds++;last=o}},{})
 const wet={source:'teaching-simulation',cloudBaseM:900,rainMmH:3,windEastMps:3,windNorthMps:-1}
 upd(null,26,59,100,1);upd({...wet,source:'unverified'},26,59,100,2)
 upd(wet,26,59,1200,3);upd({...wet,rainMmH:0},26,59,100,4);assert.equal(builds,0)
 upd(wet,26,59,100,5);const first=[...last.material.uniforms.wxMotion.value.v]
 upd(wet,26,59,100,5);assert.deepEqual(last.material.uniforms.wxMotion.value.v,first)
 upd(wet,26,59,100,5.1);assert.notDeepEqual(last.material.uniforms.wxMotion.value.v,first)
 assert.equal(builds,1);assert.equal(adds,1);assert.equal(last.visible,true)
 upd(null,26,59,100,7);assert.equal(last.visible,false)
})

