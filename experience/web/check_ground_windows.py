"""Smoke-test the normal public URLs, not an injected replay.
Usage: CHROMIUM=... python check_ground_windows.py PUBLIC_WEB_DIRECTORY OUTPUT_DIRECTORY.
Use --software for browser without a hardware GPU. The timings are not an FPS gate.
"""
import argparse,json,os,shutil
from pathlib import Path
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright
from PIL import Image,ImageStat
ap=argparse.ArgumentParser();ap.add_argument('base');ap.add_argument('output',type=Path);ap.add_argument('--software',action='store_true');args=ap.parse_args()
base=args.base.rstrip('/')+'/';host=urlsplit(base).netloc;args.output.mkdir(parents=True,exist_ok=True)
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path=os.environ.get('CHROMIUM') or shutil.which('chromium'),args=['--disable-dev-shm-usage']+(['--use-angle=swiftshader','--enable-unsafe-swiftshader'] if args.software else []))
 for site,suffix in [('koeru',''),('riisa','?journey=1&habitat=riisa&sky=clear')]:
  p=b.new_page(viewport={'width':1024,'height':576},device_scale_factor=1);err=[];foreign=[];bad=[]
  p.on('request',lambda r:foreign.append(urlsplit(r.url).netloc) if r.url.startswith(('http:','https:')) and urlsplit(r.url).netloc!=host else None)
  p.on('pageerror',lambda e:err.append(str(e)))
  p.on('response',lambda r:bad.append([r.status,r.url]) if r.status>=400 else None)
  p.add_init_script("""window.studyWeight=0;let x=WebGL2RenderingContext.prototype,names=new WeakMap(),get=x.getUniformLocation,set=x.uniform1f;
   x.getUniformLocation=function(p,n){const l=get.call(this,p,n);if(l)names.set(l,n);return l};
   x.uniform1f=function(l,v){if(names.get(l)==='studyBlend')window.studyWeight=v;return set.call(this,l,v)}""")
  p.goto(base+suffix,wait_until='domcontentloaded',timeout=90000)
  p.wait_for_function("s=>passageCanvas.dataset.groundSurvey===s+'-dtm5'&&!passageCanvas.hidden&&(s!=='riisa'||studyWeight===1)",arg=site,timeout=90000)
  if site=='riisa':
   p.evaluate("()=>{let e=passageRange;e.value=40000;e.dispatchEvent(new Event('input'))}")
   p.wait_for_function("()=>passageToggle.textContent==='继续'")
  p.wait_for_timeout(2150)
  data=p.evaluate("""()=>{const res=performance.getEntriesByType('resource');return {site:passageID.textContent,survey:passageCanvas.dataset.groundSurvey,clock:passageTime.textContent,eye:passageCanvas.dataset.eye,study:studyWeight,gl:passageCanvas.getContext('webgl2').getError(),pixels:[passageCanvas.width,passageCanvas.height],requests:res.length,transferBytes:res.reduce((s,r)=>s+r.transferSize,0),ground:res.filter(x=>x.name.includes('-ground.bin.gz')).map(x=>[x.name.split('/').pop(),x.encodedBodySize])}}""")
  dest=args.output/(site+'.jpg');p.screenshot(path=dest,type='jpeg',quality=89);assert max(ImageStat.Stat(Image.open(dest)).stddev)>8
  assert not err and not foreign and not bad and data['gl']==0,(err,foreign,bad,data)
  assert len(data['ground'])==1 and data['ground'][0][0]==site+'-ground.bin.gz',data
  (args.output/(site+'.json')).write_text(json.dumps(data,ensure_ascii=False,indent=2));print(data,flush=True);p.close()
 b.close()
