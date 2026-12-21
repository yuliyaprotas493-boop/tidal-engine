from playwright.sync_api import sync_playwright
import pathlib, sys

out = pathlib.Path(sys.argv[1])
out.mkdir(exist_ok=True)
with sync_playwright() as p:
    b = p.chromium.launch(
        executable_path="/usr/bin/chromium",
        args=["--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
    )
    t = b.new_page(viewport=dict(width=760, height=540))
    err = []
    t.on("pageerror", lambda e: err.append(str(e)))
    t.on("console", lambda m: err.append(m.text[:300]) if m.type == "error" else None)
    t.goto(sys.argv[2])
    for i in range(9):
        if i:
            t.select_option("#species", str(i))
        t.wait_for_function("()=>document.body.dataset.ready", timeout=15000)
        if not i:
            t.click("#play")
        for a in ["FlightBeat", "FlightBank", "FlightGlide"]:
            t.select_option("#action", a)
            t.locator("#phase").fill("335")
            t.wait_for_timeout(210)
            t.screenshot(path=out / f"{i}-{a}.png")
        print(i, t.inner_text("#tag"), err[:1], flush=True)
    assert not err
