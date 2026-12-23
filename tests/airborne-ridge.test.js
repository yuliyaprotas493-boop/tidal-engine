import {readFileSync as read} from 'node:fs';import {gunzipSync} from 'node:zlib';import assert from 'node:assert/strict';import test from 'node:test';
const site=new URL('../',import.meta.url), light=new URL('../experience/web/passage-light.js',import.meta.url);
const {airborneRidge}=await import('data:text/javascript;base64,'+Buffer.from(read(light,'utf8').replace("from 'three'","from "+JSON.stringify(new URL("experience/flight-studio/lib/three.module.min.js",site).href))).toString('base64')), {decodeRows,localHeight}=await import(new URL('experience/web/survey-ground.mjs',site));
const spec={W:1344,H:1200,base:0,step:16,fine:true},data=decodeRows(gunzipSync(read(new URL('experience/web/tatra-ground.bin.gz',site))).subarray(0,1344*1200*2),spec),x0=(19.88-18.8)/2.4,y0=(49.085-48.4)/1.8,ix=2.4/.46,iy=1.8/.27,ux=(20.10354687495-18.8)/2.4,vy=(49.2163690772-48.4)/1.8,sx=1/(266.868*Math.cos(49.2163690772*Math.PI/180)),sy=1/200.151,sun={up:.5568757396,az:1.6212786764};
const support=(u,v)=>Math.min((u-x0)*ix,(v-y0)*iy,1-(u-x0)*ix,1-(v-y0)*iy)>=.02;
const terrain=(u,v)=>localHeight(data,spec,(u-x0)*ix,(v-y0)*iy,0,1);
test('public Tatra ridge behind actual flying bird: real position, height, seven independent slots and unmapped fallback',()=>{
 let reads=0;const q=airborneRidge(support,(u,v)=>{reads++;return terrain(u,v)}),wild={slots:Array.from({length:7},(_,id)=>({id,east:0,north:0,up:id===0?80:0}))};
 const stage=(z=1170.38519,u=ux,v=vy,s=sun,on=true,w=wild)=>q.stage(on,u,v,z,s,sx,sy,w);
 stage();assert.ok(Math.abs(q.weights[0].value-.13862)<.005);assert.equal(q.slots[0],1);assert.ok(q.slots.slice(1).every(w=>Math.abs(w-.13862)<.005));assert.equal(reads,64);
 stage(1250);assert.equal(q.weights[0].value,1);assert.equal(reads,64,'altitude changes reuse terrain only, not the old sun result');
 stage(1170,ux+.10*.001*sx);assert.equal(reads,64);
 stage(1170,ux+1.1*.001*sx);assert.equal(reads,128);
 stage(1170,ux,vy,{up:-.25,az:1.62});assert.equal(reads,128);assert.ok(q.weights.every(w=>w.value===1));stage();assert.ok(q.weights[0].value<.2);stage(1170,ux,vy,sun,false);assert.ok(q.weights.every(w=>w.value===1));
 stage(1170,ux+1,vy,sun,true);assert.ok(q.weights.every(w=>w.value===1));stage(1163.01868,(20.1021653533-18.8)/2.4,(49.2169672619-48.4)/1.8);assert.equal(q.weights[0].value,1)
});
test('public airborne receivers do not acquire unmeasured terrain/NaN attenuation',()=>{
 const q=airborneRidge(()=>false,()=>{throw Error('unmeasured')});q.stage(true,ux,vy,1170,sun,sx,sy,null);assert.ok(q.weights.every(w=>w.value===1))
});
