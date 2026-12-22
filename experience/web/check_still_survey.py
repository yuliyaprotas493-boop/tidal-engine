"""Stop a real public flight before the three maps arrive, then settle each survey once.
Usage: python check_still_survey.py <http://localhost:PORT/experience/web/> [output.json]
The test only delays the fixed public study asset responses. It does not inject a flight,
change the UTC clock, or assign a shader uniform."""
import json,sys
from pathlib import Path
from playwright.sync_api import sync_playwright
url=sys.argv[1].rstrip('/')+'/?journey=1&habitat=riisa'
with sync_playwright() as pw:
 import os
 b=pw.chromium.launch(**({'executable_path':os.environ['CHROMIUM_PATH']} if os.environ.get('CHROMIUM_PATH') else {}),args=['--no-sandbox','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage'])
 p=b.new_page(viewport={'width':640,'height':360},reduced_motion='reduce')
 p.set_default_timeout(60000)
 p.add_init_script("""(()=>{const gl=WebGL2RenderingContext.prototype,names=new WeakMap(),observed={cover:null,ground:null,events:0,draws:0};
 window.__surveyQA=observed;
 const loc=gl.getUniformLocation;gl.getUniformLocation=function(p,n){const l=loc.call(this,p,n);if(l)names.set(l,n);return l};
 for(const [method,n,field] of [['uniform1f','studyBlend','cover'],['uniform3f','publicEncoding','ground'],['uniform3fv','publicEncoding','ground']]){
 const original=gl[method];gl[method]=function(l,...a){if(names.get(l)===n){const v=method==='uniform1f'?a[0]:method==='uniform3fv'?a[0][2]:a[2];observed[field]=v}return original.call(this,l,...a)};}
 const inst=gl.drawElementsInstanced;gl.drawElementsInstanced=function(...a){observed.draws++;return inst.apply(this,a)};
 document.addEventListener('tidal-survey-ready',()=>observed.events++,true);
 })()""")
 errors=[];p.on('pageerror',lambda e:errors.append(str(e)))
 waits={}
 def hold(r): waits[r.request.url.rsplit('/',1)[-1]]=r
 for f in ['riisa-worldcover-2021.png','riisa-ground.bin.gz','riisa-canopy-2023.bin']:p.route('**/'+f,hold)
 p.goto(url,wait_until='domcontentloaded')
 p.wait_for_function('Number(passageCanvas.dataset.eye)>0&&!manualFlight.hidden&&!passageCanvas.hidden')
 p.locator('#manualFlight').click(force=True)
 p.wait_for_function("manualFlight.getAttribute('aria-pressed')==='true' && passageCanvas.dataset.flight")
 p.locator('#quickPause').evaluate('(b)=>b.click()')
 p.wait_for_function("quickPause.textContent.includes('继续')");p.wait_for_timeout(500)
 assert len(waits)==3,waits.keys()
 def state():
  return p.evaluate("()=>({...__surveyQA,flight:passageCanvas.dataset.flight,utc:passageTime.textContent,range:document.querySelector('#journey input[type=range]')?.value,paused:quickPause.textContent,gl:passageCanvas.getContext('webgl2').getError()})")
 states={'before':state()}
 for name,field in [('riisa-worldcover-2021.png','cover'),('riisa-ground.bin.gz','ground')]:
  waits[name].continue_()
  p.wait_for_function("({field})=>__surveyQA[field]>.999",arg={'field':field})
  p.wait_for_timeout(200);states[field]=state()
 waits.pop('riisa-canopy-2023.bin').continue_()
 p.wait_for_function("passageCanvas.dataset.woodSurvey==='riisa-als-2023'");p.wait_for_timeout(200);states['canopy']=state()
 p.wait_for_timeout(450);states['idle']=state()
 assert not errors,errors
 assert states['idle']['events']==3 and states['idle']['draws']==states['canopy']['draws'],states
 assert states['idle']['cover']>.999 and states['idle']['ground']>.999,states
 assert len(set(s['utc'] for s in states.values()))==1 and len(set(s['range'] for s in states.values()))==1,states
 assert all(s['paused'].startswith('继续') and s['gl']==0 for s in states.values()),states
 # Official DTM can change AGL/camera, never the traveller's lat/lon/UTC.
 assert len(set(','.join(s['flight'].split(',')[:2]) for s in states.values()))==1,states
 if len(sys.argv)>2:Path(sys.argv[2]).write_text(json.dumps(states,indent=2))
 print('Three verified public layers published; paused UTC and lat/lon unchanged; idle draws:',states['idle']['draws']-states['canopy']['draws'])
 b.close()
