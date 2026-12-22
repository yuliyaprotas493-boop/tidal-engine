import test from 'node:test'
import assert from 'node:assert/strict'
import {groundPathExtinction as extinction} from '../experience/web/passage-weather.mjs'

test('simulated visibility uses meteorological optical range: a uniform path transmits five percent at one range',()=>{
 for(const v of [.5,2,10,52])for(const height of [0,.00001,6,100,3000]){
  const w={airVisibilityKm:v,visibilityKm:v,fogDepthM:60};
  if(v<1)continue; // sub-km visibility is a surface layer, not a uniform clear upper atmosphere
  assert.ok(Math.abs(Math.exp(-extinction(w,height)*v)-.05)<2e-14)
 }
 const fog={airVisibilityKm:15,visibilityKm:.5,fogDepthM:100};
 assert.ok(Math.abs(Math.exp(-extinction(fog,0)*.5)-.05)<1e-12)
})
test('height-dependent weather extinction agrees with numerical integration and thins continuously above ground mist',()=>{
 const w={airVisibilityKm:42,visibilityKm:.7,fogDepthM:55};
 let prev=Infinity;
 for(const h of [.00001,2,75,200,1200,5000]){
  let f=0;for(let i=0;i<8192;i++){const height=(i+.5)*h/8192;const t=Math.exp(-height/w.fogDepthM);f+=(1-t)/w.airVisibilityKm+t/w.visibilityKm}
  const k=extinction(w,h),expect=-Math.log(.05)*f/8192;
  assert.ok(Math.abs(k-expect)<4e-7);assert.ok(k<prev);prev=k
 }
})
