"""本地浏览器验收，依赖 Playwright、Chromium、Pillow。"""

import json, io, shutil, tempfile, sys
from pathlib import Path
from playwright.sync_api import sync_playwright
from PIL import Image, ImageStat

out = Path(tempfile.mkdtemp(prefix="karelia-", dir=Path.cwd()))
print(out, flush=True)
errors = []


def require(test, msg):
    if not test:
        raise RuntimeError(msg)


with sync_playwright() as p:
    b = p.chromium.launch(
        executable_path=shutil.which("chromium"),
        args=[
            "--enable-unsafe-webgpu",
            "--use-angle=swiftshader",
            "--use-vulkan=swiftshader",
            "--enable-features=Vulkan",
        ],
    )
    t = b.new_page(viewport=dict(width=1280, height=800))
    t.on("pageerror", lambda e: errors.append(str(e)))
    t.on("response", lambda r: errors.append(r.url) if r.status >= 400 else None)
    t.on(
        "console",
        lambda m: (
            errors.append(m.text[:360])
            if m.type == "error" or "Invalid " in m.text or "parsing WGSL" in m.text
            else None
        ),
    )
    tiles = []
    t.on("request", lambda r: tiles.append(r.url) if "/tiles/" in r.url else None)
    # A static canvas must stop scheduling its own RAFs, not merely skip GPU draws.
    t.add_init_script("""{
      const raf = window.requestAnimationFrame.bind(window);
      let callbacks = 0;
      window.requestAnimationFrame = cb => raf(cb.name === 'frame' ?
        now => { callbacks++; cb(now); } : cb);
      window.atlasQuiet = () => new Promise(resolve => {
        let start=callbacks, beats=0;
        function tick(){ if(++beats===10) resolve(start===callbacks); else raf(tick); }
        raf(tick);
      });
    }""")
    t.goto(sys.argv[1])

    def ready():
        t.wait_for_selector('canvas[data-ready="1"]')

    def frames():
        return int(t.locator("canvas").get_attribute("data-frames"))

    def advance(n):
        t.wait_for_function(
            "n=>Number(document.querySelector('canvas').dataset.frames)>n", arg=n
        )

    def snap(name):
        t.wait_for_timeout(350)
        data = t.screenshot(path=out / (name + ".png"))
        im = Image.open(io.BytesIO(data))
        w, h = im.size
        dev = ImageStat.Stat(
            im.crop((w * 0.15, h * 0.25, w * 0.85, h * 0.8)).convert("L")
        ).stddev[0]
        require(dev > 5 and not errors, str((name, dev, errors[:2])))
        print(name, round(dev, 1), flush=True)

    ready()
    snap("opening")
    for key in ["low", "wide", "sun", "reset"]:
        n = frames()
        t.click("#" + key)
        advance(n)
        if key != "reset":
            snap(key)
    pos = t.inner_text("#coord")
    n = frames()
    t.click("#fly")
    advance(n + 4)
    t.click("#fly")
    require(t.inner_text("#coord") != pos, "相机未前移")
    # Wait for TAA's finite settling frames, then observe ten real browser ticks.
    t.wait_for_function("() => window.atlasQuiet()", polling=150)
    n = frames()
    require(t.evaluate("() => window.atlasQuiet()") and n == frames(),
            "暂停后仍轮询或绘制")
    t.mouse.move(500, 350)
    t.mouse.down()
    t.mouse.move(590, 335)
    t.mouse.up()
    advance(n)
    n = frames()
    t.mouse.wheel(0, -240)
    advance(n)
    t.wait_for_function("document.querySelector('canvas').dataset.zooming==='false'")
    pos = t.inner_text("#coord")
    count = len(tiles)
    n = frames()
    t.evaluate("window.samePage=true")
    t.click("#quality")
    t.wait_for_url("**/?q=low*")
    advance(n)
    require(
        t.evaluate("window.samePage && document.querySelector('canvas').width===960")
        and count == len(tiles),
        "切档发生重载或重复请求",
    )
    print("切档新增地形请求", len(tiles) - count)
    require(t.inner_text("#coord") == pos, "切换画质丢失位置")
    n = frames()
    t.set_viewport_size(dict(width=412, height=820))
    advance(n)
    require(t.inner_text("#coord") == pos, "窗口尺寸变化丢失位置")
    snap("portrait")
    print("PASS", flush=True)
    b.close()
