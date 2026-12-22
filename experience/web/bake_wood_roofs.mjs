// Developer-side bake. No GIS service, external asset, user location or private file.
import {readFileSync,writeFileSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {execFileSync} from 'node:child_process'
import {gunzipSync,gzipSync} from 'node:zlib'
import {createHash} from 'node:crypto'
import {seedCell,calcStems} from './tree-sites.mjs'
import {roofIndex} from './passage-roofs.mjs'
const dir=new URL('./',import.meta.url),file=n=>new URL(n,dir)
const glb=gunzipSync(readFileSync(file('tutorial-villages.glb.gz'))),jl=glb.readUInt32LE(12),doc=JSON.parse(glb.subarray(20,20+jl)),bin=glb.subarray(28+jl)
const meta=execFileSync('python3',['-c',"from PIL import Image;import sys;sys.stdout.buffer.write(Image.open(sys.argv[1]).convert('RGBA').crop((0,0,416,2)).tobytes())",fileURLToPath(file('woodland.webp'))])
function attribute(id){
 const a=doc.accessors[id],v=doc.bufferViews[a.bufferView],d={SCALAR:1,VEC2:2,VEC3:3}[a.type],b=a.componentType===5123?2:a.componentType===5125?4:0
 if(!d||!b||v.buffer!==0)throw Error('unsupported surveyed glTF input layout')
 const result=new Uint32Array(a.count*d),start=(v.byteOffset||0)+(a.byteOffset||0),stride=v.byteStride||b*d
 for(let i=0;i<a.count;i++)for(let j=0;j<d;j++)result[i*d+j]=bin.readUIntLE(start+i*stride+j*b,b)
 return result
}
const XYZ=[],UV=[],I=[],groups=[];let vn=0
for(const m of doc.meshes)for(const p of m.primitives){
 const a=attribute(p.attributes.POSITION),u=attribute(p.attributes.TEXCOORD_0),i=attribute(p.indices)
 groups.push({start:I.length,count:i.length});for(const x of a)XYZ.push(x);for(const x of u)UV.push(x);for(const x of i)I.push(vn+x);vn+=a.length/3
}
const pos=Uint16Array.from(XYZ),idx=Uint32Array.from(I),query=roofIndex(pos,Uint16Array.from(UV),idx,groups)
const W=25.84,E=26.075,S=58.92,N=59.05,mx=(E-W)*111320*Math.cos((S+N)*Math.PI/360),mz=(N-S)*111320,unit=12,cols=Math.ceil(mx/unit),rows=Math.ceil(mz/unit),cells=new Uint8Array(Math.ceil(cols*rows/8))
for(let k=0;k<idx.length;k+=3){
 const a=3*idx[k],b=3*idx[k+1],c=3*idx[k+2],x=[pos[a],pos[b],pos[c]],z=[pos[a+2],pos[b+2],pos[c+2]]
 if(Math.abs((z[1]-z[2])*(x[0]-x[2])+(x[2]-x[1])*(z[0]-z[2]))<=2)continue
 for(let j=Math.floor(Math.min(...z)*mz/65535/unit);j<=Math.floor(Math.max(...z)*mz/65535/unit)&&j<rows;j++)
 for(let i=Math.floor(Math.min(...x)*mx/65535/unit);i<=Math.floor(Math.max(...x)*mx/65535/unit)&&i<cols;i++){const id=j*cols+i;cells[id>>>3]|=1<<(id&7)}
}
function near(u,v,r){
 const x=(15+18*u-W)/(E-W)*mx/unit,z=(N-51-9*v)/(N-S)*mz/unit,half=r/unit
 for(let j=Math.max(0,Math.floor(z-half));j<=Math.min(rows-1,Math.floor(z+half));j++)for(let i=Math.max(0,Math.floor(x-half));i<=Math.min(cols-1,Math.floor(x+half));i++){const id=j*cols+i;if(cells[id>>>3]&(1<<(id&7)))return true}
 return false
}
const zero=()=>0,grain=new Uint8Array(512*512);for(let i=0,s=3104;i<grain.length;i++){s=(Math.imul(1664525,s)+1013904223)>>>0;grain[i]=s>>>24}
const cfg={floor:zero,grain,meta},i0=Math.floor((W-15)*31000/18)-3,i1=Math.ceil((E-15)*31000/18)+3,j0=Math.floor((S-51)*28000/9)-3,j1=Math.ceil((N-51)*28000/9)+3,width=i1-i0+1,keys=[],values=[]
for(let j=j0;j<=j1;j++)for(let i=i0;i<=i1;i++){
 const [u,v]=seedCell(i,j);if(!near(u,v,52))continue
 let mask=0;for(const t of calcStems(u,v,cfg))if(near(t.u,t.v,0)&&query(t.u,t.v,zero)!==null)mask|=1<<t.k
 if(mask){keys.push((j-j0)*width+i-i0);values.push(mask)}
}
const header=Buffer.alloc(456);header.write('TWF1');header.writeUInt32LE(1,4);createHash('sha256').update(glb).digest().copy(header,8)
for(let i=0;i<208;i++){header[40+2*i]=meta[1664+8*i];header[41+2*i]=meta[1665+8*i]}
const words=Buffer.alloc(24+keys.length*8);[i0,j0,width,j1-j0+1,keys.length,26].forEach((v,i)=>words.writeUInt32LE(v,i*4))
let old=0;for(let n=0;n<keys.length;n++){words.writeUInt32LE(keys[n]-old,24+4*n);old=keys[n];words.writeUInt32LE(values[n],24+keys.length*4+4*n)}
const expected=Buffer.concat([header,words]),dest=file('koeru-wood-roofs.bin.gz')
if(process.argv.includes('--write'))writeFileSync(dest,gzipSync(expected,{level:9}));else if(!gunzipSync(readFileSync(dest)).equals(expected))throw Error('woodland/roof placement changed: regenerate + review the public masks')
console.log(keys.length+' masked groves; complete surveyed bounds checked')
