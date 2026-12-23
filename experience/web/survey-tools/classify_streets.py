"""Match a fixed public ETAK line export to the shipped, quantized geometry.
Inputs: e_501_tee_j as WGS84 GeoJSON and koeru-streets.bin.gz. No names or IDs
are exported. Run /usr/bin/python3 for GDAL; no network at runtime."""
from collections import defaultdict,Counter
from pathlib import Path
from osgeo import ogr
import math,struct,json,sys,gzip,base64,hashlib
W,S,E,N=25.84,58.92,26.075,59.05
X=111320*math.cos(math.radians((N+S)/2));Y=111320
def classify(src,geometry):
 box=ogr.CreateGeometryFromWkt(f'POLYGON (({W} {S},{E} {S},{E} {N},{W} {N},{W} {S}))')
 bins=defaultdict(list)
 def add(g,wide,kind,cover):
  if g.GetGeometryName()!='LINESTRING':
   for j in range(g.GetGeometryCount()):add(g.GetGeometryRef(j),wide,kind,cover)
   return
  p=[(round((x-W)*X*2),round((N-y)*Y*2)) for x,y,*_ in g.GetPoints()]
  p=tuple(v for i,v in enumerate(p) if not i or v!=p[i-1])
  if len(p)<2:return
  for line in (p,p[::-1]):
   bins[wide,kind,len(line),line[0][0]//8,line[0][1]//8].append((line,cover))
 for f in json.loads(Path(src).read_bytes())['features']:
  g=ogr.CreateGeometryFromJson(json.dumps(f['geometry'])).Intersection(box);a=f['properties']
  if g is not None and not g.IsEmpty():add(g,min(255,max(0,round(4*(a.get('laius') or 0)))),a['tyyp'],a.get('teekate'))
 raw=gzip.decompress(Path(geometry).read_bytes());assert raw[:4]==b'ROD1';at=4
 rows=[];counts=Counter()
 while at<len(raw):
  wide,kind,n=struct.unpack_from('<BBH',raw,at);at+=4
  pts=list(struct.iter_unpack('<HH',raw[at:at+4*n]));at+=4*n
  bx,by=pts[0][0]//8,pts[0][1]//8;matches=set()
  for i in range(bx-1,bx+2):
   for j in range(by-1,by+2):
    for q,cover in bins.get((wide,kind,n,i,j),[]):
     # One half-metre quantization unit, at every matching vertex, not nearest road.
     if all(abs(x-u)<=1 and abs(y-v)<=1 for (x,y),(u,v) in zip(pts,q)):matches.add(cover)
  cover=matches.pop() if len(matches)==1 else None
  # Stable paved surface includes bound/light-treated surfacing; distinct stone pavement
  # is retained in the provenance but rendered as constructed, not guessed cobbles.
  code={10:1,30:1,20:2,40:3}.get(cover,0)
  rows.append((code,cover,wide,kind,pts));counts[cover]+=1
 packed=bytearray((len(rows)+3)//4)
 for i,(code,*_) in enumerate(rows):packed[i//4]|=code<<(2*(i%4))
 return rows,dict(base64=base64.b64encode(packed).decode(),features=len(rows),rawLength=len(raw),rawSha256=hashlib.sha256(raw).hexdigest(),counts=dict(counts))
def attach(original,rows,summary):
 # RFC 1952 optional extra field. Older gzip readers get exactly the same ROD1,
 # not a new file format. Rebuild from a pristine or already tagged input.
 old=Path(original).read_bytes()
 if old[:3]!=b'\x1f\x8b\x08' or old[3] not in (0,4):raise ValueError('unexpected gzip header')
 start=10 if not old[3] else 12+int.from_bytes(old[10:12],'little')
 cells=base64.b64decode(summary['base64'])
 body=struct.pack('<HI',len(rows),summary['rawLength'])+cells
 extra=b'KS'+struct.pack('<H',len(body))+body
 return old[:3]+b'\x04'+old[4:10]+struct.pack('<H',len(extra))+extra+old[start:]
if __name__=='__main__':
 rows,info=classify(*sys.argv[1:3])
 if len(sys.argv)>3:Path(sys.argv[3]).write_bytes(attach(sys.argv[2],rows,info))
 print(json.dumps(info,indent=2))
