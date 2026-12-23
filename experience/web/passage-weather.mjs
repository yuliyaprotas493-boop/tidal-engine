// Illustrative, deterministic atmosphere for public lessons and simulated free flight.
// Not a weather service, 2014 observation, bird measurement, or model of past weather.
// Axis conventions: x east, y north; wind points TOWARD the named compass direction.
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v))
const smooth=(a,b,x)=>{const t=clamp((x-a)/(b-a),0,1);return t*t*(3-2*t)}
// Optical depth per kilometre along a ground-terminating segment in the
// PUBLIC simulated atmosphere. MOR: a collimated beam has 5% transmission
// after one visibility range. Approximate the low layer by an exponential;
// average the inverse ranges along the segment, rather than sample one height.
// Evaluated once per frame, never in the ground shader per fragment.
export function groundPathExtinction(w,eyeAboveGroundM){
 const aloft=1/Math.max(1,w.airVisibilityKm),base=1/Math.max(.38,w.visibilityKm);
 const q=Math.max(0,eyeAboveGroundM)/Math.max(15,w.fogDepthM);
 const weight=q<1e-5?1-.5*q:-Math.expm1(-q)/q;
 return -Math.log(.05)*(aloft+(base-aloft)*weight);
}
const ref=Date.UTC(2014,8,30),rad=Math.PI/180
function field(t,x,z){
 // An occluding moist band moves east-northeast; the western rear gradually
 // dries out. Two wavelengths avoid synchronized weather across the globe.
 const front=.58*Math.cos((x*.89+z*.38-29*t)/94)+.27*Math.sin((z*.93-x*.23-9*t)/70+.82)
     +.15*Math.cos((x*.25+z*.76-7*t)/28-.61)
 const cloud=smooth(-.75,.78,front),precip=smooth(.32,.88,front)
 return {front,cloud,rain:precip*precip*4.8}
}
export function teachingWeather(lat,lon,utcMs,sunUp,publicSimulation){
 if(!publicSimulation||![lat,lon,utcMs,sunUp].every(Number.isFinite)||Math.abs(lat)>90)return null
 const t=(utcMs-ref)/3600000,x=(lon-26)*111.2*Math.cos(58*rad),z=(lat-59)*111.2
 const q=field(t,x,z),prev=field(t-.75,x,z),earlier=field(t-2,x,z)

 // Sky cover and rain are linked but not identical. Surface wetness retains
 // upstream time history, so a cloud break does not instantly dry the land.
 const moisture=clamp((q.rain*.41+prev.rain*.39+earlier.rain*.20)/3.45,0,1)
 const cover=.08+.89*q.cloud
 const f=.39, g=.26, pa=.002*z, pb=.003*x;
 const e=4.8+2.7*Math.cos(f*t+pa)+1.3*Math.cos(g*t+pb);
 const n=2.0+2.1*Math.sin(f*t+pa)+1.25*Math.sin(g*t+pb);
 const speed=Math.hypot(e,n)
 const driftEastKm=-3.6*(4.8*t+2.7*(Math.sin(f*t+pa)-Math.sin(pa))/f+1.3*(Math.sin(g*t+pb)-Math.sin(pb))/g)
 const driftNorthKm=-3.6*(2*t+2.1*(Math.cos(pa)-Math.cos(f*t+pa))/f+1.25*(Math.cos(pb)-Math.cos(g*t+pb))/g)
 const haze=(1-smooth(.2,1.36,speed/5))*(1-smooth(-.02,.22,sunUp))*(.12+.88*moisture)
 // A shallow illustrative radiation-fog layer can form in calm, damp air.
 // Cloud base is a regional synthetic elevation above sea level; fog depth is above local ground.
 // Visibility below it differs from visibility above it; no station observation.
 const airVisibilityKm=clamp(52-25*q.cloud-12*Math.sqrt(q.rain/4.8)-8*haze,4.5,60)
 const corridor=.65+.35*Math.sin(x*.010+z*.006)*Math.cos(z*.013)
 const cooling=1-smooth(-.14,.12,sunUp),calm=1-smooth(2.4,5.8,speed)
 const lowMist=smooth(.18,.68,corridor*(.46+.54*moisture)*cooling*calm)
 const visibilityKm=1/(1/airVisibilityKm+1.55*lowMist),fogDepthM=35+130*lowMist
 return {source:'teaching-simulation',windEastMps:e,windNorthMps:n,driftEastKm,driftNorthKm,
   gustMps:speed*(1.14+.31*q.cloud),cloudCover:cover,wetness:moisture,rainMmH:q.rain,
   visibilityKm,airVisibilityKm,fogDepthM,
   cloudBaseM:clamp(1850-1160*q.cloud-165*haze,380,2300),monthUTC:new Date(utcMs).getUTCMonth()+1}
}


// Public authored field exercise, not observed flight. Anchors checked on the
// local WorldCover-2021 58-24 tile (10 forest, 90 wetland, 80 open water).
export function riisaLesson(wet=false){
 const t=wet?Date.UTC(2014,8,21,9):Date.UTC(2014,9,5,9,45);
 return [[0,58.488100,24.987600],[19,58.489000,24.982333],[35,58.4900,24.980330],
  [54,58.492333,24.976333],[75,58.494200,24.972500]].map(([sec,lat,lon])=>({time:new Date(t+sec*1000),lat,lon,height:null}));
}

// Direct sunlight available to objects below the public lesson's cloud deck.
// Same areal cover/rain response as woodland; not a per-cloud shadow or an observation.
export function cloudDirectRatio(weather,altM){
 if(weather?.source!=='teaching-simulation'||!Number.isFinite(altM)||!Number.isFinite(weather.cloudBaseM)||!Number.isFinite(weather.cloudCover)||!Number.isFinite(weather.rainMmH))return 1
 const cover=smooth(.37,.90,weather.cloudCover)*(.89+.11*clamp(weather.rainMmH/4.8,0,1))
 const below=1-smooth(weather.cloudBaseM-80,weather.cloudBaseM+150,altM)
 return 1-.88*cover*below
}

// Near-water gravity-wave slopes, not measured waves or historical water levels.
// Two fixed EN axes; splitting the local wind between them avoids rotating a
// whole kilometre of wave phase when the wind changes. The odd sine coefficient
// reverses propagation continuously through a lull. Visual time is in seconds,
// independent of the route's calendar speed (a paused frame never advances).
export function riverWaveState(east,north,seconds,out){
 const speed=Math.hypot(east,north)
 if(!(speed>.05)||!Number.isFinite(seconds)||!Number.isFinite(speed))return out.set(0,0,0,0)
 const a=.9238795325,b=.3826834324
 const e=(east*a+north*b)/speed,n=(-east*b+north*a)/speed
 const gain=.043*smooth(.05,6.5,speed)
 // Deep-water gravity-wave dispersion. Wavelengths 1.44 and 0.91 m;
 // amplitude is illustrative, not an inference about channel depth.
 const t=seconds, A=t*Math.sqrt(9.81*4.35), B=t*Math.sqrt(9.81*6.90)
 return out.set(gain*Math.abs(e)*Math.cos(A),gain*e*Math.sin(A),
                gain*.74*Math.abs(n)*Math.cos(B),gain*.74*n*Math.sin(B))
}
