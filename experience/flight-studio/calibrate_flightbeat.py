"""Tidal white-fronted goose: use one body heave, preserve all relative neck/wing motion.
Modifies existing FlightBeat root-translation Y keys only. No tracking data or new action.
Compatible with the #106 baseline and downstream face-only refinements.
"""
import hashlib,json,struct,sys
from pathlib import Path
import numpy as np
from scipy.spatial.transform import Rotation
from core import read,arr

def calibrate(src,out):
 if src.resolve()==out.resolve():raise ValueError("write a new candidate")
 g,b=read(src);ns=g['nodes'];name={n.get('name'):i for i,n in enumerate(ns)}
 clip=next(x for x in g['animations'] if x['name']=='FlightBeat')
 skin=g['skins'][0]; head=name['head'];root=name['root'];sp=name['spine']
 assert len(skin['joints'])==62 and len(g['animations'])==6
 parents={i:j for j,n in enumerate(ns) for i in n.get('children',[])}
 vals={}; inputs=set(); source=None
 for ch in clip['channels']:
  n,key=ch['target']['node'],ch['target']['path']; s=clip['samplers'][ch['sampler']]
  inputs.add(s['input']);vals[n,key]=arr(g,b,s['output'])
  if (n,key)==(root,'translation'):source=s['output']
 assert len(inputs)==1 and parents[root]==name['3104 | Anser albifrons']
 t=arr(g,b,inputs.pop()).ravel(); key=vals[root,'translation']
 assert len(t)==41 and np.allclose(t, np.linspace(0,t[-1],len(t)),atol=2e-7)
 # Refuse reapplying this adjustment or processing a different motion.
 assert hashlib.sha256(key.tobytes()).hexdigest()==ORIGINAL
 inv=arr(g,b,skin['inverseBindMatrices']).reshape(-1,4,4).transpose(0,2,1)
 def trace():
  pts=[]
  for f in range(len(t)):
   cache={}
   def matrix(i):
    if i not in cache:
     n=ns[i];get=lambda k,d: vals[i,k][f] if (i,k) in vals else n.get(k,d)
     m=np.eye(4);m[:3,:3]=Rotation.from_quat(get('rotation',[0,0,0,1])).as_matrix()*get('scale',[1]*3);m[:3,3]=get('translation',[0,0,0])
     cache[i]=matrix(parents[i])@m if i in parents else m
    return cache[i]
   # Existing ocular midpoint and dorsal trunk reference in reference mesh metres.
   pts.append([(matrix(i)@inv[skin['joints'].index(i)]@q)[1] for i,q in
     [(head,[0,.1516,-.319,1]),(sp,[0,.129,.097,1])]])
  return np.array(pts)
 before=trace();phase=t.astype('f8')*2*np.pi/t[-1];harm=np.array([np.cos(phase),np.sin(phase)]).T
 # Re-centre only the stroke-frequency component, not slow posture, wing
 # rotation, or individual motion. An art calibration, not field telemetry.
 original=before[:-1,0];coef=np.linalg.lstsq(harm[:-1],original-original.mean(),rcond=None)[0]
 key[:,1]-=(.80*(harm@coef)).astype('f4');key[-1]=key[0]
 after=trace();assert np.array_equal(key[0],key[-1])
 assert np.ptp(after[:,0])<.72*np.ptp(after[:,1])
 assert np.max(abs((before[:,0]-before[:,1])-(after[:,0]-after[:,1])))<2e-7
 for prop,func in [('min',np.min),('max',np.max)]:g['accessors'][source][prop]=func(key,axis=0).tolist()
 # Keep the header chunk size stable when the changed bounds fit its source padding.
 # JSON is semantically unchanged outside these bounds.
 old=src.read_bytes();old_n=struct.unpack_from('<I',old,12)[0];raw=json.dumps(g,ensure_ascii=False,separators=(',',':')).encode();n=max(old_n,(len(raw)+3)&~3);raw+=b' '*(n-len(raw));out.write_bytes(struct.pack('<4sIII4s',b'glTF',2,28+len(raw)+len(b),n,b'JSON')+raw+struct.pack('<I4s',len(b),b'BIN\0')+b)
 points=lambda x:np.round(np.ptp(x,axis=0)*1000,3).tolist()
 print('input',hashlib.sha256(old).hexdigest(),'source [head,back] mm',points(before),'legacy plus full-body web bob',points(before+.042*np.sin(phase[:,None])),'candidate',points(after),'size before/after',len(old),out.stat().st_size)
ORIGINAL='59298df8afb08086e6a7f9510de41fb6877669ab7e743759e79e682d9a5cffae'
if __name__=='__main__':calibrate(*map(Path,sys.argv[1:3]))
