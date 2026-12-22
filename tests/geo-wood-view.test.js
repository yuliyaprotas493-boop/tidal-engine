const test=require('node:test'),assert=require('node:assert/strict');
test('native woodland uses the live projection, including resize, observation angle, roll and FOV',async()=>{
 const {passageLens}=await import('../experience/web/passage-camera.js');
 const {woodView}=await import('../experience/web/geo-wood-sites.mjs');
 const projection=passageLens(),camera=new Float64Array(25);
 const close=(a,b)=>assert.ok(Math.abs(a-b)<2e-11);
 for(const heading of [-2.9,.2,1.72])for(const pitch of [-1.1,-.7,0,.29])for(const roll of [-.24,0,.33]){
  for(const look of [-2.9,-.7,0,2.4])for(const aspect of [.52,1.61,16/9,3,4.15])for(const fov of [.48,.66,.84]){
   camera[3]=heading;camera.set(projection(pitch,look,roll,aspect,fov),9);
   const actual=woodView(camera);
   close(Math.sin(actual.yaw),Math.sin(heading+look));close(Math.cos(actual.yaw),Math.cos(heading+look));
   close(actual.roll,roll);close(actual.pitch,pitch);close(actual.aspect,aspect);close(actual.tan,Math.tan(fov/2));
  }
 }
});
