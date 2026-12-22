"""Clip official municipal LoD2 OBJ geometry; export no original attributes or identifiers."""
import zipfile,json,math,ctypes as C
from collections import Counter
from pathlib import Path
import numpy as np
import hashlib, ctypes.util
archive=Path('jarva-public-lod2.zip')
expected='a0354bbd726b002b4ae48f4d53d072565092cb4eff5f55bc48976c349ac8115b'
if hashlib.sha256(archive.read_bytes()).hexdigest()!=expected:raise SystemExit('Source revision changed; review before rebuilding.')
z=zipfile.ZipFile(archive)
def f(s):return z.open(next(i for i in z.namelist() if i.endswith(s)))
off=np.asarray([float(l.split()[-1]) for l in f('.fwt')]);coords=[];groups=[];faces=None
for s in f('.obj'):
 a=s.split()
 if not a:continue
 if a[0]==b'v':coords.append(list(map(float,a[1:4])))
 elif a[0]==b'usemtl':faces=[];groups.append(faces)
 elif a[0]==b'f':faces.append([int(k.split(b'/')[0])-1 for k in a[1:]])
p=np.array(coords)+off
# Use the system's PROJ library, no hand-coded projection. Normalized GIS x/y order.
L=C.CDLL(C.util.find_library('proj') or 'libproj.so'); ptr=C.c_void_p; v=C.c_int
L.proj_create_crs_to_crs.argtypes=[ptr,C.c_char_p,C.c_char_p,ptr];L.proj_create_crs_to_crs.restype=ptr
L.proj_normalize_for_visualization.argtypes=[ptr,ptr];L.proj_normalize_for_visualization.restype=ptr
L.proj_trans_array.argtypes=[ptr,v,C.c_size_t,ptr];L.proj_trans_array.restype=v
t=L.proj_create_crs_to_crs(None,b'EPSG:3301',b'EPSG:4326',None);assert t
t2=L.proj_normalize_for_visualization(None,t);assert t2
vec=np.zeros((len(p),4),dtype='float64');vec[:,:3]=p
assert L.proj_trans_array(t2,1,len(p),C.c_void_p(vec.ctypes.data))==0
W,E,S,N=25.84,26.075,58.92,59.05
nx=(E-W)*111320*math.cos((N+S)*math.pi/360);nz=(N-S)*111320
vec[:,0]=(vec[:,0]-W)/(E-W);vec[:,1]=(N-vec[:,1])/(N-S)
CEN=[];stats=Counter();church=[]
for faces in groups:
 ix=list(dict.fromkeys(id for face in faces for id in face))
 if not ix:continue
 vs=vec[ix,:3].copy();cx,cz=(vs[:,:2].max(0)+vs[:,:2].min(0))*.5;xx,zz=cx*nx,cz*nz
 if not 10<xx<nx-10 or not 10<zz<nz-10:continue
 lo,hi=vs[:,2].min(),vs[:,2].max(); Y=vs[:,2]-lo
 if hi-lo>=120 or hi-lo<.15:continue
 # The public project has a coarser ground DEM. Retain all relative 3D
 # dimensions while registering each source building floor to the local terrain.
 coords=np.column_stack([np.rint(np.clip(vs[:,0],0,1)*65535),np.rint((Y+3)/128*65535),np.rint(np.clip(vs[:,1],0,1)*65535)]).astype(int)
 remap={p:i for i,p in enumerate(ix)}
 ci=[int(round(cx*65535)),int(round(cz*65535))]
 detail=[coords.tolist(),ci,[[remap[i] for i in face] for face in faces]]
 tile=math.floor(xx/1000)+16*math.floor(zz/1000)
 CEN.append([tile,*detail])
 stats['objects']+=1;stats['verts']+=len(ix);stats['faces']+=len(faces)
 if abs(W+cx*(E-W)-26.03054)<.00035 and abs(N-cz*(N-S)-58.96409)<.00024:
  church.append([len(ix),len(faces),round(hi-lo,2),int((Y>(hi-lo)*.88).sum())])
Path('clipped-geometry-only.json').write_text(json.dumps(CEN,separators=(',',':')))
print(dict(stats),'church',church)

