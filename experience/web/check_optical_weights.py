"""Check the actual public game upload against every cell of the shipped map.
Usage: python check_optical_weights.py http://localhost:8000/experience/web/ [--chromium PATH] [--swiftshader]
Reports requested WebGL formats/backing sizes, not physical VRAM or hardware performance.
"""
import argparse
import json
from playwright.sync_api import sync_playwright

HOOK = """const glp=WebGL2RenderingContext.prototype,store=glp.texStorage2D,upload=glp.texSubImage2D;
const textures=new WeakMap; window.maps=new Map;
glp.texStorage2D=function(t,n,f,w,h){
 if(t===this.TEXTURE_2D&&w===3600&&h===3000){
   const item={n:Math.trunc(n),f,w,h,count:0};textures.set(this.getParameter(this.TEXTURE_BINDING_2D),item);maps.set(f,item);}
 return store.apply(this,arguments);};
glp.texSubImage2D=function(...args){
 const m=textures.get(this.getParameter(this.TEXTURE_BINDING_2D)),view=args.find(ArrayBuffer.isView);
 if(m&&args[1]===0&&view){m.view=view;m.count++;}
 return upload.apply(this,args);};"""

CHECK = """async()=>{const {applySea}=await import('./passage-sea.js'),im=new Image;
 im.src='./land.png';await im.decode();const w=im.width,h=im.height,n=w*h,c=document.createElement('canvas');
 c.width=w;c.height=h;const ctx=c.getContext('2d');ctx.drawImage(im,0,0);
 const rgba=ctx.getImageData(0,0,w,h).data,raw=new Uint8Array(n),sea=new Uint8Array(n);
 for(let i=0;i<n;i++)raw[i]=rgba[i*4];applySea(raw,sea,sea,1,w,h);
 const gl=passageCanvas.getContext('webgl2'),packed=maps.get(gl.RGBA4),wet=maps.get(gl.R8);
 if(!packed||!wet||maps.size!==2)throw Error('wrong regional texture formats');
 const a=packed.view,b=wet.view;if(!(a instanceof Uint16Array)||a.length!==n||!(b instanceof Uint8Array)||b.length!==n)throw Error('wrong level-zero upload');
 let bad=0;for(let i=0;i<n;i++){const k=raw[i],s=sea[i]!==0;
  if(a[i]!== (k===10?0xf000:k===80||s?0x0f00:k===50?0x00f0:k===40?0x000f:0)||
    b[i]!== (s?48:k===90?255:k===0?0:64))bad++;}
 let cells=0;for(let x=w,y=h;;x=Math.max(1,x>>1),y=Math.max(1,y>>1)){cells+=x*y;if(x===1&&y===1)break}
 return {cellsChecked:n,mismatches:bad,formats:[packed.f,wet.f],levels:[packed.n,wet.n],
  requestedBytes:cells*3,previousBytes:cells*5,cpuWeightBacking:a.buffer.byteLength,glError:gl.getError()};}"""

if __name__ == "__main__":
    ap=argparse.ArgumentParser();ap.add_argument('url');ap.add_argument('--chromium');ap.add_argument('--swiftshader',action='store_true');args=ap.parse_args()
    with sync_playwright() as pw:
        flags=['--use-angle=swiftshader','--enable-unsafe-swiftshader'] if args.swiftshader else []
        browser=pw.chromium.launch(executable_path=args.chromium,args=flags)
        page=browser.new_page(viewport={'width':640,'height':360});errors=[]
        page.on('pageerror',lambda e:errors.append(str(e)));page.add_init_script(HOOK)
        page.goto(args.url.rstrip('/')+'/?habitat=riisa',wait_until='domcontentloaded')
        page.wait_for_function("window.passageCanvas?.dataset.groundSurvey==='riisa-dtm5' && maps.size===2",timeout=90000)
        result=page.evaluate(CHECK)
        assert not errors and result['glError']==0 and result['mismatches']==0 and result['levels']==[12,12],(errors,result)
        print(json.dumps(result));browser.close()
