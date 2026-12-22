"""Process a bounded extract from a public PMTiles archive with GDAL; never load a global source."""
import gzip,json,math,sys,re
from pathlib import Path
from collections import Counter,defaultdict
from osgeo import ogr,osr,gdal
s=Path(__file__).resolve().parent;out=s.parent/'topo';out.mkdir(parents=True,exist_ok=True)
gdal.UseExceptions();q=10000;sr=osr.SpatialReference();sr.ImportFromEPSG(4326);sr.SetAxisMappingStrategy(osr.OAMS_TRADITIONAL_GIS_ORDER)
def lat(y,z):return math.degrees(math.atan(math.sinh(math.pi*(1-2*y/2**z))))
def lon(x,z):return x/2**z*360-180
def group(z,x,y):
 la=lat(y+.5,z)
 return 'tatra' if la<51 else 'south' if la<54.5 else 'middle' if la<57.2 else 'north'
def paths(g,key,bag,B):
 t=ogr.GT_Flatten(g.GetGeometryType())
 if t in (ogr.wkbLineString,ogr.wkbLinearRing):
  pts=[(round((x-B[0])*q),round((B[3]-y)*q))for x,y,*_ in g.GetPoints()];pts=[t for i,t in enumerate(pts) if not i or t!=pts[i-1]]
  if len(pts)<2:return
  bag[key].append('M'+','.join(map(str,pts[0]))+'l'+' '.join(f'{x-u},{y-v}'for (x,y),(u,v) in zip(pts[1:],pts)))
  if key=='hydroArea':bag[key].append('z')
 else:
  for i in range(g.GetGeometryCount()):paths(g.GetGeometryRef(i),key,bag,B)
tiles=defaultdict(list)
rows=list((s/'sources/protomaps').glob('*/*/*.pbf'));assert len(rows)==51,len(rows)
for p in rows:
 z,x,y=int(p.parents[1].name),int(p.parent.name),int(p.stem);tiles[group(z,x,y)].append((z,x,y,p))
manifest={}
for grou,li in sorted(tiles.items()):
 B=[min(lon(x,z)for z,x,y,p in li),min(lat(y+1,z) for z,x,y,p in li),max(lon(x+1,z)for z,x,y,p in li),max(lat(y,z)for z,x,y,p in li)]
 bag=defaultdict(list);labels=[];counts=Counter()
 for z,x,y,p in sorted(li,key=lambda t:(t[1],t[2])):
  ds=ogr.Open(str(p))
  for lay,field in [('water','kind'),('roads','kind'),('places','kind')]:
   layr=ds.GetLayerByName(lay)
   if layr is None:continue
   a=layr.GetSpatialRef().Clone();a.SetAxisMappingStrategy(osr.OAMS_TRADITIONAL_GIS_ORDER);tx=osr.CoordinateTransformation(a,sr)
   for f in layr:
    geo=f.GetGeometryRef()
    if not geo:continue
    k=f.GetField(field);g=geo.Clone();t=ogr.GT_Flatten(g.GetGeometryType())
    if lay=='places':
     if t!=ogr.wkbPoint:continue
     name=f.GetField('name') if f.GetFieldIndex('name')>=0 else None
     if not name:continue
     x_,y_,_=tx.TransformPoint(g.GetX(),g.GetY());rank=int(f.GetField('min_zoom') or 12) if f.GetFieldIndex('min_zoom')>=0 else 12;labels.append([round(x_,5),round(y_,5),name,rank]);continue
    key=('hydroArea' if t in (ogr.wkbPolygon,ogr.wkbMultiPolygon) else 'hydro') if lay=='water' else {'highway':'motor','major_road':'primary','medium_road':'secondary','minor_road':'minor','path':'minor','rail':'rail'}.get(k)
    if not key:continue
    g=g.SimplifyPreserveTopology(9);g.Transform(tx);paths(g,key,bag,B);counts[key]+=1
 labels.sort(key=lambda row:(row[3],row[2]));data={'version':1,'bounds':B,'q':q,'paths':{k:''.join(v)for k,v in bag.items()},'places':labels}
 p=out/('route-'+grou+'.json.gz');p.write_bytes(gzip.compress(json.dumps(data,ensure_ascii=False,separators=(',',':')).encode(),9,mtime=0))
 manifest[grou]={'bounds':B,'tileXY':[[x,y]for z,x,y,f in li],'bytes':p.stat().st_size,'counts':counts,'places':len(labels)}
 print(grou,p.stat().st_size,counts,len(labels))
(s/'road-manifest.json').write_text(json.dumps(manifest,separators=(',',':')))
