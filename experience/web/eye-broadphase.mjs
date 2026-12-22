// Every texel corner whose bilinear footprint touches the swept WGS84 box
// bounds the interpolated surface. A curvature correction only lowers it.
export function terrainRoofBound({alpine,width,height,sampleFloor,roofCeiling}){
 const [west,south,spanX,spanY]=alpine?[18.8,48.4,2.4,1.8]:[15,51,18,9];
 const cap=(x,n)=>Math.max(0,Math.min(n-1,x));
 return function upperBound(w,s,e,n){
  const u0=(w-west)/spanX,u1=(e-west)/spanX,v0=(s-south)/spanY,v1=(n-south)/spanY;
  const x0=cap(Math.floor(u0*width-.5),width),x1=cap(Math.ceil(u1*width-.5),width);
  const y0=cap(Math.floor((1-v1)*height-.5),height),y1=cap(Math.ceil((1-v0)*height-.5),height);
  let hi=alpine?-Infinity:(roofCeiling?.(u0,v0,u1,v1,sampleFloor)??-Infinity);
  if((x1-x0+1)*(y1-y0+1)>256)return Math.max(hi,alpine?2805:510);
  for(let i=x0;i<=x1;i++)for(let j=y0;j<=y1;j++)hi=Math.max(hi,sampleFloor((i+.5)/width,1-(j+.5)/height));
  return hi
 }
}

