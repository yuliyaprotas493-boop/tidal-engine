import {test} from 'node:test';
import assert from 'node:assert/strict';
import {fitGroundFan} from '../experience/web/passage-camera.js';
const f=Math.tan(.33),deg=Math.PI/180;
function gate(height,angle,bank=0,aspect=294/166){
 let a=Math.min(1,Math.max(0,(height-16)/69)),hand=1-a*a*(3-2*a);
 const set=(x,y)=>[x,y],out=fitGroundFan({set},angle*deg,bank,f*aspect,f,height,hand);
 return {metres:20*(1-hand)+.35*hand,front:20*(1-hand)+.35*hand-1000*out[0],out,hand};
}
test('ordinary horizon leaves the existing mesh unchanged',()=>{
 for(const h of [6,20,60,400,1800])for(const a of [-10,0,25])assert.deepEqual(gate(h,a).out,[0,0]);
});
test('complete lower frustum, including rolled/wide and rear-facing edge rays',()=>{
 for(const h of [6,24,60,123,400,1800])for(const pitch of [-64,-71,-74]){
  for(const bank of [0,-.057,.057])for(const aspect of [.75,16/9,2.6]){
   const {front,out,hand}=gate(h,pitch,bank,aspect);
   for(const e of [-1,1]){const x=e*f*aspect*Math.cos(bank)+f*Math.sin(bank),y=e*f*aspect*Math.sin(bank)-f*Math.cos(bank);
    const z=Math.cos(pitch*deg)-Math.sin(pitch*deg)*y,down=-Math.sin(pitch*deg)-Math.cos(pitch*deg)*y;
    assert.ok(z*h/down>=front-.00001);const r=h*z/down,w=(r*f*aspect*2.34+950*(1-hand)+40*hand+out[1]*1000)/2;
    assert.ok(w+1>=Math.abs(x*h/down));
   }
  }
 }
 assert.ok(gate(60,-64).front<7.5&&gate(60,-64).metres>14);
});
