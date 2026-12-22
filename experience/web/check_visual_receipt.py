"""Opt-in real-browser receipt for the public teaching flight (never opens a local track).
 Local: python check_visual_receipt.py http://127.0.0.1:8000/experience/web/ --out /tmp/receipt --revision <git SHA>
 Existing frame, no GPU: python check_visual_receipt.py --inspect screenshot.png
 Playwright/Pillow; set CHROMIUM or use your actual browser via the executable path.
 Source pixels and compositor are recorded separately: ready flags and an all-black read
 are not picture evidence. These are sanity gates, not aesthetic or 720p30 certification.
"""
import argparse,base64,hashlib,io,json,os,shutil
from pathlib import Path
from PIL import Image,ImageChops,ImageStat
def pixels(img):
 rgb=img.convert('RGB');w,h=rgb.size
 roi=rgb.crop((w//10,h//4,9*w//10,3*h//4))
 small=roi.resize((64,32),Image.Resampling.BOX)
 span=[hi-lo for lo,hi in roi.getextrema()]
 return {'width':w,'height':h,'rgb_span':span,'central_luma_std':round(ImageStat.Stat(small.convert('L')).stddev[0],2),
  'status':'empty-or-uniform' if max(span)==0 else 'low-contrast-review' if ImageStat.Stat(small.convert('L')).stddev[0]<2 else 'visible-variation'}
def main():
 p=argparse.ArgumentParser(description=__doc__);p.add_argument('url',nargs='?');p.add_argument('--inspect',type=Path);p.add_argument('--out',type=Path);p.add_argument('--revision');p.add_argument('--software',action='store_true');p.add_argument('--width',type=int,default=950);p.add_argument('--height',type=int,default=565)
 a=p.parse_args()
 if a.inspect:
  q=pixels(Image.open(a.inspect));print(json.dumps(q));return 1 if q['status']=='empty-or-uniform' else 0
 if not(a.url and a.out and a.revision):p.error('provide URL, --out and --revision')
 from playwright.sync_api import sync_playwright
 a.out.mkdir(parents=True,exist_ok=True);errors=[];runs=[];d=a.out
 with sync_playwright() as pw:
  args=['--disable-dev-shm-usage']+(['--use-angle=swiftshader','--enable-unsafe-swiftshader'] if a.software else [])
  b=pw.chromium.launch(executable_path=os.getenv('CHROMIUM') or shutil.which('chromium'),args=args)
  page=b.new_page(viewport={'width':a.width,'height':a.height},device_scale_factor=1,reduced_motion='reduce')
  page.set_default_timeout(60000);page.on('pageerror',lambda e:errors.append(str(e)))
  # Hook RAF *in the test*. Set a flag only on a real canvas draw, then read while
  # its buffer is still valid. Never change preserveDrawingBuffer or product code.
  page.add_init_script("""(()=>{const Q=window.__visualReceipt={armed:false};let drew=false;
  for(const type of [globalThis.WebGL2RenderingContext,globalThis.WebGLRenderingContext]){
   if(!type)continue;for(const key of ['drawArrays','drawElements','drawArraysInstanced','drawElementsInstanced']){
    const fn=type.prototype[key];if(!fn)continue;
    type.prototype[key]=function(...args){const out=fn.apply(this,args);
    if(Q.armed&&this.canvas.id==='passageCanvas')drew=true;return out}
   }}
  const raf=window.requestAnimationFrame.bind(window);
  window.requestAnimationFrame=fn=>raf(t=>{drew=false;fn(t);
   if(!Q.armed||!drew)return;const c=document.getElementById('passageCanvas'),gl=c?.getContext('webgl2');
   if(!gl||gl.isContextLost()||gl.getParameter(gl.FRAMEBUFFER_BINDING)!==null)return;
   const ext=gl.getExtension('WEBGL_debug_renderer_info');
   Q.last={frameMs:t,width:c.width,height:c.height,css:c.getBoundingClientRect().toJSON(),
    renderer:ext?gl.getParameter(ext.UNMASKED_RENDERER_WEBGL):'unreported',state:{...c.dataset},
    utc:document.getElementById('passageTime')?.textContent,inputMs:document.getElementById('passageRange')?.value,
    png:c.toDataURL('image/png')};Q.armed=false})})()""")
  page.goto(a.url,wait_until='domcontentloaded');page.wait_for_function("!!passageCanvas.dataset.flockRole")
  if '模拟' not in page.locator('#passageID').inner_text():raise RuntimeError('public teaching scene required')
  page.click('#flockPause');page.wait_for_function("flockPause.textContent==='继续'")
  for key in ['c','r']:
   page.evaluate('()=>{__visualReceipt.last=null;__visualReceipt.armed=true}');page.keyboard.press(key)
   page.wait_for_function('!!__visualReceipt.last')
   snap=page.evaluate('__visualReceipt.last');data=base64.b64decode(snap.pop('png').split(',',1)[1])
   (d/(key+'-source.png')).write_bytes(data)
   whole=page.screenshot(path=str(d/(key+'-screen.png')))
   status=pixels(Image.open(io.BytesIO(data)))
   css=snap['css'];ref=Image.open(io.BytesIO(data)).convert('RGB').resize((round(css['width']),round(css['height'])),Image.Resampling.BILINEAR)
   visible=Image.open(io.BytesIO(whole)).convert('RGB').crop((round(css['x']),round(css['y']),round(css['right']),round(css['bottom'])))
   # Deliberately omit HUD edges. The remaining reticle can raise this measure.
   w,h=ref.size;area=(w//5,h*3//8,w*4//5,h*5//8)
   delta=ImageStat.Stat(ImageChops.difference(ref.crop(area),visible.crop(area))).mean
   after=page.evaluate('()=>({frame:{...passageCanvas.dataset},ms:passageRange.value})')
   stamps_equal=after['ms']==snap['inputMs'] and all(after['frame'].get(k)==snap['state'].get(k) for k in ['flight','camera','eye','yaw'])
   snap.update(input=key,pixels=status,source_sha256=hashlib.sha256(data).hexdigest(),screen_sha256=hashlib.sha256(whole).hexdigest(),paused_stamp_equal=stamps_equal,mean_central_rgb_difference=[round(x,2) for x in delta]);runs.append(snap)
  b.close()
 receipt={'source':a.url,'revision_label':a.revision,'public_teaching_only':True,'errors':errors,'frames':runs,
  'scope':'Composited frame and independent source from a live input event. Does not establish historical coordinates, aesthetics or hardware FPS.'}
 (d/'receipt.json').write_text(json.dumps(receipt,ensure_ascii=False,indent=2))
 print(json.dumps([{k:s[k] for k in ['input','width','height','pixels','renderer','paused_stamp_equal','mean_central_rgb_difference']} for s in runs],ensure_ascii=False))
 if errors or any(s['pixels']['status']=='empty-or-uniform' or not s['paused_stamp_equal'] or max(s['mean_central_rgb_difference'])>32 for s in runs):return 1
 return 0
if __name__=='__main__':raise SystemExit(main())
