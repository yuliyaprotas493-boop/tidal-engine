import test from 'node:test'
import assert from 'node:assert/strict'
import {makeRootBed} from '../experience/web/passage-woodland.js'

function lesson({cover=10,code=45}={}){
 const requests=[],assets=[],roots=[{x:0,z:0,s:{u:.52,v:.81,k:2,H:16,R:2.5,phase:.45,colour:.67}}]
 const T={DataTexture:class{constructor(bytes,w,h){Object.assign(this,{bytes,w,h});assets.push(this)}dispose(){this.freed=true}},
  TextureLoader:class{load(url,ready,_,fail){requests.push({url,ready,fail})}},RepeatWrapping:7}
 const u={};for(const k of ['rootBedRect','rootBedPhase'])u[k]={value:{set(){}}}
 u.rootBedPower={value:0};u.fieldOptics={value:'mapped-field'};u.siteRoad={value:'mapped-road'}
 const src={canopy:{active:!!code,code:()=>code},habitat:()=>()=>cover,cover:()=>cover}
 const bed=makeRootBed(T,u,{around:()=>roots},src)
 const update=(agl=6)=>bed.update(.52,.81,agl,0)
 return {requests,assets,u,bed,update}
}
test('root bed never requests material outside the supported close surveyed forest',()=>{
 for(const opts of [{cover:90},{cover:80},{code:1},{code:0},{}]){
  const {update,u,requests,bed}=lesson(opts);update(Object.keys(opts).length?6:100)
  assert.equal(requests.length,0);assert.equal(u.rootBedPower.value,0);bed.dispose()
 }
})
test('paused resource settles once, restores both shared slots and cannot overwrite a subsequent map',()=>{
 const {update,u,requests,assets,bed}=lesson();update();update()
 assert.equal(requests.length,1);assert.equal(u.rootBedPower.value,0)
 const tex={dispose(){this.freed=true}};requests[0].ready(tex);update()
 assert.equal(u.rootBedPower.value,1);assert.equal(u.siteRoad.value,tex);assert.equal(u.fieldOptics.value,assets[0])
 assert.equal(assets[0].bytes.length,51200);assert.ok(assets[0].bytes.some(v=>v>0))
 bed.release();assert.equal(u.rootBedPower.value,0);assert.equal(u.siteRoad.value,'mapped-road');assert.equal(u.fieldOptics.value,'mapped-field')
 update();u.siteRoad.value='new-region';bed.dispose();assert.equal(u.siteRoad.value,'new-region');assert.ok(assets[0].freed&&tex.freed)
})
test('missing or delayed local asset fails to the old soil without assigning fake terrain',()=>{
 const x=lesson();x.update();x.requests[0].fail();x.update();assert.equal(x.u.siteRoad.value,'mapped-road');assert.equal(x.u.rootBedPower.value,0);x.bed.dispose()
 const y=lesson();y.update();y.bed.dispose();const t={dispose(){this.freed=true}};y.requests[0].ready(t);assert.ok(t.freed);assert.equal(y.u.rootBedPower.value,0)
})
