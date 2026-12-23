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
ap.add_argument('--mip-proof', action='store_true', help='Report the Wasm linear memory and hashes of actual texture uploads. Do not time this mode.')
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
        if args.mip_proof:
            assert not args.deny_adapter, '--mip-proof requires a graphics device'
            page.add_init_script("""{
                const p=window.probeMips={writes:[],digests:[]};
                for(const k of ['instantiate','instantiateStreaming']){
                    const previous=WebAssembly[k];WebAssembly[k]=async function(...args){
                        const v=await previous.apply(this,args),ex=(v.instance||v).exports;
                        if(ex?.acquire_survey_device)p.linear=ex.memory;return v;
                    };
                }
                const write=GPUQueue.prototype.writeTexture;
                GPUQueue.prototype.writeTexture=function(dst,source,layout,extent){
                    const label=dst.texture.label,level=dst.mipLevel||0;
                    if(['Shared surface / cloud atlas','Shared optical canopy atlas','Ground grain, same bytes as production woodland'].includes(label)){
                        p.writes.push([label,level,source.byteLength,p.linear?.buffer.byteLength]);
                        p.digests.push(crypto.subtle.digest('SHA-256',source).then(b=>[label,level,[...new Uint8Array(b)].map(x=>x.toString(16).padStart(2,'0')).join('')]));
                    }
                    return write.apply(this,arguments);
                };
            }""")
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
        if args.mip_proof:
            mips = page.evaluate("""async()=>({uploads:probeMips.writes,sha256:await Promise.all(probeMips.digests),
                wasmLinearBytes:probeMips.linear.buffer.byteLength})""")
            assert len(mips['uploads']) == len(mips['sha256']) == 31
            assert all(isinstance(x[3], int) and x[3] > 0 for x in mips['uploads'])
            stats['mipProof'] = mips
        print(json.dumps(stats, indent=2))
        browser.close()
finally:
    server.shutdown()
