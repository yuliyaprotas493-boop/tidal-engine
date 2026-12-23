"""python check_passage_boot.py http://localhost:8000/experience — 只走公开教学入口。"""
from pathlib import PurePosixPath
import shutil
import sys
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright

maps = {'land.png', 'woodland.webp', 'relief.webp', 'surface.webp'}
legacy = {'relief.png', 'surface.png'}
bird = 'white-fronted-goose.glb'
url = sys.argv[1].rstrip('/') + '/web/?journey=1'
with sync_playwright() as pw:
    for gpu in (False, True):
        flags = ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] if gpu else ['--disable-webgl']
        browser = pw.chromium.launch(executable_path=shutil.which('chromium'), args=flags)
        page = browser.new_page()
        page.goto(url)
        page.wait_for_selector('#passageCanvas[data-sample]' if gpu else '#mapCanvas', timeout=60000)
        rows = page.evaluate("performance.getEntriesByType('resource').map(r=>[r.name,r.startTime,r.responseEnd])")
        assets = [(PurePosixPath(urlparse(u).path).name, start, end) for u, start, end in rows]
        tracked = [(name, start, end) for name, start, end in assets if name in maps | legacy or name == bird]
        if gpu:
            starts = [start for name, start, _ in tracked if name == bird]
            assert {name for name, _, _ in tracked} == maps | {bird}, tracked
            assert len(tracked) == len(maps)+1
            assert len(starts) == 1 and starts[0] < max(end for name, _, end in tracked if name in maps), tracked
        else:
            assert not {name for name, _, _ in assets} & {
                'passage-world.js', 'three.module.min.js', 'three.core.min.js', 'GLTFLoader.js', 'flock.js'
            }, assets
            assert [name for name, _, _ in tracked] == ['land.png'], tracked
            assert '航图' in page.inner_text('#passageID')
        browser.close()
print('3D 伴飞与航图回退的冷启动请求通过')
