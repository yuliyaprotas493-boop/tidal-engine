// Optional, synthesized sound design. No field recordings, calibration or animal calls.
// Geometry alone is not evidence of wind, rain, habitat occupancy or historical sound.
const unit=x=>Math.max(0,Math.min(1,x)),num=x=>Number.isFinite(x)?x:0
const empty=()=>({air:0,foliage:0,ripple:0,rain:0,windPan:0,leafHz:2300})
export function acousticScene(p,cover,simulation){
 const v=empty()
 if(!p||!simulation)return v
 // Manual flight speed is m/s; recorded route.speed is km/h over ground, not airspeed.
 const speed=p.manual?unit(num(p.speed)/45):0
 const w=p.weather?.source==='teaching-simulation'?p.weather:null
 v.air=.13*Math.pow(speed,.75)
 if(!w)return v
 const east=num(w.windEastMps),north=num(w.windNorthMps),mean=Math.hypot(east,north),gust=Math.max(mean,num(w.gustMps))
 const breeze=unit((mean-0.4)/10),bursts=unit((gust-mean)/6)
 const agl=Number.isFinite(p.visualClearanceM)?p.visualClearanceM:p.clearance
 const low=Number.isFinite(agl)?1/(1+Math.pow(Math.max(0,agl)/32,1.65)):0
 const local=p.sceneHabitat?.source==='generated-ravine'?p.sceneHabitat:null
 // In the 19–27 km transition, mix the two sources at the same weight as the visual terrain.
 if(local)cover=local.geographic
 let wooded=cover==='森林'?1:cover==='灌丛'?.64:cover==='草地'||cover==='湿地'?.25:cover==='农田'?.15:0
 let water=cover==='水面'?1:cover==='湿地'?.18:0
 if(local){const t=unit(local.blend);water+=(unit(local.water)-water)*t;wooded+=((local.wooded==null?wooded*(1-local.water):unit(local.wooded))-wooded)*t}
 const heading=num(p.yaw)+num(p.side)
 // Weather is the direction air travels TO; sound of incoming wind lies upwind.
 v.windPan=mean>0?-.52*(east*Math.cos(heading)-north*Math.sin(heading))/mean*breeze:0
 v.air+=.073*breeze
 v.foliage=low*wooded*(.14*breeze+.065*bursts)*breeze**.3
 v.ripple=low*water*.13*breeze**.65 // small wind-driven surface, not surf on every lake
 const rain=unit(Math.log1p(Math.max(0,num(w.rainMmH)))/Math.log(11))
 v.rain=low*rain*(.05+.13*wooded+.055*water) // only local patter, not rain at altitude
 v.leafHz=1800+1300*wooded-600*unit(num(w.wetness))
 return v
}
// The graph runs only at user request; all buffers/smoothing operate on audio time.
// Standard Web Audio nodes; no worklet, downloaded samples, timers, or RAF-rate writes.
export function acousticGraph(ctx,seed=0x64a0){
 const gain=(value=0)=>{const n=ctx.createGain();n.gain.value=value;return n}
 const filter=(type,hz,q=.62)=>{const n=ctx.createBiquadFilter();n.type=type;n.frequency.value=hz;n.Q.value=q;return n}
 const random=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296}
 const master=gain(),pan=ctx.createStereoPanner?.()||gain(1),sources=[],last=new Map()
 const smooth=(param,value,tau)=>{if(last.has(param)&&Math.abs(last.get(param)-value)<.001)return;last.set(param,value);param.setTargetAtTime(value,ctx.currentTime,tau)}
 master.connect(ctx.destination);pan.connect(master)
 const specs=[
  ['air',145,1150,1],['foliage',900,3500,1],['ripple',280,1750,0],['rain',1000,5500,0]
 ]
 const voices=specs.map(([id,lo,hi,directional],k)=>{
  const src=ctx.createBufferSource(),env=gain(),hp=filter('highpass',lo),lp=filter('lowpass',hi)
  const sr=Math.min(ctx.sampleRate,24000),len=Math.round(sr*(3.73+k*.41)),b=ctx.createBuffer(1,len,sr),a=b.getChannelData(0),phase=[random(),random(),random()]
  const envelope=i=>{
   const t=i/len*2*Math.PI
   const wave=(n,j)=>(1+Math.sin(n*t+2*Math.PI*phase[j]))*.5
   const swell=wave(2+k,0)*.53+wave(5+k,1)*.32+wave(9+k,2)*.15
   return k===0?.47+.53*swell:k===1?.08+1.7*swell**2:k===2?.015+1.6*swell**4:.3+.4*swell
  }
  let pat=0,next=0,level=envelope(0),slope=0
  for(let i=0;i<len;i++){
   // Sub-Hz swells need not run three trigonometric functions per audio sample.
   if(!(i&127)){level=envelope(i);slope=(envelope(i+128)-level)/128}
   let env=level;level+=slope
   if(k===1||k===3){if(i>=next){pat=random()**2;next=i+Math.round(sr*((k===1?.014:.008)+random()*(k===1?.095:.052)))}pat*=k===1?.997:.994;env+=pat*(k===1?.35:.72)}
   a[i]=(random()*2-1)*env
  }
  // Silence the splice over 12 ms; the four sources have unequal periods and onsets.
  const edge=Math.round(.012*sr)
  for(let i=0;i<edge;i++){a[i]*=i/edge;a[len-1-i]*=i/edge}
  src.buffer=b;src.loop=true;src.connect(hp).connect(lp).connect(env).connect(directional?pan:master)
  src.start(0,b.duration*phase[0]);sources.push(src)
  return {id,env,lp}
 })
 let open=null
 return {
  gate(on){if(open===on)return;open=on;smooth(master.gain,on?.68:0,.045)},
  scene(p,cover,simulation){
   const v=acousticScene(p,cover,simulation)
   for(const voice of voices)smooth(voice.env.gain,v[voice.id],voice.id==='air'?.32:.85)
   smooth(voices[1].lp.frequency,v.leafHz,.75)
   if(pan.pan)smooth(pan.pan,v.windPan,.42)
  },
  dispose(){for(const n of sources)n.stop();master.disconnect()}
 }
}
