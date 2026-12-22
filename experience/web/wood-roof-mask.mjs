// Public static exclusion list. The original surveyed roof geometry and the
// actual two-byte centre of each of the 208 stem templates must both match.
export function readWoodMask(bytes,roofSha,meta){
 const o=456,head=o+24,a=bytes instanceof Uint8Array?bytes:new Uint8Array(bytes),v=new DataView(a.buffer,a.byteOffset,a.byteLength)
 if(a.length<head||a[0]!==84||a[1]!==87||a[2]!==70||a[3]!==49||v.getUint32(4,true)!==1)return null
 const tag=roofSha instanceof Uint8Array?roofSha:new Uint8Array(roofSha)
 if(tag.length!==32||tag.some((x,i)=>x!==a[8+i])||!meta||meta.length<3328)return null
 for(let i=0;i<208;i++)if(a[40+2*i]!==meta[1664+8*i]||a[41+2*i]!==meta[1665+8*i])return null
 const i0=v.getUint32(o,true),j0=v.getUint32(o+4,true),w=v.getUint32(o+8,true),h=v.getUint32(o+12,true),n=v.getUint32(o+16,true)
 if(!w||!h||w>2048||h>2048||i0+w>31000||j0+h>28000||v.getUint32(o+20,true)!==26||a.length!==head+8*n||n>w*h)return null
 const keys=new Uint32Array(n),bits=new Uint32Array(n)
 for(let i=0,k=0;i<n;i++){const inc=v.getUint32(head+4*i,true);k+=inc;const mask=v.getUint32(head+(n+i)*4,true);
  if((i&&inc===0)||k>=w*h||!mask||mask>>>26)return null;keys[i]=k;bits[i]=mask}
 return (i,j)=>{i-=i0;j-=j0;if(i<0||j<0||i>=w||j>=h)return 0
  const key=j*w+i;let lo=0,hi=n;while(lo<hi){let m=(lo+hi)>>>1;if(keys[m]<key)lo=m+1;else hi=m}return keys[lo]===key?bits[lo]:0}
}
