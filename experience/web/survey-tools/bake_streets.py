"""Encode fixed, public 2026 ETAK road centre-lines and widths only; no addresses or IDs.
Run with /usr/bin/python3 (GDAL/GEOS). Input e_501_tee_j.json as obtained by fetch_footprints.py.
Coordinates used by this file: local half-metres east and south from NW corner.
"""
import gzip,json,math,struct,sys
from pathlib import Path
from osgeo import ogr
W,S,E,N=25.84,58.92,26.075,59.05
M=111320;CX=M*math.cos(math.radians((N+S)/2))
def build(src,dst):
 box=ogr.CreateGeometryFromWkt(f'POLYGON (({W} {S},{E} {S},{E} {N},{W} {N},{W} {S}))')
 features=json.loads(Path(src).read_text())['features']
 if len(features)>=20000:raise ValueError('WFS extract incomplete')
 rows=[]
 def one(geom,width,group):
  if geom.IsEmpty():return
  if geom.GetGeometryName()!='LINESTRING':
   for i in range(geom.GetGeometryCount()):one(geom.GetGeometryRef(i),width,group)
   return
  pts=[(round((x-W)*CX*2),round((N-y)*M*2)) for x,y,*_ in geom.GetPoints()]
  pts=[p for i,p in enumerate(pts) if not i or pts[i-1]!=p]
  if len(pts)<2:return
  rows.append(struct.pack('<BBH',width,group,len(pts))+b''.join(struct.pack('<HH',*p) for p in pts))
 for f in features:
  pr=f['properties'];clip=ogr.CreateGeometryFromJson(json.dumps(f['geometry'])).Intersection(box)
  if clip is not None:one(clip,max(0,min(255,round((pr.get('laius') or 0)*4))),pr['tyyp'])
 raw=b'ROD1'+b''.join(sorted(rows));Path(dst).write_bytes(gzip.compress(raw,9,mtime=0))
 print('road segments',len(rows),'raw bytes',len(raw),'gz',Path(dst).stat().st_size)
if __name__=='__main__':build(*sys.argv[1:])

