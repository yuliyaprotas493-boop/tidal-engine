"""Public-scene visual regression. python check_bird_ground_shadow.py BASE_URL OUTPUT_DIR. Not a hardware FPS measurement."""
from pathlib import Path
import json,base64,http.server,threading,functools
from PIL import Image,ImageDraw
import numpy as np
from playwright.sync_api import sync_playwright
import sys,os,shutil
P=Path(sys.argv[2]).resolve();P.mkdir(parents=True,exist_ok=True)
base=sys.argv[1].rstrip('/')+'/'
u=base+'check-posed-shadow-frame.htm'
# Test-only exposure for independent pixel projection. The product has no test switch and no state publication.
anchor='un.birdShadowWeight.value=power;if(!wasSampled){canvas.dataset'
change="un.birdShadowWeight.value=window.occludes===false?0:power;window.poseProbe={weight:power,ndc:off=>scratch.copy(pos).addScaledVector(light,-off/light.y).project(layer.camera).toArray(),mask:canvas2.toDataURL()};if(!wasSampled){canvas.dataset"
def inspected(route):
 from urllib.request import urlopen
 with urlopen(route.request.url,timeout=15) as r:source=r.read().decode()
 assert source.count(anchor)==1,'Production pose hook changed';route.fulfill(status=200,body=source.replace(anchor,change),content_type='application/javascript')
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path=os.environ.get('CHROMIUM') or shutil.which('chromium'),args=['--no-sandbox','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage'])
 page=b.new_page(viewport={'width':864,'height':486});faults=[];page.on('pageerror',lambda e:faults.append(str(e)));page.on('console',lambda m:faults.append(m.text[:1200]) if m.type=='error' else None)
 page.route('**/check-posed-shadow-frame.htm',lambda r:r.fulfill(content_type='text/html',body='<style>*{margin:0}</style><script type="importmap">{"imports":{"three":"../flight-studio/lib/three.module.min.js"}}</script>'));page.route('**/passage-world.js',inspected);page.goto(u)
 page.evaluate('''async()=>{const {makeWorld}=await import('./passage-world.js'),{solar}=await import('./passage.mjs'),{teachingWeather}=await import('./passage-weather.mjs'); const c=window.c=document.body.appendChild(document.createElement('canvas'));let w=await makeWorld(c,false,true);const lat=59.002307942708335,lon=26.007605794270834;
 window.make=(h,hr,side=0,clear=null,fg=0)=>{const ms=Date.UTC(2014,8,30)+hr*3600000, sun=solar(ms,lat,lon),weather=teachingWeather(lat,lon,ms,sun.up,true),yaw=sun.az+Math.PI+side;if(clear!==null)weather.cloudCover=clear;const p={lat,lon,ms,sun,weather,manual:true,speed:15,yaw,bank:0,side:0,range:1,escort:false,displayMode:'sharp',inspectFrame:true,flightPitch:0,flightRoll:0,glideBlend:fg};const test={...p,altitude:-100};w.render(test,0,0,-.45,0);return{...p,altitude:test.altitude-test.clearance+h}};
 window.paint=(p,doShadow,dt,receipt)=>{window.occludes=doShadow;w.render(p,dt,0,-.45,0);if(!receipt)return;const q=window.poseProbe,z=q?.ndc(p.clearance);return{shadow:c.dataset.birdShadow??null,agl:p.clearance,ready:c.dataset.survey,weight:(c.dataset.birdShadow?q.weight:0),cloud:p.weather.cloudCover,up:p.sun.up, predicted:z,w:c.width,h:c.height,gl:c.getContext('webgl2').getError(),png:c.toDataURL(),mask:q?.mask}};
 window.p=make(6,9.4);paint(p,true,.1,false);}''')
 page.wait_for_function("c.dataset.survey==='ready'&&c.dataset.groundSurvey==='koeru-dtm5'");page.evaluate('p=make(6,9.4);paint(p,true,.05,false)');page.wait_for_timeout(700)
 receipts={}
 for name,h,t,side,cloud,glide,advance in [('nat-low',6,9.4,.4,None,0,.1),('glide',6,9.4,.4,.17,1,.23),('wing',6,9.4,.4,.17,0,.12),('right',6,10.9,-.4,.17,0,.06),('overlap',6,9.4,0,.17,0,.1),('shade',6,9.4,.4,.99,0,.1),('night',6,23,.4,None,0,0),('high',100,9.4,.4,None,0,.1)]:
  page.evaluate('q=>{p=make(...q.slice(0,5));paint(p,true,q[5],false)}',[h,t,side,cloud,glide,advance])
  mask=None;out={}
  for on in (False,True):
   r=page.evaluate('flag=>paint(p,flag,0,true)',on);png=r.pop('png');mask=r.pop('mask',None);(P/(name+('-after' if on else '-before')+'.png')).write_bytes(base64.b64decode(png.split(',')[1]));out=r
  if mask:(P/(name+'-mask.png')).write_bytes(base64.b64decode(mask.split(',')[1]))
  a=np.array(Image.open(P/(name+'-before.png')).convert('RGB')).astype('int');bb=np.array(Image.open(P/(name+'-after.png')).convert('RGB')).astype('int');d=(a-bb).mean(axis=2);yy,xx=np.where(d>1)
  out.update(n=int(len(xx)),maxDark=int(d.max()),bbox=[int(v) for v in (xx.min(),yy.min(),xx.max(),yy.max())] if len(xx) else None);receipts[name]=out;print(name,out,flush=True)
 assert not faults,faults
 for name in ('nat-low','wing','glide','right'):
  r=receipts[name]; px=(r['predicted'][0]+1)*r['w']/2;py=(1-r['predicted'][1])*r['h']/2
  x0,y0,x1,y1=r['bbox'];assert r['gl']==0 and r['n']>300 and r['maxDark']>12 and x0-3<px<x1+3 and y0-3<py<y1+3,(name,r)
 for name in ('high','night','shade'):assert receipts[name]['shadow'] is None and receipts[name]['n']==0,name
 assert receipts['overlap']['n']<20
 assert (P/'glide-mask.png').read_bytes()!=(P/'wing-mask.png').read_bytes(),'the shadow did not follow the actual animation'
 (P/'actual.json').write_text(json.dumps(receipts,indent=2));b.close()
