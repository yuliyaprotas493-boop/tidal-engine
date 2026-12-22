"""Offline preparation, WGS84, Natural Earth 1:10m public-domain physical/cultural vectors.
Regions are product-wide, not cut to any person's route. No source credentials."""
from pathlib import Path
from osgeo import ogr,gdal,osr
from collections import defaultdict,Counter
import json,gzip,math,hashlib
here=Path(__file__).parent;out=here.parent/'topo';out.mkdir(parents=True,exist_ok=True);W,S,E,N=15,48,33,60
def rect(w,s,e,n):
 r=ogr.Geometry(ogr.wkbLinearRing)
 for x,y in [(w,s),(w,n),(e,n),(e,s),(w,s)]:r.AddPoint_2D(x,y)
 p=ogr.Geometry(ogr.wkbPolygon);p.AddGeometry(r);return p
box=rect(W,S,E,N);q=1000;result=defaultdict(list);labels=[];counts=Counter()
def add(c,key):
 t=ogr.GT_Flatten(c.GetGeometryType());n=c.GetGeometryCount()
 if t in [ogr.wkbLineString,ogr.wkbLinearRing]:
  arr=[(round((p[0]-W)*q),round((N-p[1])*q)) for p in c.GetPoints()]
  arr=[v for i,v in enumerate(arr) if not i or arr[i-1]!=v]
  if len(arr)<2:return
  result[key].append('M'+','.join(map(str,arr[0]))+'l'+' '.join(f'{x-a},{y-b}'for (a,b),(x,y)in zip(arr,arr[1:])));counts[key]+=1
 else:
  for i in range(n):add(c.GetGeometryRef(i),key)
for name,key in [('roads','roads'),('rivers_lake_centerlines','rivers'),('lakes','lakes'),('coastline','coast'),('populated_places_simple','cities')]:
 ds=ogr.Open('/vsizip/'+str(here/f'sources/ne_10m_{name}.zip'));l=ds.GetLayer();l.SetSpatialFilterRect(W,S,E,N)
 for f in l:
  p=f.GetGeometryRef()
  if not p or p.IsEmpty():continue
  if key=='cities':
   x,y=p.GetX(),p.GetY();labels.append([round(x,4),round(y,4),f.GetField('name'),f.GetField('labelrank')]);continue
  shape=p.Intersection(box)
  if not shape or shape.IsEmpty():continue
  kind=key
  if key=='roads':
   typ=f.GetField('type');kind='highway' if str(typ).lower() in ('major highway','motorway','beltway') else 'roads'
  add(shape.SimplifyPreserveTopology(.00095),kind)
labels.sort(key=lambda a:(a[3],a[2]));data={'version':1,'bounds':[W,S,E,N],'q':q,'paths':{k:''.join(v) for k,v in result.items()},'cities':labels,'counts':counts}
p=out/'baltic-region.json.gz';p.write_bytes(gzip.compress(json.dumps(data,ensure_ascii=False,separators=(',',':')).encode(),compresslevel=9,mtime=0));print(counts,'cities',len(labels),'bytes',p.stat().st_size)
