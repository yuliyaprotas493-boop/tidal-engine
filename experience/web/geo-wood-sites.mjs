// Use the SAME stem positions, dimensions, species tint and footprint exclusions as
// the public teaching scene. These are illustrative trees, not surveyed individuals.
import {standCell,canopyMetres} from './stand-survey.mjs';
import {RIISA,studyCell} from './study-cover.mjs';
import {visibleGroves,groveCapacity} from './passage.mjs';
import {readStemRows,standSeed,calcStems,treeField,woodlandTemplate,treeFrustum,treeInView} from './tree-sites.mjs';
import {localHeight,wetRootMask} from './survey-ground.mjs';
// Same f64 clip transform that the current GPU camera consumes. Includes aspect,
// observation angle and bank: no fixed 16:9 assumptions on a resized canvas.
export function woodView(camera) {
 const sx=Math.hypot(camera[9],camera[13],camera[17]),sy=Math.hypot(camera[10],camera[14],camera[18])
 const cp=Math.hypot(camera[12],camera[20])
 return {yaw:camera[3]+Math.atan2(camera[12],-camera[20]),pitch:Math.atan2(camera[16],cp),
   roll:Math.atan2(camera[13]/sx,camera[14]/sy),aspect:sy/sx,tan:1/sy}
}
export async function readWoodAtlas(){
 const res=await fetch(new URL('./woodland.webp',import.meta.url),{credentials:'omit'});if(!res.ok)throw Error('Missing woodland atlas');
 const bitmap=await createImageBitmap(await res.blob(),{colorSpaceConversion:'none',premultiplyAlpha:'none'}),meta=readStemRows(bitmap);
 const can=document.createElement('canvas');can.width=bitmap.width;can.height=bitmap.height;const ctx=can.getContext('2d',{willReadFrequently:true});
 ctx.translate(0,can.height);ctx.scale(1,-1);ctx.drawImage(bitmap,0,0);bitmap.close();const pixels=new Uint8Array(ctx.getImageData(0,0,can.width,can.height).data.buffer);
 if(can.width!==768||can.height!==834)throw Error('Geometry and atlas versions do not match');
 can.width=can.height=1;
 return {meta,pixels};
}
export function makeWoodSites(raw,spec,classes,tail,stand,{meta}){

 const roof=wetRootMask(tail,'riisa',meta);
 const grain=new Uint8Array(512*512);let seed=3104;for(let i=0;i<grain.length;i++){seed=(Math.imul(1664525,seed)+1013904223)>>>0;grain[i]=seed>>>24;}
 const habitat=(u,v)=>classes[studyCell(15+18*u,51+9*v)]||0;
 const floor=(u,v)=>{const a=(15+18*u-spec.w)/(spec.e-spec.w),b=(51+9*v-spec.s)/(spec.n-spec.s);return a>.02&&a<.98&&b>.02&&b<.98?localHeight(raw,spec,a,b,spec.base,1):NaN;};
 const canopy={code:(u,v)=>stand?.[standCell(u,v)]||0};const siteCache=new Map();
 const field=treeField({grain,meta,floor,canopy,cover:habitat,habitat:()=>habitat,footprints:()=>roof?{mask:roof}:null});
 const cells=new Float32Array(2*groveCapacity),none=new Uint8Array(1);
 const template=woodlandTemplate();let lastCamera,lastLens,lastDense,sites;
 function instances(camera,dense=false){
   const [lon,lat,height,yaw,,,refLat]=camera,view=woodView(camera);
   if(lastCamera&&lastDense===dense&&Math.abs(view.aspect-lastLens.aspect)<1e-8&&Math.abs(view.tan-lastLens.tan)<1e-8&&Math.abs(view.yaw-lastLens.yaw)<.09&&Math.abs(view.roll-lastLens.roll)<.05&&Math.abs(lon-lastCamera[0])*58000<18&&Math.abs(lat-lastCamera[1])*111195<18&&Math.abs(height-lastCamera[2])<12&&Math.abs(view.pitch-lastLens.pitch)<.07)return sites;
   const meterX=111195*Math.cos(refLat*Math.PI/180),u=(lon-15)/18,v=(lat-51)/9;
   const sx=1000/(18*meterX),sy=1000/(9*111195),radius=1.2;
   const count=visibleGroves(cells,none,1,1,u,v,sx,sy,view.yaw,view.pitch,view.roll,Math.max(2.16,view.aspect*1.10),height,radius+.07,habitat);
   const list=[];let wet=0,nontree=0,far=0,culled=0;
   const clip=camera.slice(9),sn=Math.sin(yaw),cs=Math.cos(yaw);
   const planes=[];for(const i of [0,1,2])for(const sign of [-1,1]){
     const a=clip[3]+sign*clip[i],b=clip[7]+sign*clip[i+4],c=clip[11]+sign*clip[i+8],d=clip[15]+sign*clip[i+12];
     const norm=Math.hypot(a,b,c);planes.push([a,b,c,d,norm]);}
   function inView(e,n,h,r){
     const x=e*cs-n*sn,z=-e*sn-n*cs,y=h-height;
     const guard=r+25+.13*Math.hypot(x,y,z);
     return planes.every(([a,b,c,d,scale])=>a*x+b*y+c*z+d>=-scale*guard);
   }
   for(let i=0;i<count;i++){const a=cells[2*i],b=cells[2*i+1],i0=Math.floor(a*31000),j0=Math.floor(b*28000),mask=roof?.(i0,j0)||0;
     const east=(15+18*a-lon)*meterX,north=(51+9*b-lat)*111195,g=floor(a,b);
     if(!Number.isFinite(g))continue;
     const seed=standSeed(a,b,grain),code=canopy.code(a,b);if(code===1)continue;const height0=seed.height;seed.height=canopyMetres(code,height0);const above=height-g,meters=Math.hypot(east,north,above);
     if(!dense&&!mask&&meters>=260){
       if(!inView(east,north,g+seed.height*.5,Math.hypot(seed.span*.72,seed.height*.50))){culled++;continue}
       list.push((15+18*a-spec.w)*meterX,g,(51+9*b-spec.s)*111195,seed.height,seed.span,-1,seed.atlas,seed.angle,0,0,0,0);far++;continue
     }
     const key=i0*28000+j0;let stems=siteCache.get(key);if(!stems){stems=calcStems(a,b,{grain,meta,floor,canopy});if(siteCache.size>=1536)siteCache.delete(siteCache.keys().next().value);siteCache.set(key,stems)}
     for(const s of stems){
       if((mask>>>s.k)&1){wet++;continue}
       if(habitat(s.u,s.v)!==10){nontree++;continue}
       if(!Number.isFinite(s.g))continue;
       if(!dense&&!inView((15+18*s.u-lon)*meterX,(51+9*s.v-lat)*111195,s.g+.5*s.H,32*Math.hypot(.1*s.R,s.H/52))){culled++;continue}
       list.push((15+18*s.u-spec.w)*meterX,s.g,(51+9*s.v-spec.s)*111195,s.H,s.R,s.sp,s.colour,s.phase,...s.arc);
     }
   }
   sites={data:new Float32Array(list),stands:count,rejectedWet:wet,rejectedNonTree:nontree,farGroups:far,culled};lastDense=dense;lastLens=view;lastCamera=camera.slice(0,5);return sites;
 }
 function physical(camera){
   const [lon,lat,eye,,,,ref]=camera,met=111195*Math.cos(ref*Math.PI/180),list=[];
   const lens=woodView(camera),view=treeFrustum(lens.yaw,lens.pitch,lens.roll,lens.aspect,lens.tan);
   const u=(lon-15)/18,v=(lat-51)/9;
   for(const {s,x,z} of field.around(u,v,35)){
     if(!Number.isFinite(s.g)||Math.hypot(x,z,s.g+.50*s.H-eye)>29)continue;
     const box=template.dims[s.sp];if(!window.testKeepHiddenStems&&!treeInView(view,x,s.g+box.centre*s.H-eye,z,box.radius*s.R,box.halfHeight*s.H))continue;
     const du=1/(18*met),dv=1/(9*111195),dx=.5*(floor(s.u+du,s.v)-floor(s.u-du,s.v)),dz=.5*(floor(s.u,s.v+dv)-floor(s.u,s.v-dv));
     list.push((15+18*s.u-spec.w)*met,s.g,(51+9*s.v-spec.s)*111195,s.H,s.R,s.sp,s.colour,s.phase,...s.arc,Number.isFinite(dx)?dx:0,Number.isFinite(dz)?dz:0,0,0);
   }return new Float32Array(list);
 }
 function geometry(){
  const v=template,V=v.part.length/4;const a=new Float32Array(V*20);
  for(let i=0;i<V;i++){let j=i*20;for(let sp=0;sp<3;sp++)for(let c=0;c<3;c++)a[j++]=v.shape[sp][3*i+c];
  for(let sp=0;sp<3;sp++){a[j++]=v.normal[sp][i*2]/127;a[j++]=v.normal[sp][i*2+1]/127}
  for(let c=0;c<4;c++)a[j++]=v.part[4*i+c];}
  return {v:a,idx:new Uint16Array(v.indices)};
 }
 return {grain,instances,physical,geometry,field,floor,habitat};
}
