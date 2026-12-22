"""固定机位、分辨率和时间步长，读回一个像素等待渲染完成。"""
import sys, shutil, statistics
from playwright.sync_api import sync_playwright

with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=shutil.which('chromium'),args=[
        '--use-angle=swiftshader','--enable-unsafe-swiftshader'])
    page=browser.new_page(viewport={'width':640,'height':400})
    errors=[]
    page.on('console',lambda m:errors.append(m.text) if m.type=='error' else None)
    page.goto(sys.argv[1].rstrip('/')+'/web/?journey=1')
    data=page.evaluate("""async escort=>{
      const {makeWorld}=await import('./passage-world.js')
      const {teachingRoute,solar}=await import('./passage.mjs')
      const canvas=document.getElementById('passageCanvas')
      const {render}=await makeWorld(canvas)
      const gl=canvas.getContext('webgl2'),pixel=new Uint8Array(4)
      const pts=teachingRoute(), times=[]
      for(let i=-3;i<12;i++){
        const p=pts[Math.max(0,i)],ms=+p.time
        const pose={...p,escort,ms,sun:solar(ms,p.lat,p.lon),side:0,range:1,bank:0,yaw:3.6,cameraHeight:p.height}
        const t=performance.now()
        render(pose,1/60,0,-.18,1/60)
        gl.readPixels(320,200,1,1,gl.RGBA,gl.UNSIGNED_BYTE,pixel)
        if(i>=0)times.push(performance.now()-t)
      }
      return [canvas.width,canvas.height,times,gl.getError()]
    }""","--escort" in sys.argv)
    w,h,times,err=data
    assert not errors and not err and (w,h)==(640,400),(errors,err,w,h)
    print(w,h,'帧耗时中位数（毫秒）',round(statistics.median(times),1),'平均',round(statistics.mean(times),1))
