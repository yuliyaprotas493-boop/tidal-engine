from playwright.sync_api import sync_playwright
# 在 experience 目录启动本地服务后，传入根网址。需要 Chromium 和 Playwright。
import sys, shutil
root=sys.argv[1].rstrip('/')
errors=[]
with sync_playwright() as p:
 b=p.chromium.launch(executable_path=shutil.which('chromium'),args=['--enable-unsafe-webgpu','--use-angle=swiftshader','--use-vulkan=swiftshader','--enable-features=Vulkan','--enable-unsafe-swiftshader'])
 t=b.new_page(viewport={'width':740,'height':460});t.set_default_timeout(90000)
 t.on('pageerror',lambda e:errors.append(str(e)))
 t.on('console',lambda m:print(m.type,m.text[:230]) if m.type in ('warning','error') else None)
 t.goto(root+'/atlas/web/?flock=1&q=low')
 def shot(s):
  print(s,t.inner_text('#ecoText'),t.get_attribute('#flockCanvas','data-sample'),t.inner_text('#coord'))
  assert not errors,errors
 t.wait_for_function("()=>document.querySelector('#flockCanvas').dataset.sample")
 shot('start')
 t.keyboard.down('d');t.keyboard.down('w');t.wait_for_function("()=>+document.querySelector('#flockCanvas').dataset.sample.split(',')[3]>.24")
 t.keyboard.up('d');t.keyboard.up('w');shot('turn')
 t.click('#fly')
 t.wait_for_timeout(500)
 a=t.get_attribute('#flockCanvas','data-sample');t.wait_for_timeout(500);assert a==t.get_attribute('#flockCanvas','data-sample')
 for name in ['barnacle-goose','rough-legged-hawk']:
  t.select_option('#ecoBird',name);t.wait_for_function("n=>document.querySelector('#flockCanvas').dataset.ready===n",arg=name);t.wait_for_timeout(850);shot(name)
 t.click('#escort');t.wait_for_function("()=>document.querySelector('#flockCanvas').dataset.ready==='white-fronted-goose'");t.wait_for_timeout(1200);shot('escort')
 t.click('#escort');assert t.is_hidden('#flockCanvas')
 t.close()
 t=b.new_page(viewport=dict(width=900,height=570));err=[]
 t.on('pageerror',lambda e:err.append(str(e)))
 t.on('console',lambda m:err.append(m.text[:200]) if m.type=='error' else None)
 t.goto(root+'/flight-studio/?rest=1')
 t.wait_for_selector('body[data-ready="barnacle-goose"]',state='attached')
 a=t.inner_text('#tag');print(a,err)
 t.wait_for_function("a=>document.getElementById('tag').textContent!==a",arg=a)
 t.click('#play');print(t.inner_text('#tag'))
 assert t.inner_text('#tag')!=a
 t.click('#rest');t.wait_for_selector('#phase');t.select_option('#species','6')
 t.wait_for_selector('body[data-ready="red-kite"]',state='attached');print(t.inner_text('#habitat'),err)
 assert not err
 print('PASS')
