"""Chromium/Playwright check, no private data. Input: public experience/ URL.
Run: python check_sea.py http://127.0.0.1:8000/experience/
"""
import shutil
import sys

from playwright.sync_api import sync_playwright

url = sys.argv[1].rstrip("/") + "/web/"
with sync_playwright() as p:
    browser = p.chromium.launch(executable_path=shutil.which("chromium"),
        args=["--use-angle=swiftshader", "--enable-unsafe-swiftshader"])
    for missing in (False, True):
        page = browser.new_page(viewport={"width": 760, "height": 460})
        page.set_default_timeout(90000)
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        if missing:
            page.route("**/passage-sea.js", lambda route: route.abort())
        page.goto(url)
        page.wait_for_selector("#flockHud[data-offset]")
        page.click("#flockPause")
        result = page.evaluate("""async()=>{
          const {makeWorld}=await import('./passage-world.js'), {solar}=await import('./passage.mjs');
          const canvas=document.createElement('canvas'), w=await makeWorld(canvas,false);
          const p={lat:56.3,lon:19.3,cameraHeight:650,side:0,range:1,bank:0,escort:false};
          const samples=[];
          for(const [hour,yaw] of [[15.8,-.24],[15.8,0],[15.8,.24],[22.8,0]]){
            p.ms=Date.UTC(2014,8,30)+hour*3600000;p.sun=solar(p.ms,p.lat,p.lon);p.yaw=p.sun.az+yaw;
            w.render(p,0,0,-.15,1/60);
            const gl=canvas.getContext('webgl2'),W=canvas.width,H=canvas.height;
            const rows=Math.floor(.17*H),bytes=new Uint8Array(W*rows*4);
            gl.readPixels(0,Math.floor(.18*H),W,rows,gl.RGBA,gl.UNSIGNED_BYTE,bytes);
            const col=new Float64Array(W);
            for(let y=0;y<rows;y++)for(let x=0;x<W;x++){
              const i=4*(y*W+x);col[x]+=(bytes[i]+bytes[i+1]+bytes[i+2])/(3*rows);
            }
            let max=-1,pos=0;
            for(let i=5;i<W-5;i++){
              let avg=0;for(let x=i-5;x<=i+5;x++)avg+=col[x]/11;
              if(avg>max){max=avg;pos=i}
            }
            samples.push([pos/W,max-col.sort()[W>>1]]);
          }
          const label=w.coverAt(p);w.dispose();return {label,samples};
        }""")
        assert not errors and result["label"] == "地表未知", (errors, result)
        if not missing:
            left, middle, right, midnight = result["samples"]
            assert left[0] > middle[0] + .1 and right[0] < middle[0] - .1, result
            assert middle[1] > 20 and midnight[1] < middle[1] * .55, result
        page.close()
    browser.close()
print("实际三维：海域上下文可缺失；未知来源未改；太阳光路随观察方向移动，夜间不发光。")

