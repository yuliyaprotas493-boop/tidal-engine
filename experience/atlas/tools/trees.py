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
    t.on("pageerror", lambda e: errors.append(str(e)))
    t.on(
        "console",
        lambda m: (
            errors.append(m.text)
            if m.type == "error" or "invalid" in m.text.lower()
            else None
        ),
    )
    t.goto(sys.argv[1] + "?q=high#2800,3690,300,-1.06,-.95,16.5,0")
    t.wait_for_selector("canvas[data-ready]")
    for j in range(3):
        if j:
            n = int(t.locator("canvas").get_attribute("data-frames"))
            t.mouse.move(490, 300)
            t.mouse.down()
            t.mouse.move(560 if j == 1 else 420, 300)
            t.mouse.up()
            t.wait_for_function(
                "n=>+document.querySelector('canvas').dataset.frames>n", arg=n
            )
        raw = t.screenshot(path=out / f"tree{j}.png")
        require(not errors, errors[:1])
        if not j:
            first = raw
    require(first == raw, "转回机位画面不一致")
    print("PASS")
    b.close()
