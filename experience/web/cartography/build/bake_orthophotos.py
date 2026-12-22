"""Resample a published rectangular teaching area to geographic north-up, from real
Web Mercator pixels. Partial tiles or failed downloads are not silently replaced with black."""
from pathlib import Path
import math,numpy as np,json,hashlib
from PIL import Image
from scipy.ndimage import map_coordinates
from concurrent.futures import ThreadPoolExecutor
here=Path(__file__).parent;src=here/'sources';dest=here.parent/'topo';z=14;W=256*2**z
mercx=lambda lon:(lon+180)/360*W
mercy=lambda lat:(1-np.arcsinh(np.tan(np.radians(lat)))/np.pi)*.5*W
areas={'koeru':[25.961,58.978,26.026,59.022],'riisa':[24.952,58.478,25.000,58.505]}
records=[]
for name,(w,s,e,n) in areas.items():
 x0=int(mercx(w)//256);x1=int(mercx(e)//256);y0=int(mercy(n)//256);y1=int(mercy(s)//256);dx=mercx(e)-mercx(w);dy=mercy(s)-mercy(n)
 nx,ny=round(dx),round(dy)
 tiles={};missing=[]
 for j in range(y0,y1+1):
  for i in range(x0,x1+1):
   p=src/f'z14-{j}-{i}.jpg'
   if not p.exists():missing.append(p.name);continue
   im=Image.open(p).convert('RGB');assert im.size==(256,256);tiles[j,i]=np.array(im)
 if missing:print(name,'blocked',missing[:4]);continue
 
 block=np.vstack([np.hstack([tiles[j,i] for i in range(x0,x1+1)]) for j in range(y0,y1+1)])
 xs=mercx(w+(np.arange(nx)+.5)*(e-w)/nx)-x0*256-.5;ys=mercy(n-(np.arange(ny)+.5)*(n-s)/ny)-y0*256-.5
 coords=np.meshgrid(ys,xs,indexing='ij');out=np.stack([map_coordinates(block[:,:,i],coords,order=1,mode='nearest') for i in range(3)],axis=-1)
 p=dest/f'{name}.webp';Image.fromarray(out).save(p,method=6,quality=72)
 records.append({'id':name,'bbox':[w,s,e,n],'pixels':[nx,ny],'nativeGroundSamplingMetres':40075016.686/W*math.cos(math.radians((n+s)*.5)),'bytes':p.stat().st_size,'sha256':hashlib.sha256(p.read_bytes()).hexdigest(),'captureDate':None})
print(json.dumps(records,ensure_ascii=False))
