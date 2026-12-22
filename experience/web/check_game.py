"""真浏览器检查雁阵挑战及返回教学首页。"""
from playwright.sync_api import sync_playwright
import shutil
import sys

with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=shutil.which('chromium'),
        args=['--use-angle=swiftshader', '--enable-unsafe-swiftshader'])
    page = browser.new_page(viewport={'width':800,'height':500})
    page.set_default_timeout(60000)
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)[:200]))
    page.on('console', lambda m: errors.append(m.text[:400]) if m.type=='error' else None)
    page.goto(sys.argv[1].rstrip('/')+'/web/?journey=1')
    page.wait_for_selector('#flockHud[data-offset]')
    page.keyboard.down('ArrowRight')
    page.wait_for_function("()=>Number(flockHud.dataset.offset)>4")
    page.keyboard.up('ArrowRight')
    page.keyboard.down('ArrowUp')
    page.wait_for_function("()=>flockHud.dataset.boost==='true'")
    page.keyboard.up('ArrowUp')
    page.click('#flockPause')
    page.wait_for_function("()=>flockPause.textContent==='继续'")
    progress = page.eval_on_selector('#flockProgress','el=>el.value')
    page.set_viewport_size({'width':390,'height':844})
    page.wait_for_function("()=>passageCanvas.height>passageCanvas.width")
    assert progress == page.eval_on_selector('#flockProgress','el=>el.value')
    page.click('#flockPause')
    page.wait_for_selector('#flockAgain',timeout=145000)
    assert '抵达' in page.inner_text('#flockHint')
    page.click('#flockAgain')
    page.wait_for_function("()=>flockProgress.value<.1")
    page.click('#passageExit')
    page.wait_for_selector('#gameStart')
    assert page.is_hidden('#flockHud')
    page.click('#continueFlight')
    page.wait_for_selector('#flockHud')
    assert not errors,errors
    print('雁阵操控、暂停、竖屏、结算、重飞和退出通过')
