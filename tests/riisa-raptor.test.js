import test from 'node:test';
import assert from 'node:assert/strict';
import {riisaRaptor as at} from '../experience/web/passage-flyway.mjs';
import {teachingWeather} from '../experience/web/passage-weather.mjs';
const lat=58.491458333333334,lon=24.976041666666667,utc=Date.UTC(2014,9,5,9,45,50);
const w=teachingWeather(lat,lon,utc,.4,true),grass=()=>30;
const call=(opts={})=>at(opts.lat??lat,opts.lon??lon,opts.utc??utc,opts.up??.4,opts.w===undefined?w:opts.w,opts.agl??70,opts.sample??grass);
test('hunter has an independently sampled real grassland anchor; unknown, wrong cover, night, winter, storm and private produce none',()=>{
 let checked=false;assert(call({lat:lat+.0004,lon:lon+.001,sample:(x,y)=>{checked=x===lon&&y===lat;return 30}}));assert(checked);
 for(const opt of [{w:null},{w:{...w,source:'observed'}},{up:-.11},{utc:Date.UTC(2014,1,5,9,45,50),w:{...w,monthUTC:2}},{w:{...w,rainMmH:2}},{sample:()=>0},{sample:()=>10},{sample:()=>80},{agl:300},{lon:16},{w:{...w,visibilityKm:NaN}}])assert.equal(call(opt),null);
});
test('two independent observer positions describe one world animal; wind changes airborne heading, not world anchor',()=>{
 const a=call(),b=call({lat:lat+.0005,lon:lon-.0005}),c=call({w:{...w,windEastMps:-5,windNorthMps:1}});
 assert(Math.abs((b.north-a.north)+.0005*111320)<1e-6);
 assert(Math.abs((b.east-a.east)-.0005*111320*Math.cos(lat*Math.PI/180))<1e-6);
 assert.equal(c.north,a.north);assert.equal(c.east,a.east);assert.notEqual(a.heading,c.heading);
});
test('enter, slow in wind, leave; no jump at either hunt transition',()=>{
 const evalS=d=>call({utc:utc+d*1000});
 const hold=evalS(0),approach=evalS(-20),depart=evalS(31);
 assert(hold.hover>.9&&Math.hypot(hold.ve,hold.vn)<1);assert(Math.hypot(approach.ve,approach.vn)>8);assert(Math.hypot(depart.ve,depart.vn)>12);
 for(let s=-17;s<=28;s+=.125){const a=evalS(s),b=evalS(s+.001);assert(Math.hypot(a.east-b.east,a.north-b.north)<.016);assert(Math.hypot(a.ve-b.ve,a.vn-b.vn)<.003)}
 assert(Math.cos(hold.heading)*w.windNorthMps+Math.sin(hold.heading)*w.windEastMps<0);
});
