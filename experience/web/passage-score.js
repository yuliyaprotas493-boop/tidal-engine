// The two original Atlas arrangements. No private source, streaming service or remote audio URL.
const FILES={sun:'bgm-sunshine-loop.ogg',home:'bgm-escort-v3.ogg'}
export function flightScore({create=src=>new Audio(src),source=k=>location.protocol==='file:'?(globalThis.maps?.musicSidecar?'./tidal-music/'+FILES[k]:null):'../atlas/web/'+FILES[k],notify=()=>{}}={}){
 const tracks=new Map();let selected=null,automatic='sun',override=null,gate=false,anim=0,generation=0,failed=null
 function halt(){cancelAnimationFrame(anim);anim=0;for(const a of tracks.values()){a.volume=0;a.pause()}}
 function apply(){
  const goal=gate?(override||automatic):null
  if(selected===goal)return
  const token=++generation;selected=goal;failed=null
  if(!goal){halt();notify(null);return}
  const url=source(goal);if(!url){failed=goal;notify(goal,false);return}
  if(!tracks.has(goal)){const a=create(url);a.loop=true;a.preload='none';a.volume=0;tracks.set(goal,a)}
  const current=tracks.get(goal);const starts=new Map([...tracks].map(([k,a])=>[k,a.volume]))
  // This call remains inside the original click/keypress on first activation.
  try{Promise.resolve(current.play()).then(()=>{if(token===generation)notify(goal,true)},()=>{if(token===generation){failed=goal;halt();notify(goal,false)}})}catch{failed=goal;halt();notify(goal,false);return}
  const t0=performance.now();cancelAnimationFrame(anim)
  function mix(t){if(token!==generation||failed)return;const u=Math.max(0,Math.min(1,(t-t0)/700))
   for(const [k,a] of tracks){const end=k===goal?.28:0;a.volume=starts.get(k)+(end-starts.get(k))*u;if(u===1&&!end)a.pause()}
   if(u<1)anim=requestAnimationFrame(mix);else anim=0}
  anim=requestAnimationFrame(mix)
 }
 return {
  gate(on){gate=!!on;apply()},
  scene(sunUp,escorting,localHour){automatic=!escorting&&sunUp>0&&localHour>=6&&localHour<17?'sun':'home';apply()},
  next(){override=(override||automatic)==='home'?'sun':'home';apply()},
  reset(){override=null;apply()},
  get key(){return selected},get failed(){return failed}
 }
}
