"""Bake only fixed public teaching windows of Estonia's 5 m ALS bare-earth DTM.
Usage: /usr/bin/python3 bake_terrain.py DIRECTORY_WITH_OFFICIAL_GEOTIFFS EMPTY_OUTPUT
Requires GDAL 3 + NumPy. Source EPSG:3301, vertical EH2000 (metres)."""
import gzip, hashlib, json, sys
from scipy.ndimage import distance_transform_edt
from osgeo import ogr,osr
from pathlib import Path
from osgeo import gdal
import numpy as np
gdal.UseExceptions()
src,dst=map(Path,sys.argv[1:]);dst.mkdir(exist_ok=True)
# WGS84 edges, approximately 5 m per output sample. No extrapolation over nodata.
windows=[('riisa',[24.947,58.459,25.025,58.499],896,896,[53852]),
         ('koeru',[25.974,58.946,26.057,59.013],960,1472,[64313,64314,64411,64412])]
for key,b,w,h,ids in windows:
 files=[str(src/f'{k}.tif') for k in ids]
 vrt=gdal.BuildVRT('',files)
 a=gdal.Warp('',vrt,format='MEM',dstSRS='EPSG:4326',outputBounds=b,width=w,height=h,
             dstNodata=-9999,outputType=gdal.GDT_Float32,resampleAlg='bilinear',errorThreshold=0).ReadAsArray()
 assert (a>-9000).all() and np.isfinite(a).all()
 zero=float(np.floor(a.min()*10)/10);step=float(np.ceil((a.max()-zero)/255*1000)/1000)
 south=np.flipud(np.rint((a-zero)/step).astype('uint8'))
 reconstructed=zero+step*south[::-1,:].astype(float)
 assert abs(reconstructed-a).max()<=step*.5001
 delta=south.copy();delta[:,1:]-=south[:,:-1]
 # Official standing-water and flowing-water (>8m) polygon boundaries are the positive evidence.
 # Rasterize on a 2x subgrid; keep signed bank distance to avoid blocky cells at 6m AGL.
 ss=2; mask=gdal.GetDriverByName('MEM').Create('',w*ss,h*ss,1,gdal.GDT_Byte)
 mask.SetGeoTransform([b[0],(b[2]-b[0])/(ss*w),0,b[3],0,-(b[3]-b[1])/(ss*h)])
 sr=osr.SpatialReference();sr.ImportFromEPSG(4326);mask.SetProjection(sr.ExportToWkt())
 for layer in ('e_202_seisuveekogu_a','e_203_vooluveekogu_a'):
  ds=ogr.Open(str(src/f'{key}_{layer}.geojson'));ly=ds.GetLayer()
  if ly.GetFeatureCount():gdal.RasterizeLayer(mask,[1],ly,burn_values=[1])
 cov=mask.ReadAsArray().astype(bool)
 mx=(b[2]-b[0])*111320*np.cos(np.deg2rad((b[1]+b[3])*.5))/(w*ss)
 my=(b[3]-b[1])*111320/(h*ss)
 sd=distance_transform_edt(cov,sampling=(my,mx))-distance_transform_edt(~cov,sampling=(my,mx))
 # Negative outside by max 16m, positive inside to 16m; never infer underwater depth.
 q=np.rint(np.clip(.5+sd.reshape(h,ss,w,ss).mean(axis=(1,3))/32,0,1)*255).astype('uint8')[::-1,:]
 # Planar file / interleaved RG GPU: R height, G signed plan-view shoreline distance.
 out=gzip.compress(delta.tobytes()+q.tobytes(),compresslevel=9,mtime=0)
 (dst/f'{key}-ground.bin.gz').write_bytes(out)
 print(json.dumps(dict(key=key,bounds=b,w=w,h=h,base=zero,step=step,range=[float(a.min()),float(a.max())],sourceSHA256=[hashlib.sha256(Path(f).read_bytes()).hexdigest() for f in files],packedSHA256=hashlib.sha256(out).hexdigest(),bytes=len(out))))
