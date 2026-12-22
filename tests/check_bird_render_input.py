"""Local-only CPU-data adapter gate. No WebGL renderer, private records, or network credentials."""
import argparse
import json
import os
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright

parser = argparse.ArgumentParser()
parser.add_argument("url", help="Local repository root served over HTTP, e.g. http://localhost:8000")
args = parser.parse_args()
base = args.url.rstrip("/")
u = urlsplit(base)
if u.hostname not in ("localhost", "127.0.0.1", "::1") or u.scheme != "http" or u.username:
    raise SystemExit("Serve the local checkout on loopback.")
with sync_playwright() as pw:
    opts = {"args": ["--disable-gpu"]}
    if os.getenv("TIDAL_CHROMIUM"):
        opts["executable_path"] = os.environ["TIDAL_CHROMIUM"]
    b = pw.chromium.launch(**opts)
    try:
        page = b.new_page()
        origin = u.scheme + "://" + u.netloc + "/"
        page.route("**/*", lambda r: r.continue_() if r.request.url.startswith((origin, "blob:", "data:")) else r.abort())
        # No product-page import side effects: this test instantiates only the CPU data reader.
        page.route(origin + "__bird_read_gate", lambda r: r.fulfill(content_type="text/html",
            body='<script type="importmap">{"imports":{"three":"/experience/flight-studio/lib/three.module.min.js"}}</script>'))
        page.add_init_script("""window.$contexts=[];for(const c of [HTMLCanvasElement,OffscreenCanvas]){
          const old=c.prototype.getContext;c.prototype.getContext=function(k,...a){
          if(['webgl','webgl2','experimental-webgl','webgpu'].includes(k)){window.$contexts.push(k);throw Error('Unexpected graphics context')}
          return old.call(this,k,...a)}}""")
        page.goto(origin + "__bird_read_gate")
        result = page.evaluate("async()=>await(await import('/tests/verify-bird-render-input.mjs')).run()")
        print(json.dumps(result, indent=2))
    finally:
        b.close()
