import {standSeed,treeField,canopyGrain,treeFrustum,treeInView,woodlandTemplate} from './tree-sites.mjs'
// Stable surveyed-region terrain, illustrative woodland. The distant optical
// silhouette, middle individual plants and physical near tree share stem seeds.
export function drawWoodland(T,surface,capacity,wide=false,inputs){
 const field=treeField(inputs)
 const max=320
 const positions=new T.InstancedBufferAttribute(new Float32Array(2*capacity),2)
 let near=new T.InstancedBufferAttribute(new Float32Array(4*max),4)
 let pattern=new T.InstancedBufferAttribute(new Float32Array(4*max),4)
 for(const attr of [near,positions,pattern])attr.setUsage(T.DynamicDrawUsage)
 function geometry(slices){
  const g=new T.InstancedBufferGeometry(),pos=[],idx=[]
  for(let i=0;i<slices;i++){
   const b=pos.length/3
   for(const [u,v] of [[0,0],[1,0],[1,1],[0,1]])pos.push(u,v,slices===1?4:i)
   idx.push(b,b+1,b+2,b,b+2,b+3)
  }
  g.setAttribute('position',new T.Float32BufferAttribute(pos,3));g.setIndex(idx)
  g.setAttribute(slices===1?'cell':'grove',slices===1?positions:near);if(slices!==1)g.setAttribute('genome',pattern)
  g.instanceCount=0
  return g
 }
 const farGeometry=geometry(1),nearGeometry=geometry(26)
 // One byte per visible far grove; no new texture or fragment sample, private paths allocate none.
 const standAttr=inputs.canopy?new T.InstancedBufferAttribute(new Uint8Array(capacity),1):null
 if(standAttr){standAttr.setUsage(T.DynamicDrawUsage);farGeometry.setAttribute('standHeight',standAttr)}
 let hadSurvey=false
 const cloudInput=Boolean(inputs.weather)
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
 const canopyPass=cloudInput?`
 vec4 woodlandAir(vec3 eyeRay){
  if(weatherAir.w<=.5||dot(eyeRay,eyeRay)<=3600.)return vec4(0.,0.,0.,1.);
  float km=max(0.,length(eyeRay)*.001-.060),tr=exp(-airDepth(km,.026));
  vec3 dir=normalize(eyeRay),c=(horizon(dir)+airglow(dir))*(1.-tr);
  #ifdef SKY_CLOUD_MEDIA
  float optics;c=opticalCloud(dir,length(eyeRay)*.001,c,optics);tr*=optics;
  #endif
  return vec4(c,tr);
 }
`:'vec4 woodlandAir(vec3 eyeRay){return vec4(0.,0.,0.,1.);}'
 const vertex=`${inputs.habitatShader||''}
 ${weatherDecl}
 ${canopyPass}
 #ifdef VOLUME
 attribute vec4 grove,genome;
 #else
 attribute vec2 cell;
 ${standAttr?'attribute float standHeight;':''}
 #endif
 uniform float density;
 varying vec2 tileUV;
 varying vec3 colourScale;
 varying vec3 canopyDetail;
 varying vec2 lightXY;
 varying vec4 canopyAir;
float standHash(ivec2 k,uint salt){uint h=(uint(k.x)+salt)*0x045d9f3bu^(uint(k.y)-salt)*0x27d4eb2du;h=(h^(h>>16u))*0x85ebca6bu;return float((h^(h>>13u))>>8u)/16777216.;}
 void main(){
  #ifdef VOLUME
  vec2 st=grove.xy;float inflate=grove.w;
  #else
  vec2 st=cell;float inflate=0.;
  #endif
  vec2 offset=(st-origin)/scaleUV,key=floor(st*vec2(31000.,28000.));
  ivec2 ik=ivec2(floor(st*(vertical>600.?vec2(4800.,5600.):vec2(31000.,28000.))));
  #ifdef VOLUME
  float angle=genome.y;
  #else
  float angle=6.283185*standHash(ik,23u);
  #endif
  vec2 rot=vec2(cos(angle),sin(angle));
  float seed=standHash(ik,0u),stand=textureLod(grainMap,st*3.2,0.).r;
  float altitude=groundHeight(st,offset);
  vec4 edge=textureLod(biomes,st,0.);
  vec4 detailCover=textureLod(detailMap,(st-detailBounds.xy)*detailBounds.zw,0.);
  if(detailCover.a>.1)edge=mix(edge,detailCover,tileBlend(st));
  ${inputs.habitatShader?'nativeGrove(st,edge);':''}
  float extent=smoothstep(.24,.87,edge.r)*(1.-smoothstep(.08,.38,edge.g));
  extent*=1.-smoothstep(.62+.68*density,1.12+1.45*density,length(offset));
  if(vertical>600.)extent*=1.-smoothstep(1270.,1480.,altitude+stand*72.);
  float span=(20.+stand*14.+seed*22.)*extent;
  float tall=(12.+stand*12.+standHash(ik,4u)*18.)*extent;
  #ifdef VOLUME
  span=genome.z;tall=${standAttr?'abs(genome.w)':'genome.w'};
  #else
  ${standAttr?'if(standHeight>1.)tall=(standHeight-1.)*.25*extent;':''}
  #endif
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
  float tile=floor(8.*standHash(ik,17u))*15.+float(axis*5)+slice;
  vec4 hull=texelFetch(woodland,ivec2(int(tile),833),0);
  vec2 uv=mix(hull.xy,hull.zw,position.xy);
  float s=.5+(slice-1.5)/4.*inflate;
  vec3 cube=axis==0?vec3(s,uv.y,uv.x):axis==1?vec3(uv.x,s,uv.y):vec3(uv.x,uv.y,s);
  vec2 rel=(bx*(cube.x-.5)+bz*(cube.z-.5))*span;
  vec2 nw=offset*1000.+rel;
  vec2 p=vec2(dot(nw,vec2(heading.y,-heading.x)),dot(nw,heading));
  tileUV=(vec2(mod(tile,12.),9.-floor(tile/12.))*64.+uv*63.+vec2(.5,192.5))/vec2(768.,834.);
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
  lightXY.x=axis==0?lightXY.y:axis==2?lightXY.x:.7071*(lightXY.x+lightXY.y);
  float light=clamp(.95+.32*dot(rel/max(1.,span),solar),.74,1.17);
  colourScale=exposure*(.65+.42*cube.y)*light*mix(vec3(.14,.225,.33),vec3(1.12,1.,.96)*shadow,daylight);
  ${cloudLight('exposure*(.65+.42*cube.y)')}
  vec3 eyeRay=vec3(p.x,altitude-eye-1.+tall*cube.y,-p.y);
  canopyAir=woodlandAir(eyeRay);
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
  #ifdef VOLUME
  float facing=clamp(dot(2.*material.gb-1.,lightXY),-.55,.55);
  #else
  float facing=clamp((2.*material.g-1.)*lightXY.x,-.55,.55);
  #endif
  float warm=clamp(material.b,0.,1.);
  vec3 ink=warm<.16?mix(vec3(.029,.049,.035),vec3(.047,.065,.037),warm/.16):
    warm<.45?mix(vec3(.047,.065,.037),vec3(.069,.101,.047),(warm-.16)/.29):
    mix(vec3(.069,.101,.047),vec3(.127,.106,.050),(warm-.45)/.55);
  vec3 c=ink*(.34+1.24*pow(foliage,1.66))*colourScale*(.95+.68*facing)+twilight*vec3(.034,.017,.007)*foliage;
  #ifdef VOLUME
  float needles=texture2D(materials,canopyDetail.xy*2.73).g;
  c*=1.+(needles-.50)*.41*canopyDetail.z;
  #endif
  gl_FragColor=vec4(c*canopyAir.a+canopyAir.rgb,1.);
  #include <colorspace_fragment>
 }`
 const individual=vertex.slice(0,vertex.indexOf('  vec2 dir=-offset'))+`
  // Per-stem ground altitude; treetops parallax independently at low altitude.
  vec2 bx=rot,bz=vec2(-rot.y,rot.x);
  int geneBits=int(genome.x),k=geneBits&7,stem=int(position.z);
 int blocked=stem<13?int(grove.z):(geneBits>>3);
 if(((blocked>>(stem%13))&1)!=0){gl_Position=vec4(2.,2.,2.,1.);return;}
  int adr=2*(26*k+stem);
  vec4 m=texelFetch(woodland,ivec2(adr,832),0),v=texelFetch(woodland,ivec2(adr+1,832),0);
  vec2 rel=(bx*(m.x-.5)+bz*(m.y-.5))*span;
  vec2 loc=offset+rel*.001;
  altitude=groundHeight(st+rel*.001*scaleUV,loc);
  vec2 p=vec2(dot(loc,vec2(heading.y,-heading.x)),dot(loc,heading))*1000.;
  float hs=span*v.r/10.,vs=tall*m.z/52.;
  ${standAttr?'if(genome.w<0.)hs*=clamp(sqrt(max(0.,tall)/(12.+stand*12.+standHash(ik,4u)*18.)),.35,1.);':''}
  // width in voxels / exemplar width (10), then physical width per voxel.

  vec3 ctr=vec3(p.x,altitude-eye+26.*vs,-p.y);
  if(length(ctr)<=29.){gl_Position=vec4(2.,2.,2.,1.);return;}
  vec3 sight=normalize(-ctr);
  float xy=max(.00001,length(sight.xz));
  vec3 side=xy>.0001?vec3(sight.z,0.,-sight.x)/xy:vec3(1.,0.,0.);
  vec3 up=normalize(cross(sight,side));
  float slope=atan(max(.00001,sight.y*hs),max(.00001,xy*vs));
  float viewID=clamp(floor(slope*(6./3.141593)+.5),0.,3.);
  float idx=(round(v.g*2.)*2.+step(.50,v.b))*4.+viewID;
  vec4 bb=texelFetch(woodland,ivec2(120+int(idx),833),0);
  vec2 uv=mix(bb.xy,bb.zw,position.xy);
  tileUV=(vec2(mod(idx,12.),1.-floor(idx/12.))*64.+uv*63.+vec2(.5,64.5))/vec2(768.,834.);
  float sy=length(vec2(xy*vs,sight.y*hs));
  vec3 vertexPos=ctr+side*((uv.x-.5)*64.*hs)+up*((uv.y-.5)*64.*sy);
  canopyDetail=vec3(uv+.37*v.b,v.g+.042*v.b);
  vec4 arc=texelFetch(woodland,ivec2(150+26*k+stem,833),0);
  float cubeHeight=clamp(.5+(uv.y-.5)*64./52.,0.,1.);
  float exposure=.82+.27*stand+.17*rnd(key+7.);
`+vertex.slice(vertex.indexOf('  float shadow=1.;'),vertex.indexOf('  lightXY=vec2'))+`
  lightXY=vec2(dot(bx,solar),dot(bz,solar))*daylight;
  float light=clamp(.95+.32*dot(rel/max(1.,span),solar),.74,1.17);
  vec2 sunInGrove=normalize(vec2(dot(world(vec2(sun.x,-sun.z)),bx),dot(world(vec2(sun.x,-sun.z)),bz))+vec2(.00001));
  vec4 dirWeights=max(vec4(sunInGrove,-sunInGrove),0.); dirWeights*=dirWeights;
  float branchMask=clamp(dot(dirWeights,arc)*1.5707963+.37*(.60-cubeHeight),0.,1.5);
  float shadeWithNeighbours=mix(.57,1.,smoothstep(-.18,.16,asin(clamp(sun.y,-1.,1.))-branchMask));
  float diffuseSky=1.-.28*dot(arc,vec4(.25))*(1.-cubeHeight);
  colourScale=(exposure*diffuseSky*mix(1.,shadeWithNeighbours,daylight))*(.56+.51*cubeHeight)*light*mix(vec3(.14,.225,.33),vec3(1.12,1.,.96)*shadow,daylight);
  ${cloudLight('exposure*diffuseSky*(.56+.51*cubeHeight)')}
  canopyAir=woodlandAir(vertexPos);
  gl_Position=projectionMatrix*viewMatrix*vec4(vertexPos,1.);
 }`
 surface(farGeometry,vertex,fragment,-1)
 const crownFragment=fragment.slice(0,fragment.indexOf('  float warm='))+`
  vec3 spruce=vec3(.029,.049,.035),pine=vec3(.047,.065,.037),birch=mix(vec3(.069,.101,.047),vec3(.127,.106,.05),smoothstep(.13,.84,clamp((canopyDetail.z-1.)/.042,0.,1.)));
  float kind=canopyDetail.z;
  vec3 pigment=mix(mix(spruce,pine,step(.26,kind)),birch,step(.78,kind));
  vec3 c=pigment*(.29+1.28*pow(foliage,1.85))*colourScale*(1.+.68*facing);
  c+=twilight*vec3(.017,.011,.004)*foliage;
  gl_FragColor=vec4(c*canopyAir.a+canopyAir.rgb,1.);
  #include <colorspace_fragment>
 }`
 surface(nearGeometry,'#define VOLUME 1\n'+individual,'#define VOLUME 1\n'+crownFragment,-1)
 // One small, physical near canopy. Stems, boughs, and foliage sprays all
 // occupy different XYZ positions; there is no tree-sized surface at the eye.
 const nearStem=new T.InstancedBufferAttribute(new Float32Array(26*64*4),4)
 nearStem.setUsage(T.DynamicDrawUsage)
 const profile=new T.InstancedBufferAttribute(new Float32Array(26*64*4),4),coverArc=new T.InstancedBufferAttribute(new Float32Array(26*64*4),4)
 profile.setUsage(T.DynamicDrawUsage);coverArc.setUsage(T.DynamicDrawUsage)
 const bedSlope=new T.InstancedBufferAttribute(new Float32Array(26*64*2),2);bedSlope.setUsage(T.DynamicDrawUsage);
 const slopeCache=new WeakMap();const dims=[],cameraPlanes=new Float64Array(16)
 function youngWood(){
  const geo=new T.InstancedBufferGeometry(), data=woodlandTemplate(),{shape,normal,part,indices:I}=data
  dims.push(...data.dims)
  for(let i=0;i<3;i++)geo.setAttribute(['nSpruce','nPine','nBirch'][i],new T.Int8BufferAttribute(normal[i],2,true));
  geo.setAttribute('position',new T.Float32BufferAttribute(shape[0],3));geo.setAttribute('pinePos',new T.Float32BufferAttribute(shape[1],3));geo.setAttribute('birchPos',new T.Float32BufferAttribute(shape[2],3));geo.setAttribute('partData',new T.Float32BufferAttribute(part,4));geo.setIndex(I);geo.setAttribute('grove',nearStem);geo.setAttribute('profile',profile);geo.setAttribute('stemArc',coverArc);geo.setAttribute('groundTangent',bedSlope);geo.instanceCount=0;return geo
 }
 const closeGeom=youngWood()
 const barkVertex=`${weatherDecl}
 ${canopyPass}
 varying vec4 canopyAir;
 attribute vec3 pinePos,birchPos;attribute vec4 partData,grove,profile,stemArc;
 attribute vec2 groundTangent,nSpruce,nPine,nBirch;varying vec3 woodNormal;varying vec4 botanical;varying vec3 barkSpace;varying vec2 tileUV;varying vec3 colourScale;
 void main(){
  int sp=int(grove.w);vec3 q=sp==0?position:sp==1?pinePos:birchPos;
  float weak=rnd(vec2(profile.w*31.63+partData.w,profile.w*51.2+partData.w*.31));
  if(partData.w>=0. && sp!=2 && weak<.14+.11*(1.-floor(partData.w/5.)/8.)){gl_Position=vec4(2.,2.,2.,1.);return;}
  float rw=profile.x,hw=profile.y,cs=cos(profile.z),sn=sin(profile.z);
  vec2 local=rw*vec2(cs*q.x-sn*q.z,sn*q.x+cs*q.z);
  bool root=partData.z< -1.5;
  if(root)q.y=(.30+q.y*rw+dot(groundTangent,local))/hw;
  vec2 n=sp==0?nSpruce:sp==1?nPine:nBirch;
  vec3 normal=vec3(n,1.-abs(n.x)-abs(n.y));if(normal.z<0.)normal.xy=(1.-abs(normal.yx))*mix(vec2(-1),vec2(1),step(vec2(0),normal.xy));
  vec2 nn=vec2(cs*normal.x-sn*normal.z,sn*normal.x+cs*normal.z);
  woodNormal=vec3(dot(nn,vec2(heading.y,-heading.x)),normal.y*(root?1.:5.8*rw/max(.01,hw)),-dot(nn,heading));
  vec2 en=vec2(grove.x,-grove.z)+local;
  vec3 vertexPos=vec3(dot(en,vec2(heading.y,-heading.x)),grove.y-eye+q.y*hw,-dot(en,heading));
  float twigTile=max(0.,partData.z);
  if(sp==2&&partData.z>=0.){
   // Size the lamina to a twig in metres, not to the overall tree height.
   // Long sprays get smaller more numerous leaves rather than enlarged paper cards.
   float shootM=length(vec2(.24*rw,.064*hw));
   twigTile=mod(twigTile,2.)+2.*(1.-step(.98,shootM));
  }
  tileUV=(vec2(float(sp*4)+twigTile,0.)*64.+partData.xy*63.+.5)/vec2(768.,834.);
  barkSpace=vec3(q.x*rw,q.y*hw,q.z*rw);
  botanical=vec4(root?-2.-partData.x:partData.z,float(sp)*.5,clamp(q.y,0.,1.),profile.w);
  vec2 solar=world(vec2(sun.x,-sun.z)),sd=normalize(vec2(cs*solar.x+sn*solar.y,-sn*solar.x+cs*solar.y)+vec2(.0001));
  vec4 w=max(vec4(sd,-sd),0.);w*=w;
  float hor=dot(stemArc,w)*1.570796+.44*(.60-q.y);
  float opened=smoothstep(-.17,.23,asin(clamp(sun.y,-1.,1.))-hor),ambient=1.-.34*dot(stemArc,vec4(.25))*(1.-q.y);
  colourScale=ambient*mix(vec3(.13,.20,.29),mix(vec3(.54,.55,.52),vec3(1.1,1.025,.91),opened),daylight)*(.81+.13*profile.w);
  ${cloudLight('ambient*(.81+.13*profile.w)',false)}
  canopyAir=woodlandAir(vertexPos);
  gl_Position=projectionMatrix*viewMatrix*vec4(vertexPos,1.);
 }`
 const barkFragment=`${weatherDecl}varying vec4 canopyAir; varying vec4 botanical;varying vec3 woodNormal;varying vec3 barkSpace;varying vec2 tileUV;varying vec3 colourScale;
 void main(){
   float sp=botanical.y;vec3 tint;
   if(botanical.x<0.){
     tint=mix(vec3(.088,.063,.044),vec3(.147,.100,.068),step(.26,sp));
     if(sp>.78)tint=mix(vec3(.12,.106,.075),vec3(.235,.22,.186),.37+.45*botanical.z);
vec3 normal=normalize(woodNormal);
float hemi=clamp(normal.y*.5+.5,0.,1.);
 float direct=.35+.28*hemi+.65*max(0.,dot(normal,sun))*daylight;
 ${cloudInput?'if(weatherAir.w>.5)direct=mix(direct,.64+.22*hemi,woodCover());':''}
vec2 bUv=vec2(.31*atan(barkSpace.z,barkSpace.x),barkSpace.y);
float grain=texture2D(materials,bUv*vec2(.51,.17)+vec2(.16,.48)).g;
float seam=texture2D(materials,bUv*vec2(1.2,.14)+vec2(.62,.16)).g;
float detail=1.-smoothstep(.018,.07,max(fwidth(bUv).x,fwidth(bUv).y));
if(sp>.78){
 float coarse=texture2D(materials,bUv*vec2(.68,.34)+vec2(.65,.38)).g;
 vec2 g=bUv*vec2(11.,23.);g.x+=.62*sin(floor(g.y)*6.2);
 vec2 id=floor(g), f=fract(g)-vec2(.5);
 float radius=.10+.34*rnd(id);
 float lent=(1.-smoothstep(radius-.05,radius+.07,abs(f.x)))*(1.-smoothstep(.05,.23,abs(f.y)))*
    smoothstep(.56,.84,rnd(id+27.));
 float bark=mix(.71+.48*coarse,1.06-.67*lent,.74*detail);
 float grown=1.-smoothstep(.12,.64,length(barkSpace.xz));
 tint=mix(vec3(.067,.052,.041),vec3(.258,.252,.232)*(.62+.43*botanical.z)*bark,.24+.76*grown);
}else{
 tint*=.63+.54*grain+.19*seam;
}
    if(botanical.x<=-2.){float tip=smoothstep(.15,.92,-botanical.x-2.);
      // Basal wood holds damp soil/lichen; do not draw black needle tips.
      tint=mix(tint,vec3(.083,.067,.042),.22+.53*tip);
      direct=mix(direct,.64+.21*hemi,.32*tip*daylight);
    }
    tint*=direct;

   }else{
     vec4 x=texture2D(woodland,tileUV);float cut=sp>.78?mix(.24,.32,smoothstep(.15,.62,x.b)):.32;if(x.a<cut)discard;
     tint=mix(mix(vec3(.027,.056,.034),vec3(.042,.064,.039),step(.26,sp)),mix(vec3(.057,.090,.045),vec3(.121,.105,.048),smoothstep(.13,.84,botanical.w)),step(.78,sp));
     // In the four close birch spray tiles B is wood/lamina coverage. New growth
     // is warm grey-brown, not a continuous green wire. The last centimetres of
     // the same twig taper in the alpha source, no extra geometry or texture read.
     if(sp>.78)tint=mix(vec3(.069,.046,.033),tint,smoothstep(.16,.83,x.b));
     tint*=.47+1.12*x.r;
   }
   vec3 c=tint*colourScale*(.65+.40*botanical.z);
   gl_FragColor=vec4(c*canopyAir.a+canopyAir.rgb,1.);
   #include <colorspace_fragment>
 }`
 surface(closeGeom,'#define VOLUME 1\n'+barkVertex,barkFragment,-1)

 let reserve=max
 function grow(){
  // Surveyed towns may promote a far stand that contains a roof to individual
  // optical trees. Reserve grows only when actually needed; baseline stays small.
  reserve=Math.min(capacity,2*reserve)
  const a=new T.InstancedBufferAttribute(new Float32Array(reserve*4),4),b=new T.InstancedBufferAttribute(new Float32Array(reserve*4),4)
  a.setUsage(T.DynamicDrawUsage);b.setUsage(T.DynamicDrawUsage);a.array.set(near.array);b.array.set(pattern.array)
  nearGeometry.dispose();near=a;pattern=b;nearGeometry.setAttribute('grove',a);nearGeometry.setAttribute('genome',b)
 }
 function upload(attr,count){
  if(count){attr.clearUpdateRanges();attr.addUpdateRange(0,count);attr.needsUpdate=true}
 }
 function update(n,u,v,sx,sy,clearance,density,yaw,pitch,roll,aspect){
  // Partition the already culled cells in place. The contact-shadow pass still
  // receives all n cells exactly once. At cruising height no near loop runs.
  let far=n,used=0,stems=0
  // Closer stands share deterministic individual stems and nearer still use
  // physical wood; distant crown coverage stays independent of camera heading.
  const r1=wide?.40:.26,alt2=(Math.max(0,clearance)*.001)**2
  const footprints=inputs.footprints?.();let ordinary=0
  if(alt2<r1*r1||footprints){
   for(let i=0;i<far&&(ordinary<max||footprints);){
    const a=positions.array[2*i],b=positions.array[2*i+1],dx=(a-u)/sx,dy=(b-v)/sy
    const d2=dx*dx+dy*dy+alt2
    // Opaque grove impostors cannot faithfully erase a single off-limits
    // stem. Only actually conflicting stands use masked individual trees,
    // including the distant LOD. Neighbouring unconflicted forests stay cheap.
    const blocked=(footprints?field.excluded(a,b):0)|(d2<r1*r1&&inputs.habitat?field.habitatMask(a,b):0)
    if(!blocked&&(d2>=r1*r1||ordinary>=max)){i++;continue}
    if(used>=reserve)grow()
    if(!blocked)ordinary++
    const t=Math.max(0,Math.min(1,(r1-Math.sqrt(d2))/.16))
    const seed=standSeed(a,b,inputs.grain,inputs.alpine),cap=inputs.alpine?1-T.MathUtils.smoothstep(inputs.floor(a,b)+canopyGrain(inputs.grain,a,b)*72,1270,1480):1
    const cm=inputs.canopy?.code(a,b)||0
    pattern.setXYZW(used,seed.atlas+8*(blocked>>>13),seed.angle,seed.span*cap,(cm>1?-(cm-1)*.25:seed.height)*cap)
    near.setXYZW(used++,a,b,blocked&8191,.002+.998*t*t*(3-2*t))
    const last=--far;positions.array[2*i]=positions.array[2*last];positions.array[2*i+1]=positions.array[2*last+1]
    positions.array[2*last]=a;positions.array[2*last+1]=b
   }
  }
  if(standAttr&&(inputs.canopy.active||hadSurvey)){
   if(inputs.canopy.active)for(let k=0;k<far;k++)standAttr.array[k]=inputs.canopy.code(positions.array[k*2],positions.array[k*2+1])
   else standAttr.array.fill(0)
   // A later view can expose more far instances: clear the entire prior GPU range on exit.
   upload(standAttr,inputs.canopy.active?far:capacity);hadSurvey=inputs.canopy.active
  }
  const view=clearance<72?treeFrustum(yaw,pitch,roll,aspect,Math.tan(.33),cameraPlanes):null
  if(clearance<72)for(const {s,x,z} of field.around(u,v,35)){
   if(stems>=26*64 || Math.hypot(x,z,s.g+.52*s.H-inputs.eye())>29)continue
   const box=dims[s.sp];if(!treeInView(view,x,s.g+box.centre*s.H-inputs.eye(),z,box.radius*s.R,box.halfHeight*s.H))continue
   // Sample only the current visible near stem, once while it lives in the
   // terrain cache. The source is the same ground the bird/camera use.
   let slope=slopeCache.get(s);if(!slope){
    const du=Math.abs(sx)*.001,dv=Math.abs(sy)*.001;
    slope=[.5*(inputs.floor(s.u+du,s.v)-inputs.floor(s.u-du,s.v)),.5*(inputs.floor(s.u,s.v+dv)-inputs.floor(s.u,s.v-dv))];slopeCache.set(s,slope);
   }
   bedSlope.array[2*stems]=slope[0];bedSlope.array[2*stems+1]=slope[1];
   nearStem.setXYZW(stems,x,s.g,z,s.sp);profile.setXYZW(stems,s.R,s.H,s.phase,s.colour);coverArc.setXYZW(stems,...s.arc);stems++
  }
  closeGeom.instanceCount=stems;upload(bedSlope,2*stems);upload(nearStem,4*stems);upload(profile,4*stems);upload(coverArc,4*stems);upload(pattern,4*used);
  farGeometry.instanceCount=far;nearGeometry.instanceCount=used
  upload(positions,2*far);upload(near,4*used)
  return used
 }
 return {positions,update,field,closeGeom}
}

// Cached ground irradiance from this forest's actual rendered stem sites and
// species projections. Not an observation of sunlight or the 2014 route.
// 84 m square, 0.328125 m/texel. The center advances in whole 64-pixel
// steps on a single fixed WGS84 lattice, not in camera-latitude-dependent meters.
const woodL=84, woodStep=woodL/4, woodSy=1/1000755;

export function woodSunGrid(u,v,woodSx){
 const ix=Math.round(u/woodSx/woodStep),iy=Math.round(v/woodSy/woodStep);
 return [ix,iy,ix*woodStep*woodSx,iy*woodStep*woodSy]
}
export function forestSun(T,U,tex,rootField,floor,canopy,renderer,{region:STAND,direct:cloudDirectRatio}){
 const woodSx=1/(2001510*Math.cos((STAND.south+STAND.north)*Math.PI/360));
 const N=256,L=woodL;U.woodSunRect={value:new T.Vector4()};U.woodSunGain={value:0};
 let owned=null,last='',count=0,prior=null;
 function release(){if(prior){if(U.siteCast.value===owned?.target.texture)U.siteCast.value=prior;prior=null;}U.woodSunGain.value=0;}
 function init(){
  const target=new T.WebGLRenderTarget(N,N,{format:T.RedFormat,type:T.UnsignedByteType,depthBuffer:false,stencilBuffer:false,minFilter:T.LinearFilter,magFilter:T.LinearFilter});
  target.texture.generateMipmaps=false;
  const geo=new T.InstancedBufferGeometry();geo.setAttribute('position',new T.Float32BufferAttribute([-1,-1,0,1,-1,0,1,1,0,-1,1,0,-1,-1,1,1,-1,1,1,1,1,-1,1,1],3));geo.setIndex([0,1,2,0,2,3,4,5,6,4,6,7]);
  const un={atlas:{value:tex},axis:{value:new T.Vector2()}};
  const mat=new T.ShaderMaterial({uniforms:un,transparent:true,side:T.DoubleSide,forceSinglePass:true,depthTest:false,depthWrite:false,vertexShader:`
   attribute vec4 crown,detail,root;uniform vec2 axis;uniform sampler2D atlas;varying vec2 tile;varying float kind;void main(){
    vec2 a=vec2(axis.y,-axis.x),b=axis;
    vec2 p;kind=position.z;
    if(kind<.5){
      float i=detail.x;vec4 hull=texelFetch(atlas,ivec2(120+int(i),833),0);
      // Cap only empty corners. The far/small branches must retain their widest mip footprint.
      vec2 spare=vec2(.48*84./256.)/max(crown.zw,vec2(.003));
      vec2 uv=mix(max(vec2(0.),hull.xy-spare),min(vec2(1.),hull.zw+spare),position.xy*.5+.5);
      p=crown.xy+(uv.x*2.-1.)*crown.z*a+(uv.y*2.-1.)*crown.w*b;
      tile=(vec2(mod(i,12.),1.-floor(i/12.))*64.+uv*63.+vec2(.5,64.5))/vec2(768.,834.);
    }else{
      float t=.5+.5*position.y; p=root.xy+axis*(t*root.z)+a*(position.x*mix(root.w,root.w*.62,t));tile=position.xy;
    }gl_Position=vec4(p*(2./84.),0.,1.);
   }`,fragmentShader:`uniform sampler2D atlas;varying vec2 tile;varying float kind;void main(){
    float t=kind<.5?.76*texture2D(atlas,tile).a:.94*(1.-smoothstep(.52,1.,abs(tile.x)));
    gl_FragColor=vec4(1.,1.,1.,t);
   }`});
  const mesh=new T.Mesh(geo,mat);mesh.frustumCulled=false;const scene=new T.Scene();scene.add(mesh);owned={un,target,geo,mat,scene,cam:new T.Camera(),saved:new T.Color(),cap:0};return owned;
 }
 function reserve(z,n){if(n<=z.cap)return;let cap=64;while(cap<n)cap*=2;if(z.cap)z.geo.dispose();z.cap=cap;for(const name of ['crown','detail','root']){const a=new T.InstancedBufferAttribute(new Float32Array(4*cap),4);a.setUsage(T.DynamicDrawUsage);z.geo.setAttribute(name,a);z[name]=a;}}
 function update(u,v,h,solar,weather,version){
 if(!canopy?.active||U.siteCastPower.value>.001||weather?.source!=='teaching-simulation'||!Number.isFinite(weather.cloudBaseM)||!Number.isFinite(weather.cloudCover)||!Number.isFinite(weather.rainMmH)||!Number.isFinite(solar?.az)||!Number.isFinite(solar?.up)||!Number.isFinite(h)||h>60||solar.up<.19)return;
 const lon=15+18*u,lat=51+9*v,bd=Math.min((lon-STAND.west)*111200*Math.cos(lat*Math.PI/180),(STAND.east-lon)*111200*Math.cos(lat*Math.PI/180),(lat-STAND.south)*111200,(STAND.north-lat)*111200);
 const direct=cloudDirectRatio(weather,U.eye.value),gain=Math.max(0,Math.min(1,bd/110))*Math.max(0,Math.min(1,(direct-.12)/.88))*Math.min(1,(solar.up-.19)*5)*Math.min(1,(60-h)/20);if(gain<.035)return;
 const [ix,iy,cu,cv]=woodSunGrid(u,v,woodSx),Sx=woodSx,Sy=woodSy;
 const k=180/Math.PI,iaz=Math.round(solar.az*k*2),iel=Math.round(Math.asin(solar.up)*k*2);
 const az=iaz*.5/k,el=iel*.5/k;
 const key=ix+'/'+iy+'/'+iaz+'/'+iel+'/'+version;
 if(key!==last){count=0;const rt=1/Math.tan(el),dx=-Math.sin(az),dy=-Math.cos(az),cand=rootField.around(cu,cv,Math.min(180,L*.72+34*rt+12));
  if(cand.length){const z=owned||init();reserve(z,cand.length);const M=L/2;
   for(const {s} of cand){const x=(s.u-cu)/Sx,y=(s.v-cv)/Sy,hs=s.R/10,vs=s.H/52,halfA=32*hs,halfB=32*Math.hypot(hs,rt*vs);
    if(halfA<.15||halfB<.15)continue;const ex=Math.abs(dy)*halfA+Math.abs(dx)*halfB,ey=Math.abs(dx)*halfA+Math.abs(dy)*halfB;
    let shift=rt*s.H*.5,cx=x+dx*shift,cy=y+dy*shift;
    if(Math.abs(cx)>M+ex+3||Math.abs(cy)>M+ey+3)continue;
    shift=rt*(s.g+.37+.5*s.H-floor(cu+cx*Sx,cv+cy*Sy));if(shift<0)continue;cx=x+dx*shift;cy=y+dy*shift;
    if(Math.abs(cx)>M+ex||Math.abs(cy)>M+ey)continue;
    const idx=(s.sp*2+(s.colour>=.5?1:0))*4+Math.min(3,Math.round(Math.atan2(hs,rt*vs)*6/Math.PI));z.crown.setXYZW(count,cx,cy,halfA,halfB);z.detail.setXYZW(count,idx,0,0,0);
    // The basal bole of the existing tree template begins below the ground.
    z.root.setXYZW(count,x,y,Math.max(0,.38*s.H)*rt,.057*s.R);count++;
   }
   if(count){for(const a of [z.crown,z.detail,z.root]){a.clearUpdateRanges();a.addUpdateRange(0,count*4);a.needsUpdate=true}
    z.geo.instanceCount=count;z.un.axis.value.set(dx,dy);const old=renderer.getRenderTarget(),alpha=renderer.getClearAlpha(),auto=renderer.autoClear;renderer.getClearColor(z.saved);
    try{renderer.autoClear=false;renderer.setRenderTarget(z.target);renderer.setClearColor(0,0);renderer.clear(true,false,false);renderer.render(z.scene,z.cam)}
    finally{renderer.setRenderTarget(old);renderer.setClearColor(z.saved,alpha);renderer.autoClear=auto}
    U.woodSunRect.value.set(cu,cv,1/(Sx*L),1/(Sy*L));
   }
  }
 }
 last=key;U.woodSunGain.value=count?gain:0;if(count){prior=U.siteCast.value;U.siteCast.value=owned.target.texture;}
 }
 return {update,release,dispose(){release();if(owned){owned.target.dispose();owned.geo.dispose();owned.mat.dispose()}}}
}
