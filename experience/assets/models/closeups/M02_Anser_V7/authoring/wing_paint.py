"""Original matte outer/underside pigment. No sampled photographs or imported assets."""
from pathlib import Path
import numpy as np
from PIL import Image
w,h=1024,1024
u,v=np.meshgrid((np.arange(w)+.5)/w,1-(np.arange(h)+.5)/h)
s=np.clip((u-.02)/.96,0,1)
above=v>.5
q=np.clip((v-.018-.5*above)/.464,0,1)
def ramp(a,b,t):
 x=np.clip((t-a)/(b-a),0,1);return x*x*(3-2*x)
near=(1-ramp(.0,.27,s))
root=np.where(above[...,None],np.array([126,112,97]),np.array([142,126,108]))
paper=np.where(above[...,None],np.array([124,115,103]),np.array([126,119,110]))
c=paper+(root-paper)*near[...,None]
# A paler inner covert panel blends from the ventral chest; brown front edge and
# shadow on long flight feathers remain legible without high-contrast seams.
a=(1-ramp(.46,.92,s))*ramp(.10,.35,q)*(1-ramp(.69,.99,q))
c+=(10*a*(~above))[...,None]
c-=((9*ramp(.40,1,s)+21*ramp(.61,1,q)+8*(1-ramp(.01,.14,q)))*(1-.35*above))[...,None]
# Broad tones over the lower wing, low contrast; motifs break between regions.
r=q*(7.5+2.3*s)+.29*np.sin(s*9)+.14*np.cos(21*s+2.5*q)
arc=.26*np.cos(2*np.pi*(24*s-2.5*q+.5*np.floor(r)+.18*np.sin(33*s)))
band=(r+arc)%1
grain=np.random.default_rng(4801).normal(0,.72,s.shape)
edge=np.exp(-((band-.89)/.049)**2)-.52*np.exp(-((band-.79)/.081)**2)
mid=np.sin(s*51+q*24)+.47*np.sin(s*133-q*19)+.25*np.sin(s*714+q*60)
mark=edge*(1.65+1.1*np.sin(43*s+12*q)**2)*(ramp(.035,.16,q))*(1-ramp(.8,.99,q))
c+=((2.10*mid+mark+grain)*(1-.48*near))[...,None]
# A soft charcoal falloff at the trailing band, not an all-over feather motif.
aft=(~above)*ramp(.46,.72,q)*ramp(.12,.35,s)
c-=((18.0*ramp(.60,.96,q)+7.5*ramp(.49,.84,s))*aft)[...,None]
arc_glint=np.exp(-((band-.84)/.19)**2)-.56*np.exp(-((band-.64)/.21)**2)
c+=(arc_glint*(6.0+2.1*np.sin(s*33+q*7)**2)*aft*(1-.65*ramp(.82,1,q)))[...,None]
Image.fromarray(np.uint8(np.clip(c,0,255))).save(Path(__file__).with_name('wing_field.png'),optimize=True)
