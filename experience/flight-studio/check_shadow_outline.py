from pathlib import Path
import numpy as np,json,struct
from sys import argv
core=Path(__file__).resolve().parents[2];s=(core/'experience/flight-studio/models/white-fronted-goose.glb').read_bytes();jsize=struct.unpack_from('<I',s,12)[0];j=json.loads(s[20:20+jsize]);bin=s[28+jsize:];prim=j['meshes'][0]['primitives'];pts=[];crow=[]
for k,p in enumerate(prim):
 a=j['accessors'][p['attributes']['POSITION']];v=j['bufferViews'][a['bufferView']];m=np.ndarray((a['count'],3),'<f4',buffer=bin,offset=v.get('byteOffset',0)+a.get('byteOffset',0),strides=(v.get('byteStride',12),4));pts.extend(list(m));crow.extend([(k,i) for i in range(len(m))])
a=np.asarray(pts);c=np.asarray(crow);x,y,z=a.T
stamps=[];polys=[]
def mark(idx):
 k,i=crow[idx];pair=[k,i]
 if pair not in stamps:stamps.append(pair)
 return stamps.index(pair)
# Each point is an actual skinned mesh vertex; polygon cross sections stay attached to its source bones.
for side in (-1,1):
 pairs=[]
 for dist in (.07,.18,.31,.44,.565,.67,.724):
  ids=np.where((abs(x-side*dist)<(.015 if dist<.70 else .009)) & np.isin(c[:,0],[5,6]))[0]
  pairs.append([mark(ids[np.argmin(z[ids])]),mark(ids[np.argmax(z[ids])])])
 for l,r in zip(pairs,pairs[1:]):polys.append([*l,r[1],r[0]])
last=None
for center in (-.414,-.369,-.31,-.22,-.09,.05,.18,.271):
 ids=np.where((abs(z-center)<.017)&np.isin(c[:,0],[0,7]))[0]
 # An octagonal closed body cross section responds to azimuth, dive and bank.
 ring=[mark(ids[np.argmax(x[ids]*np.cos(t)+y[ids]*np.sin(t))]) for t in np.arange(8)*np.pi/4]
 if last is not None:
  for i in range(8):polys.append([last[i],last[(i+1)%8],ring[(i+1)%8],ring[i]])
 else:polys.append(ring)
 last=ring
polys.append(last)
names=[j['materials'][p['material']]['name'] for p in prim]
head='const samples='+json.dumps([[names[k],j['accessors'][prim[k]['attributes']['POSITION']]['count']] for k in sorted(set(k for k,i in stamps))],ensure_ascii=False,separators=(',',':'))+';\n'
lookup={k:ii for ii,k in enumerate(sorted(set(k for k,i in stamps)))};head+='const points='+json.dumps([[lookup[k],i] for k,i in stamps],separators=(',',':'))+',faces='+json.dumps(polys,separators=(',',':'))+';\n'
world=(core/'experience/web/passage-world.js').read_text()
if '--print' in argv: print(head)
else:
 assert head in world,'Bird contour layout changed. Inspect new model proportions and run this script with --print.'
 print(f'Verified {len(stamps)} original bound vertices, {len(polys)} silhouette faces.')
