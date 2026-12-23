import test from 'node:test'
import assert from 'node:assert/strict'
import {valleyCoversKoeru,landReference} from '../experience/web/passage-land.js'
import {ravine} from '../experience/web/passage-ravine.mjs'
const frame=(lat,lon)=>({x:(lon-15)/18,y:(lat-51)/9,z:0,w:1})
test('every skipped public optical pixel lies in the fully authored valley, not its transition',()=>{
 const boxes=[[25.924,58.953,26.040,59.013],[25.961,58.978,26.026,59.022]]
 for(const [lat,lon,expect] of [[59,26,true],[59.187,26,false],[59,25.66,false],[58.97,26.004,true],[58.49,24.99,false]]){
  const f=frame(lat,lon);assert.equal(valleyCoversKoeru(f),expect)
  if(expect)for(const [w,s,e,n] of boxes)for(const y of [s,(s+n)/2,n])for(const x of [w,(w+e)/2,e]){
   const b=frame(y,x);for(const pitch of [0,1.74,-2.59]){f.z=Math.sin(pitch);f.w=Math.cos(pitch);assert.equal(ravine(f,b.x,b.y).weight,1)}
  }
 }
 for(const a of [null,{}, {x:0,y:NaN}])assert.equal(valleyCoversKoeru(a),false)
})
test('explicit portable sites retain both original photo paths and private packs decode neither',async()=>{
 const original=Object.getOwnPropertyDescriptor(globalThis,'maps'),o=globalThis.createImageBitmap;let images=0
 try {
  const fs=await import('node:fs/promises');await import('../experience/web/passage-orthophoto.js')
  const base64=(await fs.readFile(new URL('../experience/web/cartography/topo/koeru.webp',import.meta.url))).toString('base64')
  const T={Vector4:class {set(){}},Texture:class {constructor(image){this.image=image}dispose(){}}}
  const make=(site,allowed)=>{
   globalThis.maps={siteLand:{site,webp:base64},sitePhoto:{site,webp:base64}}
   const un={cover:{value:{}}};return landReference(T,un,{capabilities:{maxTextureSize:4096,getMaxAnisotropy:()=>4}}, {dataset:{}},allowed,()=>{},()=>{})
  }
  globalThis.createImageBitmap=async()=>{images++;return{close(){}}}
  const pause=()=>new Promise(r=>setImmediate(r))
  const far=frame(59.187,26);let x=make('koeru',true)
  x.update(26,59,true,frame(59,26));x.update(26,59,true,far);await pause();assert.equal(images,2);x.dispose()
  x=make('koeru',true);x.update(26,59,true,far);await pause();assert.equal(images,4);x.dispose()
  x=make('koeru',true);x.update(26,59,true,null);await pause();assert.equal(images,6);x.dispose()
  x=make('riisa',true);x.update(24.99,58.49,true,frame(59,26));await pause();assert.equal(images,7);x.dispose()
  x=make('koeru',false);x.update(26,59,true,null);await pause();assert.equal(images,7);x.dispose()
 } finally {
  if(original)Object.defineProperty(globalThis,'maps',original);else delete globalThis.maps
  if(o)globalThis.createImageBitmap=o;else delete globalThis.createImageBitmap
 }
})
