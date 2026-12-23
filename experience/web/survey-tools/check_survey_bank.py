"""Local real-render regression for visible quantisation contours on the surveyed Riisa bank.
Run from the repository: python experience/web/survey-tools/check_survey_bank.py --out /tmp/bank.png
Requires Pillow, NumPy, Playwright and Chromium. No track file is read. This fixed public teaching
view checks its own aliasing failure, not device performance or the project's general aesthetics.
"""
import argparse, base64, functools, http.server, io, pathlib, threading
import numpy as np
from PIL import Image
from playwright.sync_api import sync_playwright
parser=argparse.ArgumentParser();parser.add_argument('--root',type=pathlib.Path,default=pathlib.Path(__file__).resolve().parents[3])
parser.add_argument('--out',type=pathlib.Path,required=True);parser.add_argument('--chromium')
args=parser.parse_args()
class Static(http.server.SimpleHTTPRequestHandler):
 def log_message(self,*args):pass
server=http.server.ThreadingHTTPServer(('127.0.0.1',0),functools.partial(Static,directory=str(args.root.resolve())))
threading.Thread(target=server.serve_forever,daemon=True).start()
with sync_playwright() as pw:
 browser=pw.chromium.launch(executable_path=args.chromium,args=['--no-sandbox','--disable-dev-shm-usage','--use-angle=swiftshader','--enable-unsafe-swiftshader'])
 page=browser.new_page(viewport={'width':700,'height':394},device_scale_factor=1);errors=[]
 page.on('pageerror',lambda e:errors.append(str(e)));page.on('console',lambda m:errors.append(m.text) if m.type=='error' else None)
 page.route('**/bank-test.html',lambda r:r.fulfill(content_type='text/html',body='<!doctype html><meta charset="utf-8"><style>*{margin:0}</style><script type="importmap">{"imports":{"three":"../flight-studio/lib/three.module.min.js"}}</script>'))
 page.goto(f'http://127.0.0.1:{server.server_port}/experience/web/bank-test.html')
 page.evaluate("""async()=>{const {makeWorld}=await import('./passage-world.js'),{solar}=await import('./passage.mjs'),{teachingWeather}=await import('./passage-weather.mjs');
 const c=document.createElement('canvas');document.body.append(c);const w=await makeWorld(c,false,true);
 const lon=24.9756183,lat=58.4921830,ms=Date.parse('2014-10-05T09:45:00Z'),sun=solar(ms,lat,lon);
 window.sampleBank=(save)=>{const p={lon,lat,ms,sun,yaw:2.7468,manual:true,side:0,speed:0,range:1,bank:0,altitude:23.45,cameraHeight:23.45,escort:false,displayMode:'detail',inspectFrame:true,weather:teachingWeather(lat,lon,ms,sun.up,true)};
 w.render(p,.14,0,-.22,0);return {grid:c.dataset.groundSurvey,agl:p.clearance,gl:c.getContext('webgl2').getError(),image:save?c.toDataURL():null}}}""")
 for i in range(28):
  state=page.evaluate('sampleBank(false)');page.wait_for_timeout(100)
  if i>10 and state.get('grid')=='riisa-dtm5':break
 state=page.evaluate('sampleBank(true)');assert state['grid']=='riisa-dtm5' and 6<=state['agl']<=10 and state['gl']==0 and not errors,(state.get('grid'),state.get('agl'),errors)
 data=base64.b64decode(state.pop('image').split(',')[1]);args.out.write_bytes(data);bird=np.asarray(Image.open(io.BytesIO(data)).convert('RGB'))@[.21,.72,.07]
 assert bird.shape==(394,700) and bird.std()>10;roi=bird[260:365,68:245];edge=np.abs(4*roi[1:-1,1:-1]-roi[2:,1:-1]-roi[:-2,1:-1]-roi[1:-1,2:]-roi[1:-1,:-2])
 p95=float(np.percentile(edge,95));print(dict(clearanceM=state['agl'],bankLumaLaplacianP95=p95,gl=state['gl'],errors=errors,image=str(args.out)));assert p95<9,'Alias contours in the near, currently untextured bank. Reassess this local ROI if the ground material changes.'
 browser.close()
server.shutdown()
