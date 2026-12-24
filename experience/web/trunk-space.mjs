// Collision coordinates are local metres: X east, Y up, Z south. All collision
// volumes come from rendered trunk ring centres/radii, never ESA forest pixels.
const sub=(a,b)=>a.map((v,i)=>v-b[i]),add=(a,b)=>a.map((v,i)=>v+b[i]),mul=(a,k)=>a.map(v=>v*k),dot=(a,b)=>a.reduce((s,v,i)=>s+v*b[i],0)
const clip=(x,a,b)=>Math.max(a,Math.min(b,x)),len=a=>Math.hypot(...a)
// Earliest intersection with a round-ended, tapered solid. Keep tentative
// offsets scalar: most obstacle probes miss, and need neither a normal nor
// temporary vectors. Only a real contact allocates the reported object.
export function taperedContact(from,to,r,seg){
 const ax=seg.b[0]-seg.a[0],ay=seg.b[1]-seg.a[1],az=seg.b[2]-seg.a[2],
  x=from[0]-seg.a[0],y=from[1]-seg.a[1],z=from[2]-seg.a[2],
  vx=to[0]-from[0],vy=to[1]-from[1],vz=to[2]-from[2],
  dr=seg.rb-seg.ra,R=r+seg.ra,k=(ax*ax+ay*ay+az*az)-dr*dr,vv=vx*vx+vy*vy+vz*vz,
  B=ax*x+ay*y+az*z+R*dr,D=ax*vx+ay*vy+az*vz
 let best=Infinity,nx=0,ny=0,nz=0,depth=0
 function check(t0,initial){
  if(t0< -1e-8||t0>1+1e-8)return
  const t=clip(t0,0,1);if(t>=best)return
  const s=k>1e-12?clip((B+t*D)/k,0,1):(seg.rb>seg.ra?1:0),
   dx=(x+vx*t)-ax*s,dy=(y+vy*t)-ay*s,dz=(z+vz*t)-az*s,
   distance=Math.hypot(dx,dy,dz),h=(R+dr*s)-distance
  if(initial?h< -1e-8:Math.abs(h)>=1e-5)return
  let i=1,j=0,l=0
  if(distance>1e-9){const inv=1/distance;i=dx*inv;j=dy*inv;l=dz*inv}
  else{const horizontal=Math.hypot(vx,vz);if(horizontal>1e-9){i=-vx/horizontal;l=-vz/horizontal}}
  const approach=vx*i+vy*j+vz*l
  if(initial?!(h>1e-7||h>=-1e-8&&approach< -1e-9):!(approach< -1e-8))return
  best=t;nx=i;ny=j;nz=l;depth=h
 }
 function roots(a,b,c){
  if(Math.abs(a)<1e-12){if(Math.abs(b)>=1e-12)check(-c/b,false);return}
  const disc=b*b-4*a*c;if(disc< -1e-10)return
  const q=-.5*(b+(b>=0?1:-1)*Math.sqrt(Math.max(0,disc)))
  if(q===0){check(-b/(2*a),false);return}
  check(q/a,false);check(c/q,false)
 }
 check(0,true)
 if(best!==0&&vv>=1e-15){
  for(let s=0;s<=1;s++){
   const dx=x-ax*s,dy=y-ay*s,dz=z-az*s,rad=R+s*dr
   roots(vv,2*(dx*vx+dy*vy+dz*vz),(dx*dx+dy*dy+dz*dz)-rad*rad)
  }
  if(k>1e-12)roots(vv-D*D/k,2*(vx*x+vy*y+vz*z-B*D/k),(x*x+y*y+z*z)-R*R-B*B/k)
 }
 return best===Infinity?null:{t:best,normal:[nx,ny,nz],depth,id:seg.id}
}
export function firstTrunk(from,to,r,segments){
 let hit=null
 // Segment endpoints are compared with the same rounded expression as the
 // original array callback; precompute the moving body's sweep box just once.
 const lx=Math.min(from[0],to[0]),hx=Math.max(from[0],to[0]),ly=Math.min(from[1],to[1]),hy=Math.max(from[1],to[1]),lz=Math.min(from[2],to[2]),hz=Math.max(from[2],to[2])
 for(const seg of segments){
  const a=seg.a,b=seg.b,pad=r+Math.max(seg.ra,seg.rb)
  if(lx>Math.max(a[0],b[0])+pad||hx<Math.min(a[0],b[0])-pad||
     ly>Math.max(a[1],b[1])+pad||hy<Math.min(a[1],b[1])-pad||
     lz>Math.max(a[2],b[2])+pad||hz<Math.min(a[2],b[2])-pad)continue
  const h=taperedContact(from,to,r,seg)
  if(h&&(!hit||h.t<hit.t-1e-8||Math.abs(h.t-hit.t)<1e-8&&h.depth>hit.depth))hit=h
 }return hit
}
export function resolveTrunkMove(from,to,segments,{publicFreeFlight=false,radius=.34,skin=.025,sweep=firstTrunk}={}){
 if(!publicFreeFlight||!segments.length)return {position:[...to],contacts:[]}
 let p=[...from],remaining=sub(to,from);const contacts=[]
 for(let k=0;k<5;k++){
  const h=sweep(p,add(p,remaining),radius,segments)
  if(!h){p=add(p,remaining);break}
  p=add(add(p,mul(remaining,h.t)),mul(h.normal,skin+Math.max(0,h.depth)))
  remaining=mul(remaining,1-h.t);const inward=dot(remaining,h.normal)
  if(inward<0)remaining=sub(remaining,mul(h.normal,inward))
  contacts.push(h.id);if(len(remaining)<1e-6)break
 }return {position:p,contacts}
}
export function followArm(subject,wanted,previous,dt,segments,{radius=.16,skin=.10}={}){
 const v=sub(wanted,subject),L=len(v);if(L<1e-7)return {position:[...subject],length:0,hit:null}
 const h=firstTrunk(subject,wanted,radius,segments),target=h?Math.max(0,L*h.t-skin):L
 const distance=previous==null||previous>=target?target:Math.min(target,previous+(target-previous)*-Math.expm1(-6*clip(dt,0,.25)))
 return {position:add(subject,mul(v,distance/L)),length:distance,hit:h?.id??null}
}
