"""测试三维观景模式、竖屏、暂停和终点。参数为 experience 服务根地址。"""
import shutil
import sys
from playwright.sync_api import sync_playwright

with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=shutil.which('chromium'),
        args=['--use-angle=swiftshader', '--enable-unsafe-swiftshader'])
    page = browser.new_page(viewport={'width': 780, 'height': 440})
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.on('console', lambda m: errors.append(m.text) if m.type == 'error' else None)
    page.set_default_timeout(60000)
    page.goto(sys.argv[1].rstrip('/')+'/web/?journey=1')
    page.wait_for_selector('#flockHud[data-offset]')
    page.click('#passageExit')
    page.click('#passageDemo')
    page.wait_for_selector('#passageCanvas[data-sample]')
    page.click('#passageToggle')
    page.wait_for_function("()=>passageToggle.textContent==='继续'")
    stamp = page.input_value('#passageRange')
    sample=page.get_attribute('#passageCanvas','data-sample')
    page.wait_for_function("()=>passageCanvas.dataset.escort==='7' && !!passageCanvas.dataset.wind")
    page.keyboard.press('f')
    page.wait_for_function("()=>passageCanvas.dataset.escort==='0'")
    page.click('#escortMode')
    page.wait_for_function("()=>passageCanvas.dataset.escort==='7'")
    assert page.input_value('#passageRange')==stamp
    page.keyboard.press('m')
    page.wait_for_selector('#flightInset')
    page.click('#mapScale')
    assert page.get_attribute('#mapScale','aria-pressed')=='true'
    page.keyboard.press('Escape')
    assert page.is_hidden('#flightInset') and page.is_visible('#journey')
    page.click('#mapKey')
    page.keyboard.press('m')
    assert page.is_hidden('#flightInset')
    page.click('#passageShot')
    page.wait_for_function("()=>passageCanvas.dataset.camera.startsWith('1.260,')")
    page.keyboard.press('c')
    page.wait_for_function("()=>passageCanvas.dataset.camera.startsWith('-1.260,')")
    page.keyboard.press('c')
    page.wait_for_function("()=>passageCanvas.dataset.camera.endsWith(',0.680')")
    assert page.get_attribute('#passageCanvas','data-sample')==sample
    assert page.input_value('#passageRange')==stamp
    page.click('#viewOnly')
    assert page.is_hidden('#passageControls') and page.is_visible('#passageID')
    page.keyboard.press('Escape')
    assert page.is_visible('#passageControls') and page.is_visible('#journey')
    page.set_viewport_size({'width': 390, 'height': 844})
    page.wait_for_function("()=>passageCanvas.height>passageCanvas.width")
    assert page.input_value('#passageRange') == stamp
    assert page.evaluate("()=>passageShot.getBoundingClientRect().right<viewOnly.getBoundingClientRect().left")
    page.click('#helpKey')
    page.click('#resetView')
    page.wait_for_function("()=>passageCanvas.dataset.camera==='0.000,-0.090,1.000'")
    assert page.inner_text('#passageToggle')=='继续'
    page.keyboard.press('h')
    assert page.is_hidden('#passageControls')
    page.eval_on_selector('#passageRange',"el=>{el.value=el.max;el.dispatchEvent(new Event('input'))}")
    page.wait_for_selector('#journeyReport')
    assert page.is_visible('#passageControls') and page.is_hidden('#viewOnly')
    assert not errors,errors
    print('三维教学航程、观景切换、暂停、竖屏布局、终点手记通过')
