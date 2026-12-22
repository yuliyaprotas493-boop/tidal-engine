// Collision coordinates are local metres: X east, Y up, Z south. All collision
// volumes come from rendered trunk ring centres/radii, never ESA forest pixels.
const sub=(a,b)=>a.map((v,i)=>v-b[i]),add=(a,b)=>a.map((v,i)=>v+b[i]),mul=(a,k)=>a.map(v=>v*k),dot=(a,b)=>a.reduce((s,v,i)=>s+v*b[i],0)
const clip=(x,a,b)=>Math.max(a,Math.min(b,x)),len=a=>Math.hypot(...a)
function roots(a,b,c){
 if(Math.abs(a)<1e-12)return Math.abs(b)<1e-12?[]:[-c/b]
 const d=b*b-4*a*c;if(d< -1e-10)return []
 const s=Math.sqrt(Math.max(0,d)),q=-.5*(b+(b>=0?s:-s))
 return q===0?[-b/(2*a)]:[q/a,c/q].sort((x,y)=>x-y)
}
// The round-ended, tapered segment is the union of spheres along the same central
// axis. It is deliberately conservative only by the rounded rim and query radius.
export function taperedContact(from,to,r,seg){
 const axis=sub(seg.b,seg.a),y=sub(from,seg.a),v=sub(to,from)
 const dr=seg.rb-seg.ra,R=r+seg.ra,k=dot(axis,axis)-dr*dr,vv=dot(v,v)
 const B=dot(axis,y)+R*dr, D=dot(axis,v)
 const sAt=t=>k>1e-12?clip((B+t*D)/k,0,1):(seg.rb>seg.ra?1:0)
 const hitAt=t=>{
  const s=sAt(t),rad=R+dr*s,off=sub(add(y,mul(v,t)),mul(axis,s)),d=len(off)
  let normal=d>1e-9?mul(off,1/d):[1,0,0]
  if(d<=1e-9&&Math.hypot(v[0],v[2])>1e-9){const n=Math.hypot(v[0],v[2]);normal=[-v[0]/n,0,-v[2]/n]}
  return {t,normal,depth:rad-d,id:seg.id}
 }
 const initial=hitAt(0)
 if(initial.depth>1e-7||initial.depth>=-1e-8&&dot(v,initial.normal)<-1e-9)return initial
 if(vv<1e-15)return null
 let candidates=[]
 for(const s of [0,1]){
  const x=sub(y,mul(axis,s)),rad=R+s*dr
  candidates.push(...roots(vv,2*dot(x,v),dot(x,x)-rad*rad))
 }
 if(k>1e-12)candidates.push(...roots(vv-D*D/k,2*(dot(v,y)-B*D/k),dot(y,y)-R*R-B*B/k))
 candidates=candidates.filter(t=>t>=-1e-8&&t<=1+1e-8).sort((x,y)=>x-y)
 for(const t0 of candidates){const t=clip(t0,0,1),h=hitAt(t)
  if(Math.abs(h.depth)<1e-5 && dot(v,h.normal)<-1e-8)return h}
 return null
}
export function firstTrunk(from,to,r,segments){
 let hit=null
 for(const seg of segments){
  // Cheap world-axis endpoint AABB intersection for broad phase.
  const pad=r+Math.max(seg.ra,seg.rb)
  if(from.some((x,i)=>Math.min(x,to[i])>Math.max(seg.a[i],seg.b[i])+pad||Math.max(x,to[i])<Math.min(seg.a[i],seg.b[i])-pad))continue
  const h=taperedContact(from,to,r,seg)
  if(h&&(!hit||h.t<hit.t-1e-8||Math.abs(h.t-hit.t)<1e-8&&h.depth>hit.depth))hit=h
 }return hit
}
export function resolveTrunkMove(from,to,segments,{publicFreeFlight=false,radius=.34,skin=.025}={}){
 if(!publicFreeFlight||!segments.length)return {position:[...to],contacts:[]}
 let p=[...from],remaining=sub(to,from);const contacts=[]
 for(let k=0;k<5;k++){
  const h=firstTrunk(p,add(p,remaining),radius,segments)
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
