"""Optional browser acceptance. Requires Python playwright and Chromium. Only localhost is served."""
from pathlib import Path
from playwright.sync_api import sync_playwright
import os,sys,time,json,functools,http.server,threading,urllib.parse
D=Path(__file__).resolve().parent;repo=D.parents[2];rel=repo
class H(http.server.SimpleHTTPRequestHandler):
 def log_message(self,*a):pass
 def do_GET(self):
  name=urllib.parse.urlsplit(self.path).path
  if name in ['/experience/flight-studio/flock.js','/experience/web/pose-test-reference.js']:
   f='experience/flight-studio/flock.js' if 'flock.js' in name else 'experience/web/wingmates.js'
   t=(repo/f).read_text().replace('this.canvas=canvas;this.scene=','globalThis.$layer=this;this.canvas=canvas;this.scene=')
   if 'pose-test-reference' in name:
    setting="const setting=new URLSearchParams(location.search).get('boneCore');"
    assert setting in t
    t=t.replace(setting,"const setting='js';")
   self.send_response(200);self.send_header('Content-Type','text/javascript');self.end_headers();self.wfile.write(t.encode());return
  super().do_GET()
 def translate_path(self,path):
  name=urllib.parse.urlsplit(path).path.lstrip('/')
  if name=='bench/paired.mjs':return str(D/'paired.mjs')
  return super().translate_path(path)
h=http.server.ThreadingHTTPServer(('127.0.0.1',0),functools.partial(H,directory=repo));threading.Thread(target=h.serve_forever,daemon=True).start()
with sync_playwright() as t:
 b=t.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH'),args=['--no-sandbox','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage'])
 out={}
 for mode in ['rust','missing','three']:
  p=b.new_page(viewport={'width':600,'height':360},reduced_motion='reduce')
  errors=[];requests=[];p.on('pageerror',lambda e:errors.append(str(e)));p.on('request',lambda r:requests.append(r.url) if r.url.endswith('wingmate-pose.wasm') else None)
  if mode=='missing':p.route('**/wingmate-pose.wasm',lambda r:r.fulfill(status=404,body=''))
  p.goto(f'http://localhost:{h.server_port}/experience/web/?habitat=riisa&boneCore='+('rust' if mode!='three' else 'js'),wait_until='domcontentloaded')
  p.wait_for_function("window.$layer?.companionSource && passageCanvas.dataset.sample",timeout=55000);p.locator('#passageRange').fill('11000');p.wait_for_timeout(350)
  rows=p.evaluate("async()=>await (await import('/bench/paired.mjs')).run($layer)")
  out[mode]={'rows':rows,'errors':errors,'wasmRequests':len(requests)};print(mode,out[mode],flush=True);p.close()
 b.close()

for mode,data in out.items():
 assert data['wasmRequests']==(mode!='three'),(mode,'WASM request count')
 assert not data['errors'],(mode,data['errors'])
 for row in data['rows']:
  assert row['diff']==[0,0] and row['positive'][0]>100 and row['gl']==0,(mode,row)
  assert row['using']==(row['count'] if mode=='rust' else 0),(mode,'fallback',row)
print('Exact rendered pixels, meaningful positive control, missing-WASM fallback, and zero opt-out requests verified.')
