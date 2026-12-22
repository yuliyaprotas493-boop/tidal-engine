"""Real public renderer: ensure a ground shower does not cut a horizontal edge through the cloud tops.
Usage: python check_cloud_horizon.py http://127.0.0.1:8000/experience/web/
The probe viewport is native 1280x720, not a frame-rate benchmark."""
import os,sys,shutil
from playwright.sync_api import sync_playwright
url=sys.argv[1].rstrip('/')+'/'
with sync_playwright() as pw:
 browser=pw.chromium.launch(executable_path=os.environ.get('CHROMIUM') or shutil.which('chromium'),args=['--disable-dev-shm-usage','--use-angle=swiftshader','--enable-unsafe-swiftshader'])
 page=browser.new_page(viewport={'width':1280,'height':720});errors=[]
 page.on('pageerror',lambda err:errors.append(str(err)))
 # No duplicate running renderer. The renderer, GLBs, geodata and meteorology
 # below are the normal public modules; no replacement shader or private data.
 page.route('**/__horizon_probe__.html',lambda r:r.fulfill(content_type='text/html',body='<script type="importmap">{"imports":{"three":"../flight-studio/lib/three.module.min.js"}}</script>'))
 page.goto(url+'__horizon_probe__.html')
 receipt=page.evaluate("""async()=>{
  const [{makeWorld},{solar},{teachingWeather}]=await Promise.all([import('./passage-world.js'),import('./passage.mjs'),import('./passage-weather.mjs')]);
  const canvas=document.body.appendChild(document.createElement('canvas')),w=await makeWorld(canvas,false,true);
  const ms=Date.UTC(2014,8,27,12),lat=58.9989,lon=25.985,sun=solar(ms,lat,lon),weather=teachingWeather(lat,lon,ms,sun.up,true),samples=[];
  for(const bearing of [.85,-2.25]){
   const p={lat,lon,yaw:sun.az+bearing,ms,sun,weather,manual:true,altitude:-100,speed:0,bank:0,side:0,range:1,escort:true,displayMode:'sharp',inspectFrame:true};
   w.render(p,0,0,-.071,1/60);
   p.altitude=p.altitude-p.clearance+1600;w.render(p,0,0,-.071,1/60);
   const gl=canvas.getContext('webgl2'),W=canvas.width,H=canvas.height;
   if(W!==1280||H!==720||gl.getError()!==0)throw Error('expected native 720p WebGL');
   // Source-image rows 291..334 straddle the previously visible end of the
   // far terrain fan. Work from the live framebuffer, not CSS or a saved JPEG.
   for(const x of [100,640,930]){
    const h=44,cols=20,raw=new Uint8Array(h*cols*4);gl.readPixels(x,H-335,cols,h,gl.RGBA,gl.UNSIGNED_BYTE,raw);
    let sum=0;for(let col=0;col<cols;col++){
     let peak=0;for(let j=1;j<h;j++)for(let c=0;c<3;c++){
      const k=4*(j*cols+col)+c;peak=Math.max(peak,Math.abs(raw[k]-raw[k-4*cols]));
     }sum+=peak;
    }samples.push(sum/cols);
   }
  }
  w.dispose();return {rain:weather.rainMmH,deck:weather.cloudBaseM,samples}
 }""")
 browser.close()
 assert not errors and receipt['rain']>3, (errors,receipt)
 assert max(receipt['samples'])<=3,receipt
 print(receipt)
