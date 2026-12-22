"""Check actual WebGL2 scene radiance at a public Riisa herbaceous wetland.
Start a static server at the repo root and pass the experience/web/ URL.
Requires Playwright, Pillow and NumPy. CHROMIUM can select a local browser.
This is a visual invariant, not a historical illumination or FPS benchmark.
"""
import base64, io, os, sys
from urllib.parse import urljoin
import numpy as np
from PIL import Image
from playwright.sync_api import sync_playwright

base = sys.argv[1].rstrip('/')+'/'
with sync_playwright() as playwright:
    launch = dict(headless=True)
    if os.environ.get('CHROMIUM'):
        launch.update(executable_path=os.environ['CHROMIUM'])
    if os.environ.get('SOFTWARE_WEBGL')=='1':
        launch['args']=['--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage']
    browser=playwright.chromium.launch(**launch)
    try:
        page=browser.new_page(viewport={'width':640,'height':360},device_scale_factor=1)
        errors=[]
        page.on('pageerror', lambda error: errors.append(str(error)))
        page.route('**/mire-light-check.htm',lambda r:r.fulfill(content_type='text/html',
            body='<script type="importmap">{"imports":{"three":"../flight-studio/lib/three.module.min.js"}}</script>'))
        page.goto(urljoin(base,'mire-light-check.htm'))
        page.evaluate("""async()=>{
          const {makeWorld}=await import('./passage-world.js'),{solar}=await import('./passage.mjs');
          const {teachingWeather}=await import('./passage-weather.mjs');
          const canvas=document.createElement('canvas');document.body.append(canvas);
          const scene=await makeWorld(canvas,false,true);
          window.sample=async function(stamp,ground){
            const ms=Date.parse(stamp),lat=58.4813661,lon=24.9728549,sun=solar(ms,lat,lon);
            const p={lat,lon,ms,sun,manual:true,altitude:ground+10,cameraHeight:ground+10,
              speed:0,bank:0,side:0,range:1,escort:false,yaw:.85,displayMode:'detail',
              inspectFrame:true,weather:teachingWeather(lat,lon,ms,sun.up,true)};
            scene.render(p,.1,0,-.82,0);
            return {ground:p.altitude-p.clearance,agl:p.clearance,
              dtm:canvas.dataset.groundSurvey,error:canvas.getContext('webgl2').getError(),
              data:ground<150?canvas.toDataURL():null}
          };
          window.mireCanvas=canvas;
        }""")
        stamp='2014-10-05T09:45Z'
        page.evaluate('t=>sample(t,180)',stamp)
        page.wait_for_function("mireCanvas.dataset.groundSurvey==='riisa-dtm5'",timeout=60000)
        page.wait_for_function("performance.getEntriesByType('resource').some(e=>e.name.endsWith('/riisa-worldcover-2021.png')&&e.responseEnd>0)",timeout=60000)
        for _ in range(10):
            baseline=page.evaluate('t=>sample(t,180)',stamp)
            page.wait_for_timeout(100)
        levels=[]
        for t in [stamp,'2014-10-05T15:15Z','2014-10-05T20:05Z']:
            got=page.evaluate('a=>sample(...a)',[t,baseline['ground']])
            assert got['error']==0 and abs(got['agl']-10)<.01 and got['dtm']=='riisa-dtm5'
            pixels=np.asarray(Image.open(io.BytesIO(base64.b64decode(got['data'].split(',')[1]))).convert('RGB'))/255.
            assert pixels.shape==(360,640,3)
            patches=np.concatenate([pixels[195:310,46:258],pixels[195:310,392:587]],axis=1)
            lin=np.where(patches<.04045,patches/12.92,((patches+.055)/1.055)**2.4)
            levels.append(float(np.median(lin@np.array([.2126,.7152,.0722]))))
        print('Median linear ground luminance (day, dusk, night):',levels)
        day,dusk,night=levels
        assert 0<night<dusk<day and night<.45*day and not errors,(levels,errors)
    finally:
        browser.close()
