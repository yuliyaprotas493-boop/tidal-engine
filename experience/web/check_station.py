"""在原观测站验证时间轴往返。传入本地服务根地址和本机定位文件。"""
import shutil
import sys
from playwright.sync_api import sync_playwright

with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=shutil.which('chromium'), args=[
        '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--use-vulkan=swiftshader',
        '--enable-unsafe-webgpu', '--enable-features=Vulkan'])
    page = browser.new_page(viewport={'width': 920, 'height': 580})
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.set_default_timeout(90000)
    page.goto(sys.argv[1].rstrip('/') + '/web/?panel=1')
    page.wait_for_function("()=>window.__tidal")
    page.evaluate("""()=>{
      window.__tidal.set_resolution(320,240)
      window.stationBefore=window.__tidal
      document.querySelector('#mapOnly').checked=true
    }""")
    page.set_input_files('#trackFile', sys.argv[2])
    page.wait_for_function("()=>!document.querySelector('#timeline').disabled")
    print('观测站已核验')
    page.eval_on_selector('#panelJourney','el=>el.click()')
    page.wait_for_selector('#passageToggle')
    page.eval_on_selector('#passageRange',"el=>{el.value=7200000;el.dispatchEvent(new Event('input'))}")
    page.wait_for_function("()=>document.querySelector('#passageTime').textContent.includes('19:00:06')")
    frames="JSON.parse(window.__tidal.metrics_json()).frames"
    before=page.evaluate(frames)
    page.wait_for_timeout(550)
    assert before==page.evaluate(frames)
    print('后台绘制暂停')
    page.eval_on_selector('#passageExit','el=>el.click()')
    page.wait_for_function("()=>document.querySelector('#timeline').value==='7200000'")
    page.wait_for_function("n=>"+frames+">n",arg=before)
    assert page.evaluate("window.stationBefore===window.__tidal")
    print('同一观测站恢复')
    page.eval_on_selector('#timeline',"el=>{el.value=10800000;el.dispatchEvent(new Event('input'))}")
    page.eval_on_selector('#followJourney','el=>el.click()')
    page.wait_for_function("()=>+document.querySelector('#passageRange').value>=10800000")
    assert 10800000<=int(page.input_value('#passageRange'))<12600000
    assert not errors,errors
    print('反向同步通过')
