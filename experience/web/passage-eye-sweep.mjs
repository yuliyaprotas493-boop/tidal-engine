// Public scene collision, in metres, relative to an immovable bird anchor (E/U/N).
// The camera has volume: samples the local terrain + any genuinely located local roof.
// This approximates a short camera arm, not navigation physics or an animal observation.
const DEG=111195.0802;
export function geographicEyeSweep(bird,surfaceAt,treeSweep){
 const valid=bird&&[bird.lon,bird.lat,bird.heightM].every(Number.isFinite)&&Math.abs(bird.lat)<89.9&&typeof surfaceAt==='function';
 if(!valid)return ()=>1;
 const east=1/(DEG*Math.cos(bird.lat*Math.PI/180)),north=1/DEG;
 const directions=[[0,0,1],[1,0,0],[-1,0,0],[0,1,0],[0,-1,0],[.63,.63,.45],[-.63,.63,.45],[.63,-.63,.45],[-.63,-.63,.45]];
 return function sweepEye(from,to,radius){
  if(![from?.east,from?.up,from?.north,to?.east,to?.up,to?.north,radius].every(Number.isFinite)||radius<0)return 0;
  const ex=to.east-from.east,up=to.up-from.up,nz=to.north-from.north;
  const tree=treeSweep?.(from,to,radius);
  const limit=Number.isFinite(tree)?Math.max(0,Math.min(1,tree)):1;
  if(typeof surfaceAt.upperBound==='function'){
   const x2=from.east+ex*limit,z2=from.north+nz*limit;
   const x0=Math.min(from.east,x2)-radius,x1=Math.max(from.east,x2)+radius;
   const z0=Math.min(from.north,z2)-radius,z1=Math.max(from.north,z2)+radius;
   const ceiling=surfaceAt.upperBound(bird.lon+x0*east,bird.lat+z0*north,bird.lon+x1*east,bird.lat+z1*north);
   const bottom=bird.heightM+Math.min(from.up,from.up+up*limit)-radius;
   if((ceiling===-Infinity||Number.isFinite(ceiling))&&bottom>ceiling+.001)return limit;
  }
  const len=Math.hypot(ex,up,nz)*limit;
  // Bounded short boom. Reject an unknown origin conservatively on an invalid probe,
  // while no local survey evidence alone must never invent a roof.
  const steps=Math.max(1,Math.ceil(len/Math.max(.12,Math.min(.4,radius*.65))));
  const intersects=t=>{
   const x=from.east+ex*t,z=from.north+nz*t,y=bird.heightM+from.up+up*t;
   for(const [dx,dz,dy] of directions){
    const s=surfaceAt(bird.lon+(x+dx*radius)*east,bird.lat+(z+dz*radius)*north);
    if(Number.isFinite(s)&&y-radius*dy<=s+.001)return true;
   }
   return false
  };
  if(intersects(0))return 0;
  for(let i=1;i<=steps;i++){
   const t=limit*i/steps;if(!intersects(t))continue;
   let a=limit*(i-1)/steps,b=t;
   for(let n=0;n<7;n++){const m=(a+b)/2;if(intersects(m))b=m;else a=m}
   return a
  }
  return limit
 }
}
