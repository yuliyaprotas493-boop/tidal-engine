from osgeo import gdal,ogr,osr
from pathlib import Path
import json,gzip
from collections import defaultdict
here=Path(__file__).parent;r=str(here.parent.parent/'tatra.png')
raw=gdal.Open(r);mem=gdal.GetDriverByName('MEM').Create('',raw.RasterXSize,raw.RasterYSize,1,gdal.GDT_Int16)
mem.SetGeoTransform((18.8,2.4/raw.RasterXSize,0,50.2,0,-1.8/raw.RasterYSize));sr=osr.SpatialReference();sr.ImportFromEPSG(4326);mem.SetProjection(sr.ExportToWkt())
mem.GetRasterBand(1).WriteArray(raw.GetRasterBand(1).ReadAsArray().astype('int16')*11)
out=ogr.GetDriverByName('Memory').CreateDataSource('temp');lay=out.CreateLayer('contours',sr,ogr.wkbLineString);lay.CreateField(ogr.FieldDefn('id',ogr.OFTInteger));lay.CreateField(ogr.FieldDefn('altitude',ogr.OFTReal));gdal.ContourGenerate(mem.GetRasterBand(1),100,0,[],0,0,lay,0,1);q=10000
paths=defaultdict(list);labels=[]
for f in lay:
 level=round(f.GetField('altitude'));l=f.GetGeometryRef();pts=l.Simplify(.0009).GetPoints()
 if len(pts)<5:continue
 ix=[(round((x-18.8)*q),round((50.2-y)*q)) for x,y,*_ in pts];key='major' if level%500==0 else 'minor';paths[key].append('M'+','.join(map(str,ix[0]))+'l'+' '.join(f'{a-x},{b-y}'for (x,y),(a,b) in zip(ix,ix[1:])))
 if key=='major' and len(pts)>180:labels.append([round(pts[len(pts)//2][0],4),round(pts[len(pts)//2][1],4),level])
ds={'version':1,'bounds':[18.8,48.4,21.2,50.2],'q':q,'paths':{k:''.join(v)for k,v in paths.items()},'labels':labels}
p=here.parent/'topo/tatra-contours.json.gz';p.write_bytes(gzip.compress(json.dumps(ds,separators=(',',':')).encode(),9,mtime=0));print('paths',sum(map(len,paths.values())),'major',len(paths['major']),'labels',len(labels),'gzipB',p.stat().st_size)
