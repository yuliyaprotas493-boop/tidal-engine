"""检查单文件教学版。用浏览器内存响应提供首页，禁止其他联网依赖。"""
from pathlib import Path
import shutil
import sys
from playwright.sync_api import sync_playwright

path = Path(sys.argv[1]).resolve()
assert 'localFile:new Blob' not in path.read_text(encoding='utf-8'), '检测到内嵌私人航点'
with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=shutil.which('chromium'),
        args=['--use-angle=swiftshader', '--enable-unsafe-swiftshader'])
    page = browser.new_page(viewport={'width': 800, 'height': 450}, offline=True)
    page.set_default_timeout(60000)
    url = 'http://127.0.0.1:8546/offline-test.html'
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)[:300]))
    page.on('console', lambda m: errors.append(m.text[:500]) if m.type == 'error' else None)
    page.on('request', lambda r: errors.append('意外联网请求')
            if r.url.startswith('http') and r.url != url else None)
    page.route(url, lambda r: r.fulfill(path=path, content_type='text/html'))
    page.goto(url)
    page.wait_for_selector('#flockHud[data-offset]')
    page.click('#passageExit')
    page.click('#tourStart')
    page.wait_for_selector('#passageCanvas[data-sample]')
    page.keyboard.press('h')
    page.click('#airToggle')
    assert page.get_attribute('#airToggle', 'aria-pressed') == 'true'
    assert page.input_value('#passageSpeed') == '440'
    page.keyboard.press('h')
    page.wait_for_selector('#journeyReport', timeout=135000)
    assert not errors, errors
    print('断网三维教学航程、合成风声开关、终点手记通过')
