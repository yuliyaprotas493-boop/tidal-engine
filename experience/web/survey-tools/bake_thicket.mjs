// Illustrative low woody vegetation, in metres. No painted cards, camera-facing
// plane or satellite colour. Individual shoots/species were not measured.
const TAU=2*Math.PI, E=111195*Math.cos(58.49*Math.PI/180), N=111195, X=24.97,Y=58.486;
const rand=k=>{k=Math.imul(k^(k>>>16),0x21f0aaad);k=Math.imul(k^(k>>>15),0x735a2d97);return ((k^(k>>>15))>>>0)/4294967296};
const cell=(x,y)=>Math.imul(x+41293,2654435761)^Math.imul(y+10331,2246822519);
const clamp=x=>Math.max(0,Math.min(1,x));
const at=(x,y)=>[(X+x/E-15)/18,(Y+y/N-51)/9];
const mix=(a,b,f)=>a.map((v,i)=>v+(b[i]-v)*f);
// An object-space optical field made exclusively from curved plant parts.
// It is not a view atlas. Rotating the observer changes which twigs overlap.
export function makeVolume(form=0){
 const W=88,H=40,D=88,M=W*H*D,tau=new Float32Array(M),green=new Float32Array(M),bytes=new Uint8Array(M*4);
 let seed=form?12671:69481;const r=()=>rand(++seed);
 function point(x,y,z,w,leaf){
  const X=(x*.5+.5)*W-.5,Y=y*H-.5,Z=(z*.5+.5)*D-.5,ix=Math.floor(X),iy=Math.floor(Y),iz=Math.floor(Z),fx=X-ix,fy=Y-iy,fz=Z-iz;
  if(ix<0||iy<0||iz<0||ix>=W-1||iy>=H-1||iz>=D-1)return;
  for(let dz=0;dz<2;dz++)for(let dy=0;dy<2;dy++)for(let dx=0;dx<2;dx++){let k=ix+dx+W*(iy+dy+H*(iz+dz)),s=w*(dx?fx:1-fx)*(dy?fy:1-fy)*(dz?fz:1-fz);tau[k]+=s;green[k]+=s*leaf}
 }
 function rod(a,b,leaf,rad){let n=Math.ceil(Math.hypot(b[0]-a[0],b[1]-a[1],b[2]-a[2])/.016);for(let i=0;i<=n;i++){let p=mix(a,b,i/n);point(...p,rad,leaf)}}
 // Shared rootstocks and close offshoots build uneven clusters; the bottom
 // and centre are occluded only where the actual neighbouring leaves exist.
 // An older leaning woody stem links sparse shoots at one end to dense
 // younger growth at the other. Rootstocks branch along that line rather
 // than occupying the top of a hemisphere.
 const stems=form?[[-.55,.07,.64,3],[-.35,-.18,.44,4],[-.21,-.04,.81,5],[-.18,-.03,.55,4],[.08,.16,.39,5],[.26,.05,.92,4],[.20,.03,.72,4],[.48,.18,.40,3],[-.02,-.32,.51,4]]:[[-.67,.12,.20,5],[-.48,.06,.27,7],[-.27,-.13,.40,11],[-.10,.05,.28,5],[.04,-.06,.61,12],[.25,.01,.42,7],[.44,.18,.76,9],[.64,.25,.46,5],[-.25,.35,.33,6],[.28,-.35,.31,6]];
 for(let h=0;h<stems.length;h++){const [rx,rz,high,count]=stems[h];
   const root=[rx-.1,.019,rz-.12];
   const fork=[rx,(.05+.12*r()),rz];rod(root,fork,.03,.65);
   if(h<8&&h)rod([stems[h-1][0],.04,stems[h-1][1]],root,.02,1.18);
   for(let s=0;s<count;s++){const a=s*2.4+1.1*r(),R=form?.16+.32*r():.11+.27*r(),Hh=high*(.51+.63*r()),P=t=>[rx+(r0+R*t*(.78+.22*t))*Math.cos(a)+.08*t,(.025+Hh*t*(1.41-.41*t)),rz+(r0+R*t*t)*Math.sin(a)],r0=.047*r();
    for(let t=0;t<4;t++)rod(P(t/4),P((t+1)/4),.03,form?(1.16-.19*t):.81);
    for(let j=0;j<7;j++){const f=form?.23+j*.117:.38+j*.085,b=P(f),az=a+(j%2?1:-1)*(.72+.48*r()),l=(form?.105+.16*r():.08+.12*r())*(1.-.23*f);
     const v=[b[0]+l*Math.cos(az),b[1]+(.05+.10*r())*(1.-.25*f),b[2]+l*Math.sin(az)];rod(b,v,.20,form?.22:.18);
     for(let k=0;k<(form?11:8);k++){const e=mix(b,v,form?.08+.086*k:.12+.115*k),q=az+(k%2?1:-1)*(.82+.40*r()),ll=form?.035+.043*r():.032+.036*r(),ww=form?.011+.014*r():.012+.012*r(),lift=form?-.18+.71*r():.32+.44*r(),co=Math.cos(q),si=Math.sin(q),color=Math.min(.98,(form?.31:.32)+.30*f+.29*r());
      for(let t=.1;t<1;t+=.19)for(let y of [-.72,0,.72]){
       let span=Math.sin(Math.PI*t)*ww,across=y*span;
       point(e[0]+co*ll*t-si*across,e[1]+ll*(lift*t-.30*t*t)+.17*span*(1.-Math.abs(y)),e[2]+si*ll*t+co*across,.18,color);
      }
     }
    }
   }
 }
 const L=44,V=20,F=44,irr=new Uint8Array(L*V*F*4),cvol=new Float32Array(L*V*F);
 for(let z=0;z<D;z++)for(let y=0;y<H;y++)for(let x=0;x<W;x++){const i=x+W*(y+H*z),a=Math.min(1,tau[i]),o=4*i;
  bytes[o]=Math.round(255*a*(tau[i]?green[i]/tau[i]:0));bytes[o+1]=Math.round(255*a);
  cvol[(x>>1)+L*((y>>1)+V*(z>>1))]+=a*.125;
 }
 const field2=new Uint8Array(M*2);for(let i=0;i<M;i++){field2[2*i]=bytes[4*i];field2[2*i+1]=bytes[4*i+1]}
 for(let z=0;z<F;z++)for(let y=0;y<V;y++)for(let x=0;x<L;x++){const i=x+L*(y+V*z),rays=[];for(const [dx,dy,dz] of [[0,1,0],[-1,.76,0],[1,.76,0],[0,.76,-1],[0,.76,1]]){
  let sum=0;for(let t=1;t<28;t++){const a=x+dx*t,b=Math.round(y+dy*t),c=z+dz*t;if(a<0||b>=V||c<0||a>=L||c>=F)break;sum+=cvol[a+L*(b+V*c)]}rays.push(Math.exp(-.74*sum))}
  irr[4*i]=Math.round(rays[0]*255);irr[4*i+1]=Math.round((.5+.5*(rays[2]-rays[1]))*255);irr[4*i+2]=Math.round((.5+.5*(rays[4]-rays[3]))*255);irr[4*i+3]=Math.round((rays[1]+rays[2]+rays[3]+rays[4])*.25*255);
 }return {W,H,D,bytes:field2,irr,L,V,F}
}


// Four physically spaced layers along each principal object axis. Each texel
// integrates optical depth through the *same* 3D shoots; no camera photos.
// Width equals the horizontal input size; the x/z projections use the first H rows.
export function integrateAxes(field){
 const {W,H,D,bytes,irr,L:Lq,V:Vq,F:Fq}=field,A=W,K=4,slabs=new Uint8Array(A*A*3*K*2);
 for(let axis=0;axis<3;axis++)for(let l=0;l<K;l++)for(let v=0;v<(axis===1?D:H);v++)for(let u=0;u<A;u++){
  const size=[W,H,D][axis],n=size/K;let e=0,p=0;
  for(let j=l*n;j<(l+1)*n;j++){const x=axis===0?j:u,y=axis===1?j:v,z=axis===0?u:axis===1?v:j;
    let k=(x+W*(y+H*z))*2;e+=bytes[k+1];p+=bytes[k];}
  const opaque=255*(1-Math.exp(-39*e/(255*n*K))),i=(u+A*(v+A*(axis*K+l)))*2;
  slabs[i]=Math.round(opaque);slabs[i+1]=Math.round(opaque*(e?p/e:0));
 }
 // Bounds are measured from actual integration cells, widened to include their
 // effective sampled slab and bilinear filtering. Underside includes the contact footprint.
 const rings=4,sectors=8,rad=Array.from({length:rings},()=>new Float64Array(sectors).fill(-10));
 const dirs=Array.from({length:sectors},(_,j)=>[Math.cos(j*Math.PI/4),Math.sin(j*Math.PI/4)]);
 function mark(x,y,z,w,shadow=false){for(let level=0;level<rings;level++){
   if(y+w<level/rings || y-w>(level+1)/rings)continue;
   for(let j=0;j<sectors;j++){const [a,c]=dirs[j],pad=shadow?.046:.044;
    rad[level][j]=Math.max(rad[level][j],a*(x-.5)+c*(z-.5)+pad);}
 }}
 // The optical field's potential occluding footprint must include filtered
 // values, irrespective of the chosen layer normal during a turn.
 for(let axis=0;axis<3;axis++)for(let l=0;l<K;l++)for(let v=0;v<(axis===1?D:H);v++)for(let u=0;u<A;u++){
  if(!slabs[2*(u+A*(v+A*(axis*K+l)))])continue;
  for(const q of [l/K,(l+1)/K])mark(axis===0?q:(u+.5)/A,axis===1?q:(v+.5)/H,axis===0?(u+.5)/A:axis===1?(v+.5)/D:q,.04);
 }
 for(let z=0;z<Fq;z++)for(let x=0;x<Lq;x++){
   if(irr[4*(x+Lq*(0+Vq*z))]<253)mark((x+.5)/Lq,.01,(z+.5)/Fq,.035,true)
 }
 const hull=new Uint8Array((rings+1)*sectors*2);
 for(let i=0;i<=rings;i++){const lo=rad[Math.max(0,i-1)],hi=rad[Math.min(i,rings-1)];
  for(let j=0;j<sectors;j++){const h=(j+1)%sectors,[a,c]=dirs[j],[b,d]=dirs[h],k=a*d-b*c,
    A=Math.max(lo[j],hi[j]),B=Math.max(lo[h],hi[h]),X=.5+(d*A-c*B)/k,Z=.5+(a*B-b*A)/k,n=2*(i*sectors+j);
   hull[n]=Math.round(255*Math.min(1,Math.max(0,X)));hull[n+1]=Math.round(255*Math.min(1,Math.max(0,Z)));}
 }
 return {slabs,irr,hull};
}
// Offline authoring only: neither spreadsheets nor pictures are sampled.
if(process.argv[1]&&import.meta.url===new URL('file://'+process.argv[1]).href){
 const {writeFileSync}=await import('node:fs'),{gzipSync}=await import('node:zlib');writeFileSync(process.argv[2],gzipSync(bothModels(),{level:9,mtime:0}));
}
export function bothModels(){const a=integrateAxes(makeVolume(0)),b=integrateAxes(makeVolume(1));
 // Model layers are contiguous along texture array depth and volume Z.
 return Buffer.concat([a.slabs,b.slabs,a.irr,b.irr,a.hull,b.hull]);}
