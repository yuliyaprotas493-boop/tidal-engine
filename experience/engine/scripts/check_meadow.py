"""本地验收。需要 Python、Playwright、Pillow 和 Chromium。"""

import io
import json
import math
import shutil
import threading
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from tempfile import mkdtemp

from PIL import Image, ImageStat
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[2]
out = Path(mkdtemp(prefix="meadow-", dir=Path.cwd()))
print(out, flush=True)


def check(ok, message):
    if not ok:
        raise RuntimeError(message)


def capture(page, name):
    frame = page.evaluate("JSON.parse(__tidal.metrics_json()).frames")
    page.wait_for_function(
        "n => JSON.parse(__tidal.metrics_json()).frames > n + 2", arg=frame
    )
    data = page.screenshot(path=out / (name + ".png"))
    box = page.locator("#scene").bounding_box()
    x, y, w, h = (box[k] for k in ("x", "y", "width", "height"))
    with Image.open(io.BytesIO(data)) as image:
        area = image.crop((x, y, x + w, y + h)).convert("L")
        check(ImageStat.Stat(area).stddev[0] > 8, name + " 画面近乎纯色")


def run(url):
    errors = []
    with sync_playwright() as pw:
        browser = pw.chromium.launch(
            executable_path=shutil.which("chromium"),
            args=[
                "--enable-unsafe-webgpu",
                "--use-angle=swiftshader",
                "--use-vulkan=swiftshader",
                "--enable-features=Vulkan",
            ],
        )
        page = browser.new_page(viewport={"width": 1152, "height": 720})
        page.set_default_timeout(90000)
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.on("response", lambda r: errors.append(r.url) if r.status >= 400 else None)
        page.on("requestfailed", lambda r: errors.append(r.url))
        page.on(
            "console",
            lambda m: (
                errors.append(m.text[:300])
                if m.type == "error"
                or any(
                    s in m.text
                    for s in (
                        "Invalid Shader",
                        "Error while parsing",
                        "Validation error",
                    )
                )
                else None
            ),
        )
        page.goto(url)
        page.wait_for_function(
            "window.__tidal && JSON.parse(__tidal.metrics_json()).frames > 2"
        )
        report = page.evaluate("JSON.parse(__tidal.models_report())")
        (out / "models.json").write_text(json.dumps(report, indent=2), encoding="utf8")
        load = report["load"]
        check(not load["errors"], str(load["errors"]))
        rows = load["bird_x_z_shift_m"]
        check(
            len(rows) == report["per_item"]["M01"]["placements"] == 29, "雁群数量出错"
        )
        check(
            len({(x, z) for x, z, _ in rows}) == 29
            and all(math.isfinite(d) for _, _, d in rows),
            "落点异常",
        )
        print(
            "雁群",
            len(rows),
            "高度改变量范围（米）",
            min(r[2] for r in rows),
            max(r[2] for r in rows),
            flush=True,
        )
        check(not errors, str(errors[:4]))
        capture(page, "field")
        scope = page.locator("#scope")
        scope.click()
        check(scope.get_attribute("aria-pressed") == "true", "望远镜未启用")
        page.mouse.move(550, 430)
        page.mouse.down()
        page.mouse.move(550, 335, steps=3)
        page.mouse.up()
        check(
            abs(page.evaluate("JSON.parse(__tidal.metrics_json()).pitch") + 0.08)
            < 0.005,
            "拖动灵敏度不符",
        )
        capture(page, "flock")
        page.evaluate("() => {__tidal.set_camera(-2,-5);__tidal.set_look(0,-0.26)}")
        capture(page, "close")
        for x, z, pitch, label in [
            (1.4, -6, -0.28, "foraging"),
            (7.2, -6.5, -0.24, "alert"),
        ]:
            page.evaluate(
                "([x,z,p])=>{__tidal.set_camera(x,z);__tidal.set_look(0,p)}",
                [x, z, pitch],
            )
            capture(page, label)
        scope.click()
        check(scope.get_attribute("aria-pressed") == "false", "望远镜未退出")
        check(not errors, str(errors[:4]))
        browser.close()
        print("PASS")


if __name__ == "__main__":
    handler = partial(SimpleHTTPRequestHandler, directory=str(root))
    with ThreadingHTTPServer(("127.0.0.1", 0), handler) as server:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        try:
            run(f"http://127.0.0.1:{server.server_port}/web/")
        finally:
            server.shutdown()
