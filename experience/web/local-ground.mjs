// ESA WorldCover 2021，北向为图像上方。保留真实栅格边界和缺测值。
export function coverWindow(u,v){
 const left=Math.floor(u*27000/96)*96-192,top=Math.floor((1-v)*13500/96)*96-192
 const tiles=[]
 for(let y=Math.floor(top/1500);y<=Math.floor((top+479)/1500);y++){
  for(let x=Math.floor(left/1500);x<=Math.floor((left+479)/1500);x++){
   if(x>=0&&x<18&&y>=0&&y<9)tiles.push({x:x*1500-left,y:y*1500-top,key:(59-y)+'-'+(15+x)})
  }
 }
 return {left,top,tiles}
}

// 每个源块单独渐入。窗口平移时继续使用同一地理块的成熟度。
export function tileWeight(age){
 const x=Math.max(0,Math.min(1,age/.85))
 return x*x*(3-2*x)
}

// 取邻域高点，再在四个格心之间插值，越过格线时高度连续。
export function terrainEnvelope(data,w,h,u,v){
 const fx=Math.max(0,Math.min(w-1,u*w-.5)),fy=Math.max(0,Math.min(h-1,(1-v)*h-.5))
 return envelopeAt(data,w,h,fx,fy,w,0,0,1)
}
function envelopeAt(data,w,h,fx,fy,stride,left,topRow,step){
 const i=Math.floor(fx),j=Math.floor(fy)
 function peak(x,y){
  let z=0
  for(let b=Math.max(0,y-1);b<=Math.min(h-1,y+1);b++)
   for(let a=Math.max(0,x-1);a<=Math.min(w-1,x+1);a++)z=Math.max(z,data[((b-topRow)*stride+a-left)*step])
  return z
 }
 const top=peak(i,j)*(1-fx+i)+peak(i+1,j)*(fx-i)
 const bottom=peak(i,j+1)*(1-fx+i)+peak(i+1,j+1)*(fx-i)
 return 2*(top*(1-fy+j)+bottom*(fy-j))
}

// Keep the exact legacy global raster transform, but draw just the 3x3
// safety neighbourhood around adjacent grid centres. The 1+2 texel halo
// makes interpolation across pages identical to the whole north-up raster.
export function descentWindow(image){
 const w=1536,h=1280,S=32,N=40,tiles=new Map()
 const c=document.createElement('canvas');c.width=c.height=N
 const ctx=c.getContext('2d',{willReadFrequently:true})
 const src=document.createElement('canvas')
 // Integer source coordinates keep browser resampling on just the native patch,
 // without building a second full-image level on the first camera switch.
 const sw=N*image.width/w,sh=N*image.height/h
 src.width=sw;src.height=sh
 const fetch=src.getContext('2d',{willReadFrequently:true})
 return (u,v)=>{
  const fx=Math.max(0,Math.min(w-1,u*w-.5)),fy=Math.max(0,Math.min(h-1,(1-v)*h-.5))
  const tx=Math.floor(fx/S),ty=Math.floor(fy/S),key=ty*(w/S)+tx
  const left=Math.min(w-N,Math.max(0,tx*S-1)),top=Math.min(h-N,Math.floor(Math.max(0,ty*S-1)/5)*5)
  let tile=tiles.get(key)
  if(!tile){
   fetch.drawImage(image,left*image.width/w,top*image.height/h,sw,sh,0,0,sw,sh)
   ctx.drawImage(src,0,0,N,N)
   tile=ctx.getImageData(0,0,N,N).data
   if(tiles.size===4)tiles.delete(tiles.keys().next().value)
   tiles.set(key,tile)
  }
  return envelopeAt(tile,w,h,fx,fy,N,left,top,4)
 }
}

export function localGround(T,canvas){
 const size=480,cache=new Map(),sheet=document.createElement('canvas')
 sheet.width=sheet.height=size
 const ctx=sheet.getContext('2d',{willReadFrequently:true})
 const data=new Uint8Array(size*size*4),codes=new Uint8Array(size*size)
 const texture=new T.DataTexture(data,size,size)
 texture.flipY=true;texture.generateMipmaps=true
 texture.magFilter=T.LinearFilter;texture.minFilter=T.LinearMipmapLinearFilter;texture.needsUpdate=true
 const bounds=new T.Vector4(0,0,0,0)
 let active,dirty=false,closed=false
 const weights=new T.Vector4()
 const tileGrid=new T.Vector2()
 const enabled=!globalThis.maps&&!/^(data|blob):/.test(import.meta.url)
 // 每块最多重试两次。仅由可见窗口的正常更新推进，不建后台定时器。
 function request(key,img){
  img.retryAt=0
  const url=new URL('./landcover/'+key+'.png',import.meta.url)
  if(img.attempts)url.searchParams.set('retry',String(img.attempts))
  img.attempts++
  img.src=url.href
 }
 function update(u,v,dt){
  if(!enabled||closed)return
  if(!active||Math.abs(u*27000-active.left-240)>96||Math.abs((1-v)*13500-active.top-240)>96){
   active=coverWindow(u,v);dirty=true
   tileGrid.set(Math.floor(active.left/1500),Math.floor(active.top/1500))
   for(const {key} of active.tiles){
    if(cache.has(key)){
     const saved=cache.get(key)
     cache.delete(key);cache.set(key,saved)
     continue
    }
    const img=new Image()
    img.attempts=0
    img.onerror=()=>{if(img.attempts<3)img.retryAt=performance.now()+(img.attempts===1?1000:4000)}
    img.onload=()=>{
     if(closed||cache.get(key)!==img)return
     if(img.naturalWidth!==1500||img.naturalHeight!==1500){img.onerror();return}
     img.age=0
     if(active.tiles.some(t=>t.key===key))dirty=true
    }
    cache.set(key,img)
    request(key,img)
   }
   for(const key of cache.keys()){
    if(cache.size<=6)break
    if(!active.tiles.some(t=>t.key===key))cache.delete(key)
   }
  }
  weights.set(0,0,0,0)
  for(const {key,x,y} of active.tiles){
   const img=cache.get(key)
   if(img.age==null){
    if(img.retryAt&&navigator.onLine!==false&&!document.hidden&&performance.now()>=img.retryAt)request(key,img)
    continue
   }
   img.age+=Math.min(.16,dt)
   const slot=Number(x>0)+2*Number(y>0)
   weights.setComponent(slot,tileWeight(img.age))
  }
  if(!dirty){canvas.dataset.detail=sample(u,v)?'worldcover':'base';return}
  dirty=false
  ctx.clearRect(0,0,size,size)
  for(const {x,y,key} of active.tiles){
   const img=cache.get(key)
   if(img.age!=null)ctx.drawImage(img,x,y)
  }
  const raw=ctx.getImageData(0,0,size,size).data
  for(let i=0;i<codes.length;i++){
   const j=i*4,k=codes[i]=raw[j]
   data[j]=k===10?255:0;data[j+1]=k===80?255:0
   data[j+2]=k===50?255:0
   data[j+3]=!k?0:k===40?255:k===90?64:128
  }
  bounds.set(active.left/27000,1-(active.top+size)/13500,27000/size,13500/size)
  texture.needsUpdate=true
  canvas.dataset.detail=sample(u,v)?'worldcover':'base'
 }
 function sample(u,v){
  if(!active)return 0
  const x=Math.floor(u*27000)-active.left,y=Math.floor((1-v)*13500)-active.top
  return x>=0&&x<size&&y>=0&&y<size?codes[y*size+x]:0
 }
 // 每个对象在固定的渐入阶段交接，不让整个街区同时弹出。
 function objectAt(u,v){
  const code=sample(u,v)
  if(!code)return 0
  const slot=Math.floor(Math.floor(u*27000)/1500)-tileGrid.x+2*(Math.floor(Math.floor((1-v)*13500)/1500)-tileGrid.y)
  const weight=weights.getComponent(slot)
  if(weight>=1)return code
  const key=Math.imul(Math.floor(u*93000),73856093)^Math.imul(Math.floor(v*84000),19349663)
  return (key>>>0)/4294967296<weight?code:0
 }
 let preview=null
 return {texture,bounds,weights,tileGrid,update,sample,objectAt,
  envelope(image,u,v){return (preview??=descentWindow(image))(u,v)},
  dispose(){closed=true;cache.clear();preview=null;texture.dispose()}}
}

// Teaching free-flight assistance; never estimates a historical bird altitude.
// floorAhead(m) is the real scene's terrain / solid roof measured along the heading.
export function divePitchFloor(altitude,airspeed,pitch,floorAhead,frameSeconds=1/30){
 if(!Number.isFinite(altitude)||!Number.isFinite(airspeed)||!Number.isFinite(pitch)||airspeed<1||pitch>.65)return null
 const V=Math.min(60,airspeed),theta=Math.max(-1.35,Math.min(.60,pitch)),omega=.78
 // Flight control can rotate up at .98 rad/s. Reserve 0.32 s of travel so a
 // slow rendering frame cannot spend the whole clearance before the next step.
 const delay=.32,lagX=V*Math.cos(theta)*delay,lagY=V*Math.sin(theta)*delay
 const end=Math.max(theta+.07,Math.min(.55,theta+.78*2.3)),duration=(end-theta)/omega
 const N=Math.max(3,Math.ceil((lagX+V*duration)/5)),sin=Math.sin(theta),cos=Math.cos(theta)
 const floor=floorAhead(0);if(!Number.isFinite(floor))return null
 const frame=Math.min(.32,Math.max(1/60,frameSeconds||0)),margin=.24+1.15*V*frame*frame
 let slack=altitude-floor-6,uphill=0,approach=-Infinity
 for(let i=1;i<=N;i++){
  const t=(delay+duration)*i/N
  const u=Math.max(0,t-delay),a=theta+u*omega
  const dx=t<=delay?V*cos*t:lagX+V/omega*(Math.sin(a)-sin)
  const dh=t<=delay?V*sin*t:lagY+V/omega*(cos-Math.cos(a))
  const ground=floorAhead(dx);if(!Number.isFinite(ground))continue
  slack=Math.min(slack,altitude+dh-ground-6)
  if(dx>3)uphill=Math.max(uphill,Math.atan2(ground-floor,dx))
 }
 // Check ground beyond the end of the pull-out; a step from flat ground
 // into a steep surveyed slope or roof must be seen before reaching it.
 for(const t of [1.1,1.55,2.05]){
  const dx=V*Math.max(.50,cos)*t,g=floorAhead(dx);
  if(Number.isFinite(g)){
   const slope=Math.atan2(g-floor,dx)
   uphill=Math.max(uphill,slope)
   // A line from this bird to the existing solid/clearance ahead; no extra terrain samples.
   approach=Math.max(approach,(g+6+margin+12*Math.max(0,Math.min(.66,slope))-altitude)/dx)
   slack=Math.min(slack,altitude+dx*Math.tan(Math.min(.58,Math.max(0,pitch)))-g-6)
  }
 }
 const closure=Math.max(0,V*(Math.sin(uphill)-Math.sin(theta))),risk=Math.min(1,closure/12)
 const headroom=margin+9.76*risk+12*Math.min(.66,uphill),window=.17+6.83*risk
 // A sharp release to unrestricted dive made a held descent repeatedly buck at low rates.
 // Blend the approach limit out over 0.6 s of travel; only steer pitch, never move the bird.
 const release=(slack-headroom)/(.60*V)
 if(release>=1)return null
 const shallow=Math.atan(approach)
 if(release>=0){
  const limit=Math.max(theta,shallow)
  return limit+(-1.19-limit)*release*release
 }
 // No automatic nose-up on clear ground in level flight. A documented floor
 // for the next control step is not a replacement altitude or a second integrator.
 const t=Math.max(0,Math.min(1,(headroom-slack)/window)),w=t*t*(3-2*t)
 return Math.max(shallow,theta+w*(Math.min(.60,uphill*1.15+.018*risk)-theta))
}
