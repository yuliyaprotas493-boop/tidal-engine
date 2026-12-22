'use strict';
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright'), fs=require('node:fs'),assert=require('node:assert/strict');
(async()=>{
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,headless:true,args:['--no-sandbox','--enable-unsafe-webgpu','--enable-unsafe-swiftshader','--use-angle=swiftshader','--use-gl=angle','--disable-dev-shm-usage','--disable-gpu-sandbox']});
try{
const page=await browser.newPage({viewport:{width:640,height:360}}), url=process.env.TIDAL_PAGE;
if(!url)throw Error('Set TIDAL_PAGE to the served /web/ URL');
const errors=[];page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')errors.push(m.text().slice(0,500));});
await page.addInitScript(()=>{
 // Color sentinel: transparent to every scene pixel actually drawn. Both builds enable identically.
 const begin=GPUCommandEncoder.prototype.beginRenderPass;GPUCommandEncoder.prototype.beginRenderPass=function(d){if(d.label==='tidal-scene-pass'){d.colorAttachments[0].clearValue={r:1,g:0,b:1,a:1};window.recordedScans=(window.recordedScans||0)+1;}return begin.call(this,d);};
});
await page.route(url,async r=>{const res=await r.fetch();let html=await res.text();const boot="await m.start($('scene'))";if(!html.includes(boot))throw Error('unrecognized production boot');await r.fulfill({response:res,body:html.replace(boot,"await m.start_snapshot($('scene'))")});});
await page.goto(url,{waitUntil:'domcontentloaded'});await page.waitForFunction(()=>window.__tidal||document.querySelector('#engineState')?.textContent==='ENGINE BLOCKED',null,{timeout:120000});
const out=await page.evaluate(async()=>{
const e=window.__tidal;if(!e)throw Error(document.querySelector('#startupError')?.textContent||'boot failed');
const list=[
['start',0,0,0,0,-.2383],
['north-edge',0,0,-4550,0,-.18],['south-edge',0,0,4550,Math.PI,-.18],
['east-edge',0,4550,0,-Math.PI/2,-.22],['west-edge',0,-4550,0,Math.PI/2,-.22],
['alpine-north-edge',6,0,-4550,0,-.30],['alpine-high-south',6,1838,2123,Math.PI,-.22],
['alpine-peak-out',6,760,-2520,0,-.18]];
const rows=[];for(const [name,bi,x,z,yaw,pitch] of list){e.set_biome_blend(bi,bi,1);e.set_camera(x,z);e.set_look(yaw,pitch);
const met=JSON.parse(e.metrics_json()),w=met.width,h=met.height,rgba=await e.snapshot_rgba();let sentinel=0,minX=w,minY=h,maxX=-1,maxY=-1;
for(let i=0;i<rgba.length;i+=4){if(rgba[i]===255 && rgba[i+1]===0 && rgba[i+2]===255 && rgba[i+3]===255){++sentinel;const x=(i/4)%w,y=Math.floor(i/4/w);minX=Math.min(minX,x);maxX=Math.max(maxX,x);minY=Math.min(minY,y);maxY=Math.max(maxY,y);}}
rows.push({name,x:met.x,y:met.y,z:met.z,w,h,bytes:rgba.length,untouched:sentinel,area:sentinel/(w*h),box:sentinel?[minX,minY,maxX,maxY]:null});
}return {rows,completedPasses:window.recordedScans};
});
console.log(JSON.stringify(out,null,2));assert.equal(errors.length,0,errors.join(';'));assert.ok(out.completedPasses>=out.rows.length);const bad=out.rows.filter(r=>r.untouched>0);if(process.env.EXPECT_FIXED!=='0')assert.equal(bad.length,0,'uncovered sky pixels');else assert.ok(bad.some(r=>r.area>.01),'baseline gap not reproduced');console.log('PASS: '+(process.env.EXPECT_FIXED!=='0'?'full sky coverage':'baseline holes reproduced'));
}finally{await browser.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
