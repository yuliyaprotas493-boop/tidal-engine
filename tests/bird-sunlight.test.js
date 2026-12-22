import test from 'node:test'
import assert from 'node:assert/strict'
import {teachingWeather,riisaLesson,cloudDirectRatio as ratio} from '../experience/web/passage-weather.mjs'
import {solar} from '../experience/web/passage.mjs'
test('only the public simulation attenuates the direct sun; missing data and clear skies pass through',()=>{
 const w={source:'teaching-simulation',cloudBaseM:900,cloudCover:.90,rainMmH:4.8}
 for(const v of [null,{}, {...w,source:'historical'}, {...w,cloudCover:NaN},{...w,rainMmH:null}])assert.equal(ratio(v,100),1)
 assert.equal(ratio(w,NaN),1);assert.equal(ratio({...w,cloudCover:.30},100),1)
 assert.ok(Math.abs(ratio(w,800)-.12)<1e-12)
 let prev=0;for(let h=800;h<=1060;h+=2){const k=ratio(w,h);assert.ok(k>=prev&&k<=1);prev=k}
 assert.equal(ratio(w,1050),1)
})
test('the published pair of Riisa lessons differs below the cloud, not above it',()=>{
 const w=wet=>{const p=riisaLesson(wet)[0],t=+p.time;return teachingWeather(p.lat,p.lon,t,solar(t,p.lat,p.lon).up,true)}
 assert.equal(ratio(w(false),380),1);assert.ok(ratio(w(true),380)<.2);assert.equal(ratio(w(true),3800),1)
})
