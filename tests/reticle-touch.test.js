const test=require('node:test'),assert=require('node:assert/strict')
const ui=import('../experience/web/passage-ui.js')
const api=import('../experience/web/pilot-input.mjs')
test('a central primary touch within the tiny tap movement and time budget is eligible',async()=>{
 const {reticleTouchStart:start,reticleTouchEnd:end}=await ui
 const bounds={left:30,top:40,width:360,height:700}
 const down={pointerId:4,isPrimary:true,pointerType:'touch',clientX:210,clientY:390,timeStamp:100}
 const d={id:4,startX:210,startY:390,pressAt:100,tapAim:true}
 const up={...down,type:'pointerup',timeStamp:170}
 assert.ok(start(down,bounds));assert.ok(start({...down,clientX:234},bounds))
 assert.ok(end(up,d));assert.ok(end({...up,clientX:213,clientY:391,timeStamp:550},d))
 for(const n of [{clientX:235},{isPrimary:false},{pointerType:'mouse'},{pointerType:'pen'},{timeStamp:NaN}])assert.equal(start({...down,...n},bounds),false)
 for(const n of [{pointerId:5},{clientX:215},{clientY:395},{timeStamp:99},{timeStamp:551},{timeStamp:NaN},{type:'pointercancel'},{type:'lostpointercapture'},{pointerType:'mouse'}])assert.equal(end({...up,...n},d),false)
 assert.equal(end(up,{...d,tapAim:false}),false)
})
test('a passive sight selects only a real centred slot and expires without steering the camera',async()=>{
 const {sight}=await api,o=sight(),cam={side:0,pitch:0,range:1}
 const p={id:2,visible:true,screenX:.006,screenY:0}
 o.turn(2,0,cam,0,700,500);for(let k=0;k<13;k++)o.see([p],.08,700,500)
 assert.equal(o.target,2);const az=o.az,pitch=o.pitch
 assert.equal(o.observe({...p,screenX:.9,screenY:.7},.2),true);assert.equal(o.az,az);assert.equal(o.pitch,pitch)
 for(let k=0;k<4;k++)o.observe({...p,visible:false},.2)
 assert.equal(o.target,2);o.observe(p,.2)
 for(let k=0;k<5;k++)o.observe({...p,screenX:NaN},.2)
 assert.equal(o.target,null);assert.equal(o.az,az);assert.equal(o.pitch,pitch)
 for(let k=0;k<12;k++)o.see([p],.1,700,500)
 assert.equal(o.target,null,'loss is not a new intentional aim')
})
test('both explicit F and touch confirm the same actual target; a miss, release or a brief loss never copy position',async()=>{
 const {sight}=await api,o=sight(),cam={side:0,pitch:0,range:1}
 const p={id:7,visible:true,screenX:.003,screenY:0},near={id:1,visible:false,screenX:0,screenY:0},off={id:8,visible:true,screenX:.9,screenY:0}
 assert.equal(o.confirm([near,off],cam,0,390,700),null)
 assert.equal(o.confirm([near,p,off],cam,0,390,700),7)
 const az=o.az;o.follow({...p,visible:false},.2);assert.equal(o.az,az);assert.equal(o.target,7)
 o.follow({...p,screenX:.32},.2);assert.ok(o.az>az)
 o.release();assert.equal(o.target,null)
})
