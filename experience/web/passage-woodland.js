import {standSeed,treeField,canopyGrain,treeFrustum,treeInView,woodlandTemplate} from './tree-sites.mjs'
// Stable surveyed-region terrain, illustrative woodland. The distant optical
// silhouette, middle individual plants and physical near tree share stem seeds.
export function drawWoodland(T,surface,capacity,wide=false,inputs){
 const field=treeField(inputs)
 const max=inputs.alpine?568:320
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
  if(valleyOn>.5){
   // Sites have already been culled against river banks and clearings.
   // Taper tree height at the upper limit, not at historical field edges.
   extent=mix(extent,(.67+.25*seed)*(1.-smoothstep(920.,1370.,altitude)),ravine(st).y);
  }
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
  if(valleyOn>.5){
   // Anchor the downhill edge of the far stand to the slope. Keep the
   // individual near tree positions used by the flight sweep unchanged.
   vec2 foot=st+rel*.001*scaleUV;
   float bed=groundHeight(foot,nw*.001);
   altitude+=clamp(bed-altitude,-.65*tall,.65*tall)*(1.-cube.y);
   altitude-=min(tall*.24,1.5+2.*length(offset));
  }
  float shadow=1.;
  if(vertical>600.){
   vec2 reach=world(vec2(sun.x,-sun.z))*scaleUV;
   float ridge=textureLod(relief,st+reach*.72,1.).r*vertical;
   shadow=.55+.45*smoothstep(-45.,40.,altitude+720.*sun.y-ridge);
  }else if(cloudSun.z>0.){
   shadow-=.67*cloudLoss(groundKm(st),altitude*.001,sun);
  }
  vec3 keyDir=sun.y>.01?sun:lunarDir;
  vec2 solar=world(vec2(keyDir.x,-keyDir.z));
  lightXY=vec2(dot(bx,solar),dot(bz,solar))*max(daylight,lunarPower);
  lightXY.x=axis==0?lightXY.y:axis==2?lightXY.x:.7071*(lightXY.x+lightXY.y);
  float light=clamp(.95+.32*dot(rel/max(1.,span),solar),.74,1.17);
  colourScale=exposure*(.65+.42*cube.y)*light*mix(vec3(.14,.225,.33),vec3(1.12,1.,.96)*shadow,daylight);
  colourScale+=vec3(.11,.24,.43)*lunarPower*cube.y;
  ${cloudLight('exposure*(.65+.42*cube.y)')}
  if(valleyOn>.5)colourScale*=vec3(.73,1.13,.92)*(.68+.46*cube.y);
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
  float warm=vertical>600.?.12+.22*material.b:clamp(material.b,0.,1.);
  vec3 ink=warm<.16?mix(vec3(.029,.049,.035),vec3(.047,.065,.037),warm/.16):
    warm<.45?mix(vec3(.047,.065,.037),vec3(.069,.101,.047),(warm-.16)/.29):
    mix(vec3(.069,.101,.047),vec3(.127,.106,.050),(warm-.45)/.55);
  if(vertical>600.)ink*=vec3(.61,.76,.63);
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
  // A middle silhouette is hidden in the stem mask only when its physical mesh is actually submitted.
  vec3 sight=normalize(-ctr);
  float xy=max(.00001,length(sight.xz));
  vec3 side=xy>.0001?vec3(sight.z,0.,-sight.x)/xy:vec3(1.,0.,0.);
  vec3 up=normalize(cross(sight,side));
  float slope=atan(max(.00001,sight.y*hs),max(.00001,xy*vs));
  float viewID=clamp(floor(slope*(6./3.141593)+.5),0.,3.);
  // At alpine woodland distances prefer the narrow spruce profile in
  // the same atlas. Transition to the real near stem below 64 metres.
  float species=vertical>600.&&length(ctr)>64.?0.:round(v.g*2.);
  float idx=(species*2.+step(.50,v.b))*4.+viewID;
  vec4 bb=texelFetch(woodland,ivec2(120+int(idx),833),0);
  vec2 uv=mix(bb.xy,bb.zw,position.xy);
  tileUV=(vec2(mod(idx,12.),1.-floor(idx/12.))*64.+uv*63.+vec2(.5,64.5))/vec2(768.,834.);
  float sy=length(vec2(xy*vs,sight.y*hs));
  float slim=1.-.20*step(600.,vertical)*smoothstep(53.,93.,length(ctr));
  vec3 vertexPos=ctr+side*((uv.x-.5)*64.*hs*slim)+up*((uv.y-.5)*64.*sy);
  canopyDetail=vec3(uv+.37*v.b,v.g+.042*v.b);
  vec4 arc=texelFetch(woodland,ivec2(150+26*k+stem,833),0);
  float cubeHeight=clamp(.5+(uv.y-.5)*64./52.,0.,1.);
  float exposure=.82+.27*stand+.17*rnd(key+7.);
`+vertex.slice(vertex.indexOf('  float shadow=1.;'),vertex.indexOf('  lightXY=vec2'))+`
  lightXY=vec2(dot(bx,solar),dot(bz,solar))*max(daylight,lunarPower);
  float light=clamp(.95+.32*dot(rel/max(1.,span),solar),.74,1.17);
  vec2 sunInGrove=normalize(vec2(dot(world(vec2(sun.x,-sun.z)),bx),dot(world(vec2(sun.x,-sun.z)),bz))+vec2(.00001));
  vec4 dirWeights=max(vec4(sunInGrove,-sunInGrove),0.); dirWeights*=dirWeights;
  float branchMask=clamp(dot(dirWeights,arc)*1.5707963+.37*(.60-cubeHeight),0.,1.5);
  float shadeWithNeighbours=mix(.57,1.,smoothstep(-.18,.16,asin(clamp(sun.y,-1.,1.))-branchMask));
  float diffuseSky=1.-.28*dot(arc,vec4(.25))*(1.-cubeHeight);
  colourScale=(exposure*diffuseSky*mix(1.,shadeWithNeighbours,daylight))*(.56+.51*cubeHeight)*light*mix(vec3(.14,.225,.33),vec3(1.12,1.,.96)*shadow,daylight);
  colourScale+=vec3(.11,.24,.43)*lunarPower*cubeHeight*diffuseSky;
  ${cloudLight('exposure*diffuseSky*(.56+.51*cubeHeight)')}
  canopyAir=woodlandAir(vertexPos);
  gl_Position=projectionMatrix*viewMatrix*vec4(vertexPos,1.);
 }`
 surface(farGeometry,vertex,fragment,-1)
 const crownFragment=fragment.slice(0,fragment.indexOf('  float warm='))+`
  vec3 spruce=vec3(.029,.049,.035),pine=vec3(.047,.065,.037),birch=mix(vec3(.069,.101,.047),vec3(.127,.106,.05),smoothstep(.13,.84,clamp((canopyDetail.z-1.)/.042,0.,1.)));
  float kind=canopyDetail.z;
  vec3 pigment=mix(mix(spruce,pine,step(.26,kind)),birch,step(.78,kind));
  if(vertical>600.)pigment=mix(spruce,pine,.38*kind)*vec3(.56,.77,.63);
  vec3 c=pigment*(.29+1.28*pow(foliage,1.85))*colourScale*(1.+.68*facing);
  c+=twilight*vec3(.017,.011,.004)*foliage;
  gl_FragColor=vec4(c*canopyAir.a+canopyAir.rgb,1.);
  #include <colorspace_fragment>
 }`
 const middle=surface(nearGeometry,'#define VOLUME 1\n'+individual,'#define VOLUME 1\n'+crownFragment,-1);
 const ordinaryMiddle=middle?.material;let scanning=null,scanned=null,meshMaterial=null,invalid=false,mask=null,rampTex=null,wasHigh=false,disposed=false;
 const tracked=new Map(), featured=new Map();let lastSelection=0;function measuredPines(on,u,v,sx,sy,yaw,pitch,roll,aspect,agl,dry){
  if(!ordinaryMiddle||!on||globalThis.maps&&!globalThis.maps.pineSeeds){if(wasHigh){featured.clear();lastSelection=0;scanned?.idle();middle.material=ordinaryMiddle;for(const a of scanned)a.g.instanceCount=0;wasHigh=false}return}
  if(!scanned){if(scanning||invalid)return;
    scanning=import('./field-shape.mjs').then(m=>m.loadShape(T,surface,ordinaryMiddle,weatherDecl,canopyPass,cloudLight)).then(a=>{
     if(disposed){a.dispose();return}scanned=a;scanned.changed=()=>inputs.redrawBed?.();rampTex=new T.DataTexture(new Uint8Array(26*max),26,max,T.RedFormat,T.UnsignedByteType);rampTex.minFilter=rampTex.magFilter=T.NearestFilter;rampTex.needsUpdate=true;meshMaterial=new T.ShaderMaterial({uniforms:{...ordinaryMiddle.uniforms,crownFade:{value:rampTex}},side:ordinaryMiddle.side,depthWrite:true,
      vertexShader:'attribute vec2 manualMask;uniform sampler2D crownFade;varying float legacyCut;\n'+ordinaryMiddle.vertexShader.replace('int blocked=stem<13?', 'legacyCut=0.;if(((int(stem<13?manualMask.x:manualMask.y)>>(stem%13))&1)!=0){legacyCut=texelFetch(crownFade,ivec2(stem,gl_InstanceID),0).r;if(legacyCut>=.999){gl_Position=vec4(2.,2.,2.,1.);return;}}int blocked=stem<13?'),
      fragmentShader:'varying float legacyCut;\n'+ordinaryMiddle.fragmentShader.replace('vec4 x=texture2D(woodland,tileUV);','if(legacyCut>.0001){float code=fract(52.9829189*fract(dot(floor(gl_FragCoord.xy),vec2(.06711056,.00583715))));if(code<legacyCut)discard;}vec4 x=texture2D(woodland,tileUV);')});inputs.redrawBed?.()
    }).catch(e=>{invalid=true;console.error('Survey optical prototype',e)});return}
  if(!mask||mask.count<near.count){mask=new T.InstancedBufferAttribute(new Float32Array(near.count*2),2).setUsage(T.DynamicDrawUsage);nearGeometry.setAttribute('manualMask',mask)}
  mask.array.fill(0,0,2*nearGeometry.instanceCount);for(const a of scanned)a.count=0;
  const lookup=new Map();for(let i=0;i<nearGeometry.instanceCount;i++)lookup.set(Math.floor(near.array[4*i]*31000)+','+Math.floor(near.array[4*i+1]*28000),i);
  const eye=inputs.eye(), view=treeFrustum(yaw,pitch,roll,aspect,Math.tan(.33),cameraPlanes);
  const ss=(a,b,x)=>{const t=Math.max(0,Math.min(1,(x-a)/(b-a)));return t*t*(3-2*t)};let mixDirty=false;scanned.begin();const stems=field.around(u,v,96);const fy=Math.cos(yaw)*Math.cos(pitch),fx=Math.sin(yaw)*Math.cos(pitch),fz=Math.sin(pitch);
  const now=performance.now(),delta=lastSelection?Math.max(0,Math.min(.3,(now-lastSelection)/230)):1;lastSelection=now;
  const scored=[];for(const {s,x,z} of stems){if(s.sp!==1||inputs.canopy.code(s.u,s.v)<=1)continue;
    const mid=s.g+.5*s.H-eye,range=Math.hypot(x,z,mid);if(range<29||range>88||!treeInView(view,x,mid,z,.39*s.H,.53*s.H))continue;
    const angular=(s.colour>=.5?.315:.461)*s.H*Math.max(.85,Math.min(1.20,5.2*s.R/s.H))/range,lod=ss(.158,.170,angular)*ss(29.,34.,range)*(1.-ss(75.,88.,range))*(1.-ss(76.,86.,agl));if(lod<.001)continue;
    const slot=lookup.get(s.id.slice(0,s.id.indexOf(':')));if(slot===undefined)continue;const dep=x*fx-z*fy+mid*fz;
    const score=angular*angular*lod*(.5+.5*Math.max(0,dep/range))*(featured.has(s.id)?1.15:1);
    scored.push({s,x,z,mid,range,lod,slot,dep,score})}
  scored.sort((a,b)=>b.score-a.score);const wanted=new Set(scored.slice(0,2).map(o=>o.s.id)),visible=new Set(scored.map(o=>o.s.id));
  for(const [id,value] of featured){if(!visible.has(id)){featured.delete(id);continue}const next=wanted.has(id)?Math.min(1,value+delta):Math.max(0,value-delta);if(next<=0)featured.delete(id);else featured.set(id,next)}
  for(const o of scored){if(featured.size>=2)break;if(wanted.has(o.s.id)&&!featured.has(o.s.id))featured.set(o.s.id,1)}
  let single=!!dry&&!!view,projections=[];const sh=Math.sin(yaw),ch=Math.cos(yaw),sp=Math.sin(pitch),cp=Math.cos(pitch),sr=Math.sin(roll),cr=Math.cos(roll);
  const drawing=scored.filter(o=>featured.has(o.s.id)).sort((a,b)=>b.dep-a.dep);for(const o of drawing){const {s,x,z,mid,range,slot}=o,lod=o.lod*featured.get(s.id);
    const cs=Math.cos(s.phase),sn=Math.sin(s.phase),sw=s.H*Math.max(.85,Math.min(1.20,5.2*s.R/s.H));const ex=(-x*cs+z*sn)/sw,ez=(x*sn+z*cs)/sw,dy=(eye-s.g)/s.H-.5;
    const az=(Math.atan2(ez,ex)/(.25*Math.PI)+8)%8,el=Math.max(0,Math.min(2,Math.atan2(dy,Math.hypot(ex,ez))/.5410521)),off=s.colour>=.5?24:0;
    let st=tracked.get(s.id);if(!st){st={current:null,from:null,start:now-300,seen:now};tracked.set(s.id,st)}st.seen=now;
    const old=st.current,ia=old==null?Math.round(az)%8:old%8,ie=old==null?Math.round(el):Math.floor((old-off)/8),da=((az-ia+12)%8)-4,de=el-ie;
    const want=off+8*(Math.abs(de)>.58?Math.round(el):ie)+(Math.abs(da)>.58?(Math.round(az)%8):ia),part=[];
    let A=old!==null?scanned.face(old):null,B=want===old?A:scanned.face(want);
    if(B&&want!==old&&now-st.start>240){st.from=A?old:null;st.current=want;st.start=now;}
    const progress=ss(0,230,now-st.start);
    if(progress>=1)st.from=null;
    if(st.from!==null){let F=scanned.face(st.from);if(F&&F.count<160)part.push([F,1-progress])}
    if(st.current!==null){let C=scanned.face(st.current);if(C&&C.count<160)part.push([C,progress])}
    let cur=0;for(const [a,weight] of part){const n=a.count,next=cur+lod*weight;a.attrs[0].setXYZW(n,x,s.g,z,s.phase);a.attrs[1].setXYZW(n,s.H,sw,s.colour,s.phase-.79*s.k-.65*s.colour);a.attrs[2].setXYZW(n,...s.arc);a.attrs[3].setXY(n,cur,next);a.count++;cur=next}
    if(cur>0&&single){if(part.length!==1||cur<.999)single=false;else{const a=part[0][0],h=a.hull,r=[Infinity,-Infinity,Infinity,-Infinity,Infinity,-Infinity,a];for(let i=0;i<h.length;i+=3){const xx=x+(cs*h[i]-sn*h[i+2])*sw,yy=s.g-eye+h[i+1]*s.H,zz=z-(sn*h[i]+cs*h[i+2])*sw,d=xx*sh*cp+yy*sp-zz*ch*cp;if(d<.1){single=false;break}const e=(xx*(ch*cr-sh*sp*sr)+yy*cp*sr+zz*(sh*cr+ch*sp*sr))/d,n=(xx*(-ch*sr-sh*sp*cr)+yy*cp*cr+zz*(-sh*sr+ch*sp*cr))/d;r[0]=Math.min(r[0],e);r[1]=Math.max(r[1],e);r[2]=Math.min(r[2],n);r[3]=Math.max(r[3],n);r[4]=Math.min(r[4],d);r[5]=Math.max(r[5],d)}projections.push(r)}}
    if(cur>0){mask.array[2*slot+(s.k>=13)]|=1<<(s.k%13);const index=slot*26+s.k,q=Math.round(cur*255);if(rampTex.image.data[index]!==q){rampTex.image.data[index]=q;mixDirty=true}}

  }
  for(const [id,v] of tracked)if(now-v.seen>3500)tracked.delete(id);if(mixDirty)rampTex.needsUpdate=true;upload(mask,2*nearGeometry.instanceCount);middle.material=meshMaterial;wasHigh=true;
  // Never reorder crossing relief, the dual-face transition, precipitation or near-plane contacts.
  if(single&&projections.length===2){const [a,b]=projections,overlap=a[1]+.003>b[0]&&b[1]+.003>a[0]&&a[3]+.003>b[2]&&b[3]+.003>a[2];if(overlap&&!(a[4]>b[5]+.05||b[4]>a[5]+.05))single=false}
  for(const a of scanned){a.mesh.visible=!single;a.fringe.material.uniforms.opticsFringe.value=single?2:1;a.fringe.renderOrder=0;a.g.instanceCount=a.count;for(const t of a.attrs)upload(t,t.itemSize*a.count)}
  if(single&&projections.length===2&&projections[0][6]!==projections[1][6]){const [a,b]=projections;(a[4]+a[5]>b[4]+b[5]?a:b)[6].fringe.renderOrder=-1}
  if(globalThis.__crownReceipt&&typeof document!=='undefined')document.querySelector('canvas').dataset.crownOrder=String(single);scanned.finish();if(globalThis.__crownReceipt&&typeof document!=='undefined'){const d=document.querySelector('canvas').dataset;d.crownGeometry=scanned.filter(a=>a.count).map(a=>a.count+':'+a.tri).join(',');d.crownPending=String(scanned.pending);d.crownFaces=JSON.stringify(scanned.map(a=>[a.key,a.count]));}
 }
 // One small, physical near canopy. Stems, boughs, and foliage sprays all
 // occupy different XYZ positions; there is no tree-sized surface at the eye.
 const nearStem=new T.InstancedBufferAttribute(new Float32Array(26*64*4),4)
 nearStem.setUsage(T.DynamicDrawUsage)
 // Horizon sectors in the atlas follow the entire stand, not the independent
 // rotation of its illustrated twig geometry. Preserve private/cached renderers.
 const standBasis=!!inputs.canopy,tangentSize=standBasis?4:2;
 const profile=new T.InstancedBufferAttribute(new Float32Array(26*64*4),4),coverArc=new T.InstancedBufferAttribute(standBasis?new Uint8Array(26*64*4):new Float32Array(26*64*4),4,standBasis)
 profile.setUsage(T.DynamicDrawUsage);coverArc.setUsage(T.DynamicDrawUsage)
 const bedSlope=new T.InstancedBufferAttribute(new Float32Array(26*64*tangentSize),tangentSize);bedSlope.setUsage(T.DynamicDrawUsage);
 const slopeCache=new WeakMap();const dims=[],cameraPlanes=new Float64Array(16)
 function youngWood(){
  const geo=new T.InstancedBufferGeometry(), data=woodlandTemplate(),{shape,normal,part,indices:I}=data
  dims.push(...data.dims)
  for(let i=0;i<3;i++)geo.setAttribute(['nSpruce','nPine','nBirch'][i],new T.Int8BufferAttribute(normal[i],2,true));
  geo.setAttribute('position',new T.Float32BufferAttribute(shape[0],3));geo.setAttribute('pinePos',new T.Float32BufferAttribute(shape[1],3));geo.setAttribute('birchPos',new T.Float32BufferAttribute(shape[2],3));geo.setAttribute('partData',new T.Float32BufferAttribute(part,4));geo.setIndex(I);geo.setAttribute('grove',nearStem);geo.setAttribute('profile',profile);geo.setAttribute('stemArc',coverArc);geo.setAttribute('groundTangent',bedSlope);geo.instanceCount=0;return geo
 }
 const closeGeom=youngWood()
 let debris=null
 const barkVertex=`${weatherDecl}
 #ifdef LOCAL_FOLIAGE_BREEZE
 uniform vec4 leafAir;
 #endif
 ${canopyPass}
 varying vec4 canopyAir;
 attribute vec3 pinePos,birchPos;attribute vec4 partData,grove,profile,stemArc;
 attribute ${standBasis?'vec4':'vec2'} groundTangent;attribute vec2 nSpruce,nPine,nBirch;varying vec3 woodNormal;varying vec4 botanical;varying vec3 barkSpace;varying vec2 tileUV;varying vec3 colourScale;
 void main(){
  int sp=int(grove.w);vec3 q=sp==0?position:sp==1?pinePos:birchPos;
  float weak=rnd(vec2(profile.w*31.63+partData.w,profile.w*51.2+partData.w*.31));
  if(partData.w>=0. && sp!=2 && weak<.14+.11*(1.-floor(partData.w/5.)/8.)){gl_Position=vec4(2.,2.,2.,1.);return;}
  float rw=profile.x,hw=profile.y,cs=cos(profile.z),sn=sin(profile.z);
  vec2 local=rw*vec2(cs*q.x-sn*q.z,sn*q.x+cs*q.z);
  bool root=partData.z< -1.5;
  if(root)q.y=(.30+q.y*rw+dot(groundTangent.xy,local))/hw;
  vec2 n=sp==0?nSpruce:sp==1?nPine:nBirch;
  vec3 normal=vec3(n,1.-abs(n.x)-abs(n.y));if(normal.z<0.)normal.xy=(1.-abs(normal.yx))*mix(vec2(-1),vec2(1),step(vec2(0),normal.xy));
  vec2 nn=vec2(cs*normal.x-sn*normal.z,sn*normal.x+cs*normal.z);
  woodNormal=vec3(dot(nn,vec2(heading.y,-heading.x)),normal.y*(root?1.:5.8*rw/max(.01,hw)),-dot(nn,heading));
  vec2 en=vec2(grove.x,-grove.z)+local;
  vec3 vertexPos=vec3(dot(en,vec2(heading.y,-heading.x)),grove.y-eye+q.y*hw,-dot(en,heading));
  #ifdef LOCAL_FOLIAGE_BREEZE
  if(partData.z>=0. && partData.x>0.){
   // q is the existing spray; partData.x=0 stays on the bough. Distances are metres.
   float nearWeight=1.-smoothstep(324.,784.,dot(vertexPos,vertexPos));
   float phase=profile.z*.41+partData.w*.193+partData.z*.9;
   float gust=.65+.28*sin(leafAir.w*1.67-.42*profile.z)+.14*sin(leafAir.w*2.20-phase);
   float bend=nearWeight*partData.x*(sp==2?.095:sp==1?.068:.058);
   vec2 enBend=bend*leafAir.xy*gust;
   vertexPos+=vec3(dot(enBend,vec2(heading.y,-heading.x)),bend*leafAir.z*(.33*sin(leafAir.w*3.57-phase)-.18),-dot(enBend,heading));
  }
  #endif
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
  vec2 basis=${standBasis?'groundTangent.zw':'vec2(cs,sn)'},solar=world(vec2(sun.x,-sun.z));
  vec2 sd=normalize(vec2(dot(solar,basis),dot(solar,vec2(-basis.y,basis.x)))+vec2(.0001));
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
 const closeMesh=surface(closeGeom,'#define VOLUME 1\n'+barkVertex,barkFragment,-1)
 const stillMaterial=closeMesh?.material
 // Only this explicitly selected near material has the animation code. The shared solid
 // mesh, its collision segments, and all lower/middle/remote draw programs stay exact.
 let windMaterial=null,windValue=null,t=0,enabled=false
 function foliageWind(weather,dt){
  if(!stillMaterial)return
  const e=weather?.windEastMps,n=weather?.windNorthMps,g=weather?.gustMps
  if(!closeGeom.instanceCount || !(Number.isFinite(e)&&Number.isFinite(n)&&Number.isFinite(g)) || e*e+n*n<.0025){
   if(enabled){closeMesh.material=stillMaterial;enabled=false}
   return
  }
  if(!windMaterial){
   windValue=new T.Vector4()
   const uniforms={...stillMaterial.uniforms,leafAir:{value:windValue}}
   windMaterial=new T.ShaderMaterial({uniforms,defines:{LOCAL_FOLIAGE_BREEZE:1},vertexShader:stillMaterial.vertexShader,fragmentShader:stillMaterial.fragmentShader,side:stillMaterial.side,depthWrite:stillMaterial.depthWrite})
  }
  const speed=Math.hypot(e,n),s=Math.min(1.65,speed*.12)/Math.max(.05,speed)
  const dtS=Math.max(0,Math.min(.1,dt||0)),lag=enabled?-Math.expm1(-dtS*4.8):1
  windValue.x+=(e*s-windValue.x)*lag;windValue.y+=(n*s-windValue.y)*lag
  windValue.z+=(Math.min(1.6,Math.max(0,g)*.095)-windValue.z)*lag
  t+=dtS;windValue.w=t
  closeMesh.material=windMaterial;enabled=true
 }
 function disposeWind(){if(windMaterial){closeMesh.material=stillMaterial;windMaterial.dispose();windMaterial=null;enabled=false}}

 const localSlots=new Map(), cols=inputs.alpine?4800:31000, rows=inputs.alpine?5600:28000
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
 function update(n,u,v,sx,sy,clearance,density,yaw,pitch,roll,aspect,allowLitter=false,windy=false){
  // Partition the already culled cells in place. The contact-shadow pass still
  // receives all n cells exactly once. At cruising height no near loop runs.
  let far=n,used=0,stems=0;localSlots.clear()
  // Closer stands share deterministic individual stems and nearer still use
  // physical wood; distant crown coverage stays independent of camera heading.
  const r1=inputs.alpine?.72:wide?.40:.26,alt2=(Math.max(0,clearance)*.001)**2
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
    // A close stem can lie at most 29 m from the eye, and its cell centre at most
    // 41 m farther. Only those few middle instances need a physical-stem ownership mask.
    if(clearance<72&&dx*dx+dy*dy<.075*.075)localSlots.set(Math.floor(a*cols)+','+Math.floor(b*rows),used)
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
  if(!debris&&allowLitter&&clearance<27&&inputs.canopy?.active)debris=woodlandDebris(T,surface,inputs);debris?.begin(sx,sy,allowLitter?clearance:Infinity,view);
  if(clearance<72)for(const {s,x,z} of field.around(u,v,35)){
   debris?.put(s,x,z);
   if(stems>=26*64 || Math.hypot(x,z,s.g+.52*s.H-inputs.eye())>29)continue
   // Bound the strongest possible near-spray deformation (in metres), including a gust.
   const box=dims[s.sp];if(!treeInView(view,x,s.g+box.centre*s.H-inputs.eye(),z,box.radius*s.R+(windy?.18:0),box.halfHeight*s.H+(windy?.08:0)))continue
   // Sample only the current visible near stem, once while it lives in the
   // terrain cache. The source is the same ground the bird/camera use.
   let slope=slopeCache.get(s);if(!slope){
    const du=Math.abs(sx)*.001,dv=Math.abs(sy)*.001;
    slope=[.5*(inputs.floor(s.u+du,s.v)-inputs.floor(s.u-du,s.v)),.5*(inputs.floor(s.u,s.v+dv)-inputs.floor(s.u,s.v-dv)),s.id.slice(0,s.id.indexOf(':'))];
    if(standBasis){const a=s.standAngle??s.phase;slope.push(Math.cos(a),Math.sin(a))}
    slopeCache.set(s,slope);
   }
   const slot=localSlots.get(slope[2])
   if(slot!==undefined){
    // Reuse the existing two 13-bit halves. Keep the atlas ID (bottom 3 bits of genome.x),
    // the roof/habitat exclusions, and all other stems. No texture/buffer/draw is added.
    if(s.k<13)near.array[4*slot+2]|=1<<s.k;else pattern.array[4*slot]|=1<<(s.k-13+3)
   }
   const row=tangentSize*stems;bedSlope.array[row]=slope[0];bedSlope.array[row+1]=slope[1];
   if(standBasis){bedSlope.array[row+2]=slope[3];bedSlope.array[row+3]=slope[4]}
   nearStem.setXYZW(stems,x,s.g,z,s.sp);profile.setXYZW(stems,s.R,s.H,s.phase,s.colour);coverArc.setXYZW(stems,...s.arc);stems++
  }
  debris?.end();
  closeGeom.instanceCount=stems;upload(bedSlope,tangentSize*stems);upload(nearStem,4*stems);upload(profile,4*stems);upload(coverArc,4*stems);upload(pattern,4*used);
  farGeometry.instanceCount=far;nearGeometry.instanceCount=used
  upload(positions,2*far);upload(near,4*used)
  return used
 }
 return {positions,update,measuredPines,disposePines(){disposed=true;scanned?.dispose();rampTex?.dispose();meshMaterial?.dispose()},field,closeGeom,foliageWind,disposeWind,rootBed:inputs.canopy?(un=>makeRootBed(T,un,field,inputs)):null}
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
 // The shadow tile is rendered from live tree silhouettes. Unlike a data texture it
 // cannot upload itself after context recovery, even when its geographic key is unchanged.
 const canvas=renderer?.domElement;let lost=false;
 function retire(){release();if(owned){owned.target.dispose();owned.geo.dispose();owned.mat.dispose();owned=null}last='';count=0;}
 const onLost=()=>{lost=true;retire()},onRestored=()=>{lost=false;last=''};
 canvas?.addEventListener?.('webglcontextlost',onLost);canvas?.addEventListener?.('webglcontextrestored',onRestored);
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
 if(lost||!canopy?.active||U.siteCastPower.value>.001||weather?.source!=='teaching-simulation'||!Number.isFinite(weather.cloudBaseM)||!Number.isFinite(weather.cloudCover)||!Number.isFinite(weather.rainMmH)||!Number.isFinite(solar?.az)||!Number.isFinite(solar?.up)||!Number.isFinite(h)||h>60||solar.up<.19)return;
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
 return {update,release,dispose(){canvas?.removeEventListener?.('webglcontextlost',onLost);canvas?.removeEventListener?.('webglcontextrestored',onRestored);retire()}}
}

// A fallen side limb, flaking wood and curled leaves at a shared living-tree root,
// not surveyed fallen timber. Object units: metres. No image or alpha cards.
function woodlandDebris(T,surface,input){
 const g=new T.InstancedBufferGeometry(),P=[],N=[],C=[],I=[];
 const rnd=k=>{let x=Math.sin(k*63.347+5.912)*3812.156;return x-Math.floor(x)};
 function v(p,n,c){P.push(...p);N.push(...n);C.push(...c);return P.length/3-1}
 const norm=p=>{const k=Math.hypot(...p)||1;return p.map(x=>x/k)};
 const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
 const spine=t=>[.32+4.3*t, .04+.08*Math.sin(1.2+6*t)+.19*Math.sin(Math.PI*t), .24*Math.sin(3.6*t)-.39*t*t];
 function tube(centres,radii,code,seed,faces){
   const rows=[];
   for(let j=0;j<centres.length;j++){
    const a=centres[Math.max(0,j-1)],b=centres[Math.min(centres.length-1,j+1)],p=centres[j],axis=norm(b.map((x,i)=>x-a[i]));
    const side=norm(cross([0,1,0],axis)),up=norm(cross(axis,side)),row=[];
    for(let k=0;k<faces;k++){const angle=6.28318530718*(k+.17)/faces,ca=Math.cos(angle),sn=Math.sin(angle);
     const n=side.map((x,i)=>ca*x+sn*up[i]),r=radii[j]*(.88+.20*rnd(seed+3*k)+.04*rnd(k+17*j));
     const pt=p.map((x,i)=>x+r*n[i]);if(j===0||j===centres.length-1)for(let i=0;i<3;i++)pt[i]+=(rnd(k+seed)-.48)*r*.93*axis[i];
     row.push(v(pt,n,[code,.72+.31*rnd(seed+k),j/(centres.length-1)]));
    }rows.push(row);
    if(j){const prev=rows[j-1];for(let k=0;k<faces;k++){let l=(k+1)%faces;I.push(prev[k],row[k],prev[l],prev[l],row[k],row[l])}}
   }
   // The snapped end is ragged and dry, not a factory-sawn circular disc.
   const ctr=v(centres[0],[-1,.02,0],[2,.80,0]);for(let k=0;k<faces;k++)I.push(ctr,rows[0][(k+1)%faces],rows[0][k]);
 }
 tube([0,.14,.35,.54,.78,1].map(spine),[.118,.127,.101,.078,.043,.014],0,170,8);
 for(let j=0;j<7;j++){const t=.15+.115*j,a=spine(t),sign=j%2===0?1:-1,L=(1-t)*(.54+.44*rnd(j+13))+.24;
  const b=[a[0]+.40*L,.08+.24*rnd(j+2),a[2]+sign*.40*L],c=[a[0]+.93*L,.05+.22*rnd(j+91),a[2]+sign*.82*L];
  tube([a,b,c],[.052*(1-t)+.014,.025*(1-t)+.01,.004],0,202+j,5);
  if(j%2===0){tube([b,[b[0]+.29*L,b[1]+.10,b[2]+sign*.06],[c[0]+.06,.08,c[2]-sign*.23]],[.016,.009,.002],0,252+j,4)}
 }
 const limbIndexCount=I.length;
 // Distinct folds cast their own small face shading, no painted leaf-shaped quads.
 for(let i=0;i<48;i++){const island=i%4,t=rnd(113+i),m=spine([.20,.48,.67,.97][island]);
  const ang=6.283*rnd(329+i),rad=Math.sqrt(t)*[1,.76,1.2,.65][island],x=m[0]+Math.cos(ang)*rad,z=m[2]+Math.sin(ang)*rad*.44;
  const yaw=6.283*rnd(537+i),l=.023+.044*rnd(833+i),w=(.32+.25*rnd(1181+i))*l,s=Math.sin(yaw),c=Math.cos(yaw);
  const y=.013+.012*rnd(i+994),mott=.46+.62*rnd(i+1717),col=[1,mott,rnd(i+2130)];
  const p=(dx,dy,dz)=>[x+c*dx-s*dz,y+dy,z+s*dx+c*dz],ids=[[l,.005,0],[-.10*l,.012,-w],[-l,-.002,0],[-.15*l,.003,w],[0,.013+.012*rnd(i),0]].map(([dx,dy,dz])=>v(p(dx,dy,dz),norm([.11*s,.94,.20*c]),col));
  I.push(ids[0],ids[1],ids[4],ids[1],ids[2],ids[4],ids[2],ids[3],ids[4],ids[3],ids[0],ids[4]);
 }
 // Small forest-floor shoots. Leaves meet a real stem; species identity is not inferred from the LiDAR.
 // Four patches, uneven in size and height. Long-lived root litter follows the surface, not today's shadow.
 for(let k=0;k<4;k++){
  const cx=[.32,1.64,2.68,3.12][k],cz=[.54,-.39,.34,-.3][k];
  for(let j=0;j<[4,3,3,2][k];j++){
   const key=4209+k*173+j*13,angle=6.283*rnd(key),radius=Math.sqrt(rnd(key+2))*(.51+.34*rnd(key+1));
   const x=cx+Math.cos(angle)*radius,z=cz+Math.sin(angle)*radius,H=.135+.26*rnd(key+3)+.09*(k===0),dx=(rnd(key+4)-.5)*.21,dz=(rnd(key+6)-.5)*.21;
   const hpos=t=>[x+dx*t*t,.004+t*H,z+dz*t*t]; 
   tube([hpos(0),hpos(.55),hpos(1)],[.008,.004,.001],3,key,3);
   for(let j2=0;j2<5;j2++){const hh=(j2+.90)/6,ap=hpos(hh),az=angle+j2*2.4;
    const ca=Math.cos(az),sa=Math.sin(az),len=.04+.045*rnd(key+3*j2),W=len*(.30+.12*rnd(key+j2)),edge=.009+.025*rnd(key+j2+300);
    const local=(l,y,w)=>[ap[0]+ca*l-sa*w,ap[1]+y,ap[2]+sa*l+ca*w],
      co=[4,.66+.30*rnd(key+17*j2),.18+.68*rnd(key+31*j2)];
    const ids=[[0,0,0],[.51*len,edge,-W],[len,edge*.72,0],[.53*len,edge*.69,W],[.52*len,edge+.005,0]].map(([l,y,w])=>v(local(l,y,w),norm([-.19*ca,1.,-.17*sa]),co));
    I.push(ids[0],ids[1],ids[4],ids[1],ids[2],ids[4],ids[2],ids[3],ids[4],ids[3],ids[0],ids[4]);
   }
  }
 }
 g.setAttribute('position',new T.Float32BufferAttribute(P,3));g.setAttribute('debrisNormal',new T.Float32BufferAttribute(N,3));g.setAttribute('debrisKind',new T.Float32BufferAttribute(C,3));g.setIndex(I);
 const max=96,attr=(k,n)=>{let a=new T.InstancedBufferAttribute(new Float32Array(max*n),n);a.setUsage(T.DynamicDrawUsage);g.setAttribute(k,a);return a};
 const site=attr('fallenSite',4),pose=attr('fallenPose',4),bed=attr('fallenGround',4);g.instanceCount=0;
 surface(g,`
 attribute vec4 fallenSite,fallenPose,fallenGround;attribute vec3 debrisNormal,debrisKind; varying vec3 soilPigment;varying float sunCos,hemi;
 void main(){
  float cs=fallenPose.x,sn=fallenPose.y,sz=fallenPose.z;
  float woodTone=floor(fallenPose.w+.25),microSink=2.4*(fallenPose.w-woodTone)*float(debrisKind.x==1.||debrisKind.x>=3.);
  if(fallenSite.z>.74&&debrisKind.x!=3.&&debrisKind.x!=4.){gl_Position=vec4(2.,2.,2.,1.);return;}
  vec2 rel=vec2(cs*position.x-sn*position.z,sn*position.x+cs*position.z)*sz;
  float t=clamp(position.x/4.62,0.,1.), yy=mix(mix(fallenGround.x,fallenGround.y,min(1.,2.*t)),fallenGround.z,max(0.,2.*t-1.));
  vec2 en=fallenSite.xy+rel;vec3 pos=vec3(dot(en,vec2(heading.y,-heading.x)),yy-eye+(position.y+fallenSite.w*position.z-microSink)*sz,-dot(en,heading));
  gl_Position=projectionMatrix*viewMatrix*vec4(pos,1.);
  vec3 n=debrisNormal;vec2 rn=vec2(cs*n.x-sn*n.z,sn*n.x+cs*n.z);
  vec3 vnorm=vec3(dot(rn,vec2(heading.y,-heading.x)),n.y,-dot(rn,heading));
  hemi=max(.0,n.y);sunCos=max(0.,dot(vnorm,sun));
  if(debrisKind.x<.5){vec3 bark=mix(vec3(.089,.055,.033),vec3(.115,.102,.078),woodTone);
   vec3 rotten=vec3(.18,.122,.064);soilPigment=mix(bark,rotten,.42*smoothstep(.74,.99,debrisKind.y));
   soilPigment=mix(soilPigment,vec3(.075,.096,.039),.56*hemi*step(.52,debrisKind.y)*(.46+.44*debrisKind.z));}
  else if(debrisKind.x<1.5){soilPigment=mix(vec3(.10,.061,.028),vec3(.244,.176,.073),debrisKind.z)*debrisKind.y;}
  else if(debrisKind.x<2.5)soilPigment=vec3(.19,.135,.072);
  else soilPigment=mix(vec3(.048,.075,.035),vec3(.118,.144,.057),debrisKind.z)*(.73+.27*hemi);
  soilPigment*=debrisKind.y*fallenGround.w;
 }`,`
 varying vec3 soilPigment;varying float sunCos,hemi;
 void main(){
  float closed=weatherAir.w*smoothstep(.35,.91,weatherAir.x);
  vec3 sky=mix(vec3(.12,.17,.23),vec3(.48,.53,.58),daylight)*(.51+.32*hemi);
  vec3 dir=mix(vec3(1.01,.85,.66),vec3(1.,.97,.91),daylight)*sunCos*daylight*(1.-closed)*.48;
  vec3 c=soilPigment*(sky+dir)*(1.-weatherAir.w*weatherAir.y*.16);
  gl_FragColor=vec4(c,1.);
  #include <colorspace_fragment>
 }`,-1);
 let n=0,active=false,su,sv,view,hab,ceiling,limbsOnly=false,microFade=0;
 const cache=new WeakMap();
 return {begin(sx,sy,clearance,frustum){n=0;view=frustum;ceiling=clearance;limbsOnly=clearance>=16;microFade=Math.min(1,Math.max(0,(clearance-12)/4));g.setDrawRange(0,limbsOnly?limbIndexCount:I.length);hab=input.habitat?.();su=sx*.001;sv=sy*.001;active=clearance<27&&input.canopy?.active&&!!hab},
  put(s,x,z){if(!active||n>=max||(limbsOnly&&s.colour>.74)||s.H<5||s.R<.7||Math.abs(x)>32||Math.abs(z)>32)return;
   let k=cache.get(s);if(k===undefined){const rand=rnd(7.396*s.phase+15.74*s.colour);
    k=null;if(rand>.45&&input.canopy.code(s.u,s.v)>1&&hab(s.u,s.v)===10&&input.cover(s.u,s.v)===10){
     const a=6.283*rnd(s.phase*5.1+s.k*.5),cs=Math.cos(a),sn=Math.sin(a),sc=.58+.70*rnd(s.phase*7.2+s.R),runs=[0,2.31*sc,4.62*sc],floor=[];
     let land=true;for(const d of runs){const u=s.u+su*cs*d,v=s.v+sv*sn*d;if(hab(u,v)!==10||input.cover(u,v)!==10){land=false;break}floor.push(input.floor(u,v))}
     if(land){const a=-su*sn,b=sv*cs,crossSlope=.5*(input.floor(s.u+a,s.v+b)-input.floor(s.u-a,s.v-b));
      k={cs,sn,sc,floor,crossSlope,albedo:s.sp===2?1:.0,shade:.67+.18*s.colour}}
    }cache.set(s,k)}if(!k)return;
   const dist=Math.hypot(x,z,input.eye()-k.floor[0]);if(dist>31)return;
   const upper=Math.max(...k.floor),lower=Math.min(...k.floor);
   if(!treeInView(view,x+2.31*k.sc*k.cs,(upper+lower)/2+.14*k.sc-input.eye(),z-2.31*k.sc*k.sn,3.8*k.sc,(upper-lower)/2+.63*k.sc))return;
   // Sink into the litter instead of popping at the end of the close range.
   const fade=Math.min(1,Math.max(0,(dist-25)/6,(ceiling-18)/9));const sink=.62*fade*fade*k.sc;
   site.setXYZW(n,x,-z,s.colour,k.crossSlope);pose.setXYZW(n,k.cs,k.sn,k.sc,k.albedo+.25*microFade);bed.setXYZW(n,k.floor[0]-sink,k.floor[1]-sink,k.floor[2]-sink,k.shade);n++},
  end(){g.instanceCount=n;for(const a of [site,pose,bed])if(n){a.clearUpdateRanges();a.addUpdateRange(0,n*4);a.needsUpdate=true}}
 };
}

// Metric root-bound floor field, generated from the SAME illustrative tree site objects.
// RG: retained litter/root substrate, flattened debris bed. Not a soil or deadwood survey.
export function makeRootBed(T,U,field,input){
 const W=160,P=.40,L=W*P,X=2001510*Math.cos(58.49*Math.PI/180),Y=1000755;
 const pix=new Uint8Array(W*W*2),texture=new T.DataTexture(pix,W,W,T.RGFormat);
 texture.minFilter=texture.magFilter=T.LinearFilter;texture.generateMipmaps=false;texture.unpackAlignment=1;
 let last='',previous=null,bedSlot=null,previousRoad=null,occupied=false;
 let photo=null,asked=false,disposed=false;
 function studyPhoto(){if(asked)return;asked=true;
  const path=globalThis.maps?globalThis.maps.rootBedMaterial:new URL('riisa-forest-duff.webp',import.meta.url).href;
  if(!path)return; // A mixed or older offline pack has no external origin or fallback.
  new T.TextureLoader().load(path,t=>{
  if(disposed){t.dispose();return} t.wrapS=t.wrapT=T.RepeatWrapping;t.anisotropy=4;photo=t;input.redrawBed?.()
 },undefined,()=>{})}const rnd=k=>{let x=Math.sin(k*63.347+5.912)*3812.156;return x-Math.floor(x)};
 function release(){if(bedSlot){if(bedSlot.value===texture)bedSlot.value=previous;bedSlot=previous=null}if(previousRoad){if(U.siteRoad.value===photo)U.siteRoad.value=previousRoad;previousRoad=null}U.rootBedPower.value=0}
 // An oriented compact ellipse in ground metres; stable as the pilot moves across cache cells.
 function stamp(x,z,cs,sn,a,b,g,channel){
  const ex=Math.abs(a*cs)+Math.abs(b*sn),ez=Math.abs(a*sn)+Math.abs(b*cs),cx=x/P+W*.5-.5,cy=z/P+W*.5-.5;
  const lo=Math.max(0,Math.ceil(cx-ex/P)),hi=Math.min(W-1,Math.floor(cx+ex/P)),by=Math.max(0,Math.ceil(cy-ez/P)),ty=Math.min(W-1,Math.floor(cy+ez/P)); 
  for(let iy=by;iy<=ty;iy++){let dz=(iy-cy)*P;
   for(let ix=lo;ix<=hi;ix++){let dx=(ix-cx)*P, u=(cs*dx+sn*dz)/a,v=(-sn*dx+cs*dz)/b,rr=u*u+v*v;
    if(rr>=1)continue;const n=2*(iy*W+ix)+channel,t=1-rr;
    pix[n]+=Math.round((255-pix[n])*g*t*t*(3-2*t));
   }
  }
 }
 function update(u,v,agl,revision){
  if(agl>=34||!input.canopy?.active||!input.habitat?.())return;
  const cx=Math.round(u*X/(16*P)),cy=Math.round(v*Y/(16*P)),cu=cx*16*P/X,cv=cy*16*P/Y, key=cx+':'+cy+':'+revision;
  if(key!==last){
   pix.fill(0);occupied=false;const sample=input.habitat();
   for(const {s,x,z} of field.around(cu,cv,55)){
    if(Math.abs(x)>L*.5+10||Math.abs(z)>L*.5+10||sample(s.u,s.v)!==10||input.canopy.code(s.u,s.v)<=1)continue;
    occupied=true;const cs=Math.cos(s.phase),sn=Math.sin(s.phase),r=Math.min(6.8,Math.max(.5,s.R*(.72+.28*s.colour)));
    stamp(x,-z,cs,sn,r*1.16,r*.81,.62,0);
    // A second asymmetrical tongue of litter extends thinly under the lower bough.
    stamp(x+cs*r*.51,-z+sn*r*.51,cs,sn,r*(.73+.46*s.colour),r*.52,.46,0);
    stamp(x,-z,1,0,Math.max(.23,.24*r),Math.max(.23,.25*r),.70,1);
    const rand=rnd(7.396*s.phase+15.74*s.colour);if(s.H<5||s.R<.7||rand<=.45||s.colour>.74)continue;
    const t=6.283*rnd(s.phase*5.1+s.k*.5),a=Math.cos(t),b=Math.sin(t),sc=.58+.70*rnd(s.phase*7.2+s.R);
    let valid=true;for(const d of [2.31*sc,4.62*sc]){const U=s.u+d*a/X,V=s.v+d*b/Y;if(sample(U,V)!==10||input.cover(U,V)!==10){valid=false;break}}
    if(valid){stamp(x+a*2.4*sc,-z+b*2.4*sc,a,b,2.7*sc,.56*sc,.91,1);stamp(x+a*2.1*sc-b*.18,-z+b*2.1*sc+a*.18,a,b,2.4*sc,.88*sc,.54,0)}
   }
   texture.needsUpdate=true;last=key;
  }
  if(!occupied)return;studyPhoto();if(!photo)return;previousRoad=U.siteRoad.value;U.siteRoad.value=photo;
  // Riisa never needs the Koeru-only landmark sampler while its readiness flag is zero.
  // In mixed cached releases, preserve the historical slot contract.
  bedSlot=U.rootBedPower.canShareLandmarks&&U.landmarks&&U.landmarkReady?.value===0?U.landmarks:U.fieldOptics;previous=bedSlot.value;bedSlot.value=texture;U.rootBedRect.value.set(cu,cv,X/L,Y/L);U.rootBedPhase.value.set((u*X)%2048,(v*Y)%2048);U.rootBedPower.value=bedSlot===U.fieldOptics?1:2;
 }
 return {release,update,dispose(){disposed=true;release();photo?.dispose();texture.dispose()}};
}
