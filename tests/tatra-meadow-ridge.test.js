import {test} from 'node:test';import assert from'node:assert/strict';import fs from'node:fs';import zlib from'node:zlib';
import {solar} from '../experience/web/passage.mjs';import {decodeRows,localHeight} from '../experience/web/survey-ground.mjs';
const src=fs.readFileSync(new URL('../experience/web/passage-land.js',import.meta.url),'utf8').replace('function meadowRidge(floor){','export function meadowRidge(floor){');
const {meadowRidge,meadowFootprint}=await import('data:text/javascript;base64,'+Buffer.from(src.replace('function meadowFootprint(', 'export function meadowFootprint(')).toString('base64'));
const spec={W:1344,H:1200,base:0,step:16,fine:true},a=decodeRows(zlib.gunzipSync(fs.readFileSync(new URL('../experience/web/tatra-ground.bin.gz',import.meta.url))),spec);
const U0=(19.88-18.8)/2.4,V0=(49.085-48.4)/1.8;const h=(u,v)=>localHeight(a,spec,(u-U0)*2.4/.46,(v-V0)*1.8/.27,0,1);
function at(lon,lat,utc){const {up,az}=solar(Date.parse(utc),lat,lon),hor=Math.sqrt(1-up*up),e=hor*Math.sin(az),n=hor*Math.cos(az),sx=1/(266.868*Math.cos(lat*Math.PI/180)),sy=1/200.151,x=(lon-18.8)/2.4*174000,y=(lat-48.4)/1.8*200000,cx=Math.floor(x/.49),cy=Math.floor(y/.49);let q=0;const ridge=meadowRidge((u,v)=>{q++;return h(u,v)});const prep=(xx=cx,yy=cy)=>ridge.prepare(xx,yy,up,e,n,sx,sy);
 function exact(x,y){const u=x/174000,v=y/200000,g=h(u,v);let vis=1;for(let k=1;k<=8;k++){
 const r=67*k*k,crest=h(u+e*sx*r*.001,v+n*sy*r*.001),soft=6+.017*r,t=Math.max(0,Math.min(1,.5+(g+r*up-crest+7)/(2*soft)));vis=Math.min(vis,t*t*(3-2*t))}return 1-vis}
 return {x,y,cx,cy,q:()=>q,prep,ridge,exact}}
test('same native rays: full shadow, visible sun, and a measured partial ridge. A cached frame does not query the DEM',()=>{
 for(const [utc,target,lim] of [['2015-08-07T16:25Z','shade',.02],['2015-08-04T07:15Z','open',.004],['2015-08-07T16:00Z','mix',.065]]){const h=at(20.006374,49.245792,utc);h.prep();assert.equal(h.q(),0);h.ridge.packed(h.x,h.y);const base=h.q(),errors=[],obs=[],ref=[];assert.ok(base<=64*9);
 for(let j=-83;j<=82;j+=3)for(let i=-83;i<=82;i+=3){const x=(h.cx+i+.5)*.49,y=(h.cy+j+.5)*.49,p=h.ridge.packed(x,y),v=p*512/255;obs.push(v);const val=h.exact(x,y);ref.push(val);errors.push(Math.abs(v-val));
  const stored=Math.fround(i+p);assert.equal(Math.floor(stored),i);assert.equal(512*(stored-Math.floor(stored)),Math.round(v*255));}
 errors.sort((a,b)=>a-b);assert.ok(errors[Math.floor(.95*errors.length)]<lim,errors[Math.floor(.95*errors.length)]);
 if(target==='shade')assert.ok(Math.min(...obs)>.94);if(target==='open')assert.equal(Math.max(...obs),0);
 if(target==='mix'){assert.ok(Math.max(...ref)-Math.min(...ref)>.65);assert.ok(Math.abs(Math.min(...obs)-Math.min(...ref))<.07);assert.ok(Math.abs(Math.max(...obs)-Math.max(...ref))<.07)}
 h.prep();assert.equal(h.q(),base);h.prep(h.cx+35,h.cy);assert.equal(h.q(),base);h.ridge.packed((h.cx+35)*.49,h.cy*.49);assert.ok(h.q()-base<=16*9);}
});

test('two native grass boxes: physical 166-cell footprint intersects before a measured root enters, never samples outside or on empty grass lists',()=>{
 const step=.49,hi=83,toCell=(x,y)=>[(x/12000-.8)/2.4*174000/step,(2.6-y/12000)/1.8*200000/step];
 for(const [left,top,W,H] of [[24044,21028,64,48],[25198,21375,80,80]]){
  const [xmin,ymax]=toCell(left,top),[xmax,ymin]=toCell(left+W,top+H);
  const midx=(xmin+xmax)/2,midy=(ymin+ymax)/2;
  for(const [edge,dx,dy] of [[[xmin,midy],-1,0],[[xmax,midy],1,0],[[midx,ymin],0,-1],[[midx,ymax],0,1]]){
   for(const offset of [-hi-1,-hi+2,-1,0,hi-2,hi+2]){const cx=Math.round(edge[0]+offset*dx),cy=Math.round(edge[1]+offset*dy);
    const hits=meadowFootprint(cx,cy,step,hi);if(offset>hi+1)assert.equal(hits,false);else assert.equal(hits,true);
    // Independent conservative proof for every integer row and column in the submitted root envelope.
    const intersects=(cx+82.5>=xmin&&cx-82.5<xmax&&cy+82.5>=ymin&&cy-82.5<ymax);
    if(intersects)assert.ok(hits);
   }
  }
 }
 for(const [lon,lat] of [[20.070964,49.201315],[20.078528,49.181583]]){const x=(lon-18.8)/2.4*174000/step,y=(lat-48.4)/1.8*200000/step;assert.equal(meadowFootprint(x,y,step,83),false)}
});
