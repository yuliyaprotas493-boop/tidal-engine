"""验证旧入口直接飞行、近景加载、菜单恢复，不再启动观测站。"""
import shutil
import sys
from playwright.sync_api import sync_playwright

with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=shutil.which('chromium'),
        args=['--use-angle=swiftshader','--enable-unsafe-swiftshader'])
    page=browser.new_page(viewport={'width':880,'height':495})
    page.set_default_timeout(85000)
    errors=[]
    page.on('pageerror',lambda e:errors.append(str(e)[:200]))
    page.on('console',lambda m:errors.append(m.text[:300]) if m.type=='error' else None)
    page.on('request',lambda r:errors.append('观测站资源加载') if '/pkg/tidal_engine' in r.url else None)
    page.goto(sys.argv[1].rstrip('/')+'/web/?panel=1')
    page.wait_for_selector('#passageCanvas[data-detail=worldcover]')
    assert page.is_visible('#flockHud') and page.is_hidden('#passageIntro')
    page.keyboard.press('l')
    page.wait_for_function('()=>Number(passageCanvas.dataset.eye)<460')
    page.click('#flockPause')
    page.wait_for_function("()=>flockPause.textContent==='继续'")
    stamp=page.input_value('#passageRange')
    page.click('#passageExit')
    page.click('#continueFlight')
    assert page.input_value('#passageRange')==stamp
    assert page.get_attribute('#lowFlight','aria-pressed')=='true'
    page.click('#lowFlight')
    page.click('#flockPause')
    page.wait_for_function('()=>Number(passageCanvas.dataset.eye)>=540')
    assert not errors,errors
    print('直接游玩、地表分块、低飞、暂停恢复、升高通过')
