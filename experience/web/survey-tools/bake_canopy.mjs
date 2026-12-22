// Reproject public Riisa summer 2023 ALS study first. Never read a private bird file.
// Fixed template centres bind the full grove, not just the 16 m cell under its anchor.
import {readFileSync,writeFileSync} from 'node:fs'
import {execFileSync} from 'node:child_process'
import {gunzipSync} from 'node:zlib'
import {createHash} from 'node:crypto'
import {fileURLToPath} from 'node:url'
import {seedCell,standSeed,calcStems} from '../tree-sites.mjs'
const url=n=>fileURLToPath(new URL(n,import.meta.url)), cfg=[24.958,58.479,24.998,58.503], C=31000,D=28000
const bytes=gunzipSync(readFileSync(process.argv[2])),W=146,H=167
if(bytes.length!==2*W*H)throw Error('Wrong source layout')
const sha=b=>createHash('sha256').update(b).digest('hex')
const meta=execFileSync('python3',['-c',"from PIL import Image;import sys;sys.stdout.buffer.write(Image.open(sys.argv[1]).convert('RGBA').crop((0,0,416,2)).tobytes())",url('../woodland.webp')])
const grain=new Uint8Array(512*512);for(let i=0,s=3104;i<grain.length;i++){s=(Math.imul(1664525,s)+1013904223)>>>0;grain[i]=s>>>24}
const i0=Math.floor(C*(cfg[0]-15)/18),i1=Math.ceil(C*(cfg[2]-15)/18)
const j0=Math.floor(D*(cfg[1]-51)/9),j1=Math.ceil(D*(cfg[3]-51)/9),nx=i1-i0,ny=j1-j0,raw=Buffer.alloc(nx*ny)
const at=(u,v)=>{const i=Math.floor((15+18*u-cfg[0])/(cfg[2]-cfg[0])*W),j=Math.floor((cfg[3]-51-9*v)/(cfg[3]-cfg[1])*H)
 return i<0||i>=W||j<0||j>=H?-1:2*(j*W+i)}
const quant=(a,q)=>a.sort((x,y)=>x-y)[Math.ceil(q*a.length)-1]
let tall=0,clear=0,unknown=0
for(let j=j0;j<j1;j++)for(let i=i0;i<i1;i++){
 const [u,v]=seedCell(i,j),s=standSeed(u,v,grain),trees=calcStems(u,v,{grain,meta,floor:()=>0})
 const observed=[],relative=[],fractions=[]
 for(const t of trees){const k=at(t.u,t.v);if(k<0||!bytes[k])continue
   observed.push((bytes[k]-1)*.25);relative.push(t.H/s.height);fractions.push(bytes[k+1]/255)}
 const ix=(j-j0)*nx+(i-i0)
 // Do not guess an unknown river/missing flight line or remodel an edge made mostly of missing data.
 if(observed.length<Math.ceil(.85*trees.length)||!observed.length){unknown++;continue}
 // Only remove a grove when *all* possible roots have fully valid evidence
 // with no tall returns and no meaningful overstory. No-data is not bare ground.
 if(observed.length===trees.length&&Math.max(...observed)<2.5&&Math.max(...fractions)<.04){raw[ix]=1;clear++;continue}
 const robust=quant(observed,.85),template=quant(relative,.85)
 // Mixed or borderline plots with insufficient overstory evidence keep the old population;
 // the survey cannot identify an individual tree, species, crown, trunk or its age.
 if(robust<2.5||template<.15){unknown++;continue}
 const target=robust/template
 raw[ix]=Math.max(2,Math.min(255,1+Math.round(target*4)));tall++
}
writeFileSync(process.argv[3]||url('../riisa-canopy-2023.bin'),raw)
console.log(JSON.stringify({source:sha(bytes),atlas:sha(meta),output:sha(raw),i0,j0,nx,ny,tall,clear,unknown,bytes:raw.length}))
