"""True Chromium touch contacts (not device hardware), native flight HUD and desktop pointer lock.
CHROMIUM=/path/to/chromium python check_touch_flight.py http://localhost:8000/experience/web/
"""
import os,sys,math
from playwright.sync_api import sync_playwright
base=sys.argv[1];args=['--disable-dev-shm-usage','--use-angle=swiftshader','--enable-unsafe-swiftshader']
with sync_playwright() as pw:
 browser=pw.chromium.launch(executable_path=os.getenv('CHROMIUM') or None,args=args)
 try:
  ctx=browser.new_context(is_mobile=True,has_touch=True,reduced_motion='reduce',viewport={'width':700,'height':430},device_scale_factor=1)
  p=ctx.new_page();p.set_default_timeout(60000);p.add_init_script("localStorage.setItem('tidal-flight-quality','speed')")
  errors=[];p.on('pageerror',lambda e:errors.append(str(e)));p.goto(base,wait_until='commit')
  p.wait_for_function("document.getElementById('passageIntro')?.hidden&&passageCanvas.dataset.flight&&document.querySelector('[data-steer=KeyE]').getBoundingClientRect().width>0")
  p.keyboard.press('KeyK');p.wait_for_function("passageToggle.textContent==='继续'")
  coords=p.evaluate("""()=>{const key=k=>{let r=document.querySelector('[data-steer='+k+']').getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]};for(let y=86;y<300;y+=8)for(let x=100;x<490;x+=8)if([[x,y],[x+46,y+23],[x+78,y+37],[x-46,y-23]].every(([u,v])=>document.elementFromPoint(u,v)===passageCanvas))return [key('KeyE'),key('KeyA'),[x,y]];throw Error('no exposed canvas')}""")
  dev=ctx.new_cdp_session(p)
  def pt(at,id,dx=0,dy=0):return dict(x=at[0]+dx,y=at[1]+dy,id=id)
  def event(ty,*points):dev.send('Input.dispatchTouchEvent',{'type':'touch'+ty,'touchPoints':list(points)})
  def cam(): return [float(x) for x in p.get_attribute('#passageCanvas','data-camera').split(',')[:2]]
  def changed(a,dx,dy):
   p.wait_for_function("""([a,x,y])=>{const b=passageCanvas.dataset.camera.split(',').map(Number);return (b[0]-a[0])*x>.035&&(b[1]-a[1])*y>.025}""",arg=[a,dx,dy]);return cam()
  def settled():p.wait_for_timeout(170);return cam()
  c=pt(coords[0],0);x=pt(coords[2],1);y=pt(coords[2],1,46,23);z=pt(coords[2],1,78,37)
  # A second finger on the canvas must work in both orders and both axes.
  for pad_first,dx,dy in [(True,46,23),(False,-46,-23)]:
   cam0=cam();event('Start',c if pad_first else x);event('Start',*([c,x] if pad_first else [x,c]))
   dst=pt(coords[2],1,dx,dy);event('Move',c,dst);out=changed(cam0,1 if dx>0 else -1,-1 if dy>0 else 1)
   event('End',c);dst=pt(coords[2],1,dx*1.5,dy*1.5);event('Move',dst)
   changed(out,1 if dx>0 else -1,-1 if dy>0 else 1);event('End');print('pad first',pad_first,cam0,out,flush=True)
  # An unrelated canvas finger cannot steal, move, or cancel the drag owner.
  event('Start',c);event('Start',c,x);other=pt(coords[2],2,5,5);event('Start',c,x,other)
  a=cam();event('Move',c,x,pt(coords[2],2,66,30));assert settled()==a
  event('End',pt(coords[2],2,66,30));event('Move',c,y);changed(a,1,-1)
  print("third finger inert",flush=True)
  # A real releasePointerCapture plus trusted subsequent pointermove ends camera ownership.
  cid=p.evaluate("()=>Array.from({length:40},(_,i)=>i).find(i=>passageCanvas.hasPointerCapture(i))")
  assert cid is not None;p.evaluate("i=>passageCanvas.releasePointerCapture(i)",cid)
  a=cam();event('Move',c,z);assert settled()==a;event('Cancel');print('lost capture cleaned',flush=True)
  # A real DOM focus transfer into a second browsing context, not a synthetic blur.
  event('Start',c);event('Start',c,x);event('Move',c,y);a=settled()
  p.evaluate("""()=>{window.__blurred=false;window.addEventListener('blur',e=>{if(e.isTrusted)window.__blurred=true},{once:true});const f=document.createElement('iframe');f.id='focusTest';f.style.cssText='position:absolute;width:1px;height:1px;bottom:0;right:0;';document.getElementById('journey').append(f);f.contentDocument.body.innerHTML='<input>';f.contentDocument.querySelector('input').focus()}""")
  assert p.evaluate('window.__blurred')
  assert p.evaluate("()=>![...Array(50).keys()].some(i=>passageCanvas.hasPointerCapture(i)||document.querySelector('[data-steer=KeyE]').hasPointerCapture(i))")
  event('Move',c,z);assert settled()==a;event('End');p.evaluate("()=>{focusTest.remove();passageCanvas.focus()}");print('native blur cleared both owners',flush=True)
  # Fresh touch after OS-level cancellation; release of one of two same-button fingers
  # still leaves the other driving. The original visible HUD, not an internal fake state.
  p.keyboard.press('KeyK');p.wait_for_function("passageToggle.textContent==='暂停'");both=pt(coords[0],3,2,2)
  event('Start',c);event('Start',c,both);event('End',c)
  p.wait_for_function("let_placeholder=>Number(passageCanvas.dataset.motion.split(',')[3])<.28")
  print('second climb finger held',flush=True)
  assert float(p.get_attribute('#passageCanvas','data-motion').split(',')[1])>0
  left=pt(coords[1],4);event('Start',both,left)
  yaw=float(p.get_attribute('#passageCanvas','data-flight').split(',')[2])
  p.wait_for_function("a=>Math.sin(Number(passageCanvas.dataset.flight.split(',')[2])-a)<-.05",arg=yaw)
  print('two distinct pads',flush=True);event('Cancel');p.wait_for_function("Number(passageCanvas.dataset.motion.split(',')[3])>.8")
  p.keyboard.press('KeyK');a=settled();event('Start',x);event('Move',y);changed(a,1,-1);event('End')
  print("cancelled then reacquired",flush=True);assert not errors,errors;ctx.close()
  # A fine-pointer desktop retains unlocked drag, Enter capture and signed relative motion.
  ctx=browser.new_context(reduced_motion='reduce',viewport={'width':700,'height':430});p=ctx.new_page();p.set_default_timeout(60000)
  p.add_init_script("localStorage.setItem('tidal-flight-quality','speed')");p.on('pageerror',lambda e:errors.append(str(e)));p.goto(base,wait_until='commit')
  p.wait_for_function("document.getElementById('passageIntro')?.hidden&&passageCanvas.dataset.flight&&document.activeElement===passageCanvas")
  p.keyboard.press('KeyK');p.wait_for_function("passageToggle.textContent==='继续'");a=cam()
  xy=p.evaluate("()=>{for(let x=80;x<520;x+=16)for(let y=90;y<230;y+=16)if(document.elementFromPoint(x,y)===passageCanvas&&document.elementFromPoint(x+47,y+25)===passageCanvas)return [x,y];throw Error('no camera region')}")
  p.mouse.move(*xy);p.mouse.down();p.mouse.move(xy[0]+46,xy[1]+23,steps=3);p.mouse.up();changed(a,1,-1)
  assert not p.evaluate('!!document.pointerLockElement')
  p.keyboard.press('Enter');p.wait_for_function('document.pointerLockElement===passageCanvas');p.wait_for_timeout(180)
  # Headless CDP injects absolute mouse movement and also its opposite recenter event under
  # Pointer Lock. Confirm trusted relative event delivery and release, not a hardware net angle.
  p.evaluate("window.__lockedMoves=[];passageCanvas.addEventListener('pointermove',e=>{if(document.pointerLockElement===passageCanvas&&e.isTrusted&&e.pointerType==='mouse'&&(e.movementX||e.movementY))__lockedMoves.push([e.movementX,e.movementY])})")
  p.mouse.move(xy[0]+58,xy[1]+30);p.wait_for_function('window.__lockedMoves.length>0')
  print("desktop unlocked turn and real lock event",p.evaluate('window.__lockedMoves.slice(0,2)'),flush=True)
  p.keyboard.press('Escape');p.wait_for_function('!document.pointerLockElement')
  assert not errors,errors;print('secondary contact, up/cancel/capture, native blur, concurrent pads and desktop capture passed',flush=True)
 finally:browser.close()
