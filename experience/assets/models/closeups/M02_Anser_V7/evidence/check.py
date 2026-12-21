"""Direct comparison of two exported GLBs, independent of the Blender scene."""
import json,struct,sys,hashlib
from pathlib import Path
from collections import Counter
width={'SCALAR':1,'VEC2':2,'VEC3':3,'VEC4':4,'MAT4':16}
types={5120:'b',5121:'B',5122:'h',5123:'H',5125:'I',5126:'f'}
def read(path):
 b=Path(path).read_bytes(); magic,ver,total,length,json_fmt=struct.unpack_from('<4s4I',b)
 assert (magic,ver,total,json_fmt)==(b'glTF',2,len(b),0x4e4f534a)
 g=json.loads(b[20:20+length]);n,f=struct.unpack_from('<2I',b,20+length)
 assert f==0x004e4942 and 28+length+n==len(b)
 body=memoryview(b)[28+length:]
 def acc(a):
  a=g['accessors'][a];v=g['bufferViews'][a['bufferView']]
  assert v.get('buffer',0)==0 and not a.get('sparse')
  fmt='<'+types[a['componentType']]*width[a['type']]
  size=struct.calcsize(fmt);start=v.get('byteOffset',0)+a.get('byteOffset',0);stride=v.get('byteStride',size)
  return [struct.unpack_from(fmt,body,start+i*stride) for i in range(a['count'])]
 sk=g['skins'][0];bones=[g['nodes'][j]['name'] for j in sk['joints']]
 anim={}
 for a in g['animations']:
  for c in a['channels']:
   t=c['target'];s=a['samplers'][c['sampler']]
   anim[(a['name'],g['nodes'][t['node']]['name'],t['path'])]=s.get('interpolation','LINEAR'),acc(s['input']),acc(s['output'])
 meshes={};ntri=0
 for m in g['meshes']:
  for p in m['primitives']:
   assert p.get('mode',4)==4
   mat=g['materials'][p['material']]['name']
   pos=acc(p['attributes']['POSITION']);idx=[i[0] for i in acc(p['indices'])]
   j=acc(p['attributes']['JOINTS_0']);w=acc(p['attributes']['WEIGHTS_0'])
   assert len(pos)==len(j)==len(w) and len(idx)%3==0
   assert max(idx)<len(pos) and all(abs(sum(ww)-1)<.006 for ww in w)
   ntri+=len(idx)//3
   sr=meshes.setdefault(mat,Counter())
   cs=[(tuple(round(k,6) for k in po),tuple(sorted((bones[int(id)],round(we,5)) for id,we in zip(ji,wi) if we>1e-5))) for po,ji,wi in zip(pos,j,w)]
   for k in range(0,len(idx),3):
    q=tuple(cs[i] for i in idx[k:k+3]);q=min(q,q[1:]+q[:1],q[2:]+q[:2]);sr[q]+=1
 return dict(sha256=hashlib.sha256(b).hexdigest(),bytes=len(b),bones=bones,anim=anim,bind=acc(sk['inverseBindMatrices']),triangles=ntri,meshes=meshes)
old,new=map(read,sys.argv[1:3])
assert old['bones']==new['bones'] and len(new['bones'])==62
assert old['anim']==new['anim'] and len(new['anim'])==558
assert old['bind']==new['bind']
same=sorted(k for k in old['meshes'] if old['meshes'][k]==new['meshes'].get(k))
changed=sorted(k for k in old['meshes'] if k not in same)
extra=sorted(set(new['meshes'])-set(old['meshes']))
assert any('Bill / keratin' in k for k in same),same
assert any('Covert field' in k for k in same),same
report={x:{k:s[k] for k in ('bytes','sha256','triangles')} for x,s in [('baseline',old),('revision',new)]}
report.update(joint_count=len(new['bones']),unchanged_sampled_animation_tracks=len(new['anim']),inverse_bind_equal=True,unchanged_triangle_and_weights_by_material=same,changed_previous_material_geometry=changed,new_material_geometry=extra)
print(json.dumps(report,indent=2))
