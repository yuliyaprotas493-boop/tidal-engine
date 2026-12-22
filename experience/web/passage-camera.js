// Producer and consumers share one Three frame. Global WGS84 p remains the BIRD;
// offsets here are local metres (east, up, north), not terrain UVs or trajectories.
export function makeChaseArm(T){
 const q=new T.Quaternion(),angles=new T.Euler(),a=new T.Vector3(),eye={east:0,up:0,north:0}
 const want={east:0,up:0,north:0},origin={east:0,up:0,north:0},tmp={east:0,up:0,north:0}
 const frame={anchor:a,eye,headingCos:1,headingSin:0,range:0,clipped:false,occluded:false,valid:true}
 let length=null
 const rad=.19
 return {reset(){length=null},step({heading,pitch=0,look=0,roll=0,rangeScale=1,aspect,dt=.016},sweep){
  // Camera-space point whose projection preserves the existing lower-third composition.
  if(!Number.isFinite(rangeScale)||rangeScale<=0)rangeScale=1
  if(!Number.isFinite(aspect)||aspect<=0)aspect=1
  if(!Number.isFinite(dt))dt=0
  const range=.83*5.6*rangeScale*Math.max(1,1.24/aspect),azC=Math.cos(heading),azS=Math.sin(heading)
  frame.headingCos=azC;frame.headingSin=azS
  q.setFromEuler(angles.set(pitch,-look,roll,'YXZ'));a.set(0,-range*.058,-range).applyQuaternion(q)
  want.east=-a.x*azC+a.z*azS;want.up=-a.y;want.north=a.x*azS+a.z*azC
  const full=Math.hypot(want.east,want.up,want.north)
  const hit=sweep?Math.max(0,Math.min(1,sweep(origin,want,rad))):1
  const cap=hit<1?Math.max(0,full*hit-.035):full
  frame.clipped=hit<1;frame.occluded=false;frame.valid=true
  if(!Number.isFinite(cap))throw Error('Non-finite chase sweep')
  // Enter tight clearance immediately; ease back in metres, independently of route speed.
  if(length===null||cap<length)length=cap
  else length+=(cap-length)*-Math.expm1(-8*Math.min(.1,Math.max(0,dt)))
  const amt=length/full
  eye.east=want.east*amt;eye.up=want.up*amt;eye.north=want.north*amt
  // If the bird starts inside a recent simulated obstacle, the segment has no line of sight.
  // Keep the real bird point: prefer a demonstrably clear desired eye, otherwise a tested
  // lateral/up escape. Mark the exceptional shot; never claim it is unobstructed.
  if(sweep&&hit===0&&sweep(origin,origin,rad)<1){
   frame.occluded=true;let safe=false
   for(const [x,y] of [[0,0],[0,1],[1,0],[-1,0],[0,3],[2,2],[-2,2],[0,7],[0,15]]){
    tmp.east=want.east+x*azC;tmp.up=want.up+y;tmp.north=want.north-x*azS
    if(sweep(tmp,tmp,rad)===1){Object.assign(eye,tmp);safe=true;break}
   }
   frame.valid=safe
   // There may be no valid close camera; disclose this, and do not edit the trajectory.
   length=null
  }
  // Actual eye-to-bird in the heading-aligned scene used by FlightLayer and escort projection.
  a.set(-eye.east*azC+eye.north*azS,-eye.up,eye.east*azS+eye.north*azC)
  frame.range=Math.hypot(eye.east,eye.up,eye.north)/Math.hypot(1,.058)
  return frame
 }}
}

// Place any local ENU-offset animal or marker relative to this exact physical eye.
// Use the renderer’s existing camera for pixel projection, including mouse look and roll.
export function projectWorldOffset(out,east,up,north,chase){
 const c=chase.headingCos,s=chase.headingSin,a=chase.anchor
 return out.set(a.x+east*c-north*s,a.y+up,a.z-east*s-north*c)
}
