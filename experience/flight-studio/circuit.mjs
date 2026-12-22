// 草甸样板的局部坐标和压缩时间，均非追踪记录。
const clamp=x=>Math.max(0,Math.min(1,x))
const smooth=x=>clamp(x)**2*(3-2*clamp(x))
const mix=(a,b,t)=>a+(b-a)*t
export const period=44
const spots=[[1,0],[0,-.65],[0,.65],[-.85,-1.22],[-.85,1.22],[-1.68,-1.84],[-1.68,1.84]]
// 排除淹水、林地和空间不足的地块，优先安静、有草且近期未使用的地点。
export function chooseSite(sites,last){
 let best=null,score=-Infinity
 for(const s of sites){
  if(s.cover!=='草地'||s.radius<2.5||s.disturbance>=.8)continue
  const quality=s.grass-s.disturbance-(s===last ? .6:0)
  if(quality>score){score=quality;best=s}
 }
 return best
}
const patches=[{z:-4,cover:'草地',radius:4,grass:.9,disturbance:.1},
 {z:4,cover:'草地',radius:4,grass:.85,disturbance:.12}]
const first=chooseSite(patches),second=chooseSite(patches,first)
export function pose(time,i){
 const round=Math.floor(time/period),t=time-round*period
 const from=round%2?second:first,to=from===first?second:first
 const [x,z]=spots[i],row=Math.ceil(i/2)
 const u=clamp((t-19-i*.17)/22)
 // 圆弧首尾减速，中段保持匀速。
 const progress=u<.2?u*u/.32:u>.8?1-(1-u)**2/.32:(u-.1)/.8
 const theta=2*Math.PI*progress
 const air=smooth((u-.035)/.16)*smooth((.965-u)/.16)
 const lift=smooth((u-.048)/.32)*smooth((.952-u)/.32)
 const spread=(i%2?-1:1)*row*1.67
 const side=mix(z,spread,lift),ahead=mix(x,-row*1.32,lift)
 const center=mix(from.z,to.z,smooth((u-.26)/.48))
 const r=16+side
 const watch=Math.floor(t/3.2)%7
 const phase=(t+3.72*i)%14
 const walk=t<15&&i!==watch&&phase>=8&&phase<10.6
 const grazing=t<15&&i!==watch&&phase<8
 const run=u>0&&u<1
 const glide=smooth((u-.34)*14)*smooth((.82-u)*14)
 const action=air>.1?(glide>.5?4:3):run||walk?2:grazing?1:0
 return {x:r*Math.sin(theta)+ahead*Math.cos(theta),
  z:center-16+r*Math.cos(theta)-ahead*Math.sin(theta),
  y:lift*(3.6+.18*Math.sin(time+i))+.33*air,
  yaw:theta+.32*Math.sin(.52*t+i)*smooth((15-t)/3)*smooth(t),
  bank:-.25*lift,air,action,watch,round,
  stage:t<15?'草地停歇':t<19?'集体警戒':t<25?'助跑起飞':t<32?'结阵巡飞':t<37?'滑翔进场':t<42.1?'依次落地':'收翼集结'}
}
