"""Convert only the public leaf-on Riisa ALS sheet to an auditable 146×167 RG grid.
Usage: /usr/bin/python3 canopy_grid.py 5385_chm_suvi_2023.tif riisa-stand-2023.bin.gz
Requires GDAL + NumPy. No network or private track access.
"""
import gzip, hashlib, sys
from pathlib import Path
from osgeo import gdal
import numpy as np
SOURCE='3f7c8ab040d224de8c9e406ad09badc1465a8e8f53472df21266647054870ebd'
OUTPUT='62cd2e8e0446cac68e4c45a0f9b98507fd67d00bd1be64f08525e23bcddd7fbe'
src,dest=map(Path,sys.argv[1:]); assert hashlib.sha256(src.read_bytes()).hexdigest()==SOURCE,'Unexpected LiDAR source'
ds=gdal.Warp('',str(src),format='MEM',dstSRS='EPSG:4326',outputBounds=[24.958,58.479,24.998,58.503],width=584,height=668,resampleAlg='near',srcNodata=-99999,dstNodata=-99999,outputType=gdal.GDT_Float32)
a=ds.ReadAsArray();valid=a!=-99999
assert np.all((a[valid]>=0)&(a[valid]<63.5))
q=np.zeros(a.shape,np.uint8);q[valid]=np.rint(4*a[valid]).astype(np.uint8)+1
r=q.reshape(167,4,146,4).transpose(0,2,1,3).reshape(167,146,16)
g=r>0;n=g.sum(axis=2);x=np.where(g,r,255);x.sort(axis=2);j,i=np.indices(n.shape)
p=x[j,i,np.clip(np.ceil(.85*n).astype(int)-1,0,15)]
f=np.rint(np.count_nonzero(r>=11,axis=2)*255/np.maximum(1,n)).astype(np.uint8)
p[n<8]=0;f[n<8]=0
raw=np.stack((p,f),axis=2).tobytes()
assert hashlib.sha256(raw).hexdigest()==OUTPUT
dest.write_bytes(gzip.compress(raw,compresslevel=9,mtime=0))
print('Known 0 and unknown retained;',len(raw),'bytes decoded;',dest.stat().st_size,'compressed.')
