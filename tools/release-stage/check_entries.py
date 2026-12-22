"""Verify both pinned geo-pilot entries and recovery. Serve only an isolated staging directory."""
import argparse, functools, http.server, json, threading
from pathlib import Path
from playwright.sync_api import sync_playwright
ap=argparse.ArgumentParser();ap.add_argument('--site',type=Path,required=True);ap.add_argument('--chromium');ap.add_argument('--out',type=Path,required=True);a=ap.parse_args()
reports=json.loads((a.site/'tidal-engine/stage-report.json').read_text())['releases']; old,new=reports
denied=set();seen={}
class Host(http.server.SimpleHTTPRequestHandler):
 def log_message(self,*a):pass
 def do_GET(self):
  if self.path.partition('?')[0] in denied:self.send_error(404);return
  return super().do_GET()
sv=http.server.ThreadingHTTPServer(('127.0.0.1',0),functools.partial(Host,directory=str(a.site.resolve())))
threading.Thread(target=sv.serve_forever,daemon=True).start();base=f'http://127.0.0.1:{sv.server_port}/tidal-engine/'
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path=a.chromium,args=['--no-sandbox','--disable-dev-shm-usage','--use-angle=vulkan','--use-gl=angle','--use-vulkan=swiftshader','--enable-unsafe-webgpu','--enable-features=Vulkan','--disable-vulkan-surface'])
 def page():
  p=b.new_page(viewport={'width':560,'height':340});p.events=[];p.err=[];p.on('response',lambda r:p.events.append((r.status,r.url.removeprefix(base))));p.on('pageerror',lambda e:p.err.append(str(e)));return p
 def loaded(p,stamp):
  p.wait_for_function("document.body.dataset.error||document.querySelector('#fly')&&!document.querySelector('#fly').disabled",timeout=65000)
  state=p.evaluate("({id:globalThis.__tidalPinned?.id,status:document.getElementById('status').textContent,error:document.body.dataset.error,buttons:document.querySelectorAll('#buttons button').length,mode:document.compatMode})")
  assert state['id']==stamp and not state.get('error') and state['buttons']>0 and state['mode']=='CSS1Compat' and not p.err,(state,p.err,p.events[-7:])
  assert any(code==200 and '/objects/' in '/'+u and u.endswith('.wasm') for code,u in p.events),p.events[-12:]
  assert all(u.split('/')[1]==stamp for code,u in p.events if u.startswith('r/'));return state
 for stamp in [old,new]:
  p=page();p.goto(base+'r/'+stamp+'/experience/web/geo-pilot.html');seen[stamp]=loaded(p,stamp);p.close()
 p=page();p.goto(base+'experience/web/geo-pilot.html?source=linked#site');loaded(p,new);assert p.url.endswith('geo-pilot.html?source=linked#site');seen['bookmark']=True;p.close()
 denied.add('/tidal-engine/r/'+new+'/release-runtime.js');p=page();p.goto(base+'r/'+new+'/experience/web/geo-pilot.html?source=linked#site')
 rescue=p.locator('#release-runtime-failure a');rescue.wait_for(state='visible');assert '/r/'+old+'/experience/web/geo-pilot.html' in rescue.get_attribute('href')
 assert all('/r/'+old+'/' not in '/'+url for _,url in p.events);p.events.clear();p.err.clear();rescue.click();loaded(p,old)
 assert p.url.endswith('geo-pilot.html?source=linked#site');seen['missingResolver']={'explicitRecovery':True,'sameEntry':True,'queryFragment':True};p.close();b.close()
sv.shutdown();a.out.write_text(json.dumps(seen,indent=2,ensure_ascii=False));print(json.dumps(seen,ensure_ascii=False))
