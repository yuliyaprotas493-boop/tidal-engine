// The public flight uses the existing geographic clock. No timestamp,
// navigation, weather or survey input is changed by the lighting pass.
import * as T from 'three'

const rad=Math.PI/180,{sin,cos,asin,atan2,sqrt}=Math
// Low-order lunar mean elements, then equatorial -> local horizon.
// For visualisation only: not a navigational ephemeris.
function moonAt(p,heading,out){
 const days=(p.ms-946728000000)/86400000
 const lon=rad*(218.316+13.176396*days+6.289*sin(rad*(134.963+13.064993*days)))
 const lat=rad*5.128*sin(rad*(93.272+13.229350*days))
 const ob=rad*23.4397,phi=p.lat*rad
 const ra=atan2(sin(lon)*cos(ob)-Math.tan(lat)*sin(ob),cos(lon))
 const dec=asin(sin(lat)*cos(ob)+cos(lat)*sin(ob)*sin(lon))
 const ha=rad*(280.16+360.9856235*days+p.lon)-ra
 const az=atan2(-sin(ha),Math.tan(dec)*cos(phi)-sin(phi)*cos(ha))-heading
 const y=sin(phi)*sin(dec)+cos(phi)*cos(dec)*cos(ha)
 const horizontal=sqrt(Math.max(0,1-y*y))
 out.set(sin(az)*horizontal,y,-cos(az)*horizontal)
}

// A small periodic erosion field (local, generated once). Cloud positions
// and the broad coverage use the world's existing surface/meteorology.
function volume(){
 const n=64,bytes=new Uint8Array(n*n*n)
 let seed=71403
 for(const [cells,gain] of [[8,157],[16,68],[32,30]]){
  const m=cells-1,step=n/cells
  const size=cells**3,field=new Float32Array(size),row=new Float64Array(cells+1)
  for(let i=0;i<size;i++){
   seed=(Math.imul(1664525,seed)+1013904223)>>>0
   field[i]=seed/4294967296*gain
  }
  const ease=Array.from({length:step},(_,j)=>{const a=j/step;return a*a*(3-2*a)})
  let offset=0
  for(let z=0;z<n;z++)for(let y=0;y<n;y++){
   const j=y/step|0,k=z/step|0,b=ease[y%step],c=ease[z%step]
   const u=(k*cells+j)*cells,v=(k*cells+((j+1)&m))*cells
   const w=(((k+1)&m)*cells+j)*cells,t=(((k+1)&m)*cells+((j+1)&m))*cells
   // Both ends of a coarse X cell are the same for each fine X in this
   // row. Keep them in double precision to preserve all quantised bytes.
   for(let i=0;i<cells;i++)
    row[i]=(field[u+i]*(1-b)+field[v+i]*b)*(1-c)+(field[w+i]*(1-b)+field[t+i]*b)*c
   row[cells]=row[0]
   for(let i=0;i<cells;i++){
    const l=row[i],delta=row[i+1]-l
    for(let x=0;x<step;x++)bytes[offset++]+=l+delta*ease[x]
   }
  }
 }
 const tex=new T.Data3DTexture(bytes,n,n,n)
 tex.format=T.RedFormat;tex.minFilter=tex.magFilter=T.LinearFilter
 tex.wrapS=tex.wrapT=tex.wrapR=T.RepeatWrapping;tex.needsUpdate=true
 return tex
}

// Shared by ground, water and sky. Key direction is in the same frame as
// the live solar ephemeris; converting it to east/north makes the field
// stationary when orbiting the bird.
export const skyLight=`
 uniform vec3 lunarDir;
 uniform float lunarPower;
 float opticalCover(vec2 xy){
  vec2 st=mat2(.013,-.002,.003,.011)*xy*(1.+2.1*valleyOn);
  float a=textureLod(materials,st,1.).b;
  float b=textureLod(materials,st*2.39+.21,1.).b;
  return .79*a+.21*b;
 }
 float cloudLoss(vec2 ground,float height,vec3 key){
  if(key.y<=.002||height>cloudLevel()+.62)return 0.;
  vec2 offset=world(vec2(key.x,-key.z))*(cloudLevel()+.31-height)/max(key.y,.045);
  return cloudDeck(opticalCover(ground+wind+offset))*smoothstep(.002,.09,key.y);
 }
 vec3 afterglow(vec3 v){
  float facing=max(0.,dot(normalize(sun.xz+.00001),normalize(v.xz+.00001)));
  float band=exp(-pow(abs(sun.y+.095)/.127,2.));
  float sunset=smoothstep(-.088,.045,sun.y)*(1.-smoothstep(.098,.34,sun.y));
  return (vec3(.49,.132,.038)*(.19+.81*pow(facing,3.))*band+
     vec3(.51,.123,.012)*sunset*pow(facing,4.))*exp(-max(.0,v.y)*13.);
 }
`
export const cloudSky=`
 uniform highp sampler3D airVolume;
 uniform bool lightRelief;
 float massAt(vec3 pos,float h,float weather){
  vec3 q=pos*vec3(.081,.081,.156)*mix(vec3(1.),vec3(1.45,1.45,1.72),valleyOn);
  float large=textureLod(airVolume,q,0.).r;
  float fine=textureLod(airVolume,q*3.34+vec3(.11,.31,.23),0.).r;
  float base=smoothstep(.0,.26,h)*(1.-smoothstep(.38,1.,h));
  float amount=mix(.53,weatherAir.x,weatherAir.w);
  float field=.36*weather+.50*large+.14*fine+.257*(amount-.54);
  field+=valleyOn*(.068*(weather-.5)+.027);
  return smoothstep(.493,.691,field-.44*(1.-base));
 }
 vec4 scatterLayer(vec3 d,vec2 bearing,vec3 haze,vec3 key){
  float y0=eye*.001;
  float bottom=cloudLevel();
  float thickness=.68+.33*weatherAir.x*weatherAir.w;
  float first=max(0.,(bottom-y0)/max(.001,d.y));
  float last=min(30.,(bottom+thickness-y0)/max(.001,d.y));
  if(last<=first||d.y<=.001)return vec4(0.,0.,0.,1.);
  vec2 base=groundKm(origin)+wind;
  vec3 light=vec3(world(vec2(key.x,-key.z)),key.y);
  // Integrate curved shells only over the occupied cloud slab. Stable
  // midpoints remove the screen-space lattice; a fixed per-tier count
  // avoids boundaries between different sample counts on adjacent rays.
  // Preserve the existing rescue and generated valley distributions.
  float firstLog=log(1.+first*.5);
  // Entering the low deck lengthens grazing rays. Increase the uniform
  // per-frame budget gradually near its base, not by a per-pixel count.
  float nearDeck=1.-smoothstep(.10,.45,bottom-y0);
  float samples=lightRelief?5.:valleyOn>.5?34.:12.+12.*nearDeck;
  float stride=(log(1.+last*.5)-firstLog)/samples;
  float offset=.5;
  float viewLight=max(dot(d,key),0.);
  float phase=.35*pow(viewLight,5.)+1.42*pow(viewLight,28.)+2.24*pow(viewLight,128.);
  float daylightKey=smoothstep(-.057,.085,sun.y);
  vec3 tint=mix(vec3(.33,.52,.91)*lunarPower,
                mix(vec3(1.95,.61,.14),vec3(1.,.975,.92),smoothstep(.11,.39,sun.y)),daylightKey);
  vec3 ambient=mix(vec3(.004,.009,.023),vec3(.112,.17,.29),daylight);
  vec3 ember=vec3(.42,.139,.046)*twilight*pow(max(.0,dot(d,sun)),3.);
  vec3 radiance=vec3(0.);
  float trans=1.;
  for(int j=0;j<34;j++){
   if(float(j)>=samples)break;
   // The final fractional shell shrinks continuously to zero; no abrupt
   // whole-sky shift or missing segment when the altitude budget changes.
   float portion=min(1.,samples-float(j));
   float t=2.*(exp(firstLog+(float(j)+offset*portion)*stride)-1.);
   if(t<first)continue;
   float stepKm=(2.+t)*stride*portion;
   vec3 pos=vec3(base+bearing*t,y0+d.y*t);
   float h=(pos.z-bottom)/thickness;
   float weather=opticalCover(pos.xy);
   float rho=massAt(pos,h,weather);
   if(rho<.006)continue;
   float tau=lightRelief?2.42*massAt(pos+light*.39,h+light.z*.39/thickness,weather):.89*massAt(pos+light*.15,h+light.z*.15/thickness,weather)
            +1.53*massAt(pos+light*.51,h+light.z*.51/thickness,weather);
   float beer=exp(-tau*1.93)+.138*exp(-tau*.45);
   vec3 scatter=ambient*(.64+1.29*h)+ember*(.35+beer)
       +tint*beer*(.48+1.1*h+phase*(1.-.65*rho));
   float opacity=(1.-exp(-rho*stepKm*7.5))*(1.-smoothstep(14.,30.,t));
   radiance+=trans*opacity*mix(scatter,haze,smoothstep(4.,29.,t)*.84);
   trans*=1.-opacity;
   if(trans<.012)break;
  }
  return vec4(radiance,trans);
 }
 vec3 moonlight(vec3 ray){
  if(lunarPower<.0001)return vec3(0.);
  float a=length(ray-lunarDir);
  vec3 tangent=(ray-lunarDir*dot(ray,lunarDir))/.00455;
  vec3 surface=tangent-lunarDir*sqrt(max(.0,1.-dot(tangent,tangent)));
  float terminator=smoothstep(-.06,.065,dot(surface,sun));
  float disk=(1.-smoothstep(.0039,.0054,a))*(.023+12.*terminator);
  vec3 halo=vec3(.27,.51,.94)*(.65*exp(-a*12.)+2.1*exp(-a*85.));
  return lunarPower*(halo+disk*vec3(1.05,1.13,1.22));
 }
`

// Render the live scene into linear HDR. Texture mips are also the luminance
// pyramid and wide bloom taps. No GPU readback, separate RAF or second camera.
const film=`
 uniform sampler2D radiance;
 uniform float daytime;
 varying vec2 st;
 vec3 glint(float level){
  vec3 c=textureLod(radiance,st,level).rgb;
  return max(vec3(0.),c-mix(.18,.88,daytime));
 }
 void main(){
  vec3 c=texture2D(radiance,st).rgb;
  vec3 avg=textureLod(radiance,vec2(.5),11.).rgb;
  float y=dot(avg,vec3(.2126,.7152,.0722));
  float gain=clamp(pow(mix(.095,.234,daytime)/max(.006,y),.45),.71,2.75);
  vec3 glow=.125*glint(1.8)+.16*glint(3.3)+.14*glint(4.9);
  c=max(vec3(0.),(c+glow)*gain);
  // Filmic highlight shoulder without lifting the night-time black point.
  c=c*(1.+c*.115)/(1.+c*.92);
  c*=.84+.25*smoothstep(.016,.32,c);
  float l=dot(c,vec3(.2126,.7152,.0722));
  c=max(mix(vec3(l),c,1.095),vec3(0.));
  vec2 edge=st-.5;
  gl_FragColor=vec4(c*(1.-.37*dot(edge,edge)),1.);
  #include <colorspace_fragment>
 }`

export function flightLightRelief(mode,inspect,saving){
 return !inspect&&(mode==='speed'||(mode==='auto'&&saving===true))
}
// Public alpine direct beam only. Same eight distances and softness as terrain;
// evaluate at each airborne receiver's actual altitude, not at a grass root.
// Camera heading/range/pitch never enter this profile.
export function airborneRidge(support,floor){
 const weights=Array.from({length:8},()=>({value:1,u:NaN,v:NaN,e:NaN,n:NaN,limit:new Float64Array(8)}));
 const slots=new Float32Array(7).fill(1),radii=Float64Array.from({length:8},(_,i)=>67*(i+1)*(i+1));
 function sample(o,u,v,z,e,n,up,sx,sy){
  if(!support(u,v)||!Number.isFinite(z)){o.u=NaN;return 1}
  if(!Number.isFinite(o.u)||Math.abs((u-o.u)/sx)+Math.abs((v-o.v)/sy)>.001||
    Math.abs(e-o.e)+Math.abs(n-o.n)>.00015||Math.abs(up-o.up)>.0001){
   o.u=u;o.v=v;o.e=e;o.n=n;o.up=up;
   for(let i=0;i<8;i++){const r=radii[i],x=u+.001*r*e*sx,y=v+.001*r*n*sy;
    o.limit[i]=support(x,y)?floor(x,y)-r*up:-Infinity}
  }
  let beam=1;
  for(let i=0;i<8&&beam>0;i++){const t=Math.max(0,Math.min(1,.5+(z+7-o.limit[i])/(2*(6+.017*radii[i]))));beam=Math.min(beam,t*t*(3-2*t))}
  return beam
 }
 let live=false;
 return {weights,slots,stage(on,u,v,z,sun,sx,sy,wild){
  if(!on||!sun||sun.up<=.002){if(live){for(const w of weights){w.value=1;w.u=NaN}slots.fill(1);live=false}return}
  live=true;const t=Math.max(0,Math.min(1,(sun.up-.002)/.043)),day=t*t*(3-2*t),h=Math.sqrt(Math.max(0,1-sun.up*sun.up)),e=h*Math.sin(sun.az),n=h*Math.cos(sun.az);
  weights[0].value=1-day*(1-sample(weights[0],u,v,z,e,n,sun.up,sx,sy));
  for(let i=0;i<7;i++){const q=wild?.slots?.[i],w=weights[i+1];w.value=q&&q.id===i?
   sample(w,u+.001*q.east*sx,v+.001*q.north*sy,z+q.up,e,n,sun.up,sx,sy):1;w.value=1-day*(1-w.value);slots[i]=w.value}
 }}
}

export function passageLight(layer,un,ground=null){
 const ridge=ground?airborneRidge(ground.support,ground.floor):null;
 const {r,scene,sun,sky}=layer
 const moon=new T.Vector3(),target=sun.target
 const air=volume()
 Object.assign(un,{lightRelief:{value:false},airVolume:{value:air},lunarDir:{value:moon},lunarPower:{value:0}})
 const makeTarget=()=>r.extensions.has('EXT_color_buffer_float')?new T.WebGLRenderTarget(1,1,{
   type:T.HalfFloatType,generateMipmaps:true,minFilter:T.LinearMipmapLinearFilter
 }):null
 let hdr=makeTarget(),lost=false
 const camera=new T.OrthographicCamera(-1,1,1,-1,0,1)
 const quad=new T.Mesh(new T.PlaneGeometry(2,2),new T.ShaderMaterial({
  uniforms:{radiance:{value:hdr?.texture},daytime:un.daylight},
  vertexShader:'varying vec2 st;void main(){st=uv;gl_Position=vec4(position.xy,0.,1.);}',
  fragmentShader:film,depthTest:false,depthWrite:false,toneMapped:false
 }))
 quad.frustumCulled=false
 const shadow=sun.shadow
 shadow.mapSize.set(768,768);shadow.normalBias=.0013;shadow.bias=-.00007
 Object.assign(shadow.camera,{left:-1.34,right:1.34,top:1.34,bottom:-1.34,near:.1,far:10})
 shadow.camera.updateProjectionMatrix()
 r.shadowMap.enabled=true;r.shadowMap.type=T.PCFSoftShadowMap
 sun.castShadow=true;scene.add(target)
 // Retire the old renderer-generation attachments on loss, not later during
 // the next physical resize or quality change. Frames can arrive between
 // contextlost and contextrestored; never give those frames a dead target.
 function loseTargets(){
  lost=true;hdr?.dispose();hdr=null;quad.material.uniforms.radiance.value=null
  shadow.dispose();shadow.map=shadow.mapPass=null;shadow.needsUpdate=true
  air.dispose();air.needsUpdate=true
 }
 function restoreTargets(){if(!lost)return;hdr=makeTarget();quad.material.uniforms.radiance.value=hdr?.texture;lost=false}
 r.domElement?.addEventListener?.('webglcontextlost',loseTargets)
 r.domElement?.addEventListener?.('webglcontextrestored',restoreTargets)
 const seen=new WeakSet()
 function feathers(o){
  if(!o.isSkinnedMesh||seen.has(o))return
  seen.add(o);o.castShadow=o.receiveShadow=true
  const m=o.material
  if(!m?.isMeshStandardMaterial||m.roughness<.58||seen.has(m))return
  seen.add(m)
  const previous=m.onBeforeCompile
  m.onBeforeCompile=function(shader,renderer){
   previous.call(this,shader,renderer)
   shader.fragmentShader=shader.fragmentShader.replace('#include <opaque_fragment>',`
    #if NUM_DIR_LIGHTS > 0
     vec3 look=normalize(vViewPosition);
     float grazing=pow(1.-abs(clamp(dot(normal,look),-1.,1.)),2.8);
     float forward=pow(max(0.,dot(-look,directionalLights[0].direction)),3.);
     // One celestial key: reuse Three's already shadowed direct colour.
     // In a different multi-light rig directLight may refer to another light.
     #if NUM_DIR_LIGHTS == 1 && NUM_SPOT_LIGHTS == 0 && NUM_POINT_LIGHTS == 0
      vec3 featherKey=directLight.color;
     #else
      vec3 featherKey=directionalLights[0].color;
     #endif
     outgoingLight+=featherKey*grazing*(.04+.23*forward);
    #endif
    #include <opaque_fragment>`)
  }
  m.needsUpdate=true
 }
 const ridgeMaterials=new WeakSet();
 function alpineFeathers(o){
  if(!o.isSkinnedMesh||seen.has(o))return;
  feathers(o);const m=o.material;
  if(!m?.isMeshStandardMaterial||ridgeMaterials.has(m))return;
  const id=o.userData.tidalCompanionId;let w=Number.isInteger(id)?ridge.weights[id+1]:null;
  if(!w){const root=layer.flock?.members[0]?.root;for(let p=o;p;p=p.parent)if(p===root){w=ridge.weights[0];break}}
  if(!w)return;
  ridgeMaterials.add(m);const previous=m.onBeforeCompile,key=m.customProgramCacheKey();
  m.onBeforeCompile=function(shader,renderer){
   previous.call(this,shader,renderer);shader.uniforms.tidalRidge=w;
   const call='getDirectionalLightInfo( directionalLight, directLight );';
   const lights=T.ShaderChunk.lights_fragment_begin.replace(call,call+' directLight.color*=tidalRidge;');
   shader.fragmentShader='uniform float tidalRidge;\n'+shader.fragmentShader.replace('#include <lights_fragment_begin>',lights)
  };
  m.customProgramCacheKey=()=>key+'|tidal-airborne-ridge';m.needsUpdate=true
 }
 let transmission=1,dome=null
 // After the shared mixer has posed the wings, before Three builds its
 // shadow list. Preserve the existing low-flight ground footprint callback.
 const before=scene.onBeforeRender
 scene.onBeforeRender=function(...args){
  before.apply(this,args)
  const leader=layer.flock?.members[0]?.root
  if(!leader)return
  const solar=un.sun.value,day=un.daylight.value,blue=un.lunarPower.value
  const direct=T.MathUtils.smoothstep(solar.y,-.009,.068)
  const warmth=1-T.MathUtils.smoothstep(solar.y,.012,.39)
  const lunar=direct<.02&&blue>.001
  target.position.copy(leader.position)
  sun.position.copy(target.position).addScaledVector(lunar?moon:solar,4.2)
  sun.updateMatrixWorld();target.updateMatrixWorld()
  if(lunar)sun.color.setRGB(.42,.70,1.)
  else sun.color.setRGB(1.,.96-.45*warmth,.86-.68*warmth)
  // Match the terrain's lunar radiance scale rather than giving the Moon the
  // irradiance of a second midday Sun. The world still owns phase and direction.
  sun.intensity=(lunar ? .91*blue : 3.76*direct)*transmission
  shadow.autoUpdate=sun.intensity>.003
  const mix=dome?.blend??0,twilight=un.twilight.value
  const studio=.83+.58*day+.29*twilight
  // FlightLayer already evaluated the world LUT at the bird, including ground
  // bounce and dusk chroma. Keep it in twilight; don't overwrite midnight with
  // a constant blue studio hemisphere. Preserve the authored daytime response.
  const fallback=dome?1:Math.max(.004,day+.09*twilight)
  const incoming=sky.intensity*mix,authored=studio*(1-mix)*fallback
  sky.color.multiplyScalar(incoming)
  sky.color.r+=authored*(.27+.35*day)
  sky.color.g+=authored*(.44+.34*day)
  sky.color.b+=authored*(.875+.125*day)
  sky.groundColor.multiplyScalar(incoming)
  sky.groundColor.r+=authored*(.13+.29*day)
  sky.groundColor.g+=authored*(.20+.17*day)
  sky.groundColor.b+=authored*(.36-.055*day)
  sky.intensity=1
  if(layer.rim)layer.rim.intensity=0 // one celestial key, no invented night rim
  scene.traverse(ridge?alpineFeathers:feathers)
 }
 return {
  ridge,
  begin(p,heading,w,h,direct,subjectDome=null,saving=false){
   if(lost)return
   const relief=flightLightRelief(p.displayMode,p.inspectFrame,saving)
   if(un.lightRelief.value!==relief){
    un.lightRelief.value=relief
    // The strength and direction of the celestial key are unchanged. Match
    // the local bird shadow resolution to the relief tier's native pixels.
    if(shadow.map){shadow.map.dispose();shadow.map=null}
    shadow.mapSize.set(relief?384:768,relief?384:768)
    if(relief&&hdr)hdr.dispose()
   }
   transmission=direct;dome=subjectDome
   moonAt(p,heading,moon)
   const phase=(1-moon.dot(un.sun.value))*.5
   un.lunarPower.value=T.MathUtils.smoothstep(moon.y,-.012,.105)*phase*
       (1-T.MathUtils.smoothstep(un.sun.value.y,-.16,-.006))
   if(hdr&&!relief){hdr.setSize(w,h);r.setRenderTarget(hdr)}else r.setRenderTarget(null)
  },
  finish(){
   if(!hdr||un.lightRelief.value)return
   r.setRenderTarget(null);r.render(quad,camera)
  },
  dispose(){
   r.domElement?.removeEventListener?.('webglcontextlost',loseTargets)
   r.domElement?.removeEventListener?.('webglcontextrestored',restoreTargets)
   scene.onBeforeRender=before;scene.remove(target)
   shadow.dispose();air.dispose();hdr?.dispose();quad.geometry.dispose();quad.material.dispose()
  }
 }
}
