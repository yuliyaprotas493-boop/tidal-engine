"""Open one generated public --demo --music --terrain=SITE HTML completely offline.
Usage: python check_offline_site_photo.py demo.html koeru [map.png]
CHROMIUM_PATH can select an installed Chromium; no private coordinates/inputs needed.
"""
import argparse
import base64
import os
from pathlib import Path

from playwright.sync_api import sync_playwright


def main():
    args = argparse.ArgumentParser(description=__doc__)
    args.add_argument("html", type=Path)
    args.add_argument("site", choices=("koeru", "riisa"))
    args.add_argument("map_png", type=Path, nargs="?")
    a = args.parse_args()
    net, errors = [], []
    with sync_playwright() as w:
        b = w.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH"),
                               args=["--use-angle=swiftshader", "--enable-unsafe-swiftshader",
                                     "--disable-dev-shm-usage"])
        ctx = b.new_context(offline=True, viewport={"width": 900, "height": 520})
        p = ctx.new_page()
        p.on("pageerror", lambda e: errors.append(str(e)))
        p.on("request", lambda r: net.append(r.url) if r.url.startswith(("https:", "http:")) else None)
        url = a.html.resolve().as_uri() + ("?habitat=riisa&sky=shower" if a.site=="riisa" else "")
        p.goto(url, wait_until="domcontentloaded", timeout=85000)
        p.wait_for_function("site=>!passageCanvas.hidden && passageCanvas.dataset.sample && "
                            "passageCanvas.dataset.groundSurvey===site+'-dtm5'", arg=a.site, timeout=85000)
        if a.site=="koeru":
            p.wait_for_function("passageCanvas.dataset.fieldOptics==='koeru-photo-study'")
        p.locator("#passageCanvas").focus()
        p.keyboard.press("m")
        p.wait_for_function("!!insetPlot.dataset.chartMode")
        chart=p.locator("#insetPlot")
        chart.focus()
        p.keyboard.press("Home")
        for _ in range(10):
            p.keyboard.press("=")
        p.wait_for_function("insetPlot.dataset.featureScale==='orthophoto'&&Number(insetPlot.dataset.metersPerCssPixel)<=5")
        result=chart.evaluate("e=>({...e.dataset})")
        assert float(result["metersPerCssPixel"])<=5, result
        assert not net and not errors, (net, errors)
        assert p.evaluate("passageCanvas.getContext('webgl2').getError()")==0
        if a.map_png:
            a.map_png.write_bytes(base64.b64decode(chart.evaluate("e=>e.toDataURL().split(',')[1]")))
        print(a.site, result["metersPerCssPixel"], result["mapSource"], "no network/JS/GL errors")
        b.close()


if __name__ == "__main__":
    main()
