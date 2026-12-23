"""Build from the official, fixed 2021 10 m ESA WorldCover N48E018 source; never from a flight."""
import gzip,hashlib,sys,json
from pathlib import Path
from osgeo import gdal
import numpy as np
src=Path(sys.argv[1]);out=Path(sys.argv[2]);want='505f9390aa5a21ea47aa5cfa101fe0578407535355628fa8ce05c959d87191e7'
with src.open('rb') as f:assert hashlib.file_digest(f,'sha256').hexdigest()==want
d=gdal.Open(str(src));t=d.GetGeoTransform();assert d.GetSpatialRef().GetAuthorityCode(None)=='4326' and np.allclose(t,[18,1/12000,0,51,0,-1/12000]);w,s,e,n=19.88,49.085,20.34,49.355;W,H=1344,1200
x,y=round((w-18)*12000),round((51-n)*12000);nx,ny=round((e-w)*12000),round((n-s)*12000);a=d.ReadAsArray(x,y,nx,ny)
from PIL import Image
def weight(z):
 b=Image.fromarray(np.uint8(z)*255).resize((W,H),Image.Resampling.BOX)
 return np.rint(np.asarray(b)/17).astype(np.uint16)[::-1] # south-first for WebGL texture
v=(weight((a==30)|(a==90))<<12)|(weight(a==80)<<8)|(weight(a==60)<<4)|weight(a==70)
f=out/'tatra-cover-2021.bin.gz';f.write_bytes(gzip.compress(v.astype('<u2').tobytes(),compresslevel=9,mtime=0));print('size',f.stat().st_size,'sha256(raw)',hashlib.sha256(v.astype('<u2').tobytes()).hexdigest())
print('classes',dict(zip(*[q.tolist() for q in np.unique(a,return_counts=True)])))
for key,lat,lon in [('lake',49.197,20.07),('other lake',49.207,20.039),('test open',49.2420,19.9984)]:
 print(key,a[int((n-lat)*12000),int((lon-w)*12000)])
from scipy.ndimage import distance_transform_edt
dist=distance_transform_edt(a==30);ys,xs=np.where(dist>12);idx=np.argmin((n-(ys+.5)/12000-49.24)**2+(w+(xs+.5)/12000-19.97)**2);print('positive meadow',n-(ys[idx]+.5)/12000,w+(xs[idx]+.5)/12000)
