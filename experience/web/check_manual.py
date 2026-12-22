"""验证手飞、自由视角、地形净空和归航。"""
import shutil
import sys
from playwright.sync_api import sync_playwright

with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=shutil.which('chromium'),
        args=['--use-angle=swiftshader','--enable-unsafe-swiftshader'])
    page = browser.new_page(viewport={'width':800,'height':480})
    page.set_default_timeout(60000)
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.on('console', lambda m: errors.append(m.text[:800]) if m.type=='error' else None)
    page.goto(sys.argv[1].rstrip('/')+'/web/')
    page.wait_for_selector('#passageCanvas[data-eye]')
    def state():
        return list(map(float,page.get_attribute('#passageCanvas','data-flight').split(',')))
    for mountain in (False,True):
        if mountain:
            page.click('#passageExit')
            page.click('#tatraStart')
            page.wait_for_selector('#manualFlight')
        page.keyboard.press('g')
        page.wait_for_selector('#passageCanvas[data-flight]')
        first = state()
        stamp = page.input_value('#passageRange')
        for k in 'dwe':
            page.keyboard.down(k)
        page.wait_for_function('start=>Number(passageCanvas.dataset.flight.split(",")[4])>start+10',arg=first[4])
        for k in 'dwe':
            page.keyboard.up(k)
        after = state()
        assert after[:2]!=first[:2] and after[2]>first[2] and after[3]>first[3]
        assert after[5]>=77 and page.input_value('#passageRange')==stamp
        page.mouse.move(300,230)
        page.mouse.down()
        page.mouse.move(650,270)
        page.mouse.up()
        page.wait_for_function('()=>Number(passageCanvas.dataset.camera.split(",")[0])>1.6')
        page.keyboard.press('r')
        page.keyboard.down('q')
        page.wait_for_function('h=>Number(passageCanvas.dataset.flight.split(",")[3])<h-12',arg=after[3])
        page.keyboard.up('q')
        page.keyboard.press('g')
        page.wait_for_function('()=>!passageCanvas.dataset.flight')
        page.wait_for_function('s=>passageRange.value!==s',arg=stamp)
        assert not errors,errors
        print('山地' if mountain else '低地','手飞、转向、调速、升降、环视、归航通过')
