"""本机验收连续夜航。参数为站点根地址和本地档案路径。"""
from playwright.sync_api import sync_playwright
import shutil, sys
from pathlib import Path

with sync_playwright() as p:
    browser = p.chromium.launch(executable_path=shutil.which('chromium'),
        args=['--use-angle=swiftshader','--enable-unsafe-swiftshader'])
    page = browser.new_page(viewport={'width':640,'height':400})
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.on('console', lambda m: errors.append(m.text) if m.type=='error' else None)
    page.on('request', lambda r: errors.append(r.method) if r.method!='GET' else None)
    page.goto(sys.argv[1].rstrip('/')+'/web/?journey=1')
    page.wait_for_selector('#flockHud[data-offset]')
    page.click('#passageExit')
    page.evaluate("""()=>{
      window.samples=[]
      const text=document.querySelector('#passageDistance')
      new MutationObserver(()=>samples.push(parseFloat(text.textContent))).observe(text,{childList:true})
    }""")
    page.set_input_files('#passageFile',str(Path(sys.argv[2]).resolve()))
    page.select_option('#passageSpeed','1440')
    page.wait_for_function("()=>document.querySelector('#passageToggle').textContent==='重飞'",timeout=110000)
    assert page.get_attribute('#passageCanvas','data-escort')=='0'
    samples = page.evaluate('samples')
    assert not errors, errors
    assert len(samples)>3 and samples[0]==0 and samples[-1]==860.1
    assert samples==sorted(samples)
    print('航程自动完成',len(samples),'帧',samples[-1],'km')
    page.click('#passageToggle')
    page.wait_for_function('()=>samples.at(-1)<100')
    page.click('#passageToggle')
    page.eval_on_selector('#passageRange',"""el=>{el.value=0;el.dispatchEvent(new Event('input'))}""")
    page.wait_for_function("()=>samples.at(-1)===0 && document.querySelector('#passageStatus').textContent.includes('实测点')")
    assert not errors,errors
    print('重飞、暂停、回到起点通过')
