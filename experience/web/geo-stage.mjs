import init,{acquire_survey_device as acquire} from './geo-pilot-pkg/passage_geo_pilot.js';import {skyView} from './passage-skylight.js';

import {readStandCodes} from './stand-survey.mjs';
import {makeWoodSites,readWoodAtlas} from './geo-wood-sites.mjs';
import {readStudyClasses} from './study-cover.mjs';
import {decodeRows,sheets,localHeight} from './survey-ground.mjs';

async function local(url){const res=await fetch(url,{credentials:'omit'});if(!res.ok)throw Error('Cannot load '+url+' ('+res.status+')');return res}
async function readTerrain(spec){
 const buf=new Uint8Array(await new Response((await local('./riisa-ground.bin.gz')).body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
 const n=spec.W*spec.H,raw=decodeRows(buf.subarray(0,2*n),spec),z=new Uint8Array(n),bank=new Uint8Array(n);
 for(let i=0;i<n;i++){z[i]=raw[2*i];bank[i]=raw[2*i+1]}
 return {raw,z,bank,tail:buf.slice(2*n)};
}
async function readMaterial(){
 const decode=async url=>{
  const image=await createImageBitmap(await(await local(url)).blob(),{colorSpaceConversion:'none'});
  if(image.width!==1536||image.height!==1536){image.close();throw Error('Unexpected material atlas dimensions')}
  return image
 };
 // The default renderer uses this same lossless atlas. Keep the original for older releases/decoders.
 const mi=await decode('./surface.webp').catch(()=>decode('./surface.png'));
 try{
  const mc=new OffscreenCanvas(mi.width,mi.height),ctx=mc.getContext('2d',{willReadFrequently:true});ctx.translate(0,mi.height);ctx.scale(1,-1);ctx.drawImage(mi,0,0);
  const data=new Uint8Array(ctx.getImageData(0,0,mc.width,mc.height).data.buffer);mc.width=mc.height=1;return data;
 }finally{mi.close()}
}
export async function selectSurveyDevice(canvas){
 if(!navigator.gpu)throw Error('此浏览器无WebGPU，请返回普通游玩入口。');
 await init();return acquire(canvas);
}
export async function createSurveyStage(canvas,selected=null){
 const device=selected??await selectSurveyDevice(canvas);
 let consumed=false;
 try{
 const spec=sheets.find(s=>s.key==='riisa');
 // Independent, public-only sources. CPU raster work still runs once and all inputs are validated before upload to the one selected device.
 const [{raw,z,bank,tail},land,mat,stand,atlas]=await Promise.all([readTerrain(spec),readStudyClasses(),readMaterial(),readStandCodes(),readWoodAtlas()]);
 const lut=new Uint8Array(48*32*4), dome={},sky=skyView(lut,dome),light=new Float32Array(8),wood=makeWoodSites(raw,spec,land,tail,stand,atlas);
 consumed=true;const render=device.upload(z,bank,land,mat,atlas.pixels,wood.grain);try{const geom=wood.geometry();render.set_template(geom.v,geom.idx)}catch(e){render.close();render.free();throw e}let prev,lastClose;const empty=new Float32Array(0),none=new Uint8Array(0);
 let submitted=0,hero,closed=false;function draw(camera,optical,subject,options={}){
  if(hero){if(options.hideBird)hero.hide();else canvas.dataset.poseBackend=hero.frame(camera,subject);}
 const sites=wood.instances(camera,options.individualOnly===true);canvas.dataset.far=sites.farGroups;canvas.dataset.culled=sites.culled;
 const close=options.wood!==false&&options.individualOnly!==true&&!options.noBark?wood.physical(camera):empty;
 if(!lastClose||lastClose.length!==close.length||!close.every((v,i)=>v===lastClose[i])){canvas.dataset.solid=render.set_physical(close);lastClose=close;}const marker=options.wood!==false?sites:null;if(marker!==prev){submitted=render.set_wood(marker?marker.data:empty);prev=marker;}
 canvas.dataset.stems=submitted;canvas.dataset.excluded=sites.rejectedWet+':'+sites.rejectedNonTree;
 const changed=sky(camera[7],camera[2]);
 // The very same sky LUT supplies the hemisphere integral and solar transmission.
 // Mixed cached/WASM versions retain the previous renderer, without a second upload per frame.
 if(changed&&dome.ready&&render.set_sky_light){light.set([dome.r,dome.g,dome.b,dome.lean,dome.directR,dome.directG,dome.directB,1]);if(light.every(Number.isFinite))render.set_sky_light(light)}
 return render.present(camera,optical,changed?lut:none,options.cull!==false);
 }
 const result={spec,raw,land,tail,stand,wood,draw, get hero(){return hero},
   async loadBird(prepared){if(!hero)hero=await(await import('./geo-hero.mjs')).loadHero(render,prepared);return hero},
   lost:()=>!closed&&render.is_device_lost(),resize:(w,h)=>render.resize(w,h),
   dispose(){if(closed)return;closed=true;hero?.dispose();hero=null;render.close();render.free()}}
 return result;
 }catch(e){if(!consumed)device.cancel();throw e}
}
