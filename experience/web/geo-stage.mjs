import init,{open_survey_pilot as open} from './geo-pilot-pkg/passage_geo_pilot.js';import {skyView} from './passage-skylight.js';

import {readStandCodes} from './stand-survey.mjs';
import {makeWoodSites} from './geo-wood-sites.mjs';
import {readStudyClasses} from './study-cover.mjs';
import {decodeRows,sheets,localHeight} from './survey-ground.mjs';

async function local(url){const res=await fetch(url,{credentials:'omit'});if(!res.ok)throw Error('Cannot load '+url+' ('+res.status+')');return res}
export async function createSurveyStage(canvas){
if(!navigator.gpu)throw Error("此浏览器无WebGPU，请返回正常游玩入口。");

await init();const buf=new Uint8Array(await new Response((await local('./riisa-ground.bin.gz')).body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
const spec=sheets.find(s=>s.key==='riisa'),n=spec.W*spec.H;
const raw=decodeRows(buf.subarray(0,2*n),spec),z=new Uint8Array(n),bank=new Uint8Array(n);
for(let i=0;i<n;i++){z[i]=raw[2*i];bank[i]=raw[2*i+1]}
const land=await readStudyClasses();
const mi=await createImageBitmap(await(await local('./surface.png')).blob(),{colorSpaceConversion:'none'});if(mi.width!==1536||mi.height!==1536){mi.close();throw Error('Unexpected material atlas dimensions')}const mc=new OffscreenCanvas(mi.width,mi.height);const mctx=mc.getContext('2d',{willReadFrequently:true});mctx.translate(0,mi.height);mctx.scale(1,-1);mctx.drawImage(mi,0,0);mi.close();const mat=new Uint8Array(mctx.getImageData(0,0,mc.width,mc.height).data.buffer);const lut=new Uint8Array(48*32*4), sky=skyView(lut);
const tail=buf.slice(2*n),stand=await readStandCodes();let wood=await makeWoodSites(raw,spec,land,tail,stand),render=await open(canvas,z,bank,land,mat,wood.pixels,wood.grain);try{const geom=wood.geometry();render.set_template(geom.v,geom.idx)}catch(e){render.close();render.free();throw e}let prev,lastClose;const empty=new Float32Array(0),none=new Uint8Array(0);
 let submitted=0,hero,closed=false;function draw(camera,optical,subject,options={}){
  if(hero){if(options.hideBird)hero.hide();else canvas.dataset.poseBackend=hero.frame(camera,subject);}
 const sites=wood.instances(camera,options.individualOnly===true);canvas.dataset.far=sites.farGroups;canvas.dataset.culled=sites.culled;
 const close=options.wood!==false&&options.individualOnly!==true&&!options.noBark?wood.physical(camera):empty;
 if(!lastClose||lastClose.length!==close.length||!close.every((v,i)=>v===lastClose[i])){canvas.dataset.solid=render.set_physical(close);lastClose=close;}const marker=options.wood!==false?sites:null;if(marker!==prev){submitted=render.set_wood(marker?marker.data:empty);prev=marker;}
 canvas.dataset.stems=submitted;canvas.dataset.excluded=sites.rejectedWet+':'+sites.rejectedNonTree;
 const changed=sky(camera[7],camera[2]); return render.present(camera,optical,changed?lut:none,options.cull!==false);
 }
 const result={spec,raw,land,tail,stand,wood,draw, get hero(){return hero},
   async loadBird(){if(!hero)hero=await(await import('./geo-hero.mjs')).loadHero(render);return hero},
   lost:()=>!closed&&render.is_device_lost(),resize:(w,h)=>render.resize(w,h),
   dispose(){if(closed)return;closed=true;hero?.dispose();hero=null;render.close();render.free()}}
 return result;
}
