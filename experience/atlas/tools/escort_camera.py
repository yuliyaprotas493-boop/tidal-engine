"""Browser regression: python tools/escort_camera.py http://localhost:8000/experience/atlas/web/
Uses only public Atlas assets. Serve the repository/experience root, not atlas/web alone.
"""
import os
import shutil
import sys
from playwright.sync_api import sync_playwright

with sync_playwright() as p:
    browser = p.chromium.launch(
        executable_path=os.getenv("CHROME") or shutil.which("chromium"),
        args=["--enable-unsafe-webgpu", "--enable-unsafe-swiftshader", "--use-angle=swiftshader"],
    )
    for quality in ("low", "high"):
        page = browser.new_page(viewport={"width": 960, "height": 570}, device_scale_factor=.5)
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.goto(sys.argv[1].rstrip("/") + "/?q=" + quality)
        page.wait_for_selector('#view[data-ready="1"]')
        # A successful production draw, not requestAnimationFrame or the desired HUD target.
        page.evaluate("""async () => {
          const {Atlas} = await import('./tidal_atlas.js'), draw = Atlas.prototype.draw;
          Atlas.prototype.draw = function(...args) {
            const ok = draw.apply(this, args); if (ok) window.lastDraw = args; return ok;
          }
        }""")
        for chapter in ("chap2", "chap3"):
            page.click("#routes")
            page.click("#" + chapter)
            page.wait_for_selector('#flockCanvas[data-ready="white-fronted-goose"]')
            page.click("#fly")
            page.wait_for_function("""() => window.lastDraw &&
              document.querySelector('#fly').textContent==='继续伴飞' &&
              document.querySelector('#view').dataset.zooming==='false'""")
            before = page.evaluate("lastDraw")
            page.mouse.move(480, 230)
            page.mouse.wheel(0, 500)
            page.wait_for_function("""old => lastDraw[2]>old+65 &&
              document.querySelector('#view').dataset.zooming==='false'""", arg=before[2])
            page.wait_for_function("""() => document.querySelector('#hudText').textContent
              .includes('高度约 '+Math.round(lastDraw[2])+' m')""")
            after = page.evaluate("lastDraw")
            assert all(after[i] == before[i] for i in (0, 1, 3, 4, 5, 6)), (before, after)
        # A delayed, verified-file fetch for the wide view must not hold the cached chapter camera.
        held = []
        with page.expect_request("**/tiles/1-2.gz.b64"):
            page.route("**/tiles/1-2.gz.b64", lambda route: held.append(route))
            page.click("#wide")
        page.wait_for_function("!document.querySelector('#status').hidden")
        frame = int(page.get_attribute("#view", "data-frames"))
        page.click("#routes")
        page.click("#chap2")
        page.wait_for_function("""n=>document.querySelector('#status').hidden &&
          +document.querySelector('#view').dataset.frames>n+2 && lastDraw[2]<200 &&
          lastDraw[7]===0 && lastDraw[8]===0""", arg=frame, timeout=10000)
        assert held and not errors, errors
        held[0].continue_()
        page.close()
        print(quality, "PASS: S2/S3 paused zoom; clock stable; cached chapter retarget")
    browser.close()
