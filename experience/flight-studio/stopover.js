import {pose} from './circuit.mjs'
import * as T from 'three'
import {copyRig} from './flock.js'

// 个体短步移动，轮流抬头。仅为行为演示，不代表实测时间预算。
export function stopover(scene,asset){
 const root=new T.Group(),birds=[]
 scene.add(root)
 const soil=new T.Mesh(new T.CircleGeometry(54,96),new T.MeshStandardMaterial({color:0x69704a,roughness:1}))
 soil.position.z=-14;soil.rotation.x=-Math.PI/2;root.add(soil)
 const vertices=[],color=[]
 let seed=919
 function random(){seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296}
 for(let j=0;j<19000;j++){
  let x=random()*10-5,z=random()*7-3.5
  z+=j%2?4:-4
  const h=.018+.053*random(),tone=.63+.37*random()
  vertices.push(x-.006,0,z,x+.005,0,z,x+.013,h,z+.009)
  color.push(.048,.062,.022,.048,.062,.022,.32*tone,.35*tone,.106*tone)
 }
 const geo=new T.BufferGeometry()
 geo.setAttribute('position',new T.Float32BufferAttribute(vertices,3));geo.setAttribute('color',new T.Float32BufferAttribute(color,3))
 const blades=new T.Mesh(geo,new T.MeshStandardMaterial({vertexColors:true,side:T.DoubleSide}))
 root.add(blades)
 const shade=new T.Mesh(new T.CircleGeometry(1,32),new T.MeshBasicMaterial({color:0x202312,transparent:true,opacity:.34,depthWrite:false}))
 for(let i=0;i<7;i++){
  const body=copyRig(asset.scene),m=new T.AnimationMixer(body),group=new T.Group()
  group.add(body);root.add(group)
  const clips=['Stand','Graze','WalkGround','FlightBeat','FlightGlide'].map(k=>m.clipAction(asset.animations.find(c=>c.name===k)))
  clips[0].play();m.update(0)
  body.position.y+=.006-new T.Box3().setFromObject(body,true).min.y
  const {x,z}=pose(0,i);group.position.set(x,0,z)
  const shadow=shade.clone();shadow.rotation.x=-Math.PI/2;shadow.scale.set(.245,.106,1);shadow.position.y=.003;root.add(shadow)
  birds.push({group,m,clips,last:0,i,shadow,offset:0})
 }
 const target=new T.Vector3()
 let time=0
 return {
  target,wide:0,
  update(dt){
   time+=dt
   target.set(0,0,0)
   let feed=0,walk=0,aloft=0
   const lead=pose(time,0)
   for(const p of birds){
    const {i,group,m,clips,shadow}=p
    const q=pose(time,i),next=q.action
    if(next!==p.last){
     clips[p.last].fadeOut(.3)
     clips[next].reset().fadeIn(.3).play()
     p.last=next
    }
    if(next===1)feed++
    if(next===2)walk++
    if(q.air>.1)aloft++
    p.offset+=(next===2&&lead.stage==='草地停歇' ? .11:0)*dt
    p.offset*=Math.exp(-dt*(lead.stage==='草地停歇' ? .4:2))
    group.position.set(q.x+p.offset,q.y,q.z)
    group.rotation.set(q.bank,q.yaw,0,'YXZ')
    shadow.position.set(group.position.x,.003,q.z)
    shadow.rotation.z=q.yaw
    shadow.scale.set(.245+.08*q.air,.106+.19*q.air,1)
    target.add(group.position)
    m.update(dt*(.87+.041*i))
   }
   target.multiplyScalar(1/birds.length)
   this.wide=Math.max(...birds.map(p=>p.group.position.distanceTo(target)))
   shade.material.opacity=.34/(1+target.y*2)
   return '行为模拟 · '+lead.stage+' · '+(aloft?aloft+' 只在空中':feed+' 只啄草 · '+walk+' 只移步 · '+(7-feed-walk)+' 只抬头')
  },
  dispose(){
   scene.remove(root)
   for(const p of birds){p.m.stopAllAction();p.group.traverse(n=>n.skeleton?.dispose())}
   for(const n of [soil,blades,shade]){n.geometry.dispose();n.material.dispose()}
  }
 }
}
