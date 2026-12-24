const {test}=require('node:test'),assert=require('node:assert/strict')
test('north-up local radar clamps a real off-map bearing to the boundary',async()=>{
 const {hudEdge}=await import('../experience/web/passage-cartography.js')
 const c=hudEdge(50,50,100,100);assert.deepEqual([c.x,c.y,c.outside],[50,50,false])
 const n=hudEdge(50,-150,100,100);assert.deepEqual([n.x,n.y,n.outside,n.angle],[50,8,true,0])
 const e=hudEdge(250,50,100,100);assert.deepEqual([e.x,e.y,e.outside,e.angle],[92,50,true,Math.PI/2])
 const r=hudEdge(300,-200,160,100,10);assert(r.x>=10&&r.x<=150&&r.y>=10&&r.y<=90&&r.outside)
})
test('local minimap reuses regional samples, displays actual bearing/slot/goal, and does not access real geography for generated valley',async()=>{
 const {createFlightMinimap}=await import('../experience/web/passage-cartography.js')
 const traces={rasters:0,moves:[],images:0}
 const ctx={createImageData:(w,h)=>({data:new Uint8ClampedArray(w*h*4)}),putImageData(){traces.rasters++},drawImage(){traces.images++},rotate(v){traces.moves.push(v)}}
 for(const k of ['setTransform','fillRect','beginPath','moveTo','lineTo','stroke','save','restore','translate','closePath','fill','arc','strokeText','fillText'])ctx[k]=()=>{}
 const small={getContext:()=>ctx,width:0,height:0,dataset:{},getBoundingClientRect:()=>({width:120,height:120})}
 globalThis.document={createElement:()=>({getContext:()=>ctx})};globalThis.window={devicePixelRatio:3}
 try{
  const mini=createFlightMinimap(small,{codes:new Uint8Array(40*20).fill(30),width:40,height:20})
  const p={lon:26,lat:59,yaw:Math.PI/2},wild={slots:[{id:1,lon:26.0001,lat:59},{id:2,lon:25.9999,lat:59}],distance:7.4}
  let a=mini.draw(p,{wild,selected:1,target:{id:'meadow',lon:26.1,lat:59.1},span:500})
  assert.deepEqual([a.bearing,a.selected,a.markers,a.target,a.nearby],[90,1,2,'meadow',7])
  assert.equal(traces.rasters,1);assert.equal(a.span,5000);assert(small.width<=256);assert(traces.moves.includes(Math.PI/2))
  mini.draw({...p,lon:26.00002},{wild,span:500});assert.equal(traces.rasters,1)
  mini.draw({...p,lon:26.03},{wild,span:500});assert.equal(traces.rasters,2)
  const oldImages=traces.images
  a=mini.draw(p,{wild,selected:2,schematic:true,span:500})
  assert.equal(traces.images,oldImages);assert.equal(traces.rasters,2);assert.match(a.source,/生成河谷.*示意/);assert.equal(a.selected,2)
  mini.dispose();assert.equal(mini.draw(p),null)
 }finally{delete globalThis.document;delete globalThis.window}
})

test('real-size regional cells get a readable overview while a schematic or an already loaded local survey retains the close scale',async()=>{
 const {createFlightMinimap}=await import('../experience/web/passage-cartography.js')
 const {RIISA}=await import('../experience/web/study-cover.mjs')
 const ctx={createImageData:(w,h)=>({data:new Uint8ClampedArray(w*h*4)})}
 for(const k of ['setTransform','fillRect','beginPath','moveTo','lineTo','stroke','save','restore','translate','closePath','fill','arc','strokeText','fillText','rotate','drawImage','putImageData'])ctx[k]=()=>{}
 const el={getContext:()=>ctx,width:0,height:0,dataset:{},getBoundingClientRect:()=>({width:120,height:120})}
 globalThis.document={createElement:()=>({getContext:()=>ctx})};globalThis.window={devicePixelRatio:1}
 try{
  const src={codes:new Uint8Array(3600*3000).fill(30),width:3600,height:3000,studyClasses:new Uint8Array(RIISA.width*RIISA.height).fill(30)}
  const p={lon:24.987,lat:58.488,yaw:0},mini=createFlightMinimap(el,src,{publicDetail:true})
  let a=mini.draw(p,{span:500});assert(a.span>=2000&&a.span<=3000)
  await new Promise(resolve=>setTimeout(resolve,20))
  a=mini.draw(p,{span:700});assert.equal(a.span,700);assert.match(a.source,/本地/)
  a=mini.draw({...p,lon:26,lat:59},{span:500});assert(a.span>=2000&&a.span<=3000)
  a=mini.draw(p,{span:500,schematic:true});assert.equal(a.span,500);assert.match(a.source,/生成河谷/)
  mini.dispose()
 }finally{delete globalThis.document;delete globalThis.window}
})
