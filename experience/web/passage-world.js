import * as valleyTerrain from './passage-ravine.mjs'
const {ravine,ravineShader,onChannel}=valleyTerrain
// An open session may retain the previous module while Pages updates.
const valleyStand=valleyTerrain.valleyStand??((frame,u,v)=>onChannel(frame,u,v)?80:0)
import {regionalCoverSource} from './passage-log.js'
import * as sceneWeather from './passage-weather.mjs'
const {groundPathExtinction,cloudDirectRatio,riverWaveState}=sceneWeather
import {localRain} from './passage-rain.js'
import {roadDetail} from './passage-streets.js'
import {surveyGround,surveyShader,combinedFootprints,remeshSurveyFan} from './survey-ground.mjs'
import {terrainRoofBound} from './eye-broadphase.mjs'
import {geographicEyeSweep} from './passage-eye-sweep.mjs'
import {settlements} from './passage-settlement.js'
import {skyView} from './passage-skylight.js'
import {skyLight,cloudSky,passageLight} from './passage-light.js'
import * as landModules from './passage-land.js'
const {canopyChannel,landForms,landReference,understory}=landModules
import {localGround,terrainEnvelope,divePitchFloor} from './local-ground.mjs'
import * as flockMotion from './passage.mjs'
import {contactShadows,townLots,flightBudget,flightResolution,flightPixelRelief,passageWind,escortSlot,visibleGroves,groveCapacity} from './passage.mjs'
import {readStemRows} from './tree-sites.mjs'
import * as forestQueries from './forest-pilot.mjs'
import {forestSafety,makeTreeSweep} from './forest-pilot.mjs'
import * as studyModules from './study-cover.mjs'
const {riisaStudyCover}=studyModules
import {studyHabitatGLSL,studyGroveGLSL} from './study-habitat.mjs'
import {standSurvey,STAND} from './stand-survey.mjs'
import * as woodlandOptics from './passage-woodland.js'
const {drawWoodland}=woodlandOptics
import * as T from 'three'
import * as cameraTools from './passage-camera.js'
const {makeChaseArm,projectWorldOffset}=cameraTools
import {FlightLayer} from '../flight-studio/flock.js'
// Optional near detail never blocks the first scene: the old far flock
// is used until both the optional module and compact index table are ready.
const companionDither='fract(52.9829189*fract(dot(floor(gl_FragCoord.xy),vec2(.06711056,.00583715))))'
// A packed page imports this module from data:, which is not a usable URL base.
// Keep lookup inside async code: an absent/corrupt optional detail must never stop the frame.
async function wingmateIndices(){
 const r=await fetch(globalThis.maps?.wingmate||new URL('./wingmate.idx',import.meta.url))
 if(!r.ok)throw Error('wingmate index unavailable')
 return r.arrayBuffer()
}
// Cross network latency beside the hero when the launch already needs a flock.
function wingmatePacket(){return Promise.all([import('./wingmates.js'),wingmateIndices()]).catch(()=>null)}
function lazyWingmates(layer,early){
 let near=null,pending=false,dead=false,retryAfter=0
 return {
  draw(q,point,attitude,time,dt,pixels,inView,stroke){
   if(near)return near.draw(q,point,attitude,time,dt,pixels,inView,stroke)
   if(!dead&&!pending&&inView&&pixels>16&&(!retryAfter||performance.now()>=retryAfter)){
    pending=true
    const packet=early||wingmatePacket();early=null
    // Build only after this first visible frame yields; do not put another
    // skeleton/shader batch on the critical first world draw.
    packet.then(pair=>{if(!pair)throw Error('wingmate detail unavailable');if(!dead)near=pair[0].nearWingmates(layer,pair[1],companionDither)}).catch(()=>{retryAfter=performance.now()+30000}).finally(()=>{pending=false})
   }return 0
  },
  hide(){near?.hide()},dispose(){dead=true;near?.dispose()}
 }
}
const common=`
${surveyShader}
${ravineShader}
uniform vec2 origin,scaleUV,heading,roadPhase;
uniform vec4 detailBounds,detailWeights;
uniform vec2 tileGrid;
uniform sampler2D siteCast;uniform vec4 siteCastRect;uniform float siteCastPower;
uniform vec4 woodSunRect;uniform float woodSunGain;
uniform sampler2D contact;
uniform vec2 contactOrigin;
uniform float lowPass;
float tileBlend(vec2 st){
 vec2 d=floor(vec2(st.x,1.-st.y)*vec2(18.,9.))-tileGrid;
 return detailWeights[int(clamp(d.x+2.*d.y,0.,3.))];
}
uniform sampler2D detailMap,cover,relief,biomes,grainMap,materials,woodland;
uniform float handNear;
uniform vec2 wind;
uniform vec4 marineSlope; // wind direction in east/north and up-/cross-wind slope variances
uniform vec3 marineBeam;  // direct solar transmission to sea level, linear RGB
uniform vec4 cloudFrame; // [mean base km, depth km, near-layer weight, unused]
uniform vec4 weatherAir;   // coverage, wetness, rainfall mm/hour, public simulation gate
uniform float eyeAGL,wxBaseM;
uniform vec4 weatherSight; // visibility above/within low mist, depth m, wind m/s
float cloudDeck(float sampleValue){
 float shift=(.53-weatherAir.x)*.65*weatherAir.w;
 return smoothstep(.39+shift,.65+shift,sampleValue);
}
float cloudLevel(){return mix(3.4,.001*wxBaseM,weatherAir.w);}
// A weather visibility denotes the meteorological optical range (5% beam
// transmission). Subtracting a different clear-air extinction from the one
// added by each surface created an abrupt blue/green line at 15–26 km.
// Keep the authored historical appearance when no public simulation is active.
uniform float pathExtinction;
float airDepth(float km,float basePerKm){return km*mix(basePerKm,pathExtinction,weatherAir.w);}
uniform vec3 cloudSun; // 水平投影斜率、直射光可见度，每帧共用
uniform float sidereal,vertical;
uniform float daylight,twilight,eye,dawn;
uniform sampler2D skyRadiance;
uniform vec3 sun;
vec2 world(vec2 p){return vec2(dot(p,heading.yx),dot(p,vec2(-heading.x,heading.y)));}
vec2 mapUV(vec2 p){return origin+world(p)*scaleUV;}
float rnd(vec2 p){vec3 v=fract(p.xyx*.1031);v+=dot(v,v.yzx+33.33);return fract((v.x+v.y)*v.z);}
// 在重复纹理中做双线性过滤，缩小时由显卡选取预滤波层。
float noise(vec2 p){return texture2D(grainMap,(p+.5)/512.).r;}
// Camera and Sun bearings share a local frame. The LUT uses solar-relative
// azimuth, not the camera heading; turning around cannot rotate daylight.
vec3 domeAt(vec3 dir,float elev){
 vec2 a=dir.xz;float q=dot(a,sun.xz)*inversesqrt(max(1e-10,dot(a,a)*dot(sun.xz,sun.xz)));
 vec2 xy=vec2(sqrt(clamp(.5-.5*q,0.,1.)),sqrt(clamp(elev,0.,1.)));
 vec3 c=texture2D(skyRadiance,(xy*vec2(47.,31.)+.5)/vec2(48.,32.)).rgb;
 return 1.7*c*c;
}
${skyLight}
vec3 horizon(vec3 dir){return domeAt(dir,0.)+afterglow(dir);}
float clouds(vec2 p){
 vec2 uv=mat2(.013,-.002,.003,.011)*p*(1.+2.1*valleyOn);
 return texture2D(materials,uv).b*.79+texture2D(materials,uv*2.39+.21).b*.21;
}
vec2 groundKm(vec2 st){return st*(vertical>600.?vec2(174.,200.):vec2(1120.,1000.));}
// 使用同一高程与曲率校正，避免林冠悬在远景地表之上。
float groundHeight(vec2 st,vec2 offset){
 vec3 valley=ravine(st);
 return mix(surveyedGround(st,texture2D(relief,st).r*vertical),valley.x,valley.y)-dot(offset,offset)*.07848;
}
// 地面与天空在远裁剪处使用同一个散射极限，消除天际接缝。
vec3 airglow(vec3 d){return vec3(.0017,.003,.005)*exp(-21.*abs(d.y+.01))*(1.-daylight);}
vec3 skyBase(vec3 d){return domeAt(d,max(0.,d.y))+afterglow(d);}
vec3 sheetFar(vec3 direction,float distKm,vec3 terrain,out float T){ T=1.;
 if(weatherAir.w<.5||weatherAir.x<.22||direction.y>=-.0001||eye*.001<cloudLevel()-.05)return terrain;
 float intercept=(cloudLevel()-eye*.001)/direction.y;
 if(intercept<=.02||intercept>=distKm)return terrain;
 // Distant lit cloud tops inherit the transmission of the clear-air path
 // from the eye. The water/land behind already includes its own longer path.
 float trans=exp(-2.995732*intercept/max(1.,weatherSight.x));
 if(trans<.004)return terrain;
 vec2 station=groundKm(origin)+wind+world(vec2(direction.x,-direction.z))*intercept;
 float opacity=cloudDeck(clouds(station))*smoothstep(.0,.22,distKm-intercept);
 vec3 top=mix(vec3(.019,.031,.061),vec3(.62,.70,.75),daylight);
 top+=twilight*vec3(.09,.039,.022)*max(0.,dot(direction,sun));
 float alpha=opacity*(.56+.25*weatherAir.x)*trans;T=1.-alpha;return mix(terrain,top,alpha);}
// Cross a finite illustrative liquid-water layer, not an opaque plane at one altitude.
// Its vertical density follows 6u(1-u); its cumulative integral is smoothstep(u).
// grazing rays are limited to the range where a local weather column is representative.
#define SKY_CLOUD_MEDIA
vec3 opticalCloud(vec3 dir,float distKm,vec3 under,out float T){T=1.;
 if(weatherAir.w<.5||weatherAir.x<.22)return under;
 float base=cloudFrame.x,eyeKm=eye*.001,thick=cloudFrame.y,crossing=cloudFrame.z;
 if(crossing<.0001)return sheetFar(dir,distKm,under,T);
 vec3 farModel=crossing>.9999?under:sheetFar(dir,distKm,under,T);float farT=T;T=mix(farT,1.,crossing);
 vec2 centre=groundKm(origin)+wind;
 vec2 course=world(vec2(dir.x,-dir.z));
 // A single bounded, continuous estimate of the station along the ray.
 // Sampling the established 2-D cloud mass varies the base and cap together;
 // no camera-facing noise curtain and no new atlas.
 float stationKm=clamp((base+.43*thick-eyeKm)*dir.y/(dir.y*dir.y+.0036),0.,6.);
 vec2 first=centre+course*stationKm;
 float mass=clouds(first);
 base+=.33*(.53-mass)-.046;
 thick*=.74+.52*mass;
 float full=min(distKm,18.),a=0.,b=full;
 if(abs(dir.y)<.00002){
  if(eyeKm<=base||eyeKm>=base+thick)return mix(farModel,under,crossing);
 }else{
  float d0=(base-eyeKm)/dir.y,d1=(base+thick-eyeKm)/dir.y;
  a=max(0.,min(d0,d1));b=min(full,max(d0,d1));
 }
 if(b<=a)return mix(farModel,under,crossing);
 float u=clamp((eyeKm+a*dir.y-base)/thick,0.,1.),v=clamp((eyeKm+b*dir.y-base)/thick,0.,1.);
 // Exact interval-mean of the parabola; cancellation-free at a horizontal sightline.
 float profile=max(0.,3.*(u+v)-2.*(u*u+u*v+v*v));
 float shape=mass,wet=cloudDeck(shape);float tau=(b-a)*profile*wet*(8.+14.*weatherAir.x);
 float extinction=(1.-exp(-tau))*exp(-2.995732*a/max(1.,weatherSight.x));
 // Duller undersides; upwelling skylight and real solar azimuth determine the
 // passing cloud's colour. Zero emitted light or purchased/observed weather.
 float mean=tau<.15?.5-tau/12.:1./tau-1./(exp(min(32.,tau))-1.);
 float level=mix(u,v,mean),facing=clamp(dot(dir,sun),0.,1.);
 vec3 ambient=mix(vec3(.017,.026,.043),vec3(.32,.40,.48),daylight);
 vec3 top=mix(vec3(.021,.031,.052),vec3(.65,.72,.77),daylight);
 // The sunward column is the complement of the integrated 6u(1-u)
 // profile. Only the true sun can supply an upper-edge forward lobe.
 // Its spherical mean is zero; thick interiors remain diffuse.
 float column=tau>0.?thick*(8.+14.*weatherAir.x)*wet:0.;
 float sunT=exp(-column*(1.-level*level*(3.-2.*level))/max(.06,sun.y))*smoothstep(-.01,.16,sun.y);
 float directional=1.+.16*sunT*(3.*facing*facing*facing-.375);
 ambient*=1.10-.20*shape;top*=directional*(1.04-.08*shape);
 vec3 medium=mix(ambient,top,smoothstep(.0,.92,level));
 medium+=twilight*(.15+.85*facing)*vec3(.080,.032,.018);
 T=mix(farT,1.-extinction,crossing);return mix(farModel,mix(under,medium,extinction),crossing);
}
vec3 throughDeck(vec3 d,float km,vec3 color){float T;return opticalCloud(d,km,color,T);}



`
const sky=`
${cloudSky}
varying vec3 skyRay; flat varying vec3 fixedZenith,fixedHaze; flat varying vec2 solarBearing; flat varying vec4 deckFrame,sunFrame;
void main(){
 vec3 d=normalize(skyRay);
 float h=max(.001,d.y);
 vec3 zenith=fixedZenith;
 vec3 col=skyBase(d);
 vec2 bearing=world(vec2(d.x,-d.z));
 // 恒星取样球面方向，随时间绕天极旋转。云层投影到地理坐标。
 float stars=0.;
 if(daylight<1.){
 vec3 ray=vec3(bearing.x,d.y,bearing.y);
 vec3 pole=normalize(vec3(0.,.83,.56));
 vec3 q=ray*sunFrame.y+cross(pole,ray)*sunFrame.x+pole*dot(pole,ray)*(1.-sunFrame.y);
 vec2 grid=vec2(atan(q.x,q.z),asin(clamp(q.y,-1.,1.)))*108.;
 float seed=rnd(floor(grid));
 float radius=length(fract(grid)-.2-.6*vec2(rnd(floor(grid)+4.),rnd(floor(grid)+9.)));
 vec2 pixel=fwidth(grid);
 float aa=clamp(max(pixel.x,pixel.y),.035,.27);
 stars=step(.973,seed)*(1.-smoothstep(.015,.065+aa,radius))*.09/aa;
 stars*=(1.-smoothstep(.3,.83,max(pixel.x,pixel.y)))*smoothstep(.022,.136,h)*(1.-daylight)*(1.-twilight*.93)*(.22+.22*seed);
 }
 // A translucent high veil and a world-space volume, both advected by
 // the existing public simulation wind. The disc is occulted, not painted
 // over the clouds; the same ray is used during chase and free look.
 float facing=max(0.,dot(d,sun));
 float angular=length(d-sun);
 vec3 solarTint=mix(vec3(1.63,.603,.178),vec3(1.,.94,.83),smoothstep(.09,.375,sun.y));
 vec3 key=sun.y>.012?sun:lunarDir;
 vec2 highPos=groundKm(origin)+bearing*((7.-eye*.001)/(.046+h))+wind*.53;
 float veil=smoothstep(.466,.735,clouds(highPos))*smoothstep(.008,.12,h)*deckFrame.z;
 vec3 sunset=vec3(1.34,.355,.093)*deckFrame.w*pow(facing,6.)*exp(-3.9*h);
 col=mix(col,col*vec3(1.21,.78,.55)+sunset*.29,deckFrame.w*exp(-h*3.4));
 vec3 upper=mix(vec3(.028,.049,.104),vec3(.61,.73,.91),daylight)+sunset;
 col=mix(col,upper,veil*.38);
 col+=(stars*vec3(.66,.79,1.)+moonlight(d))*(1.-veil*.69);
 col+=solarTint*sunFrame.w*(1.-veil*.74)*(24.*(1.-smoothstep(.0038,.00545,angular))
     +2.34*exp(-angular*48.)+.48*exp(-angular*10.));
 col=mix(col,vec3(.013,.135,.605)+vec3(.41,.49,.32)*exp(-h*7.5),valleyOn*daylight*.88*(1.-smoothstep(.88,1.,facing)));
 vec4 bank=scatterLayer(d,bearing,horizon(d),key);
 col=bank.rgb+bank.a*col;
 float rain=clamp(weatherAir.z/4.8,0.,1.)*weatherAir.w;
 col=mix(col,fixedHaze*(.8+.15*daylight),rain*.47*(1.-smoothstep(.02,.34,h)));
 col+=airglow(d)+sunset*.22*bank.a;
 col=mix(horizon(d)+airglow(d),col,smoothstep(.0,.063,h));
 if(vertical>600.){
  // More skylight over the high, snow-filled cirque. Keep the zenith
  // distinct from the low, backlit bank at the end of the valley.
  float veilDay=daylight*(1.-smoothstep(.10,.72,h));
  col+=veilDay*(vec3(.144,.198,.251)+vec3(.62,.65,.68)*(.31+.69*veil)*exp(-1.48*h));
 }
 col=throughDeck(d,300.,col);
 gl_FragColor=vec4(col,1.);
 #include <colorspace_fragment>
}`
// 太阳斜照与山脊遮挡。山地植被、残雪均为海拔分带示意。
const birdReceiver=`
uniform sampler2D birdMask;uniform vec3 birdLightX,birdLightY,birdLoc;uniform float birdShadowWeight;
float directBirdTransmission(vec3 v,float dist,float water,float groundSun){
 // Opaque land receives an optical projection of the posed goose, not a screen-space blob.
 if(birdShadowWeight>.004&&dist<.18&&groundSun>.01&&water<.98){
  vec3 delta=v*1000.-birdLoc;float flightDepth=-dot(delta,sun);
  vec2 b=vec2(dot(delta,birdLightX),dot(delta,birdLightY));
  if(flightDepth>0.&&all(lessThan(abs(b),vec2(1.14)))){
   // The finite angular radius of the Sun forms a widening penumbra along the true optical path.
   float pixel=max(length(dFdx(b)),length(dFdy(b)));
   float penumbra=max(pixel,.00465*flightDepth);
   float occ=textureLod(birdMask,.5+b/2.28,max(0.,log2(max(1.,56.14*penumbra)))).r;
   return 1.-birdShadowWeight*occ*(1.-water)*groundSun;
  }
 }
 return 1.;
}
`
const alpineGround=`
${birdReceiver}
${landForms}
uniform sampler2D tatraCover; uniform float tatraReady;uniform vec4 riverWaves;
varying vec3 v;
varying vec2 viewSlope;
void main(){
 vec2 offset=vec2(v.x,-v.z);
 vec2 uv=mapUV(offset);
 vec2 p=groundKm(uv);
 float dist=length(v);
 vec3 ray=normalize(v);
 float region=texture2D(relief,uv).r*2.805;
 float amount;
 vec2 peak=surveyAt(uv,amount);
 float height=mix(region,dot(peak,vec2(publicEncoding.y,groundLowBits))*.001,amount);
 vec2 slope=viewSlope;
 if(amount>.001){
  // Four neighbours on the same 25 m sheet that drives the vertex heights
  // and CPU clearance. Use gradients, not face normals of the moving fan.
  vec2 st=(uv-publicRect.xy)*publicRect.zw;
  vec2 px=1./vec2(textureSize(publicDEM,0));
  vec2 units=vec2(publicEncoding.y,groundLowBits);
  vec2 east=textureLod(publicDEM,st+vec2(px.x,0.),0.).rg-textureLod(publicDEM,st-vec2(px.x,0.),0.).rg;
  vec2 north=textureLod(publicDEM,st+vec2(0.,px.y),0.).rg-textureLod(publicDEM,st-vec2(0.,px.y),0.).rg;
  vec2 en=-vec2(dot(east,units),dot(north,units))/vec2(49.74,50.04);
  slope=mix(slope,vec2(dot(en,vec2(heading.y,-heading.x)),-dot(en,heading)),amount);
 }
 vec3 n=normalize(vec3(slope.x,1.,slope.y));
 vec2 classUV=(uv-vec2(.45,(49.085-48.4)/1.8))*vec2(2.4/.46,1.8/.27);
 vec4 alpineClass=vec4(0.);
 if(tatraReady>.5&&all(greaterThanEqual(classUV,vec2(0.)))&&all(lessThan(classUV,vec2(1.))))alpineClass=texture2D(tatraCover,classUV);
 float coarse=noise(p*1.8);
 float footprint=length(fwidth(p));
 float rock=texture2D(materials,p*.33).g;
 float crown=texture2D(materials,p*.078).g;
 float level=height+.17*(coarse-.5)+.09*(rock-.5);
 float low=1.-smoothstep(1.37,1.68,level);
 float cliffs=smoothstep(.055,.32,1.-n.y);
 vec3 illuminant=sun.y>.01?sun:lunarDir;
 vec2 lightEN=world(vec2(illuminant.x,-illuminant.z));
 vec3 meadow=pasture(p,coarse,rock,crown,.36);
 float meadowBand=texture2D(materials,p*vec2(.36,.137)+.012*rock).g;
 meadow=mix(meadow,vec3(.051,.093,.016)*(.20+.78*meadowBand+.65*rock+.36*coarse),.81);
 // Mats of rough grass live at 0.2–3 metres, not at the scale of the
 // distant geology. The close blade geometry uses the same field signal.
 float matGrass=texture2D(materials,p*1.75+rock*.003).g;
 float grassTip=texture2D(grainMap,p*6.83).g;
 float patchLight=smoothstep(.34,.68,.62*meadowBand+.38*matGrass);
 meadow*=mix(1.,.64+.37*matGrass+.29*grassTip+.146*patchLight,landBand(.0045,footprint));
 if(footprint<.002){
  vec2 clump=texture2D(grainMap,p*18.8+matGrass*.002).rg;
  vec2 small=texture2D(grainMap,mat2(31.,-7.,7.,31.)*p).rg;
  float tall=clamp(.35*clump.g+.33*small.g+.32*small.r,.0,1.);
  float blade=landBand(.00093,footprint);
  meadow*=mix(1.,.37+1.25*tall+.31*clump.r,blade);
  float pollen=pow(smoothstep(.54,.91,clump.r+.27*(small.r-.5)),8.)*patchLight;
  meadow+=vec3(.131,.088,.005)*pollen*landBand(.00076,footprint);
 }
 meadow+=vec3(.037,.029,.005)*smoothstep(.55,.77,matGrass)*landBand(.003,footprint);
 vec3 forest=treeCover(p,lightEN,illuminant.y,coarse,crown,rock,footprint);
 float trees=texture2D(biomes,uv+.007*(rock-.5)*scaleUV).r;
 float woodlandMix=low*smoothstep(.15,.76,trees+.29*(crown-.5))*(1.-cliffs);
 vec3 base=mix(meadow,forest*vec3(.63,.82,.87),woodlandMix);
 // Orthogonal rock planes on steep slopes keep whole cliffs from becoming
 // stretched horizontal pixels. Shallow faces expose pale weathered scree.
 vec2 a=vec2(p.x,height),b=vec2(p.y,height);
 float xwall=texture2D(materials,a*vec2(.49,1.68)+rock*.009).g;
 float zwall=texture2D(materials,b*vec2(.61,1.21)+crown*.006).g;
 float breaks=mix(zwall,xwall,abs(dot(vec2(n.x,-n.z),heading)));
 float shale=1.-smoothstep(.012,.124,abs(breaks-.37));
 vec3 stone=mix(vec3(.092,.094,.102),vec3(.329,.289,.226),smoothstep(.19,.76,coarse+.53*(rock-.5)));
 stone*=mix(.81+.37*rock,.64+.89*breaks-.32*shale,cliffs);
 float debris=smoothstep(1.575,1.95,level+.17*(breaks-.5));
 base=mix(base,stone,max(cliffs,debris));
 base=mix(base,stone,alpineClass.b);
 base*=fineSoil(p,footprint,0.);
 // Break the snow line by inclination and wind-scoured spurs. Gullies
 // collect snow below the nominal altitude; sheer faces shed their load.
 float basin=textureLod(relief,uv,1.57).r*2.805-height;
 float drift=texture2D(materials,p*vec2(.24,.153)+.032*breaks).g;
 float chutes=texture2D(materials,vec2(p.x*.072+p.y*.13,height*.125)+.009*rock).g;
 float scoured=texture2D(materials,vec2(.094*p.x+.039*p.y+.032*height,.033*p.y+.063*height)).g;
 float snowpack=height+.107*(coarse-.5)+.248*(chutes-.50)+.188*(breaks-.5)
               +clamp(1.36*basin,-.081,.20)-.074*dot(n,sun);
 float snow=smoothstep(1.738,1.885,snowpack-.18*cliffs);
 float exposed=1.-n.y+.37*(scoured-.46)+.195*(shale-.42);
 snow*=1.-.97*smoothstep(.138,.40,exposed);
 // Wind-scoured ribs on spurs and snow tongues in recessed, shaded couloirs.
 float fluting=smoothstep(.17,.59,scoured+.34*(rock-.5)+.39*(breaks-.5));
 float vein=texture2D(materials,vec2(dot(p,vec2(.125,.034))+.047*height,height*.20+.009*drift)).g;
 float cuts=smoothstep(.17,.39,vein+.38*(shale-.42)+.41*(breaks-.46));
 base*=mix(1.,(.21+.63*fluting)*(.57+.51*cuts),cliffs);
 vec2 facet=vec2(breaks-.47,scoured-.46);
 float geoWeight=max(cliffs,debris)*landBand(.084,footprint)*(1.-.72*snow);
 vec2 wall=vec2(dot(facet,vec2(heading.y,-heading.x)),-dot(facet,heading));
 n=normalize(n+geoWeight*vec3(wall.x,.17*(shale-.54),wall.y)*.92);
 vec3 ice=mix(vec3(.62,.728,.88),vec3(1.01,1.018,1.046),smoothstep(.11,.72,drift+.21*rock));
 base=mix(base,ice*(.93+.12*rock),max(snow,alpineClass.a));
 vec2 light=world(vec2(sun.x,-sun.z))*scaleUV;
 float shade=1.;
 for(int i=1;i<=8;i++){
  float r=.067*float(i*i);
  vec2 probe=uv+light*r;
  float crest=surveyedGround(probe,textureLod(relief,probe,float(i)*.13).r*2805.)*.001;
  float softness=.006+.017*r;
  shade=min(shade,smoothstep(-softness,softness,height+r*sun.y-crest+.007));
 }
 // 山坡背光裂隙与迎光岩层，远景逐步合并。
 float strata=texture2D(materials,vec2(dot(p,vec2(.42,.26)),height*3.7+rock*.076+breaks*.025)).g;
 float face=cliffs*(1.-smoothstep(3.,15.,dist))*(1.-.71*snow);
 base*=1.+face*(strata-.5)*.89;
 float hollow=smoothstep(.006,.135,basin);
 base*=1.-.28*hollow;
 float shroud=cloudLoss(p,height,sun);
 base*=1.-.19*woodlandMix;
 vec2 sunOffset=light*.018/max(.11,sun.y);
 float woodShade=texture2D(biomes,uv+sunOffset).r*low;
 if(lowPass>.001&&dist<1.2){
  vec2 local=(uv-contactOrigin)*vec2(174.,200.)/2.56+.5;
  vec2 reach=sunOffset*vec2(174.,200.)/2.56;
  float contactAt=textureLod(contact,local,0.).r;
  float blocked=max(textureLod(contact,local+.45*reach,0.).r,textureLod(contact,local+reach,0.).r);
  float mask=lowPass*(1.-smoothstep(.84,1.2,dist));
  base*=1.-.58*mask*contactAt;
  shade*=1.-.83*clamp(blocked*mask,0.,1.);
 }
 shade*=1.-.61*woodShade*(.77+.44*grassTip);
 shade*=1.-.14*woodlandMix;
 shade*=1.-.69*shroud;
 float diffuse=max(0.,dot(n,sun))*shade;
 float rim=smoothstep(.037,.205,height-textureLod(relief,uv,2.3).r*2.805);
 vec3 skyBounce=mix(vec3(.031,.052,.095),vec3(.193,.272,.432),daylight)*(.51+.49*n.y);
 vec3 direct=mix(vec3(1.95,.94,.46),vec3(1.56,1.411,1.22),smoothstep(.12,.56,sun.y));
 vec3 col=base*(.79+.36*rock)*(skyBounce+direct*diffuse);
 col+=rim*vec3(.074,.047,.021)*shade*daylight*(.3+.7*snow);
 col+=base*vec3(.16,.31,.62)*lunarPower*max(0.,dot(n,lunarDir));
 // Lake optical material, not bathymetry: real terrain elevation and collision stay unchanged.
 if(alpineClass.g>.001){
  // Shared teaching wind and visual wave phase: spectra stay world-locked on a turn.
  vec2 axis=vec2(.92387953,-.38268343),crossAxis=vec2(-axis.y,axis.x);
  vec2 phase=1000.*vec2(dot(p,axis)*4.35,dot(p,crossAxis)*6.90);
  vec2 keep=1.-smoothstep(vec2(.65),vec2(2.90),fwidth(phase));
  vec2 gradient=(cos(phase)*riverWaves.xz+sin(phase)*riverWaves.yw)*keep*.45;
  vec2 slope=axis*gradient.x+crossAxis*gradient.y;
  vec3 wn=normalize(vec3(dot(slope,vec2(heading.y,-heading.x)),1.,-dot(slope,heading)));
  vec3 refl=reflect(ray,wn);refl.y=max(.002,refl.y);refl=normalize(refl);
  float f=.021+.979*pow(1.-max(0.,dot(-ray,wn)),5.);
  vec3 lake=mix(vec3(.006,.026,.033)*(.12+.70*daylight),skyBase(refl)+airglow(refl),f);
  float glint=pow(max(0.,dot(refl,sun)),270.)*shade*daylight;
  lake+=vec3(.81,.64,.38)*glint*.58;col=mix(col,lake,alpineClass.g);
 }
 col*=directBirdTransmission(v,dist,0.,shade);
 float foothill=1.-smoothstep(.88,2.28,height);
 float fog=(1.-exp(-dist*.046))*foothill;
 vec3 haze=mix(vec3(.029,.046,.09),vec3(.237,.35,.545),daylight);
 haze+=vec3(.18,.117,.062)*max(0.,dot(ray,sun))*daylight;
 col=mix(col,haze,fog*(.19+.34*coarse));
 vec3 air=mix(horizon(ray)+airglow(ray),haze,.55*(1.-smoothstep(9.,32.,dist)));
 air+=daylight*vec3(.18,.217,.315)*(.42+.58*foothill);
 float path=airDepth(dist,.026)*mix(.61,1.,foothill);
 col=mix(col,air,1.-exp(-path));
 col=mix(col,skyBase(ray)+airglow(ray),smoothstep(25.,48.,dist));
 col=throughDeck(ray,dist,col);
 gl_FragColor=vec4(col,1.);
 #include <colorspace_fragment>
}`

// Low flight, daylight only: the same rig that is displayed supplies its opaque body and wings.
// Positions in metres; rasterising a tiny silhouette needs neither another WebGL pass nor an asset.
function poseShadow(T,un,layer,fallback,canvas){
 const samples=[["Plumage / hand-painted contours",12259],["Plumage / feather vane atlas",4620],["Covert field / matte continuous upper & underwing",11360],["Bill / keratin, tomia and nares",6710]];
const points=[[2,5730],[1,3779],[2,5905],[1,3294],[2,6205],[1,3459],[2,6405],[1,2203],[2,6655],[1,2662],[1,3077],[1,2905],[1,3113],[1,3130],[2,50],[1,4215],[2,225],[1,1440],[2,525],[1,1605],[2,725],[1,345],[2,975],[1,804],[1,1235],[1,1047],[1,1271],[1,1272],[3,5225],[3,5219],[3,5203],[3,5283],[3,5273],[3,5268],[3,5251],[3,5234],[3,1054],[0,8858],[0,8851],[0,8844],[3,1106],[3,1195],[0,8823],[3,1159],[0,4169],[0,10536],[0,4699],[0,4598],[0,4113],[0,2743],[0,2736],[0,2785],[0,2037],[0,2201],[0,2194],[0,2187],[0,2009],[0,2002],[0,1995],[0,2044],[0,1410],[0,1403],[0,1396],[0,1389],[0,1382],[0,1375],[0,1368],[0,1417],[0,954],[0,948],[0,940],[0,932],[0,926],[0,920],[0,912],[0,960],[0,612],[0,606],[0,598],[0,590],[0,584],[0,578],[0,570],[0,618],[0,270],[0,264],[0,256],[0,248],[0,242],[0,236],[0,228],[0,276]],faces=[[0,1,3,2],[2,3,5,4],[4,5,7,6],[6,7,9,8],[8,9,11,10],[10,11,13,12],[14,15,17,16],[16,17,19,18],[18,19,21,20],[20,21,23,22],[22,23,25,24],[24,25,27,26],[28,29,30,31,32,33,34,35],[28,29,37,36],[29,30,38,37],[30,31,39,38],[31,32,40,39],[32,33,41,40],[33,34,42,41],[34,35,43,42],[35,28,36,43],[36,37,45,44],[37,38,46,45],[38,39,47,46],[39,40,48,47],[40,41,49,48],[41,42,50,49],[42,43,51,50],[43,36,44,51],[44,45,53,52],[45,46,54,53],[46,47,55,54],[47,48,56,55],[48,49,57,56],[49,50,58,57],[50,51,59,58],[51,44,52,59],[52,53,61,60],[53,54,62,61],[54,55,63,62],[55,56,64,63],[56,57,65,64],[57,58,66,65],[58,59,67,66],[59,52,60,67],[60,61,69,68],[61,62,70,69],[62,63,71,70],[63,64,72,71],[64,65,73,72],[65,66,74,73],[66,67,75,74],[67,60,68,75],[68,69,77,76],[69,70,78,77],[70,71,79,78],[71,72,80,79],[72,73,81,80],[73,74,82,81],[74,75,83,82],[75,68,76,83],[76,77,85,84],[77,78,86,85],[78,79,87,86],[79,80,88,87],[80,81,89,88],[81,82,90,89],[82,83,91,90],[83,76,84,91],[84,85,86,87,88,89,90,91]];

 const oldAxis=new T.Vector3(),oldRot=new T.Quaternion(),worldRot=new T.Quaternion();
 const size=128,width=2.28,axisX=new T.Vector3(),axisY=new T.Vector3(),pos=new T.Vector3(),scratch=new T.Vector3();
 const xy=new Float32Array(points.length*2);
 un.birdMask={value:fallback};un.birdLightX={value:axisX};un.birdLightY={value:axisY};un.birdLoc={value:pos};un.birdShadowWeight={value:0};
 let enabled=false,wasSampled=false,power=0,meshes=null,owner=null,canvas2=null,ctx=null,tex=null,lastSample=-1e3,lastBlend=-1;
 function reset(root){
  owner=root;const byName=new Map();root.traverse(m=>{if(m.isSkinnedMesh)byName.set(m.material.name,m)});
  meshes=samples.map(([name,count])=>{const m=byName.get(name);return m?.geometry.attributes.position.count===count?m:null});
  if(meshes.some(m=>!m)){meshes=null;return}
  if(!tex){canvas2=document.createElement('canvas');canvas2.width=canvas2.height=size;ctx=canvas2.getContext('2d',{alpha:false});if(!ctx){meshes=null;return}tex=new T.CanvasTexture(canvas2);tex.generateMipmaps=true;tex.minFilter=T.LinearMipmapLinearFilter;tex.magFilter=T.LinearFilter;un.birdMask.value=tex}
 }
 function sample(){
  const root=layer.flock?.members[0]?.root;if(!enabled||!root)return;
  if(owner!==root)reset(root);if(!meshes)return;
  // Called by scene.onBeforeRender, AFTER this frame's AnimationMixer and scene matrix updates.
  const light=un.sun.value;axisX.set(light.z,0,-light.x).normalize();if(axisX.lengthSq()<.5)axisX.set(1,0,0);
  axisY.crossVectors(light,axisX).normalize();pos.setFromMatrixPosition(root.matrixWorld);
  const t=layer.flock.time,blend=layer.flock.members[0].glideClip?.weight??0;
  root.getWorldQuaternion(worldRot);
  if(Math.abs(blend-lastBlend)>.1||t<lastSample||t-lastSample>=1/24||oldAxis.dot(light)<.9999||Math.abs(worldRot.dot(oldRot))<.9999){
   for(let i=0;i<points.length;i++){
    const [mi,vi]=points[i],m=meshes[mi];
    m.getVertexPosition(vi,scratch).applyMatrix4(m.matrixWorld).sub(pos);
    xy[i*2]=size*(.5+scratch.dot(axisX)/width);xy[i*2+1]=size*(.5-scratch.dot(axisY)/width)
   }
   ctx.fillStyle='#000';ctx.fillRect(0,0,size,size);ctx.fillStyle='#fff';
   for(const poly of faces){ctx.beginPath();let id=poly[0];ctx.moveTo(xy[id*2],xy[id*2+1]);for(let i=1;i<poly.length;i++){id=poly[i];ctx.lineTo(xy[id*2],xy[id*2+1])}ctx.closePath();ctx.fill()}
   tex.needsUpdate=true;lastSample=t;lastBlend=blend;oldAxis.copy(light);oldRot.copy(worldRot)
  }
  un.birdShadowWeight.value=power;if(!wasSampled){canvas.dataset.birdShadow='posed';wasSampled=true};
 }
 const prior=layer.scene.onBeforeRender;layer.scene.onBeforeRender=function(renderer,scene,camera,target){prior?.call(this,renderer,scene,camera,target);if(enabled)sample()};
 return {stage(publicFlight,clearance,direct){
   const up=un.sun.value.y;
   enabled=publicFlight&&Number.isFinite(clearance)&&clearance<42&&up>.065&&direct>.26;
   un.birdShadowWeight.value=0;if(!enabled){if(wasSampled){delete canvas.dataset.birdShadow;wasSampled=false}return}
   power=.56*direct*T.MathUtils.smoothstep(direct,.26,.65)*T.MathUtils.smoothstep(up,.065,.25)*(1.-T.MathUtils.smoothstep(clearance,26,42))
  },dispose(){layer.scene.onBeforeRender=prior;tex?.dispose();un.birdMask.value=fallback}}
}

const ground=`
varying vec3 measuredSlope; varying float ridgeShade,skyOpening;
uniform vec4 riverWaves;
${birdReceiver}
${landForms}
${studyHabitatGLSL}
uniform vec4 rootBedRect;uniform vec2 rootBedPhase;uniform float rootBedPower;
uniform sampler2D fieldOptics,landmarks,siteRoad;
uniform vec4 landRect;
uniform float opticalReady,landGrade;uniform vec4 roadRect;uniform float landmarkReady;
varying vec3 v;
void main(){
 vec2 uv0=mapUV(vec2(v.x,-v.z)),p=groundKm(uv0);
 vec3 d=normalize(v);
 float dist=length(v);
 float footprintKm=length(fwidth(p));
 // The cloud layer is a premultiplied radiance and a scene transmittance.
 // If the transmittance rounds to zero, no land light reaches this pixel;
 // do not shade every leaf/field/river/roof behind opaque overcast.
 bool inCloudPass=cloudFrame.z>.0001&&weatherAir.w>.5&&weatherAir.x>=.22;
 float cloudT=1.;vec3 cloudLight=vec3(0.);
 if(inCloudPass){
  cloudLight=opticalCloud(d,dist,vec3(0.),cloudT);
  if(cloudT==0.){
   gl_FragColor=vec4(cloudLight,1.);
   #include <colorspace_fragment>
   return;
  }
 }
 float grain=1.-smoothstep(.008,.09,footprintKm);
 float fine=mix(.5,noise(p*32.),grain),coarse=noise(p*.91);
 vec2 bend=vec2(noise(p*4.),noise(p*6.+7.))-.5;
 // 湖岸保留分类约束，低频曲折叠加近景小尺度侵蚀。
 vec2 shore=vec2(noise(p*1.42+12.),noise(p*1.76-18.))-.5;
 vec2 warped=uv0+(bend*.128+shore*.21+.045*(fine-.5))*scaleUV;
 vec4 layers=texture2D(biomes,warped);
 float mask=texture2D(cover,warped).r;
 float wet=smoothstep(.27,.86,mask);
 // Use the original regional water weight BEFORE finer inland or wetland data
 // can substitute different water. Values 48/56 exist only inside marine spans.
 float originalWater=layers.g;
 // 近处按真实分类采样。远处和未下载区域回到区域底图。
 vec2 localUV=(uv0-detailBounds.xy)*detailBounds.zw;
 vec4 patchData=texture2D(detailMap,localUV);
 float blend=tileBlend(uv0)*(1.-smoothstep(.46,.495,max(abs(localUV.x-.5),abs(localUV.y-.5))))*
  (1.-smoothstep(4.4,5.1,dist))*smoothstep(.02,.24,patchData.a);
 layers=mix(layers,vec4(patchData.rgb,smoothstep(.52,.91,patchData.a)),blend);
 wet=mix(wet,1.-smoothstep(.26,.49,patchData.a),blend);
 float observedBog;float habitatMix=studyHabitat(uv0,dist,layers,wet,observedBog);
 // A small public vector survey, not an aerial photograph or a flight record.
 // Attribute only the categories covered by the source; outside it preserve
 // the regional teaching palette and all real land-cover observations.
 vec2 lu=(uv0-vec2((25.84-15.)/18.,(58.92-51.)/9.))*vec2(18./.235,9./.13);
 vec4 marks=vec4(0.,0.,0.,.502);float localMap=0.;
 if(landmarkReady>.5&&all(greaterThanEqual(lu,vec2(0.)))&&all(lessThanEqual(lu,vec2(1.)))){
  marks=texture2D(landmarks,lu);
  localMap=smoothstep(.0,.045,min(min(lu.x,1.-lu.x),min(lu.y,1.-lu.y)));
  float f=marks.r, crop=smoothstep(.03,.31,marks.g);
  float coverage=max(f,crop)*localMap;
  layers.r=mix(layers.r,f,coverage);
  layers.a=mix(layers.a,crop,coverage);
 }
 // Contemporary bank polygons cover mapped lakes/ponds and flowing channels wider than 8 m.
 // Unclassified marshes, narrower streams and unknown historical levels are not inferred.
 float measuredWeight;vec2 measured=surveyAt(uv0,measuredWeight);
 float shoreM=(measured.g-.5)*32.;
 // G=0 saturates at ≥16 m outside a mapped shore: keep lower-resolution habitat there.
 // Every non-saturated code already locates a real side of that bank. Fading the
 // whole dry 8–15 m strip back to coarse water paints false ponds on firm land.
 float bankWeight=measuredWeight*smoothstep(0.,1./255.,measured.g);
 float edgeAA=clamp(fwidth(shoreM)*.55,.60,5.);
 float mappedWet=smoothstep(-edgeAA,edgeAA,shoreM);
 layers.g=mix(layers.g,mappedWet,bankWeight);
 wet*=1.-mappedWet*bankWeight; // An official open river is not an illustrated patch of flooded grass.
 layers.r*=1.-mappedWet*bankWeight;
 float forest=smoothstep(.13,.91,layers.r);
 float coast=layers.g+.14*(fine-.5)+.14*(coarse-.5);
 float water=mix(smoothstep(.32,.66,coast),mappedWet,bankWeight);
 vec3 valley=ravine(uv0);
 float edgeKm=clamp(footprintKm*.42,.003,.08);
 float shoreDistance=valley.z+.013*(fine-.5)+.043*(noise(p*6.7)-.5)+.028*(coarse-.5);
 float stream=1.-smoothstep(-edgeKm,edgeKm,shoreDistance);
 water=mix(water,stream,valley.y);
 layers.g=mix(layers.g,stream,valley.y);
 wet*=1.-valley.y;
 float town=smoothstep(.19,.94,layers.b);
 float base=0.,hollow=0.,ridge=0.,shade=1.,textureFine=.5,grove=.5;
 vec3 c=vec3(0.);
 vec3 light=mix(vec3(.146,.218,.32),vec3(1.03,.99,.93),daylight);
 light+=twilight*vec3(.25,.092,.054);
 // 48/255 is the display-only Natural Earth ocean marker, not a research
 // classification. Mixed coasts and local land overrides use the full shader.
 if(!(abs(mask-48./255.)<.0015&&layers.g>.996)){
 // 田界和林冠采用不同的物理尺度。连续扭曲坐标，保留跨地块的道路和树篱。
 vec2 drift=vec2(noise(p*.22),noise(p*.29+37.))-.5;
 vec2 field=mat2(.065,.018,-.018,.065)*(p+.48*drift);
 // 缩小层柔化栅格田界，近处保留细小的不规则边沿。
 float soil=texture2D(materials,field+.00084*bend,.52).r;
 textureFine=texture2D(materials,p*.31+drift*.05).g;
 grove=texture2D(materials,p*.116).g;
 vec3 sourceDir=sun.y>.01?sun:lunarDir;
 vec2 litSide=world(vec2(sourceDir.x,-sourceDir.z));
 vec3 grass=pasture(p,coarse,fine,textureFine,wet);
 float cultivated=smoothstep(.08,.80,layers.a);
 c=grass;
 if(cultivated>.005)c=mix(c,farming(p,bend,soil,coarse,textureFine,footprintKm),cultivated);
 float roughTree=texture2D(grainMap,p*1.82).g;
 float fringeNoise=(.55*roughTree+.45*textureFine-.415)*.31*landBand(.032,footprintKm);
 // Crisp irregular margins are purely visual. Tree roots and collision use
 // the original categorical cells and measured water, with no random offset.
 forest=smoothstep(.08,.82,layers.r+fringeNoise);
 if(forest>.001)c=mix(c,treeCover(p,litSide,sourceDir.y,coarse,grove,textureFine,footprintKm),forest);
 // Contemporary optical coefficients are an extra spatial scale, not the
 // backdrop. They have no alpha/lights and never override water or terrain.
 float measuredLand=0.;vec3 signature=vec3(0.);float signal=0.;
 vec2 sheetUV=(uv0-landRect.xy)*landRect.zw;
 vec2 sheetEdge=min(sheetUV,1.-sheetUV);
 float border=min(sheetEdge.x,sheetEdge.y);
 // An overhead signature describes exposed land, not the ground below a close canopy.
 float aerialSurface=rootBedPower>1.5?1.-forest*(1.-smoothstep(.036,.120,dist))*(1.-smoothstep(8.,16.,eyeAGL)):1.;
 if(rootBedPower!=1.&&aerialSurface>.001&&opticalReady>.001&&border>0.){
  measuredLand=aerialSurface*opticalReady*smoothstep(.0,.061,border)*(1.-smoothstep(5.6,8.4,dist));
  vec3 coefficients=texture2D(fieldOptics,sheetUV,-.42).rgb;
  if(landGrade>1.5){
   // Recover a restrained local contrast envelope after anisotropic filtering.
   vec3 neighbourhood=texture2D(fieldOptics,sheetUV,2.05).rgb;
   float y=dot(coefficients,vec3(.23,.69,.08));
   float mean=dot(neighbourhood,vec3(.23,.69,.08));
   signal=clamp((y-mean)/max(.19,mean),-.39,.44);
   vec3 root=clamp(coefficients+.19*(coefficients-neighbourhood),vec3(.069),vec3(.79));
   signature=root*root;
   // Some material response is seasonal rather than a shadow in the source.
   signature*=mix(vec3(.89,1.04,.91),vec3(1.16,1.02,.89),smoothstep(.019,.117,root.r-root.b));
  }else{
   float lum=max(.02,dot(coefficients,vec3(.24,.67,.09)));
   signature=pow(clamp(coefficients/lum,vec3(.57),vec3(1.36)),vec3(1.52))*(.069+.196*smoothstep(.28,.69,lum));
   measuredLand*=.62*localMap*smoothstep(.035,.30,marks.g);
  }
 }
 // Needles, stem contact and ground litter meet at the actual rendered simulated tree positions.
 // This is a near-field teaching material: no extra sampler, no land class inferred.
 if(rootBedPower>.0&&forest>.05&&dist<.044){
  vec2 tuv=(uv0-rootBedRect.xy)*rootBedRect.zw+.5; float ede=.5-max(abs(tuv.x-.5),abs(tuv.y-.5));
  if(ede>0.){
   vec2 t=(rootBedPower>1.5?texture2D(landmarks,tuv):texture2D(fieldOptics,tuv)).rg;
   vec2 m=rootBedPhase+world(vec2(v.x,-v.z))*scaleUV*vec2(rootBedRect.z*64.,rootBedRect.w*64.);
   // A calibrated 2m temperate duff scan modulates only simulated root-bound deposits.
   // Preserve scene luminance. Neither the image nor individual tree roots are surveyed Riisa observations.
   vec2 du=m*.50;
   vec3 raw=textureGrad(siteRoad,du,dFdx(du),dFdy(du)).rgb;
   float flecks=dot(raw,vec3(.29,.56,.15)),localL=max(.001,dot(c,vec3(.2126,.7152,.0722)));
   float root=t.x,contact=smoothstep(.12,.88,t.y),edge=smoothstep(.08,.86,root+.22*(flecks-.54));
   float organic=clamp((flecks-.52)*2.4,-.39,.48);
   vec3 litterTint=mix(vec3(.94,.79,.64),vec3(.73,.88,.62),clamp((raw.g-raw.r)*3.3+.31+.19*organic,0.,1.));
   float baseLight=localL*(.95+.74*organic)*(1.-.27*contact);
   vec3 humus=litterTint*(baseLight/max(.18,dot(litterTint,vec3(.2126,.7152,.0722))));
   float influence=(.49+.23*edge+.14*contact)*smoothstep(0.,.13,ede)*(1.-smoothstep(.023,.044,dist))*(1.-smoothstep(8.,16.,eyeAGL));
   c=mix(c,humus,forest*influence);
  }
 }
 // Different physical parcels, woodland margins, roads and drainage lines
 // share the same location as the terrain. Do not paint source photo lighting.
 // Off-survey the parcel, stream and road weights are exactly zero. Keep the
 // generic town colour without running that entire material on regional ground.
 float visualWet=0.,verge=0.,roughness=.5,aggregate=0.,closeRoad=0.,road=0.,mappedLine=0.;
 float roadProfile=0.;
 if(localMap>0.){
 float farm=localMap*smoothstep(.035,.30,marks.g);
 float parcel=clamp((marks.g-.34)*1.57,0.,1.);
 // A stable field identifier in the interior, never an interpolated
 // planting angle on the boundary of two mapped parcels.
 float id=textureLod(landmarks,lu,0.).g;
 float inside=smoothstep(.25,.58,id)*(1.-smoothstep(.017,.075,fwidth(id)));
 vec2 cropAxis=vec2(cos(parcel*5.4),sin(parcel*5.4));
 float fieldGrain=cos(dot(p,cropAxis)*325.+.8*coarse);
 vec3 cropColour=rotationCrop(parcel)*(.81+.24*textureFine+.18*coarse+
             .079*fieldGrain*inside*landBand(.019,footprintKm));
 c=mix(c,cropColour,farm*.89);
 c=mix(c,vec3(.174,.153,.126)*(.74+.41*fine),town*.64);
 // Retain measured road shape. The coarse mask was wider than many lanes;
 // don't draw a second soft stripe where the optical layer is resolved.
 road=localMap*smoothstep(.042,.66,marks.b)*(1.-.89*measuredLand);
 // Wide-area 9m markings remain the fallback. The optional current teaching geometry
 // resolves the same road corridors down to 1.875 m/texel without sharpening or widening roads.
 vec2 laneUV=(uv0-roadRect.xy)*roadRect.zw;
 float detailRoad=0.,major=smoothstep(.61,.83,marks.b);
 if(roadRect.z>0.&&localMap>.0&&dist<1.5&&all(greaterThan(laneUV,vec2(0.)))&&all(lessThan(laneUV,vec2(1.)))){
  vec2 edges=min(laneUV,1.-laneUV);detailRoad=smoothstep(.012,.085,min(edges.x,edges.y))*(1.-smoothstep(.8,1.5,dist));
  vec3 sampleRoad=texture2D(siteRoad,laneUV).rgb;
  float shoulder=smoothstep(.11,.95,sampleRoad.b)*(1.-sampleRoad.r);
  shoulder*=detailRoad*landBand(.009,footprintKm);
  vec3 edgeGrass=mix(vec3(.052,.081,.022),vec3(.171,.141,.067),.5*textureFine+.5*fine);
  c=mix(c,edgeGrass,shoulder*.85);
  roadProfile=.00027*sampleRoad.r-.00028*shoulder;
  mappedLine=max(mappedLine,shoulder*.64);
  float nearEdge=1.-smoothstep(.00045,.0024,footprintKm);
  float coverage=mix(sampleRoad.r,smoothstep(.13,.87,sampleRoad.r),.77*nearEdge);
  // Georeferenced phase in metres: the fractional origin was reduced on the
  // CPU before the GPU's f32. Subdecimetre aggregate does not swim as a bird turns.
  // This is illustrative material, not surveyed 2014 pavement or damage.
  closeRoad=(1.-smoothstep(19.,42.,eyeAGL))*(1.-smoothstep(.034,.135,dist))*detailRoad;
  if(closeRoad>.002&&sampleRoad.r>.012){
   vec2 rel=world(vec2(v.x,-v.z))*scaleUV*vec2(1032114.182,1001880.);
   vec2 m=roadPhase+rel;
   // The grain atlas already has mipmaps: detail vanishes as its footprint
   // becomes subpixel, rather than generating glitter along the road.
   float metresPerPixel=max(.03125,footprintKm*1000.);
   float lod=log2(metresPerPixel);
   float broad=textureLod(grainMap,(m*.25+.5)/512.,max(0.,lod-2.)).r;
   float pebble=textureLod(grainMap,(m*32.+.5)/512.,max(0.,lod+5.)).r;
   float middle=textureLod(grainMap,(m*2.+.5)/512.,max(0.,lod+1.)).r;
   // Do not paint metre-wide grey bruises over dry asphalt. A restrained
   // stone/binder mix reads at its own scale; subpixel aggregate mips to its mean.
   roughness=.18*broad+.40*middle+.42*pebble;
   aggregate=clamp((pebble-.50)*1.6,-.6,.6)*(.68+.32*middle);
   float edge=4.*sampleRoad.r*(1.-sampleRoad.r);
   float boundary=sampleRoad.r+(middle-.5)*.36+(pebble-.5)*.16;
   // Quantisation and survey uncertainty do not define a 1m-wide fuzzy strip.
   // Keep the centre/nominal width fixed; subpixel shoulder remains filtered.
   float pixelAA=clamp(metresPerPixel*.85,.035,.19);
   coverage=mix(coverage,smoothstep(.5-pixelAA,.5+pixelAA,boundary),closeRoad);
   verge=edge*closeRoad*(.58+.38*middle);
   visualWet=weatherAir.w*weatherAir.y*(.38+.62*(1.-smoothstep(.27,.73,broad)));
  }
  road=mix(road,localMap*coverage,detailRoad);
  roadProfile*=detailRoad*(1.-water);
  major=mix(major,smoothstep(.31,.66,sampleRoad.g/max(.009,sampleRoad.r)),detailRoad);
 }
 float stream=localMap*smoothstep(.525,.83,marks.a);
 vec3 roadTone=mix(vec3(.298,.245,.176),vec3(.144,.139,.128),major)*(.84+.24*fine);
 roadTone*=1.+closeRoad*(roughness-.5)*mix(.61,.33,major);
 roadTone+=closeRoad*aggregate*mix(vec3(.093,.078,.052),vec3(.058,.057,.054),major);
 roadTone=mix(roadTone,mix(vec3(.158,.131,.087),vec3(.095,.140,.065),roughness)*(.81+.43*roughness),verge*.89);
 roadTone*=1.-visualWet*.22*closeRoad;
 c=mix(c,mix(mix(vec3(.245,.215,.165),vec3(.122,.127,.126),smoothstep(.61,.83,marks.b))*(.72+.31*fine),roadTone,detailRoad),road*(1.-water)*mix(.91,.97,detailRoad));
 c=mix(c,vec3(.028,.051,.043),stream*(1.-water));
 mappedLine=max(mappedLine,max(road*detailRoad,stream*.64));
 }else if(town>.0){
  float courtyard=texture2D(materials,p*.42).g;
  vec3 roofs=mix(vec3(.113,.091,.068),vec3(.306,.205,.131),smoothstep(.27,.71,courtyard));
  c=mix(c,roofs*(.62+.76*fine),town*.80);
 }
 // Fibrous dark hollows alternate with raised, warmer tussocks. A wet
 // terrestrial class is not permission to replace the patch with a lake.
 float mireWeight=max(observedBog,wet*.76)*(1.-water);
 if(mireWeight>.001){
  float runs=texture2D(materials,mat2(.046,-.118,.064,.19)*p+.008*bend).g;
  float hummock=smoothstep(.19,.72,.36*runs+.24*grove+.40*textureFine+.14*(fine-.5));
  vec3 mire=mix(vec3(.024,.037,.018),vec3(.205,.136,.043),hummock);
  mire*=.72+.25*coarse+.24*textureFine+.22*roughTree;
  c=mix(c,mire,mireWeight);
 }
 if(measuredLand>.001){
  float nonforest=1.-forest;
  float mixLand=mix(.76,.962,nonforest)*(1.-mappedLine)*(1.-water);
  // Suppress pale, flat source rooftops under 3-D buildings. Hedges,
  // drainage and field structure survive even when the parcel ID is absent.
  float pale=smoothstep(.27,.53,signature.g)*town;
  mixLand*=1.-.78*pale;
  signature*=1.+forest*(roughTree-.40)*.53*landBand(.025,footprintKm);
  c=mix(c,signature,measuredLand*mixLand);
 }
 if(mireWeight>.01){
  float reeds=texture2D(materials,p*vec2(.85,1.24)+.0017*bend).g;
  float tawny=smoothstep(.36,.64,.64*textureFine+.36*reeds);
  c*=mix(vec3(1.),mix(vec3(.66,.68,.47),vec3(1.32,1.061,.695),tawny),mireWeight*landBand(.022,footprintKm));
  c*=1.+.87*(reeds-.46)*mireWeight*landBand(.009,footprintKm);
  // A slant ray crosses more upright blades. Use the existing waveband and
  // native optical response, not another texture, shadow pass or painted background.
  if(observedBog>.001&&dist<.44&&eyeAGL<160.){
   float mass=smoothstep(.23,.73,reeds),optical=.18+.68*mass;
   float intercept=optical/(optical+max(.13,-d.y)*.67);
   float weight=observedBog*(1.-water)*(1.-mappedLine)*(1.-smoothstep(.18,.44,dist))*(1.-smoothstep(84.,160.,eyeAGL));
   vec3 live=mix(vec3(.075,.111,.042),vec3(.149,.160,.060),tawny);
   float gain=clamp(.60+2.87*dot(signature,vec3(.23,.69,.08))+.70*signal,.54,1.37);
   live*=mix(1.,gain,measuredLand)*(.76+.44*textureFine);
   c=mix(c,live,weight*intercept*(.74+.21*mass));
  }
 }
 // Directional lying straw, porous plumes, darker hollow or root patch. The
 // measured overhead base remains visible; only oblique public grass views
 // acquire a stronger leaf response. No new site imagery, sampler, draw or flower.
 ${landForms.includes('swardFiber')&&studyHabitatGLSL.includes('observedSward')?`
 float sw=observedSward*(1.-water)*(1.-mappedLine)*(1.-forest);
 sw*= (1.-smoothstep(.14,.45,dist))*(1.-smoothstep(65.,160.,eyeAGL));
 if(sw>.002){
  vec2 rel=world(vec2(v.x,-v.z))*scaleUV*vec2(1120000.,1000000.);
  vec2 m=swardPhase.xy+rel;
  float mass=texture2D(grainMap,swardMassUV(m)).r;
  // Distinct scales: actual land colour in metres, drooping meadow clumps in
  // decimetres, a public-domain photographic relief of individual straw at 2 m.
  vec2 drift=texture2D(grainMap,mat2(1.,2.,-1.,3.)*m/2048.).rg-.5;
  float foot=footprintKm*1000., nap=smoothstep(.06,.80,1.+d.y);
  vec2 st=m*.25+.038*drift;
  // The 256-pixel relief repeats twice inside the existing 512-pixel atlas.
  // Two rotated lengths suppress repeating tufts. The first has its actual
  // 2 m footprint; the second represents grass lying together, not giant leaves.
  float bed=0.,clumps=0.;
  if(swardReady>.5){
   bed=texture2D(grainMap,st).b-.5;
   vec2 sweep=mat2(84.,190.,-141.,117.)*(m/2048.)+.082*drift;
   clumps=texture2D(grainMap,sweep).b-.5;
  }
  vec3 fiber=swardFiber(c,mass,.50+.48*clumps);
  // The broader band owns the full grass-covered surface and never stops at
  // the blade draw radius. Grazing views intercept more visible vegetation.
  c=mix(c,fiber,sw*(.72+.22*nap));
  c*=1.+sw*((1.19*bed*(1.-smoothstep(.20,.80,foot))+.87*clumps)+.13*(mass-.5));

 }`:''}
 c*=mix(fineSoil(p,footprintKm,wet),1.,${landForms.includes('swardFiber')&&studyHabitatGLSL.includes('observedSward')?'sw':'0.'})*(1.-.057*mireWeight);
 // 用高程邻域估计洼地和山脊，斜光及低雾共用。
 // 高程缩略层约覆盖两公里，避免每个像素重复读取四个邻点。
 base=texture2D(relief,uv0).r;
 float nearH=textureLod(relief,uv0,2.6).r;
 hollow=smoothstep(.005,.052,nearH-base);
 ridge=smoothstep(.004,.059,base-nearH);
 // 从连续高程场恢复坡向，近处避免三角网格硬折面。
 vec3 reliefPoint=vec3(v.x,mix(base*510.,publicEncoding.x+measured.r*publicEncoding.y,measuredWeight)*.001,v.z);
 // Filter crown-scale relief as it becomes smaller than a screen pixel.
 float leafNoise=noise(p*153.+bend*2.);
 float canopyBump=(.0016*(leafNoise-.5)+.004*(fine-.5))*(1.-smoothstep(.004,.028,footprintKm));
 reliefPoint.y=mix(reliefPoint.y,valley.x*.001+canopyBump*(1.-water),valley.y);
 // Relief normals include the visual cut/fill of the verge and a subtle
 // crown response. Metre-scale relief never edits the flight height sampler.
 reliefPoint.y+=(1.-valley.y)*roadProfile+(1.-water)*forest*landBand(.020,footprintKm)*
                (.00075*(roughTree-.4)+measuredLand*.0011*signal);
 vec3 faceNormal=cross(dFdx(reliefPoint),dFdy(reliefPoint));
 // A subpixel far triangle can have coincident height derivatives at a viewport edge.
 // Zero area carries no slope; use local up before blending the surveyed normal.
 vec3 normal=normalize(any(notEqual(faceNormal,vec3(0.)))?faceNormal:vec3(0.,1.,0.));
 if(normal.y<0.)normal=-normal;
 if(measuredSlope.z>.001){
  vec3 nm=normalize(vec3(measuredSlope.x,measuredSlope.z,measuredSlope.y));
  normal=normalize(mix(normal,nm,(1.-valley.y)*measuredWeight*measuredSlope.z*(1.-smoothstep(.43,1.1,dist))));
 }

 // Never remove diffuse skylight when a bank intercepts the direct beam.
 float skyShadow=cloudLoss(p,reliefPoint.y,sun);
 float moonShadow=lunarPower>.002?cloudLoss(p,reliefPoint.y,lunarDir):0.;
 skyShadow=mix(skyShadow,smoothstep(.06,.91,skyShadow),valley.y);
 shade=1.-(.54+.18*valley.y)*skyShadow;
 vec3 directional=mix(vec3(1.57,.746,.263),vec3(1.08,1.025,.94),smoothstep(.01,.36,sun.y));
 light=mix(light,directional,daylight*.67);
 light+=vec3(.122,.278,.604)*lunarPower*(1.-.82*moonShadow)*(.23+.74*max(0.,dot(normal,lunarDir)));
 light+=skyShadow*daylight*vec3(.014,.035,.096);
 float diffuse=clamp(dot(normal,sun)-sun.y,-.16,.16);
 diffuse*=mix(.22,1.,max(daylight,twilight))*(1.-smoothstep(6.,23.,dist));
 c*=(1.+.25*ridge-.32*hollow)*(1.-.17*weatherAir.y*weatherAir.w);
 c+=vec3(.075,.034,.011)*ridge*twilight*shade;
 // Filtered parallax-free micro-relief in ground coordinates. Compare the
 // sunward neighbourhood, rather than projecting a fixed dark edge.
 float closeDetail=1.-smoothstep(.003,.017,footprintKm);
 float bevel=texture2D(materials,p*.815).g-texture2D(materials,(p+litSide*.008)*.815).g;
 float edgeOcclusion=0.;
 if(sourceDir.y>.01&&dist<5.5){
  vec2 reach=litSide*scaleUV*(.016/max(.139,sourceDir.y));
  vec2 fringeUV=warped+reach*.41;
  float fringe=textureLod(biomes,fringeUV,0.).r;
  float crown=textureLod(biomes,warped+reach,0.).r;
  if(blend>.0){
   vec2 q=reach*detailBounds.zw;
   fringe=mix(fringe,textureLod(detailMap,localUV+q*.41,0.).r,blend);
   crown=mix(crown,textureLod(detailMap,localUV+q,0.).r,blend);
  }
  if(localMap>.0){
   vec2 q=reach*vec2(18./.235,9./.13);
   fringe=mix(fringe,textureLod(landmarks,lu+q*.41,0.).r,localMap);
   crown=mix(crown,textureLod(landmarks,lu+q,.35).r,localMap);
  }
  float spread=max(fringe*.83,crown*.71)*(.80+.36*roughTree);
  edgeOcclusion=spread*(1.-forest)*(1.-smoothstep(2.6,5.5,dist));
 }
 // Keep surveyed colours legible: do not multiply by the broad procedural
 // lighting noise twice. Both materials use the same sun, sky and cloud.
 float reliefLight=clamp(1.+bevel*closeDetail*(.33+.64*forest),.62,1.33);
 float albedoVariation=mix(.71+.39*coarse+.20*fine,1.,measuredLand*.89);
 c*=albedoVariation*shade*light*(1.+diffuse*1.86)*reliefLight;
 c*=1.-.62*edgeOcclusion*max(daylight,lunarPower)*(.62+.38*shade);
 // Wet gravel/asphalt is rougher than open water: restrained broad skylight
 // at grazing incidence, with no synthetic lane markings or fake puddles.
 if(visualWet*closeRoad*road>.004){
  vec3 refl=reflect(d,normal);float grazing=pow(1.-clamp(dot(-d,normal),0.,1.),3.);
  float film=visualWet*closeRoad*road*(1.-water);
  c+=skyBase(refl)*film*(.006+.12*grazing)*(.70+.30*roughness);
 }
 // 城市灯群只出现在建成区，远处按像素足迹衰减。
 vec2 streets=uv0*vec2(21600.,18000.);
 vec2 footprint=fwidth(streets);
 if(town>0.&&localMap<.999){
 // 街巷与三维建筑共用地块坐标，细线在远处渐隐。
 vec2 stripe=abs(fract(streets*.5+.5)-.5);
 float lane=1.-smoothstep(.012,.044+min(.06,length(footprint)*.23),min(stripe.x,stripe.y));
 float road=lane*(1.-smoothstep(.18,.73,length(footprint)))*(1.-.93*measuredLand);
 float district=rnd(floor(streets/6.));
 c*=1.-town*(1.-localMap)*(road*.48+.24*(1.-district));
 // At full daylight the night term contributes exactly zero.
 if(daylight<1.){
 float lamps=smoothstep(.74,.91,textureLod(grainMap,(p*44.+.5)/512.,0.).r)*grain+.058*(1.-grain);
 lamps+=.23*smoothstep(.42,.78,textureLod(grainMap,(p*6.+.5)/512.,log2(max(1.,footprintKm*6.))).r);
 // 居住区内的光点按像素足迹展宽。远处只保留微光。
 vec2 lampCell=floor(streets);
 vec2 centre=vec2(.095,.28+.4*rnd(lampCell));
 vec2 delta=fract(streets)-centre;
 float area=clamp(dot(footprint,footprint)*.09,.003,.18);
 float core=exp(-dot(delta,delta)/area)*min(1.,.024/area);
 // 单像素覆盖整条街区时切换到平均亮度，避免窗口随镜头跳闪。
 float windows=mix(core*step(.51,rnd(lampCell+19.)),.032,smoothstep(.025,.089,footprintKm));
 c+=vec3(1.,.45,.13)*(lamps*.18+windows*.83+road*(.046+.14*district))*town*(1.-daylight);
 }
 }
 if(valley.y>0.){
  // World-anchored stands, talus and stratified limestone. Height and
  // exposure break up the tree line; the narrow pebble shelf follows bends.
  float crowns=texture2D(materials,p*.21+shore*.022).g;
  float foliage=.28*coarse+.24*noise(p*5.1)+.16*fine+.14*leafNoise+.18*crowns;
  float meadow=smoothstep(.47,.75,.64*foliage+.36*noise(p*2.3)+.09*normal.y-.09);
  vec3 woods=mix(vec3(.009,.046,.029),vec3(.075,.146,.037),smoothstep(.19,.72,foliage));
  woods=mix(woods,vec3(.214,.277,.061),meadow*.85);
  float exposure=1.-normal.y+.28*(coarse-.5)+.15*(fine-.5)+.25*smoothstep(790.,1480.,valley.x);
  float crag=smoothstep(.29,.64,exposure+.13*(leafNoise-.5));
  float beds=valley.x*.34+dot(p,vec2(12.,-8.))+fine*2.;
  float banding=cos(beds)*(1.-smoothstep(.4,3.,fwidth(beds)));
  vec3 stone=mix(vec3(.065,.07,.066),vec3(.29,.272,.22),foliage+.14*banding);
  vec3 terrain=mix(woods,stone,crag);
  float gravel=1.-smoothstep(.001,.009+.024*coarse,shoreDistance);
  terrain=mix(terrain,stone*vec3(1.24,1.14,.91),gravel);
  float facing=max(0.,dot(normal,sun));
  float sunlit=(1.-.91*skyShadow)*(1.-.95*ridgeShade);
  float openSky=skyOpening*(.5+.5*normal.y);
  vec3 direct=directional*vec3(1.12,1.035,.91)*daylight*facing*sunlit;
  vec3 ambient=vec3(.204,.292,.46)*daylight*openSky+light*.085;
  // Warm reflected light on opposing walls, cool fill on the sheltered side.
  ambient+=vec3(.115,.086,.036)*daylight*(1.-openSky)*(1.-skyShadow);
  float tips=noise(p*278.);
  float crownLight=clamp(.34+.46*crowns+.54*leafNoise+.32*tips,.42,1.52);
  vec3 rockySlope=terrain*(ambient+direct*1.84)*mix(crownLight,1.,crag)*reliefLight;
  c=mix(c,rockySlope,valley.y);
  shade*=1.-.9*ridgeShade*valley.y;
  base=mix(base,valley.x/510.,valley.y);
 }
 }
 // 湖岸浅滩、纵向碎光和云的倒影只用于画面。
 float waveLod=clamp(log2(max(1.,footprintKm*90.)),0.,5.);
 if(layers.g>.17||wet>.001||water>.001){
  vec2 ripple=vec2(textureLod(grainMap,(p*vec2(52.,113.)+wind*3.)/512.,waveLod).r,textureLod(grainMap,(p*vec2(89.,37.)-wind*2.)/512.,waveLod).r)-.5;
  vec2 slopes=vec2(.015*bend.x+.032*ripple.x,.016*bend.y+.035*ripple.y);
  if(bankWeight>.01&&mappedWet>.01&&dist<.40){
   // Water capillaries are metres, not the regional 10–20 m noise wavelength.
   // Water orientation is earth-fixed, with a filtered footprint at distance.
   vec2 metres=(uv0-publicRect.xy)/scaleUV*1000.;
   // An older cached weather module still renders the established water path.
   if(${typeof riverWaveState==='function'?'weatherAir.w>.5':'false'}){
    // Fixed east/north coordinates: a moving eye or a turn must not turn the river.
    vec2 axis=vec2(.92387953,.38268343),crossAxis=vec2(-axis.y,axis.x);
    // A filtered metre-scale phase envelope breaks endless, parallel crests.
    // Evaluate a packet on the existing noise atlas; no extra map or draw pass.
    float packet=textureLod(grainMap,(metres*.39+.5)/512.,max(0.,log2(max(.001,footprintKm*390.)))).r;
    vec2 phase=vec2(dot(metres,axis)*4.35,dot(metres,crossAxis)*6.90)+ripple*4.+(packet-.5)*vec2(5.6,-4.2);
    vec2 keep=1.-smoothstep(vec2(.65),vec2(2.90),fwidth(phase));
    vec2 s=(cos(phase)*riverWaves.xz+sin(phase)*riverWaves.yw)*keep*(.42+.91*packet);
    slopes+=bankWeight*mappedWet*(1.-smoothstep(.20,.40,dist))*(s.x*axis+s.y*crossAxis);
   }else{
   vec2 flow=normalize(vec2(.7,.3)+.18*wind);
   vec2 axes=vec2(dot(metres,flow),dot(metres,vec2(-flow.y,flow.x)));
   vec2 phase=vec2(dot(axes,vec2(4.2,1.1)),dot(axes,vec2(1.4,-6.8)))+wind*7.;
   vec2 signal=cos(phase)*(1.-smoothstep(vec2(.65),vec2(2.9),fwidth(phase)));
   vec2 tangent=.042*signal.x*vec2(.967,.253)+.026*signal.y*vec2(.202,-.979);
   slopes+=bankWeight*mappedWet*(1.-smoothstep(.20,.40,dist))*(flow*tangent.x+vec2(-flow.y,flow.x)*tangent.y);
   }
  }
  slopes*=mix(1.,.47+.115*weatherSight.w+min(.38,weatherAir.z*.09),weatherAir.w);
  // Keep the water texture's east/north slopes fixed in the world as the
  // player turns, then express its normal in the camera's horizontal axes.
  vec3 n=normalize(vec3(dot(slopes,vec2(heading.y,-heading.x)),1.,-dot(slopes,heading)));
  vec3 refl=reflect(d,n);
  float m=1.-clamp(-dot(d,n),0.,1.),m2=m*m;
  float fresnel=.0204+.9796*m2*m2*m; // 空气到淡水 n≈1.333；没有固定蓝色自发光
  vec2 reflectedPoint=p+world(vec2(refl.x,-refl.z))*((cloudLevel()-base*.51)/(.074+max(.001,refl.y)))+wind;
  float band=cloudDeck(opticalCover(reflectedPoint));
  vec3 reflection=skyBase(refl);
  // 湖面像素跨越细云边，倒影只读预滤波主云层，不再跑一次天空着色器。
  vec3 cloud=mix(vec3(.029,.042,.064),vec3(.242,.347,.487),daylight);
  float occult=band*smoothstep(.008,.075,refl.y);
  reflection=mix(reflection,cloud,occult*.88)+airglow(refl);
  if(lunarPower>.001){
   float radius=length(lunarDir-refl);
   vec3 m=normalize(lunarDir-d);
   float specular=pow(max(.0,dot(m,n)),1250.);
   reflection+=vec3(.42,.69,1.12)*lunarPower*(1.-occult*.89)*(1.24*exp(-radius*12.)+7.*specular);
  }
  // 沿反射方向查近岸林带，脚下浅水保留岸边的暗色。
  float shallows=1.-smoothstep(.44,.94,layers.g);
  if(blend>.01&&dist<3.){
   vec2 bankUV=localUV+world(vec2(refl.x,-refl.z))*scaleUV*detailBounds.zw*(.019/max(.055,refl.y));
   vec2 bankCover=textureLod(detailMap,bankUV,1.).rg;
   float trees=bankCover.r*(1.-bankCover.g)*blend*(1.-smoothstep(1.8,3.,dist));
   reflection=mix(reflection,vec3(.026,.067,.052)*light,.78*trees);
   shallows=max(shallows,1.-textureLod(detailMap,localUV,1.6).g);
  }
  if(bankWeight>.01&&mappedWet>.01&&dist<.9){
   // Directional, approximate low-bank return. Search the real bank *in the
   // reflected direction*; only a classified woodland can obscure the sky.
   vec2 flatDir=world(vec2(refl.x,-refl.z));
   float hy=max(.001,length(flatDir)),rise=refl.y/hy,bankCover=0.;
   vec2 rayUV=flatDir/hy*scaleUV*.001;
   for(int si=0;si<3;si++){
    float metres=10.+18.*float(si*si),heightAt=metres*rise;
    if(heightAt>=26.)break;
    vec2 probe=uv0+metres*rayUV;float certainty;
    vec2 groundData=surveyAt(probe,certainty);
    float drySide=1.-smoothstep(.30,.57,groundData.g);
    if(certainty<.85||drySide<.02)continue;
    vec2 cc=(probe-detailBounds.xy)*detailBounds.zw;
    float trees=textureLod(biomes,probe,0.).r;
    if(all(greaterThanEqual(cc,vec2(0.)))&&all(lessThan(cc,vec2(1.))))trees=mix(trees,textureLod(detailMap,cc,0.).r,blend);
    vec2 px=studyPx(probe);
    if(studyBlend>.5&&all(greaterThanEqual(px,vec2(0.)))&&all(lessThan(px,vec2(1656.,852.)))){
     float code=texelFetch(studyCover,ivec2(px),0).r;
     trees=mix(trees,float(abs(code*255.-10.)<.5),studyBlend);
    }
    bankCover=max(bankCover,trees*certainty*drySide*(1.-smoothstep(10.,24.,heightAt)));
   }
   vec3 bankLight=light*mix(vec3(.025,.050,.045),vec3(.070,.10,.061),.5+.5*coarse);
   reflection=mix(reflection,bankLight,.74*bankCover*(1.-smoothstep(.46,.9,dist)));
  }
  shallows=mix(shallows,1.-smoothstep(0.,15.,shoreM),bankWeight);
  vec3 lake=mix(vec3(.006,.021,.034),vec3(.024,.084,.072),shallows);
  lake=mix(lake*light*shade,reflection,fresnel);
  if(valley.y>0.){
   // Test the rippled reflection ray against successive slopes. Enclosed
   // bends reflect the opposite wall rather than uninterrupted blue sky.
   float occlusion=0.;
   vec2 rayStep=world(vec2(refl.x,-refl.z))*scaleUV;
   for(int i=1;i<=5;i++){
    float reach=.158*float(i*i);
    float rise=ravine(uv0+rayStep*reach).x*.001-.065-refl.y*reach;
    occlusion=max(occlusion,smoothstep(-.013,.014+.037*reach,rise));
   }
   vec3 reflected=mix(reflection,vec3(.035,.083,.079)*light,occlusion*.88);
   vec3 channel=mix(vec3(.006,.092,.122),vec3(.066,.25,.192),smoothstep(-.096,.0,shoreDistance));
   float sheen=clamp(fresnel+.065+.032*ripple.x,0.,1.);
   vec3 river=mix(channel*light*(.2+.8*shade),reflected,sheen);
   lake=mix(lake,river,valley.y);
  }
  // The elongated glitter path is the distribution of reflected microfacets,
  // not an emissive strip painted onto the map. The same geographical sun
  // and cloud cover gate the reflection; it disappears at night.
  if(cloudSun.z>0.){
  vec3 halfDir=normalize(sun-d+vec3(0.,.0001,0.));
  // 48 = ocean/unclassified; 56 = ocean corroborated by WorldCover 80;
  // 64 = inland water/known land. Cross-fade at the eroded reference coastline.
  float marine=weatherAir.w*smoothstep(45.8,47.8,mask*255.)*(1.-smoothstep(56.3,63.8,mask*255.))*smoothstep(.973,.999,originalWater);
  // When a pixel still resolves wavelets, keep the existing moving broken reflection.
  // Blend to the statistical distribution as its ground footprint covers many facets.
  float unresolved=smoothstep(.8,4.2,1000.*footprintKm),direct=0.;
  vec3 solarReturn=vec3(0.);
  if(marine<1.||unresolved<1.){
  vec2 facet=(halfDir.xz/max(.03,halfDir.y))-n.xz;
  float rough=(.075+.033*coarse)*mix(1.,.67+.065*weatherSight.w,weatherAir.w),rough2=rough*rough;
  float distribution=rough2/(rough2+dot(facet,facet));
  float normalView=max(.035,-dot(d,n)),normalSun=max(.01,sun.y);
  float narrow=.36+.64*mix(.5,smoothstep(-.24,.31,ripple.x-ripple.y),grain);
  vec3 sunlight=mix(vec3(1.,.53,.21),vec3(1.,.94,.83),smoothstep(.015,.37,sun.y));
  direct=min(1.15,distribution*distribution*fresnel*1.8/(normalView+normalSun))*narrow;
  solarReturn+=sunlight*direct*(1.-marine);
  }
  if(marine>0.){
   float farGlint=0.;
   if(unresolved>0.&&halfDir.y>.10){
   // Required reflecting facet in earth-fixed axes; do not turn wind with the camera.
   vec2 slope=world(vec2(halfDir.x,-halfDir.z))/halfDir.y-slopes;
   vec2 axis=marineSlope.xy,zc=vec2(dot(slope,axis),dot(slope,vec2(-axis.y,axis.x)));
   float e=.5*dot(zc*zc,1./marineSlope.zw);
   if(e<19.){
    float hy2=halfDir.y*halfDir.y;
    float pdf=.15915494*inversesqrt(marineSlope.z*marineSlope.w)*exp(-e);
    float v=max(.002,-d.y),l=max(.002,sun.y),k=.48*sqrt(marineSlope.z+marineSlope.w);
    float voh=clamp(dot(-d,halfDir),0.,1.),f0=1.-voh;
    float fres=.0204+.9796*f0*f0*f0*f0*f0;
    float radiance=fres*pdf*l/max(.0001,4.*hy2*hy2*(v+(1.-v)*k)*(l+(1.-l)*k));
    // Shared exposure shoulder of unbounded glint, no change to the horizon or camera.
    farGlint=.74*radiance/(1.+1.08*radiance);
   }
   }
   direct=mix(direct,farGlint,unresolved);
   solarReturn+=marine*marineBeam*direct;
  }
  // Use the lighting branch's one earth-fixed incident cloud field on both
  // freshwater and ocean; the reflected observer ray never shadows a water point.
  if(any(greaterThan(solarReturn,vec3(.00001))))
   lake+=solarReturn*(cloudSun.z*(1.-.93*cloudLoss(p,base*.51,sun))*(1.-valley.y*ridgeShade));
  }
  float bank=(1.-valley.y)*(1.-smoothstep(.018,.19,abs(coast-.39)));
  vec3 reeds=mix(vec3(.06,.054,.029),vec3(.24,.196,.09),textureFine)*light;
  c=mix(c,reeds,bank*(.38+.48*fine));
  lake+=vec3(.028,.035,.029)*bank*(.24+fine)*shade;
  c=mix(c,lake,water);
  // 积水与草甸交错，避免把一整格湿地画成水塘。
  float pools=smoothstep(.35,.75,.48*textureFine+.36*grove+.16*coarse);
  c=mix(c,mix(reeds,lake,.12+.7*pools),wet*.83*(1.-observedBog));


 }
 c=mix(vec3(.027,.045,.064)*(.45+daylight),c,smoothstep(.01,.19,mask));
 float groundSun=shade;
 // Shared, periodically rebuilt footprint from the actual local roof and wall triangles.
 if(siteCastPower>.002&&localMap>.0&&dist<1.20){
  vec2 shadowUV=(uv0-siteCastRect.xy)*siteCastRect.zw+.5;
  float edge=min(min(shadowUV.x,shadowUV.y),min(1.-shadowUV.x,1.-shadowUV.y));
  if(edge>.0){float loss=siteCastPower*texture2D(siteCast,shadowUV).r*smoothstep(0.,.10,edge);c*=1.-loss;groundSun*=1.-smoothstep(.04,.42,loss);}
 }
 // 局部遮蔽贴合树根、墙脚。固定地面网格避免随镜头滑动。
 if(lowPass>0.&&dist<1.2){
  vec2 contactUV=(uv0-contactOrigin)*vec2(1120.,1000.)/2.56+.5;
  float occlusion=textureLod(contact,contactUV,0.).r;
  vec2 reach=world(vec2(sun.x,-sun.z))*.0055/max(.105,sun.y);
  float canopyCast=max(textureLod(contact,contactUV+reach,0.).r,textureLod(contact,contactUV+.52*reach,0.).r);
  float loss=max(.57*occlusion,.70*canopyCast*cloudSun.z*groundSun);
  c*=1.-lowPass*loss*(1.-water)*(1.-smoothstep(.8,1.2,dist));
 }
 if(woodSunGain>.01&&dist<.14&&forest>.1&&water<.75){
  vec2 woodUV=(uv0-woodSunRect.xy)*woodSunRect.zw+.5; float border=min(min(woodUV.x,1.-woodUV.x),min(woodUV.y,1.-woodUV.y));
  if(border>.0){float occ=texture2D(siteCast,woodUV).r*woodSunGain*(1.-water)*smoothstep(.1,.7,forest)*smoothstep(0.,.16,border)*clamp(groundSun,0.,1.); c*=mix(vec3(1.),vec3(.59,.66,.71),occ);groundSun*=1.-occ;}
 }
 c*=directBirdTransmission(v,dist,water,groundSun);
 // Apply one transmission along the path, not five independent full-screen
 // washes. The loose weather field is illustrative: no claim of 2014 weather.
 float moisture=clamp(.15+.7*hollow+.45*water+.35*wet,0.,1.);
 float cloudBand=texture2D(materials,(p+wind*.38)*vec2(.012,.048)).b;
 float mistPocket=smoothstep(.40,.73,cloudBand)*(.22+.78*moisture)*(1.-ridge);
 float depth=max(0.,dist-.060);
 float aerosol=airDepth(depth,.023+.006*coarse);
 // The finite lower layer matters while looking across a damp valley, not
 // straight down from altitude. It is invisible at the near plane.
 float belowLayer=exp(-max(0.,(eye*.001+v.y*.5)-.23)*3.8);
 float pocket=min(depth,12.)*mistPocket*belowLayer*(.009+.055*dawn);
 vec3 lowAir=horizon(d)+airglow(d);
 float lunarGlow=pow(max(0.,dot(d,lunarDir)),16.)*lunarPower;
 lowAir+=vec3(.037,.089,.164)*lunarGlow;
 float path=1.-exp(-min(17.,depth)*.085);
 c+=vec3(.065,.105,.186)*lunarGlow*path*(.13+.87*mistPocket);
 // A denser, cooler layer collects near the river. Integrate the
 // exponential height profile along the eye ray, not a screen-space ramp.
 float opticalDepth=aerosol+pocket;
 if(valley.y>0.){
  float start=max(0.,eye*.001-.065),end=max(0.,valley.x*.001-.065);
  float delta=(end-start)*3.6;
  float column=abs(delta)<.01?exp(-1.8*(start+end)):(exp(-3.6*start)-exp(-3.6*end))/delta;
  float warm=twilight+.6*(1.-smoothstep(.08,.56,sun.y))*daylight;
  float forward=pow(max(0.,dot(d,sun)),5.);
  vec3 haze=mix(vec3(.103,.239,.456),vec3(.40,.56,.76),smoothstep(4.,18.,depth));
  haze+=vec3(.34,.15,.043)*warm*(.65+.65*forward);
  haze+=vec3(.16,.17,.17)*forward;
  lowAir=mix(lowAir,haze,daylight*valley.y);
  float layer=.06*depth+.086*column*max(0.,depth-.4);
  opticalDepth=mix(opticalDepth,aerosol*.69+layer+pocket*.4,valley.y);
 }
 vec3 panorama=mix(lowAir,c,exp(-opticalDepth));
 // No second sky lookup before the far blend; downward rays reuse the horizon.
 if(dist>35.)panorama=mix(panorama,d.y<=0.?lowAir:skyBase(d)+airglow(d),smoothstep(35.,50.,dist));
 gl_FragColor=vec4(inCloudPass?cloudLight+cloudT*panorama:throughDeck(d,dist,panorama),1.);
 #include <colorspace_fragment>
}`
// 一个网格绘制七只远景雁。翼根和腕关节分段弯曲，不复制主鸟骨架。
function escortMesh(scene,un,detail){
 const strokes=Array.from({length:7},()=>({})),fades=new Float32Array(7)
 const vertices=[],ids=[],tones=[],slots=Array.from({length:7},()=>new T.Vector4())
 for(let i=0;i<slots.length;i++){
  function tri(a,b,c,t){
   vertices.push(...a,...b,...c);ids.push(i,i,i);tones.push(t,t,t)
  }
  for(const sign of [-1,1]){
   const wing=[[.06,0,-.18,.21],[.32,.05,-.23,.14],[.54,.045,-.21,.08],[.82,0,-.09,.03]]
   for(let k=1;k<wing.length;k++){
    const [x,y,z,w]=wing[k-1], [u,v,a,b]=wing[k]
    tri([sign*x,y,z],[sign*u,v,a],[sign*u,v,b],1.1-k*.21)
    tri([sign*x,y,z],[sign*u,v,b],[sign*x,y,w],1.1-k*.21)
   }
   for(let k=0;k<5;k++){
    const x=sign*(.72+.018*k),z=-.10+k*.03
    tri([x,0,z],[sign*(.91-.009*k*k),0,z+.067],[x,0,z+.067],.25)
   }
  }
  const rings=[[-.68,.065,.006],[-.59,.08,.056],[-.49,.055,.037],[-.28,.035,.051],[-.1,0,.118],[.13,0,.127],[.39,.025,.038],[.49,.043,.007]]
  function point(k,j){
   const [z,h,r]=rings[k],a=j*Math.PI/4
   return [Math.cos(a)*r,h+Math.sin(a)*r,z]
  }
  for(let k=1;k<rings.length;k++)for(let j=0;j<8;j++){
   const tone=(j<4?.94:.46)*(k===6?1.55:1)
   tri(point(k-1,j),point(k,j),point(k,j+1),tone)
   tri(point(k-1,j),point(k,j+1),point(k-1,j+1),tone)
  }
 }
 // Wild distant wing tips are approximations of the existing 62-joint flight clips.
 // A fitted first harmonic, in metres. No extra skin, draw, geometry or texture.
 const calibrated={value:false}
 const g=new T.BufferGeometry()
 g.setAttribute('position',new T.Float32BufferAttribute(vertices,3))
 g.setAttribute('slotId',new T.Float32BufferAttribute(ids,1))
 g.setAttribute('tone',new T.Float32BufferAttribute(tones,1))
 const angle={value:0},bank={value:0},worldFrame={value:false}
 const bodyEuler=new T.Euler(0,0,0,'YXZ'),orient=Array.from({length:7},()=>new T.Quaternion())
 const anchor=new T.Vector3(),screenPoint=new T.Vector3(),viewRotation=new T.Quaternion(),viewInverse=new T.Quaternion(),viewAngles=new T.Euler()
 const nearPoint=new T.Vector3()
 const mesh=new T.Mesh(g,new T.ShaderMaterial({
  side:T.DoubleSide,uniforms:{observerMist:un.observerMist,flockIrradiance:un.flockIrradiance,...(un.actorRidge?{actorRidge:un.actorRidge}:{}),nearFade:{value:fades},calibrated,slots:{value:slots},angle,bank,worldFrame,orient:{value:orient},anchor:{value:anchor},daylight:un.daylight,twilight:un.twilight},
  vertexShader:`
   attribute float slotId,tone;
   varying float mateFade; uniform float nearFade[7];
   ${un.actorRidge?'uniform float actorRidge[7]; varying float terrainBeam;':''}
   uniform vec4 slots[7];
   uniform float angle,bank;
   uniform bool worldFrame,calibrated;
   uniform vec4 orient[7];
   uniform vec3 anchor;
   varying float ink;
   void main(){
    mateFade=nearFade[int(slotId)];
    ${un.actorRidge?'terrainBeam=actorRidge[int(slotId)];':''}
    if(mateFade>=.99999){ink=0.;gl_Position=vec4(2.,2.,2.,1.);return;}
    vec4 s=slots[int(slotId)];
    vec3 v=position;
    float span=abs(v.x);
    v.y+=.28*v.z*smoothstep(.1,.28,span)+max(0.,span-.13)*s.w-.14*smoothstep(.4,.86,span)*(1.-s.w)-v.x*(worldFrame?0.:bank)*.38;
    // 下拍外展、上拍收腕，抬翼时翼尖向后掠。
    float wrist=smoothstep(.34,.87,span);
    v.x*=1.-(.17+.16*wrist)*s.w*s.w;
    if(calibrated)v.x*=mix(1.,.83,smoothstep(.12,.64,span));
    v.z+=wrist*(.047+.13*s.w);
    v.y-=.053*s.w;
    if(worldFrame){
     vec4 a=orient[int(slotId)];
     // Precomputed once per bird. Same Y-X-Z as the rig, no per-vertex trig.
     v+=2.*cross(a.xyz,cross(a.xyz,v)+a.w*v);
     v+=s.xyz+anchor;
    }else{
     v+=s.xyz;
     v.xz=mat2(cos(angle),-sin(angle),sin(angle),cos(angle))*v.xz;
     v.z-=4.65;
    }
    ink=tone*(.85+.22*s.w);
    gl_Position=projectionMatrix*viewMatrix*vec4(v,1.);
   }`,
  fragmentShader:`
   uniform vec4 observerMist;uniform float daylight,twilight,flockIrradiance;
   varying float ink,mateFade;
   ${un.actorRidge?'varying float terrainBeam;':''}
   void main(){
    if(mateFade>0.&&${companionDither}<mateFade)discard;
    vec3 color=ink*flockIrradiance*(vec3(.028,.039,.055)+twilight*.026+daylight*.18${un.actorRidge?'*mix(.36,1.,terrainBeam)':''});
    float path=observerMist.a/gl_FragCoord.w;
    gl_FragColor=vec4(mix(observerMist.rgb,color,exp(-path*path)),1.);
    #include <colorspace_fragment>
   }`
 }))
 mesh.frustumCulled=false
 scene.add(mesh)
 return (enabled,time,wind,turn,side,pilot,effort,wild,heading,pitch,look,roll,rangeScale,aspect,frameHeight,dt,chase,weather)=>{
  worldFrame.value=!!wild
  calibrated.value=!!wild&&weather?.source==='teaching-simulation'&&!!flockMotion.wildWingStroke
  mesh.visible=!!wild||enabled
  if(!wild){fades.fill(0);detail.hide()}
  if(!mesh.visible)return
  if(wild){
   // Same eye, focal length and hero camera anchor as FlightLayer.draw.
   // Rotate world offsets once into camera-heading space, not with the player.
   const f=Math.tan(.66/2)
   viewRotation.setFromEuler(viewAngles.set(pitch,-look,roll,'YXZ'));viewInverse.copy(viewRotation).invert()
   anchor.copy(chase.anchor)
   bank.value=wild.slots[0].bank;let visible=false
   for(const q of wild.slots){
    const i=q.id,attitude=heading-q.heading
    orient[i].setFromEuler(bodyEuler.set(q.pitchBody||0,attitude,-q.bank,'YXZ'))
    projectWorldOffset(screenPoint,q.east,q.up,q.north,chase)
    const x=screenPoint.x-anchor.x,z=screenPoint.z-anchor.z
    const stroke=flockMotion.wildWingStroke?.(q,time,weather,strokes[i])
    slots[i].set(x,q.up,z,stroke?.beat??escortSlot(i,time,wind,0,0).beat)
    nearPoint.copy(screenPoint)
    screenPoint.applyQuaternion(viewInverse)
    const depth=-screenPoint.z
    q.screenX=depth>.08?screenPoint.x/(depth*f*aspect):null
    q.screenY=depth>.08?screenPoint.y/(depth*f):null
    q.visible=depth>.08&&depth<90000&&Math.abs(q.screenX)<=1&&Math.abs(q.screenY)<=1
    q.screenRadius=q.visible?.91/(depth*f):0
    const diameter=depth>.08 ? .91*frameHeight/(depth*f) : 0
    const inView=depth>.08&&Math.abs(q.screenX)<1+.95/(depth*f*aspect)&&Math.abs(q.screenY)<1+.95/(depth*f)
    fades[i]=detail.draw(q,nearPoint,attitude,time,dt,diameter,inView,stroke)
    if(stroke&&fades[i]<.99999&&inView){
     const g=stroke.glideTime*(2*Math.PI/2.219)
     const flapping=0.084+0.404*stroke.wave-0.095*Math.cos(stroke.phase)
     const gliding=0.063+0.042*Math.sin(g)-0.029*Math.cos(g)
     // The proxy's -.149 m tip rest offset and .867 m bend arm invert the vertex deformation.
     slots[i].w=(flapping+(gliding-flapping)*stroke.glide+.149)/.867
    }
    visible ||= fades[i]<.99999&&depth>-.95&&depth<90000
   }
   mesh.visible=visible
   return
  }
  angle.value=side;bank.value=turn
  slots.forEach((slot,i)=>{
   const p=escortSlot(i,time,wind,turn,effort)
   // 掉队时两侧尾雁逐渐退到主鸟附近，归队后再并回队列。
   const gap=pilot?.gap??0,x=pilot?.x??0
   const wait=i>=5?T.MathUtils.smoothstep(gap,5,22):0
   slot.set(p.x-x*(1-.74*wait),p.y-.38*wait,p.z-gap*(1-.81*wait),p.beat)
  })
 }
}

export async function makeWorld(canvas,alpine=false,publicTeaching=false,startInFlock=false,cpu=null,mountainFlight=false){
 const valleyActive=publicTeaching&&startInFlock&&!alpine&&mountainFlight
 // 航图回退只需要地表分类；先取得真正要用的上下文，避免先下载整套三维地形。
 const layer=new FlightLayer(canvas,false)
 const loader=new T.TextureLoader()
 const surfaces=[alpine?'tatra':'relief','surface','woodland']
 // The public and local packs resolve the same original texels, not two image downloads.
 function loadSurface(s){
  const packed=globalThis.maps?.[s]
  if(typeof packed==='string'&&packed.startsWith('data:image/'))return loader.loadAsync(packed)
  const modern=new URL(s+'.webp',import.meta.url).href
  if(s==='woodland')return loader.loadAsync(modern)
  const png=new URL(s+'.png',import.meta.url).href
  // Native picture selection handles browsers without WebP; a half-updated cache/server may only have the PNG.
  return new Promise((resolve,reject)=>{
   const picture=document.createElement('picture'),source=document.createElement('source'),img=new Image()
   source.type='image/webp';source.srcset=modern;picture.append(source,img)
   img.crossOrigin='anonymous'
   img.onload=()=>{const tex=new T.Texture(img);tex.needsUpdate=true;resolve(tex)}
   img.onerror=()=>{if(img.currentSrc===modern){source.remove();img.src=png}else reject(new Error('Could not load '+s+' terrain texture'))}
   img.src=png
  })
 }
 // Load optional cartographic context *after* WebGL2 exists. Never stall
 // land or high-altitude play if a shoreline module is absent or late.
 let seaReady=null,disposed=false
 const sea=alpine?null:import('./passage-sea.js').then(m=>seaReady=m,()=>null)
 const wingStart=publicTeaching&&cpu?.wingmateIndices?import('./wingmates.js').then(mod=>[mod,cpu.wingmateIndices]):publicTeaching&&startInFlock?wingmatePacket():null
 const [,maps,regional]=await Promise.all([
  layer.load('white-fronted-goose',true,1,publicTeaching?cpu?.hero:null),
  Promise.all(surfaces.map(loadSurface)),
  alpine?null:(cpu?.regional??regionalCoverSource()),
 ]).catch(error=>{
  // 正在解码的鸟由 clear() 的世代标记回收，失败后仍可用原画布重试。
  layer.clear();layer.r.dispose();throw error
 })
 const [dem,materials,woodland]=maps
 // Both elevation PNGs encode height in red. Alpine slopes are on biomes.ba,
 // not on this texture. Keep native resolution and every elevation mip.
 dem.format=T.RedFormat
 const {width,height}=regional??dem.image
 materials.wrapS=materials.wrapT=T.RepeatWrapping
 materials.anisotropy=Math.min(4,layer.r.capabilities.getMaxAnisotropy())

 const raster=document.createElement('canvas')
 const ctx=raster.getContext('2d',{willReadFrequently:true})
 layer.camera.far=90000
 // Preserve alpine slopes in the original clamped RGBA image. Everywhere
 // else the only four-channel allocation is the actual GPU optical raster.
 const codes=regional?.codes??new Uint8Array(width*height)
 let pixels
 // The alpine wetness source is a constant value at every texel and mip;
 // the regional mask below remains the original full-resolution raster.
 let wet=alpine?new Uint8Array([64]):new Uint8Array(codes.length)
 // 一次写完四个独立权重。查表和输出共享同样的字节序，不假定机器为小端。
 const ink=new Uint8Array(256*4)
 ink[10*4]=ink[80*4+1]=ink[50*4+2]=ink[40*4+3]=255
 const palette=new Uint32Array(ink.buffer)
 let packed=null
 function alpineRaster(classify){
  raster.width=width;raster.height=height;ctx.drawImage(dem.image,0,0)
  const pixels=ctx.getImageData(0,0,width,height).data
  raster.width=raster.height=1
  // Packed B/A were unused by the alpine terrain/forest. Copy terrain class,
  // east and north differences before replacing red heights with forest weights.
  // Differences are in 11m source units; no texture, download or buffer added.
  for(let y=0,i=0;y<height;y++)for(let x=0;x<width;x++,i++){
   const j=i*4,v=pixels[j];if(classify)codes[i]=v<132?10:v<167?30:60
   pixels[j+2]=128+pixels[(x+1<width?i+1:i)*4]-pixels[(x>0?i-1:i)*4]
   pixels[j+3]=128+pixels[(y>0?i-width:i)*4]-pixels[(y+1<height?i+width:i)*4]
  }
  // Separate open valley floors and windswept scarps from forest. The
  // original height bins alone painted every low valley with identical trees.
  // This is a simulated vegetation mask, never a measured land-cover change.
  for(let i=0;i<codes.length;i++){
   const x=i%width,j=i*4,v=pixels[j]
   const steep=Math.abs(pixels[j+2]-128)+Math.abs(pixels[j+3]-128)
   if(classify&&codes[i]===10&&x>=4&&x<width-4&&i>=4*width&&i<codes.length-4*width){
    const above=pixels[j-16]+pixels[j+16]+pixels[j-16*width]+pixels[j+16*width]-4*v
    if((steep<=8&&above>8)||steep>=23)codes[i]=steep>=23?60:30
   }
   pixels[j]=codes[i]===10?255:0;pixels[j+1]=0
  }
  return new Uint8Array(pixels.buffer,pixels.byteOffset,pixels.length)
 }
 if(alpine)pixels=alpineRaster(true)
 else{
  pixels=new Uint8Array(width*height*4);packed=new Uint32Array(pixels.buffer)
  fillRegional(wet, packed)
 }
 function fillRegional(w, layers){
  for(let i=0;i<codes.length;i++){
   const k=codes[i]
   w[i]=k===90?255:k===0?0:64
   layers[i]=palette[k]
  }
 }
 // 湿地与无覆盖区域使用单通道过滤，原分类仍供航迹查表。
 const mask=new T.DataTexture(wet,alpine?1:width,alpine?1:height,T.RedFormat)
 mask.flipY=true;mask.generateMipmaps=true;mask.needsUpdate=true
 mask.magFilter=T.LinearFilter;mask.minFilter=T.LinearMipmapLinearFilter
 const biomes=new T.DataTexture(new Uint8Array(pixels.buffer),width,height)
 biomes.flipY=true;biomes.generateMipmaps=true;biomes.needsUpdate=true
 biomes.magFilter=T.LinearFilter;biomes.minFilter=T.LinearMipmapLinearFilter
 // Display colours only: codes remains the original classification for route
 // lookup and observation. No extra full-size raster/texture/physics buffers.
 // These two regional arrays are reproducible from the canonical class raster.
 // Keep them until *both actual GPU uploads* and the optional shoreline update;
 // if Three later needs a re-upload (including context restore), rebuild once.
 let uploaded=0,seaSettled=false
 function releaseCopies(){
  if(!alpine&&seaSettled&&uploaded===3){wet=null;pixels=null;packed=null;uploaded=0}
 }
 if(!alpine){
  function data(key){
   if(!wet){
    wet=new Uint8Array(codes.length);pixels=new Uint8Array(codes.length*4);packed=new Uint32Array(pixels.buffer)
    fillRegional(wet, packed)
    seaReady?.applySea(codes,wet,packed,palette[80],width,height,publicTeaching)
    // A single texture may be rebound independently. Do not retain its unused partner.
    queueMicrotask(()=>{if(seaSettled){wet=null;pixels=null;packed=null;uploaded=0}})
   }
   return key===1?wet:pixels
  }
  for(const [texture,key] of [[mask,1],[biomes,2]]){
   Object.defineProperty(texture.image,'data',{get:()=>data(key),enumerable:true,configurable:true})
   texture.onUpdate=()=>{uploaded|=key;releaseCopies()}
  }
 }
 if(alpine){
  // GPU context restoration reuses the decoded elevation and the original
  // class codes. Do not keep a second 1536² RGBA slope map on the CPU.
  Object.defineProperty(biomes.image,'data',{get:()=>pixels??=alpineRaster(false),enumerable:true,configurable:true})
  biomes.onUpdate=()=>{pixels=null}
 }
 const applySea=m=>{
  if(disposed)return
  if(m?.applySea(codes,wet,packed,palette[80],width,height,publicTeaching)){
   uploaded=0;mask.needsUpdate=true;biomes.needsUpdate=true
  }
  seaSettled=true;releaseCopies()
 }
 if(seaReady)applySea(seaReady)
 else sea?.then(applySea)

 // 固定大小的高程预览用于低空镜头避地。只取周边最高值，不更改定位。
 // Hand-flight and the fixed habitat/meadow cameras never need a full-map
 // descent envelope. Only the two published pixel grids have an exact small
 // native-source window; with a mixed cache or another grid, retain the
 // original full preview at load time rather than hitch on a camera switch.
 const nearby=localGround(T,canvas);
 const dw=dem.image.width,dh=dem.image.height
 const useWindow=typeof nearby.envelope==='function'&&((dw===3072&&dh===2560)||(dw===1536&&dh===1536))
 let cameraEnvelope
 if(useWindow){
  cameraEnvelope=(u,v)=>nearby.envelope(dem.image,u,v)
 }else{
  raster.width=1536;raster.height=1280
  ctx.drawImage(dem.image,0,0,1536,1280)
  const rgba=ctx.getImageData(0,0,1536,1280).data
  const preview=new Uint8Array(1536*1280)
  for(let i=0;i<preview.length;i++)preview[i]=rgba[4*i]
  raster.width=raster.height=1
  cameraEnvelope=(u,v)=>terrainEnvelope(preview,1536,1280,u,v)
 }
 // Cache a few native-resolution DEM windows only while the player is hand-flying.
 // GPU relief reads texel centres, north up. Sample the same bytes and bilinear
 // footprint here; the surrounding high-water safety envelope is not a ground level.
 let probe,probeCtx,wasHand=false
 const probes=new Map()
 function regionalFloor(u,v){
  const image=dem.image,w=image.width,h=image.height,S=32
  const x=T.MathUtils.clamp(u*w-.5,0,w-1),y=T.MathUtils.clamp((1-v)*h-.5,0,h-1)
  const x0=Math.floor(x),y0=Math.floor(y),tx=x0>>5,ty=y0>>5,key=ty*Math.ceil(w/S)+tx
  let a=probes.get(key)
  if(!a){
   if(!probe){probe=document.createElement('canvas');probe.width=probe.height=S+1;probeCtx=probe.getContext('2d',{willReadFrequently:true})}
   const sx=tx*S,sy=ty*S,nx=Math.min(S+1,w-sx),ny=Math.min(S+1,h-sy)
   probeCtx.drawImage(image,sx,sy,nx,ny,0,0,nx,ny)
   a=probeCtx.getImageData(0,0,S+1,S+1).data
   if(probes.size>=8)probes.delete(probes.keys().next().value)
   probes.set(key,a)
  }
  const i=4*((y0%S)*(S+1)+x0%S),j=i+(x0+1<w?4:0),k=(y0+1<h?4*(S+1):0)
  const fx=x-x0,fy=y-y0
  return ((a[i]+(a[j]-a[i])*fx)*(1-fy)+(a[i+k]+(a[j+k]-a[i+k])*fx)*fy)*(alpine?11:2)
 }
 const valleyFrame=new T.Vector4(),valleyWind=new T.Vector2()
 let valleyReady=false
 if(!valleyActive)delete canvas.dataset.landform
 const valleyAt=(u,v)=>valleyReady?ravine(valleyFrame,u,v):null
 function sampleFloor(u,v){
  const r=valleyAt(u,v)
  if(r?.weight===1)return r.height
  const h=survey.sample(u,v,survey.coversFloor?.(u,v)?0:regionalFloor(u,v))
  return r?h+(r.height-h)*r.weight:h
 }
 const grain=new Uint8Array(512*512)
 let seed=3104
 for(let j=0;j<grain.length;j++){
  seed=(Math.imul(1664525,seed)+1013904223)>>>0
  grain[j]=seed>>>24
 }
 const grainMap=new T.DataTexture(canopyChannel(grain),512,512,T.RGFormat)
 grainMap.wrapS=grainMap.wrapT=T.RepeatWrapping
 grainMap.magFilter=T.LinearFilter;grainMap.minFilter=T.LinearMipmapLinearFilter
 grainMap.anisotropy=Math.min(4,layer.r.capabilities.getMaxAnisotropy())
 grainMap.generateMipmaps=true;grainMap.needsUpdate=true
 const mapReady=()=>canvas.dispatchEvent(new Event('tidal-survey-ready'));
 const study=riisaStudyCover(T,publicTeaching&&!alpine,mapReady,cpu?.classes,canvas);
 const cropVeto=studyModules.koeruCropVeto?.(publicTeaching&&!alpine&&!valleyActive,mapReady);
 let cropReady=false;
 const canopy=publicTeaching&&!alpine?standSurvey(true,mapReady,undefined,undefined,cpu?.stand):null
 const studyAt=(u,v)=>study.sample(15+18*u,51+9*v);
 const mappedCover=(u,v)=>studyAt(u,v)||nearby.objectAt(u,v);
 const marks=new Uint8Array(512*512)
 const contact=new T.DataTexture(marks,512,512,T.RedFormat)
 contact.minFilter=contact.magFilter=T.LinearFilter
 contact.needsUpdate=true
 const contactOrigin=new T.Vector2()
 const updateContact=contactShadows(marks,alpine)
 const un={...study.uniforms,contact:{value:contact},contactOrigin:{value:contactOrigin},lowPass:{value:0},detailWeights:{value:nearby.weights},tileGrid:{value:nearby.tileGrid},detailBounds:{value:nearby.bounds},detailMap:{value:nearby.texture},woodland:{value:woodland},materials:{value:materials},grainMap:{value:grainMap},biomes:{value:biomes},cover:{value:mask},relief:{value:dem}}
 for(const key of ['origin','scaleUV','heading','optics','wind','roadPhase'])un[key]={value:new T.Vector2()}
 un.valleyOn={value:0};un.valleyFrame={value:valleyFrame}
 // A still-open or cached pre-WorldCover module has no alpine reader. Keep
 // its base valley playable without drawing unverified optional grass.
 un.tatraCover={value:un.biomes.value};un.tatraReady={value:0}
 const alpCover=landModules.alpineCover?.(T,un,canvas,alpine&&publicTeaching,mapReady)||
   {sample:()=>0,update(){},dispose(){}}
 const survey=surveyGround(T,un,canvas,publicTeaching,mapReady,cpu,alpine)
 un.vertical={value:alpine?2805:510};un.handNear={value:0};un.nearFan={value:new T.Vector2()}
 un.siteCast={value:contact};un.siteCastRect={value:new T.Vector4()};un.siteCastPower={value:0};
 un.marineSlope={value:new T.Vector4(1,0,.012,.012)};un.marineBeam={value:new T.Vector3(1,1,1)};
 un.swardPhase={value:new T.Vector4()};un.swardReady={value:0};un.meadowScreen={value:360};un.meadowMonth={value:-2};un.riverWaves={value:new T.Vector4()};un.pathExtinction={value:0};un.eyeAGL={value:0};un.wxBaseM={value:1850};un.weatherAir={value:new T.Vector4(0,0,0,0)};un.weatherSight={value:new T.Vector4(52,52,100,0)}
 un.sun={value:new T.Vector3()};un.cloudSun={value:new T.Vector3()}
 for(const key of ['daylight','dawn','twilight','pitch','eye','sidereal','roll','density'])un[key]={value:0}
 const gooseShadow=poseShadow(T,un,layer,mask,canvas);
 un.rootBedRect={value:new T.Vector4()};un.rootBedPhase={value:new T.Vector2()};un.rootBedPower={value:0,canShareLandmarks:true};
 const optics=passageLight(layer,un,publicTeaching&&alpine?{support:(u,v)=>survey.coversFloor?.(u,v),floor:sampleFloor}:null);
 if(optics.ridge)un.actorRidge={value:optics.ridge.slots};
 const landSheet=landReference(T,un,layer.r,canvas,publicTeaching&&!alpine,mapReady,()=>rootFloor?.release())
 un.landmarks={value:mask};un.landmarkReady={value:0}
 let siteMap=null,siteRequested=false,seenAt=-Infinity,epoch=0,retry=0
 function requestSite(lon,lat){
  if(!publicTeaching||alpine||valleyActive)return
  const now=performance.now()
  if(lon<25.79||lon>26.13||lat<58.88||lat>59.09){
   if(now-seenAt>45000&&(siteRequested||siteMap)){
    ++epoch;siteRequested=false;retry=0;siteMap?.dispose();siteMap=null
    un.landmarks.value=mask;un.landmarkReady.value=0;delete canvas.dataset.survey;village.unload()
   }
   return
  }
  seenAt=now;if(siteRequested||now<retry)return
  const id=++epoch
  siteRequested=true
  const url=globalThis.maps?.estoniaStructure||new URL('estonia-structure.webp',import.meta.url).href
  new T.TextureLoader().load(url,t=>{
   if(disposed||id!==epoch){t.dispose();return}
   siteMap=t;t.anisotropy=Math.min(4,layer.r.capabilities.getMaxAnisotropy())
   un.landmarks.value=t;un.landmarkReady.value=1;canvas.dataset.survey='ready';mapReady()
  },undefined,()=>{if(id===epoch){siteRequested=false;retry=performance.now()+30000}})
 }
 // Small directional sky-view table reuses the Atlas physical_sky terms.
 // Recompute only as solar elevation or altitude actually changes. Static
 // directions and native source texture fit in 6 KiB; no extra request/bake.
 const nx=48,ny=32,skyPixels=new Uint8Array(nx*ny*4)
 const dome=new T.DataTexture(skyPixels,nx,ny)
 dome.minFilter=dome.magFilter=T.LinearFilter;dome.generateMipmaps=false;dome.needsUpdate=true
 un.skyRadiance={value:dome}
 un.cloudFrame={value:new T.Vector4()};un.observerMist={value:new T.Vector4()};
 const publicFog=publicTeaching?new T.FogExp2(0,0):null;if(publicFog)layer.scene.fog=publicFog;
 let coarseCloud=null; // 64-squared B-only local read of the already decoded cloud atlas, first crossing only.
 function nearbyCloud(u,v){
  if(!coarseCloud){const src=document.createElement('canvas');src.width=src.height=64;
   const ctx=src.getContext('2d',{willReadFrequently:true});if(!ctx)return .50;
   ctx.drawImage(materials.image,0,0,64,64);const data=ctx.getImageData(0,0,64,64).data;
   coarseCloud=new Uint8Array(4096);for(let i=0;i<4096;i++)coarseCloud[i]=data[4*i+2];
  }
  const x=u*64-.5,y=(1-v)*64-.5,ix=Math.floor(x),iy=Math.floor(y),fx=x-ix,fy=y-iy;
  const off=(a,b)=>coarseCloud[((iy+b)&63)*64+((ix+a)&63)]/255;
  return (1-fy)*((1-fx)*off(0,0)+fx*off(1,0))+fy*((1-fx)*off(0,1)+fx*off(1,1));
 }
 function localCloud(w,day){
  const cf=un.cloudFrame.value,mist=un.observerMist.value;mist.w=0;if(publicFog)publicFog.density=0;
  if(!w){cf.z=0;return}
  const base=.001*w.cloudBaseM,eye=.001*un.eye.value,cover=w.cloudCover,sm=T.MathUtils.smoothstep;
  const thick=.095+.225*sm(cover,.22,.94),near=sm(eye,base-.22,base-.04)*(1-sm(eye,base+thick+.11,base+thick+.46));
  cf.set(base,thick,near,0);
  if(!near||cover<.22||eye<base-.17||eye>base+thick+.21)return;
  const pos=un.origin.value,scale=alpine?[174,200]:[1120,1000];
  const x=pos.x*scale[0]+w.driftEastKm,y=pos.y*scale[1]+w.driftNorthKm,tu=.013*x+.003*y,tv=-.002*x+.011*y;
  const mass=.79*nearbyCloud(tu,tv)+.21*nearbyCloud(2.39*tu+.21,2.39*tv+.21);
  const lower=base+.33*(.53-mass)-.046,u=(eye-lower)/(thick*(.74+.52*mass));
  if(u<=0||u>=1)return;
  const shift=(.53-cover)*.65,wet=sm(mass,.39+shift,.65+shift);
  const k=.001*near*6*u*(1-u)*wet*(8+14*cover);
  const level=sm(u,0,.92),shade=1.10-.20*mass,sky=(a,b)=>a+(b-a)*day;
  const color=(a,b,c,d)=>sky(a,b)*shade*(1-level)+sky(c,d)*level;
  mist.set(color(.017,.32,.021,.65),color(.026,.40,.031,.72),color(.043,.48,.052,.77),k);
  publicFog.color.setRGB(mist.x,mist.y,mist.z);publicFog.density=k;
 }
 un.flockIrradiance={value:1}
 const subjectDome={ready:false},updateDome=skyView(skyPixels,publicTeaching?subjectDome:null)
 un.siteRoad={value:contact};un.roadRect={value:new T.Vector4()};
 const street=roadDetail(T,un,canvas,publicTeaching&&!alpine);
 const village=settlements(layer.scene,un,common,canvas,publicTeaching&&!alpine&&!valleyActive)
 // Reuse the very same public roof geometry and terrain raster as the rendered scene.
 const extent=alpine?[18.8,48.4,2.4,1.8]:[15,51,18,9]
 const solidAt=(lon,lat)=>{
  const u=(lon-extent[0])/extent[2],v=(lat-extent[1])/extent[3]
  return Math.max(sampleFloor(u,v),village.roofAt(u,v,sampleFloor)??-Infinity)
 }
 const broadFloor=terrainRoofBound({alpine,width:dem.image.width,height:dem.image.height,sampleFloor:regionalFloor,roofCeiling:village.roofCeiling})
 solidAt.upperBound=(w,s,e,n)=>{
  if(valleyActive)return 2000 // crest + roof; use narrow-phase tests
  const high=survey.ceiling(w,s,e,n);
  // Public roof vertices encode at most 125 m above their anchor. The old cached
  // regional broad bound remains conservative during the heightfield crossfade.
  return Math.max(broadFloor(w,s,e,n),high+(village.hasRoofs()?125:0))
 }

 // Optional modern, author-attributed fixture: no request from the ordinary route, private history or unsupported site.
 let thicket=null,thicketBusy=false,thicketDead=false,thicketRetry=0,thicketAbort=null,thicketIdle=0;
 let walk=null,walkBusy=false,walkRetryAt=0,walkDead=false
 const baseLot=(u,v)=>survey.water(u,v)?80:village.objectAt(u,v,nearby.objectAt)
 const rain=publicTeaching?localRain(T,layer.scene,un):()=>{}
 const detail=lazyWingmates(layer,wingStart),escort=escortMesh(layer.scene,un,detail)
 function surface(geometry,vertex,fragment,order){
  const mat=new T.ShaderMaterial({uniforms:un,vertexShader:common+vertex,fragmentShader:common+fragment,depthWrite:order!==1,side:T.DoubleSide})
  const mesh=new T.Mesh(geometry,mat)
  mesh.frustumCulled=false;mesh.renderOrder=order;layer.scene.add(mesh);return mesh
 }
 surface(new T.PlaneGeometry(2,2),// 相机旋转是线性变换。四个顶点只做一次，片元内再将插值视线归一化。
  `varying vec3 skyRay; flat varying vec3 fixedZenith,fixedHaze; flat varying vec2 solarBearing; flat varying vec4 deckFrame,sunFrame;
   uniform vec2 optics;
   uniform float pitch,roll;
   void main(){
    vec3 d=vec3(position.xy*optics,-1.);
    d.xy=mat2(cos(roll),sin(roll),-sin(roll),cos(roll))*d.xy;
    d.yz=mat2(cos(pitch),sin(pitch),-sin(pitch),cos(pitch))*d.yz;
    // Per-frame coefficients are identical at the four sky vertices.
    // Flat interpolation avoids recomputing them at each native-resolution pixel.
    deckFrame=vec4(mix(1.,1.-smoothstep(cloudLevel()-.08,cloudLevel()+.15,eye*.001),weatherAir.w),
       mix(1.,smoothstep(.06,.46,weatherAir.x),weatherAir.w),mix(1.,.14+.86*smoothstep(.14,.80,weatherAir.x),weatherAir.w),
       smoothstep(-.125,-.008,sun.y)*(1.-smoothstep(.045,.31,sun.y)));
    sunFrame=vec4(sin(sidereal),cos(sidereal),smoothstep(.02,.37,sun.y),smoothstep(-.007,.009,sun.y));
    skyRay=d;
    fixedZenith=skyBase(vec3(0.,1.,0.));fixedHaze=skyBase(vec3(0.,.10,-1.));
    solarBearing=world(vec2(sun.x,-sun.z));
    gl_Position=vec4(position.xy,1.,1.);
   }`,sky,1)
 const floorGeometry=new T.PlaneGeometry(1,1,alpine?256:valleyActive?242:96,alpine?368:valleyActive?324:132);
 let surveyGrid=false;
 surface(floorGeometry,`
 varying vec3 v;
 ${alpine?'':'varying vec3 measuredSlope; varying float ridgeShade,skyOpening;'}
 uniform vec2 nearFan;
 uniform vec2 optics;
 ${alpine?'varying vec2 viewSlope;':''}
 void main(){
  // Concentrate the same fan on the first 12 km while retaining its
  // original 53 km reach. The narrow final interval lies behind the haze.
  float rangeKm=uv.y*uv.y*53.;
  if(valleyOn>.5){
   float farBand=max(0.,(uv.y-.74)/.26);
   rangeKm=uv.y*uv.y*21.+32.*farBand*farBand;
  }
  float r=mix(.02,.00035,handNear)+rangeKm;
  float margin=mix(.95,.040,handNear);
  // Re-use the forward fan vertices: project its near strip under a descending view.
  // Leave far spacing and the ordinary horizontal projection unchanged.
  if(nearFan.x>0.||nearFan.y>0.){
   float f=1.-smoothstep(0.,max(.080,2.5*(nearFan.x+nearFan.y)),rangeKm);
   r-=nearFan.x*f;margin+=nearFan.y*f;
  }
  vec2 p=vec2((uv.x-.5)*max(r*optics.x*2.34+margin,r*.45)+position.z*margin,r);
  vec2 st=mapUV(p);
  float h=groundHeight(st,p)*.001;
  ${alpine?`// A rendering LOD only: accentuate the measured crest where the
  // coarse far fan rounds it off. Fade to the exact pilot ground on approach.
  if(h>1.54&&r>1.){
   vec2 q=groundKm(st);
   float residual=h-textureLod(relief,st,1.08).r*2.805;
   float micro=textureLod(materials,q*.019,0.).g-.5;
   float high=smoothstep(1.54,2.06,h)*smoothstep(1.,3.3,r)*(1.-smoothstep(14.,36.,r));
   h+=high*(clamp(residual*.38,-.031,.034)+.057*micro);
  }`:''}
  ${alpine?'':`measuredSlope=vec3(0.);
   ridgeShade=0.;skyOpening=1.;
   // The two valley walls cut off diffuse skylight even when the sun is behind
   // the camera. Evaluate the cross-valley horizon per vertex, not per pixel.
   if(valleyOn>.5&&r<21.){
    vec2 across=vec2(valleyFrame.w,-valleyFrame.z)/vec2(1120.,1000.);
    float slopeL=0.,slopeR=0.;
    for(int k=0;k<3;k++){
     float offset=k==0?.19:(k==1?.67:1.65);
     slopeL=max(slopeL,(ravine(st-across*offset).x*.001-h)/offset);
     slopeR=max(slopeR,(ravine(st+across*offset).x*.001-h)/offset);
    }
    skyOpening=1.-.34*(atan(slopeL)+atan(slopeR));
   }
   if(valleyOn>.5&&sun.y>.02&&r<21.){
    vec2 beam=world(vec2(sun.x,-sun.z))*scaleUV;
    for(int j=1;j<=5;j++){
     float t=.078*float(j*j)*(1.+.75*(1.-sun.y));
     vec3 above=ravine(st+t*beam);
     float rise=above.x*.001-h-t*sun.y;
     ridgeShade=max(ridgeShade,above.y*smoothstep(-.009,.012+.035*t,rise));
    }
   }
   // Sample over physical metres, not a single projected screen pixel.
   // Fixed baseline suppresses false contour steps in filtered UNORM data.
   vec2 gq=(st-publicRect.xy)*publicRect.zw;
   if(publicEncoding.z>0.&&r<1.3&&min(min(gq.x,gq.y),min(1.-gq.x,1.-gq.y))>.023){
    float metres=4.5;vec2 eps=scaleUV*(.001*metres);
    vec2 grade=vec2(surveyedGround(st+vec2(eps.x,0.),h*1000.)-surveyedGround(st-vec2(eps.x,0.),h*1000.),
                    surveyedGround(st+vec2(0.,eps.y),h*1000.)-surveyedGround(st-vec2(0.,eps.y),h*1000.))/(2.*metres);
    measuredSlope=vec3(-dot(grade,vec2(heading.y,-heading.x)),dot(grade,heading),1.);
   }`}

  ${alpine?` vec2 raw=textureLod(biomes,st,0.).ba*255.-128.;
 vec2 slope=-.0055*raw*scaleUV*vec2(textureSize(relief,0));
 viewSlope=vec2(dot(slope,vec2(heading.y,-heading.x)),-dot(slope,heading));`:''}
  v=vec3(p.x,h-eye*.001,-p.y);
  gl_Position=projectionMatrix*viewMatrix*vec4(v*1000.,1.);
 }`,alpine?alpineGround:ground,-2)
 const dryValley=valleyActive?valleyTerrain.dryRavineRoots?.(valleyFrame,grain):null
 const grassAt=(u,v)=>{if(alpine){const k=alpCover.sample(u,v);if(un.tatraReady.value&&un.meadowMonth.value>=0){const fine=landModules.meadowGrass?.(u,v,k);if(fine!=null)return fine}return (k>>>12)>=9;}const native=studyAt(u,v),k=native||nearby.sample(u,v);if(!native&&k===30&&cropReady&&cropVeto.test(u,v))return 0;return (k===30||k===90)&&(!dryValley||!valleyReady||dryValley(u,v))&&(!street.roots||!street.roots(u,v))?(native===90?90:native===30?30:1):0}
 const turf=publicTeaching&&landModules.alpineCover?understory(T,surface,un,alpine,grassAt,()=>alpine?un.tatraReady.value:un.detailMap.value.version+':'+(un.studyBlend.value>.99)+':'+(street.rootRevision||0)+':'+cropReady,()=>survey.bogRoots,alpine?(u,v)=>survey.sample(u,v,0):null,cloudDirectRatio):null
 const straw=publicTeaching&&!alpine?landModules.grassOptics?.(T,un,grainMap,globalThis.maps,()=>{canvas.dataset.sward='straw-256';mapReady()}):null;
 const stemMetadata=readStemRows(woodland.image)
 const footprints=combinedFootprints(()=>village.woodFootprints(stemMetadata),()=>survey.roots(stemMetadata),survey.water)
 const mountainOpen=(u,v)=>{const k=alpCover.sample(u,v);return ((k>>>8)&15)>=13?80:(k>>>12)>=13?30:((k>>>4)&15)>=13?60:(k&15)>=13?70:0}
 const publicCover=(u,v)=>survey.water(u,v)?80:mappedCover(u,v)
 // Only suppress the grove if the source has verified *every* root cell as open.
 // This is a visual/collision filter, never a replacement for the published land-class HUD.
 const groveCover=(u,v)=>(valleyReady&&valleyStand(valleyFrame,u,v))||
  (canopy?.active&&canopy.code(u,v)===1?20:publicCover(u,v))
 let canopyRevision=0
 let terrainRevision=''
 const trees=drawWoodland(T,surface,groveCapacity,new URLSearchParams(location.search).get('woodland')==='volume',{alpine,canopy,weather:Boolean(un.weatherAir),grain,meta:stemMetadata,redrawBed:mapReady,habitatShader:publicTeaching&&!alpine?studyGroveGLSL:'',habitat:()=>alpine?(un.tatraReady.value?mountainOpen:null):study.uniforms.studyBlend.value>.0?(canvas.dataset.bankDetail?publicCover:studyAt):null,footprints,floor:sampleFloor,eye:()=>un.eye.value,
    cover:(u,v)=>{if(u<0||v<=0||u>=1||v>1)return 0;return (alpine?mountainOpen(u,v):groveCover(u,v))||codes[Math.floor((1-v)*height)*width+Math.floor(u*width)]}
 }),cells=trees.positions
 // A previous cached woodland module can still draw every tree: only omit
 // the optional sunlight pass, rather than rejecting the entire module graph.
 un.woodSunRect={value:new T.Vector4()};un.woodSunGain={value:0};
 let rootFloor=null;
 const canopyLight=typeof cloudDirectRatio==='function'?woodlandOptics.forestSun?.(T,un,woodland,trees.field,sampleFloor,canopy,layer.r,{region:STAND,direct:cloudDirectRatio}):null;
 const forest=forestSafety(trees.field,sampleFloor,alpine)
 trees.sweep=(bird,enabled=false)=>makeTreeSweep(bird,trees.field,sampleFloor,alpine,enabled)
 let lastNear=-1
 // 屋脊收短形成四坡顶。烟囱和高楼设备间共用顶部网格。
 const lots=new T.InstancedBufferAttribute(new Float32Array(4096*4),4)
 const houses=new T.InstancedBufferGeometry()
 // Alpine flights never populate townLots. Three defaults the instance
 // count to Infinity, which is not a CPU contact-shadow loop bound.
 houses.instanceCount=0
 lots.setUsage(T.DynamicDrawUsage)
 houses.setAttribute('lot',lots)
 const shell=[],faces=[]
 for(const level of [0,1,3,4]){
  const i=shell.length/3
  for(const [x,z] of [[-1,-1],[1,-1],[1,1],[-1,1]])shell.push(x,level,z)
  if(level===1||level===4)for(let j=0;j<4;j++){
   const a=i+j,b=i+(j+1)%4
   faces.push(a-4,b-4,b,a-4,b,a)
  }
 }
 const chimney=faces.splice(24)
 shell.push(0,2,-1,0,2,1)
 faces.push(4,5,16,7,6,17,4,16,17,4,17,7,16,5,6,16,6,17)
 const shellCount=faces.length
 faces.push(...chimney,12,13,14,12,14,15)
 houses.setAttribute('position',new T.Float32BufferAttribute(shell,3))
 houses.setIndex(faces)
 if(!alpine)surface(houses,`
 attribute vec4 lot;
 uniform float density;
 varying vec3 local,point;
 varying float style,fade,annex,wall;
 void main(){
  vec2 q=(lot.xy-origin)/scaleUV;
  vec2 p=vec2(dot(q,vec2(heading.y,-heading.x)),dot(q,heading));
  float r=length(q);
  fade=1.-smoothstep(1.6+density,2.5+1.8*density,r);
  style=lot.z;
  float tower=lot.w*smoothstep(.72,.98,style);
  wall=3.2*(1.+floor(1.+style*2.+tower*9.));
  vec2 span=vec2(5.+6.*style,8.+10.*fract(style*17.));
  float rise=(2.6+2.8*fract(style*11.))*(1.-smoothstep(.12,.55,tower));
  vec2 corner=position.xz*span;
  float y=position.y==0.?-5.:wall;
  annex=step(3.,position.y);
  if(position.y==2.){
   corner.y*=1.-.52*smoothstep(.36,.54,fract(style*7.));
   y+=rise;
  }else if(annex>.5){
   float nearView=(1.-smoothstep(.75,1.85,r))*smoothstep(.05,.5,lowPass);
   corner=span*vec2(.16,.24)+position.xz*mix(vec2(.58),vec2(3.,3.6),tower)*nearView;
   y+=position.y==3.?-.3:rise+nearView*(1.36+2.*tower);
  }
  local=vec3(corner.x,y,corner.y);
  vec2 block=floor(lot.xy*vec2(3600.,3000.));
  float angle=.7*(rnd(block)-.5)+1.570796*step(.72,fract(style*23.));
  corner=mat2(cos(angle),sin(angle),-sin(angle),cos(angle))*corner;
  vec2 d=vec2(dot(corner,vec2(heading.y,-heading.x)),dot(corner,heading));
  point=vec3(p.x*1000.+d.x,groundHeight(lot.xy,p)-eye+y*fade,-p.y*1000.-d.y);
  gl_Position=projectionMatrix*viewMatrix*vec4(point,1.);
 }`,`
 varying vec3 local,point;
 varying float style,fade,annex,wall;
 void main(){
  vec3 n=normalize(cross(dFdx(point),dFdy(point)));
  if(dot(n,point)>0.)n=-n;
  bool roof=n.y>.45;
  float palette=fract(style*31.);
  vec3 tile=mix(vec3(.085,.107,.12),vec3(.33,.096,.046),smoothstep(.44,.65,palette));
  tile=mix(tile,vec3(.235,.24,.227),smoothstep(12.,19.,wall));
  vec3 plaster=mix(vec3(.255,.182,.135),vec3(.53,.5,.407),fract(style*13.));
  vec2 grid=vec2((local.x+local.z)*.32,local.y/3.2);
  float footprint=length(fwidth(grid));
  vec2 pane=abs(fract(grid)-.5);
  float lit=step(.68,rnd(floor(grid)+style*59.));
  float window=1.-smoothstep(.15,.28,max(pane.x,pane.y));
  float detail=1.-smoothstep(.36,1.25,footprint);
  float windows=mix(.18,window,detail)*step(local.y,wall)*step(0.,local.y);
  vec3 facade=mix(plaster,vec3(.046,.08,.11),windows);
  facade*=.69+.31*smoothstep(0.,2.,local.y);
  facade*=1.-.29*detail*smoothstep(wall-.75,wall,local.y);
  vec3 base=annex>.5?vec3(.146,.137,.123):(roof?tile:facade);
  vec3 c=base*(vec3(.054,.09,.16)+daylight*(.32+.58*max(0.,dot(n,sun)))+twilight*.13);
  c+=base*vec3(.17,.32,.61)*lunarPower*max(0.,dot(n,lunarDir));
  if(!roof&&annex<.5)c+=vec3(1.,.47,.14)*windows*mix(.32,lit,detail)*(1.-daylight)*.63;
  gl_FragColor=vec4(throughDeck(normalize(point),length(point)*.001,mix(vec3(.034,.042,.056),c,fade)),1.);
  #include <colorspace_fragment>
 }`,-1)

 const names={10:'森林',20:'灌丛',30:'草地',40:'农田',50:'建成区',60:'裸地',80:'水面',90:'湿地'}
 function coverAt(p){
  if(alpine)return '塔特拉山 · 地貌模拟'
  const x=Math.floor((p.lon-15)/18*width),y=Math.floor((60-p.lat)/9*height)
  return names[codes[y*width+x]]||'地表未知'
 }
 const budget=flightBudget(),rescue=flightPixelRelief(),arm=makeChaseArm(T)
 const wildlifeReady=()=>{if(!disposed)canvas.dispatchEvent(new Event('tidal-wildlife-ready'))};
 let marshFlock=null,marshTest=null,marshLoading=false,marshRetryAt=0;
 let previousEyeAt=null
 let density=1,lag=0,previousStamp=null,localFloor=0
 const steady=matchMedia('(prefers-reduced-motion: reduce)').matches
 function render(p,dt,look,pitch,elapsed){
  // On the ground an airborne 4.65 m chase eye looks through the whole grass stand.
  // Bring the same swept orbit closer and above the shoulder as the wings finish folding.
  // Mouse/Alt stays free; no change to pilot course, stored look preset or scientific camera.
  const roostLook=publicTeaching&&p.manual?Math.min(1,Math.max(0,p.stopover?.fold||0)):0;
  if(roostLook)pitch=Math.max(-1.34,pitch-.48*roostLook)
  rootFloor?.release();
  survey.update(p.lon,p.lat,p.inspectFrame===true,p.manual?p.altitude:p.habitatCamera?72+sampleFloor((p.lon-15)/18,(p.lat-51)/9):NaN);const groundRevision=survey.revision+(alpine?':hab'+un.tatraReady.value:'');if(terrainRevision!==groundRevision){terrainRevision=groundRevision;trees.field.clear()}requestSite(p.lon,p.lat)
  // The authored lowland valley is fixed at launch; selection must know its centre
  // before either geographic photo request starts. Flight position is unmodified.
  const sheetFrame=valleyActive?(valleyReady?valleyFrame:{x:(p.lon-15)/18,y:(p.lat-51)/9}):null
  landSheet.update(p.lon,p.lat,p.inspectFrame===true,sheetFrame);street.update(p)
  const quality=budget(elapsed)
  density=T.MathUtils.damp(density,quality,3,dt)
  un.density.value=density
  // 航向只改变镜头和模型的相对位置，不写入历史定位。
  const bank=T.MathUtils.clamp(p.bank+(p.pilot?.v??0)*.17,-1,1)
  if(dt)lag=T.MathUtils.damp(lag,bank,3.6,dt)
  else if(previousStamp!==p.ms)lag=bank
  previousStamp=p.ms
  const follow=steady?0:lag*.075
  const roll=steady?0:-lag*.057
  const heading=p.yaw-follow+p.side
  un.roll.value=roll
  const saving=rescue(elapsed,quality)
  const [w,h]=flightResolution(innerWidth,innerHeight,devicePixelRatio,quality,p.displayMode,p.inspectFrame,saving)
  const notice=saving&&p.displayMode==='auto'?'1':''
  if((canvas.dataset.pixelRelief||'')!==notice)canvas.dataset.pixelRelief=notice
  const u=alpine?(p.lon-18.8)/2.4:(p.lon-15)/18,v=alpine?(p.lat-48.4)/1.8:(p.lat-51)/9
  if(valleyActive&&!valleyReady){
   valleyReady=true
   un.valleyOn.value=1
   valleyFrame.set(u,v,Math.sin(p.yaw),Math.cos(p.yaw))
   canvas.dataset.landform='river-valley'
  }
  un.scaleUV.value.set(1/((alpine?266.868:2001.51)*Math.cos(p.lat*Math.PI/180)),1/(alpine?200.151:1000.755))
  const lateral=(p.pilot?.x??0)*.001
  un.origin.value.set(u+lateral*Math.cos(p.yaw)*un.scaleUV.value.x,v-lateral*Math.sin(p.yaw)*un.scaleUV.value.y)
  un.heading.value.set(Math.sin(heading),Math.cos(heading))
  // Fixed *geographic* bearings for the two optional lighting studies.
  // The normal mode continues to use the ephemeris at the flight timestamp.
  const source=publicTeaching&&p.lightStudy
   ?(p.lightStudy===1?{up:.128,az:-2.22}:{up:.645,az:2.84}):p.sun
  const up=source.up,az=source.az-heading
  const day=T.MathUtils.smoothstep(up,-.16,.18)
  un.daylight.value=day;un.twilight.value=Math.exp(-((up+.046)**2)/.012)
  const horizontal=Math.sqrt(1-up*up)
  un.sun.value.set(Math.sin(az)*horizontal,up,-Math.cos(az)*horizontal)
  const slope=horizontal/(.074+Math.max(.001,up))
  un.cloudSun.value.set(Math.sin(source.az)*slope,Math.cos(source.az)*slope,T.MathUtils.smoothstep(up,-.00465,.00465))
  un.dawn.value=Math.max(0,Math.cos(source.az-Math.PI/2))*Math.exp(-((up+.06)**2)/.014)
  const altitude=Math.max(560,p.cameraHeight??1140)
  un.handNear.value=0
  if(p.manual){
   const {x:cu,y:cv}=un.origin.value
   const terrainFloor=sampleFloor(cu,cv),hasObstacles=village.hasRoofs()&&p.altitude-terrainFloor<160;
   const obstacle=(u,v)=>hasObstacles?Math.max(sampleFloor(u,v),village.roofAt(u,v,sampleFloor)??-Infinity):sampleFloor(u,v);
   const floor=hasObstacles?obstacle(cu,cv):terrainFloor,speed=Math.max(0,Math.min(420,p.speed||0)),reach=.036+speed*(.0032+.0019*T.MathUtils.smoothstep(speed,45,320))
   const dx=Math.sin(p.yaw)*un.scaleUV.value.x,dy=Math.cos(p.yaw)*un.scaleUV.value.y
   // Only a manual flight has an aerodynamic state. This steering floor is
   // guidance for the next fixed step, never an elevation rewrite for a recorded bird.
   p.terrainPitchFloor=publicTeaching&&Number.isFinite(p.flightPitch)
    ?divePitchFloor(p.altitude,p.airspeed,p.flightPitch,m=>m===0?floor:obstacle(cu+dx*m*.001,cv+dy*m*.001),dt)
    :null
   let target=floor+6,safeSpeed=speed
   // Look along the flight path rather than lifting the bird for the entire
   // surrounding mountainside. Distances are km, clearance is metres.
   const steps=Math.max(2,Math.ceil(reach/(hasObstacles ? .014 : .071)))
   for(let i=1;i<=steps;i++){
    const d=reach*i/steps
    const future=obstacle(cu+dx*d,cv+dy*d)+6
    const rise=future-Math.max(p.altitude,floor+6)
    if(rise>2)safeSpeed=Math.min(safeSpeed,12*d*1000/rise)
    const front=future-d*210
    const blend=1-T.MathUtils.smoothstep(i/steps,.76,1.)
    target=Math.max(target,floor+6+(front-floor-6)*blend)
   }
   // Brake only when continuing on this bearing would outrun feasible climb.
   // The player keeps the controls; level water, high flight and playback are unaffected.
   p.terrainSpeed=safeSpeed<speed-.1?Math.max(8,speed-18*Math.max(0,dt),safeSpeed):null
   const near=publicTeaching&&p.stopover?Math.max(terrainFloor+(landingSource?.clearance(p)??6),floor>terrainFloor+.01?floor+6:-Infinity):floor+6
   localFloor=dt&&wasHand?Math.max(near,T.MathUtils.damp(localFloor,target,6,dt)):target
   // With an aerodynamic pilot, ascent is produced by the controller's
   // bounded turn rate. Forward samples request pitch/braking; only the
   // local solid + clearance may clamp a genuine overlap as last resort.
   const safe=publicTeaching&&Number.isFinite(p.flightPitch)&&Number.isFinite(p.airspeed)?near:Math.max(near,localFloor)
   p.avoid=p.altitude<safe
   p.altitude=Math.max(p.altitude,safe)
   p.clearance=p.altitude-terrainFloor;un.eye.value=p.altitude
   p.descent=1-T.MathUtils.smoothstep(p.clearance,150,590)
   un.handNear.value=1-T.MathUtils.smoothstep(p.clearance,16,85)
  }else if(publicTeaching&&alpine&&p.meadowCamera){
   // One authored rising shot in the public valley. Respect the same CPU
   // surface as the pilot rather than the 108 m high-pass envelope.
   localFloor=sampleFloor(u,v)
   un.eye.value=Math.max(localFloor+6,altitude)
   un.handNear.value=1-T.MathUtils.smoothstep(un.eye.value-localFloor,16,85)
  }else if(publicTeaching&&!alpine&&p.habitatCamera){
   // Camera clearance for the public visual exercise, never a measured bird altitude.
   const ground=sampleFloor(un.origin.value.x,un.origin.value.y);
   un.eye.value=ground+72;localFloor=ground;p.descent=1;
  }else if(alpine||p.descent>0){
   const dx=Math.sin(p.yaw)*un.scaleUV.value.x,dy=Math.cos(p.yaw)*un.scaleUV.value.y
   const groundAt=r=>survey.sample(u+r*dx,v+r*dy,cameraEnvelope(u+r*dx,v+r*dy)*(alpine?5.5:1))
   const floor=groundAt(0),target=Math.max(floor,groundAt(.19)-8,groundAt(.38)-18)
   localFloor=dt?Math.max(floor,T.MathUtils.damp(localFloor,target,3,dt)):target
   un.eye.value=alpine?Math.max(altitude,localFloor+108):T.MathUtils.lerp(altitude,localFloor+155,p.descent??0)
  }else{localFloor=0;un.eye.value=altitude}
  if(canopy){canopy.update(p.lon,p.lat,Math.max(0,un.eye.value-sampleFloor(un.origin.value.x,un.origin.value.y)),dt,p.inspectFrame===true)
   if(canopy.revision!==canopyRevision){canopyRevision=canopy.revision;trees.field.clear();canvas.dataset.woodSurvey=canopy.active?'riisa-als-2023':'regional'}}
  wasHand=!!p.manual
  const subjectHeight=un.eye.value,now=performance.now(),armDt=previousEyeAt===null?0:(now-previousEyeAt)/1000;previousEyeAt=now
  const birdU=un.origin.value.x,birdV=un.origin.value.y
  // The player's/recorded bird remains immutable. Generated tree geometry can
  // block the camera only in public teaching flight, never in a historical recording.
  const bird={lon:p.lon,lat:p.lat,heightM:subjectHeight}
  const timber=publicTeaching&&p.manual?trees.sweep?.(bird,true):null
  const probe=geographicEyeSweep(bird,solidAt,timber)
  const packedProbe=p.stopover&&p.manual&&publicTeaching?(a,b,r)=>probe(a,b,Math.min(r,Math.max(.06,p.clearance*.65))):probe
  const chase=arm.step({heading,pitch,look,roll,rangeScale:(p.range??1)*(1-.66*roostLook),aspect:w/h,dt:armDt},packedProbe)
  un.origin.value.set(birdU+chase.eye.east*.001*un.scaleUV.value.x,birdV+chase.eye.north*.001*un.scaleUV.value.y)
  // Road detail is projected from the actual chase eye, not the immutable bird anchor.
  if(un.roadRect.value.z>0.)un.roadPhase.value.set((un.origin.value.x*1032114.182)%2048,(un.origin.value.y*1001880.)%2048);
  un.eye.value=subjectHeight+chase.eye.up
  if(publicTeaching&&!alpine&&!valleyActive){
   // No high-resolution reallocation across the regional map, on private
   // flight, or before the actual public sheet is staged. Spatial hysteresis
   // avoids uploads every time a pilot hovers on the survey perimeter.
   const box=un.publicRect.value,at=un.origin.value,ex=(at.x-box.x)*box.z,ey=(at.y-box.y)*box.w;
   // At steep aerial viewing angles the 950 m lateral guard can be visible.
   // Preserve its full width and sampling. The denser fan is a hand-flight LOD,
   // not an attempt to solve high-altitude map resolution by moving vertices.
   const close=un.handNear.value>(surveyGrid ? .96 : .995);
   const finer=close&&!!survey.revision&&Math.min(ex,ey,1-ex,1-ey)>(surveyGrid ? .003 : .015);
   if(finer!==surveyGrid){surveyGrid=finer;remeshSurveyFan(floorGeometry,surveyGrid)}
  }
  chase.birdHeightM=subjectHeight;p.renderEye=chase // reusable render-only receipt; not a measured point, never serialized
  if(publicTeaching&&p.weather)p.visualClearanceM=un.eyeAGL.value=Math.max(0,un.eye.value-sampleFloor(un.origin.value.x,un.origin.value.y));
  if(updateDome(up,un.eye.value))dome.needsUpdate=true
  canvas.dataset.eye=String(Math.round(un.eye.value))
  const hours=(p.ms-Date.UTC(2014,8,30,17))/3600000
  const wind=passageWind(hours,p.yaw)
  const weather=p.weather?.source==='teaching-simulation'&&publicTeaching?p.weather:null
  if(weather){
   un.pathExtinction.value=groundPathExtinction(weather,un.eyeAGL.value);
   const e=weather.windEastMps,n=weather.windNorthMps;
   if(!alpine&&up>-.00465){
    // Cox–Munk Gaussian core. Teaching wind is an illustration, not an observed 10-m wind.
    const w=Math.hypot(e,n),speed=Math.min(14,Math.max(1,w)),q=w>1e-6?1/w:0;
    un.marineSlope.value.set(q?e*q:1,n*q,.00316*speed,.003+.00192*speed);
    // Same direct optical depths as the sky LUT, evaluated at the WATER not at camera altitude.
    const sy=Math.max(.001,up),am=Math.min(34,1/(sy+.15*(sy*57.3+3.885)**(-1.253)));
    un.marineBeam.value.set(Math.exp(-.00816*am),Math.exp(-.018305*am),Math.exp(-.039735*am));
   }
   if(riverWaveState&&un.publicEncoding.value.z>0.)riverWaveState(e,n,layer.flock.time+dt,un.riverWaves.value);
   wind.cross=e*Math.cos(p.yaw)-n*Math.sin(p.yaw);wind.tail=e*Math.sin(p.yaw)+n*Math.cos(p.yaw);
   wind.label=Math.abs(wind.cross)>Math.abs(wind.tail)?(wind.cross>0?'左侧来风':'右侧来风'):wind.tail>0?'顺风':'逆风';
   // The itinerary clock runs hundreds of times faster than manual flight.
   // Advect the visible cloud field and its shadows together in pilot time.
   if(valleyActive)un.wind.value.addScaledVector(valleyWind.set(e,n),-.006*Math.min(dt,.25))
   else un.wind.value.set(weather.driftEastKm,weather.driftNorthKm);
   un.wxBaseM.value=weather.cloudBaseM;un.weatherAir.value.set(valleyActive?weather.cloudCover*.83:weather.cloudCover,weather.wetness,weather.rainMmH,1);
   un.weatherSight.value.set(weather.airVisibilityKm,weather.visibilityKm,weather.fogDepthM,Math.hypot(e,n));
  }else{un.wind.value.set(wind.x,wind.y);un.weatherAir.value.w=0}

  un.swardPhase.value.set((un.origin.value.x*1120000)%2048,(un.origin.value.y*1000000)%2048,(un.origin.value.x*1120000/.49)%512,(un.origin.value.y*1000000/.49)%512);
  if(cropVeto){
   const ready=cropVeto.update(p.lon,p.lat,un.eyeAGL.value,canvas.dataset.landResponse==='koeru-material')
   if(ready!==cropReady){cropReady=ready;if(ready)canvas.dataset.koeruCropVeto='etak-interior';else delete canvas.dataset.koeruCropVeto}
  }
  if(straw&&un.eyeAGL.value<180&&canvas.dataset.landResponse==='riisa-material')straw.request();
  alpCover.update(p.lon,p.lat);un.meadowScreen.value=canvas.height;un.meadowMonth.value=alpine&&weather&&un.eyeAGL.value<90&&((Math.abs(p.lat-49.24567)<.0052&&Math.abs(p.lon-20.00634)<.0066)||(Math.abs(p.lat-49.21542)<.0069&&Math.abs(p.lon-20.1024)<.0080))?(weather.monthUTC===8?1:weather.monthUTC===7?.42:0):-2;turf?.(dt,weather)
  localCloud(weather,day);
  rain(weather,p.lon,p.lat,un.eye.value,layer.flock.time+dt)
  const turn=steady?0:lag
  if(p.manual)p.wildFlock?.rebaseHeight?.(p.altitude)
  optics.ridge?.stage(p.weather?.source==='teaching-simulation'&&un.publicEncoding.value.z>.999,birdU,birdV,subjectHeight,source,un.scaleUV.value.x,un.scaleUV.value.y,p.wildFlock);
  escort(!!p.escort,layer.flock.time+dt,wind,p.pilot?T.MathUtils.clamp(p.bank,-1,1):turn,p.side-follow,p.pilot,p.effort??0,p.wildFlock,heading,pitch,look,roll,p.range,w/h,h,dt,chase,weather)
  canvas.dataset.escort=p.wildFlock||p.escort?'7':'0'
  canvas.dataset.wind=wind.label
  un.sidereal.value=hours*Math.PI/12+p.lon*Math.PI/180
  un.pitch.value=pitch
  const f=Math.tan(.66/2)
  un.optics.value.set(f*w/h,f)
  // Same bank, true FOV and eye as the actual third-person view. An older
  // cached camera module safely leaves the new uniform at its original zero.
  if(publicTeaching&&p.weather&&Number.isFinite(p.visualClearanceM)){
   cameraTools.fitGroundFan?.(un.nearFan.value,pitch,roll,f*w/h,f,p.visualClearanceM,un.handNear.value);
  }else un.nearFan.value.set(0,0);
  if(publicTeaching&&!alpine)nearby.update(u,v,dt)
  if(publicTeaching&&!alpine)study.update(p.lon,p.lat,Math.max(0,un.eye.value-sampleFloor(un.origin.value.x,un.origin.value.y)),dt,p.inspectFrame===true)
  const groveCount=visibleGroves(cells.array,codes,width,height,un.origin.value.x,un.origin.value.y,
   un.scaleUV.value.x,un.scaleUV.value.y,heading,pitch,roll,w/h,un.eye.value,1.12+1.45*density,alpine?(un.tatraReady.value?mountainOpen:null):groveCover,alpine)
  const clearance=p.manual?p.clearance:(alpine||p.descent>0?un.eye.value-localFloor:Infinity)
  const rootFloorReady=publicTeaching&&!alpine&&(p.displayMode==='detail'||p.displayMode==='large')&&clearance<27&&canopy?.active&&study.uniforms.studyBlend.value>.999&&un.publicEncoding.value.z>.999;
  const woodWeather=!steady&&publicTeaching&&!alpine&&(p.displayMode==='detail'||p.displayMode==='large')?weather:null;
  const nearCount=trees.update(groveCount,un.origin.value.x,un.origin.value.y,un.scaleUV.value.x,un.scaleUV.value.y,clearance,density,heading+look,pitch,roll,w/h,rootFloorReady,!!woodWeather)
  // Simulation weather belongs to the public lesson. Time is unscaled visual seconds.
  trees.measuredPines?.(publicTeaching&&!alpine&&canopy?.active&&(p.displayMode==='detail'||p.displayMode==='large')&&clearance<86&&canopy.code(un.origin.value.x,un.origin.value.y)>0,un.origin.value.x,un.origin.value.y,un.scaleUV.value.x,un.scaleUV.value.y,heading+look,pitch,roll,w/h,clearance,!weather?.rainMmH)
  trees.foliageWind?.(woodWeather,dt)
  if(nearCount!==lastNear){
   lastNear=nearCount;canvas.dataset.nearGroves=String(nearCount);canvas.dataset.nearTriangles=String(nearCount*8)
  }
  // Ground optics fade at the chase eye, not the bird: do not upload or bind a fully invisible bed.
  if(rootFloorReady&&un.eyeAGL.value<16){
   rootFloor??=trees.rootBed?.(un);rootFloor?.update(un.origin.value.x,un.origin.value.y,clearance,terrainRevision+':'+canopyRevision);
  }
  canopyLight?.release();
  village.update(p.lon,p.lat,heading);village.solarFootprint(layer.r,source===p.sun?p:{...p,sun:source});
  const walkHere=publicTeaching&&!alpine&&p.weather?.source==='teaching-simulation'&&p.lat>58.48665&&p.lat<58.50034&&p.lon>24.97827&&p.lon<25.01294&&un.eyeAGL.value<76&&un.publicEncoding.value.z>.999&&canvas.dataset.groundSurvey==='riisa-dtm5'
  if(walk){const parts=walk.update(p,un.eyeAGL.value,walkHere,terrainRevision,p.displayMode!=='speed'&&(p.displayMode==='detail'||p.displayMode==='large'||!saving||p.inspectFrame===true));canvas.dataset.boardwalk=parts?'etak-wood': ''}
  else if(walkHere&&!walkBusy&&!walkDead&&performance.now()>=walkRetryAt&&(!globalThis.maps||globalThis.maps.riisaGround)){
   walkBusy=true;import('./riisa-boardwalk.mjs').then(m=>{if(!walkDead){walk=m.riisaWalk(T,surface,sampleFloor,birdReceiver);mapReady()}}).catch(()=>{walkRetryAt=performance.now()+30000}).finally(()=>{walkBusy=false})
  }
  // Fixed modern study only. This layer illustrates low shrubs, not individual survey finds.
  const brushHere=publicTeaching&&!alpine&&!valleyActive&&clearance<68&&canopy?.active&&un.studyBlend.value>.999&&un.publicEncoding.value.z>.999&&canvas.dataset.groundSurvey==='riisa-dtm5'&&p.weather?.source==='teaching-simulation'&&canopy.code(un.origin.value.x,un.origin.value.y)>0;
  if(!brushHere&&thicketAbort){thicketAbort.abort();thicketAbort=null}
  if(brushHere)thicketIdle=0;else if(thicket){if(!thicketIdle)thicketIdle=performance.now();else if(performance.now()-thicketIdle>8000){thicket.dispose();thicket=null;delete canvas.dataset.thicket}}
  if(thicket){
   const n=thicket.update(15+18*un.origin.value.x,51+9*un.origin.value.y,clearance,heading+look,w/h,brushHere,terrainRevision+':'+canopyRevision+':'+Boolean(walk?.plantClear),p.displayMode==='speed'||saving,pitch,roll);
   if(n)canvas.dataset.thicket=String(n);else if(canvas.dataset.thicket)delete canvas.dataset.thicket;
  }else if(brushHere&&!thicketBusy&&!thicketDead&&performance.now()>thicketRetry&&(!globalThis.maps||globalThis.maps.forestThicket)&&
    [[0,0],[25,0],[-25,0],[0,25],[0,-25],[26,26],[-26,26],[26,-26],[-26,-26]].some(([x,y])=>{const u=un.origin.value.x+x/(18*58150),v=un.origin.value.y+y/(9*111195);return canopy.code(u,v)>1&&studyAt(u,v)===10})){
   const c=new AbortController();thicketAbort=c;thicketBusy=true;import('./passage-thicket.js').then(async m=>{if(c.signal.aborted)return;const field=await m.readBrushField(c.signal);if(!thicketDead&&!c.signal.aborted){thicket=m.forestThicket(T,surface,un,{canvas,floor:sampleFloor,soil:(u,v,r)=>{
     if(canopy.code(u,v)<2||studyAt(u,v)!==10||publicCover(u,v)!==10||survey.water(u,v)||street.roots?.(u,v)||village.roofAt(u,v,sampleFloor)!=null)return false;
     const lon=15+u*18,lat=51+v*9,rad=Math.min(3.4,r*1.46+.18);
     if(lon>24.97823&&lon<25.01302&&lat>58.48663&&lat<58.50036&&!walk?.plantClear?.(lon,lat,rad))return false;
     const du=rad/(18*58150),dv=rad/(9*111195);
     return [[u-du,v],[u+du,v],[u,v-dv],[u,v+dv]].every(([a,b])=>studyAt(a,b)===10&&publicCover(a,b)===10&&!survey.water(a,b));

    }},field);mapReady()}}).catch(()=>{if(!c.signal.aborted)thicketRetry=performance.now()+30000}).finally(()=>{if(thicketAbort===c)thicketAbort=null;thicketBusy=false});
  }
  if(canopyLight&&publicTeaching&&!alpine&&p.displayMode!=='speed'&&(!saving||p.displayMode!=='auto'||p.inspectFrame)&&study.uniforms.studyBlend.value>.999&&un.publicEncoding.value.z>.999)canopyLight.update(un.origin.value.x,un.origin.value.y,clearance,p.sun,weather,terrainRevision+":"+canopyRevision);
  if(alpine||valleyActive)canvas.dataset.houses='0'
  else{
   houses.setDrawRange(0,p.descent>.05?faces.length:shellCount)
   houses.instanceCount=townLots(lots.array,codes,width,height,un.origin.value.x,un.origin.value.y,
    un.scaleUV.value.x,un.scaleUV.value.y,heading,w/h,2.5+1.8*density,baseLot)
   if(houses.instanceCount){
    lots.clearUpdateRanges();lots.addUpdateRange(0,houses.instanceCount*4);lots.needsUpdate=true
   }
   canvas.dataset.houses=String(houses.instanceCount)
  }
  un.lowPass.value=alpine?1-T.MathUtils.smoothstep(un.eyeAGL.value,180,430):Math.max(p.descent??0,p.manual&&publicTeaching?1-T.MathUtils.smoothstep(un.eyeAGL.value,270,570):0)
  if(valleyActive)un.lowPass.value=Math.max(un.lowPass.value,1-T.MathUtils.smoothstep(un.eyeAGL.value,470,890))
  if(un.lowPass.value>.01){
   const sx=1/(alpine?174:1120),sy=1/(alpine?200:1000)
   contactOrigin.set(Math.round(u/sx*200)*sx/200,Math.round(v/sy*200)*sy/200)
   if(updateContact(contactOrigin.x,contactOrigin.y,cells.array,groveCount,lots.array,houses.instanceCount)){
    contact.needsUpdate=true
   }
  }else un.lowPass.value=0
  // The optional public lesson does not evaluate private positions or fetch remote bird data.
  // Use the bird's true geodetic anchor, not the offset third-person camera origin.
  let visitors=0,hunterCount=0;
  if(publicTeaching&&!alpine&&(p.manual||p.habitatCamera)&&weather&&up>=-.064&&Math.floor(p.lat)===58&&Math.floor(p.lon)===24){
   // The normal night flight and private paths do not fetch even the tiny ecological predicate.
   if(!marshTest&&!marshLoading&&performance.now()>=marshRetryAt){
    marshLoading=true;import('./passage-flyway.mjs').then(m=>{if(!disposed)marshTest=m})
     .catch(()=>{marshRetryAt=performance.now()+60000}).finally(()=>{marshLoading=false;if(marshTest)wildlifeReady()})
   }
   const agl=subjectHeight-sampleFloor(birdU,birdV);
   const pass=marshTest?.riisaPassage(p.lat,p.lon,p.ms,up,weather,agl),hunter=marshTest?.riisaRaptor?.(p.lat,p.lon,p.ms,up,weather,agl,study.sample)
   if((pass||hunter)&&!marshFlock&&!marshLoading&&performance.now()>=marshRetryAt){
    marshLoading=true;import('./passage-flyway.js').then(m=>{if(!disposed)marshFlock=m.wetlandFlock(layer,wildlifeReady)})
      .catch(()=>{marshRetryAt=performance.now()+60000}).finally(()=>{marshLoading=false;if(marshFlock)wildlifeReady()})
   }
   if(marshFlock){const groundAt=(east,north)=>sampleFloor(birdU+.001*east*un.scaleUV.value.x,birdV+.001*north*un.scaleUV.value.y);
    visitors=marshFlock.draw(pass,chase,groundAt,subjectHeight,heading,p.manual?p:null,dt);
    hunterCount=marshFlock.drawRaptor?.(hunter,chase,groundAt,subjectHeight,heading,p.manual?p:null,dt)??0
   }
  }else if(marshFlock){marshFlock.draw(null);marshFlock.drawRaptor?.(null)}
  if(hunterCount){if(!canvas.dataset.meadowRaptor)canvas.dataset.meadowRaptor='1'}else if(canvas.dataset.meadowRaptor)delete canvas.dataset.meadowRaptor
  if(visitors){if(+canvas.dataset.wetlandBirds!==visitors)canvas.dataset.wetlandBirds=String(visitors)}
  else if(canvas.dataset.wetlandBirds)delete canvas.dataset.wetlandBirds
  const birdSun=cloudDirectRatio(weather,un.eye.value);
  if(thicket&&brushHere)thicket.lighting(subjectDome,birdSun);
  const env=weather&&subjectDome.ready&&layer.acceptsDomeLight?subjectDome:null;
  if(env){
   env.blend=1-T.MathUtils.smoothstep(up,.045,.24);
   // The daylight hemisphere uses about 1.25 linear light units while this
   // LUT integrates to ~0.14 (luminance); match those exposure conventions,
   // rather than making a second key light or independently lifting blacks.
   env.scale=9*(.72+.28*birdSun);
   un.flockIrradiance.value=1+env.blend*(Math.min(1,env.scale*env.y/1.25)-1);
  }else un.flockIrradiance.value=1;
  gooseShadow.stage(publicTeaching&&p.manual,p.clearance,birdSun*(optics.ridge?.weights[0].value??1));
  optics.begin(p,heading,w,h,birdSun,env,saving)
  layer.draw({w,h,alt:1140,dt,drift:p.escort?wind.cross/95:0,steer:bank,lift:p.pilot?.boost?1:p.effort??0,coast:!!p.pilot&&!p.pilot.boost&&p.pilot.aligned&&p.effort<0,hover:false,yaw:p.yaw,look,pitch,hour:5.2+day*4,solar:un.sun.value,skyDome:env,flightPose:p.manual?p:null,sunTransmission:birdSun,follow,roll,side:p.side,rangeScale:p.range,chase})
  optics.finish()
  const geographic=(survey.water(u,v)?names[80]:!alpine&&names[studyAt(u,v)||nearby.sample(u,v)])||coverAt(p)
  if(valleyReady){
   // This is the player's geographic position, not the orbiting eye position.
   const local=valleyTerrain.sceneHabitat?.(valleyFrame,u,v,geographic,grain)
   p.sceneHabitat=local||null
   if(local)return local.label
  }else if(p.sceneHabitat)delete p.sceneHabitat
  return geographic
 }
 // The detailed chart may borrow the published teaching raster; before readiness or after exit it uses its existing loader.
 let landingSource=null,landingLoad=null
 const U=a=>(a-15)/18,V=b=>(b-51)/9;
 const siteEvidence={publicManual:publicTeaching,codeAt:(a,b)=>study.sample(a,b),
  waterAt:(a,b)=>survey.coversFloor?.(U(a),V(b))?!!survey.water(U(a),V(b)):null,
  floorAt:(a,b)=>survey.coversFloor?.(U(a),V(b))?sampleFloor(U(a),V(b)):null,
  clearAt:(a,b,r)=>landingSource?.walkPlantClear(a,b,r)&&village.roofAt(U(a),V(b),sampleFloor)==null&&
   !street.roots?.(U(a),V(b))&&trees.field.around(U(a),V(b),r+1.5).length===0};
 const landingArea=(lon,lat,pilot)=>{
  if(!publicTeaching||alpine||canvas.dataset.groundSurvey!=='riisa-dtm5'||study.uniforms.studyBlend.value<.999||!canopy.active)return false
  const pad=Math.hypot((lon-24.986125)*58120,(lat-58.486291666667)*111195)
  return pad<=75&&!(pilot?.stopover&&pilot.altitude-pilot.stopover.floor<2&&pad>30)
 }
 const restSite=(lon,lat,yaw,pilot)=>landingArea(lon,lat,pilot)?landingSource?.check(siteEvidence,lon,lat,yaw):null
 const groundTick=(p,c,dt)=>landingSource.step(p,c,dt,restSite)
 const restFlight=pilot=>{
  if(pilot.stopover&&landingSource)return groundTick // lets an invalidated approach go around smoothly
  if(!landingArea(pilot.lon,pilot.lat,pilot))return null
  if(!landingLoad)landingLoad=Promise.all([import('./ground-flight.mjs'),import('./riisa-field-guide.mjs'),import('./riisa-boardwalk.mjs')]).then(([motion,guide,walk])=>{
   if(!disposed&&motion.stopoverStep&&motion.restClearance&&guide.surveyedRestSite&&walk.walkPlantClear)landingSource={step:motion.stopoverStep,clearance:motion.restClearance,check:guide.surveyedRestSite,walkPlantClear:walk.walkPlantClear}
  }).catch(()=>{})
  return landingSource&&layer.readyToRest?.()?groundTick:null
 }
 return {render,coverAt,codes,width,height,restFlight,get studyClasses(){return study.classes},flockGround:publicTeaching?solidAt:null,
  // All lengths in metres; sweep receives offsets from the geographic bird (east/up/north).
  moveForest:forest.move,
  treeSweep:trees.sweep,flockTimber:publicTeaching?forestQueries.makeFlockTimber?.(trees.field,sampleFloor,alpine):null,
  dispose(){
  disposed=true;thicketDead=true;thicketAbort?.abort();thicket?.dispose();walkDead=true;walk?.dispose();alpCover.dispose();trees.disposeWind?.();trees.disposePines?.();optics.dispose();gooseShadow.dispose();rootFloor?.dispose();straw?.dispose();canopyLight?.dispose();landSheet.dispose();marshFlock?.dispose();survey.dispose();village.dispose();siteMap?.dispose();dome.dispose();probes.clear();if(probe)probe.width=probe.height=1
  contact.dispose();street.dispose();nearby.dispose();study.dispose();cropVeto?.dispose();canopy?.dispose()
  detail.dispose();layer.clear()
  layer.scene.traverse(o=>{o.geometry?.dispose();o.material?.dispose()})
  for(const t of [dem,materials,woodland,grainMap,biomes,mask])t?.dispose()
  layer.r.dispose()
 }}
}
