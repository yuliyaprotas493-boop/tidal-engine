"""Build-time input: fixed public Baltic tutorial corridor, not a researcher or player's coordinates.
Use the official PMTiles v3 reader, reject oversized/non-range responses. No remote mapping at runtime."""
from pathlib import Path
import math,json,hashlib,sys,gzip,urllib.request,time,random
from functools import lru_cache
from concurrent.futures import ThreadPoolExecutor
from threading import Lock
P=Path(__file__).resolve().parent;
from pmtiles.reader import Reader
url='https://data.source.coop/protomaps/openstreetmap/v4.pmtiles';expected='"9e09dd251e816c0ea9208e1e34c28eba-2572"';cache=P/'sources/pmranges-v4-9e09dd25';cache.mkdir(parents=True,exist_ok=True);log={};seen=set();lock=Lock();tag=None;total=0
@lru_cache(1024)
def read(o,n):
 global total,tag
 if o<0 or n<=0 or n>1800000:raise ValueError((o,n))
 ck=cache/f'{o}-{n}.bin'
 if ck.exists():
  x=ck.read_bytes();return x if len(x)==n else (_ for _ in ()).throw(ValueError('corrupt cache'))
 with lock:
  if (o,n) not in seen:total+=n;seen.add((o,n))
  if total>20000000:raise ValueError('20 MB download bound')
 for i in range(3):
  try:
   # Distinct cache keys avoid HTTP intermediary confusing different ranges of the same 135 GB object.
   req=urllib.request.Request(url+f'?range={o}-{o+n-1}',headers={'Range':f'bytes={o}-{o+n-1}','User-Agent':'tidal-public-tutorial-cartography/1','Accept-Encoding':'identity','If-Match':expected})
   with urllib.request.urlopen(req,timeout=20)as r:
    if r.status!=206 or not r.headers['Content-Range'].startswith(f'bytes {o}-{o+n-1}/'):raise ValueError(('range ignored',r.status,r.headers.get('Content-Range')))
    with lock:
     if r.headers.get('ETag')!=expected:raise ValueError('not the pinned public OSM snapshot')
     if tag is None:tag=expected
     elif r.headers.get('ETag')!=tag:raise ValueError('dataset changed in flight')
    x=r.read(n+1)
   if len(x)!=n:raise ValueError('truncated')
   from tempfile import NamedTemporaryFile
   with NamedTemporaryFile(dir=cache,delete=False) as t:t.write(x);temp=Path(t.name)
   temp.replace(ck);return x
  except Exception as e:
   if i==2:raise
   time.sleep(1+i)
r=Reader(read);h=r.header();assert h['tile_type'].name=='MVT' and h['tile_compression'].name=='GZIP'
pts=[(59,26),(58.3,25.2),(57.6,24.8),(56.96,24.11),(56.4,24),(55.9,23.6),(55.2,23.1),(54.7,22.4),(54,22),(53.5,21.6),(52.9,21),(52.2,20.6)]
def xy(lat,lon,z):return (int((lon+180)/360*2**z),int((1-math.asinh(math.tan(math.radians(lat)))/math.pi)*.5*2**z))
pairs={(10,*xy(a+(c-a)*i/40,b+(d-b)*i/40,10))for ((a,b),(c,d)) in zip(pts,pts[1:]) for i in range(41)}
pairs.update({(10,*xy(58.489,24.982333,10)),(10,*xy(49.21,20.03,10))})
print('bounded public tiles:',len(pairs),h['max_zoom'],flush=True)
def process(q):
 z,x,y=q;p=P/f'sources/protomaps/{z}/{x}/{y}.pbf';p.parent.mkdir(parents=True,exist_ok=True)
 if not p.exists():
  data=r.get(z,x,y)
  if not data:raise ValueError('missing tile '+repr(q))
  f=gzip.decompress(data);assert 0<len(f)<2000000;p.write_bytes(f)
 raw=p.read_bytes();return [z,x,y,len(raw),hashlib.sha256(raw).hexdigest()]
with ThreadPoolExecutor(max_workers=4) as pool:
 for q,v in zip(sorted(pairs),pool.map(process,sorted(pairs))):print(q,v[3],flush=True);log[str(q)]=v
(P/'sources/public-roads-receipt.json').write_text(json.dumps({'url':url,'etag':tag,'boundedReadBytes':total,'entries':log},indent=2))
