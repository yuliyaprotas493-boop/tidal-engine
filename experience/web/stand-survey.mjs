// Public 2023 survey of *stand* canopy, not individual tree or historical bird measurements.
// Backend-neutral catalogue rows grow northwards in the same seeded producer grid.
import {studyLoader} from './study-cover.mjs'
export const STAND=Object.freeze({west:24.958,south:58.479,east:24.998,north:58.503,i0:17149,j0:23267,width:70,height:76,sha256:'fc2b17a7227cb2a8ad5000f07402f27b29f938fe5fe120be7d85a3cd34376112'})
export function standCell(u,v){const x=Math.floor(u*31000)-STAND.i0,y=Math.floor(v*28000)-STAND.j0
 return x>=0&&x<STAND.width&&y>=0&&y<STAND.height?y*STAND.width+x:-1}
export const canopyMetres=(code,fallback)=>code>1?(code-1)*.25:code===1?0:fallback
const region={size:STAND.width*STAND.height,cell:(lon,lat)=>standCell((lon-15)/18,(lat-51)/9),
 near:(lon,lat,m)=>lon>=STAND.west-m/58200&&lon<=STAND.east+m/58200&&lat>=STAND.south-m/111320&&lat<=STAND.north+m/111320}
export async function readStandCodes(signal){
 const embedded=globalThis.maps?.riisaCanopy
 if(!embedded&&(/^(file|data|blob):/.test(import.meta.url)||globalThis.maps))throw Error('Canopy not bundled')
 const r=await fetch(embedded||new URL('./riisa-canopy-2023.bin',import.meta.url),{signal,credentials:'omit',referrerPolicy:'no-referrer'})
 if(!r.ok)throw Error('Public canopy unavailable')
 const a=new Uint8Array(await r.arrayBuffer())
 if(a.length!==region.size)throw Error('Wrong canopy dimensions')
 const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',a)),x=>x.toString(16).padStart(2,'0')).join('')
 if(digest!==STAND.sha256)throw Error('Unknown canopy revision')
 return a
}
export function standSurvey(allowed,onStaged,loader=readStandCodes,clock,handoff=null){
 let active=null,revision=0
 const state=studyLoader(allowed,loader,data=>{active=data;revision++},clock,onStaged,region,handoff)
 return {update:state.update,dispose:state.dispose,get active(){return active!==null},get revision(){return revision},
   code(u,v){if(!active)return 0;const k=standCell(u,v);return k<0?0:active[k]}}
}
