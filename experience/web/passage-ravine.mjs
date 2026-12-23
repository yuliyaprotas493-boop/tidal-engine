// Illustrative flock challenge only. Fix the drainage axis at launch, not to
// subsequent camera turns. Distances in km; elevation in metres.
const {sin,abs,max,hypot}=Math
function smooth(a,b,x){
 const t=Math.min(1,max(0,(x-a)/(b-a)))
 return t*t*(3-2*t)
}
export function ravine(frame,u,v){
 const e=(u-frame.x)*1120,n=(v-frame.y)*1000
 const x=e*frame.w-n*frame.z,y=e*frame.z+n*frame.w
 const weight=1-smooth(19,27,hypot(x,y))
 if(!weight)return null
 const bank=bankAt(x,y)
 const a=x+.31*sin(y*1.7+x)+.14*sin(y*3.6-x*2)
 const folds=abs(sin(2.1*a+.7*y)+.33*sin(4.8*a-2*y)+.14*sin(x*10+y*7))
 const mass=510+188*sin(a*1.24+y*.76)+134*sin(y*1.85-a)-175*folds
 const rise=max(0,bank-.048)
 // Tributary spurs taper into the floodplain. Keep the navigation surface
 // in lockstep with the vertex function, including the outer ridge blend.
 const spur=sin(4.6*a-2.5*y+.63*sin(5*y+x))+.36*sin(11*x+7*y)
 const rib=sin(16*a+8*y+2*spur)
 const shoulder=(1-.68*smooth(1.5,4,rise))*smooth(.19,1.17,rise)*(78-75*abs(spur)+10*rib)
 const crest=smooth(2,5,rise)*sin(y*.91-x*.53)
 const height=65+shoulder+112*crest+smooth(0,.15,rise)*9+smooth(0,1.95,rise)*max(85,mass)
    +smooth(1.8,6,rise)*(490+260*sin(.86*y+a*.83)-194*folds)
 return {height,weight,bank}
}
export const ravineShader=`
uniform vec4 valleyFrame;
uniform float valleyOn;
vec3 ravine(vec2 st){
 if(valleyOn<.5)return vec3(0.,0.,1.);
 vec2 en=(st-valleyFrame.xy)*vec2(1120.,1000.);
 float x=dot(en,vec2(valleyFrame.w,-valleyFrame.z)),y=dot(en,valleyFrame.zw);
 float weight=1.-smoothstep(19.,27.,length(en));
 if(weight<=0.)return vec3(0.,0.,1.);
 float dx=x-.45*sin(y*1.31-.35)-.55*sin(y*.48+.08)-.08*sin(y*3.2);
 float bank=abs(dx)-(.119+.036*sin(y*2.1)+.017*sin(y*4.7));
 float a=x+.31*sin(y*1.7+x)+.14*sin(y*3.6-x*2.);
 float folds=abs(sin(2.1*a+.7*y)+.33*sin(4.8*a-2.*y)+.14*sin(x*10.+y*7.));
 float mass=510.+188.*sin(a*1.24+y*.76)+134.*sin(y*1.85-a)-175.*folds;
 float rise=max(0.,bank-.048);
 float spur=sin(4.6*a-2.5*y+.63*sin(5.*y+x))+.36*sin(11.*x+7.*y);
 float rib=sin(16.*a+8.*y+2.*spur);
 float shoulder=(1.-.68*smoothstep(1.5,4.,rise))*smoothstep(.19,1.17,rise)*(78.-75.*abs(spur)+10.*rib);
 float crest=smoothstep(2.,5.,rise)*sin(y*.91-x*.53);
 float h=65.+shoulder+112.*crest+smoothstep(0.,.15,rise)*9.+smoothstep(0.,1.95,rise)*max(85.,mass)
    +smoothstep(1.8,6.,rise)*(490.+260.*sin(.86*y+a*.83)-194.*folds);
 return vec3(h,weight,bank);
}
`

function bankAt(x,y){
 const dx=x-.45*sin(y*1.31-.35)-.55*sin(y*.48+.08)-.08*sin(y*3.2)
 const bank=abs(dx)-(.119+.036*sin(y*2.1)+.017*sin(y*4.7))
 return bank
}
// Avoid sampling ridge octaves for every woodland candidate.
export function onChannel(frame,u,v){
 const e=(u-frame.x)*1120,n=(v-frame.y)*1000
 const x=e*frame.w-n*frame.z,y=e*frame.z+n*frame.w
 return abs(x)<1.5&&abs(y)<23&&bankAt(x,y)<.063
}

// Regeneration patches run across the original field boundaries. A canopy
// opening is a real gap for both the renderer and the pilot collision sweep.
export function valleyStand(frame,u,v){
 const e=(u-frame.x)*1120,n=(v-frame.y)*1000
 if(e*e+n*n>361)return 0
 if(onChannel(frame,u,v))return 80
 const patch=sin(e*6+n*4)+.76*sin(n*13-e*8)+.43*sin(e*37+n*19)+.3*sin(e*54-n*79)
 return patch>-.23?10:30
}

// Same linear repeat and red noise samples as the near ground shader's shoreDistance.
// u,v are anchored to the original world coordinates, not the moving camera.
function surfaceBank(bank,u,v,grain){
 if(!grain||Math.abs(bank)>.065)return bank
 const px=u*1120,py=v*1000
 const at=k=>{const x=px*k,y=py*k,i=Math.floor(x),j=Math.floor(y),a=x-i,b=y-j,
  row=(j&511)<<9,next=((j+1)&511)<<9,l=i&511,r=(i+1)&511
  return (((1-a)*grain[row+l]+a*grain[row+r])*(1-b)+((1-a)*grain[next+l]+a*grain[next+r])*b)/255-.5}
 return bank+.013*at(32)+.043*at(6.7)+.028*at(.91)
}
// One cheap classification for a shared 4 m cell, not 3 texture interpolations
// per half-metre grass root. ±9 m covers the distance derivative across its
// half diagonal, the ≤0.23 m root jitter and the close shader's antialias band.
export function dryRavineRoots(frame,grain){
 const tags=new Float64Array(1024),dry=new Uint8Array(1024);tags.fill(-1)
 return (u,v)=>{
  const i=Math.floor(u*280000),j=Math.floor(v*250000),key=j*280000+i,slot=((j&31)<<5)+(i&31)
  if(tags[slot]===key)return dry[slot]!==0
  const a=(i+.5)/280000,b=(j+.5)/250000,e=(a-frame.x)*1120,n=(b-frame.y)*1000,x=e*frame.w-n*frame.z
  // No synthetic river beyond the maximum meander; beyond the half-blend
  // radius this water no longer dominates an otherwise dry geographic cell.
  const ok=Math.abs(x)>1.35||e*e+n*n>=529||surfaceBank(bankAt(x,e*frame.z+n*frame.w),a,b,grain)>.009
  tags[slot]=key;dry[slot]=ok?1:0;return ok
 }
}
// Interpret the visible teaching scene without changing the geographic chart or research records.
// The small, textured shore wiggles by up to 42 m; report a shore zone, not a made-up exact line.
export function sceneHabitat(frame,u,v,geographic,grain){
 const e=(u-frame.x)*1120,n=(v-frame.y)*1000,d=hypot(e,n)
 if(d>=27)return null
 const x=e*frame.w-n*frame.z,y=e*frame.z+n*frame.w,bank=surfaceBank(bankAt(x,y),u,v,grain)
 const blend=1-smooth(19,27,d),water=1-smooth(-.045,.045,bank)
 const stand=valleyStand(frame,u,v)
 const edge=grain ? .009 : .045
 const marked=bank< -edge?'水面':bank<=edge?'河岸':stand===10?'森林':stand===30?'草地':stand===80?'河滩':'开阔地'
 return {source:'generated-ravine',geographic,blend,water,wooded:stand===10?1:stand===30?.25:stand===80?0:null,
  label:blend===1?marked:'河谷过渡带'}
}
