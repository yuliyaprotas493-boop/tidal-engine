const test=require('node:test'),assert=require('node:assert/strict')
const mods=Promise.all(['habitat-scout','riisa-field-guide','study-cover'].map(m=>import('../experience/web/'+m+'.mjs')))
test('a low manual flight, two confirmed shutters, then a distinct return: nothing fabricated by replay, pause, high altitude or wrong cells',async()=>{
 const [{habitatScout,courseLeg},{RIISA_MARKS:[g,w,r]},{RIISA,studyCell}]=await mods,s=habitatScout()
 const classes=new Uint8Array(RIISA.width*RIISA.height)
 const ws=(p,angle=-.98)=>({...p,yaw:0,clearance:19,visualClearanceM:19,renderEye:{valid:true,eye:{east:0,north:0,up:0},headingCos:1,headingSin:0,birdHeightM:41,aspect:1.6,rotation:[Math.sin(angle/2),0,0,Math.cos(angle/2)]}});const dwell=(p,d=.2,eligible=true,pitch=-.98)=>{for(let n=0;n<4;n++)s.step(ws(p,pitch),classes,d,eligible,pitch,()=>22)}
 const write=(p,k)=>{const i=studyCell(p.lon,p.lat);for(let a=-2;a<=2;a++)for(let b=-2;b<=2;b++)classes[i+a*RIISA.width+b]=k}
 write(g,30);write(w,90);write(r,30)
 dwell(r);assert.equal(s.done,false)
 dwell(g,0);assert.equal(s.photo(),null);dwell(g,.2,false);assert.equal(s.photo(),null)
 dwell(g,.2,true,.7);assert.equal(s.photo(),null)
 for(let i=0;i<4;i++)s.step({...ws(g),clearance:46},classes,.24,true,-.25)
 assert.equal(s.photo(),null);write(g,90);dwell(g);assert.equal(s.photo(),null)
 write(g,30);dwell(g);const ticket=s.photo();assert.equal(ticket.id,'grass');assert.equal(s.count,0);assert.equal(s.save(ticket),true);assert.equal(s.save(ticket),false)
 dwell(g);assert.equal(s.photo(),null);assert.equal(s.target.id,'mire');dwell(r);assert.equal(s.done,false)
 dwell(w);assert.equal(s.save(s.photo()),true);assert.equal(s.target.id,'return')
 for(let i=0;i<4;i++)s.step({...ws(r),clearance:40},classes,.25,true,0)
 assert.equal(s.done,false);dwell(r,.2,true,1.15);assert.equal(s.done,true);assert.equal(s.target,null)
 const t=courseLeg({lon:g.lon,lat:g.lat,yaw:0},r);assert.ok(t.meters>200&&t.bearing>135&&t.bearing<225)
})

test('same bird, actual lens controls the photo; missing old camera or source fails closed, upright return needs no lens',async()=>{
 const [{habitatScout,framedHabitat},{RIISA_MARKS:[g]},{RIISA}]=await mods
 const {makeChaseArm}=await import('../experience/web/passage-camera.js')
 const classes=new Uint8Array(RIISA.width*RIISA.height).fill(30);let samples=0
 const ground=()=>{samples++;return 22},arm=makeChaseArm()
 function frame(heading,pitch,range=1){
  const f=arm.step({heading,pitch,look:0,roll:.08,rangeScale:range,aspect:1.68,dt:.2});f.birdHeightM=35
  return {...g,lat:g.lat-4/111195,lon:g.lon+8/58130,clearance:13,yaw:0,visualClearanceM:13+f.eye.up,renderEye:f}
 }
 const s=habitatScout(), step=(p,dt=.2,eligible=true)=>s.step(p,classes,dt,eligible,0,ground)
 let a=frame(1.22,.11)
 for(let i=0;i<4;i++)step(a)
 assert.equal(s.photo(),null);assert.match(s.frameHint,/镜头/);assert.equal(samples,0)
 const pos=[a.lon,a.lat],b=frame(-1.25,-.94)
 assert.deepEqual(pos,[b.lon,b.lat]);step(b,0);assert.equal(s.photo()?.id,'grass')
 assert.ok(samples>=2&&samples<=8)
 const partial=frame(-1.25,-.36);assert.equal(framedHabitat(partial,g,classes,ground),true)
 assert.equal(framedHabitat(b,g,classes,()=>null),false)
 assert.equal(framedHabitat(b,g,classes,()=>NaN),false)
 assert.equal(framedHabitat(b,g,new Uint8Array(classes.length).fill(10),ground),false)
 const missing={...b,renderEye:{...b.renderEye,rotation:undefined}}
 samples=0;step(missing,0);assert.equal(s.photo(),null);step(b,.2,false);assert.equal(samples,0)
 for(let i=0;i<6;i++)step({...b,lon:25.0},.2);assert.equal(samples,0)
 const fresh=habitatScout();fresh.step(b,classes,.2,true,-.94,ground);assert.equal(fresh.photo(),null)
})
