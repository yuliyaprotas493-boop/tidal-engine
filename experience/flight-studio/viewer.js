import {profiles} from './ecology.mjs'
import {stopover} from './stopover.js'
let rest=null
import * as T from 'three'
import {GLTFLoader} from './lib/GLTFLoader.js'
const el=id=>document.getElementById(id), list=[
['white-fronted-goose','白额雁',Math.PI],['barnacle-goose','白颊黑雁',-Math.PI/2],
['white-stork','白鹳'],['caspian-tern','红嘴巨燕鸥'],['wood-stork','美洲木鹳'],
['rough-legged-hawk','毛脚鵟'],['red-kite','红鸢'],['short-toed-eagle','短趾雕'],['long-legged-buzzard','棕尾鵟']]
const labels={Graze:'啄草',WalkGround:'行走',Stand:'站立',BankTurn:'原转弯',Flap:'原振翅',Glide:'原滑翔',Bank:'原转弯',Wingbeat:'原振翅',Alert:'警戒',Forage:'觅食',TactileSweep:'触探',Plunge:'俯冲',ThermalSoar:'热气流盘旋',SettleToAlert:'收翼警戒',FormationCompanion_Bank:'原转弯',FormationCompanion_Glide:'原滑翔',NightFlight_Wingbeat:'原振翅',FlightBeat:'振翅',FlightGlide:'滑翔',FlightBank:'转弯',TailRudder:'尾舵',Hover:'悬停',WindHover:'迎风悬停'}
const scene=new T.Scene(),cam=new T.PerspectiveCamera(31,1,.01,220),r=new T.WebGLRenderer({antialias:true,alpha:true})
r.toneMapping=T.AgXToneMapping;r.toneMappingExposure=1.15;document.body.prepend(r.domElement)
function resize(){cam.aspect=innerWidth/innerHeight;cam.updateProjectionMatrix();r.setPixelRatio(Math.min(devicePixelRatio,1.75));r.setSize(innerWidth,innerHeight)}
resize();window.onresize=resize
scene.add(new T.HemisphereLight(0xe4f0ff,0xe4d1bf,1.18))
for(const [x,y,z,color,p] of [[4,5,2,0xffebcf,2.1],[-3,3,-4,0xc4e3ff,1.68]]){
 const l=new T.DirectionalLight(color,p);l.position.set(x,y,z);scene.add(l)
}
const loader=new GLTFLoader(),sel=el('species'),acts=el('action')
list.forEach(([id,n],i)=>sel.add(new Option(n,i)))
let data,mix,anim,model,playing=true,seq=0,angle,pitch,zoom,drag,dirty=true
let preset=0
el('view').onclick=()=>{
 const views=[[.59,.56,1],[.01,1.5,1],[1.36,.14,.84],[.4,-1.2,1]]
 preset=(preset+1)%views.length
 ;[angle,pitch,zoom]=views[preset]
 dirty=true
}
function reset(){preset=0;angle=.59;pitch=.56;zoom=1;dirty=true}
function play(on){playing=on;el('play').textContent=on?'暂停':'播放';dirty=true}
function motion(){
 if(!data)return
 mix.stopAllAction()
 anim=mix.clipAction(data.animations.find(c=>c.name===acts.value));anim.reset().play();mix.update(0);dirty=true
}
function release(obj){
 obj.traverse(n=>{n.geometry?.dispose();n.skeleton?.dispose();for(const m of [].concat(n.material||[])){Object.values(m).forEach(t=>t?.isTexture&&t.dispose());m.dispose()}})
}
async function load(i,ground=false){
 if(rest){rest.dispose();rest=null}
 el('rest').textContent=ground?'返回单鸟':'雁群停歇'
 for(const id of ['action','phase','view'])el(id).hidden=ground

 const epoch=++seq,[id,n,yaw=0]=list[i]
 document.body.dataset.ready='';el('title').textContent=n;el('tag').textContent='载入中…'
 const d=await loader.loadAsync('models/'+id+'.glb')
 if(epoch!==seq){release(d.scene);return}
 if(data){scene.remove(model);mix.stopAllAction();release(data.scene)}
 data=d;model=new T.Group();scene.add(model);model.add(d.scene);d.scene.rotation.y+=yaw
 d.scene.traverse(o=>{if(o.isSkinnedMesh)o.frustumCulled=false})
 mix=new T.AnimationMixer(d.scene)
 acts.replaceChildren()
 for(const c of [...d.animations].sort((a,b)=>Number(b.name.startsWith('Flight'))-Number(a.name.startsWith('Flight'))))acts.add(new Option(labels[c.name]||c.name,c.name))
 acts.value='FlightGlide';motion();model.updateMatrixWorld(true)
 const box=new T.Box3().setFromObject(model,true)
 model.scale.setScalar(2/Math.max(.01,...box.getSize(new T.Vector3()).toArray()))
 model.position.copy(box.getCenter(new T.Vector3())).multiplyScalar(-model.scale.x)
 acts.value='FlightBeat';motion();reset()
 el('tag').textContent=(i<6?'原骨架修订':'新建原型')+' · '+d.animations.length+' 个动作'
 el('habitat').textContent=profiles[id].slice(1,4).join(' · ')+'（代表性环境）'
 if(ground){
  mix.stopAllAction();model.visible=false
  d.scene.rotation.y-=yaw
  rest=stopover(scene,d);el('rate').value='1';play(true)
  el('tag').textContent=rest.update(0)
 }
 document.body.dataset.ready=id
}
sel.onchange=()=>load(+sel.value).catch(e=>el('tag').textContent=String(e))
acts.onchange=motion;el('home').onclick=reset;el('play').onclick=()=>play(!playing)
el('phase').oninput=e=>{if(anim){play(false);anim.time=e.target.value/1000*anim.getClip().duration;mix.update(0)}}
const c=r.domElement
c.onpointerdown=e=>{c.setPointerCapture(e.pointerId);drag=[e.clientX,e.clientY]}
c.onpointerup=c.onpointercancel=()=>drag=null
c.onpointermove=e=>{if(drag){angle-=(e.clientX-drag[0])*.01;pitch=T.MathUtils.clamp(pitch+(e.clientY-drag[1])*.01,-1.54,1.54);drag=[e.clientX,e.clientY];dirty=true}}
c.onwheel=e=>{zoom=T.MathUtils.clamp(zoom*Math.exp(.001*e.deltaY),.28,2.3);dirty=true}
const clock=new T.Clock()
function draw(){
 const dt=Math.min(.08,clock.getDelta())
 if(!playing&&!dirty)return
 if(rest){el('tag').textContent=rest.update(playing?dt*+el('rate').value:0)}
 else if(playing&&anim){mix.update(dt*+el('rate').value);el('phase').value=anim.time/anim.getClip().duration*1000}
 cam.position.setFromSphericalCoords((rest?Math.max(5,rest.wide*2.35):3.25)*zoom/Math.min(1,cam.aspect*.74),Math.PI/2-pitch,rest?angle-.46:angle);if(rest)cam.position.add(rest.target)
 cam.lookAt(rest?.target.x||0,(rest?.target.y||0)+(rest?.23:0),rest?.target.z||0)
 r.render(scene,cam);dirty=false
}
window.addEventListener('resize',()=>dirty=true)
function meadow(){sel.value='1';load(1,true).catch(e=>el('tag').textContent=String(e))}
el('rest').onclick=()=>rest?sel.onchange():meadow()
r.setAnimationLoop(draw)
if(location.search.includes('rest=1'))meadow()
else sel.onchange()
