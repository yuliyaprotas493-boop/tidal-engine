"""Procedural halftone detail only; the entire V6 bill map is preserved verbatim."""
from pathlib import Path
import numpy as np
from PIL import Image
p=Path(__file__).resolve().parent
r=np.random.default_rng(708)
old=np.array(Image.open(p/'plumage_head_v6.png').convert('RGB'),dtype=np.float32)
normal=np.array(Image.open(p/'plumage_head_normal_v6.png').convert('RGB'),dtype=np.float32)/127.5-1
H,W=old.shape[:2]
def ease(a,b,x):
 t=np.clip((x-a)/(b-a),0,1);return t*t*(3-2*t)
lift=np.zeros((H,W),np.float32);pigm=lift.copy();mass=lift.copy()
for row,y in enumerate(np.arange(-.008,1.015,.011)):
 for j,x in enumerate(np.arange(.827,1.015,.0081)):
  sy=y+r.uniform(-.0034,.0034)
  sx=x+r.uniform(-.0023,.0023)+.00405*(row%2)
  L=r.uniform(.0063,.0096);R=r.uniform(.0051,.0077)
  ii=np.arange(max(0,int((sx-1.6*L)*W)),min(W,int((sx+1.6*L)*W)+1))
  jj=np.arange(max(0,int((sy-2.7*R)*H)),min(H,int((sy+2.7*R)*H)+1))
  if not len(ii) or not len(jj):continue
  along=-(ii[None,:]/(W-1)-sx)/L
  cross=(jj[:,None]/(H-1)-sy)/R
  cross=cross+np.sin((sy-.5)*2*np.pi)*(.42+.21*along)*along
  taper=.45+.55*np.sqrt(np.maximum(0,1-(along*.83-.1)**2))
  border=np.sqrt((cross/np.maximum(.45,taper))**2+(along*.83-.1)**2)
  foot=(1-ease(.78,1.06,border))*ease(-1.19,-.33,along)
  fringe=np.exp(-13*(border-.81)**2)*ease(.05,.62,along)
  shaft=np.exp(-87*cross**2)*(1-ease(.65,.97,along))*ease(-.75,.2,along)
  fine=np.sin((along-.44*np.abs(cross)+.14*cross**2)*31+r.uniform(0,6.28))*.48
  jjii=np.ix_(jj,ii)
  mass[jjii]+=foot
  pigm[jjii]+=foot*(r.uniform(-2.3,2.6)+fine*.94+3.9*shaft)+3.5*fringe*foot
  lift[jjii]+=foot*(.13+.17*shaft+.056*fine)+.16*fringe*foot
dot=pigm/np.maximum(1,mass*.88)
ly,lx=np.gradient(lift)
Y,X=np.ogrid[:H,:W];met=X/(W-1)*.656-.286;phi=(.5-Y/(H-1))*2*np.pi
fa=ease(.272,.298,met)*(1-ease(.349,.372,met))*(.72+.28*np.sin(phi)**2)
# Respect V6 colour zones, focus actual directional feather signal near cheek.
out=old+((dot-1.7+1.6*np.sin(35*met+phi*3))*fa)[...,None]
Image.fromarray(np.uint8(np.clip(out,0,255))).save(p/'plumage_head_v7.png',optimize=True)
normal[:,:,0]-=lx*(2.1*fa)
normal[:,:,1]+=ly*(2.1*fa)
normal/=np.maximum(.001,np.linalg.norm(normal,axis=2,keepdims=True))
Image.fromarray(np.uint8(np.clip((normal+1)*127.5,0,255))).save(p/'plumage_head_normal_v7.png',optimize=True)
N=512;Y,X=np.ogrid[:N,:N]
x=(X+.5)/N*2-1;y=1-(Y+.5)/N*2
ang=np.arctan2(y+.014,x-.052)
rad=np.hypot(x-.052,y+.014)
threads=np.zeros_like(rad)
for i in range(9,85,7):
 threads+=np.sin(i*ang-16*rad+r.uniform(0,6.28))*(.75 if i<51 else .43)
iris=np.array([44.,31.,23.])[None,None,:]+((1.35+1.05*ease(.41,.64,rad))*threads+2.0*np.sin(ang*6+rad*16)-8*ease(.72,.97,rad))[...,None]
pupil=np.array([14.5,10.8,8.2])[None,None,:]
u=ease(.425,.493,rad)
c=pupil*(1-u[...,None])+iris*u[...,None]
c+=r.normal(0,.42,rad.shape)[...,None]
Image.fromarray(np.uint8(np.clip(c,0,255))).save(p/'iris_v7.png',optimize=True)
