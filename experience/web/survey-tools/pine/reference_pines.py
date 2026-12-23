"""Reconstruct measured pine shade/shape at six depth quantiles. Sources: adjacent README."""
import numpy as np,laspy,gzip,struct,json
from pathlib import Path
from scipy.ndimage import gaussian_filter as gf

import sys
if len(sys.argv)!=3:raise SystemExit('python bake_pine.py <local-directory-of-referenced-LAZ-and-GeoJSON> <output-directory>')
D=Path(sys.argv[1]);out=Path(sys.argv[2]);out.mkdir(parents=True,exist_ok=True);
arrays=[];tiles=[];counts=[];sz=24
for stem in ('PinSyl_KA10_04','PinSyl_KA11_P17Tree72'):
 ms=json.loads((D/(stem+'.geojson')).read_text())['properties']['measurements'];p=np.array(next(m['position_xyz'] for m in ms if 'position_xyz'in m));h=next(m['height_m'] for m in ms if m.get('source')=='ULS');cb=next(m['crown_base_height_m'] for m in ms if m.get('source')=='TLS')
 pts=[]
 for f in sorted(D.glob(stem+'*.laz')):
  l=laspy.read(f);xyz=l.xyz-p;pts.append(xyz[(xyz[:,2]>.03)&(xyz[:,2]<h+.45)][:,[0,2,1]])
 p=np.vstack(pts);q,idx=np.unique(np.rint(p/.075).astype('i'),axis=0,return_index=True);p=p[idx].astype('f')
 # Point-surface upper-bound test: one solid-angle sample per genuine occupied 14cm voxel.
 dx=.14;org=p.min(0)-.5;idx=np.rint((p-org)/dx).astype('i');dim=idx.max(0)+4;idx1=np.ravel_multi_index(idx.T,dim)
 unique,inv,n=np.unique(idx1,return_inverse=True,return_counts=True);ctr=np.array([np.bincount(inv,weights=v)/n for v in p.T]).T
 H=np.zeros(dim,'f');H.flat[unique]=1-np.exp(-.34*n);volume=gf(H,.75)
 grads=np.gradient(volume);grid=np.array(np.unravel_index(unique,dim)).T;normal=-np.array([g[tuple(grid.T)] for g in grads]).T;normal/=np.maximum(.014,np.linalg.norm(normal,axis=1)[:,None])
 def ray(d):
  tau=0
  for t in np.arange(.14,6.,.22):
   ix=np.clip(np.rint((ctr+t*d-org)/dx).astype('i'),0,dim-1);tau+=volume[tuple(ix.T)]*.88
  return np.exp(-tau)
 dirs=np.array([[np.cos(a)*.86,.50,np.sin(a)*.86] for a in np.arange(4)*np.pi/2]);sun=np.array([ray(d) for d in dirs]).T
 sky=np.array([ray(np.array(d)) for d in [[0,1,0],[.74,.67,0],[-.74,.67,0],[0,.67,.74],[0,.67,-.74]]]).mean(0)
 radii=np.clip(.068+.019*np.sqrt(n),.074,.142);wood=ctr[:,1]<cb-.55
 # 16B per measured sample. Distances and exposure are proxies, not measured needle colour or radius.
 rec=np.empty(len(ctr),dtype=[('xyz','<i2',(3,)),('r','u1'),('wood','u1'),('n','i1',(3,)),('sky','u1'),('sun','u1',(4,))]);rec['xyz']=np.rint(ctr/h*24000).astype('i2');rec['r']=np.rint(radii/h*30000).clip(1,255);rec['wood']=255*wood;rec['n']=np.rint(normal*127);rec['sky']=np.rint(sky*255);rec['sun']=np.rint(sun*255);arrays.append(rec);counts.append(len(rec))
data=b'SPL1'+struct.pack('<2I',*counts)+b''.join(a.tobytes() for a in arrays)
(out/'samples.bin.gz').write_bytes(gzip.compress(data,6,mtime=0))
src=data
counts=struct.unpack_from('<2I',src,4);at=12;tiles=[];meta=[];ns=6;dirs=[(float(az)*np.pi/4,float(el)*np.pi/180) for el in (0,31,62) for az in range(8)]
typ=[('xyz','<i2',(3,)),('r','u1'),('wood','u1'),('n','i1',(3,)),('sky','u1'),('sun','u1',(4,))]
for n in counts:
 f=np.frombuffer(src,offset=at,count=n,dtype=typ);at+=16*n
 p=f['xyz'].astype('f')/24000-np.array([0,.5,0]);r=f['r'].astype('f')/30000;normal=f['n'].astype('f')/127;ambient=f['sky'].astype('f')/255;sun=f['sun'].astype('f')/255
 direct=np.array([[.866*np.cos(aa),.5,.866*np.sin(aa)] for aa in np.arange(4)*np.pi/2])
 mom=sun*np.clip(.53+.50*normal@direct.T,.14,1.);dc=ambient;dx=mom[:,0]-mom[:,2];dz=mom[:,1]-mom[:,3]
 colour=np.stack([dc,.5+.5*dx,.5+.5*dz],axis=-1)
 for az,el in dirs:
  F=np.array([np.cos(az)*np.cos(el),np.sin(el),np.sin(az)*np.cos(el)]);U=np.array([-np.sin(az),0,np.cos(az)]);V=np.cross(U,F)
  uu=p@U;vv=p@V;zz=p@F;cuts=np.quantile(zz,np.linspace(0,1,ns+1))
  for j in range(ns):
   ids=np.flatnonzero((zz>=cuts[j])&((zz<=cuts[j+1]) if j==ns-1 else (zz<cuts[j+1])))
   u=uu[ids];v=vv[ids];z=zz[ids];meanZ=z.mean()
   # Pixel pitch 0.054m on a 24m exemplar; project native survey samples before alpha filtering.
   pp=.00225;u0=u.min()-.012;v0=v.min()-.012;ww=int(np.ceil((u.max()+.012-u0)/pp))+2;hh=int(np.ceil((v.max()+.012-v0)/pp))+2
   fx=(u-u0)/pp;fy=(v-v0)/pp;i=np.rint(fx).astype(int);l=np.rint(fy).astype(int);rr=r[ids]/pp
   # Multisample the nearest real dot along each small incident light/view ray;
   # average its radiance only AFTER visibility, never blend a bright crown point through a front bough.
   S=3;aw,ah=ww*S,hh*S;off=np.arange(-9,10);owner=np.full(aw*ah,-1,'i');buf=np.full(aw*ah,-100.,'f')
   xx=(fx+.5)*S-.5;yy=(fy+.5)*S-.5;ix=np.rint(xx).astype('i');iy=np.rint(yy).astype('i')
   radar=rr*S;order=np.argsort(z)
   for dx0 in off:
    for dy0 in off:
     u1=ix+dx0;v1=iy+dy0
     ok=(u1>=0)&(v1>=0)&(u1<aw)&(v1<ah)&((u1-xx)**2+(v1-yy)**2<radar**2*.98)
     kk=order[ok[order]];idx=v1[kk]*aw+u1[kk];zzp=z[kk].astype('f')
     np.maximum.at(buf,idx,zzp)
   for dx0 in off:
    for dy0 in off:
     u1=ix+dx0;v1=iy+dy0
     ok=(u1>=0)&(v1>=0)&(u1<aw)&(v1<ah)&((u1-xx)**2+(v1-yy)**2<radar**2*.98)
     kk=np.flatnonzero(ok);idx=v1[kk]*aw+u1[kk];ok2=z[kk].astype('f')==buf[idx];owner[idx[ok2]]=ids[kk[ok2]]
   field=np.zeros((aw*ah,4),'f');has=owner>=0;field[has,0]=1;field[has,1:]=colour[owner[has]]
   tile=field.reshape(hh,S,ww,S,4).mean((1,3));A=tile[:,:,0].flatten();C=tile[:,:,1:].reshape(-1,3)
   # A slope and intercept restore direct visibility separately from diffuse sky using actual samples for this slice.
   obs=ambient[ids];actual=mom[ids].mean(1);slope=np.mean((obs-obs.mean())*(actual-actual.mean()))/max(1e-6,obs.var());intercept=actual.mean()-slope*obs.mean()
   # 3x3 coarse vertex relief in the physical depth layer.
   depths=[]
   for y in (0,.5,1):
    for x in (0,.5,1):
     w=np.exp(-np.minimum(75,((fx/ww-x)**2+(fy/hh-y)**2)*46))
     depths.append(float(z@w/w.sum()) if w.sum()>.03 else meanZ)
   tile=np.stack([A,C[:,0],C[:,1],C[:,2]],axis=-1).reshape(hh,ww,4)
   tiles.append((np.rint(np.clip(tile,0,1)*63)*255/63).astype('u1'))
   meta.append([u0,v0,pp*(ww-1),pp*(hh-1),*depths,slope,intercept])
# Face-level assets allow static caching of only genuinely visible angular sectors. No extra network before entry.
manifest=[]
for key in range(2*len(dirs)):
 lo=key*ns;subset=tiles[lo:lo+ns];mt=meta[lo:lo+ns];width=1024;cx=1;cy=1;line=0;xy=[]
 for tile in subset:
  h,w=tile.shape[:2]
  if cx+w+2>width:cx=1;cy+=line+2;line=0
  xy.append((cx,cy));cx+=w+2;line=max(h,line)
 height=cy+line+2;img=np.zeros((height,width,4),'u1');m=[]
 for k,(x,y) in enumerate(xy):
  tile=subset[k];h,w=tile.shape[:2];img[y:y+h,x:x+w]=tile;m.append([*mt[k],(x+.5)/width,(y+.5)/height,(w-1)/width,(h-1)/height])
 raw=b'FACE'+struct.pack('<4I',width,height,key,ns)+np.array(m,'<f4').tobytes()+img.tobytes();data=gzip.compress(raw,6,mtime=0);(out/f'crown-{key:02}.bin.gz').write_bytes(data);manifest.append([key,width,height,len(data)])
import json
(out/'view-sizes.json').write_text(json.dumps(manifest));print('faces',len(manifest),'total gzip',sum(m[3] for m in manifest),'range',min(m[3] for m in manifest),max(m[3] for m in manifest),flush=True)
