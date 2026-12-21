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
    t = b.new_page(viewport=dict(width=960, height=600))
    from PIL import ImageChops

    t.on("pageerror", lambda e: errors.append(str(e)))
    t.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
    t.goto(sys.argv[1] + "?q=low#-800,-4400,900,-1.35,-.46,18.96,0")
    t.wait_for_selector("canvas[data-ready]")

    def snap(name):
        t.wait_for_timeout(350)
        data = t.screenshot(path=out / (name + ".png"))
        require(not errors, errors[:1])
        return Image.open(io.BytesIO(data)).convert("RGB").crop((0, 135, 960, 410))

    a = snap("on")
    for index in range(2):
        n = int(t.locator("canvas").get_attribute("data-frames"))
        if index == 0:
            t.keyboard.press("g")
        else:
            t.click("#bounce")
        t.wait_for_function(
            "n=>+document.querySelector('canvas').dataset.frames>n", arg=n
        )
        im = snap(["off", "return"][index])
        diff = ImageChops.difference(a, im)
        print(index, ImageStat.Stat(diff).mean)
        if index == 0:
            require(
                diff.getbbox() and ImageChops.subtract(im, a).getbbox() is None,
                "反弹光异常",
            )
        else:
            require(diff.getbbox() is None, "恢复不一致")
    print("PASS")
    b.close()
