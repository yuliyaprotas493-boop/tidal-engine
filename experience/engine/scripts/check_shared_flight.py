"""Actual public entry. No private fixes; directed start only for the geographic boundary case."""
import argparse,functools,http.server,json,math,threading
from pathlib import Path
from playwright.sync_api import sync_playwright
opt=argparse.ArgumentParser(description=__doc__);opt.add_argument('--chromium');opt.add_argument('--swiftshader',action='store_true')
opt.add_argument('--out',type=Path,required=True);opt.add_argument('--case',choices=['handoff','edge','both-lost','follow'],required=True);args=opt.parse_args()
root=Path(__file__).resolve().parents[3];out=args.out;out.mkdir(parents=True,exist_ok=True);mode=args.case
class H(http.server.SimpleHTTPRequestHandler):
 def log_message(self,*args):pass
srv=http.server.ThreadingHTTPServer(('127.0.0.1',0),functools.partial(H,directory=root));threading.Thread(target=srv.serve_forever,daemon=True).start()
flags=['--disable-dev-shm-usage','--use-gl=angle','--use-angle=vulkan','--enable-unsafe-webgpu','--enable-unsafe-swiftshader','--use-vulkan=swiftshader','--enable-features=Vulkan','--disable-vulkan-surface'] if args.swiftshader else []
with sync_playwright() as w:
 b=w.chromium.launch(executable_path=args.chromium,args=flags)
 w,h=(640,400) if mode=='handoff' else (480,300)
 p=b.new_page(viewport={'width':w,'height':h},reduced_motion='reduce');p.set_default_timeout(25000);errors=[];network=[];p.on('pageerror',lambda e:(errors.append(str(e)),print('ERR',e,flush=True)));p.on('console',lambda m:print(m.type,m.text[:190],flush=True) if m.type in ['error','warning'] else None);p.on('request',lambda r:network.append(r.url));p.add_init_script("""{window.gfx=[];const old=HTMLCanvasElement.prototype.getContext;let seq=0,ids=new WeakMap;HTMLCanvasElement.prototype.getContext=function(k,...v){const ctx=old.call(this,k,...v);if(this.id==='passageCanvas'&&['webgl2','webgpu'].includes(k)){if(!ids.has(this))ids.set(this,++seq);gfx.push([k,ids.get(this),!!ctx])}return ctx};const req=GPUAdapter.prototype.requestDevice;window.nDevices=0;GPUAdapter.prototype.requestDevice=async function(...v){nDevices++;return window.theDevice=await req.apply(this,v)}}""")
 if mode=="follow":
  p.add_init_script("""{const d=GPURenderPassEncoder.prototype.drawIndexed;window.gpuDraw={};GPURenderPassEncoder.prototype.drawIndexed=function(n,c,f,...rest){if(c&&f>0)gpuDraw[n+':'+c+':'+f]=(gpuDraw[n+':'+c+':'+f]||0)+1;return d.call(this,n,c,f,...rest)}}""")
  def inspect_route(route):
   r=route.fetch();src=r.text();a="canvas.dataset.drawnWingmates=String(count)";assert a in src;route.fulfill(response=r,body=src.replace(a,a+";window.inspectFlock=p.wildFlock?.slots.map(o=>({id:o.id,vis:o.visible,x:o.screenX,y:o.screenY,lon:o.lon,lat:o.lat,np:o.inRender,near:o.nearLOD}))"))
  p.route('**/geo-game-world.mjs',inspect_route)
 if mode=='both-lost':
  p.add_init_script("""{const old=HTMLCanvasElement.prototype.getContext;HTMLCanvasElement.prototype.getContext=function(k,...a){if(k==='webgl2'&&this.id==='passageCanvas')return null;return old.call(this,k,...a)}}""")
 if mode=='edge':
  # Only the public teaching fixture changes: a short flight outward across the real southern survey boundary.
  def redirect(route):
   import re
   r=route.fetch();src=r.text()
   src,count=re.subn(r'return \[\[0,58.488100.*?\]\]\.map', 'return [[0,58.460235,24.981],[19,58.45888,24.981],[35,58.456,24.981],[54,58.451,24.981],[75,58.443,24.981]].map',src,flags=re.S)
   assert count==1;route.fulfill(response=r,body=src)
  p.route('**/passage-weather.mjs',redirect)
 p.goto(f'http://localhost:{srv.server_port}/experience/web/?habitat=riisa&renderer=survey-wgpu',wait_until='domcontentloaded')
 p.wait_for_function("passageCanvas.dataset.ready||flightError.textContent",timeout=65000);print('first',p.evaluate("({e:flightError.textContent,tag:passageCanvas.dataset.renderer,gl:gfx,ready:passageCanvas.dataset.ready})"),flush=True)
 assert p.locator('#passageCanvas').get_attribute('data-renderer')=='rust-wgpu'
 preCtx=p.evaluate('gfx.slice()');assert not any(q[0]=='webgl2' for q in preCtx)
 if mode=='handoff':
  p.screenshot(path=str(out/'native-normal-entry.png'));p.keyboard.press('g');p.wait_for_function('passageCanvas.dataset.flight')
  def sample():return p.evaluate("""()=>({flight:passageCanvas.dataset.flight?.split(',').map(Number),motion:passageCanvas.dataset.motion?.split(',').map(Number),camera:passageCanvas.dataset.camera?.split(',').map(Number),role:passageCanvas.dataset.flockRole,stamp:passageTime.textContent,state:passageToggle.textContent,renderer:passageCanvas.dataset.renderer})""")
  before=sample()
  p.locator('#passageCanvas').focus();p.mouse.move(300,145);p.mouse.down();p.mouse.move(300,240,steps=3);p.mouse.up()
  p.wait_for_function("parseFloat(passageCanvas.dataset.motion.split(',')[1])< -2");dive=sample();p.keyboard.down('Space');p.wait_for_function("parseFloat(passageCanvas.dataset.motion.split(',')[1])>2");p.keyboard.up('Space');ascent=sample()
  p.keyboard.down('Alt');p.mouse.move(300,155);p.mouse.down();p.mouse.move(375,155,steps=3);p.mouse.up();p.wait_for_function("Math.abs(parseFloat(passageCanvas.dataset.camera))>.2");look=sample();p.keyboard.up('Alt');p.keyboard.press('k');p.wait_for_function("passageToggle.textContent==='继续'");pause=sample();p.wait_for_timeout(420);assert sample()['flight']==pause['flight'];pause=sample()
  p.evaluate('theDevice.destroy()');p.wait_for_function("passageCanvas.dataset.renderer==='webgl2'&&!!passageCanvas.dataset.flight",{ },timeout=55000) if False else p.wait_for_function("passageCanvas.dataset.renderer==='webgl2'&&!!passageCanvas.dataset.flight",timeout=55000)
  recovered=sample();print('recovered',recovered,'vs',pause,flush=True)
  assert abs(recovered['flight'][5]-pause['flight'][5])<1e-5 and recovered['camera']==pause['camera'] and recovered['flight'][:5]==pause['flight'][:5] and recovered['role']==pause['role'] and recovered['state']=='继续' and recovered['stamp']==pause['stamp']
  p.keyboard.press('k');p.keyboard.down('d');yaw=pause['flight'][2];p.wait_for_function(f"Math.abs(Number(passageCanvas.dataset.flight.split(',')[2])-({yaw}))>.1");p.keyboard.up('d');after=sample()
  allctx=p.evaluate('gfx');assert sum('white-fronted-goose.glb' in q for q in network)==1 and sum('riisa-ground.bin.gz' in q for q in network)==1 and sum('riisa-worldcover-2021.png' in q for q in network)==1 and p.evaluate('nDevices')==1 and len(set(q[1] for q in allctx if q[0]=='webgpu'))==1 and not set(q[1] for q in allctx if q[0]=='webgpu')&set(q[1] for q in allctx if q[0]=='webgl2') and not errors,(allctx,errors)
  result={'before':before,'dive':dive,'lift':ascent,'altLook':look,'paused':pause,'recovered':recovered,'afterResumeAndRight':after,'contexts':allctx,'devices':p.evaluate('nDevices'),'errors':errors,'glbRequests':sum('white-fronted-goose.glb' in q for q in network)}
  (out/'normal-handoff.json').write_text(json.dumps(result,indent=2,ensure_ascii=False));print(json.dumps(result,ensure_ascii=False),flush=True)
 if mode=='follow':
  p.keyboard.press('g');p.wait_for_function("Number(passageCanvas.dataset.drawnWingmates)>0&&Object.keys(window.gpuDraw).length>0",timeout=45000)
  p.keyboard.press('k');p.wait_for_function("passageToggle.textContent==='继续'");p.locator('#passageCanvas').focus()
  target=None
  for k in range(10):
   birds=p.evaluate('window.inspectFlock||[]'); vis=[o for o in birds if o['vis']];assert vis,birds
   nearest=min(vis,key=lambda o:o['x']**2+o['y']**2);print('try',k,nearest,flush=True)
   if math.hypot(nearest['x']*240,nearest['y']*150)<12: target=nearest['id'];break
   w,h=p.evaluate('[passageCanvas.clientWidth,passageCanvas.clientHeight]')
   dx=math.atan(nearest['x']*math.tan(.33)*w/h)*w/3.05;dy=-math.atan(nearest['y']*math.tan(.33))*h/1.85
   p.mouse.move(120,230);p.mouse.down();p.mouse.move(120+max(-90,min(240,dx)),230+max(-150,min(45,dy)),steps=3);p.mouse.up();p.wait_for_timeout(160)
  p.keyboard.press('f');p.wait_for_function("passageCanvas.dataset.followAssist!==''",timeout=4000)
  followed=p.evaluate("({target:passageCanvas.dataset.followAssist,slots:window.inspectFlock,submitted:gpuDraw,contexts:gfx,devices:nDevices,backend:passageCanvas.dataset.poseBackend})")
  assert target is not None and int(followed['target'])==target and followed['backend']=='rust' and followed['devices']==1 and not any(x[0]=='webgl2' for x in followed['contexts']) and not errors,followed
  (out/'native-flock-follow.json').write_text(json.dumps(followed,indent=2));p.screenshot(path=str(out/'native-flock-follow.png'));p.keyboard.press('k');p.keyboard.press('a');p.wait_for_function("passageCanvas.dataset.followAssist===''");print('followed',json.dumps(followed),flush=True)
  (out/'native-flock-follow.json').write_text(json.dumps(followed,indent=2))
 if mode in ["edge","both-lost"]:
  if mode=='both-lost':
   p.keyboard.press('g');p.wait_for_function("passageCanvas.dataset.flight")
   p.keyboard.press('k');p.wait_for_function("passageToggle.textContent==='继续'");before=p.evaluate("[passageTime.textContent,passageCanvas.dataset.flight]")
   p.evaluate('theDevice.destroy()')
   p.wait_for_function("!mapCanvas.hidden&&mapCanvas.width>200&&passageStatus.textContent.includes('航图')",timeout=65000)
   proof=p.evaluate("""()=>{const c=mapCanvas.getContext('2d'),d=c.getImageData(0,0,mapCanvas.width,mapCanvas.height).data;let min=255,max=0,variants=new Set;for(let i=0;i<d.length;i+=192){min=Math.min(min,d[i]);max=Math.max(max,d[i]);variants.add(d[i]+','+d[i+1]+','+d[i+2])}return {time:passageTime.textContent,shown:passageStatus.textContent,paused:passageToggle.textContent,after:passageCanvas.dataset.flight,range:[min,max],colors:variants.size}}""")
   assert before[0]==proof['time'] and proof['paused']=='继续' and proof['colors']>8 and not errors,proof
   p.screenshot(path=str(out/'double-loss-chart.png'))
  else:
   print('reached native',flush=True)
   # No private or measured migration is involved. Do not mistake the directed route for a wild track.
   p.wait_for_function("passageCanvas.dataset.renderer==='webgl2'",timeout=95000)
   p.wait_for_function("passageCanvas.dataset.groundSurvey==='riisa-dtm5'&&passageToggle.textContent==='暂停'");p.wait_for_timeout(250)
   proof=p.evaluate("({time:passageTime.textContent,reason:passageCanvas.dataset.recoveryReason,layer:passageCanvas.dataset.groundSurvey,playing:passageToggle.textContent,contexts:gfx.slice()})")
   assert '窗口' in proof['reason'] and proof['layer']=='riisa-dtm5' and not errors,proof
   p.screenshot(path=str(out/'survey-edge-handoff.png'))
  proof['requests']={f:sum(f in v for v in network) for f in ['white-fronted-goose.glb','riisa-ground.bin.gz','riisa-worldcover-2021.png']};proof['errors']=errors
  assert list(proof['requests'].values())==[1,1,1],proof
  print(json.dumps(proof,ensure_ascii=False),flush=True);(out/(mode+'.json')).write_text(json.dumps(proof,ensure_ascii=False,indent=2))
 b.close()
srv.shutdown()
