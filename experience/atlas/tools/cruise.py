"""实按跨区按钮，核对飞出旧边界时的相机和上传计数。"""

import sys, tempfile, shutil
from pathlib import Path
from playwright.sync_api import sync_playwright

out = Path(tempfile.mkdtemp(prefix="cruise-", dir=Path.cwd()))
print(out, flush=True)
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
    t = b.new_page(viewport=dict(width=800, height=500))
    errors = []
    t.on("pageerror", lambda e: errors.append(str(e)))
    t.on("response", lambda r: errors.append(r.url) if r.status >= 400 else None)
    t.goto(sys.argv[1] + "?q=low")
    t.wait_for_selector("canvas[data-ready]")
    t.click("#cross")
    t.wait_for_function(
        "Number(document.querySelector('#quality').hash.split(',')[1]) < -23100",
        timeout=150000,
    )
    t.click("#fly")
    print(
        t.inner_text("#coord"),
        t.locator("canvas").get_attribute("data-window"),
        flush=True,
    )
    t.screenshot(path=out / "cross.png")
    if errors or not t.locator("canvas").get_attribute("data-window").startswith(
        "-1,-2,"
    ):
        raise RuntimeError(str(errors))
    print("PASS")
    b.close()
