"""Check the first Space on a real public lesson; no tracking file is read.
Usage: CHROMIUM=/path/to/chromium python check_first_flight_key.py http://localhost:8000/experience/web/
"""
import os,sys
from playwright.sync_api import sync_playwright
url=sys.argv[1].split('?')[0].rstrip('/')+'/?journey=1&habitat='
with sync_playwright() as w:
 b=w.chromium.launch(executable_path=os.getenv('CHROMIUM') or None,args=['--use-angle=swiftshader','--enable-unsafe-swiftshader'])
 try:
  errors=[]
  for scene in ('meadow','tatra'):
   p=b.new_page(viewport={'width':480,'height':320});p.set_default_timeout(90000)
   p.add_init_script("localStorage.setItem('tidal-flight-quality','speed')");p.on('pageerror',lambda e:errors.append(str(e)))
   p.goto(url+scene,wait_until='commit')
   p.wait_for_function("passageCanvas.dataset.ready&&passageIntro.hidden&&!manualFlight.hidden&&passageToggle.textContent==='暂停'&&document.activeElement===passageCanvas")
   assert p.locator('#manualFlight').get_attribute('aria-pressed')=='false'
   # Keyboard activation of an ordinary button must stay with that button.
   p.locator('#passageExit').focus();assert p.evaluate('document.activeElement===passageExit');p.keyboard.press('Space')
   p.wait_for_function('!passageIntro.hidden');p.locator('#continueFlight').press('Enter');p.wait_for_function('passageIntro.hidden')
   assert p.locator('#manualFlight').get_attribute('aria-pressed')=='false'
   p.locator('#passageCanvas').focus();p.keyboard.press('KeyK')
   p.wait_for_function("passageToggle.textContent==='继续'");p.keyboard.press('Space')
   p.wait_for_function("passageToggle.textContent==='暂停'")
   assert p.locator('#manualFlight').get_attribute('aria-pressed')=='false'
   # Once actively flying, Space starts a climb; it never freezes the lesson.
   p.keyboard.down('Space')
   p.wait_for_function("manualFlight.getAttribute('aria-pressed')==='true'&&Number((passageCanvas.dataset.motion||'0,0').split(',')[1])>1")
   p.keyboard.up('Space');assert p.locator('#passageToggle').inner_text()=='暂停'
   p.keyboard.press('KeyG');p.wait_for_function("manualFlight.getAttribute('aria-pressed')==='false'&&!passageCanvas.dataset.flight")
   p.close();print(scene,'passed',flush=True)
  assert not errors,errors
 finally:b.close()
print('Public canvas: first Space takes flight; buttons, stopped lessons, K and G remain distinct.')
