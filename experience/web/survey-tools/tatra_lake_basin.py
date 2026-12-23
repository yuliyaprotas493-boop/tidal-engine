"""One documented Polish Tatra basin: an offline, conterminous edition of an existing public visual surface."""
from pathlib import Path
import gzip,hashlib,json
import numpy as np
from scipy import ndimage
from osgeo import gdal
COVER_SHA='a6c79fc633719c7fe897d24d996d73a1a20e3a7a4b15e710cea68861000cd44e'
SRC_URL='https://copernicus-dem-30m.s3.amazonaws.com/Copernicus_DSM_COG_10_N49_00_E020_00_DEM/Copernicus_DSM_COG_10_N49_00_E020_00_DEM.tif'
SRC_SHA='97b3cab2fba6af094b0ee8a15a2d978ae8c7ad1a89004049cdb282f9897656de'
def corrected(z,src,habitat):
 gdal.UseExceptions()
 src=Path(src)
 with src.open('rb') as f:
  if hashlib.file_digest(f,'sha256').hexdigest()!=SRC_SHA:raise ValueError('Unreviewed GLO-30 file')
 d=gdal.Open(str(src)); t=d.GetGeoTransform()
 if d.RasterXSize!=3600 or d.RasterYSize!=3600 or d.GetSpatialRef().GetAuthorityCode(None)!='4326':raise ValueError('Unexpected georeference')
 # Centre on this lake only. The source explicitly hydro-edits its water surface;
 # select just its 4-connected equal posts. Never flatten other lakes by level.
 ix,iy=(round((20.0764-t[0])/t[1]-.5),round((49.1883-t[3])/t[5]-.5))
 rad=50; a=d.ReadAsArray(ix-rad,iy-rad,2*rad+1,2*rad+1)
 marker=a[rad,rad];assert marker==1581
 labels,_=ndimage.label(a==marker);water=labels==labels[rad,rad];assert 200<water.sum()<600 and not np.any(water[[0,-1]]) and not np.any(water[:,[0,-1]])
 # Keep the terrestrial geometry: only carry the adjacent shared correction to
 # the shore where the independent DSM also supports its sign and magnitude.

 from math import cos,pi
 mx=111195*cos(49.1883*pi/180);my=111195
 away=ndimage.distance_transform_edt(~water,sampling=(abs(t[5])*my,t[1]*mx))
 h,w=z.shape
 # Pad the small target window with a verified zero-correction border.
 ys=np.arange(420,497);xs=np.arange(528,620)
 lon=19.88+(xs+.5)*.46/w;lat=49.085+(ys+.5)*.27/h
 u=(lon-t[0])/t[1]-.5-ix+rad;v=(lat-t[3])/t[5]-.5-iy+rad
 v,u=np.meshgrid(v,u,indexing='ij')
 dist=ndimage.map_coordinates(away,(v,u),order=1,mode='nearest')
 f=np.clip((95-dist)/70,0,1);f=f*f*(3-2*f)
 assert not np.any(f[[0,-1]]) and not np.any(f[:,[0,-1]])
 alt=ndimage.map_coordinates(a,(v,u),order=1,mode='nearest')
 active=f>0;assert np.all(np.isfinite(alt[active])) and alt[active].min()>1450
 origin=z[np.ix_(ys,xs)].copy();out=z.copy()
 # A source post exactly on this hydro-edited plateau is not sufficient to
 # establish water. Cross-check the separately shipped 2021 ESA class.
 packed=Path(habitat).read_bytes()
 if hashlib.sha256(packed).hexdigest()!=COVER_SHA:raise ValueError('Unreviewed habitat raster')
 waterFrac=np.frombuffer(gzip.decompress(packed),dtype='<u2').reshape(h,w)
 occupied=ndimage.map_coordinates(water.astype(float),(v,u),order=1,mode='nearest')
 core=(occupied>.999999)&(((waterFrac[np.ix_(ys,xs)]>>8)&15)>=14)
 nearest=ndimage.distance_transform_edt(~core,return_distances=False,return_indices=True)
 assert 150<core.sum()<380
 delta=(marker-origin)[tuple(nearest)];supported=alt-origin
 # On adjacent land never push it to the source water level. Retain the old
 # terrain's shape, transfer at most the nearest confirmed water correction
 # and never go further than the separate source surface supports.
 dc=np.sign(delta)*np.minimum(abs(delta),np.maximum(0,np.sign(delta)*supported))
 out[np.ix_(ys,xs)]=np.rint(origin+dc*f)
 return out,dict(source_plateau_posts=int(water.sum()),core_posts=int(core.sum()),changed_posts=int(np.count_nonzero(z!=out)),max_raise_m=int((out-z).max()),max_lower_m=int((out-z).min()),old_center=float(z[int((49.1883-49.085)/.27*h),int((20.0764-19.88)/.46*w)]),source_plateau_elevation_m=float(marker))
