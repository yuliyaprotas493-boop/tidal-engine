// Optional, public-web CPU backend; nothing here renders, changes animation time or fetches bird data.
const J=62,F=41,A=8;
let compiled;
export async function openPoseGroup(clips){
 const url=new URL('./wingmate-pose.wasm',import.meta.url);
 compiled??=fetch(url).then(async r=>{
  if(!r.ok)throw Error('optional pose resource unavailable');
  return WebAssembly.compile(await r.arrayBuffer());
 });
 return createPoseGroup((await WebAssembly.instantiate(await compiled)).exports,clips);
}
export function createPoseGroup(w,clips){
 if(w.capacity()!==J*A||clips.length!==2)throw Error('incompatible pose ABI');
 const buf=w.memory.buffer,parents=new Int32Array(buf,w.ptr(0),A*J),ids=new Uint32Array(buf,w.ptr(1),A*J),
 inv=new Float64Array(buf,w.ptr(3),A*J*16),roots=new Float64Array(buf,w.ptr(4),A*J*16),
 out=new Float32Array(buf,w.ptr(5),A*J*16),rows=new Float32Array(buf,w.anim_ptr(0),2*F*J*10),
 times=new Float32Array(buf,w.anim_ptr(1),2*F),param=new Float64Array(buf,w.anim_ptr(2),A*3);
 const slots=new Map();let template=null,pending=0,failed=false;
 function order(sk){
  if(sk.bones.length!==J||sk.boneInverses.length!==J)throw Error('rig size');
  const originals=new Map(sk.bones.map((b,i)=>[b,i])),seen=new Map(),sorted=[],visiting=new Set();
  function insert(b){
   if(seen.has(b))return seen.get(b);
   if(visiting.has(b)||!b.parent||b.children.some(c=>!originals.has(c)))throw Error('unsupported attached/cyclic bone');
   visiting.add(b);const parent=originals.has(b.parent)?insert(b.parent):-1;visiting.delete(b);
   const i=sorted.length;seen.set(b,i);sorted.push({b,parent,i:originals.get(b)});return i;
  }
  sk.bones.forEach(insert);return sorted;
 }
 function upload(sorted){
  for(let c=0;c<2;c++){
   const clip=clips[c],first=clip?.tracks?.[0]?.times,map=new Map(clip?.tracks?.map(t=>[t.name,t]));
   if(clip.name!==['FlightBeat','FlightGlide'][c]||first?.length!==F||first[0]!==0||first[F-1]!==clip.duration||map.size!==J*3||
      !first.every((v,i)=>Number.isFinite(v)&&(!i||v>first[i-1])))throw Error('incompatible flight clip');
   times.set(first,c*F);
   for(let j=0;j<J;j++){
    let off=0;
    for(const [key,n] of [['position',3],['quaternion',4],['scale',3]]){
     const t=map.get(sorted[j].b.name+'.'+key);
     // 2301 is glTF LINEAR / Three InterpolateLinear, including its quaternion slerp.
     if(!t||t.getInterpolation()!==2301||t.times.length!==F||!t.times.every((v,i)=>v===first[i])||
        t.values.length!==F*n||!t.values.every(Number.isFinite))throw Error('unsupported animation track');
     for(let f=0;f<F;f++)rows.set(t.values.subarray(f*n,(f+1)*n),((c*F+f)*J+j)*10+off);
     off+=n;
    }
   }
  }
 }
 function bind(sk){
  if(slots.size===A)throw Error('actor limit');
  const sorted=order(sk),slot=slots.size,start=slot*J;
  if(!template){upload(sorted);template=sorted.map(({b,parent,i})=>[b.name,parent,i]);}
  else if(sorted.some(({b,parent,i},j)=>template[j][0]!==b.name||template[j][1]!==parent||template[j][2]!==i))throw Error('mixed rigs');
  const ext=[],orig=sk.update,old=sorted.map(({b})=>[b.matrixAutoUpdate,b.matrixWorldAutoUpdate]);
  sorted.forEach(({b,parent,i},j)=>{
   parents[start+j]=parent<0?-1:start+parent;ids[start+j]=start+i;inv.set(sk.boneInverses[i].elements,16*(start+j));
   if(parent<0)ext.push([start+j,b.parent]);
  });
  const o={sk,slot,ext,orig,view:out.subarray(16*start,16*(start+J)),restore(){
   sk.update=orig;sorted.forEach(({b},j)=>{[b.matrixAutoUpdate,b.matrixWorldAutoUpdate]=old[j]});
  }};
  slots.set(sk,o);
  for(const {b} of sorted){b.matrixAutoUpdate=false;b.matrixWorldAutoUpdate=false}
  sk.update=function(){if(failed)return orig.call(sk);flush()};
  return o;
 }
 function disable(){failed=true;for(const o of slots.values())o.restore();pending=0}
 function flush(){
  if(!pending)return;
  const mask=pending;pending=0;
  for(const o of slots.values())if(mask&(1<<o.slot))for(const [j,p] of o.ext)roots.set(p.matrixWorld.elements,16*j);
  if(w.animate(slots.size,mask)!==slots.size*J){disable();return}
  for(const o of slots.values())if(mask&(1<<o.slot)){
   o.sk.boneMatrices.set(o.view);
   if(o.sk.boneTexture)o.sk.boneTexture.needsUpdate=true;
  }
 }
 return {warm(sk){
  if(failed)return false;
  try{if(!template){const sorted=order(sk);upload(sorted);template=sorted.map(({b,parent,i})=>[b.name,parent,i])}return true}
  catch{disable();return false}
 },pose(sk,beat,glide,weight){
  if(failed)return false;
  if(!Number.isFinite(beat)||!Number.isFinite(glide)||!Number.isFinite(weight)||weight<0||weight>1){disable();return false}
  try{const o=slots.get(sk)||bind(sk);const i=o.slot*3;param[i]=beat;param[i+1]=glide;param[i+2]=weight;pending|=1<<o.slot;return true}
  catch{disable();return false}
 },dispose:disable};
}
