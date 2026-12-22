"""Run on a public HTML built outside the repository with pack_private.py --demo.
Require Playwright + Chromium. Only file: mode, no server, personal input, or remote requests.
Usage: CHROMIUM=/path/to/chromium python check_offline_bird.py /path/to/demo.html
"""
from pathlib import Path
import hashlib,os,shutil,sys
from playwright.sync_api import sync_playwright
web=Path(__file__).resolve().parent
model=(web.parent/'flight-studio/models/white-fronted-goose.glb').read_bytes()
target=Path(sys.argv[1]).resolve()
assert 'localFile:new Blob' not in target.read_text(), 'Only check a public demo'
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path=os.getenv('CHROMIUM') or shutil.which('chromium'),args=['--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage'])
 for mode in ['native','fallback','chart']:
  p=b.new_page(offline=True,viewport={'width':640,'height':360});errs=[];net=[]
  p.on('pageerror',lambda e:errs.append(str(e)))
  p.on('request',lambda r:net.append(r.url) if r.url.startswith(('http:','https:')) else None)
  p.add_init_script("""window.birdReads=0;const f=window.fetch;window.fetch=function(u,...args){if(typeof u==='string'&&u===globalThis.maps?.packedBird)birdReads++;return f.call(this,u,...args)}""")
  if mode=='fallback':p.add_init_script("Object.defineProperty(window,'DecompressionStream',{value:undefined})")
  if mode=='chart':p.add_init_script("const get=HTMLCanvasElement.prototype.getContext;HTMLCanvasElement.prototype.getContext=function(k,...args){return k==='webgl2'?null:get.call(this,k,...args)}")
  p.goto(target.as_uri(),wait_until='domcontentloaded')
  if mode=='chart':
   p.wait_for_function("()=>!mapCanvas.hidden&&!passageControls.hidden")
   assert p.evaluate("()=>birdReads===0&&!!maps.packedBird")
  else:
   p.wait_for_function("()=>!passageCanvas.hidden&&!!passageCanvas.dataset.sample",timeout=90000)
   size,dig,n,gl=p.evaluate("""async()=>{const urls=await Promise.all(Array.from({length:8},()=>tidalBirdURL()));if(new Set(urls).size!==1)throw Error('duplicate URL');const b=await(await fetch(urls[0])).arrayBuffer(),h=await crypto.subtle.digest('SHA-256',b);return [b.byteLength,[...new Uint8Array(h)].map(v=>v.toString(16).padStart(2,'0')).join(''),birdReads,passageCanvas.getContext('webgl2').getError()]}""")
   assert (size,dig,n,gl)==(len(model),hashlib.sha256(model).hexdigest(),1,0),(mode,size,dig,n,gl)
  assert not errs and not net,(mode,errs,net);print(mode,'OK',flush=True);p.close()
 b.close()
