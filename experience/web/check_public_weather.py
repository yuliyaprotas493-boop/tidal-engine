"""Public production UI only. Supply the web directory URL; retain real screenshots and evidence JSON."""
import sys,os,json,shutil
from pathlib import Path
from playwright.sync_api import sync_playwright
from PIL import Image,ImageStat
if len(sys.argv)!=3:raise SystemExit('usage: check_public_weather.py WEB_DIRECTORY_URL ARTIFACT_DIRECTORY')
root=sys.argv[1].rstrip('/')+'/'
art=Path(sys.argv[2]);art.mkdir(exist_ok=True,parents=True)
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path=os.environ.get('CHROMIUM') or shutil.which('chromium') or shutil.which('google-chrome'),args=['--no-sandbox','--disable-dev-shm-usage','--use-angle=swiftshader','--enable-unsafe-swiftshader'])
 stats=[]
 for mode in ('clear','shower'):
  p=b.new_page(viewport={'width':900,'height':560},device_scale_factor=1)
  p.set_default_timeout(65000)
  errors=[];urls=[]
  p.on('pageerror',lambda e:errors.append(str(e)))
  p.on('console',lambda m:errors.append(m.text[:680]) if m.type=='error' else None)
  p.on('request',lambda r:urls.append(r.url))
  p.goto(root+'?journey=1&habitat=riisa&sky='+mode)
  p.wait_for_function("()=>passageID.textContent.includes('里萨')&&passageCanvas.dataset.sample&& !passageCanvas.hidden")
  p.evaluate("()=>{let e=passageRange;e.value=40000;e.dispatchEvent(new Event('input'))}")
  p.wait_for_function("()=>passageToggle.textContent==='继续'&&passageTime.textContent.includes(':40 UTC')")
  p.wait_for_timeout(250)
  p.click('#fieldShutter');p.wait_for_function("()=>fieldShutter.textContent.includes('1')")
  p.click('#passageExit');p.click('#passageIntro details summary')
  with p.expect_download() as dl:p.click('#passageIntro details a')
  dl.value.save_as(art/(mode+'-riisa-camera.jpg'))
  filenames=[u for u in urls if u.startswith('http') and '/landcover/' in u]
  assert not [u for u in urls if u.startswith(('http:','https:')) and not u.startswith(root.split('/experience/web/')[0])],urls
  im=Image.open(art/(mode+'-riisa-camera.jpg')).convert('RGB');rgb=im.crop((0,0,im.width,im.height-38))
  sd=ImageStat.Stat(rgb).stddev;assert max(sd)>4,sd
  read=p.evaluate("()=>({eye:passageCanvas.dataset.eye,pixels:[passageCanvas.width,passageCanvas.height],clock:passageTime.textContent,name:passageID.textContent,max:passageRange.max,rate:passageSpeed.value,gl:passageCanvas.getContext('webgl2').getError()})")
  assert read['max']=='75000' and read['rate']=='1' and read['gl']==0 and not errors,(read,errors)
  stats.append({'mode':mode,**read,'region_files':[u.split('/')[-1] for u in filenames],'image':im.size,'stdev':sd})
  print(stats[-1],flush=True)
  p.close()
 b.close()
(art/'summary.json').write_text(json.dumps(stats,ensure_ascii=False,indent=2))

