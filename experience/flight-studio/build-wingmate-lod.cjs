// Development only: npm install --no-save meshoptimizer@0.25.0 ; node build.cjs source.glb output.idx
// Store source vertex references, not another mesh, bone hierarchy, animation or texture.
const fs=require('node:fs')
const S=process.env.MESHOPT?require(process.env.MESHOPT).MeshoptSimplifier:require('meshoptimizer').MeshoptSimplifier
;(async()=>{await S.ready;
const raw=fs.readFileSync(process.argv[2]),n=raw.readUInt32LE(12),g=JSON.parse(raw.toString('utf8',20,20+n)),bin=28+n
function attr(i){const a=g.accessors[i],bv=g.bufferViews[a.bufferView],off=bin+(bv.byteOffset||0)+(a.byteOffset||0),klass=({5126:Float32Array,5125:Uint32Array,5123:Uint16Array,5121:Uint8Array})[a.componentType],d=({VEC2:2,VEC3:3,VEC4:4,SCALAR:1})[a.type];if(bv.byteStride&&bv.byteStride!==d*klass.BYTES_PER_ELEMENT)throw Error('interleaved input not supported');return new klass(raw.buffer,raw.byteOffset+off,a.count*d)}
const budgets=[1250,60,24,96,220,1250,1100,300,30,30,140,1250],middle=[380,24,12,24,44,240,240,90,12,12,48,175],chunks=[Buffer.from('WNG2'),Buffer.from([12,0,0,0])]
for(const [i,q] of g.meshes[0].primitives.entries()){
 const ind=new Uint32Array(attr(q.indices)),pos=attr(q.attributes.POSITION),norm=attr(q.attributes.NORMAL),uv=q.attributes.TEXCOORD_0!==undefined?attr(q.attributes.TEXCOORD_0):null
 const attrN=uv?5:3,extra=new Float32Array(pos.length/3*attrN)
 for(let v=0;v<pos.length/3;v++){extra.set(norm.subarray(v*3,v*3+3),v*attrN);if(uv)extra.set(uv.subarray(v*2,v*2+2),v*attrN+3)}
 const [idx,err]=S.simplifyWithAttributes(ind,pos,3,extra,attrN,uv?[.03,.03,.03,.025,.025]:[.03,.03,.03],null,budgets[i]*3,.20,[])
 const [mid,midErr]=S.simplifyWithAttributes(idx,pos,3,extra,attrN,uv?[.03,.03,.03,.025,.025]:[.03,.03,.03],null,middle[i]*3,.30,[])
 const h=Buffer.alloc(12);h.writeUInt32LE(pos.length/3);h.writeUInt32LE(idx.length,4);h.writeUInt32LE(mid.length,8)
 chunks.push(h,Buffer.from(new Uint16Array(idx).buffer),Buffer.from(new Uint16Array(mid).buffer))
 console.log(i,ind.length/3,idx.length/3,mid.length/3,midErr.toFixed(5))
}
const out=Buffer.concat(chunks);fs.writeFileSync(process.argv[3],out);console.log(out.length)
})().catch(e=>{console.error(e);process.exit(1)})
