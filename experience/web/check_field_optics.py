"""Exercise ordinary public web entry; no private tracks. Do not use software-GPU time as hardware FPS. Usage: python check_field_optics.py BASE_URL; CHROMIUM can point to local Chromium."""
import os,shutil,sys
from urllib.parse import urljoin,urlsplit
from playwright.sync_api import sync_playwright
base=sys.argv[1].rstrip('/')+'/'
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path=os.environ.get('CHROMIUM') or shutil.which('chromium'),args=['--disable-dev-shm-usage','--use-angle=swiftshader','--enable-unsafe-swiftshader'])
 for mode,where in [('public',''),('offline-photo',''),('outside','?journey=1&habitat=riisa&sky=clear')]:
  p=b.new_page(viewport={'width':900,'height':506});errs=[];gets=[];foreign=[]
  p.on('pageerror',lambda e:errs.append(str(e)))
  def req(r):
   if urlsplit(r.url).netloc and urlsplit(r.url).netloc!=urlsplit(base).netloc:foreign.append(r.url)
   if r.url.endswith('/cartography/topo/koeru.webp'):gets.append(r.url)
  p.on('request',req)
  if mode=='offline-photo':p.route('**/cartography/topo/koeru.webp',lambda r:r.fulfill(status=503,body=''))
  p.add_init_script("""const p=WebGL2RenderingContext.prototype,l=p.linkProgram;window.maxUsed=0;
   p.linkProgram=function(program){l.call(this,program);if(this.getProgramParameter(program,this.LINK_STATUS)){
    let n=this.getProgramParameter(program,this.ACTIVE_UNIFORMS),sum=0;
    for(let i=0;i<n;++i){const a=this.getActiveUniform(program,i);if([this.SAMPLER_2D,this.SAMPLER_CUBE,this.SAMPLER_2D_ARRAY,this.SAMPLER_3D].includes(a.type))sum+=a.size}
    maxUsed=Math.max(maxUsed,sum)}}""")
  p.goto(base+where,wait_until='domcontentloaded',timeout=90000)
  p.wait_for_function("()=>passageCanvas.dataset.groundSurvey?.endsWith('dtm5')&&!passageCanvas.hidden",timeout=90000)
  if mode=='public':p.wait_for_function("()=>passageCanvas.dataset.fieldOptics==='koeru-photo-study'",timeout=90000)
  else:p.wait_for_timeout(2000);assert not p.evaluate('passageCanvas.dataset.fieldOptics')
  r=p.evaluate("()=>{const c=passageCanvas,g=c.getContext('webgl2');return[c.width,c.height,g.getError(),maxUsed,g.getParameter(g.MAX_TEXTURE_IMAGE_UNITS),c.dataset.groundSurvey]}")
  assert r[0]>0 and r[1]>0 and r[2]==0 and 0<r[3]<=16 and not foreign and not errs,(mode,r,foreign,errs)
  assert len(gets)==(0 if mode=='outside' else 1),(mode,gets)
  print(mode,*r,'public source requests:',len(gets),flush=True);p.close()
 b.close()
