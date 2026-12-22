import json,threading,http.server,functools,math
from pathlib import Path
# Install Playwright and its Chromium build before running this optional manual acceptance probe.
from playwright.sync_api import sync_playwright
import argparse
cli=argparse.ArgumentParser(description='Real browser flight controls; public teaching route only.')
cli.add_argument('--browser',default=None,help='Optional Chromium executable; default Playwright Chromium')
cli.add_argument('--software',action='store_true',help='Software WebGL compatibility check, never a hardware FPS benchmark.')
args=cli.parse_args()
root=Path(__file__).resolve().parents[2]
log=[]
class Q(http.server.SimpleHTTPRequestHandler):
 def log_message(self,*a):pass
s=http.server.ThreadingHTTPServer(('127.0.0.1',0),functools.partial(Q,directory=root))
threading.Thread(target=s.serve_forever,daemon=True).start();url=f'http://127.0.0.1:{s.server_port}/experience/web/'
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path=args.browser,args=(['--use-angle=swiftshader','--enable-unsafe-swiftshader'] if args.software else []))
 p=b.new_page(viewport={'width':640,'height':420},reduced_motion='reduce');p.set_default_timeout(25000);errs=[];p.on('pageerror',lambda e:errs.append(str(e)))
 def qa(route):
  # Instrument only outputs already computed by the real engine; no physics or user inputs replaced.
  resp=route.fetch();src=resp.text().replace("return (!alpine&&names[nearby.sample(u,v)])||coverAt(p)","window.verifiedFrame={p:[p.lat,p.lon,p.yaw,p.altitude,p.speed,p.clearance],wild:p.wildFlock,pitch,side:p.side,ms:p.ms};return (!alpine&&names[nearby.sample(u,v)])||coverAt(p)")
  route.fulfill(response=resp,body=src)
 p.route('**/passage-world.js',qa)
 def start():
  p.goto(url);p.wait_for_function('window.verifiedFrame?.wild');p.locator('#passageCanvas').focus()
 def data():return p.evaluate('()=>structuredClone(verifiedFrame)')
 def record(tag):
  d=data();z=d['wild'];rec=[tag,[round(k,5) for k in d['p']],z['role'],round(z['time'],2),round(z['forward'],2),round(z['lateral'],2),round(z['course'],3),p.locator('#passageCanvas').get_attribute('data-flock-target')];log.append(rec);print(rec,flush=True);return d
 def key(k,on):getattr(p.keyboard,'down' if on else 'up')(k)
 def wait(js,t=29000):p.wait_for_function(js,timeout=t,polling=65)
 try:
  start();wait("verifiedFrame.wild.role==='member'");p.click('#flockPause');c=p.locator('#passageCanvas');c.focus();d=data()
  subject=min([x for x in d['wild']['slots'] if x['visible']],key=lambda x:abs(x['screenX']))['id']
  def xy(d):return(d['wild']['slots'][subject]['screenX']*320,-d['wild']['slots'][subject]['screenY']*210)
  zero=xy(d)
  for name,dx,dy in [('right',72,0),('left',-72,0),('up',0,-72),('down',0,72)]:
   p.keyboard.press('r');p.wait_for_timeout(130);p.mouse.move(315,205);p.mouse.down();p.mouse.move(315+dx,205+dy,steps=6);p.mouse.up();p.wait_for_timeout(220)
   state=data();near=xy(state);assert state['p']==d['p']
   delta=(near[0]-zero[0]) if dx else (near[1]-zero[1])
   assert delta*(dx if dx else dy)<-500, (name,near,zero)
  p.keyboard.press('r');p.keyboard.press('Space');before=record('near birds naturally joined')
  key('ArrowLeft',True);wait(f"verifiedFrame.p[2] < {before['p'][2]-.28} || verifiedFrame.p[2] > 2.9");key('ArrowLeft',False);after=record('turn left independently');assert abs(math.atan2(math.sin(after['wild']['course']-before['wild']['course']),math.cos(after['wild']['course']-before['wild']['course'])))<.14
  z=data()['p'][3];key('ArrowUp',True);wait(f'verifiedFrame.p[3]>{z+3}');key('ArrowUp',False);up=record('climbed')
  key('ArrowDown',True);wait(f'verifiedFrame.p[3]<{z-2}');key('ArrowDown',False);record('dived')
  start();wait("verifiedFrame.wild.role==='member'");key('w',True);wait("verifiedFrame.p[4]>23.5");key('w',False);record('accelerated')
  wait("verifiedFrame.wild.forward>1.3");key('s',True);wait("verifiedFrame.p[4]<20.7");key('s',False);wait("verifiedFrame.wild.role==='leader'");record('led by flying past')
  p.click('#flockPause');p.wait_for_timeout(250);p.locator('#passageCanvas').focus();coords=data()['p'];p.mouse.click(284,154);p.wait_for_timeout(330)
  locked=p.evaluate("document.pointerLockElement===passageCanvas");print('actual pointer lock',locked,flush=True)
  if locked:
   p.mouse.move(315,136);p.wait_for_timeout(200);assert data()['p']==coords
   p.keyboard.press('Escape');p.wait_for_timeout(200)
   assert not p.evaluate("document.pointerLockElement===passageCanvas"),'Escape did not release captured mouse'
  assert p.locator('#passageIntro').is_hidden();p.keyboard.press('r');p.keyboard.press('c');p.wait_for_timeout(210);assert data()['p']==coords;print('C/R while paused preserves world pose')
  start();wait("verifiedFrame.wild.role==='member'");p.click('#flockPause');p.locator('#passageCanvas').focus();p.mouse.move(318,210)
  a=p.evaluate("()=>[...verifiedFrame.wild.slots].filter(x=>x.visible).sort((a,b)=>Math.hypot(a.screenX,a.screenY)-Math.hypot(b.screenX,b.screenY))[0]?.id");assert isinstance(a,int),a
  X,Y=318,210;dim=p.viewport_size
  for j in range(12):
   bird=data()['wild']['slots'][a];dx=bird['screenX'];dy=bird['screenY']
   if math.hypot(dx*320,dy*210)<6:break
   X+=max(-45,min(45,math.atan(dx*.342*(640/420))*640/3.05));Y-=max(-38,min(38,math.atan(dy*.342)*420/1.85));X=max(5,min(635,X));Y=max(48,min(370,Y));p.mouse.move(X,Y,steps=3);p.wait_for_timeout(200)
  print('on-target pixel error',a,dx*320,dy*210,flush=True)
  p.keyboard.press('Space');wait("passageCanvas.dataset.flockTarget!==''",12000);record('real reticle auto-track');key('ArrowRight',True);wait("passageCanvas.dataset.flockTarget===''");key('ArrowRight',False);record('manual input releases track')
  assert not errs,errs;print('ALL',errs,flush=True)
 finally:
  print(json.dumps({'observations':log,'pageErrors':errs},ensure_ascii=False));b.close();s.shutdown();s.server_close()
