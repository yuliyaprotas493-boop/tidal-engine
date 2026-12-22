"""Build only the fixed, public teaching area; input: public ETAK WFS GeoJSON exports.
Usage: /usr/bin/python3 build_etak.py public-source-dir output.svg
Uses GDAL/GEOS to clip original feature edges (not clipped polygons, which introduce false edges).
"""
import json,sys,math
from pathlib import Path
from osgeo import ogr,osr
W,S,E,N=25.84,58.92,26.075,59.05
Q=8192
def crs(epsg):
 s=osr.SpatialReference();s.ImportFromEPSG(epsg);s.SetAxisMappingStrategy(osr.OAMS_TRADITIONAL_GIS_ORDER);return s
src,utm=crs(4326),crs(3301)
forward,back=osr.CoordinateTransformation(src,utm),osr.CoordinateTransformation(utm,src)
box=ogr.CreateGeometryFromWkt(f'POLYGON (({W} {S},{E} {S},{E} {N},{W} {N},{W} {S}))')
groups={k:[] for k in ('fields','woods','water','roads','tracks','buildings')}
layers={'e_303_haritav_maa_a':'fields','e_305_puittaimestik_a':'woods','e_203_vooluveekogu_j':'water','e_501_tee_j':'roads','e_401_hoone_ka':'buildings'}
out,inp=Path(sys.argv[2]),Path(sys.argv[1])
def collect(g,out,closed=False):
 t=g.GetGeometryName()
 if t in ('LINESTRING','LINEARRING'):
  pts=[(round((x-W)/(E-W)*Q),round((N-y)/(N-S)*Q)) for x,y,*_ in g.GetPoints()]
  # Relative SVG lineto syntax keeps the checked-in vector and its compressed transfer small.
  pts=[p for i,p in enumerate(pts) if not i or p!=pts[i-1]]
  if len(pts)<2:return
  if closed and pts[-1]==pts[0]:pts.pop()
  if closed and len(pts)<3:return
  x,y=pts[0];s=f'M{x} {y}l';o=[]
  for a,b in pts[1:]:o.append(f'{a-x} {b-y}');x,y=a,b
  out.append(s+' '.join(o)+('z' if closed else ''))
 else:
  for i in range(g.GetGeometryCount()):collect(g.GetGeometryRef(i),out,t=='POLYGON' or closed)
for name,key in layers.items():
 sheet=json.loads((inp/(name+'.json')).read_text())
 if len(sheet['features'])>=20000:raise ValueError('WFS return limit hit, incomplete extract')
 for f in sheet['features']:
  g=ogr.CreateGeometryFromJson(json.dumps(f['geometry']));group=key
  if key=='roads' and (f['properties'].get('laius') or 0)<5:group='tracks'
  if key in ('fields','woods'):g=g.Boundary()
  if key=='buildings' and not box.Contains(g):continue
  g=g.Intersection(box)
  if g is None or g.IsEmpty():continue
  g.Transform(forward);g=g.SimplifyPreserveTopology(2.4 if key!='buildings' else .9);g.Transform(back);collect(g,groups[group])
out.write_text('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8192 8192"><title>ETAK teaching area, Estonia. Updated 2026-12-22; not historical migration data.</title><desc>Estonian Land and Spatial Development Board, Estonian Topographic Database. https://geoportaal.maaruum.ee/opendata-licence</desc>\n'+'\n'.join(f'<path id="{k}" d="{"".join(v)}" fill="none" stroke="currentColor"/>' for k,v in groups.items())+'\n</svg>\n')
print(out.stat().st_size,{k:len(v) for k,v in groups.items()})
