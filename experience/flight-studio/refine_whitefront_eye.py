"""Offline, same topology and source eye; no photographs or telemetry in the asset."""
import hashlib, json, struct, sys
from pathlib import Path
import numpy as np
from core import read, arr
from refine_whitefront_face import attribute
SOURCE='20e9e9c42fb8bf915a1802a70b0b4b857593b1f9ff0e2ac6e3e1963445584ba9'
def smooth(a,b,x):
 t=np.clip((x-a)/(b-a),0,1);return t*t*(3.-2.*t)
def refine(src,out):
 assert src.resolve()!=out.resolve() and hashlib.sha256(src.read_bytes()).hexdigest()==SOURCE
 g,b=read(src);prim=g['meshes'][0]['primitives']
 for k in (8,9,10):
  p=prim[k];pos=attribute(g,b,p,'POSITION');norm=attribute(g,b,p,'NORMAL');uv=attribute(g,b,p,'TEXCOORD_0');ix=arr(g,b,p['indices']).reshape(-1,3)
  before=pos.astype('f8'); cap_shading=[]
  for lateral in (-1,1):
   ids=np.flatnonzero(pos[:,0]*lateral>0);v=before[ids];ii=np.arange(len(ids));assert len(ids)==(481 if k==10 else 160)
   # Authored rings: unchanged final lid perimeter meets the original brow;
   # inner skin meets the conjunctival margin, which meets the original corneal edge.
   rim=np.where(ii<80,.46,0) if k==8 else np.where(ii<80,1,.46) if k==9 else np.ones(len(ids))
   front=(-v[:,2]-.319)/.00665;vert=(v[:,1]-.1516-.000403*front)/.00465
   # Sweep upper lid over the outer portion of the cornea; keep the apex round and
   # lower lid uninflated, let the anterior tegument turn down into the canthus.
   upper=smooth(-.20,.80,vert); low=smooth(.05,.91,-vert)
   drop=(-.00037*upper*(1.-.32*front*front) -
         .00043*smooth(.18,1,front)*(1.-.40*np.minimum(1,np.abs(vert))) +
         .00010*low)*rim
   zshift=(.00030*smooth(.37,1.,front)-.00011*smooth(.50,1.,-front))*rim
   # Follow the inclined ocular surface (upper margin lies medially).
   pos[ids,1]=(v[:,1]+drop);pos[ids,2]=(v[:,2]+zshift)
   pos[ids,0]=(v[:,0]+lateral*(-.35*drop+.23*zshift))
   if k==10:
    # A single optical cap seen through an elliptical opening. The exposed central
    # curvature should not acquire the aperture's long/short-axis ratio. Use the
    # author's limbus plane and fit the radius to the existing two meridians;
    # the hooded periphery and every shared lid seam stay exactly in place.
    centre=v[-1];rim=v[400:480];n=np.linalg.eigh(np.cov(rim.T))[1][:,0]
    n*=np.sign(n[0])*lateral
    q=v-centre;h=q@n;tan=q-h[:,None]*n
    rad2=(tan*tan).sum(1);at=np.array([160,180,240,260])
    radii=(rad2[at]+h[at]**2)/(-2*h[at]);R=float(np.median(radii))
    assert .009<R<.026
    t=np.sqrt(((uv[ids].astype('f8')-.5)**2).sum(1))/.479
    weight=1-smooth(.51,.88,t)
    sag=-rad2/(R+np.sqrt(np.maximum(0,R*R-rad2)))
    pos[ids]+=((sag-h)*weight)[:,None]*n
    optical=tan+np.sqrt(np.maximum(0,R*R-rad2))[:,None]*n
    optical/=np.linalg.norm(optical,axis=1)[:,None]
    cap_shading.append((ids,weight,optical))
    # The iris is round behind an almond-shaped opening; don't squash the pupil
    # to fit the opening. Only remap the already licensed existing iris image.
    for axis,factor in ((0,.25),(1,-.10)):
     s=(uv[ids,axis].astype('f8')-.5)/.479
     uv[ids,axis]=.5+.479*(s+factor*s*(1.-s*s)**2)
  # Shortest-arc rotation transports authored corneal normals (in particular the
  # pole and lid transition), rather than flattening them to the triangle fans.
  def areas(x):
   q=x[ix];return np.cross(q[:,1]-q[:,0],q[:,2]-q[:,0])
  def vsum(face):
   a=np.zeros_like(before)
   for i in range(3):np.add.at(a,ix[:,i],face)
   return a
  f0,f1=areas(before),areas(pos.astype('f8'));g0=np.linalg.norm(f0,axis=1);g1=np.linalg.norm(f1,axis=1);ok=g0>1e-13
  assert (f0[ok]*f1[ok]).sum(1).min()>0 and (g1[ok]/g0[ok]).min()>.36
  u,v=vsum(f0),vsum(f1);lo,hi=np.linalg.norm(u,axis=1),np.linalg.norm(v,axis=1);ids=(lo>1e-12)&(hi>1e-12)
  u=u[ids]/lo[ids,None];v=v[ids]/hi[ids,None];ax=np.cross(u,v);s=(u*v).sum(1);n=norm[ids].astype('f8');nn=n+np.cross(ax,n)+np.cross(ax,np.cross(ax,n))/(1+s[:,None]);norm[ids]=nn/np.linalg.norm(nn,axis=1)[:,None]
  for ids,weight,optical in cap_shading:
   blended=norm[ids]*(1-weight[:,None])+optical*weight[:,None]
   norm[ids]=blended/np.linalg.norm(blended,axis=1)[:,None]
  for key in ('POSITION','NORMAL','TEXCOORD_0'):
   a=g['accessors'][p['attributes'][key]];val=attribute(g,b,p,key)
   if 'min' in a:a['min']=val.min(0).tolist()
   if 'max' in a:a['max']=val.max(0).tolist()
  print(k,'moved',np.any(before!=pos,axis=1).sum(),'minimum retained area',round(np.min(g1[ok]/g0[ok]),3))
 mat=g['materials'][10]['pbrMetallicRoughness'];mat['roughnessFactor']=.115;mat['baseColorFactor']=[.76,.77,.78,1]
 for i,f in [(8,.80),(9,.88)]:
  m=g['materials'][i]['pbrMetallicRoughness']
  m['baseColorFactor']=[round(c*f,6) for c in m['baseColorFactor'][:3]]+[1]
 # Reduce the donor's comb-like, high-contrast radial spokes without introducing
 # a fixed catchlight, faux sky, or larger map. Keep pupil, iris colour and limbus.
 import io
 from PIL import Image,JpegImagePlugin
 vi=g['images'][6]['bufferView'];view=g['bufferViews'][vi];i=view['byteOffset'];size=view['byteLength']
 im=Image.open(io.BytesIO(b[i:i+size]));raw=np.asarray(im.convert('RGB')).astype(float)
 yy,xx=np.indices(raw.shape[:2]);r=np.sqrt((xx+.5-raw.shape[1]*.5)**2+(yy+.5-raw.shape[0]*.5)**2)
 rings=np.floor(r).astype(int);counts=np.bincount(rings.ravel());mean=np.stack([np.bincount(rings.ravel(),raw[:,:,ch].ravel())/np.maximum(counts,1) for ch in range(3)],axis=-1)[rings]
 w=(.52*smooth(.21,.27,r/raw.shape[1])*(1-smooth(.46,.52,r/raw.shape[1])))[:,:,None]
 pixels=np.rint(raw*(1-w)+mean*w).astype('u1')
 stream=io.BytesIO();Image.fromarray(pixels).save(stream,'JPEG',qtables=im.quantization,subsampling=JpegImagePlugin.get_sampling(im),optimize=True)
 data=stream.getvalue();aligned=(len(data)+3)&~3;prior=(size+3)&~3;b=b[:i]+data+bytes(aligned-len(data))+b[i+prior:]
 view['byteLength']=len(data)
 for other in g['bufferViews']:
  if other.get('byteOffset',0)>i:other['byteOffset']+=aligned-prior
 # The outer lid originally has the adjacent face UVs. Transfer its own feather
 # pigment to the seam (linear glTF vertex colour) and transition into the thin
 # fleshy margin. No extra sampler, primitive, optical highlight or photograph.
 def pigment(values):
  return np.where(values<=.04045,values/12.92,((values+.055)/1.055)**2.4)
 mt=g['materials'][0]['pbrMetallicRoughness']
 tex=g['textures'][mt['baseColorTexture']['index']]['source']
 bv=g['bufferViews'][g['images'][tex]['bufferView']];at=bv['byteOffset']
 albedo=np.asarray(Image.open(io.BytesIO(b[at:at+bv['byteLength']])).convert('RGB')).astype('f8')/255
 H,W=albedo.shape[:2]
 for k in (8,9):
  p=prim[k];uv=attribute(g,b,p,'TEXCOORD_0').astype('f8');positions=attribute(g,b,p,'POSITION')
  rgb=np.zeros((len(uv),3),'f8')
  for sign in (-1,1):
   ids=np.flatnonzero(sign*positions[:,0]>0);xy=positions[ids]
   f=(-xy[:,2]-.319)/.00665
   corner=smooth(.47,.97,f);upper=smooth(-.2,.8,(xy[:,1]-.1516-.000403*f)/.00465)
   tissue=np.array([.040,.022,.015])[None,:]*(.89+.18*upper[:,None])
   tissue+=corner[:,None]*np.array([.0060,.0010,0.])
   if k==8:
    rgb[ids[:80]]=tissue[:80];uu,vv=uv[ids[80:]].T;a=uu*W-.5;c=vv*H-.5;i=np.floor(a).astype(int);j=np.floor(c).astype(int);w=(a-i)[:,None];z=(c-j)[:,None]
    # glTF T=0 is the top of the image. Same bilinear mix as reading a
    # decoded sRGB texture; only the tiny 80-vertex perimeter samples it.
    A=pigment(albedo[j%H,i%W]);B=pigment(albedo[j%H,(i+1)%W]);C=pigment(albedo[(j+1)%H,i%W]);D=pigment(albedo[(j+1)%H,(i+1)%W])
    rgb[ids[80:]]=(A*(1-w)+B*w)*(1-z)+(C*(1-w)+D*w)*z
   else:
    rgb[ids[80:]]=tissue[80:]
    rgb[ids[:80]]=np.array([.016,.010,.008])[None,:]+corner[:80,None]*np.array([.007,.002,.0005])
  packed=np.zeros((len(uv),4),'u1')
  packed[:,:3]=np.rint(255*np.clip(rgb,0,1)).astype('u1')
  bufstart=len(b);assert bufstart%4==0;b=b+packed.tobytes()
  g['bufferViews'].append(dict(buffer=0,byteOffset=bufstart,byteLength=packed.nbytes,byteStride=4,target=34962))
  g['accessors'].append(dict(bufferView=len(g['bufferViews'])-1,componentType=5121,normalized=True,count=len(uv),type='VEC3'))
  p['attributes']['COLOR_0']=len(g['accessors'])-1
  g['materials'][k]['pbrMetallicRoughness']['baseColorFactor']=[1,1,1,1]
 g['buffers'][0]['byteLength']=len(b)
 header=json.dumps(g,separators=(',',':'),ensure_ascii=False).encode();header+=b' '*(-len(header)%4)
 out.write_bytes(struct.pack('<4sIII4s',b'glTF',2,28+len(header)+len(b),len(header),b'JSON')+header+struct.pack('<I4s',len(b),b'BIN\0')+b)
if __name__=='__main__':refine(*map(Path,sys.argv[1:3]))
