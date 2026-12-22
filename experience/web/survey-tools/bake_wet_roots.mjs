// Bake optional sparse limits for procedural roots using the same atlas template positions
// as the renderer. No tree is removed merely because its *crown* overhangs a river bank.
import {readFileSync,writeFileSync} from 'node:fs'
import {resolve,dirname} from 'node:path'
import {fileURLToPath} from 'node:url'
import {execFileSync} from 'node:child_process'
import {gunzipSync,gzipSync} from 'node:zlib'
import {createHash} from 'node:crypto'
import {seedCell,calcStems} from '../tree-sites.mjs'
import {sheets,decodeRows,mappedWater} from '../survey-ground.mjs'
const web=resolve(dirname(fileURLToPath(import.meta.url)),'..'),dest=process.argv[2]||web
const meta=execFileSync('python3',['-c',"from PIL import Image;import sys;sys.stdout.buffer.write(Image.open(sys.argv[1]).convert('RGBA').crop((0,0,416,2)).tobytes())",resolve(web,'woodland.webp')])
const grain=new Uint8Array(512*512);for(let i=0,s=3104;i<grain.length;i++){s=(Math.imul(1664525,s)+1013904223)>>>0;grain[i]=s>>>24}
for(const s of sheets){
 const target=resolve(dest,s.key+'-ground.bin.gz'),raw=gunzipSync(readFileSync(target)).subarray(0,2*s.W*s.H),rg=decodeRows(Uint8Array.from(raw),s)
 const cfg={floor:()=>0,grain,meta},i0=Math.floor(s.x*31000)-3,i1=Math.ceil((s.x+1/s.ix)*31000)+3,j0=Math.floor(s.y*28000)-3,j1=Math.ceil((s.y+1/s.iy)*28000)+3
 const w=i1-i0+1,h=j1-j0+1,keys=[],bits=[];let roots=0
 for(let j=j0;j<=j1;j++)for(let i=i0;i<=i1;i++){
  const [u,v]=seedCell(i,j);let mask=0
  for(const t of calcStems(u,v,cfg))if(mappedWater(rg,s,t.u,t.v)){mask|=1<<t.k;roots++}
  if(mask){keys.push((j-j0)*w+i-i0);bits.push(mask)}
 }
 const n=keys.length,header=Buffer.alloc(480+8*n)
 header.write('TWF1');header.writeUInt32LE(1,4)
 const tag=createHash('sha256').update(raw.subarray(s.W*s.H)).digest();tag.copy(header,8)
 for(let i=0;i<208;i++){header[40+2*i]=meta[1664+8*i];header[41+2*i]=meta[1665+8*i]}
 ;[i0,j0,w,h,n,26].forEach((x,i)=>header.writeUInt32LE(x,456+4*i))
 let prev=0;for(let i=0;i<n;i++){header.writeUInt32LE(keys[i]-prev,480+4*i);prev=keys[i];header.writeUInt32LE(bits[i],480+4*(n+i))}
 const out=gzipSync(Buffer.concat([raw,header]),{level:9});writeFileSync(target,out)
 console.log(s.key,'groves',n,'roots',roots,'shoreSHA256',tag.toString('hex'),'file bytes',out.length,'fileSHA256',createHash('sha256').update(out).digest('hex'))
}
