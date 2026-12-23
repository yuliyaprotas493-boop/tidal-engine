"""Real Chromium WebGL/WebGPU inputs: seek the public lesson, press G before its queued frame.
The test only controls the frame boundary, never the simulation, bird position, height or camera.
Usage: CHROMIUM=/path/to/chromium python check_seek_takeover.py URL [webgl|rust]
"""
import os,sys,json
from playwright.sync_api import sync_playwright
base=sys.argv[1].split('?')[0].rstrip('/')+'/';native='rust' in sys.argv[2:];name='riisa'
gate="""(()=>{let gate=false,arm=false;const waiting=new Map,raf=requestAnimationFrame.bind(window),del=cancelAnimationFrame.bind(window);window.requestAnimationFrame=cb=>{const id=raf(t=>{if(gate)waiting.set(id,cb);else cb(t)});return id};window.cancelAnimationFrame=id=>{waiting.delete(id);del(id)};
addEventListener('input',e=>{if(arm&&e.target.id==='passageRange'){gate=true;arm=false}},true);
window.pinNextSeek=()=>arm=true;window.releaseSeek=()=>{gate=arm=false;for(const cb of waiting.values())raf(cb);waiting.clear()};window.seekPinned=()=>gate})()"""
with sync_playwright() as pw:
 flags=['--use-gl=angle','--disable-dev-shm-usage','--enable-unsafe-swiftshader']+(['--use-angle=vulkan','--enable-unsafe-webgpu','--use-vulkan=swiftshader','--enable-features=Vulkan','--disable-vulkan-surface'] if native else ['--use-angle=swiftshader'])
 b=pw.chromium.launch(executable_path=os.getenv('CHROMIUM') or None,args=flags);p=b.new_page(viewport={'width':790,'height':530});p.set_default_timeout(100000);p.add_init_script(gate);p.add_init_script("try{localStorage.setItem('tidal-flight-quality','speed')}catch{}")
 errs=[];p.on('pageerror',lambda e:errs.append(str(e)))
 try:
  p.goto(base+'?habitat='+name+('&renderer=survey-wgpu' if native else ''),wait_until='commit')
  p.wait_for_function("passageIntro.hidden&&passageCanvas.dataset.ready&&document.activeElement===passageCanvas")
  p.keyboard.press('k');p.wait_for_function("passageToggle.textContent==='继续'")
  if p.evaluate("journey.classList.contains('view-only')"):p.keyboard.press('h')
  bar=p.locator('#passageRange');bar.wait_for(state='visible')
  def snap():return p.evaluate("()=>({t:+passageRange.value,flight:passageCanvas.dataset.flight?.split(',').map(Number)||null,bird:passageCanvas.dataset.eye,renderer:passageCanvas.dataset.renderer})")
  def seek(ratio,race):
   if race:p.evaluate('pinNextSeek()')
   r=bar.bounding_box();p.mouse.click(r['x']+9+(r['width']-18)*ratio,r['y']+r['height']*.5);stamp=int(bar.input_value())
   assert p.evaluate('seekPinned()')==race
   if not race:p.evaluate('()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))')
   p.locator('#passageCanvas').focus();p.keyboard.press('g')
   p.evaluate('releaseSeek()');p.wait_for_function("manualFlight.getAttribute('aria-pressed')==='true'&&!!passageCanvas.dataset.flight")
   p.evaluate('()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))')
   s=snap();assert s['t']==stamp;s['seek']=stamp
   p.keyboard.press('g');p.wait_for_function("manualFlight.getAttribute('aria-pressed')==='false'")
   return s
  # Same physical slider location, two separate times through the input pipeline.
  ref=seek(.075,False)
  r=bar.bounding_box();p.mouse.click(r['x']+.36*r['width'],r['y']+r['height']*.5);p.evaluate('()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))')
  fast=seek(.075,True)
  print(json.dumps({'stable':ref,'fast':fast,'errors':errs,'gl':p.evaluate("passageCanvas.getContext('webgl2')?.getError()??null")},ensure_ascii=False),flush=True)
  assert (not native or fast['renderer']=='rust-wgpu'),fast['renderer']
  assert ref['seek']==fast['seek'] and ref['flight'][:2]==fast['flight'][:2],(ref,fast)
  assert abs(ref['flight'][5]-72)<.05 and abs(fast['flight'][3]-ref['flight'][3])<.03 and not errs,(ref,fast,errs)
  def click_time(ratio,stamp=True):
   if stamp:p.evaluate('pinNextSeek()')
   r=bar.bounding_box();p.mouse.click(r['x']+9+(r['width']-18)*ratio,r['y']+r['height']*.5);p.locator('#passageCanvas').focus()
   assert p.evaluate('seekPinned()')==stamp
  def two_frames():p.evaluate('()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))')
  click_time(.22);p.keyboard.press('g');p.keyboard.press('g');p.evaluate('releaseSeek()');two_frames()
  assert p.get_attribute('#manualFlight','aria-pressed')=='false'
  click_time(.28);p.keyboard.press('g')
  p.locator('#passageRange').focus();p.keyboard.press('End');p.evaluate('releaseSeek()');two_frames()
  assert p.get_attribute('#manualFlight','aria-pressed')=='false'and p.locator('#passageRange').input_value()==p.get_attribute('#passageRange','max')
  click_time(.32);p.keyboard.press('k');p.keyboard.down('Space');p.evaluate('releaseSeek()')
  p.wait_for_function("manualFlight.getAttribute('aria-pressed')==='true'&&Number(passageCanvas.dataset.motion?.split(',')[1])>2.5")
  climbed=snap();p.keyboard.up('Space')
  p.wait_for_function("Math.abs(Number(passageCanvas.dataset.motion?.split(',')[1]))<1.8")
  p.keyboard.press('k');p.wait_for_function("passageToggle.textContent==='继续'")
  print(json.dumps({'doubleG':'cancelled','staleEnd':'cancelled','heldSpaceClimb':climbed,'keyUp':'no residual climb','errors':errs}),flush=True)
  p.locator('#passageExit').press('Space');p.wait_for_function('!passageIntro.hidden');p.locator('#gameStart').press('Enter')
  p.wait_for_function("passageIntro.hidden&&passageID.textContent.includes('雁阵挑战')&&manualFlight.getAttribute('aria-pressed')==='true'&&!!passageCanvas.dataset.flight")
  game=snap();assert abs(game['flight'][3]-500)<1,game
  assert not errs,errs
  print('restart',game,flush=True)
 finally:b.close()
