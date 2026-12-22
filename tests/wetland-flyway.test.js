import test from 'node:test';import assert from 'node:assert/strict';
import {riisaPassage,flockSlot,easeVisitor} from '../experience/web/passage-flyway.mjs';
import {riisaLesson,teachingWeather} from '../experience/web/passage-weather.mjs';
import {solar} from '../experience/web/passage.mjs';
const L=58.48883,G=24.98363,sec=1000;
const t=+riisaLesson(false)[0].time+13*sec,up=solar(t,L,G).up,w=teachingWeather(L,G,t,up,true);
test('the authored autumn flight has Earth coordinates, not player-relative motion',()=>{
 const a=riisaPassage(L,G,t,up,w,68),trans=riisaPassage(L+10/111320,G,t,up,w,68),l=riisaPassage(L,G,t+sec,up,w,68);
 assert.equal(Math.hypot(a.east,a.north),0);assert(Math.abs(trans.north+10)<1e-8);
 assert(Math.hypot(l.east-a.east,l.north-a.north)>10);
 const slots=[0,1,2].map(i=>flockSlot(a,i));assert.equal(new Set(slots.map(q=>q.beat)).size,3);
 assert.equal(new Set(slots.map(q=>q.north)).size,3);assert.deepEqual(riisaPassage(L,G,t,up,w,68),a);
});
test('observations, foreign sites, deep night, summer, high flight, poor visibility and heavy rain are not replaced with simulated geese',()=>{
 for(const v of [null,{...w,source:'history'},{...w,rainMmH:4.8},{...w,visibilityKm:.5},{...w,monthUTC:5}])assert.equal(riisaPassage(L,G,t,up,v,68),null);
 assert.equal(riisaPassage(58,23,t,up,w,65),null);assert.equal(riisaPassage(L,G,t,-.3,w,65),null);
 assert.equal(riisaPassage(L,G,t,up,w,700),null);assert.equal(riisaPassage(L,G,t+200*sec,up,w,65),null);
 const wet=+riisaLesson(true)[0].time,sky=solar(wet,L,G).up;assert.equal(riisaPassage(L,G,wet,sky,teachingWeather(L,G,wet,sky,true),72),null);
});

test('an individual anticipates a close approach without teleporting, then returns to its geographic path',()=>{
 const holder=()=>({side:0,rise:0,roll:0,sign:1}),a=holder(),b=holder();
 const pass={heading:0,ve:0,vn:12},slot={east:1.1,north:3},closing={yaw:0,speed:17,vz:0};
 for(let i=0;i<26;i++){const old=a.side;easeVisitor(a,slot,pass,.3,closing,.02);assert(Math.abs(old-a.side)<.2)}
 assert(a.side>.75&&a.rise>.2);assert(Math.abs(a.roll)<=.15);
 for(let i=0;i<240;i++)easeVisitor(a,{east:20,north:30},pass,2,closing,.02);
 assert(Math.abs(a.side)<.004);easeVisitor(b,slot,pass,.3,null,.1);assert.equal(b.side,0);
});
