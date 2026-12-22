// 生境与活动方式为教学情景，数量、距离和速度是动画参数。
export const profiles = {
 'white-fronted-goose': ['白额雁','欧亚北部迁徙带','迁徙季 · 湖泊、农田与湿地','雁阵',16,5,0],
 'barnacle-goose': ['白颊黑雁','波罗的海至北极沿岸','迁徙季 · 草地与湖岸','雁阵',15,5,Math.PI/2],
 'rough-legged-hawk': ['毛脚鵟','北方苔原与开阔越冬地','迁徙季 · 开阔地上空搜寻猎物','独飞',11,1,Math.PI],
 'white-stork': ['白鹳','欧洲、西亚与非洲','白昼 · 开阔地热气流','热气流盘旋',13,3,Math.PI],
 'wood-stork': ['美洲木鹳','美洲暖湿地区','白昼 · 浅水湿地附近','热气流盘旋',12,3,Math.PI],
 'caspian-tern': ['红嘴巨燕鸥','多洲海岸与大湖','白昼 · 水面巡游搜鱼','散飞',14,3,Math.PI],
 'red-kite': ['红鸢','欧洲林缘与农田','白昼 · 低空巡搜','独飞',11,1,Math.PI],
 'short-toed-eagle': ['短趾雕','欧亚及非洲开阔地','白昼 · 盘旋与悬停搜寻','独飞',10,1,Math.PI],
 'long-legged-buzzard': ['棕尾鵟','北非至欧亚内陆','白昼 · 草原与半干旱地','独飞',11,1,Math.PI]
}
export const clamp=(v,a,b)=>Math.min(b,Math.max(a,v))
export const turn=(a,b)=>Math.atan2(Math.sin(b-a),Math.cos(b-a))
export function habitat(code){
 return ({10:'森林',30:'草地',40:'农田',50:'建成区',60:'裸地',80:'水面',90:'湿地'})[code]||'混合地表'
}
// 取样窗口与地形块同时换区，每格取中心分类，不外推到区外。
export function sampleTile(bytes){
 const land=new Uint8Array(80*80)
 for(let z=0;z<80;z++)for(let x=0;x<80;x++)land[z*80+x]=bytes[51200+(z*8+4)*640+x*8+4]
 return land
}
export function groundAt(grid,x,z){
 const u=x/grid.step+4,v=z/grid.step+4,a=Math.floor(u),b=Math.floor(v)
 return grid.land?.get(a+'-'+b)?.[Math.floor((v-b)*80)*80+Math.floor((u-a)*80)]??0
}
export class Flock {
 constructor(id,n=profiles[id][5]){
  this.id=id;this.time=0;this.bank=0
  this.members=Array.from({length:n},(_,i)=>{
   const row=Math.ceil(i/2),side=i%2?-1:1
   return {i,side,row,x:side*row*1.82,y:0,z:row*1.54,vx:0,vy:0,vz:0,glide:0,phase:(i*.618)%1}
  })
 }
 step(dt,steer=0,climb=0,coast=false){
  const n=Math.ceil(dt*60)
  for(let k=0;k<n;k++)this.advance(dt/n,steer,climb,coast)
 }
 advance(dt,steer,climb,coast){
  const t=this.time+=dt,style=profiles[this.id][3]
  this.bank+=(clamp(steer,-1,1)-this.bank)*(1-Math.exp(-3*dt))
  for(const p of this.members){
   const {i,side,row}=p
   const loose=style==='散飞'||style==='热气流盘旋'
   const tx=side*row*(loose?2.55:1.82)+.22*Math.sin(.94*t+i*3)+this.bank*row*.62
   const ty=(loose?.54:.16)*Math.sin(t*.83+i*1.7)+this.bank*p.x*.19-climb*row*.19
   const tz=row*(loose?1:1.54)+.24*Math.cos(.78*t+i*2)+side*this.bank*.28
   let fx=0,fz=0
   for(const other of this.members){
    if(other===p)continue
    const dx=p.x-other.x,dz=p.z-other.z,d=Math.hypot(dx,dz)
    if(d<2.24){const force=16*(2.24-d)/Math.max(.01,d);fx+=dx*force;fz+=dz*force}
   }
   p.vx+=((tx-p.x)*5+fx-4*p.vx)*dt
   p.vy+=((ty-p.y)*6-4*p.vy)*dt
   p.vz+=((tz-p.z)*5+fz-4*p.vz)*dt
   const cycle=(t+i*.36)%(style==='雁阵'?6.4:8)
   const resting=coast||(climb<=0&&cycle>(style==='雁阵'?5.18:style==='散飞'?4.6:1.65))
   p.glide+=(Number(resting)-p.glide)*(1-Math.exp(-6*dt))
   p.x+=p.vx*dt;p.y+=p.vy*dt;p.z+=p.vz*dt
  }
 }
}
// 自由飞行的领鸟。盘旋时地速降低，手动操作优先。
export function fly(state,dt,control,code){
 const hunter=state.id==='rough-legged-hawk',open=[30,40,60,90].includes(code)
 state.clock+=dt
 const search=hunter&&open&&!control.coast&&!control.turn&&!control.lift
 const hover=search&&state.clock%16>11
 const home=Math.max(Math.abs(state.x),Math.abs(state.z))>27900
 const aim=home?clamp(turn(state.yaw,Math.atan2(-state.x,state.z)),-1,1):
  control.turn|| (search?.68:.105*Math.sin(.38*state.clock))
 state.steer+=(aim-state.steer)*(1-Math.exp(-dt*3))
 state.yaw+=state.steer*dt*.44
 const speed=hover?1.8:profiles[state.id][4]*(control.coast?1.14:1)
 state.x+=Math.sin(state.yaw)*speed*dt;state.z-=Math.cos(state.yaw)*speed*dt
 state.x=clamp(state.x,-28500,28500);state.z=clamp(state.z,-28500,28500)
 state.h=clamp(state.h+dt*(control.lift*8+(control.coast?-2.6:0)),300,1500)
 state.hover=hover
 state.behavior=control.coast?'滑翔':control.lift>0?'爬升':control.lift<0?'下降':hover?'迎风悬停示意':search?'盘旋搜寻':hunter?'巡飞':code===80?'越湖结队':profiles[state.id][3]+'巡航'
}
