"""Manual-browser contract on a served public build. Usage: python check_chart.py PUBLIC_WEB_ROOT OUTPUT_DIR
Installs nothing. Optional CHROMIUM path. Screenshots are actual website pixels, not render mocks.
"""
import os,shutil,sys
from pathlib import Path
from playwright.sync_api import sync_playwright
url=sys.argv[1];r=Path(sys.argv[2]);r.mkdir(parents=True,exist_ok=True)
def state(pg,id):return pg.locator(id).evaluate('c=>({px:c.width,css:c.getBoundingClientRect().width,...c.dataset})')
def pinch(c,x,y,r0,r1):
 def pts(r):return [dict(x=x-r,y=y,id=0),dict(x=x+r,y=y,id=1)]
 c.send('Input.dispatchTouchEvent',dict(type='touchStart',touchPoints=pts(r0)))
 for k in range(1,9):c.send('Input.dispatchTouchEvent',dict(type='touchMove',touchPoints=pts(r0+(r1-r0)*k/8)))
 c.send('Input.dispatchTouchEvent',dict(type='touchEnd',touchPoints=[]))
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path=os.getenv('CHROMIUM') or shutil.which('chromium'),args=['--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage'])
 for mobile in [False,True]:
  ctx=b.new_context(viewport={'width':390 if mobile else 950,'height':844 if mobile else 650},device_scale_factor=2,has_touch=mobile,is_mobile=mobile,reduced_motion='reduce');pg=ctx.new_page();pg.set_default_timeout(45000);errors=[];req=[]
  pg.on('pageerror',lambda e:errors.append(str(e)));pg.on('request',lambda e:req.append(e.url));pg.goto(url,wait_until='domcontentloaded');pg.wait_for_function('!!passageCanvas.dataset.flockRole');pg.click('#flockPause');pg.click('#mapKey')
  pg.wait_for_function('!!insetPlot.dataset.chartMode');start=state(pg,'#insetPlot');assert abs(start['px']/start['css']-2)<.03,start
  initial=pg.locator('#passageCanvas').get_attribute('data-flight');el=pg.locator('#insetPlot');bb=el.bounding_box();x=bb['x']+bb['width']/2;y=bb['y']+bb['height']/2
  if mobile:
   c=ctx.new_cdp_session(pg);pinch(c,x,y,22,46)
  else:
   pg.mouse.move(x+5,y+5);pg.mouse.wheel(0,-170)
  pg.wait_for_function("insetPlot.dataset.chartMode==='explore'");z=state(pg,'#insetPlot');assert float(z['metersPerCssPixel'])<float(start['metersPerCssPixel'])*.85,(start,z)
  if mobile:
   c.send('Input.dispatchTouchEvent',dict(type='touchStart',touchPoints=[dict(x=x,y=y,id=1)]));c.send('Input.dispatchTouchEvent',dict(type='touchMove',touchPoints=[dict(x=x+34,y=y+12,id=1)]));c.send('Input.dispatchTouchEvent',dict(type='touchEnd',touchPoints=[]))
  else:
   pg.mouse.move(x,y);pg.mouse.down();pg.mouse.move(x+34,y+12,steps=6);pg.mouse.up()
  pg.wait_for_function('center=>insetPlot.dataset.chartCenter!==center',arg=z['chartCenter']);end=state(pg,'#insetPlot');assert initial==pg.locator('#passageCanvas').get_attribute('data-flight');pg.wait_for_function("insetPlot.dataset.mapSource.includes('ETAK') && !insetAttribution.hidden");el.screenshot(path=str(r/('chart-touch.png' if mobile else 'chart-desktop.png')))
  print('MAP',mobile, start,z,end,'tiles',len([u for u in set(req) if 'landcover/' in u]),'errors',errors,flush=True);assert not errors
  if not mobile:
   pg.click('#mapKey');pg.click('#passageExit');pg.locator('#mapOnly').check();pg.click('#passageDemo');pg.wait_for_function('!!mapCanvas.dataset.chartMode');full=state(pg,'#mapCanvas');assert full['px']>full['css']*1.5,full
   pg.locator('#mapCanvas').focus();pg.keyboard.press('-');pg.wait_for_function("mapCanvas.dataset.chartMode==='explore'");pg.wait_for_function("mapCanvas.dataset.mapSource.includes('ETAK') && !mapAttribution.hidden");pg.screenshot(path=str(r/'chart-full.png'));pg.click('#passageExit');pg.click('#passageDemo');pg.wait_for_function("!mapCanvas.hidden && mapCanvas.dataset.chartMode==='follow'");print('FULL',full, 'reopened',state(pg,'#mapCanvas'),'errors',errors,flush=True)
   # Isolated no-network scientific setting, with expressly public synthetic fixture positions, never private GPS.
   before=len(req)
   res=pg.evaluate("""async()=>{const {createChart}=await import('./passage-cartography.js');const el=document.createElement('canvas');el.style.cssText='width:220px;height:220px;position:fixed;top:0;left:0';document.body.append(el);const p={lat:58.1,lon:26.4,time:0,yaw:0},q={...p,time:1800000,lon:26.6};const c=createChart(el,[p,q],null,{width:8,height:8,codes:new Uint8Array(64).fill(40)},{publicDetail:false});c.draw(p,0);c.focus(true);for(let i=0;i<8;i++)c.zoom(.5);await new Promise(r=>setTimeout(r,80));const d={...el.dataset};c.dispose();el.remove();return d}""")
   assert not any('/cartography/' in u or '/landcover/' in u for u in req[before:]);print('PRIVATE_POLICY_SYNTHETIC',res,flush=True)
  ctx.close()
 b.close()
