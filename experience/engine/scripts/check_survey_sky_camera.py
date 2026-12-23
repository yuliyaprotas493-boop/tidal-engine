"""Project the public Riisa sun through the official flight camera; verify the actual WebGPU disc."""
import argparse
import functools
import http.server
import io
import json
import math
import threading
from pathlib import Path
from PIL import Image
from playwright.sync_api import sync_playwright

ap = argparse.ArgumentParser(description=__doc__)
ap.add_argument('--root', type=Path, default=Path(__file__).resolve().parents[3])
ap.add_argument('--chromium')
ap.add_argument('--swiftshader', action='store_true')
args = ap.parse_args()

class Files(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a):
        pass

flags = ['--disable-dev-shm-usage', '--use-gl=angle', '--use-angle=vulkan',
         '--enable-unsafe-webgpu', '--enable-unsafe-swiftshader', '--use-vulkan=swiftshader',
         '--enable-features=Vulkan', '--disable-vulkan-surface'] if args.swiftshader else []
DRAW = """async([roll, look])=>{const {stage,truth}=window.setup,{passageLens}=await import('./passage-camera.js');
 const def=truth[0],ca=Float64Array.from(def.camera),w=720,h=405,sunUp=ca[7],az=ca[8],yaw=az-.40,pi=Math.asin(sunUp)-.13;
 const m=passageLens()(pi,look,roll,w/h);ca[2]+=394;ca[3]=yaw;ca[4]=pi;ca.set(m,9);
 const sunH=Math.sqrt(1-sunUp*sunUp),e=sunH*Math.sin(az),n=sunH*Math.cos(az),v=[e*Math.cos(yaw)-n*Math.sin(yaw),sunUp,-e*Math.sin(yaw)-n*Math.cos(yaw)];
 const at=k=>m[k]*v[0]+m[4+k]*v[1]+m[8+k]*v[2];
 const expected=[(.5+.5*at(0)/at(3))*w-.5,(.5-.5*at(1)/at(3))*h-.5];
 const cv=document.querySelector('#map');cv.width=w;cv.height=h;cv.style.cssText='width:720px;height:405px;aspect-ratio:auto';stage.resize(w,h);stage.draw(ca,def.optical,{lat:ca[1],lon:ca[0],altitude:ca[2],yaw,time:.21},{hideBird:true});
 await new Promise(ok=>requestAnimationFrame(()=>requestAnimationFrame(ok)));return expected }"""

server = http.server.ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(Files, directory=args.root))
threading.Thread(target=server.serve_forever, daemon=True).start()
try:
    with sync_playwright() as w:
        b = w.chromium.launch(executable_path=args.chromium, args=flags)
        p = b.new_page(viewport={'width': 800, 'height': 500}, device_scale_factor=1)
        errors = []
        p.on('pageerror', lambda err: errors.append(str(err)))
        p.route('**/survey-camera-test.html', lambda r: r.fulfill(content_type='text/html',
                body='<canvas id="map" width="720" height="405"></canvas>'))
        p.goto('http://localhost:%d/experience/web/survey-camera-test.html' % server.server_port)
        p.evaluate("""async()=>{const {createSurveyStage}=await import('./geo-stage.mjs');
            const truth=await(await fetch('./geo-pilot-poses.json')).json();
            window.setup={truth,stage:await createSurveyStage(document.querySelector('#map'))};}""")
        stats = []
        for roll, look in [(0, 0), (-.057, 0), (.057, 0), (.057, .04)]:
            x, y = p.evaluate(DRAW, [roll, look])
            img = Image.open(io.BytesIO(p.locator('#map').screenshot())).convert('RGB')
            side = 45
            points = [(i, j) for j in range(round(y)-side, round(y)+side+1)
                      for i in range(round(x)-side, round(x)+side+1)
                      if sum(img.getpixel((i, j))) >= 3*252.5]
            assert 10 <= len(points) <= 100, ('disc not isolated', len(points))
            cx = sum(a for a, _ in points)/len(points)
            cy = sum(a for _, a in points)/len(points)
            error = math.hypot(cx-x, cy-y)
            assert error < 0.85, (roll, look, error)
            stats.append({'roll': roll, 'look': look, 'errorPixels': error})
        assert not errors, errors
        p.evaluate('window.setup.stage.dispose()')
        print(json.dumps(stats))
        b.close()
finally:
    server.shutdown()
