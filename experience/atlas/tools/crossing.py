"""用相同的相机参数分别从两个相邻窗口绘制并比较，再做跨区往返。"""

import sys, tempfile, json, io
from pathlib import Path
from PIL import Image
from playwright.sync_api import sync_playwright
import shutil

out = Path(tempfile.mkdtemp(prefix="cross-", dir=Path.cwd()))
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
    t = b.new_page(viewport=dict(width=960, height=600))
    errors = []
    t.on("pageerror", lambda e: errors.append(str(e)))
    t.on(
        "console",
        lambda m: (
            errors.append(m.text[:250])
            if m.type == "error" or "Invalid " in m.text
            else None
        ),
    )
    t.goto(sys.argv[1])
    t.wait_for_selector("canvas[data-ready]")
    t.evaluate("""async ()=>{
   const {open_atlas}=await import('./tidal_atlas.js');
   const {WindowGrid}=await import('./stream.js');
   const meta=await (await fetch('./source.json')).json();
   const test=document.createElement('canvas');
   test.width=960;test.height=600;
   document.body.replaceChildren(test);
   const engine=await open_atlas(test,true);
   const grid=new WindowGrid(engine,meta);
   window.probe=async ([x,z,cx,cz])=>{
    const step=grid.step;
    for(let i=0;!grid.update(cx*step,cz*step);i++){
     if(i>2000)throw Error('瓦片超时');
     await new Promise(r=>setTimeout(r,10));
    }
    const origin=grid.center;
    const ok=engine.draw(x-origin.x*step,z-origin.z*step,1420,0,-.35,0,12,origin.x,origin.z);
    if(!ok)throw Error('未绘制');
    return [origin.x,origin.z,grid.uploads,grid.peak,grid.slots.size];
   };
 }""")

    def frame(name, x, z, cx, cz):
        state = t.evaluate("args=>probe(args)", [x, z, cx, cz])
        print(name, state, flush=True)
        if state[:2] != [cx, cz] or state[4] != 16 or state[3] > 7372800:
            raise RuntimeError(state)
        t.wait_for_timeout(350)
        raw = t.screenshot(path=out / (name + ".png"))
        im = Image.open(io.BytesIO(raw)).convert("L")
        if max(im.getextrema()) - min(im.getextrema()) < 40:
            raise RuntimeError("画面异常")
        return im.tobytes()

    def delta(a, b):
        return sum(abs(x - y) for x, y in zip(a, b)) / len(a)

    start = frame("base", 0, -5800, 0, 0)
    adjacent = frame("north", 0, -5800, 0, -1)
    for j in range(1, 10):
        z = -5800 - j * 2400
        frame("pass%d" % j, 0, z, 0, max(-2, round(z / 11407.827)))
    for j in range(8, 0, -1):
        z = -5800 - j * 2400
        frame("back%d" % j, 0, z, 0, max(-2, round(z / 11407.827)))
    end = frame("return", 0, -5800, 0, 0)
    print("MAE", delta(start, adjacent), delta(start, end))
    if delta(start, adjacent) > 1 or delta(start, end) > 0.01 or errors:
        raise RuntimeError(errors[:2])
    print("PASS")
    b.close()
