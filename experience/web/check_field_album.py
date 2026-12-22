"""Actual flight-log page: verify 3D and fallback map. Pass the public web directory URL."""
import os,sys,shutil,tempfile
from pathlib import Path
from PIL import Image,ImageStat
from playwright.sync_api import sync_playwright
url=sys.argv[1].rstrip('/')+'/?journey=1'
artifacts=Path(os.environ.get('ARTIFACTS',tempfile.mkdtemp(prefix='tidal-field-')))
artifacts.mkdir(parents=True,exist_ok=True)
def run(pw,mode):
 gl=mode=='3d'
 b=pw.chromium.launch(executable_path=os.environ.get('CHROMIUM') or shutil.which('chromium'),args=['--no-sandbox','--disable-dev-shm-usage']+(['--use-angle=swiftshader','--enable-unsafe-swiftshader'] if gl else ['--disable-webgl']))
 ctx=b.new_context(viewport={'width':760 if gl else 390,'height':480 if gl else 844},accept_downloads=True)
 p=ctx.new_page();p.set_default_timeout(50000);err=[];http=[]
 p.on('pageerror',lambda e:err.append(str(e)));p.on('request',lambda r:http.append((r.method,r.url)))
 p.goto(url)
 p.wait_for_selector('#passageCanvas[data-sample]' if gl else '#mapCanvas')
 p.wait_for_function("()=>passageTime.textContent.includes('UTC')")
 if gl:
  p.click('#flockPause');p.wait_for_function("()=>flockPause.textContent==='继续'")
 else:
  p.click('#passageToggle');p.wait_for_function("()=>passageToggle.textContent==='继续'")
 t=p.locator('#passageTime').text_content();p.keyboard.press('p')
 p.wait_for_function("()=>fieldShutter.textContent.includes('1')")
 assert t==p.locator('#passageTime').text_content()
 p.click('#passageExit');p.click('#passageIntro details summary')
 fig=p.locator('#passageIntro details figure');assert fig.is_visible()
 p.wait_for_function("()=>document.querySelector('#passageIntro details img').naturalWidth>0")
 assert t in fig.inner_text(),(t,fig.inner_text())
 if gl:assert p.locator('[data-jump]').is_hidden()
 with p.expect_download() as d:p.click('#passageIntro details a')
 d.value.save_as(str(artifacts / (mode+'-photo.jpg')))
 im=Image.open(artifacts / (mode+'-photo.jpg')).convert('RGB')
 std=max(ImageStat.Stat(im.crop((0,0,im.width,im.height-38))).stddev)
 assert std>3 and max(im.width,im.height-38)<=1280,(im.size,std)
 p.screenshot(path=str(artifacts / (mode+'-review.png')))
 assert p.eval_on_selector('#passageIntro','e=>e.scrollWidth<=e.clientWidth+1'), 'menu overflow'
 p.click('[data-back]')
 assert t==p.locator('#passageTime').text_content()
 p.click('#passageExit');p.click('#passageDemo')
 p.wait_for_function("()=>!passageIntro.offsetWidth && passageTime.textContent.includes('UTC')")
 p.click('#passageToggle');p.wait_for_function("()=>passageToggle.textContent==='继续'")
 if gl:
  p.keyboard.press('c')
  p.wait_for_function("()=>Number(passageCanvas.dataset.camera.split(',')[0])>1.25")
 p.evaluate("""()=>{passageRange.value=17400000;passageRange.dispatchEvent(new Event('input'))}""")
 p.wait_for_function("()=>passageTime.textContent.includes('21:50')")
 p.click('#fieldShutter');p.wait_for_function("()=>fieldShutter.textContent.includes('2')")
 pinned=p.locator('#passageTime').text_content()
 cam=p.locator('#passageCanvas').get_attribute('data-camera')
 if gl:p.keyboard.press('r')
 p.evaluate("""()=>{passageRange.value=40000;passageRange.dispatchEvent(new Event('input'))}""")
 p.wait_for_function("()=>!passageTime.textContent.includes('21:50')")
 p.click('#passageExit')
 shelf=p.locator('#passageIntro details')
 if not shelf.evaluate("e=>e.open"):p.click('#passageIntro details summary')
 p.click('[data-jump]');p.wait_for_function("()=>passageTime.textContent.includes('21:50')")
 assert pinned==p.locator('#passageTime').text_content() and p.locator('#passageToggle').text_content()=='继续'
 if gl:assert cam==p.locator('#passageCanvas').get_attribute('data-camera')
 for i in range(4):
  p.click('#fieldShutter');p.wait_for_function("(n)=>fieldShutter.disabled===false&&fieldShutter.textContent.includes(n)||n===6&&fieldShutter.textContent==='手记已满'",arg=3+i)
 assert p.locator('#fieldShutter').is_disabled()
 p.click('#passageExit');p.click('[data-remove]');assert p.locator('#passageIntro details option').count()==5
 p.click('#continueFlight');assert p.locator('#fieldShutter').is_enabled()
 p.reload();p.wait_for_function("()=>passageTime.textContent.includes('UTC')");assert p.locator('#passageIntro details option').count()==0
 assert not err and not [(m,u) for m,u in http if m!='GET'],err
 print(mode,'photo',im.size,'scene stdev',round(std,2),'UTC',pinned,'camera',cam,'errors',err,'non-GET',sum(m!='GET' for m,u in http),flush=True)
 b.close()
with sync_playwright() as pw:
 for name in sys.argv[2:] or ('3d','map'):run(pw,name)
