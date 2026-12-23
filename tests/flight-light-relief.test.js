import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {flightBudget,flightPixelRelief} from '../experience/web/passage.mjs'

const three=new URL('../experience/flight-studio/lib/three.module.min.js',import.meta.url).href
const source=(await readFile(new URL('../experience/web/passage-light.js',import.meta.url),'utf8'))
 .replace("from 'three'",'from '+JSON.stringify(three))
const {flightLightRelief,passageLight}=await import('data:text/javascript;base64,'+Buffer.from(source).toString('base64'))
const T=await import(three)

test('optical relief follows persistent pressure, resumes full optics, and never overrides inspection or explicit detail',()=>{
 const q=flightBudget(),rescue=flightPixelRelief()
 const step=s=>flightLightRelief('auto',false,rescue(s,q(s)))
 assert.equal(step(.12),false)
 let active=false
 for(let i=0;i<120;i++)active=step(.095)
 assert.equal(active,true)
 for(let i=0;i<1200;i++)active=step(1/60)
 assert.equal(active,false)
 for(const mode of ['speed','auto','detail','large'])assert.equal(flightLightRelief(mode,true,true),false)
 for(const mode of ['detail','large',undefined])assert.equal(flightLightRelief(mode,false,true),false)
 assert.equal(flightLightRelief('speed',false,false),true)
})

test('one renderer restores the original HDR target, the 768px shadow and full cloud quality after relief',()=>{
 const P={lat:58.96,lon:26.03,ms:Date.UTC(2014,9,5,10),displayMode:'auto',inspectFrame:false}
 const un={sun:{value:new T.Vector3(.4,.5,.7)},daylight:{value:1}}
 let active=null,films=0
 const r={extensions:{has:()=>true},shadowMap:{},setRenderTarget(t){active=t},render(){films++}}
 const scene=new T.Scene(),sun=new T.DirectionalLight(),layer={r,scene,sun}
 const light=passageLight(layer,un),render=(saving)=>{light.begin(P,0,160,90,1,null,saving);const target=active;light.finish();assert.equal(active,null);return target}
 const full=render(false);assert.ok(full);assert.equal(films,1)
 assert.equal(render(true),null);assert.equal(films,1);assert.equal(sun.shadow.mapSize.x,384);assert.equal(un.lightRelief.value,true)
 P.inspectFrame=true;assert.equal(render(true),full);assert.equal(films,2);assert.equal(sun.shadow.mapSize.x,768)
 P.inspectFrame=false;assert.equal(render(false),full);assert.equal(films,3);assert.equal(un.lightRelief.value,false)
 light.dispose()
})

test('a lost canvas retires its own film/shadow attachments, preserves cloud voxels, and unhooks on exit',()=>{
 const domElement=new EventTarget(),scene=new T.Scene(),sun=new T.DirectionalLight()
 let attached=null,bindings=0
 const r={domElement,extensions:{has:()=>true},shadowMap:{},setRenderTarget(t){attached=t;bindings++},render(){}}
 const un={sun:{value:new T.Vector3(.4,.5,.7)},daylight:{value:1}},light=passageLight({r,scene,sun},un)
 const p={lat:58.96,lon:26.03,ms:Date.UTC(2014,9,5,10),displayMode:'detail'}
 light.begin(p,0,160,90,1);const original=attached,air=un.airVolume.value,bytes=air.image.data,s=sun.shadow
 s.map=new T.WebGLRenderTarget(2,2);s.mapPass=new T.WebGLRenderTarget(2,2)
 const counts=[0,0,0,0];[original,s.map,s.mapPass,air].forEach((t,i)=>t.addEventListener('dispose',()=>counts[i]++))
 domElement.dispatchEvent(new Event('webglcontextlost'));assert.deepEqual(counts,[1,1,1,1]);assert.equal(s.map,null);assert.equal(s.mapPass,null)
 const atLoss=bindings
 for(let f=0;f<3;f++){light.begin(p,0,320,180,1);light.finish()}
 assert.equal(bindings,atLoss,'ongoing animation frames must not re-bind retired targets')
 domElement.dispatchEvent(new Event('webglcontextrestored'))
 light.begin(p,0,320,180,1);assert.ok(attached);assert.notEqual(attached,original);assert.equal(un.airVolume.value.image.data,bytes)
 const current=attached;let released=0;current.addEventListener('dispose',()=>released++)
 light.dispose();assert.equal(released,1);const last=[...counts]
 domElement.dispatchEvent(new Event('webglcontextlost'));domElement.dispatchEvent(new Event('webglcontextrestored'));assert.deepEqual(counts,last);assert.equal(released,1)
})
