'use strict';
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright'),fs=require('fs'),assert=require('node:assert/strict');
const [url,base]=process.argv.slice(2);
(async()=>{const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,headless:true,args:['--no-sandbox','--disable-dev-shm-usage','--enable-unsafe-webgpu','--enable-unsafe-swiftshader','--use-angle=swiftshader','--use-gl=angle','--disable-gpu-sandbox','--disable-gpu-watchdog']});
try{for(const mode of base ? ['before','after'] : ['after']){
 const page=await browser.newPage({viewport:{width:1024,height:720}}),errors=[];page.on('pageerror',e=>errors.push(String(e)));
 await page.route(url,async r=>{const res=await r.fetch();let html=mode==='before'?fs.readFileSync(base,'utf8'):await res.text();
 const marker='<script type="module">';html=html.replace(marker,marker+`
 window.__fixtureChapter=()=>chapterPlayer.snapshot();
 window.__fixtureTrack=()=>{let rows=[],t=1412096406000; for(let i=0;i<23;i++)rows.push([t+i*1800000,0,i*860.14/22/6371.0088*180/Math.PI,null]); pending=parseTrack(JSON.stringify(rows));installTrack();};
 `);assert(html.includes("await m.start($('scene'))"));html=html.replace("await m.start($('scene'))","await m.start_snapshot($('scene'))");await r.fulfill({response:res,body:html});});
 await page.route('**/immersion-hud.js',async r=>{const res=await r.fetch();const script=await res.text();await r.fulfill({response:res,body:script+"\n;(()=>{let create=TidalImmersionHud.createWhisperDirector;window.__chapterForced=0;TidalImmersionHud.createWhisperDirector=function(...args){const dir=create(...args),tr=dir.trigger;dir.trigger=function(k,...rest){if(k?.startsWith('chapter-'))window.__chapterForced++;return tr.call(dir,k,...rest)};return dir;}})();"});});
 await page.addInitScript(()=>{for(const k of ['width','height']){const proto=HTMLCanvasElement.prototype,d=Object.getOwnPropertyDescriptor(proto,k);Object.defineProperty(proto,k,{...d,set(v){d.set.call(this,this.id==='scene'?Math.min(v,k==='width'?320:240):v)}});}});
 await page.goto(url,{waitUntil:'domcontentloaded'});await page.waitForFunction(()=>window.__tidal&&document.querySelector('#engineState').textContent==='RENDERING',null,{timeout:120000});
 // User opens documentary rail, seeks to S6 & plays it; historical segment then begins at 17:00 UTC.
 await page.locator('#toggleChapterRibbon').click();await page.locator('#chapterScrub').evaluate(e=>{e.value='94';e.dispatchEvent(new Event('input'))});await page.locator('#chPlayBtn').click();
 await page.waitForFunction(()=>document.querySelector('#immWhisperTag').textContent.includes('黎明'));
 const draw=()=>page.evaluate(()=>{let by=id=>document.getElementById(id),ch=window.__fixtureChapter(),rs=JSON.parse(window.__tidal.replay_snapshot_json());return{mode:ch.mode,t:ch.t,chapter:ch.chapterId,whisper:by('immWhisperTag').textContent,caption:by('immWhisperText').textContent,utc:by('immReplayUtc').textContent,playing:rs.following,controlsVisible:by('toggleChapterRibbon').checkVisibility(),forceCount:window.__chapterForced};});
 const w1=await draw();await page.waitForFunction(t=>window.__fixtureChapter().t>t+0.4,w1.t);const w2=await draw();
 await page.evaluate(()=>window.__fixtureTrack());await page.locator('#flightMode').evaluate(e=>e.click());
 await page.waitForFunction(()=>document.getElementById('immReplayUtc').textContent.includes('17:00:06'));
 if(mode==='after')await page.waitForFunction(()=>document.getElementById('immWhisperTag').textContent.includes('真实记录'));
 else await page.waitForFunction(()=>document.getElementById('immWhisperTag').textContent.includes('黎明'));
 const onTrack=await draw();await page.waitForTimeout(600);const later=await draw();
 const exitHit=await page.locator('#immReplayExit').evaluate(e=>{const r=e.getBoundingClientRect(),hit=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);return !!(hit===e||e.contains(hit));});
 if(mode==='before'&&!exitHit)await page.locator('#chCloseBtn').click();else if(mode==='after')assert.equal(exitHit,true);
 await page.locator('#immReplayExit').click();if(mode==='after')await page.waitForFunction(()=>!document.getElementById('immWhisperTag').textContent.includes('真实记录')||!document.getElementById('immWhisper').classList.contains('visible'));
 const back=await draw();if(mode==='after'){await page.locator('#toggleChapterRibbon').click();await page.locator('#chPlayBtn').click();await page.waitForFunction(()=>document.getElementById('immWhisperTag').textContent.includes('黎明'));}const resumed=await draw();
 console.log(mode,JSON.stringify({w1,w2,onTrack,later,exitHit,back,resumed,errors}));assert.deepEqual(errors,[]);
 if(mode==='before'){assert.ok(w2.forceCount>w1.forceCount);assert.match(onTrack.caption,/黎明/);assert.equal(onTrack.controlsVisible,true);assert.ok(later.t>onTrack.t);}
 else{assert.equal(w2.forceCount,w1.forceCount);assert.match(onTrack.whisper,/真实记录/);assert.equal(onTrack.controlsVisible,false);assert.equal(onTrack.mode,'paused');assert.equal(onTrack.t,later.t);assert.equal(later.forceCount,onTrack.forceCount);assert.equal(back.t,onTrack.t);assert.equal(back.controlsVisible,true);assert.equal(resumed.mode,'playing');assert.equal(resumed.chapter,'S6');assert.match(resumed.whisper,/黎明/);}
 await page.close();
}}finally{await browser.close();}})().catch(e=>{console.error(e);process.exitCode=1});
