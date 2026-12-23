"""Sample the public teaching renderer during a continuous climb and descent.
python check_cloud_crossing.py http://127.0.0.1:8000/experience/web/
No private route, weather observation, generated picture or test shader is used."""
import json, os, sys, shutil
from playwright.sync_api import sync_playwright
def probe(url, strict=True):
 with sync_playwright() as pw:
  browser=pw.chromium.launch(executable_path=os.environ.get('CHROMIUM') or shutil.which('chromium'),args=['--disable-dev-shm-usage','--use-angle=swiftshader','--enable-unsafe-swiftshader'])
  page=browser.new_page(viewport={'width':768,'height':432});errors=[]
  page.on('pageerror',lambda e:errors.append(str(e)))
  page.on('console',lambda m:errors.append(m.text) if m.type=='error' and ('SHADER' in m.text or 'WebGL' in m.text) else None)
  page.route('**/__cloud_crossing__.html',lambda r:r.fulfill(content_type='text/html',body='<style>*{margin:0}</style><script type="importmap">{"imports":{"three":"../flight-studio/lib/three.module.min.js"}}</script>'))
  page.goto(url.rstrip('/')+'/__cloud_crossing__.html')
  page.evaluate("""async()=>{
    const [{makeWorld},{solar},{teachingWeather}]=await Promise.all([import('./passage-world.js'),import('./passage.mjs'),import('./passage-weather.mjs')]);
    const canvas=document.body.appendChild(document.createElement('canvas')),w=await makeWorld(canvas,false,true);
    const lat=58.9989,lon=25.985,ms=Date.UTC(2014,8,27,12),sun=solar(ms,lat,lon),weather=teachingWeather(lat,lon,ms,sun.up,true);
    const p={lat,lon,ms,sun,weather,manual:true,speed:0,bank:0,side:0,range:1,escort:true,displayMode:'sharp',inspectFrame:true};
    window.cloudTest=(z,bearing,pitch)=>{
     p.yaw=sun.az+bearing;if(z===null){p.altitude=-100;w.render(p,0,0,pitch,0);window.floor=p.altitude-p.clearance;}
     p.altitude=window.floor+(z===null?565:z);const t=performance.now();w.render(p,0,0,pitch,0);
     const gl=canvas.getContext('webgl2'),W=canvas.width,H=canvas.height,ww=40,hh=26;
     let luminance=[];const raw=new Uint8Array(ww*hh*4);for(const [x,y] of [[.16,.67],[.68,.69],[.43,.23]]){
      gl.readPixels(Math.floor(W*x),H-Math.floor(H*y)-hh,ww,hh,gl.RGBA,gl.UNSIGNED_BYTE,raw);
      let sum=0;for(let k=0;k<raw.length;k+=4)sum+=.2126*raw[k]+.7152*raw[k+1]+.0722*raw[k+2];
      luminance.push(+((sum/(ww*hh)).toFixed(3)));
     }
     const glError=gl.getError();if(glError||W!==768||H!==432)throw Error([glError,W,H]);
     return {luminance,ms:performance.now()-t,agl:p.clearance};
    };window.closeProbe=()=>w.dispose();cloudTest(null,.85,-.071);
  }""")
  page.wait_for_function("document.querySelector('canvas').dataset.groundSurvey==='koeru-dtm5'")
  page.evaluate('cloudTest(null,.85,-.071)');page.wait_for_function("document.querySelector('canvas').dataset.fieldOptics==='koeru-photo-study'")
  sweeps=[];warm=[]
  for heading,pitch,heights in [(.85,-.071,list(range(565,626,3))),(-2.25,-.071,list(reversed(range(565,626,3))))]:
   rows=page.evaluate('([a,pi,z])=>z.map(h=>cloudTest(h,a,pi))',[heading,pitch,heights])
   maxstep=[max(abs(r['luminance'][k]-l['luminance'][k]) for l,r in zip(rows,rows[1:])) for k in range(3)]
   assert all(abs(row['agl']-z)<.2 for row,z in zip(rows,heights))
   sweeps.append({'bearing':heading,'maxBrightnessStep':maxstep,'rows':rows,'agl':heights})
  for z in [18,660]:
   rows=page.evaluate('z=>Array.from({length:8},()=>cloudTest(z,.85,-.071).ms)',z);warm.append(rows[2:])
  page.evaluate('closeProbe()');browser.close()
  if strict:assert max(max(s['maxBrightnessStep']) for s in sweeps)<8 and not errors, (sweeps,errors)
  return {'sweeps':sweeps,'warmTimings':warm,'errors':errors}
if __name__=='__main__':
 print(json.dumps(probe(sys.argv[1]),ensure_ascii=False))
