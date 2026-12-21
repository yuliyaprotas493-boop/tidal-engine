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
    t.on(
        "console",
        lambda m: (
            errors.append(m.text)
            if m.type == "error" or "invalid" in m.text.lower()
            else None
        ),
    )
    t.on("pageerror", lambda e: errors.append(str(e)))
    t.goto(sys.argv[1] + "?q=low")
    t.wait_for_selector("canvas[data-ready]")
    levels = {}
    for name, hour in [
        ("dusk", 18.75),
        ("noon", 12),
        ("night", 0),
        ("dawn", 5.2),
        ("cloud", 17),
    ]:
        if name == "cloud":
            t.click("#cloud")
        t.locator("#hour").fill(str(hour))
        t.wait_for_function(
            "h=>+document.querySelector('#quality').hash.split(',')[5]===h", arg=hour
        )
        data = t.screenshot(path=out / (name + ".png"))
        require(not errors, errors[:2])
        levels[name] = ImageStat.Stat(Image.open(io.BytesIO(data)).convert("L")).mean[0]
        print(name, levels[name], flush=True)
    require(levels["night"] + 30 < levels["noon"], "昼夜亮度异常")
    t.click("#cycle")
    t.wait_for_function("()=>+document.querySelector('#hour').value>17.02")
    t.click("#cycle")
    t.wait_for_timeout(250)
    time = t.input_value("#hour")
    t.wait_for_timeout(400)
    require(time == t.input_value("#hour") and not errors, errors or "延时暂停失败")
    print("PASS")
    b.close()
