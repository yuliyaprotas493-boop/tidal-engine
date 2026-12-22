from pathlib import Path
from PIL import Image
import numpy as np,json,os,http.server,threading,functools
from playwright.sync_api import sync_playwright
import argparse
config=argparse.ArgumentParser(description="Independent real WebGPU gate; no private data, no device FPS claim.")
config.add_argument("--chromium", help="Optional browser executable; otherwise use Playwright Chromium")
config.add_argument("--out",type=Path,required=True)
config.add_argument("--swiftshader",action="store_true",help="Explicit software adapter for repeatable functional checks")
options=config.parse_args();d=Path(__file__).resolve().parents[3];out=options.out;out.mkdir(exist_ok=True,parents=True)
class H(http.server.SimpleHTTPRequestHandler):
 def log_message(self,*a):pass
s=http.server.ThreadingHTTPServer(('127.0.0.1',0),functools.partial(H,directory=str(d)));threading.Thread(target=s.serve_forever,daemon=True).start()
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path=options.chromium,args=(['--disable-dev-shm-usage','--use-gl=angle','--use-angle=vulkan','--enable-unsafe-webgpu','--enable-unsafe-swiftshader','--use-vulkan=swiftshader','--enable-features=Vulkan','--disable-vulkan-surface'] if options.swiftshader else []))
 p=b.new_page(viewport={'width':755,'height':620});errs=[];req=[];p.on('pageerror',lambda e:errs.append(str(e)));p.on('console',lambda x:print(x.type,x.text[:800],flush=True)if x.type in ['error','warning']else None);p.on('request',lambda x:req.append(x.url));p.add_init_script("""window.deviceCount=0;const req=GPUAdapter.prototype.requestDevice;GPUAdapter.prototype.requestDevice=function(...a){deviceCount++;return req.apply(this,a)}""")

 p.add_init_script("""globalThis.gls=[];const gc=HTMLCanvasElement.prototype.getContext;HTMLCanvasElement.prototype.getContext=function(t,...a){if(t.includes('webgl'))gls.push(t);return gc.call(this,t,...a)};globalThis.draws=[];const di=GPURenderPassEncoder.prototype.drawIndexed;GPURenderPassEncoder.prototype.drawIndexed=function(n,...a){draws.push(n);return di.call(this,n,...a)}""")
 p.goto(f'http://127.0.0.1:{s.server_port}/experience/web/geo-pilot.html');p.wait_for_function("document.body.dataset.ready||document.body.dataset.error",timeout=60000);assert p.evaluate('document.body.dataset.ready')=='yes',p.locator('#status').text_content()
 def shot(key):
  p.wait_for_timeout(140);p.locator('canvas').screenshot(path=str(out/(key+'.png')));return np.asarray(Image.open(out/(key+'.png')).convert('RGB'))
 pre=shot('before')
 p.locator('#bird').click();p.wait_for_function("document.body.dataset.hero||document.body.dataset.birdError",timeout=50000);print(p.locator('#birdStatus').text_content(),p.evaluate("document.body.dataset.birdError||''"),flush=True)
 assert p.evaluate('document.body.dataset.hero') and not p.evaluate('document.body.dataset.birdError')
 p.evaluate('window.draws=[];show(0)');after=shot('after');changed=(pre!=after).any(axis=2);ys,xs=np.where(changed);print('frame difference',len(xs), (min(xs),max(xs),min(ys),max(ys)) if len(xs) else None,flush=True)
 backend=p.evaluate('document.body.dataset.poseBackend');stats=json.loads(p.evaluate('document.body.dataset.hero'));ds=p.evaluate('window.draws');assert len(xs)>200 and stats['triangles']==73140 and stats['parts']==12 and stats['maps']==7 and sum(ds[-12:])==73140*3,(stats,ds)
 p.locator('#fly').click();p.keyboard.down('KeyD');p.keyboard.down('Space');p.wait_for_function("()=>{const raw=document.querySelector('#map').dataset.flight;if(!raw)return false;const a=JSON.parse(raw);return a.agl>8 && Math.abs(a.course+2.513)>.15}",timeout=24000);p.keyboard.up('KeyD');p.keyboard.up('Space');p.locator('#fly').click();flight=json.loads(p.locator('canvas').get_attribute('data-flight'));flying=shot('turn')
 stats.update(backend=backend,glb=sum('white-fronted-goose.glb' in u for u in req),skinDrawCounts=ds[-12:],devices=p.evaluate('window.deviceCount'),other3d=p.evaluate('globalThis.gls'),errors=errs,changed=int(len(xs)),bbox=list(map(int,[min(xs),min(ys),max(xs),max(ys)])),afterTurn=flight)
 print(stats,flush=True);assert stats['backend']=='rust' and stats['glb']==1 and stats['devices']==1 and not stats['other3d'] and not errs and abs(flight['course']+2.513)>.05
 (out/'proof.json').write_text(json.dumps(stats,indent=2));b.close()
s.shutdown()
