"""Live renderer acceptance on two public teaching fixtures. No private flights or generated pictures.
Serve the repository, install playwright + pillow, then run:
  python experience/web/check_chase_camera.py http://localhost:8000/experience/web/ --out evidence
Use --software to test logic on SwiftShader. This is not a frame-rate benchmark.
"""
import argparse, base64, io, json, math, os
from pathlib import Path
from PIL import Image, ImageChops
from playwright.sync_api import sync_playwright
parser=argparse.ArgumentParser(description=__doc__)
parser.add_argument('url');parser.add_argument('--out',type=Path,required=True);parser.add_argument('--software',action='store_true')
parser.add_argument('--expect-trunks',action='store_true',help='Only after the public living-tree solid module is installed')
if __name__=='__main__':
 a=parser.parse_args();a.out.mkdir(parents=True,exist_ok=True)
 with sync_playwright() as pw:
  args=['--disable-dev-shm-usage']+(['--use-angle=swiftshader','--enable-unsafe-swiftshader'] if a.software else [])
  browser=pw.chromium.launch(executable_path=os.environ.get('CHROMIUM') or None,args=args)
  page=browser.new_page(viewport={'width':650,'height':390});page.set_default_timeout(60000)
  errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
  page.route('**/chase-receipt.htm',lambda r:r.fulfill(content_type='text/html',body='<style>*{margin:0}</style><script type="importmap">{"imports":{"three":"../flight-studio/lib/three.module.min.js"}}</script>'))
  # Test-only observation, without touching the rendering path or runtime files.
  def count_bones(route):
   res=route.fetch();s=res.text();marker='a.spatial.visible=k>0;if(!k)return 0'
   assert s.count(marker)==1,'rig observer needs updating'
   route.fulfill(response=res,body=s.replace(marker,marker+';layer.canvas.dataset.chaseReceiptBones=String(a.mesh.skeleton.bones.length)'))
  page.route('**/wingmates.js',count_bones)
  page.goto(a.url.rstrip('/')+'/chase-receipt.htm')
  page.evaluate("""async()=>{const {makeWorld}=await import('./passage-world.js'),{solar}=await import('./passage.mjs');
  const c=document.body.appendChild(document.createElement('canvas')),w=await makeWorld(c,false,true);window.canvas=c;
  window.draw=(p0,show,look=0)=>{const [lat,lon,altitude,yaw]=p0,ms=Date.UTC(2014,8,30,11),
   p={lat,lon,ms,altitude,yaw,manual:true,speed:0,cameraHeight:altitude,side:0,range:1,bank:0,escort:true,sun:solar(ms,lat,lon),displayMode:'sharp',inspectFrame:true},
   q={id:0,heading:yaw,east:-.86,up:.34,north:-2.3,bank:0,speed:14};
   if(show!==null)p.wildFlock={slots:Array.from({length:7},(_,i)=>i===0&&show?q:{...q,id:i,east:2000+i,north:50})};
   w.render(p,0,look,0,1/60);const v=p.renderEye;return {lat:p.lat,lon:p.lon,altitude:p.altitude,clearance:p.clearance,
   range:v.range,clipped:v.clipped,occluded:v.occluded,valid:v.valid,eye:{...v.eye},nx:q.screenX,ny:q.screenY,bones:Number(c.dataset.chaseReceiptBones)||null}}}""")
  def draw(point,show=None,look=0,shot=None):
   if not shot:return page.evaluate('a=>draw(...a)',[point,show,look])
   v,img=page.evaluate("a=>[draw(...a),canvas.toDataURL('image/png')]",[point,show,look]);raw=base64.b64decode(img.split(',')[1]);im=Image.open(io.BytesIO(raw)).convert('RGB')
   assert any(lo!=hi for lo,hi in im.getextrema()),'empty framebuffer'
   (a.out/(shot+'.png')).write_bytes(raw);return v,im
  # The tree is a deterministic stand in a public teaching world, not a measured historic tree.
  tree=[59.273206422546195,25.71559880966508,91.98,math.pi]
  high=[tree[0],tree[1],610,math.pi];released=[*tree[:3],0.0]
  results={'high':draw(high),'tree':draw(tree,shot='trunk')[0]};t=results['tree']
  assert t['valid'] and [t['lat'],t['lon']]==tree[:2]
  if a.expect_trunks:assert t['clipped'] and .4<t['range']<3
  results['trunkCollisionRequired']=a.expect_trunks
  assert not results['high']['clipped'] and 4.5<results['high']['range']<4.8
  roof=[58.96403581605112,26.03015744219934,106.65148646463854,-math.pi/2]
  draw(roof);page.wait_for_function("canvas.dataset.village==='ready'&&canvas.dataset.survey==='ready'")
  r,_=draw(roof,shot='koeru-wall');assert r['valid'] and r['clipped'] and .25<r['range']<4.4;results['surveyedWall']=r
  # Release the cramped shot without moving the player or inventing tree geometry.
  released=[*roof[:3],math.pi/2]
  recover=[]
  for i in range(6):
   page.wait_for_timeout(95);recover.append(draw(released)['range'])
  assert recover[-1]>4.4 and all(a<=b+.001 for a,b in zip(recover,recover[1:]));results['recoveryM']=recover
  draw(tree,True);page.wait_for_function("performance.getEntriesByType('resource').some(r=>r.name.includes('wingmate.idx'))")
  for label,look in [('front',0),('look',.15)]:
   # First warm the real rig (not the low-detail far silhouette), then hold all clocks fixed.
   page.wait_for_function("p=>draw(p,true).bones===62",arg=tree)
   q,on=draw(tree,True,look,label);_,off=draw(tree,False,look,label+'-object-hidden')
   assert q['bones']==62
   x,y=(.5+.5*q['nx'])*on.width,(.5-.5*q['ny'])*on.height
   deltas=ImageChops.difference(on,off);pixels=[]
   for j in range(max(0,int(y)-28),min(on.height,int(y)+29)):
    for i in range(max(0,int(x)-28),min(on.width,int(x)+29)):
     if max(deltas.getpixel((i,j)))>24:pixels.append(math.hypot(x-i,y-j))
   assert len(pixels)>5 and min(pixels)<9,'reticle did not land on the rendered close bird'
   results[label]={'pixel':[x,y],'pixelDistanceToBird':min(pixels),'changedPixelsIn57pxBox':len(pixels),'rigBones':q['bones']}
  results['errors']=errors;results['glError']=page.evaluate("canvas.getContext('webgl2').getError()")
  assert not errors and results['glError']==0
  (a.out/'receipt.json').write_text(json.dumps(results,indent=2));print(json.dumps(results,indent=2));browser.close()
