'use strict';
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright'),fs=require('node:fs'),assert=require('node:assert/strict');
const [baselineHTML,mode]=process.argv.slice(2),base=mode==='base',url=process.env.TIDAL_PAGE||'http://127.0.0.1:8765/web/';
(async()=>{
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,headless:true,args:['--no-sandbox','--disable-dev-shm-usage','--enable-unsafe-webgpu','--enable-unsafe-swiftshader','--use-angle=swiftshader','--use-gl=angle','--disable-gpu-sandbox','--disable-gpu-watchdog']});
try {
 const p=await browser.newPage({viewport:{width:1024,height:720}}),errors=[];p.on('pageerror',e=>{errors.push(String(e));console.log('PAGE ERROR',String(e))});p.on('console',m=>{if(m.type()==='error'||m.type()==='warning')console.log('CONSOLE',m.type(),m.text().slice(0,1800))});
 await p.route(url,async r=>{let res=await r.fetch(),body=base?fs.readFileSync(baselineHTML,'utf8'):process.env.CANDIDATE_HTML?fs.readFileSync(process.env.CANDIDATE_HTML,'utf8'):await res.text();
 const startup="await m.start($('scene'))";assert(body.includes(startup));if(process.env.SNAPSHOT==='1')body=body.replace(startup,"await m.start_snapshot($('scene'))");
 // Harness-only in-memory route seam for equivalent UI and WASM runs, NOT a private file validation test.
 // Production digest/file selector is never replaced; no raw research coordinates appear.
 const slot='<script type="module">';assert(body.includes(slot));body=body.replace(slot,slot+`
 window.__staleFixtureSnapshot=()=>{const original=engine;engine={...original,replay_snapshot_json(){let r=JSON.parse(original.replay_snapshot_json());r.utc_ms-=1;return JSON.stringify(r)}};
 try{drawTime()}finally{engine=original}};
 window.__loadPublicFixture=()=>{let rows=[],t=1412096406000,delta=860.14/21/6371.0088*180/Math.PI;
 for(let i=0;i<23;i++){if(i)t+=(i===10?135:i===22?45:24)*60000;rows.push([t,0,i*delta,i===0?37:null])}
 pending=parseTrack(JSON.stringify(rows));installTrack();return rows.map(row=>row[0]);};`);
 await r.fulfill({response:res,body});});
 await p.addInitScript(()=>{const p=HTMLCanvasElement.prototype,d=Object.getOwnPropertyDescriptor(p,"width"),h=Object.getOwnPropertyDescriptor(p,"height");Object.defineProperty(p,"width",{...d,set(v){d.set.call(this,this.id==="scene"?Math.min(v,320):v)}});Object.defineProperty(p,"height",{...h,set(v){h.set.call(this,this.id==="scene"?Math.min(v,240):v)}})});await p.goto(url,{waitUntil:'domcontentloaded'});await p.waitForFunction(()=>window.__tidal&&document.querySelector('#engineState')?.textContent==='RENDERING',null,{timeout:120000});
 const smoke=await p.evaluate(async()=>{const id=n=>document.getElementById(n);
 id('reducedMotionToggle').click();id('silentDemoToggle').click();id('toggleChapterRibbon').click();id('chapterRibbonBtns').children[2].click();const chapter=window.__TIDAL__.chapter;id('chCloseBtn').click();
 id('openEarthArchive').click();const list=document.querySelectorAll('[data-subject-id]').length;document.querySelector('[data-subject-id="3104"]').click();[...id('earthArchiveMount').querySelectorAll('button')].find(b=>b.textContent==='开始伴飞').click();
 return{chapter,list,archiveClosed:!id('earthArchiveModal').classList.contains('open'),focus:document.activeElement.id,muted:window.TidalAudio.isMuted(),reduce:id('reducedMotionToggle').getAttribute('aria-pressed')};});
 assert.equal(smoke.chapter,'S3');assert.equal(smoke.list,3);assert.equal(smoke.archiveClosed,true);assert.equal(smoke.focus,'trackFile');assert.equal(smoke.muted,true);
 console.log('TRACK B',smoke);
 const points=await p.evaluate(()=>{window.__tidal.set_resolution(320,240);document.querySelector('[data-role="2"]').click();return window.__loadPublicFixture()});
 const sample=()=>p.evaluate(()=>{const id=n=>document.getElementById(n),visible=el=>el.checkVisibility()&&el.getBoundingClientRect().width>0,r=JSON.parse(window.__tidal.replay_snapshot_json());
 const w=JSON.parse(window.__tidal.world_state_json());return {state:r.state,following:r.following===true,physicsRole:JSON.parse(window.__tidal.ecology_radar_json()).role,
  fieldHudVisible:visible(id('flightTel')),fieldHud:id('flightTel').textContent,roleControlsVisible:visible(id('roleBar')),datum:id('pointInfo').textContent,
  sunDisabled:id('sun').disabled,sunTitle:id('sunModeLabel').textContent,sun:id('sunLabel').textContent,actualTrackHeight:r.height_m,utc:r.utc_ms,sunModelAvailable:w.sun!==null};});
 await p.waitForFunction(()=>document.getElementById('flightTel').textContent.includes('m/s'));const field=await sample();
 await p.locator('#openEarthArchive').evaluate(e=>e.click());
 await p.locator('[data-subject-id="3104"]').click();await p.getByRole('button',{name:'开始伴飞'}).click();
 await p.waitForFunction(()=>document.getElementById('flightTel').textContent.includes('椭球高 37'));
 const observed=await sample();assert.equal(await p.locator('#immReplayStrip').isVisible(),true);assert.match(await p.locator('#immReplayUtc').textContent(),/17:00:06 UTC/);
 await p.locator('#sun').evaluate(e=>e.dispatchEvent(new Event('input')));const attemptedSlider=await sample();
 const seek=ms=>p.locator('#timeline').evaluate((e,ms)=>{e.value=String(ms);e.dispatchEvent(new Event('input'))},ms);
 await seek(60000);await p.waitForFunction(()=>document.getElementById('flightTel').textContent.includes('椭球高 未知'));const estimated=await sample();
 await seek(points[9]-points[0]+3600000);const gap=await sample();
 const actualArchiveStage=()=>p.locator('#earthArchiveMount [data-stage]').getAttribute('data-stage');
 await seek(1);await p.locator('#reverse').evaluate(e=>e.click());
 await p.waitForFunction(()=>document.getElementById('reverse').getAttribute('aria-pressed')==='false');
 assert.equal(await actualArchiveStage(),'Follow');
 await seek(points.at(-1)-points[0]-1);await p.locator('#immReplayPlay').evaluate(e=>e.click());
 await p.waitForFunction(()=>document.querySelector('#earthArchiveMount [data-stage]')?.dataset.stage==='Arrived');
 await p.locator('#openEarthArchive').evaluate(e=>e.click());
 await p.locator('[data-action="openScience"]').click();assert.equal(await actualArchiveStage(),'Science');
 const sc=await p.locator('.tidal-science').textContent();
 assert.match(sc,/六物种/);assert.match(sc,/409/);assert.match(sc,/283/);assert.match(sc,/5184/);assert.match(sc,/未确认/);
 await p.locator('[data-action="returnGlobe"]').click();assert.equal(await actualArchiveStage(),'Globe');
 await p.locator('#closeEarthArchive').click();console.log('ARCHIVE FLOW (reverse, forward, science, return)',sc);

 await p.locator('#immReplayExit').evaluate(e=>e.click());assert.equal(await p.locator('#immReplayStrip').isVisible(),false);await p.waitForFunction(()=>document.getElementById('flightTel').textContent.includes('m/s'));const back=await sample();
 await p.locator('#flightMode').evaluate(e=>e.click());await seek(0);const reentered=await sample();await p.evaluate(()=>window.__staleFixtureSnapshot());const delayedReadout=await sample();await seek(0);
 await p.locator('#trackFile').setInputFiles({name:'not-a-track.csv',mimeType:'text/csv',buffer:Buffer.from('hello')});
 await p.waitForFunction(()=>document.getElementById('fixReadout').textContent.includes('CSV'));const invalid=await sample();
 const report={baseline:base,renderer:await p.evaluate(()=>window.__tidal.backend_name()),privateData:false,errors,field,observed,attemptedSlider,estimated,gap,back,reentered,delayedReadout,invalid};
 console.log(JSON.stringify(report,null,2));assert.deepEqual(errors,[]);
 for(const [s,state] of [[observed,'observed'],[estimated,'estimated'],[gap,'nodata'],[reentered,'observed']]){assert.equal(s.state,state);assert.equal(s.following,true)}
 assert.equal(observed.actualTrackHeight,37);assert.equal(estimated.actualTrackHeight,null);assert.equal(gap.actualTrackHeight,null);
 if(base){assert.equal(observed.fieldHudVisible,true);assert.equal(observed.sunDisabled,false);assert.match(observed.sunTitle,/与历史 UTC 无关/);assert.match(invalid.datum,/37\.0/);}
 else {assert.equal(field.fieldHudVisible,true);for(const s of [observed,estimated,gap,attemptedSlider,reentered]){assert.equal(s.fieldHudVisible,true);assert.equal(s.roleControlsVisible,false);assert.equal(s.sunDisabled,true)}
 assert.match(observed.fieldHud,/椭球高 37/);assert.doesNotMatch(observed.fieldHud,/AGL|模拟离地|m\/s|°N/);assert.match(estimated.fieldHud,/椭球高 未知/);assert.match(observed.sun,/实测定位和 UTC 推算/);assert.equal(attemptedSlider.sun,observed.sun);assert.match(estimated.sun,/插值位置/);assert.match(gap.sun,/定位断点/);assert.match(gap.fieldHud,new RegExp(new Date(gap.utc).toISOString().slice(11,19)));assert.match(delayedReadout.fieldHud,/椭球高 未知/);assert.equal(observed.sunModelAvailable,true);
 assert.equal(back.fieldHudVisible,true);assert.equal(back.roleControlsVisible,true);assert.equal(back.sunDisabled,false);assert.equal(back.physicsRole,'observer');assert.match(back.fieldHud,/模拟离地/);assert.match(delayedReadout.datum,/等待引擎确认/);assert.match(delayedReadout.sun,/等待定位/);assert.doesNotMatch(delayedReadout.datum,/37\.0/);assert.equal(invalid.following,false);assert.match(invalid.datum,/高度未知/);assert.doesNotMatch(invalid.datum,/37\.0/);}
 if(process.env.SNAPSHOT==='1'){const rb=await p.evaluate(async()=>{const a=await window.__tidal.snapshot_rgba();let n=0;for(let i=0;i<a.length;i+=4)if(a[i]||a[i+1]||a[i+2])n++;return{bytes:a.length,nonblack:n}});assert.ok(rb.nonblack>0);console.log('WebGPU readback',rb);}else{const draws=await p.evaluate(()=>window.__tidal.get_presented_frames());assert.ok(draws>0);console.log('REAL SUBMITTED FRAMES',draws);}console.log(base?'REPRODUCED':'PASS');
 } finally {await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
