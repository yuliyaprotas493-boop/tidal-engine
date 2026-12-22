# Public teaching scene acceptance only. Usage: python check_habitat_sound.py http://localhost:8000/experience/web/ out.json
# Instruments actual destination audio amplitude and the scene call in this test browser only.
from pathlib import Path
import json,os,sys
from playwright.sync_api import sync_playwright
if len(sys.argv)!=3:raise SystemExit('usage: check_habitat_sound.py WEB_DIRECTORY_URL RECEIPT.json')
web=sys.argv[1].rstrip('/')+'/'
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path=os.environ.get('CHROMIUM'),args=['--no-sandbox','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage'])
 results=[]
 for cond in ('clear','shower'):
  p=b.new_page(viewport={'width':500,'height':360},reduced_motion='reduce');p.set_default_timeout(35000);errs=[];req=[]
  p.on('pageerror',lambda e:errs.append(str(e)));p.on('request',lambda r:req.append(r.url))
  p.add_init_script("""window.opened=0;const A=window.AudioContext;window.AudioContext=class extends A{constructor(...a){super(...a);window.opened++;window.meter=this.createAnalyser();meter.fftSize=4096}};const B=AudioNode.prototype.connect;AudioNode.prototype.connect=function(to,...rest){if(to===this.context.destination&&window.meter)B.call(this,meter);return B.call(this,to,...rest)};window.rms=()=>{if(!window.meter)return 0;const x=new Float32Array(meter.fftSize);meter.getFloatTimeDomainData(x);return Math.sqrt(x.reduce((a,b)=>a+b*b,0)/x.length)}""")
  # Record the public production call's real inputs after terrain+weather without altering their values.
  def probe(route):
   js=route.fetch().text();old='const v=acousticScene(p,cover,simulation)';assert old in js
   js=js.replace(old,old+";window.realSoundReceipt={cover,simulation,agl:p.visualClearanceM,utc:p.ms,wx:p.weather,weights:v}")
   route.fulfill(content_type='text/javascript',body=js)
  p.route('**/passage-sound.js',probe)
  p.goto(web+f'?journey=1&habitat=riisa&sky={cond}',wait_until='domcontentloaded')
  p.wait_for_function("passageID.textContent.includes('里萨') && !passageCanvas.hidden && passageCanvas.dataset.sample")
  assert p.evaluate('opened')==0 and not any('passage-sound.js' in u for u in req)
  p.locator('#airToggle').click(force=True);p.wait_for_function('window.realSoundReceipt?.agl>0&&rms()>.0005')
  rec=p.evaluate('({...realSoundReceipt,rms:rms(),contexts:opened,gl:passageCanvas.getContext("webgl2").getError()})')
  p.locator('#passageToggle').click(force=True);p.wait_for_function('rms()<.00001');rec['pausedRMS']=p.evaluate('rms()')
  p.locator('#passageToggle').click(force=True);p.wait_for_function('rms()>.0005')
  p.click('#airToggle',force=True);p.wait_for_function('rms()<.00001');rec['mutedRMS']=p.evaluate('rms()')
  assert rec['contexts']==1 and rec['simulation'] and rec['wx']['source']=='teaching-simulation' and rec['gl']==0 and not errs
  print(cond,rec['cover'],rec['agl'],rec['wx']['rainMmH'],rec['weights'],rec['rms'],flush=True);results.append(rec);p.close()
 assert results[0]['wx']['rainMmH']<.05 and results[1]['wx']['rainMmH']>1 and results[1]['weights']['rain']>results[0]['weights']['rain']
 Path(sys.argv[2]).write_text(json.dumps(results,indent=2,ensure_ascii=False));b.close()
