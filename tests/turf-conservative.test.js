import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from '../experience/flight-studio/lib/three.module.min.js'
import {understory} from '../experience/web/passage-land.js'
const smooth=(a,b,x)=>{const t=Math.max(0,Math.min(1,(x-a)/(b-a)));return t*t*(3-2*t)}
test('compacted turf contains every potentially visible blade under rotation, boundary movement, LOD and seed variation',()=>{
 const grain=new Uint8Array(512*512*2);let rng=13423;for(let j=0;j<grain.length;j++)grain[j]=(rng=(Math.imul(rng,1664525)+1013904223)>>>0)>>>24
 const U={grainMap:{value:new T.DataTexture(grain,512,512,T.RGFormat)},heading:{value:new T.Vector2},origin:{value:new T.Vector2},scaleUV:{value:new T.Vector2},eyeAGL:{value:0}}
 U.grainMap.value.wrapS=U.grainMap.value.wrapT=T.RepeatWrapping;U.grainMap.value.magFilter=T.LinearFilter;
 let geom,land=true;const f=understory(T,g=>geom=g,U,true,()=>land,()=>land?1:0),grainAt=(x,y)=>grain[2*(512*(y&511)+(x&511))]/255
 const step=.49,dx=174000,dy=200000,ex=1000/(266.868*Math.cos(49.20*Math.PI/180)),ny=1000/200.151
 U.scaleUV.value.set(ex/1000,ny/1000)
 let shown=0
 const pos=[.4531,.4153];for(const h of [6,26.91,28.5,29.8,34,39.99,46.01,51,53.95,55])for(const v of [[0,1.14],[.15,1.14],[.35,1.15],[2.2,1.17],[3.1,-2.95],[0,3.12],[0,-.005]]){
  const [mx,ang]=v;U.eyeAGL.value=h;U.origin.value.set(pos[0]+mx/dx,pos[1]+.2*mx/dy);U.heading.value.set(Math.sin(ang),Math.cos(ang));f(0,{windEastMps:1,windNorthMps:2})
  const out=new Set;for(let k=0;k<geom.instanceCount;k++)out.add((geom.attributes.plot.getY(k)+83)*166+geom.attributes.plot.getX(k)+83)
  const zx=U.grassPhase.value.x,zy=U.grassPhase.value.y,H=U.heading.value,cx=Math.floor(zx+H.x*32),cy=Math.floor(zy+H.y*32)
  for(let j=-83;j<83;j++)for(let i=-83;i<83;i++){const x=cx+i,y=cy+j,phase=2*Math.PI*grainAt(x,y)
   const e=(x-zx+.51+.445*Math.cos(phase))*step*(1000/dx/U.scaleUV.value.x),n=(y-zy+.51+.445*Math.sin(phase))*step*(1000/dy/U.scaleUV.value.y)
   const front=e*H.x+n*H.y,rad=Math.hypot(e,n);if(front<.2||Math.abs(e*H.y-n*H.x)>front*1.26+1||rad>54)continue
   const weight=(1-smooth(27,54,rad))*(1-smooth(29,54,h));if(weight<.038)continue
   const a=x+192,b=y+78;const thin=.152*(.488*grainAt(a,b)+.512*grainAt(a+1,b))+.848*(.488*grainAt(a,b+1)+.512*grainAt(a+1,b+1))
   if(thin<=weight){shown++;assert.ok(out.has((j+83)*166+i+83),'active shader root was dropped')}
  }
 }
 assert.ok(shown>1000)
 land=false;U.eyeAGL.value=7;f(0,{windEastMps:0,windNorthMps:0});assert.equal(geom.instanceCount,0);geom.dispose()
})
test('unknown seed texture uses the former full list, rather than rejecting all grass',()=>{
 const wind={windEastMps:0,windNorthMps:0};const sample=(compatible)=>{
  const d=new Uint8Array(512*512*2);d.fill(133)
  const t=new T.DataTexture(d,512,512,T.RGFormat);t.wrapS=t.wrapT=T.RepeatWrapping;t.magFilter=T.LinearFilter;t.minFilter=T.LinearMipmapLinearFilter
  const u={grainMap:{value:compatible?t:null},eyeAGL:{value:48},heading:{value:new T.Vector2(.8,.6)},origin:{value:new T.Vector2(.43,.41)},scaleUV:{value:new T.Vector2(.0057,.005)}}
  let g;understory(T,x=>g=x,u,true,()=>true,()=>1)(.016,wind);const n=g.instanceCount;g.dispose();t.dispose();return n
 }
 assert.ok(sample(false)>10000);assert.equal(sample(true),0)
})
