const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path')
test('in the reconstructed wingbeat the head moves less than the trunk, but is not frozen',async()=>{
 const T=await import('../experience/flight-studio/lib/three.module.min.js')
 const file=fs.readFileSync(path.join(__dirname,'../experience/flight-studio/models/white-fronted-goose.glb'))
 const n=file.readUInt32LE(12),g=JSON.parse(file.subarray(20,20+n)),bin=28+n
 function read(k,width){const a=g.accessors[k],v=g.bufferViews[a.bufferView];assert.equal(a.componentType,5126)
  return new Float32Array(file.buffer,file.byteOffset+bin+(v.byteOffset||0)+(a.byteOffset||0),a.count*width)}
 const clip=g.animations.find(a=>a.name==='FlightBeat'),track=new Map(),parents=new Map()
 for(const c of clip.channels){const s=clip.samplers[c.sampler],width=c.target.path==='rotation'?4:3
  track.set(c.target.node+'/'+c.target.path,{v:read(s.output,width),width,frames:g.accessors[s.input].count})}
 for(const [i,a] of g.nodes.entries())for(const j of a.children||[])parents.set(j,i)
 const skin=g.skins[0],inv=read(skin.inverseBindMatrices,16),probe=[['head',[0,.1516,-.319]],['spine',[0,.129,.097]]]
 const ids=probe.map(([name])=>g.nodes.findIndex(n=>n.name===name)),samples=[[],[]],count=track.get(ids[0]+'/rotation').frames
 for(let f=0;f<count;f++){
  const cache=new Map()
  function mat(i){
   if(cache.has(i))return cache.get(i)
   const value=(k,def)=>{const q=track.get(i+'/'+k);return q?q.v.subarray(f*q.width,(f+1)*q.width):g.nodes[i][k]||def}
   const m=new T.Matrix4().compose(new T.Vector3().fromArray(value('translation',[0,0,0])),
    new T.Quaternion().fromArray(value('rotation',[0,0,0,1])),new T.Vector3().fromArray(value('scale',[1,1,1])))
   if(parents.has(i))m.premultiply(mat(parents.get(i)));cache.set(i,m);return m
  }
  ids.forEach((i,p)=>{const v=new T.Vector3(...probe[p][1]);samples[p].push(v.applyMatrix4(new T.Matrix4().fromArray(inv,16*skin.joints.indexOf(i))).applyMatrix4(mat(i)).y)})
 }
 for(const x of samples)assert.ok(Math.abs(x[0]-x.at(-1))<1e-6,'open beat loop')
 const [head,trunk]=samples.map(x=>Math.max(...x)-Math.min(...x))
 assert.ok(trunk>.01&&head>.001&&head<trunk*.75,'expected a living, partly stabilized head, not a rigid or exaggerated bounce')
})
