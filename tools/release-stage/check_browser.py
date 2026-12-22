"""Real isolated static host acceptance. Requires Python Playwright + a Chromium installation."""
from pathlib import Path
import argparse, functools, http.server, json, os, threading, shutil, time
from playwright.sync_api import sync_playwright
flags=argparse.ArgumentParser()
flags.add_argument('--site',type=Path,required=True,help='Directory containing tidal-engine/');flags.add_argument('--chromium')
flags.add_argument('--offline',type=Path,help='Existing self-contained PUBLIC teaching HTML')
flags.add_argument('--out',type=Path,required=True)
flags.add_argument('--native',action='store_true',help='Require a real WebGPU device, destroy it after startup, verify WebGL recovers')
args=flags.parse_args();root=args.site.resolve()/'tidal-engine'
reports=json.loads((root/'stage-report.json').read_text())['releases']
old,new=list(reports); denied=set(); observations={}
class Static(http.server.SimpleHTTPRequestHandler):
    def log_message(self,*a):pass
    def do_GET(self):
        if self.path.split('?')[0] in denied:self.send_error(404);return
        super().do_GET()
    def handle(self):
        try:super().handle()
        except (BrokenPipeError,ConnectionResetError):pass
server=http.server.ThreadingHTTPServer(('127.0.0.1',0),functools.partial(Static,directory=str(args.site.resolve())))
threading.Thread(target=server.serve_forever,daemon=True).start()
base=f'http://127.0.0.1:{server.server_port}/tidal-engine/';params='?journey=1&habitat=riisa&sky=clear#teaching'
def flip(which):shutil.copyfile(root/'switch'/f'{which}.html',root/'experience/web/index.html')
def save(k,v):
    observations[k]=v;args.out.write_text(json.dumps(observations,indent=2,ensure_ascii=False));print(k,v,flush=True)
with sync_playwright() as pw:
    launch=['--no-sandbox','--disable-dev-shm-usage','--autoplay-policy=no-user-gesture-required','--enable-unsafe-swiftshader']
    if args.native: launch+=['--use-angle=vulkan','--use-gl=angle','--use-vulkan=swiftshader','--enable-unsafe-webgpu','--enable-features=Vulkan','--disable-vulkan-surface']
    else:launch+=['--use-angle=swiftshader']
    b=pw.chromium.launch(executable_path=args.chromium,args=launch)
    def page():
        ctx=b.new_context(viewport={'width':512,'height':300});p=ctx.new_page()
        p.events=[];p.errors=[];p.methods=[];p.on('pageerror',lambda e:p.errors.append(str(e)))
        p.on('response',lambda r:p.events.append((r.status,r.url.removeprefix(base))))
        p.on('request',lambda req:p.methods.append(req.method));return p
    def visit(p,dest='experience/web/',suffix=params):
        p.goto(base+dest+suffix,wait_until='domcontentloaded');p.wait_for_function('passageCanvas.dataset.sample',timeout=55000)
    def release(p):
        return p.evaluate('globalThis.__tidalPinned.id')
    def active(p):
        return sorted({v.split('/')[1] for _,v in p.events if v.startswith('r/')})
    def wild(p):
        slider=p.locator('#passageRange')
        for i in range(40):
            slider.fill(str(14400+i));p.wait_for_timeout(150)
            if p.evaluate('Number(passageCanvas.dataset.wetlandBirds||0)'):break
        count=p.evaluate('Number(passageCanvas.dataset.wetlandBirds||0)')
        assert count>0,(p.errors,p.events[-7:]);return count
    flip('rollback');p=page();visit(p);flip('active');n=wild(p)
    oldAssets=[u for code,u in p.events if u.endswith('.glb.gz') and code==200];assert active(p)==[old] and not p.errors
    save('old-tab-late',{'release':release(p),'geese':n,'versions':active(p),'models':oldAssets});p.context.close()
    p=page();visit(p);n=wild(p);newAssets=[u for code,u in p.events if u.endswith('.glb.gz') and code==200]
    expectedDifferent=(old=='cd5e288c742080a39311cbe058e3e6be67c8c380' and new=='14e0ff673046641f7429b296410490a0bd98ab54')
    assert active(p)==[new] and (not expectedDifferent or set(oldAssets)!=set(newAssets)) and not p.errors
    save('new-tab-new-goose',{'release':release(p),'geese':n,'versions':active(p),'models':newAssets})
    wasm=p.evaluate("""async()=>{const m=await import('./geo-pilot-pkg/passage_geo_pilot.js');const w=await m.default();return {exports:Object.keys(w).length,memory:w.memory.buffer.byteLength}}""");assert wasm['exports']>0;save('wasm',wasm)
    p.locator('#passageCanvas').focus();before=p.locator('#escortMode').get_attribute('aria-pressed');p.keyboard.press('f');after=p.locator('#escortMode').get_attribute('aria-pressed')
    p.keyboard.press('m');p.keyboard.press('Escape');assert before!=after and p.evaluate('document.activeElement.id')=='passageCanvas'
    save('focus-and-F',{'before':before,'after':after,'focus':'passageCanvas'})
    p.locator('#passageToggle').click();p.locator('#passageCanvas').focus();p.keyboard.press('n')
    p.wait_for_function("['sun','home'].includes(airToggle.dataset.music)",timeout=25000);first=p.evaluate('airToggle.dataset.music');p.keyboard.press('n');p.wait_for_function("x=>['sun','home'].includes(airToggle.dataset.music)&&airToggle.dataset.music!==x",arg=first,timeout=25000)
    media=[u for c,u in p.events if u.endswith('.ogg') and c in (200,206)];assert len(set(media))==2;save('actual-music',media)
    p.locator('#passageExit').click();before=len(p.methods);p.locator('#passageFile').set_input_files({'name':'QA-synthetic.json','mimeType':'application/json','buffer':b'[[0,0,0,null],[1800000,0,1,null]]'})
    p.wait_for_function('flightError.textContent.includes("23")');assert not p.methods[before:];save('local-input-negative',{'postSelectionRequests':0,'result':'non-scientific synthetic two-point data rejected locally; no original record accessed'});p.context.close()
    deny=f'/tidal-engine/r/{new}/experience/web/passage-ui.js';denied.add(deny);p=page();p.goto(base+'experience/web/'+params);p.wait_for_selector('#release-recovery')
    assert active(p)==[new];p.locator('#release-recovery a').click();p.wait_for_function('passageCanvas.dataset.sample',timeout=55000)
    assert release(p)==old and p.url.endswith(params);save('explicit-recovery',{'recovered':old,'keptQueryFragment':True,'drew':True});p.context.close();denied.clear()
    p=page();p.add_init_script("""{const get=HTMLCanvasElement.prototype.getContext;HTMLCanvasElement.prototype.getContext=function(k,...r){if(['webgl','webgl2','experimental-webgl'].includes(k))return null;return get.call(this,k,...r)}}""")
    p.goto(base+'experience/web/'+params);p.wait_for_function("""!document.getElementById('mapCanvas').hidden && document.getElementById('passageIntro').hidden && !document.getElementById('passageControls').hidden""",timeout=55000)
    assert p.locator('#mapCanvas').is_visible() and not p.errors;save('no-3D-fallback',{'mapVisible':True,'focus':p.evaluate('document.activeElement.id'),'otherReleases':active(p)});p.context.close()
    if args.native:
        p=page();p.add_init_script("""if(self.GPUAdapter){const request=GPUAdapter.prototype.requestDevice;GPUAdapter.prototype.requestDevice=async function(...a){const d=await request.apply(this,a);window.__testDevice=d;return d}}""")
        p.goto(base+'experience/web/?habitat=riisa&renderer=survey-wgpu');p.wait_for_function("passageCanvas.dataset.renderer==='rust-wgpu'&&Boolean(window.__testDevice)",timeout=65000);p.locator('#passageRange').fill('24000');p.locator('#passageCanvas').focus();at=p.locator('#passageRange').input_value();p.evaluate('window.__testDevice.destroy()')
        p.wait_for_function("passageCanvas.dataset.renderer==='webgl2' && passageCanvas.dataset.sample",timeout=60000);assert p.locator('#passageRange').input_value()==at and p.evaluate('document.activeElement.id')=='passageCanvas';save('lost-WebGPU',{'from':'rust-wgpu','to':'webgl2','unchangedPausedOffsetMs':at,'focus':'passageCanvas','versions':active(p)});p.context.close()
    if args.offline:
        p=page();p.context.set_offline(True);p.goto(args.offline.resolve().as_uri()+'?habitat=riisa',wait_until='domcontentloaded');p.wait_for_function('passageCanvas.dataset.sample',timeout=55000);assert not p.errors and not any(u.startswith('http') for _,u in p.events);save('offline-file',{'drew':True,'network':0,'errors':[]});p.context.close()
    b.close()
flip('active');server.shutdown()

