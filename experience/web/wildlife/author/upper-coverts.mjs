// Fit field-guide-style dorsal covert tracts to the actual wing sleeve and its bind weights.
// Scientific appearance of the species; not a reconstruction of any tagged individual.
export function fitUpperCoverts(d){
 const mesh=d.getRoot().listMeshes()[0],p=mesh.listPrimitives()[0],q=mesh.listPrimitives().find(x=>x.getMaterial().getName()==='Scapulars and coverts');
 if(!q||p.getAttribute('POSITION').getCount()!==7982)throw Error('Unrecognized upper-tract source');
 const pos=p.getAttribute('POSITION'),norm=p.getAttribute('NORMAL'),joints=p.getAttribute('JOINTS_0'),weights=p.getAttribute('WEIGHTS_0');
 // The legacy base carries a second pair of upper-covert rows (33 x 24
 // vertices per side), visually crossing our dorsal feathers even at rest.
 // Replace these rows and temporarily remove the 7 × 6 coarse sleeve.
 // Refit the sleeve on the same boundary; preserve all 25 remiges/side,
 // contour feathers, feet, bill and eyes.
 const old=p.getIndices().getArray(),keep=[],sup=i=>i>=4105&&i<=4896||i>=7190&&i<=7981||i>=3463&&i<=3504||i>=6548&&i<=6589;
 let oldTris=0;for(let k=0;k<old.length;k+=3){const tri=[old[k],old[k+1],old[k+2]],n=tri.filter(sup).length;
  if(n===3)oldTris++;else if(n===0)keep.push(...tri);else throw Error('Dorsal boundary crosses preserved tissue');
 }
 if(oldTris!==2*33*28+2*6*5*2)throw Error('Legacy upper-covert topology changed');
 p.setIndices(d.createAccessor().setType('SCALAR').setArray(Uint16Array.from(keep)).setBuffer(pos.getBuffer()));
 const sleeve={POSITION:[],NORMAL:[],TEXCOORD_0:[],JOINTS_0:[],WEIGHTS_0:[]},S=[];
 const A={POSITION:[],NORMAL:[],COLOR_0:[],JOINTS_0:[],WEIGHTS_0:[]},I=[];
 for(const [start,sign] of [[3463,-1],[6548,1]]){
  const z=Array.from({length:7},(_,i)=>Math.abs(pos.getElement(start+i*6,[])[2]));
  if(z[6]<.62||z[0]>.07||Math.sign(pos.getElement(start+18,[])[2])!==sign)throw Error('Unexpected sleeve or side');
  function surf(span,chord){
   const k=z.findIndex((v,i)=>i>0&&v>=span-1e-7)-1,i=k<0?5:k,s=(span-z[i])/(z[i+1]-z[i]),t=Math.min(4,Math.floor(chord*5)),u=chord*5-t,P=[0,0,0],N=[0,0,0],uv=[0,0],m=new Map();
   for(const [n,w] of [[start+6*i+t,(1-s)*(1-u)],[start+6*i+t+1,(1-s)*u],[start+6*(i+1)+t,s*(1-u)],[start+6*(i+1)+t+1,s*u]]){
    const v=pos.getElement(n,[]),a=norm.getElement(n,[]),j=joints.getElement(n,[]),h=weights.getElement(n,[]);
    const tx=p.getAttribute('TEXCOORD_0').getElement(n,[]);uv[0]+=w*tx[0];uv[1]+=w*tx[1];
    for(let k=0;k<3;k++){P[k]+=v[k]*w;N[k]+=a[k]*w;}
    for(let k=0;k<4;k++)if(h[k]>0)m.set(j[k],(m.get(j[k])||0)+w*h[k]);
   }
   const rank=[...m].sort((a,b)=>b[1]-a[1]).slice(0,4);while(rank.length<4)rank.push([0,0]);
   const sum=rank.reduce((a,e)=>a+e[1],0);if(!(sum>0))throw Error('Missing bind weights');return [P,N,rank.map(e=>e[0]),rank.map(e=>e[1]/sum),uv];
  }
  // Skin the sleeve and the feather field on the same continuous fitted surface.
  // Letting the default mesh decimator keep only the old broad panels can put
  // that interpolated panel several millimetres through attached moving vanes.
  const startSheet=sleeve.POSITION.length/3,columns=6;
  for(let row=0;row<=24;row++)for(let col=0;col<columns;col++){
   const band=Math.min(5,Math.floor(row/4)),u=row/4-band,at=z[band]+u*(z[band+1]-z[band]);
   const [v,n,j,w,uv]=surf(at,col/(columns-1)),mag=Math.hypot(...n);
   sleeve.POSITION.push(...v);sleeve.NORMAL.push(...n.map(x=>x/mag));sleeve.TEXCOORD_0.push(...uv);sleeve.JOINTS_0.push(...j);sleeve.WEIGHTS_0.push(...w);
   if(row&&col){const e=startSheet+row*columns+col;
    for(const tri of [[e-columns-1,e-1,e],[e-columns-1,e,e-columns]])S.push(...(sign<0?tri:tri.reverse()));
   }
  }
  // The distal row feathers sweep with the wing; the three tiers overlap like shallow shingles.
  // Stop inside the hand: the original outer primary slots and their free silhouette stay exposed.
  for(const [tier,count] of [[0,17],[1,21],[2,25]])for(let f=0;f<count;f++){
   const phase=(f+.37+.12*Math.sin(f*2.4+tier))/count,spacing=.46/count,
     span=.098+.458*phase,pin=[.48,.26,.056][tier]+.02*Math.sin(3*phase+tier)+.032*Math.sin(phase*4.5+tier*.55),
     length=[.505,.46,.42][tier]*(.96+.08*Math.sin(f*1.4+tier)+.035*Math.sin(f*.93+tier*.7)),
     sweep=.004+.052*phase**1.5+.006*tier/2+.004*Math.sin(5*phase+tier), startV=A.POSITION.length/3;
   // Rounded low-profile tips, not triangular spikes. Feather width is highest before its end.
   const rows=[0,.24,.57,.82,.94,1],cols=3;
   for(let r=0;r<rows.length;r++)for(let c=0;c<cols;c++){
    const a=rows[r],b=c-1,b2=b*b,half=[.36,.66,.79,.75,.59,.14][r]*spacing*(1+.055*Math.sin(f*.77+tier)),
      spanAt=span+a*sweep+b*half*(1+(b>0?.10:-.08)*(1-a)),chord=Math.min(.996,pin+length*(a-.14*b2*a**2.5)),
      [v,n,j,w]=surf(spanAt,chord),profile=Math.sin(Math.PI*a),
      lift=.00025+.00050*tier+.00115*a+.0021*(1-b2)*profile+.00048*b;
    for(let k=0;k<3;k++)v[k]+=lift*n[k];
    // Cross-vane roll affects light as the wing banks, rather than dark paint pretending to be a groove.
    n[2]+=sign*b*profile*(.10+.07*phase);n[0]+=.065*Math.cos(Math.PI*a)*(1-b2);
    const mag=Math.hypot(...n);for(let k=0;k<3;k++)n[k]/=mag;
    const aged=.5+.5*Math.sin(f*.73+tier*.91),outer=Math.max(0,Math.min(1,(phase-.52)/.42)),
      rim=(.027+.033*aged)*(Math.max(0,(a-.78)/.22)+.26*b2*profile),
      band=(tier===0?.062:tier===1?.026:.007)*Math.sin(Math.min(1,a/.91)*Math.PI*.88)*(.70+.3*aged),
      sep=(b<0?-.019:.009)*profile,
      val=[.151,.167,.185][tier]+rim-band+sep+.012*(1-b2)*profile-.025*outer+.018*Math.sin(f*2.15+tier*.6)+.009*Math.sin(f*.65);
    A.POSITION.push(...v);A.NORMAL.push(...n);A.COLOR_0.push(val*1.00,val*1.015,val*1.025);A.JOINTS_0.push(...j);A.WEIGHTS_0.push(...w);
    if(r&&c){const e=startV+cols*r+c;for(const tri of [[e-cols-1,e-cols,e],[e-cols-1,e,e-1]])I.push(...(sign<0?tri:tri.reverse()));}
   }
  }
 }
 const buf=pos.getBuffer(),attrs=Object.entries(A).map(([k,a])=>[k,d.createAccessor().setType(k.includes('WEIGHTS')||k.includes('JOINTS')?'VEC4':'VEC3').setArray(k==='JOINTS_0'?Uint16Array.from(a):Float32Array.from(a)).setBuffer(buf)]);
 for(const [k,a] of attrs)q.setAttribute(k,a);
 q.setIndices(d.createAccessor().setType('SCALAR').setArray(Uint16Array.from(I)).setBuffer(buf));
 return {q, restoreSleeve(){
  // Recombine the sleeve into its original material primitive: no extra draw call.
  const cur=p.getAttribute('POSITION').getCount(),idx=p.getIndices().getArray();
  const out=new Uint16Array(idx.length+S.length);out.set(idx);out.set(S.map(i=>i+cur),idx.length);
  p.setIndices(d.createAccessor().setType('SCALAR').setArray(out).setBuffer(buf));
  for(const [key,stream] of Object.entries(sleeve)){
   const old=p.getAttribute(key),a=old.getArray(),arr=new a.constructor(a.length+stream.length);
   arr.set(a);arr.set(stream,a.length);p.setAttribute(key,d.createAccessor().setType(old.getType()).setArray(arr).setNormalized(old.getNormalized()).setBuffer(buf));
  }
 }};
}
