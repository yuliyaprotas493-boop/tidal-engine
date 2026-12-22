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
 const enabled=!import.meta.url.startsWith('data:')
 function update(u,v){
  if(!enabled||closed)return
  if(!active||Math.abs(u*27000-active.left-240)>96||Math.abs((1-v)*13500-active.top-240)>96){
   active=coverWindow(u,v);dirty=true
   for(const {key} of active.tiles){
    if(cache.has(key))continue
    const img=new Image()
    img.onload=()=>{if(!closed&&cache.has(key))dirty=true}
    img.src=new URL('./landcover/'+key+'.png',import.meta.url).href
    cache.set(key,img)
   }
   for(const key of cache.keys()){
    if(cache.size<=6)break
    if(!active.tiles.some(t=>t.key===key))cache.delete(key)
   }
  }
  if(!dirty)return
  dirty=false
  ctx.clearRect(0,0,size,size)
  for(const {x,y,key} of active.tiles){
   const img=cache.get(key)
   if(img.complete&&img.naturalWidth===1500)ctx.drawImage(img,x,y)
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
 return {texture,bounds,update,sample,dispose(){closed=true;cache.clear();texture.dispose()}}
}
