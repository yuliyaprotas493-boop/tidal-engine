"""Modern Koeru, renderer-only conservative crop-root veto.
Provide public WFS e_304_lage_a snapshot; file must match expected raw bytes.
No raw features/IDs are output, no 2014 field or crop-height claim.
"""
import argparse, hashlib, gzip, json
from functools import lru_cache
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw
from scipy.ndimage import minimum_filter

p=argparse.ArgumentParser()
p.add_argument('web',type=Path);p.add_argument('geojson',type=Path);p.add_argument('out',type=Path)
a=p.parse_args()
def sha(b):return hashlib.sha256(b).hexdigest()
raw=a.geojson.read_bytes()
assert sha(raw)=='01588ea09a457f363fa18c248d95f84070041d1de17e8b8e6fdbee479795ac0b'
src=json.loads(raw);assert src['type']=='FeatureCollection' and len(src['features'])==src['totalFeatures']==331
W,S,E,N=25.974,58.946,26.057,59.013
w,h,ss=960,1472,3
sheets={k:Image.new('L',(w*ss,h*ss),0) for k in [10,30]}
def coords(r):return [((p[0]-W)/(E-W)*w*ss,(N-p[1])/(N-S)*h*ss) for p in r]
for f in src['features']:
 q=f['properties'];kind=q['tyyp'];assert q['kood']==304 and q['tyyp_tekst']=={10:'Rohumaa',30:'Muu lage'}[kind]
 g=f['geometry'];assert g['type'] in ('Polygon','MultiPolygon')
 polys=g['coordinates'] if g['type']=='MultiPolygon' else [g['coordinates']]
 for poly in polys:
  d=ImageDraw.Draw(sheets[kind]);d.polygon(coords(poly[0]),fill=1)
  for hole in poly[1:]:d.polygon(coords(hole),fill=0)
opened=np.asarray(sheets[10],bool)|np.asarray(sheets[30],bool)
opened=opened.reshape(h,ss,w,ss).any(axis=(1,3))
landmark=a.web/'estonia-structure.webp'
assert sha(landmark.read_bytes())=='6098b2cd6df7b3e7cf14862544fdae5288e2b92e3a3b9d07bb708114e767be8e'
marks=np.asarray(Image.open(landmark).convert('RGBA'))
lon=W+(E-W)*(np.arange(w)+.5)/w;lat=N-(N-S)*(np.arange(h)+.5)/h
x=np.floor((lon-25.84)/.235*1536).astype(int);y=np.floor((59.05-lat)/.13*1536).astype(int)
v=marks[y[:,None],x[None,:]]
arable=minimum_filter(marks[:,:,1],size=3,mode='constant',cval=0)[y[:,None],x[None,:]]>255*.31
X=np.floor((lon-15)*1500).astype(int);Y=np.floor((60-lat)*1500).astype(int)
wc=np.zeros((h,w),dtype=np.uint8)
@lru_cache(None)
def tile(a0,b0):return np.asarray(Image.open(a.web/'landcover'/f'{a0}-{b0}.png').convert('L'))
for yy in np.unique(Y//1500):
 for xx in np.unique(X//1500):
  yi=np.flatnonzero(Y//1500==yy);xi=np.flatnonzero(X//1500==xx)
  wc[np.ix_(yi,xi)]=tile(59-yy,15+xx)[np.ix_(Y[yi]%1500,X[xi]%1500)]
veto=(wc==30)&arable&~opened&(v[:,:,0]<=20)&(v[:,:,2]<30)&(v[:,:,3]<=140)
assert int(veto.sum())==63542
bits=np.packbits(veto,bitorder='little').tobytes()
assert sha(bits)=='27bff48278e50ca15e1aad830b8525e93dbd5e516ad6ec8b8304de459f4f6392'
a.out.write_bytes(gzip.compress(bits,compresslevel=9,mtime=0))
print('raw',len(bits),sha(bits),'gzip',a.out.stat().st_size,sha(a.out.read_bytes()))
