"""Check the visible public bird, not the camera, owns hand-flight height. No recorded GPS input.
Usage: CHROMIUM=/path/to/chromium python check_handoff_height.py http://localhost:8000/experience/web/
"""
import os,sys
from playwright.sync_api import sync_playwright
base=sys.argv[1].split('?')[0].rstrip('/')+'/'
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path=os.getenv('CHROMIUM') or None,args=['--disable-dev-shm-usage','--use-angle=swiftshader','--enable-unsafe-swiftshader'])
 try:
  p=b.new_page(viewport={'width':500,'height':320});p.set_default_timeout(90000)
  p.add_init_script("localStorage.setItem('tidal-flight-quality','speed')")
  errors=[];p.on('pageerror',lambda e:errors.append(str(e)))
  def entered(text):
   p.wait_for_function("s=>passageCanvas.dataset.ready&&passageIntro.hidden&&passageID.textContent.includes(s)&&document.activeElement===passageCanvas",arg=text)
  def height():
   p.wait_for_function("manualFlight.getAttribute('aria-pressed')==='true'&&!!passageCanvas.dataset.flight")
   return float(p.get_attribute('#passageCanvas','data-flight').split(',')[3])
  def menu(button):
   p.locator('#passageExit').press('Space');p.wait_for_function('!passageIntro.hidden')
   p.locator('#'+button).press('Enter')
  p.goto(base,wait_until='commit');entered('雁阵挑战');initial=height()
  menu('meadowStart');entered('雪山草甸');p.keyboard.press('KeyK');p.wait_for_function("passageToggle.textContent==='继续'")
  p.keyboard.press('KeyG');a=height();p.keyboard.press('KeyG')
  p.wait_for_function("manualFlight.getAttribute('aria-pressed')==='false'&&!passageCanvas.dataset.flight")
  eye=float(p.get_attribute('#passageCanvas','data-eye'))
  # Find bare canvas: actual orbit, not an overlay control or a fake camera pose.
  x,y=p.evaluate("()=>{for(let y=72;y<170;y+=12)for(let x=64;x<400;x+=12)if(document.elementFromPoint(x,y)===passageCanvas)return [x,y];throw Error('no unobstructed canvas')}")
  for i in range(2):
   p.mouse.move(x,y);p.mouse.down();p.mouse.move(x,min(y+180,312),steps=5);p.mouse.up()
  p.wait_for_function("v=>Number(passageCanvas.dataset.eye)>v+1",arg=eye)
  p.keyboard.press('KeyG');tilted=height()
  assert abs(tilted-a)<.02,(a,tilted)
  menu('gameStart');entered('雁阵挑战');restarted=height()
  assert abs(restarted-initial)<.6,(initial,restarted)
  assert not errors,errors
  print('Neutral/tilted body',a,tilted,'cold/restarted challenge',initial,restarted)
 finally:b.close()
