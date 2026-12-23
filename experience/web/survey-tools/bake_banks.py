from pathlib import Path
import os,gzip,hashlib,json
from osgeo import gdal,ogr,osr
import numpy as np
from scipy.ndimage import distance_transform_edt
import sys
P=Path(sys.argv[1]).resolve(); sz=256; ds=gdal.Open(str(P/'53852-full.tif'))
out=[]
for key,lat,lon in [('pool',58.479201,24.964628),('bend',58.492333,24.976333)]:
 b=[lon-.002195,lat-.00115,lon+.002195,lat+.00115]
 a=gdal.Warp('',ds,format='MEM',dstSRS='EPSG:4326',outputBounds=b,width=sz,height=sz,dstNodata=-9999,outputType=gdal.GDT_Float32,resampleAlg='bilinear',errorThreshold=0).ReadAsArray();q=(a-15.8)/.047
 assert q.min()>=-.499 and q.max()<=255.499,(a.min(),a.max())
 south=np.flipud(np.rint(q).astype('u1'));delta=south.copy();delta[:,1:]-=south[:,:-1]
 ss=4; w=sz*ss; tgt=gdal.GetDriverByName('MEM').Create('',w,w,1,gdal.GDT_Byte);sr=osr.SpatialReference();sr.ImportFromEPSG(4326)
 tgt.SetGeoTransform([b[0],(b[2]-b[0])/w,0,b[3],0,-(b[3]-b[1])/w]);tgt.SetProjection(sr.ExportToWkt())
 for f in (P/'e_202_seisuveekogu_a.geojson',P/'e_203_vooluveekogu_a.geojson'):
  src=ogr.Open(str(f));gdal.RasterizeLayer(tgt,[1],src.GetLayer(),burn_values=[1])
 m=tgt.ReadAsArray().astype(bool);pitch=((b[3]-b[1])*111320/w,(b[2]-b[0])*111320*np.cos(np.deg2rad(lat))/w)
 d=distance_transform_edt(m,sampling=pitch)-distance_transform_edt(~m,sampling=pitch)
 g=np.rint(255*np.clip(.5+d.reshape(sz,ss,sz,ss).mean(axis=(1,3))/32,0,1)).astype('u1')[::-1]
 blob=gzip.compress(delta.tobytes()+g.tobytes(),compresslevel=9,mtime=0)
 (P/('riisa-'+key+'-1m.bin.gz')).write_bytes(blob);out.append(dict(key=key,bounds=b,cells=sz,sourceM=list(np.array(pitch)*ss),rawMinMax=[float(a.min()),float(a.max())],compressedBytes=len(blob),sha256=hashlib.sha256(blob).hexdigest()))
(P/'bake.json').write_text(json.dumps(out,indent=2));print(out)
