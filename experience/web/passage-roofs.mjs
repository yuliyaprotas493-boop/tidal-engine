// Optional collision surface for publicly surveyed teaching buildings only.
// Build sparse neighbourhoods on demand; no addresses, dynamic services,
// private fixes or new downloaded collision dataset are involved.
const W=25.84,E=26.075,S=58.92,N=59.05,nx=(E-W)*111320*Math.cos((S+N)*Math.PI/360),nz=(N-S)*111320
export function roofIndex(xyz,anchors,index,groups){
 const cache=new Map(),qm=65535,cell=32;
 const sizes=[qm*cell/nx,qm*cell/nz];
 const limits=groups.map(g=>{
  let x0=qm,z0=qm,x1=0,z1=0;
  for(let i=g.start;i<g.start+g.count;i++){
   const k=index[i]*3,xx=xyz[k],zz=xyz[k+2];x0=Math.min(xx,x0);z0=Math.min(zz,z0);x1=Math.max(xx,x1);z1=Math.max(zz,z1)
  }
  return [x0,z0,x1,z1,g]
 });
 function get(cx,cz){
  const id=cx+cz*1024;if(cache.has(id))return cache.get(id);
  const xa=cx*sizes[0],xb=xa+sizes[0],za=cz*sizes[1],zb=za+sizes[1],ls=[];
  for(const [x0,z0,x1,z1,g] of limits){
   if(x0>xb||x1<xa||z0>zb||z1<za)continue;
   for(let i=g.start;i<g.start+g.count;i+=3){
    const a=3*index[i],b=3*index[i+1],c=3*index[i+2],
     ax=xyz[a],az=xyz[a+2],bx=xyz[b],bz=xyz[b+2],dx=xyz[c],dz=xyz[c+2];
    if(Math.min(ax,bx,dx)>xb||Math.max(ax,bx,dx)<xa||Math.min(az,bz,dz)>zb||Math.max(az,bz,dz)<za)continue;
    const d=(bz-dz)*(ax-dx)+(dx-bx)*(az-dz);if(Math.abs(d)>2)ls.push(i)
   }
  }
  if(cache.size>=120)cache.delete(cache.keys().next().value);cache.set(id,ls);return ls
 }
 return function roofAt(u,v,sampleGround){
  const x=(15+u*18-W)/(E-W)*qm,z=(N-51-v*9)/(N-S)*qm;
  if(x<0||x>qm||z<0||z>qm)return null;
  let top=-Infinity;const ls=get(Math.floor(x/sizes[0]),Math.floor(z/sizes[1]));
  for(const i of ls){
   const j=index[i],a=j*3,b=index[i+1]*3,c=index[i+2]*3;
   const ax=xyz[a],az=xyz[a+2],bx=xyz[b],bz=xyz[b+2],cx=xyz[c],cz=xyz[c+2],
     d=(bz-cz)*(ax-cx)+(cx-bx)*(az-cz),p=((bz-cz)*(x-cx)+(cx-bx)*(z-cz))/d,q=((cz-az)*(x-cx)+(ax-cx)*(z-cz))/d;
   if(p<-.00001||q<-.00001||p+q>1.00001)continue;
   const au=(W+anchors[j*2]/qm*(E-W)-15)/18,av=(N-anchors[j*2+1]/qm*(N-S)-51)/9;
   top=Math.max(top,sampleGround(au,av)+(p*xyz[a+1]+q*xyz[b+1]+(1-p-q)*xyz[c+1])*128/qm-3)
  }
  return Number.isFinite(top)?top:null
 }
}

// Stable source chunks in fixed draw order; a view turn often leaves most of
// the destination index buffer intact. Cache *where each visible chunk was*,
// not the pose: the old visibility predicate is still evaluated verbatim.
export function visibleSiteIndices(groups,bank,active){
 const offsets=new Int32Array(groups.length).fill(-1)
 return (x,z,yaw)=>{
  let end=0,dirtyStart=Infinity,dirtyEnd=0
  const ex=Math.sin(yaw),ez=-Math.cos(yaw)
  for(let i=0;i<groups.length;i++){
   const t=groups[i],dx=t.x-x,dz=t.z-z,depth=dx*ex+dz*ez,cross=dx*ez-dz*ex
   if(depth< -900||dx*dx+dz*dz>3900*3900||Math.abs(cross)>1500+Math.max(0,depth)*1.05){offsets[i]=-1;continue}
   if(offsets[i]!==end){
    active.array.set(bank.subarray(t.start,t.start+t.count),end)
    dirtyStart=Math.min(dirtyStart,end);dirtyEnd=end+t.count;offsets[i]=end
   }
   end+=t.count
  }
  // Accumulate pending ranges if the renderer has not consumed the last one
  // yet (e.g. between renders). Never clear a still-needed submission.
  if(dirtyEnd>dirtyStart){active.addUpdateRange(dirtyStart,dirtyEnd-dirtyStart);active.needsUpdate=true}
  return end
 }
}
