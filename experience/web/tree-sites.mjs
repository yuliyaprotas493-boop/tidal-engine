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
 // The survey constrains the grove's upper canopy; atlas positions/species remain illustrative.
 const code=o.canopy?.code(u,v)||0;if(code===1)return []
 const tall=code>1?(code-1)*.25:s.height,radius=code>1?Math.max(.35,Math.min(1,Math.sqrt(tall/s.height))):1
 const sZ=alpine?1-smooth(1270,1480,floor(u,v)+canopyGrain(grain,u,v)*72):1,cs=Math.cos(s.angle),sn=Math.sin(s.angle),stems=[]
 if(sZ<=.015)return stems
 for(let k=0;k<26;k++){
  const a=(416+2*(26*s.atlas+k))*4
  const x=(normByte(meta[a])-.5)*s.span*sZ,z=(normByte(meta[a+1])-.5)*s.span*sZ
  const du=(cs*x-sn*z)*sx,dv=(sn*x+cs*z)*sy,U=u+du,V=v+dv
  const H=tall*sZ*normByte(meta[a+2]),R=radius*s.span*sZ*normByte(meta[a+4]),sp=Math.round(2*normByte(meta[a+5])),v2=normByte(meta[a+6])
  if(!(H>.2&&R>.005))continue
  const arcAt=(150+26*s.atlas+k)*4
  stems.push({u:U,v:V,g:floor(U,V)-.37,H,R,sp,standAngle:s.angle,phase:s.angle+.79*k+.65*v2,colour:v2,id:i+','+j+':'+k,k,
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
function trunkShape(site){let raw=shapeCache.get(site);if(!raw){raw=buildSolid(site);shapeCache.set(site,raw)}return raw}
export function trunkSegments(site,x,z){
 const raw=trunkShape(site),out=new Array(raw.length)
 for(let j=0;j<raw.length;j++){const s=raw[j];out[j]={id:site.id,a:[s.a[0]+x,s.a[1],s.a[2]+z],b:[s.b[0]+x,s.b[1],s.b[2]+z],ra:s.ra,rb:s.rb,part:s.part}}
 return out
}
// Exact whole-stem bounds reject a swept box before copying its many ring/fork
// segments. Keep the original segment order and world-coordinate rounding.
const trunkBounds=new WeakMap()
export function trunkCandidates(sites){
 const boxes=new Float64Array(sites.length*7),expanded=new Array(sites.length),list=[]
 for(let j=0;j<sites.length;j++){
  const {s,x,z}=sites[j],raw=trunkShape(s);let box=trunkBounds.get(raw)
  if(!box){let a=Infinity,b=-Infinity,c=Infinity,d=-Infinity,e=Infinity,f=-Infinity,rad=0
   for(const q of raw){a=Math.min(a,q.a[0],q.b[0]);b=Math.max(b,q.a[0],q.b[0]);c=Math.min(c,q.a[1],q.b[1]);d=Math.max(d,q.a[1],q.b[1]);e=Math.min(e,q.a[2],q.b[2]);f=Math.max(f,q.a[2],q.b[2]);rad=Math.max(rad,q.ra,q.rb)}
   box=[a,b,c,d,e,f,rad];trunkBounds.set(raw,box)
  }
  const k=j*7;boxes[k]=box[0]+x;boxes[k+1]=box[1]+x;boxes[k+2]=box[2];boxes[k+3]=box[3];boxes[k+4]=box[4]+z;boxes[k+5]=box[5]+z;boxes[k+6]=box[6]
 }
 function expand(j){const {s,x,z}=sites[j];return expanded[j]??=trunkSegments(s,x,z)}
 return {length:sites.length,
  // A previously cached collision module can iterate all original segments.
  *[Symbol.iterator](){for(let j=0;j<sites.length;j++)yield* expand(j)},
  candidates(from,to,r){
   const lx=Math.min(from[0],to[0]),hx=Math.max(from[0],to[0]),ly=Math.min(from[1],to[1]),hy=Math.max(from[1],to[1]),lz=Math.min(from[2],to[2]),hz=Math.max(from[2],to[2])
   list.length=0
   for(let j=0,k=0;j<sites.length;j++,k+=7){
    const pad=r+boxes[k+6]
    if(lx>boxes[k+1]+pad||hx<boxes[k]-pad||ly>boxes[k+3]+pad||hy<boxes[k+2]-pad||lz>boxes[k+5]+pad||hz<boxes[k+4]-pad)continue
    const segs=expand(j);for(let i=0;i<segs.length;i++)list.push(segs[i])
   }
   return list
  }}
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

// Shared authoring geometry. The player and opt-in wgpu path bind the same index and attributes.
export function woodlandTemplate(){
  const dims=[],shape=[[],[],[]],normal=[[],[],[]],part=[],I=[]
  const add=(a,b)=>a.map((v,i)=>v+b[i]),sub=(a,b)=>a.map((v,i)=>v-b[i]),mul=(a,k)=>a.map(v=>v*k)
  const lerp=(a,b,u)=>add(a,mul(sub(b,a),u)), cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]],norm=a=>mul(a,1/(Math.hypot(...a)||1))
  const g=(j)=>{let n=Math.sin(j*129.441+17.4)*4738.9;return n-Math.floor(n)}
  let branchID=-1;const emit=(args,u,v,kind,N)=>{for(let k=0;k<3;k++){shape[k].push(...args[k]);const n=N?N[k]:[0,1,0],d=Math.abs(n[0])+Math.abs(n[1])+Math.abs(n[2])||1,x=n[0]/d,y=n[1]/d;normal[k].push(...(n[2]>=0?[x,y]:[(1-Math.abs(y))*(x>=0?1:-1),(1-Math.abs(x))*(y>=0?1:-1)]).map(z=>Math.round(127*z)))}part.push(u,v,kind,branchID)}
  function rod(a,b,r0,r1,num){
   const base=part.length/4
   for(let end=0;end<2;end++)for(let i=0;i<num;i++){
    const th=6.283185*i/num,cs=Math.cos(th),sn=Math.sin(th),r=end?r1:r0
    const N=[];const p=[0,1,2].map(k=>{const axis=sub(b[k],a[k]);axis[1]*=5.8;const d=norm(axis),v=norm(cross(d,Math.abs(d[1])>.78?[1,0,0]:[0,1,0])),w=norm(cross(d,v));const around=add(mul(v,cs),mul(w,sn));N.push(around);const ring=mul(around,r);ring[1]/=5.8;return add(end?b[k]:a[k],ring)});emit(p,i/num,end,-1,N)
   }
   for(let i=0;i<num;i++){let j=(i+1)%num;I.push(base+i,base+j,base+num+i,base+j,base+num+j,base+num+i)}
  }
  function spray(a,b,w,v){
   const s=part.length/4
   for (const [u,z] of [[0,0],[1,0],[1,1],[0,1]])emit([0,1,2].map(k=>add(lerp(a[k],b[k],u),mul(w[k],z-.5))),u,z,v)
   I.push(s,s+1,s+2,s,s+2,s+3)
  }
  const arr=f=>[0,1,2].map(f),p=(r,th,h)=>[r*Math.cos(th),h,r*Math.sin(th)]
  function birchSpine(h){return [.085*Math.sin(h*3.8)*h+.090*h*h, h*.82-.043, -.061*Math.sin(4.7*h)*h+.045*h*h]}
  function leader(i,t){
   const anchor=.23+.30*g(18+i),ang=i*2.39996+.70*(g(49+i)-.5),a=birchSpine(anchor)
   const h=(.85+.13*g(72+i)-a[1])*t
   const r=(.56+.37*g(115+i))*(t*.69+t*t*.31)
   return add(a,p(r,ang+.25*(g(i+29)-.5)*t*t,h))
  }
  // Flares grow from each live basal trunk. Root tips follow its actual DEM tangent.
  // Mostly underground on birch; short plates on spruce, low roots on pine.
  for(let j=0;j<7;j++){
   const p0=part.length/4,th=j*.8976+.41*(g(j+318)-.5),curl=(g(j+978)-.5)*.79;
   // Local root y is expressed in radii rather than tree heights. Old 2m
   // buttress had been sized against the entire height of a 20m conifer.
   for(let t=0;t<5;t++)for(let j2=0;j2<3;j2++){
    const u=t/4,side=j2-1,ang=th+curl*u*u;
    const pos=arr(k=>{const L=[.32,.26,.21][k]*(.64+.68*g(j+241)),r=.033+L*u;
     const halfWidth=(.039*(1-u)**1.4+.003*(1-u))*side;
     const h=[.116,.102,.070][k]*(1-u)**2+(.037-.034*u)*(side===0?1:0)-.050*u-.042*u*u;
     return [Math.cos(ang)*r-Math.sin(ang)*halfWidth,h,Math.sin(ang)*r+Math.cos(ang)*halfWidth]});
    const n=arr(k=>norm([-.12*Math.cos(ang)-side*.76*Math.sin(ang),.86*(1-u)+.33,.12*Math.sin(ang)+side*.76*Math.cos(ang)]));
    emit(pos,u,(side+1)/2,-2,n)
   }
   for(let a=0;a<4;a++)for(let q=0;q<2;q++){const n=p0+3*a+q;I.push(n,n+1,n+3,n+1,n+4,n+3)}
  }
  for(let q=0;q<4;q++){
   const a=arr(k=>p(.035*k*q/4,q*.4,q*.25)),b=arr(k=>p(.035*k*(q+1)/4,(q+1)*.4,(q+1)*.25))
   a[2]=birchSpine(q/4);b[2]=birchSpine((q+1)/4); if(q===0){a[0][1]-=.070;a[1][1]-=.070}
   rod(a,b,.057*(1-q*.23),.057*(1-(q+1)*.23),9)
  }
  for(let tier=0;tier<8;tier++)for(let j=0;j<5;j++){
   let id=5*tier+j;branchID=id;let t=(tier+.22)/8,th=j*1.25664+tier*1.94+.83*(g(id)-.5)
   const h=[.10+.85*t,.47+.43*t,.24+.65*t],height=[-.045+.08*t,.12-.04*t,.20-.12*t],len=[.97*(1-t)**.68,1.30*Math.sin(Math.PI*(.20+.74*t))**.62,1.03*Math.sin(Math.PI*(.16+.77*t))**.72].map(x=>x*(.75+.43*g(id*2)))
   const a=arr(k=>p(.035*k*h[k],h[k]*1.6,h[k])),b=arr(k=>p(len[k]*.49,th+.11*(g(id+2)-.5),h[k]+height[k]*.36)),c=arr(k=>p(len[k],th+.23*(g(id+9)-.5),h[k]+height[k]))
   // A spruce's primary bough sweeps through a depressed middle then rises
   // toward daylight; long pendent secondary shoots do not share that axis.
   // Pine lower branches are less regular, with needle-bearing terminal pads.
   const variation=g(id*11+2),drop=(.036+.055*variation)*(1-.7*t);
   for(const k of [0,1]){const yr=(g(id*17+6)-.5)*(k?.042:.032),L=len[k];a[k][1]+=yr;b[k][1]+=yr;c[k][1]+=yr
    if(k===0){const phase=th+.24*(variation-.5);b[k]=p(.52*L,phase,h[k]+yr-drop);c[k]=p(L,phase+.28*(g(id+9)-.5),h[k]+yr-drop*.25+.026*t);}
    else{b[k]=p(.51*L,th+.27*(g(id+71)-.5),h[k]+yr-.009+.08*t);c[k]=p(L,th+.42*(g(id+41)-.5),h[k]+yr+.038+.118*t);}
   }
   // Birch leaders rise from staggered forks. Secondary limbs originate from
   // these axes, not from forty conifer whorls all glued onto a central pipe.
   const rr=tier/8, l0=leader(j,rr),l1=leader(j,(tier+1)/8), mid=leader(j,(tier+.40)/8)
   const rad=j*2.39996+.70*(g(49+j)-.5), ang2=rad+(tier%2?1:-1)*(.55+.41*g(id+44))
   a[2]=mid;b[2]=add(mid,p(.15+.18*(1-rr),ang2,.055+.031*g(id+35)))
   c[2]=add(mid,p(.33+.33*(1-rr),ang2+.2*(g(id+21)-.5),.092+.072*g(id+62)))
   const join0=[a[0],a[1],l0],join1=[a[0],a[1],l1]
   rod(join0,join1,.039*(1-.88*rr),.039*(1-.88*(tier+1)/8),5)
   const ab=arr(k=>lerp(a[k],b[k],.56)),bc=arr(k=>lerp(b[k],c[k],.43)),joint=arr(k=>lerp(ab[k],bc[k],.5))
   rod(a,ab,.019*(1-.62*t),.013*(1-.50*t),5);rod(ab,joint,.013*(1-.50*t),.011,5);rod(joint,bc,.011,.008,5);rod(bc,c,.008,.0035,4)
   for(let j2=0;j2<4;j2++){const u=(j2+.40)/4,sg=j2%2?1:-1,az=th+sg*(.31+.23*g(id+j2))
    const start=arr(k=>lerp(b[k],c[k],u)),end=arr(k=>add(start[k],p(len[k]*(.30+.27*(1-u)),az,[-.048,.009,-.070][k]*(1-.5*t))))
    end[2]=add(start[2],p(.17+.15*(1-u),ang2+sg*.65,-.046-.042*u));const w=arr(k=>p((.19+.22*(1-u))*(.28+len[k]),az+1.5708,.014*sg));w[2]=p(.18+.04*(1-u),ang2+sg*.65+1.5708,.010)
    spray(start,end,w,Math.floor(4*g(id*7+j2)))
   }
  }
  for(const points of shape){
   let r=0,lo=Infinity,hi=-Infinity
   for(let j=0;j<points.length;j+=3){r=Math.max(r,Math.hypot(points[j],points[j+2]));lo=Math.min(lo,points[j+1]);hi=Math.max(hi,points[j+1])}
   dims.push({radius:r,centre:(lo+hi)/2,halfHeight:(hi-lo)/2})
  }
  return {shape,normal,part,indices:I,dims}
}
