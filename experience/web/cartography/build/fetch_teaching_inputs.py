from pathlib import Path
import urllib.request,json,hashlib,math,time,concurrent.futures,datetime
root=Path(__file__).parent; tmp=root/'sources';tmp.mkdir(exist_ok=True)
def get(u,path,ty):
 if path.exists():return path
 for i in range(4):
  try:
   with urllib.request.urlopen(urllib.request.Request(u,headers={'User-Agent':'tidal-engine-public-cartography-build/1.0'}),timeout=15) as r:d=r.read(38000000)
   assert d.startswith(ty), d[:70];path.write_bytes(d);return path
  except Exception as e: print('retry',path.name,i,str(e),flush=True);time.sleep(.5+i)
 raise IOError(u)
dirs=[('10m_cultural','ne_10m_roads'),('10m_physical','ne_10m_rivers_lake_centerlines'),('10m_physical','ne_10m_lakes'),('10m_cultural','ne_10m_populated_places_simple'),('10m_physical','ne_10m_coastline')]
data=[(f'https://naturalearth.s3.amazonaws.com/{d}/{n}.zip',tmp/f'{n}.zip',b'PK') for d,n in dirs]
def tile(x):return int(x)
lonx=lambda x:(x+180)/360*2**14
laty=lambda y:(1-math.asinh(math.tan(math.radians(y)))/math.pi)*.5*2**14
areas={'koeru':[25.961,58.978,26.026,59.022],'riisa':[24.952,58.478,25.000,58.505]}
tiles=set()
for name,(W,S,E,N) in areas.items():
 for y in range(tile(laty(N)),tile(laty(S))+1):
  for x in range(tile(lonx(W)),tile(lonx(E))+1):tiles.add((x,y))
for x,y in sorted(tiles):
 u=f'https://tiles.maaamet.ee/tm/wmts/1.0.0/foto/default/GMC/14/{y}/{x}.jpg';data.append((u,tmp/f'z14-{y}-{x}.jpg',b'\xff\xd8\xff'))
meta=[]
def run(row):
 u,p,k=row
 try:get(u,p,k);print(p.name,p.stat().st_size,flush=True);return (u,p.name,hashlib.sha256(p.read_bytes()).hexdigest())
 except Exception as e:print('FAILED',p.name,str(e),flush=True);return(u,p.name,None)
with concurrent.futures.ThreadPoolExecutor(max_workers=4)as e:meta=list(e.map(run,data))
(tmp/'provenance.json').write_text(json.dumps({'areas':areas,'captureDate':None,'retrievedUTC':datetime.datetime.now(datetime.timezone.utc).isoformat(),'sources':meta},indent=2))
