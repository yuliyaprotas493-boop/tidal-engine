"""Exercise pause/resume through real inputs and failure containment on a real WebGPU device."""
import argparse, functools, http.server, json, math, threading
from pathlib import Path
from playwright.sync_api import sync_playwright
opt=argparse.ArgumentParser(description=__doc__);opt.add_argument('--chromium');opt.add_argument('--swiftshader',action='store_true');opt.add_argument('--out',type=Path,required=True);a=opt.parse_args()
root=Path(__file__).resolve().parents[3];a.out.mkdir(exist_ok=True,parents=True)
class Handler(http.server.SimpleHTTPRequestHandler):
 def log_message(self,*args): pass
server=http.server.ThreadingHTTPServer(('127.0.0.1',0),functools.partial(Handler,directory=root));threading.Thread(target=server.serve_forever,daemon=True).start()
site=f'http://127.0.0.1:{server.server_port}/experience/web/geo-pilot.html'
args=['--disable-dev-shm-usage','--use-gl=angle','--use-angle=vulkan','--enable-unsafe-webgpu','--enable-unsafe-swiftshader','--use-vulkan=swiftshader','--enable-features=Vulkan','--disable-vulkan-surface'] if a.swiftshader else []
proof={}
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path=a.chromium,args=args)
 def boot(edge=False):
  page=b.new_page(viewport={'width':760,'height':660});errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
  page.add_init_script("""{const req=GPUAdapter.prototype.requestDevice,get=GPUCanvasContext.prototype.getCurrentTexture;
    GPUAdapter.prototype.requestDevice=async function(...s){return window.testDevice=await req.apply(this,s)};
    GPUCanvasContext.prototype.getCurrentTexture=function(...s){if(window.testDrop){window.testDrop=false;throw new DOMException('Directed presentation failure','InvalidStateError')}return get.apply(this,s)};}""")
  if edge:
   # Only move the teaching start to 7.6 m inside the safety bound. Use the real public DTM.
   html=(root/'experience/web/geo-pilot.html').read_text()
   assert 'lon:24.9718,lat:58.49247' in html
   page.route(site,lambda route:route.fulfill(body=html.replace('lon:24.9718,lat:58.49247','lon:24.9718,lat:58.46027'),content_type='text/html'))
  page.goto(site);page.wait_for_function("document.body.dataset.ready||document.body.dataset.error",timeout=55000)
  assert page.locator('body').get_attribute('data-ready')=='yes',page.locator('#status').inner_text()
  return page,errors
 def snap(p): return json.loads(p.locator('#map').get_attribute('data-flight'))
 def ready(p): p.wait_for_function("document.querySelector('#map').dataset.flight")
 def flight_at(p,js):
  # Capture within one uninterruptible task, never mix geometry from two RAF callbacks.
  return p.evaluate("()=>{"+js+";return JSON.parse(document.querySelector('#map').dataset.flight)}")
 def dist(s,t):
  return math.hypot((s['lat']-t['lat'])*111195,(s['lon']-t['lon'])*111195*math.cos(s['lat']*math.pi/180))
 p,errors=boot();p.get_by_role('button',name='400 米').click();p.locator('#fly').click();ready(p)
 p.keyboard.down('KeyD');p.keyboard.down('Space');p.wait_for_function("JSON.parse(document.querySelector('#map').dataset.flight).agl>402")
 p.keyboard.up('KeyD');p.keyboard.up('Space')
 old=flight_at(p,"document.querySelector('#fly').click()");assert p.locator('body').get_attribute('data-flying')=='no'
 p.wait_for_timeout(600);assert snap(p)==old
 # Use the browser's own RAF immediately after the first resumed frame; do not simulate a clock.
 resumed=p.evaluate("""()=>new Promise(resolve=>{document.querySelector('#fly').click();requestAnimationFrame(()=>{document.querySelector('#fly').click();resolve(JSON.parse(document.querySelector('#map').dataset.flight));})})""")
 assert 0<=resumed['utcMs']-old['utcMs']<=120.01 and dist(resumed,old)<=3.5 and abs(resumed['altitude']-old['altitude'])<2,(resumed,old)
 proof['resume']={'paused':old,'firstPresented':resumed,'meters':dist(resumed,old),'clockDeltaMs':resumed['utcMs']-old['utcMs']}
 p.evaluate('testDrop=true;document.querySelector("#fly").click()');p.wait_for_function("document.body.dataset.flightError",timeout=12000)
 assert p.locator('body').get_attribute('data-flying')=='no' and p.locator('#fly').is_disabled() and snap(p)==resumed
 p.wait_for_timeout(200);assert snap(p)==resumed and not errors,errors
 assert p.get_by_role('button',name='100 米').is_disabled() and p.locator('#bird').is_disabled()
 p.evaluate('show(0)');assert snap(p)==resumed and '已停止' in p.locator('#status').inner_text()
 proof['presentFailure']={'cause':p.locator('body').get_attribute('data-flight-error'),'status':p.locator('#status').inner_text(),'unchanged':True,'errors':errors}
 p.close();p,errors=boot();p.locator('#fly').click();ready(p)
 prev=flight_at(p,"document.querySelector('#fly').click()");p.evaluate('testDevice.destroy()')
 p.wait_for_function("document.body.dataset.flightError==='device-lost'",timeout=10000)
 assert p.locator('#fly').is_disabled() and '设备已断开' in p.locator('#status').inner_text() and snap(p)==prev and not errors,errors
 proof['destroyedDevice']={'status':p.locator('#status').inner_text(),'positionAndClockUnchanged':True,'errors':errors};p.close()
 p,errors=boot(edge=True);p.locator('#fly').click();ready(p)
 p.wait_for_function("document.body.dataset.flying==='no' && document.querySelector('#status').textContent.includes('窗口边缘')",timeout=20000)
 s=snap(p);assert .03<=(s['lat']-58.459)/.04<=.035 and not errors,(s,errors)
 proof['directedSurveyBoundary']={'lastPresented':s,'status':p.locator('#status').inner_text(),'actualPublicDEM':True,'directedStart':True,'errors':errors};b.close()
server.shutdown();(a.out/'proof.json').write_text(json.dumps(proof,indent=2,ensure_ascii=False));print(json.dumps(proof,ensure_ascii=False),flush=True)
