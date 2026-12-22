import * as T from 'three'
import {copyRig} from './flock.js'

// 个体短步移动，轮流抬头。仅为行为演示，不代表实测时间预算。
export function stopover(scene,asset){
 const root=new T.Group(),birds=[]
 scene.add(root)
 const sites=[[-1.14,.18],[-.23,.57],[.81,.31],[1.38,-.36],[-.62,-.55],[.21,-.46],[-1.58,-.66]]
 const soil=new T.Mesh(new T.CircleGeometry(4.8,96),new T.MeshStandardMaterial({color:0x69704a,roughness:1}))
 soil.rotation.x=-Math.PI/2;root.add(soil)
 const vertices=[],color=[]
 let seed=919
 function random(){seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296}
 for(let j=0;j<19000;j++){
  const x=random()*8-4,z=random()*6-3
  if(x*x+z*z>21)continue
  const h=.018+.053*random(),tone=.63+.37*random()
  vertices.push(x-.006,0,z,x+.005,0,z,x+.013,h,z+.009)
  color.push(.048,.062,.022,.048,.062,.022,.32*tone,.35*tone,.106*tone)
 }
 const geo=new T.BufferGeometry()
 geo.setAttribute('position',new T.Float32BufferAttribute(vertices,3));geo.setAttribute('color',new T.Float32BufferAttribute(color,3))
 const blades=new T.Mesh(geo,new T.MeshStandardMaterial({vertexColors:true,side:T.DoubleSide}))
 root.add(blades)
 const shade=new T.Mesh(new T.CircleGeometry(1,32),new T.MeshBasicMaterial({color:0x202312,transparent:true,opacity:.34,depthWrite:false}))
 for(const [i,[x,z]] of sites.entries()){
  const body=copyRig(asset.scene),m=new T.AnimationMixer(body),group=new T.Group()
  group.add(body);root.add(group)
  const clips=['Stand','Graze','WalkGround'].map(k=>m.clipAction(asset.animations.find(c=>c.name===k)))
  clips[0].play();m.update(0)
  body.position.y-=new T.Box3().setFromObject(body,true).min.y
  group.position.set(x,0,z)
  const shadow=shade.clone();shadow.rotation.x=-Math.PI/2;shadow.scale.set(.245,.106,1);shadow.position.y=.003;group.add(shadow)
  birds.push({group,m,clips,last:0,i,x,z})
 }
 let time=0
 return {
  update(dt){
   time+=dt
   const watch=Math.floor(time/3.4)%birds.length
   let feed=0,walk=0
   for(const p of birds){
    const {i,group,m,clips}=p
    const phase=(time+i*3.72)%14
    const next=i===watch?0:phase<8?1:phase<10.6?2:0
    if(next!==p.last){
     clips[p.last].fadeOut(.38)
     clips[next].reset().fadeIn(.38).play()
     p.last=next
    }
    if(next===1)feed++
    const angle=(i%3===1?Math.PI:0)+.37*Math.sin(.36*time+i*3)
    group.rotation.y=angle
    if(next===2){
     walk++
     group.position.x+=dt*.115*Math.cos(angle)
     group.position.z-=dt*.115*Math.sin(angle)
    }
    group.position.x+=(p.x-group.position.x)*dt*.32
    group.position.z+=(p.z-group.position.z)*dt*.32
    m.update(dt*(.87+.041*i))
   }
   return '停歇行为示意 · '+feed+' 只啄草 · '+walk+' 只移步 · '+(birds.length-feed-walk)+' 只抬头'
  },
  dispose(){
   scene.remove(root)
   for(const p of birds){p.m.stopAllAction();p.group.traverse(n=>n.skeleton?.dispose())}
   for(const n of [soil,blades,shade]){n.geometry.dispose();n.material.dispose()}
  }
 }
}
