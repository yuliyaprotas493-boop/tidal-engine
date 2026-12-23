"""Optional centre of the public Tatra crossing; no route or user inputs.
Use the same public Terrarium source as build_tatra.py, two levels closer.
Encode integer metres in two planes (high 4-bit shift and low nibble).
"""
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from urllib.request import urlopen
import sys, gzip, json, hashlib
import numpy as np
from scipy.ndimage import map_coordinates
from PIL import Image

if len(sys.argv) not in (2,3):
    raise SystemExit('Usage: bake_tatra_detail.py CACHE_DIR [REVIEWED_COP30_N49E020.tif] (see TATRA-LAKE.md)')
cache=Path(sys.argv[1])/'tatra12'
cache.mkdir(parents=True,exist_ok=True)
w,s,e,n=19.88,49.085,20.34,49.355
W,H=1344,1200
def tile(pair):
    i,j=pair
    p=cache/f'{i}-{j}.png'
    if not p.exists():
        url=f'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/12/{i}/{j}.png'
        with urlopen(url,timeout=28) as r:
            data=r.read()
        if not data.startswith(b'\x89PNG'):raise ValueError((pair,data[:96]))
        p.write_bytes(data)
    with Image.open(p) as img:
        assert img.size==(256,256)
        a=np.asarray(img.convert('RGB'),dtype='f')
    return a[:,:,0]*256+a[:,:,1]+a[:,:,2]/256-32768

# Both shader UV and ground sampling are south to north.
x=(w+(np.arange(W)+.5)/W*(e-w)+180)/360*4096
y=(1-np.arcsinh(np.tan(np.radians(s+(np.arange(H)+.5)/H*(n-s))))/np.pi)*2048
x0,x1=int(x.min()-1/256),int(x.max()+1/256)
y0,y1=int(y.min()-1/256),int(y.max()+1/256)
keys=[(i,j) for j in range(y0,y1+1) for i in range(x0,x1+1)]
print('public Tatra tiles',len(keys),flush=True)
with ThreadPoolExecutor(4) as pool:
    raw=list(pool.map(tile,keys))
cols=x1-x0+1
dem=np.block([raw[i:i+cols] for i in range(0,len(raw),cols)])
uv=np.meshgrid((y-y0)*256-.5,(x-x0)*256-.5,indexing='ij')
z=np.rint(map_coordinates(dem,uv,order=1)).astype('i')
assert z.min()>0 and 2400<z.max()<2850
def at(lon,lat):
    return int(z[int((lat-s)/(n-s)*H),int((lon-w)/(e-w)*W)])
assert abs(at(20.07,49.197)-1395)<25 and at(20.088,49.1795)>2280
from tatra_lake_basin import corrected,SRC_SHA,SRC_URL
lake_src=Path(sys.argv[2]) if len(sys.argv)==3 else cache/'glo30-N49E020.tif'
if len(sys.argv)==2 and not lake_src.is_file():
    # Fixed public build-time source, never based on an observer's position.
    # Do not publish a partial or unexpected upstream edition.
    with urlopen(SRC_URL,timeout=90) as stream:
        data=stream.read(42876433)
    if len(data)!=42876432 or hashlib.sha256(data).hexdigest()!=SRC_SHA:
        raise ValueError('Unexpected GLO-30 edition; see TATRA-LAKE.md')
    import tempfile
    with tempfile.NamedTemporaryFile(dir=cache,delete=False) as fh:
        fh.write(data)
    Path(fh.name).replace(lake_src)
z,stats=corrected(z,lake_src,Path(__file__).resolve().parent.parent/'tatra-cover-2021.bin.gz')
print('Czarny Staw public teaching surface:',stats)
high=(z>>4).astype('uint8')
high[:,1:]=np.diff(high,axis=1)
packed=gzip.compress(high.tobytes()+(z&15).astype('uint8').tobytes(),mtime=0)
dst=Path(__file__).resolve().parent.parent/'tatra-ground.bin.gz'
dst.write_bytes(packed)
print('Tatra range:',z.min(),z.max(),len(packed),'bytes',hashlib.sha256(packed).hexdigest())
