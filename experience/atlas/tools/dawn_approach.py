"""Public demo only. Run: python tools/dawn_approach.py http://localhost:8000/experience/atlas/web/
The test advances 150 ms per displayed RAF tick, not wall time. Every sample uses a successful
production WebGPU draw, with no simulated geolocation or forged arrival. Pass --observe to
print the same evidence for an old build without requiring the new behavior.
"""
import json
import os
import shutil
import sys
from playwright.sync_api import sync_playwright

with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=os.getenv("CHROME") or shutil.which("chromium"),
        args=["--enable-unsafe-webgpu", "--enable-unsafe-swiftshader", "--use-angle=swiftshader"])
    page = browser.new_page(viewport={"width":960,"height":540},device_scale_factor=.10)
    errors = []
    page.on("pageerror",lambda e:errors.append(str(e)))
    page.add_init_script("""const raf=requestAnimationFrame.bind(window);let last=-1,clock=0;
      window.requestAnimationFrame=f=>raf(t=>{if(t!==last){clock+=150;last=t}f(clock)})""")
    page.goto(sys.argv[1].rstrip("/")+"/?q=low")
    page.wait_for_selector('#view[data-ready="1"]')
    page.evaluate("""async()=>{const {Atlas}=await import('./tidal_atlas.js'), old=Atlas.prototype.draw;
      window.samples=[];Atlas.prototype.draw=function(...a){const ok=old.apply(this,a);
      if(ok)queueMicrotask(()=>{const get=k=>document.getElementById(k);
       samples.push([a[0],a[1],a[2],a[6],get('flockCanvas').dataset.ready,
         document.querySelector('.chapBtn[aria-current]')?.id,get('hudText').textContent]);});
       return ok}}""")
    for entry in ([6] if "--direct" in sys.argv else (6,5,3)):
        page.click("#routes")
        page.evaluate("samples.length=0")
        page.click("#chap"+str(entry))
        for _ in range(120):  # Software WebGPU on a busy host may take >5 minutes for 900 frames.
            if page.locator("#arrivalPanel").is_visible():
                break
            page.wait_for_timeout(5000)
            if _%6==5:
                print("waiting:",entry,page.locator("#hudText").text_content(),file=sys.stderr,flush=True)
        assert page.locator("#arrivalPanel").is_visible(), (entry,page.locator("#hudText").text_content(),errors)
        rows=page.evaluate("samples.filter(s=>s[5]==='chap6'||s[5]==='chap5'||s[5]==='chap3')")
        phase=[r for r in rows if r[5]==("chap3" if entry==3 else "chap6")]
        assert phase and not errors, errors
        first,last=phase[0],phase[-1]
        result=dict(entry=entry,successful_draws=len(rows),terminal_chapter_draws=len(phase),
                    first_height=first[2],last_height=last[2],start_clock=first[3],end_clock=last[3],
                    max_up_step=max([b[2]-a[2] for a,b in zip(phase,phase[1:])] or [0]),
                    end_xz=last[:2],species=last[4],hud=first[6],
                    summary=page.inner_text("#arrivalSummary"),note=page.inner_text("#arrivalChapter"))
        print(json.dumps(result,ensure_ascii=False),flush=True)
        if "--observe" not in sys.argv:
            assert not any(" 100% ·" in r[6] and r[:2]!=[3900,-5200] for r in rows),result
            assert result["end_xz"]==[3900,-5200] and result["species"]=="white-fronted-goose",result
            if entry==3:
                assert abs(last[2]-900)<1 and last[3]==18.75,result
            else:
                assert first[2]-last[2]>70 and abs(last[2]-160)<1 and last[3]==6.5,result
                assert result["max_up_step"]<.01 and "未模拟触地" in result["note"],result
                assert ("本次已飞" in first[6])==(entry==6),result
                assert ("本次未飞完整夜航段" in result["summary"])==(entry==6),result
        page.click("#arrivalClose")
    browser.close()
