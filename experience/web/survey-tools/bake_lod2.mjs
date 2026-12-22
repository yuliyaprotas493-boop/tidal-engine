import {readFileSync,writeFileSync} from 'node:fs';
import {gzipSync} from 'node:zlib';
import {ShapeUtils,Vector2} from '../../flight-studio/lib/three.core.min.js';
const rows=JSON.parse(readFileSync('clipped-geometry-only.json'));
const W=25.84,E=26.075,S=58.92,N=59.05,nx=(E-W)*111320*Math.cos(.5*(S+N)*Math.PI/180),nz=(N-S)*111320;
const groups=new Map;let structures=0,surveyed=0,missing=0,triangles=0;
for(const [tile,pts,center,faces] of rows){
 if(!groups.has(tile))groups.set(tile,{pos:[],cent:[],idx:[]});const g=groups.get(tile);
 const base=g.pos.length/3;for(const p of pts){g.pos.push(...p);g.cent.push(...center)}
 function tri(a,b,c){if(a!==b&&a!==c&&b!==c){g.idx.push(base+a,base+b,base+c);triangles++}}
 for(const face of faces){
  if(face.length<3||face.every(i=>pts[i][1]<3.25/128*65535))continue;
  if(face.length===3){tri(...face);continue}
  // Project to the polygon's largest physical normal, so both vertical
  // facades and non-convex pitched roof polygons triangulate correctly.
  const normals=[0,0,0],pp=face.map(i=>[pts[i][0]*nx/65535,pts[i][1]*128/65535,pts[i][2]*nz/65535]);
  for(let i=0;i<pp.length;i++){const a=pp[i],b=pp[(i+1)%pp.length];for(let k=0;k<3;k++){const p=(k+1)%3,q=(k+2)%3;normals[k]+=(a[p]-b[p])*(a[q]+b[q])}}
  const drop=normals.map(Math.abs).indexOf(Math.max(...normals.map(Math.abs)));
  const xy=pp.map(p=>new Vector2(p[(drop+1)%3],p[(drop+2)%3]));
  for(const t of ShapeUtils.triangulateShape(xy,[]))tri(...t.map(i=>face[i]));
 }structures++;surveyed++;
}
const doc={asset:{version:'2.0',generator:'Estonian Land and Spatial Development Board: Jarva public Geo3D LOD2, local teaching area; projected surveyed shapes on simulated ground base'},extensionsUsed:['KHR_mesh_quantization'],extensionsRequired:['KHR_mesh_quantization'],scene:0,scenes:[{nodes:[]}],nodes:[],meshes:[],materials:[{doubleSided:true}],accessors:[],bufferViews:[],buffers:[]};
let size=0;const chunks=[];
function acc(v,components,type,position=false){
 const data=Buffer.from(new Uint16Array(v).buffer),a={bufferView:doc.bufferViews.length,componentType:5123,count:v.length/components,type};
 if(components>1)a.normalized=true;
 if(position){
  a.min=Array(components).fill(65535);a.max=Array(components).fill(0);
  for(let i=0;i<v.length;i++){const k=i%components;a.min[k]=Math.min(a.min[k],v[i]);a.max[k]=Math.max(a.max[k],v[i]);}
 }
 // Buffer stride of 8 bytes for quantized POSITION as required by core glTF.
 let raw=data;
 if(position){raw=Buffer.alloc(a.count*8);for(let i=0;i<a.count;i++)data.copy(raw,i*8,i*6,i*6+6)}
 doc.bufferViews.push({buffer:0,byteOffset:size,byteLength:raw.length,...(position?{byteStride:8}:{})});
 chunks.push(raw);size+=raw.length;if(size%4){let p=Buffer.alloc(4-size%4);chunks.push(p);size+=p.length}
 doc.accessors.push(a);return doc.accessors.length-1;
}
for(const [tile,g] of groups){
 if(!g.idx.length)continue;
 if(g.pos.length/3>65535)throw Error('tile too large');
 const mesh=doc.meshes.length;doc.nodes.push({mesh,name:'site_'+tile,scale:[nx,128,nz],translation:[-nx/2,-3,-nz/2]});doc.scenes[0].nodes.push(mesh);
 const attrs={POSITION:acc(g.pos,3,'VEC3',true),TEXCOORD_0:acc(g.cent,2,'VEC2')};doc.meshes.push({primitives:[{attributes:attrs,indices:acc(g.idx,1,'SCALAR'),material:0}]});
}
doc.buffers.push({byteLength:size});let json=Buffer.from(JSON.stringify(doc));if(json.length%4)json=Buffer.concat([json,Buffer.alloc(4-json.length%4,32)]);
const a=Buffer.alloc(20),b=Buffer.alloc(8);a.write('glTF');a.writeUInt32LE(2,4);a.writeUInt32LE(28+json.length+size,8);a.writeUInt32LE(json.length,12);a.write('JSON',16);b.writeUInt32LE(size);b.write('BIN\0',4);
const blob=Buffer.concat([a,json,b,...chunks]);const gz=gzipSync(blob,{level:9});writeFileSync('tutorial-villages.glb.gz',gz);
console.log({structures,surveyed,missing,triangles,tiles:groups.size,file:blob.length,gz:gz.length});
