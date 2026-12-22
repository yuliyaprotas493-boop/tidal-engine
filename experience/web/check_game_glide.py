"""Public WebGL free-flight integration gate. Test-only public mountain starting state, real UI and renderer.
Run: python experience/web/check_game_glide.py http://localhost:8000/experience/web/ --out evidence --software
No history, private data, network music, or synthetic production terrain.
"""
import argparse,json,os
from pathlib import Path
from playwright.sync_api import sync_playwright
cli=argparse.ArgumentParser();cli.add_argument('url');cli.add_argument('--out',type=Path,required=True);cli.add_argument('--software',action='store_true')
if __name__=='__main__':
 a=cli.parse_args();a.out.mkdir(parents=True,exist_ok=True)
 with sync_playwright() as w:
  args=['--disable-dev-shm-usage']+(['--use-angle=swiftshader','--enable-unsafe-swiftshader'] if a.software else [])
  b=w.chromium.launch(executable_path=os.getenv('CHROMIUM') or None,args=args)
  p=b.new_page(viewport={'width':620,'height':400},reduced_motion='reduce');p.set_default_timeout(45000);errors=[];p.on('pageerror',lambda e:errors.append(str(e)))
  p.add_init_script("localStorage.setItem('tidal-flight-sound','off');window.gliding=[]")
  def controlled_start(route):
   response=route.fetch();src=response.text();start='wild=createWildFlock(pilot);flockView=null;look.clear();driveAim=null'
   assert src.count(start)==1
   src=src.replace(start,start+";if(alpine){Object.assign(pilot,{lat:49.187,lon:20.077,yaw:1.57,altitude:1696.58,speed:43*Math.cos(-1.14),airspeed:43,flightPitch:-1.14,vz:43*Math.sin(-1.14)});driveAim={heading:1.57,pitch:-1.18}}")
   hook="if(p.avoid||Number.isFinite(p.terrainSpeed))recoverGround("
   assert src.count(hook)==1
   src=src.replace(hook,"if(alpine)window.gliding.push({t:pilot.elapsed,h:pilot.altitude,alt:p.altitude,c:p.clearance,limit:p.terrainPitchFloor,hard:p.avoid,air:pilot.airspeed,vz:pilot.vz});"+hook)
   route.fulfill(response=response,body=src)
  p.route('**/passage-ui.js',controlled_start);p.goto(a.url,wait_until='domcontentloaded');p.wait_for_function('passageCanvas.dataset.flight')
  p.keyboard.press('Escape');p.locator('#tatraStart').click();p.wait_for_function("passageID.textContent.includes('塔特拉')&&!passageIntro.hidden&&!manualFlight.hidden&&!passageCanvas.dataset.flight")
  p.keyboard.press('g');p.wait_for_function('gliding.length>0');p.keyboard.down('Shift');p.wait_for_function('gliding.at(-1).t>=9000',timeout=90000);p.keyboard.up('Shift')
  x=p.evaluate('gliding.slice()');low=min(v['c'] for v in x);hits=sum(v['hard'] for v in x);pull=sum(v['limit'] is not None for v in x);mm=min(v['vz'] for v in x);air=max(v['air'] for v in x);assert not errors and low>=5.99 and hits==0 and pull and mm<-12,(low,hits,pull,mm)
  p.screenshot(path=str(a.out/'public-tatra-pullout.png'));result=dict(samples=len(x),elapsed=x[-1]['t'],minimumClearance=low,hardClamps=hits,advisedFrames=pull,minimumVz=mm,maximumAirspeed=air,glError=p.evaluate("passageCanvas.getContext('webgl2').getError()"),errors=errors)
  assert result['glError']==0
  (a.out/'tatra-flight-result.json').write_text(json.dumps(result,indent=2));print(json.dumps(result));b.close()
