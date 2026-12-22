const test=require('node:test'),assert=require('node:assert/strict')
const api=import('../experience/web/pilot-input.mjs')
const pose=()=>({lat:59,lon:26,yaw:.05,bank:0,speed:20,altitude:111})
test('mouse right/up looks east/up; a held look bearing survives bird yaw',async()=>{
 const {sight,wrap}=await api,o=sight(),cam={side:0,pitch:0,range:1};let goal
 const rig={aim:(...a)=>goal=a}
 o.turn(80,-50,cam,.2,800,500);o.step(.2,rig);assert.ok(goal[0]>0&&goal[1]>0)
 const az=goal[0]+.2;o.step(.9,rig);assert.ok(Math.abs(wrap(goal[0]+.9-az))<1e-9)
 o.clear();const a=goal;o.step(1.4,rig);assert.equal(a,goal)
})
test('only a visible, centered, sustained individual is selected; release never moves the player',async()=>{
 const {sight}=await api,o=sight(),cam={side:0,pitch:0,range:1},bird={id:5,screenX:.01,screenY:0,visible:false}
 o.turn(2,0,cam,0,700,500)
 for(let i=0;i<16;i++)o.see([bird],.08,700,500);assert.equal(o.target,null)
 bird.visible=true;for(let i=0;i<12;i++)o.see([bird],.08,700,500);assert.equal(o.target,5)
 o.follow({...bird,visible:false},.2);assert.equal(o.target,5)
 for(let i=0;i<5;i++)o.follow({...bird,visible:false},.2);assert.equal(o.target,null)
})
test('one bird can climb and descend continuously; a low non-collision input is not fixed at 70m',async()=>{
 const {pilotStep}=await api,p=pose(), base=p.altitude
 for(let i=0;i<70;i++)pilotStep(p,new Set(['ArrowUp']),1/60,false,null);assert.ok(p.altitude>base+5)
 for(let i=0;i<560;i++)pilotStep(p,new Set(['ArrowDown']),1/60,false,null);assert.ok(p.altitude<65)
 const yaw=p.yaw; for(let i=0;i<55;i++)pilotStep(p,new Set(['KeyD']),1/60,false,null);assert.ok(p.yaw>yaw+.4)
})
test('approach assistance is velocity limited, never teleports; input overrides it',async()=>{
 const {pilotStep}=await api,t={distance:350,yaw:2,bearing:1.2,altitude:350,speed:22},p=pose(),orig={...p}
 pilotStep(p,new Set(),.1,false,t);assert.ok(p.altitude<orig.altitude+1&&p.yaw<orig.yaw+.1)
 for(let i=0;i<100;i++)pilotStep(p,new Set(['KeyA']),1/60,false,t);assert.ok(p.yaw<orig.yaw-.5);assert.ok(p.lat!==orig.lat)
})

test('looking behind across the bearing seam takes the short path',async()=>{
 const {sight}=await api,o=sight(),cam={side:3.12,pitch:0,range:1};let side
 o.turn(9,0,cam,0,800,450);o.step(0,{camera:cam,aim:(s)=>side=s});assert.ok(side>3.12&&side<3.2)
})
