// Near forest is a (procedurally baked) 3D canopy field, not a camera-facing
// stand. Slice the same volume along the best-conditioned world axis. Four
// alpha-cut slabs give true parallax at ground clearance; retain the distant
// stand atlas. Compatible with WebGL2 without raymarching or depth sorting.
export function drawWoodland(T,surface,capacity,wide=false,weather=false){
 const max=320
 const positions=new T.InstancedBufferAttribute(new Float32Array(2*capacity),2)
 const near=new T.InstancedBufferAttribute(new Float32Array(4*max),4)
 for(const attr of [near,positions])attr.setUsage(T.DynamicDrawUsage)
 function geometry(slices){
  const g=new T.InstancedBufferGeometry(),pos=[],idx=[]
  for(let i=0;i<slices;i++){
   const b=pos.length/3
   for(const [u,v] of [[0,0],[1,0],[1,1],[0,1]])pos.push(u,v,slices===1?4:i)
   idx.push(b,b+1,b+2,b,b+2,b+3)
  }
  g.setAttribute('position',new T.Float32BufferAttribute(pos,3));g.setIndex(idx)
  g.setAttribute(slices===1?'cell':'grove',slices===1?positions:near)
  g.instanceCount=0
  return g
 }
 const farGeometry=geometry(1),nearGeometry=geometry(4)
 const cloudInput=weather
 // Only compile weather code when the world supplies its shared simulation uniform.
 // If disabled or historical gate w==0, original irradiance is returned untouched.
 const weatherDecl=cloudInput?`
 float woodCover(){return weatherAir.w*smoothstep(.37,.90,weatherAir.x)*(.89+.11*clamp(weatherAir.z/4.8,0.,1.));}
 vec3 diffuseWood(){return mix(vec3(.065,.10,.15),vec3(.49,.56,.61),daylight);}
 `:''
 const cloudLight=(base,moments=true)=>cloudInput?`
  float closedSky=woodCover();if(closedSky>0.){
    colourScale=mix(colourScale,(${base})*diffuseWood(),closedSky);
    colourScale*=1.-.10*closedSky*clamp(weatherAir.y,0.,1.);
    ${moments?'lightXY*=1.-.88*closedSky;':''}
  }
 `:''
 const vertex=`${weatherDecl}
 #ifdef VOLUME
 attribute vec4 grove;
 #else
 attribute vec2 cell;
 #endif
 uniform float density;
 varying vec2 tileUV;
 varying vec3 colourScale;
 varying vec3 canopyDetail;
 varying vec2 lightXY;
 varying vec4 canopyAir;
 void main(){
  #ifdef VOLUME
  vec2 st=grove.xy;float inflate=grove.w;
  #else
  vec2 st=cell;float inflate=0.;
  #endif
  vec2 offset=(st-origin)/scaleUV,key=floor(st*vec2(31000.,28000.));
  float angle=6.283185*rnd(key+23.);
  vec2 rot=vec2(cos(angle),sin(angle));
  float seed=rnd(key),stand=textureLod(grainMap,st*3.2,0.).r;
  float altitude=groundHeight(st,offset);
  vec4 edge=textureLod(biomes,st,0.);
  vec4 detailCover=textureLod(detailMap,(st-detailBounds.xy)*detailBounds.zw,0.);
  if(detailCover.a>.1)edge=mix(edge,detailCover,tileBlend(st));
  float extent=smoothstep(.24,.87,edge.r)*(1.-smoothstep(.08,.38,edge.g));
  extent*=1.-smoothstep(.62+.68*density,1.12+1.45*density,length(offset));
  if(vertical>600.)extent*=1.-smoothstep(1270.,1480.,altitude+stand*72.);
  float span=(20.+stand*14.+seed*22.)*extent;
  float tall=(12.+stand*12.+rnd(key+4.)*18.)*extent;
  // Swizzle headings and orientation in physical metres, including steep
  // overflight. Every slice is fixed in the world; none turns with the head.
  vec2 dir=-offset*1000.;
  vec2 bx=vec2(rot.x,rot.y),bz=vec2(-rot.y,rot.x);
  vec3 signedRay=vec3(dot(dir,bx),eye-altitude-.46*tall,dot(dir,bz));vec3 ray=abs(signedRay);
  int axis=(ray.x>ray.z)?0:2;
  if(ray.y>max(ray.x,ray.z))axis=1;
  // Submit the slices nearest to the player first; covered leaves can
  // reject later fragments on depth. Crop dead texels before rasterisation.
  float slice=position.z;
  #ifdef VOLUME
  if(signedRay[axis]>0.)slice=3.-slice;
  #endif
  float tile=floor(8.*rnd(key+17.))*15.+float(axis*5)+slice;
  vec4 hull=texelFetch(woodland,ivec2(int(tile),640),0);
  vec2 uv=mix(hull.xy,hull.zw,position.xy);
  float s=.5+(slice-1.5)/4.*inflate;
  vec3 cube=axis==0?vec3(s,uv.y,uv.x):axis==1?vec3(uv.x,s,uv.y):vec3(uv.x,uv.y,s);
  vec2 rel=(bx*(cube.x-.5)+bz*(cube.z-.5))*span;
  vec2 nw=offset*1000.+rel;
  vec2 p=vec2(dot(nw,vec2(heading.y,-heading.x)),dot(nw,heading));
  tileUV=(vec2(mod(tile,12.),9.-floor(tile/12.))*64.+uv*63.+.5)/vec2(768.,641.);
  canopyDetail=vec3(cube.x+.37*cube.y,cube.z+.52*cube.y,inflate);
  float exposure=.82+.27*stand+.17*rnd(key+7.);
  float shadow=1.;
  if(vertical>600.){
   vec2 reach=world(vec2(sun.x,-sun.z))*scaleUV;
   float ridge=textureLod(relief,st+reach*.72,1.).r*vertical;
   shadow=.55+.45*smoothstep(-45.,40.,altitude+720.*sun.y-ridge);
  }else if(cloudSun.z>0.){
   vec2 blocker=groundKm(st)+wind+cloudSun.xy*(3.4-altitude*.001);
   shadow-=.36*cloudSun.z*smoothstep(.42,.75,textureLod(materials,mat2(.013,-.002,.003,.011)*blocker,1.).b);
  }
  vec2 solar=world(vec2(sun.x,-sun.z));
  lightXY=vec2(dot(bx,solar),dot(bz,solar))*daylight;
  float light=clamp(.95+.32*dot(rel/max(1.,span),solar),.74,1.17);
  colourScale=exposure*(.65+.42*cube.y)*light*mix(vec3(.14,.225,.33),vec3(1.12,1.,.96)*shadow,daylight);
  ${cloudLight('exposure*(.65+.42*cube.y)')}
  vec3 eyeRay=vec3(p.x,altitude-eye-1.+tall*cube.y,-p.y);
  canopyAir=vec4(0.,0.,0.,1.);
  // Vertex-frequency only. Use the shared simulation Sun/air in this same
  // view; private/historical imagery must not acquire fictional weather.
  if(weatherAir.w>.5&&dot(eyeRay,eyeRay)>3600.){
   float km=max(0.,length(eyeRay)*.001-.060),tr=exp(-airDepth(km,.026));
   vec3 dir=normalize(eyeRay);canopyAir=vec4((horizon(dir)+airglow(dir))*(1.-tr),tr);
  }
  gl_Position=projectionMatrix*viewMatrix*vec4(eyeRay,1.);
 }`
 const fragment=`

 varying vec2 tileUV;
 varying vec3 colourScale;
 varying vec3 canopyDetail;
 varying vec2 lightXY;
 varying vec4 canopyAir;
 void main(){
  vec4 x=texture2D(woodland,tileUV);
  if(x.a<.39)discard;
  vec3 material=x.rgb/max(x.a,.39);
  float foliage=clamp(material.r,0.,1.);
  float facing=clamp(dot(2.*material.gb-1.,lightXY),-.55,.55);
  float warm=smoothstep(.38,.74,foliage);
  vec3 ink=mix(vec3(.033,.063,.042),vec3(.147,.108,.049),warm);
  vec3 c=ink*(.64+.93*foliage)*colourScale*(.95+.68*facing)+twilight*vec3(.034,.017,.007)*foliage;
  #ifdef VOLUME
  float needles=texture2D(materials,canopyDetail.xy*2.73).g;
  c*=1.+(needles-.50)*.41*canopyDetail.z;
  #endif
  gl_FragColor=vec4(c*canopyAir.a+canopyAir.rgb,1.);
  #include <colorspace_fragment>
 }`
 surface(farGeometry,vertex,fragment,-1)
 surface(nearGeometry,'#define VOLUME 1\n'+vertex,'#define VOLUME 1\n'+fragment,-1)
 function upload(attr,count){
  if(count){attr.clearUpdateRanges();attr.addUpdateRange(0,count);attr.needsUpdate=true}
 }
 function update(n,u,v,sx,sy,clearance,density){
  // Partition the already culled cells in place. The contact-shadow pass still
  // receives all n cells exactly once. At cruising height no near loop runs.
  let far=n,used=0
  // Default: reserve real layer separation for the nearest 120 m of slant
  // range. The 160 m smooth fade intentionally does not fully open default
  // slabs at the 78 m safety floor. Broader, full volume is opt-in. All
  // stands still use the same shape, colour and relightable 3D bake.
  const r1=wide?.26+.20*density:.12,alt2=(Math.max(0,clearance)*.001)**2
  if(alt2<r1*r1){
   for(let i=0;i<far&&used<max;){
    const a=positions.array[2*i],b=positions.array[2*i+1],dx=(a-u)/sx,dy=(b-v)/sy
    const d2=dx*dx+dy*dy+alt2
    if(d2>=r1*r1){i++;continue}
    const t=Math.max(0,Math.min(1,(r1-Math.sqrt(d2))/.16))
    // The four planes collapse onto the far projection of the exact same
    // volume before switching LOD: no stochastic fade or transparent holes.
    // A very small separation preserves well-defined depth at the switch.
    near.setXYZW(used++,a,b,0,.002+.998*t*t*(3-2*t))
    const last=--far;positions.array[2*i]=positions.array[2*last];positions.array[2*i+1]=positions.array[2*last+1]
    positions.array[2*last]=a;positions.array[2*last+1]=b
   }
  }
  farGeometry.instanceCount=far;nearGeometry.instanceCount=used
  upload(positions,2*far);upload(near,4*used)
  return used
 }
 return {positions,update}
}
