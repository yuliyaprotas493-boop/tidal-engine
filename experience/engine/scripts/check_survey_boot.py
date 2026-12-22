"""Inspect a cold public entrance. Optional per-request delay is not a mobile network model."""
import argparse
import functools
import http.server
import json
import threading
import time
from pathlib import Path
from playwright.sync_api import sync_playwright

ap = argparse.ArgumentParser(description=__doc__)
ap.add_argument('--root', type=Path, default=Path(__file__).resolve().parents[3])
ap.add_argument('--chromium')
ap.add_argument('--swiftshader', action='store_true')
ap.add_argument('--deny-adapter', action='store_true')
ap.add_argument('--delay-ms', type=float, default=0)
args = ap.parse_args()

class PublicFiles(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a):
        pass
    def do_GET(self):
        if args.delay_ms > 0:
            time.sleep(args.delay_ms / 1000)
        super().do_GET()

flags = ['--disable-dev-shm-usage', '--use-gl=angle', '--use-angle=vulkan',
         '--enable-unsafe-webgpu', '--enable-unsafe-swiftshader', '--use-vulkan=swiftshader',
         '--enable-features=Vulkan', '--disable-vulkan-surface'] if args.swiftshader else []
server = http.server.ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(PublicFiles, directory=args.root))
threading.Thread(target=server.serve_forever, daemon=True).start()
try:
    with sync_playwright() as w:
        browser = w.chromium.launch(executable_path=args.chromium, args=flags)
        page = browser.new_page(viewport={'width': 480, 'height': 300}, reduced_motion='reduce')
        errors = []
        page.on('pageerror', lambda e: errors.append(str(e)))
        if args.deny_adapter:
            page.add_init_script("""{window.deniedAt=null;GPU.prototype.requestAdapter=async function(){
                window.deniedAt??=performance.now();return null;}}""")
        page.add_init_script("""{new MutationObserver(()=>{
            const el=document.getElementById('passageCanvas');if(el?.dataset.ready&&!window.firstDrawn)
                window.firstDrawn=performance.now();
        }).observe(document,{subtree:true,attributes:true,attributeFilter:['data-ready']})}""")
        page.goto('http://localhost:%d/experience/web/?habitat=riisa&renderer=survey-wgpu' % server.server_port,
                  wait_until='domcontentloaded')
        page.wait_for_function('window.firstDrawn||window.flightError?.textContent', timeout=90000)
        stats = page.evaluate("""()=>({renderer:passageCanvas.dataset.renderer,ready:passageCanvas.dataset.ready,
            firstSuccessfulSubmitMs:window.firstDrawn,deniedAt:window.deniedAt??null,error:flightError.textContent,
            resources:performance.getEntriesByType('resource').filter(e=>/riisa-ground.bin.gz|riisa-worldcover-2021.png|surface.png|riisa-canopy-2023.bin|woodland.webp|white-fronted-goose.glb|wingmate.idx/.test(e.name))
              .map(e=>[new URL(e.name).pathname.split('/').pop(),e.startTime,e.responseEnd,e.encodedBodySize])})""")
        assert not errors and not stats['error'] and stats['ready'] == 'white-fronted-goose', (stats, errors)
        if args.deny_adapter:
            assert stats['renderer'] == 'webgl2' and stats['deniedAt'] is not None, stats
            assert all(r[1] >= stats['deniedAt'] for r in stats['resources']), stats
        else:
            assert stats['renderer'] == 'rust-wgpu', stats
            assert sum(r[0] == 'white-fronted-goose.glb' for r in stats['resources']) == 1, stats
        print(json.dumps(stats, indent=2))
        browser.close()
finally:
    server.shutdown()
