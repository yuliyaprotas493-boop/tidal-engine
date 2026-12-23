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

test('native near trees meet the WGSL half-height crown sphere at 29 m from above or below',async()=>{
 const {makeWoodSites}=await import('../experience/web/geo-wood-sites.mjs');
 const {passageLens}=await import('../experience/web/passage-camera.js');
 const spec={w:24.947,s:58.459,e:25.025,n:58.499,W:2,H:2,base:22,step:1};
 const wood=makeWoodSites(new Uint8Array(8),spec,new Uint8Array(),new Uint8Array(),null,{meta:new Uint8Array()});
 // Same keyed asset from the 6 m public Riisa flight; vary eye side and centre distance.
 const stem={u:(24.972-15)/18,v:(58.486-51)/9,g:22,H:21.27451,R:2,sp:0,phase:1,colour:.5,arc:[0,0,0,0]};
 const saved=global.window;global.window={};try{
 const cam=new Float64Array(25);cam.set([24.972,58.486,0,0,0,.66,58.486,0,0]);cam.set(passageLens()(0,0,0,1.5),9);
 for(const eye of [28.49,38.9])for(const dist of [28.95,28.99,29.01,29.05]){
  cam[2]=eye;const z=-Math.sqrt(dist*dist-(stem.g+.5*stem.H-eye)**2);
  wood.field.around=()=>[{s:stem,x:0,z}];
  assert.equal(wood.physical(cam).length/16,Number(dist<=29),'eye '+eye+' m, crown '+dist+' m');
 }
 }finally{if(saved===undefined)delete global.window;else global.window=saved}
});
