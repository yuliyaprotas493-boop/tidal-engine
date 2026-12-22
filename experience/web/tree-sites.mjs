// The 208 stem templates are read from the same published texture as the visual
// impostor; all authoritative near stems are georeferenced once on the CPU.
// Public teaching renderer only. Coordinates local to query: east / up / south.
const wrap=(i,n)=>((i%n)+n)%n
const normByte=x=>x/255
function h2(i,j,s){let a=Math.imul(i+s,0x45d9f3b)^Math.imul(j-s,0x27d4eb2d);a=Math.imul(a^(a>>>16),0x85ebca6b);return ((a^(a>>>13))>>>8)/16777216}
const smooth=(a,b,t)=>{const x=Math.min(1,Math.max(0,(t-a)/(b-a)));return x*x*(3-2*x)}
// Same jitter and indices as the terrain's visibleGroves cell producer.
// No heading-dependent renderer lists are used for physical movement.
export function seedCell(i,j,alpine=false){
 const jitter=(x,y)=>{let n=Math.imul(x,0x1f123bb5)^Math.imul(y,0x5f356495);n=Math.imul(n^(n>>>16),0x45d9f3b);return .005+.99*((n^(n>>>16))>>>0)/4294967296}
 return [Math.fround((i+jitter(i,j))/(alpine?4800:31000)),Math.fround((j+jitter(i+8,j+8))/(alpine?5600:28000))]
}
export function readStemRows(image){
 const c=document.createElement('canvas');c.width=416;c.height=2
 const ctx=c.getContext('2d',{willReadFrequently:true});ctx.drawImage(image,0,0,416,2,0,0,416,2)
 const bytes=ctx.getImageData(0,0,416,2).data;return bytes
}
export function canopyGrain(grain,u,v){
 let x=(u*3.2*512)-.5,y=(v*3.2*512)-.5,i=Math.floor(x),j=Math.floor(y),a=x-i,b=y-j
 const at=(p,q)=>grain[wrap(q,512)*512+wrap(p,512)]/255
 return (at(i,j)*(1-a)+at(i+1,j)*a)*(1-b)+(at(i,j+1)*(1-a)+at(i+1,j+1)*a)*b
}
export function standSeed(u,v,grain,alpine=false){
 const i=Math.floor(u*(alpine?4800:31000)),j=Math.floor(v*(alpine?5600:28000)),stand=canopyGrain(grain,u,v)
 return {atlas:Math.floor(8*h2(i,j,17)),angle:Math.PI*2*h2(i,j,23),span:20+stand*14+h2(i,j,0)*22,height:12+stand*12+h2(i,j,4)*18}
}
export function calcStems(u,v,o){
 const {alpine=false,grain,meta,floor}=o,s=standSeed(u,v,grain,alpine)
 const lat=alpine?48.4+1.8*v:51+9*v,sx=1/((alpine?266868:2001510)*Math.cos(lat*Math.PI/180)),sy=1/(alpine?200151:1000755)
 const i=Math.floor(u*(alpine?4800:31000)),j=Math.floor(v*(alpine?5600:28000))
 const sZ=alpine?1-smooth(1270,1480,floor(u,v)+canopyGrain(grain,u,v)*72):1,cs=Math.cos(s.angle),sn=Math.sin(s.angle),stems=[]
 if(sZ<=.015)return stems
 for(let k=0;k<26;k++){
  const a=(416+2*(26*s.atlas+k))*4
  const x=(normByte(meta[a])-.5)*s.span*sZ,z=(normByte(meta[a+1])-.5)*s.span*sZ
  const du=(cs*x-sn*z)*sx,dv=(sn*x+cs*z)*sy,U=u+du,V=v+dv
  const H=s.height*sZ*normByte(meta[a+2]),R=s.span*sZ*normByte(meta[a+4]),sp=Math.round(2*normByte(meta[a+5])),v2=normByte(meta[a+6])
  if(!(H>.2&&R>.005))continue
  const arcAt=(150+26*s.atlas+k)*4
  stems.push({u:U,v:V,g:floor(U,V)-.37,H,R,sp,phase:s.angle+.79*k+.65*v2,colour:v2,id:i+','+j+':'+k,k,
   arc:[0,1,2,3].map(q=>normByte(meta[arcAt+q]))})
 }
 return stems
}
// Caller owns sampleSource: return coded tree cover only from the same
// source used to draw; return 0 if unavailable. Cache only geometry, never
// pin an unverified/old land class when a finer tile arrives.
export function treeField(options){
 const {alpine=false,cover}=options,C=alpine?4800:31000,D=alpine?5600:28000
 const cache=new Map(),masks=new Map()
 function cached(i,j,U,V){
  const key=i+':'+j;let stems=cache.get(key);
  if(!stems){stems=calcStems(U,V,options);if(cache.size>=256)cache.delete(cache.keys().next().value);cache.set(key,stems)}
  return stems
 }
 // The root centre matters. A crown can grow naturally across a roof edge.
 // The returned 26-bit mask is the single renderer + collision contract.
 let fineRevision=null
 const habitatMasks=new Map()
 function habitatMask(U,V,i=Math.floor(U*C),j=Math.floor(V*D)){
  // Root locations are procedural. Only place them in surveyed tree-cover cells;
  // a canopy at the water margin can still overhang the shore.
  const f=options.habitat?.()
  if(f!==fineRevision){habitatMasks.clear();fineRevision=f}
  if(!f||!f(U,V))return 0
  const key=i+':'+j;if(habitatMasks.has(key))return habitatMasks.get(key)
  let bits=0
  for(const tree of cached(i,j,U,V)){const k=f(tree.u,tree.v);if(k&&k!==10)bits|=1<<tree.k}
  if(habitatMasks.size>=512)habitatMasks.delete(habitatMasks.keys().next().value)
  habitatMasks.set(key,bits);return bits
 }
 let lastFootprints=null
 function excluded(U,V,i=Math.floor(U*C),j=Math.floor(V*D)){
  const f=options.footprints?.();if(!f)return 0
  if(f.mask)return f.mask(i,j)
  if(f!==lastFootprints){masks.clear();lastFootprints=f}
  const key=i+':'+j;if(masks.has(key))return masks.get(key)
  let bits=0
  if(f.near(U,V))for(const stem of cached(i,j,U,V))if(f.contains(stem.u,stem.v))bits|=1<<stem.k
  if(masks.size>=16384)masks.delete(masks.keys().next().value);
  masks.set(key,bits);return bits
 }
 function around(u,v,reach=85){
  const lat=alpine?48.4+1.8*v:51+9*v,wx=(alpine?266868:2001510)*Math.cos(lat*Math.PI/180),wy=(alpine?200151:1000755)
  const radius=reach+41,cx=Math.floor(u*C),cy=Math.floor(v*D),dx=Math.ceil(radius*C/wx)+1,dy=Math.ceil(radius*D/wy)+1,out=[]
  for(let j=cy-dy;j<=cy+dy;j++)for(let i=cx-dx;i<=cx+dx;i++){
   const [U,V]=seedCell(i,j,alpine),key=i+':'+j
   if(((U-u)*wx)**2+((V-v)*wy)**2>radius**2||cover(U,V)!==10)continue
   const stems=cached(i,j,U,V),omitted=excluded(U,V,i,j)|habitatMask(U,V,i,j)
   for(const s of stems){if((omitted>>>s.k)&1)continue;const x=(s.u-u)*wx,z=(v-s.v)*wy;if(x*x+z*z<=(reach+2)**2)out.push({s,x,z})}
  }return out
 }
 return {around,excluded,habitatMask,clear(){cache.clear();masks.clear();habitatMasks.clear()}}
}
// The four (eight/nine-sided) trunk ring centres/radii match the geometry
// generated in youngWood, rotated by each actual stem phase. Tapered collision
// circumscribes its n-gon rather than pretending leaves are solid.
const shapeCache=new WeakMap()
export function trunkSegments(site,x,z){
 let raw=shapeCache.get(site);if(!raw){raw=buildSolid(site);shapeCache.set(site,raw)}
 const out=new Array(raw.length)
 for(let j=0;j<raw.length;j++){const s=raw[j];out[j]={id:site.id,a:[s.a[0]+x,s.a[1],s.a[2]+z],b:[s.b[0]+x,s.b[1],s.b[2]+z],ra:s.ra,rb:s.rb,part:s.part}}
 return out
}
function buildSolid(site){
 const x=0,z=0
 const {H,R,g,sp,phase,id}=site,cs=Math.cos(phase),sn=Math.sin(phase)
 function ring(q){const t=q/4;let a,h,b
  if(sp===2){a=.085*Math.sin(t*3.8)*t+.090*t*t;h=t*.82-.043;b=-.061*Math.sin(4.7*t)*t+.045*t*t}
  else{a=.035*sp*t*Math.cos(q*.4);h=t-(q===0?.070:0);b=.035*sp*t*Math.sin(q*.4)}
  const east=R*(cs*a-sn*b),north=R*(sn*a+cs*b)
  return [x+east,g+h*H,z-north]
 }
 const segments=[]
 for(let q=0;q<4;q++)segments.push({id,a:ring(q),b:ring(q+1),ra:.057*(1-q*.23)*R,rb:.057*(1-(q+1)*.23)*R})
 // Five rising primary forks of the birch are solid structural wood as well.
 // Do not make terminal twigs, optical leaf sprays, or entire canopies solid.
 if(sp===2){
  const g1=i=>{const x=Math.sin(i*129.441+17.4)*4738.9;return x-Math.floor(x)}
  const put=(u,y,v)=>[x+R*(cs*u-sn*v),g+H*y,z-R*(sn*u+cs*v)]
  for(let j=0;j<5;j++){
   const a=.23+.30*g1(18+j),ax=.085*Math.sin(a*3.8)*a+.090*a*a,ay=a*.82-.043,az=-.061*Math.sin(4.7*a)*a+.045*a*a
   const th=j*2.39996+.70*(g1(49+j)-.5),hh=.85+.13*g1(72+j)-ay
   const P=t=>{const r=(.56+.37*g1(115+j))*(t*.69+t*t*.31),phi=th+.25*(g1(j+29)-.5)*t*t
    return put(ax+r*Math.cos(phi),ay+hh*t,az+r*Math.sin(phi))}
   for(let q=0;q<8;q++){const t=q/8,v=(q+1)/8,ra=.039*(1-.88*t)*R,rb=.039*(1-.88*v)*R;
    if(ra<.055)break
    segments.push({id,a:P(t),b:P(v),ra,rb,part:'birch-leader-'+j})}
  }
 }
 return segments
}

// Camera-space exact side planes for the actual YXZ heading/look, pitch, roll.
// Tree bounds enclose every mesh vertex after its per-instance rotation & scale.
// Returns null (draw all) when no projection is known. This never culls physics.
export function treeFrustum(heading,pitch,roll,aspect,halfTan=Math.tan(.33),out=new Float64Array(16)){
 if(![heading,pitch,roll,aspect,halfTan].every(Number.isFinite)||aspect<=0||halfTan<=0)return null
 const sh=Math.sin(heading),ch=Math.cos(heading),cp=Math.cos(pitch),sp=Math.sin(pitch),cr=Math.cos(roll),sr=Math.sin(roll)
 const forward=[sh*cp,sp,-ch*cp],right=[ch*cr-sh*sp*sr,cp*sr,sh*cr+ch*sp*sr]
 const up=[-ch*sr-sh*sp*cr,cp*cr,-sh*sr+ch*sp*cr]
 for(let i=0;i<4;i++){
  const axis=i<2?right:up,t=(i<2?aspect:1)*halfTan,k=i%2?-1:1,j=4*i
  out[j]=t*forward[0]+k*axis[0];out[j+1]=t*forward[1]+k*axis[1];out[j+2]=t*forward[2]+k*axis[2]
  out[j+3]=Math.hypot(out[j],out[j+2])
 }
 return out
}
export function treeInView(p,x,y,z,r,halfH){
 if(!p)return true
 for(let i=0;i<16;i+=4){
  // Thickness margin accounts for float transforms/subpixel raster coverage.
  if(p[i]*x+p[i+1]*y+p[i+2]*z+r*p[i+3]+(halfH+.04)*Math.abs(p[i+1])<-.065)return false
 }
 return true
}
