// Producer and consumers share one geographic frame. Global WGS84 p remains the BIRD;
// offsets here are local metres (east, up, north), not terrain UVs or trajectories.
export function makeChaseArm(T){
 // Keep the Vector3 interface for the existing renderer; the native path needs just XYZ.
 const a=T?new T.Vector3():{x:0,y:0,z:0,set(x,y,z){this.x=x;this.y=y;this.z=z;return this}};
 const eye={east:0,up:0,north:0},q=new Float64Array(4)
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
  cameraQuaternion(q,pitch,look,roll)
  // Rotate (0,-0.058r,-r). This is the same YXZ transform as the original chase rig.
  const y=-range*.058,z=-range,[xq,yq,zq,wq]=q
  const tx=2*(yq*z-zq*y),ty=-2*xq*z,tz=2*xq*y
  a.set(wq*tx+yq*tz-zq*ty,y+wq*ty+zq*tx-xq*tz,z+wq*tz+xq*ty-yq*tx)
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

// Local +X right/+Y up/-Z forward. Heading is already applied to the WGS84 metre frame.
function cameraQuaternion(q,pitch,look,roll){
 const a=.5*pitch,b=-.5*look,c=.5*roll,ca=Math.cos(a),cb=Math.cos(b),cc=Math.cos(c),sa=Math.sin(a),sb=Math.sin(b),sc=Math.sin(c)
 q[0]=sa*cb*cc+ca*sb*sc;q[1]=ca*sb*cc-sa*cb*sc;q[2]=ca*cb*sc-sa*sb*cc;q[3]=ca*cb*cc+sa*sb*sc
 return q
}
// GL clip convention (WebGPU converts depth in WGSL); the actual products both use
// a 0.66-rad vertical lens at 1140 m, near=.08 m, far=90 km. No WebGL/Three dependency.
export function passageLens(){
 const q=new Float64Array(4),out=new Float64Array(16)
 return (pitch,look,roll,aspect,fov=.66)=>{
  cameraQuaternion(q,pitch,look,roll)
  const [x,y,z,w]=q,x2=x+x,y2=y+y,z2=z+z,xx=x*x2,xy=x*y2,xz=x*z2,yy=y*y2,yz=y*z2,zz=z*z2,wx=w*x2,wy=w*y2,wz=w*z2
  const f=1/Math.tan(.5*fov),sx=f/aspect,c=-(90000+.08)/(90000-.08)
  // P × inverse(rotation) in column-major layout, no additional model/view translation.
  const fill=(i,a,b,z)=>{out[i]=sx*a;out[i+1]=f*b;out[i+2]=c*z;out[i+3]=-z}
  fill(0,1-(yy+zz),xy-wz,xz+wy);fill(4,xy+wz,1-(xx+zz),yz-wx);fill(8,xz-wy,yz+wx,1-(xx+yy))
  out[14]=-2*90000*.08/(90000-.08);return out
 }
}
