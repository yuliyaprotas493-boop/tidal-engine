"""Reproducible original UV paint. Photos inform plumage, no image sampling."""
from pathlib import Path
from PIL import Image
import numpy as np
P=Path(__file__).resolve().parent
old=np.array(Image.open(P/'plumage.png').convert('RGB').resize((2048,1536),Image.Resampling.BICUBIC),dtype=np.float32)
H,W=old.shape[:2]
Y,X=np.ogrid[:H,:W];U=X/(W-1);V=1-Y/(H-1);MET=U*.656-.286;A=(V-.5)*2*np.pi
rng=np.random.default_rng(94)
def smooth(a,b,t):
 q=np.clip((t-a)/(b-a),0,1);return q*q*(3-2*q)
luma=np.zeros((H,W),np.float32);height=np.zeros_like(luma);white_jit=np.zeros_like(luma);coverage=np.zeros_like(luma)
# Overlap tapered, staggered feather tips. Adjacent follicles have correlated flow,
# but no repeated grid or independent random bristles. Everything is in the bird's UV space.
for yc in np.arange(-.013,1.025,.0117):
 for xc in np.arange(.797,1.005,.0058):
  shift=rng.uniform(-.0039,.0039)
  x0=xc+shift;y0=yc+rng.uniform(-.0065,.0065)
  h=rng.uniform(.0048,.0100);l=rng.uniform(.0039,.0091)
  idx=np.arange(max(0,int((x0-l*2)*W)),min(W,int((x0+l*2)*W)+1));idy=np.arange(max(0,int((y0-h*2)*H)),min(H,int((y0+h*2)*H)+1))
  if idx.size==0 or idy.size==0:continue
  b=(idx[None,:]/(W-1)-x0)/l
  a=(idy[:,None]/(H-1)-y0)/h - b*(.37*np.sin((y0-.5)*2*np.pi))
  q=a*a*(1+.45*np.clip(-b,0,1))+b*b
  mask=np.exp(-2.7*q)*np.clip((2.0-q),0,1)
  tips=np.exp(-23*(b+.60)**2-2.8*a*a)
  ridge=np.exp(-10*a*a-1.65*b*b)
  fibers=np.sin(24*a+6.5*b+2.5*np.abs(a)*b)*ridge
  zz=np.ix_(idy,idx)
  coverage[zz]+=mask
  luma[zz]+=rng.uniform(-9,3)*mask+5.5*tips+1.9*fibers
  height[zz]+=.78*mask+.42*tips+.13*fibers
  white_jit[zz]+=rng.uniform(-1,1)*mask
variation=luma/np.maximum(coverage,.85)
white_jit=white_jit/np.maximum(coverage,.72)
# Irregular white feather boundary concentrated around the bill, not an airbrushed stripe.
boundary=.350-.012*np.clip(np.cos(A),0,1)+.0025*np.sin(A*7)+.0017*np.sin(A*17)+.0028*white_jit
white=smooth(-.0014,.0034,MET-boundary)
warm=np.array([115,97,81],np.float32)
pale=np.array([219,213,198],np.float32)
under=3.6*np.sin(A*2.0)-9*np.clip(np.cos(A),0,1)
cheek=8.5*np.exp(-((MET-.304)/.022)**2)*np.exp(-((np.abs(A)-1.82)/.62)**2)
tone=(1-white[...,None])*warm+white[...,None]*pale + ((under+cheek)*(1-white)+variation*(1-.40*white))[...,None]
mask=smooth(.241,.289,MET)
out=old*(1-mask[...,None])+tone*mask[...,None]
Image.fromarray(np.clip(out,0,255).astype(np.uint8)).save(P/'plumage_head_v6.png',optimize=True)
norm=np.array(Image.open(P/'plumage_micro_normal.png').convert('RGB').resize((W,H),Image.Resampling.BILINEAR),dtype=np.float32)/127.5-1
gy,gx=np.gradient(height)
norm[:,:,0]-=gx*1.58*mask
norm[:,:,1]+=gy*1.58*mask
norm/=np.maximum(.001,np.linalg.norm(norm,axis=2,keepdims=True))
Image.fromarray(np.clip((norm+1)*127.5,0,255).astype(np.uint8)).save(P/'plumage_head_normal_v6.png',optimize=True)
# Horn is baked into a separate, original UV texture. Define all stain boundaries in
# the same parametric domain as the bill's real notch and upper/lower seam.
H2,W2=512,1024
ya,xa=np.ogrid[:H2,:W2]
u=(xa+.5)/W2;v=1-(ya+.5)/H2
by=.338+.0847*u
theta=2*np.pi*v
z=np.cos(theta)
sh=np.zeros_like(by+z)
q=np.sqrt(((by-.3702)/.0064)**2+((z-.34-(by-.3702)*12)/.128)**2)
mouth=(1-smooth(.019,.075,np.abs(z)))*smooth(.343,.355,by)*(1-smooth(.411,.422,by))
def mix(a,b,x):return a*(1-x[...,None])+b*x[...,None]
horn=mix(np.array([145,102,83]),np.array([190,129,101]),smooth(.346,.392,by)+sh)
horn=mix(horn,np.array([141,96,76]),(1-smooth(-.12,.035,z))+.0*u)
horn=mix(horn,np.array([207,169,143]),smooth(.414,.419,by-.002*np.abs(np.sin(theta)))*smooth(-.37,-.14,z))
horn=mix(horn,np.array([104,65,53]),mouth*.89)
horn=mix(horn,np.array([71,42,35]),(1-smooth(.37,.83,q))*.87)
grain=(np.sin(133.2*u+4.2*z)*np.sin(209*z+2.9*np.sin(89*u)) + .41*np.sin(341*u+761*z))
Image.fromarray(np.clip(horn+1.42*grain[...,None],0,255).astype(np.uint8)).save(P/'bill_horn_v6.png',optimize=True)
