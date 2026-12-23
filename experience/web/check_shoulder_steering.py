"""Exercise actual C/R and yaw inputs on the public challenge, Riisa Rust page or public offline HTML.
CHROMIUM=/path/to/chromium python check_shoulder_steering.py http://localhost:8000/experience/web/
Add ?habitat=riisa&renderer=survey-wgpu to require Rust; a file: URL must be a public demo.
"""
import os,sys
from playwright.sync_api import sync_playwright
url=sys.argv[1];rust='renderer=survey-wgpu' in url
args=['--disable-dev-shm-usage','--use-gl=angle','--enable-unsafe-swiftshader']+(['--use-angle=vulkan','--enable-unsafe-webgpu','--use-vulkan=swiftshader','--enable-features=Vulkan','--disable-vulkan-surface'] if rust else ['--use-angle=swiftshader'])
with sync_playwright() as pw:
 browser=pw.chromium.launch(executable_path=os.environ.get('CHROMIUM') or None,args=args)
 try:
  p=browser.new_page(viewport={'width':560,'height':340},reduced_motion='reduce',offline=url.startswith('file:'));p.set_default_timeout(60000)
  errs=[];net=[];p.on('pageerror',lambda e:errs.append(str(e)));p.on('request',lambda r:net.append(r.url) if url.startswith('file:') and r.url.startswith(('http:','https:')) else None)
  p.add_init_script("localStorage.setItem('tidal-flight-quality','speed')");p.goto(url,wait_until='commit')
  p.wait_for_function("document.getElementById('passageCanvas')?.dataset.ready&&document.getElementById('passageIntro')?.hidden",polling=100)
  if rust:
   assert p.get_attribute('#passageCanvas','data-renderer')=='rust-wgpu';p.keyboard.press('KeyG')
  p.wait_for_function('passageCanvas.dataset.flight',polling=100)
  for key,side,sign in [('KeyA',.57,-1),('ArrowRight',-.57,1)]:
   p.keyboard.press('KeyC');p.wait_for_function("n=>Math.abs(Number(passageCanvas.dataset.camera.split(',')[0])-n)<.001",arg=side,polling=90)
   yaw=float(p.get_attribute('#passageCanvas','data-flight').split(',')[2]);p.keyboard.down(key)
   p.wait_for_function("([a,s])=>s*Math.sin(Number(passageCanvas.dataset.flight.split(',')[2])-a)>.12",arg=[yaw,sign],polling=90);p.keyboard.up(key)
   assert abs(float(p.get_attribute('#passageCanvas','data-camera').split(',')[0])-side)<.001
  p.keyboard.press('KeyR');p.wait_for_function("passageCanvas.dataset.camera==='0.000,-0.090,1.000'",polling=100)
  x,y=p.evaluate("()=>{for(let x=60;x<380;x+=20)for(let y=95;y<235;y+=12)if([[x,y],[x+82,y-16]].every(([a,b])=>document.elementFromPoint(a,b)===passageCanvas))return [x,y];throw Error('no exposed canvas')}")
  p.mouse.move(x,y);p.mouse.down();p.mouse.move(x+82,y-16,steps=3);p.mouse.up();p.wait_for_function("Number(passageCanvas.dataset.camera.split(',')[0])>.12",polling=100)
  p.keyboard.down('KeyA');p.wait_for_function("Math.abs(Number(passageCanvas.dataset.camera.split(',')[0]))<.001",polling=100);p.keyboard.up('KeyA')
  # Opening M during temporary Alt observation must restore the pilot's previous camera.
  # Restart on the same public URL: the challenge ends after ~90 wall-clock seconds, even on slow software GPUs.
  p.reload(wait_until='domcontentloaded')
  p.wait_for_function("document.getElementById('passageCanvas')?.dataset.ready&&document.getElementById('passageIntro')?.hidden",polling=100)
  if rust:
   assert p.get_attribute('#passageCanvas','data-renderer')=='rust-wgpu';p.keyboard.press('KeyG')
  p.wait_for_function('passageCanvas.dataset.flight',polling=100)
  p.keyboard.press('KeyR');p.wait_for_function("passageCanvas.dataset.camera==='0.000,-0.090,1.000'",polling=100)
  p.keyboard.down('AltLeft')
  for _ in range(4):p.keyboard.press('ArrowRight')
  for _ in range(3):p.keyboard.press('ArrowUp')
  p.wait_for_function("Number(passageCanvas.dataset.camera.split(',')[0])>.28 && Number(passageCanvas.dataset.camera.split(',')[1])>.08",polling=100)
  p.keyboard.press('KeyM');p.wait_for_function("mapKey.getAttribute('aria-expanded')==='true'",polling=100)
  p.keyboard.up('AltLeft');p.keyboard.press('Escape');p.wait_for_function("mapKey.getAttribute('aria-expanded')==='false'",polling=100)
  p.wait_for_function("Math.abs(Number(passageCanvas.dataset.camera.split(',')[1])+.09)<.01",polling=100)
  assert not errs and not net,(errs,net);print('Both shoulder shots persist through steering; R and mouse-to-keyboard takeover passed.')
 finally:browser.close()
