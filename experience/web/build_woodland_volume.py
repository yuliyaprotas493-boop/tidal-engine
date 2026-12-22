"""Bake four optical slices along each axis of eight local boreal stands.
These are generated, illustrative trees, not imagery or surveyed tree data.
Run: python build_woodland_volume.py path/to/new/woodland.webp
"""
from pathlib import Path
import sys
import numpy as np
from scipy.ndimage import gaussian_filter
from PIL import Image

N, SLICES, VARIANTS = 64, 4, 8

def grove(k):
    rng=np.random.default_rng(49117+k)
    y,z,x=np.mgrid[0:N,0:N,0:N].astype('f')
    n=rng.normal(size=x.shape).astype('f')
    noise=.25*n+1.85*gaussian_filter(n,.83)+3.2*gaussian_filter(n,1.7)
    dist=np.full_like(x,-2)
    pigment=np.zeros_like(x)
    def puff(cx,cy,cz,rx,ry,rz,hue,wood=False):
        def band(c,r): return slice(max(0,int(c-r*1.6)-1),min(N,int(c+r*1.6)+2))
        sub=np.s_[band(cy,ry),band(cz,rz),band(cx,rx)]
        q=1-((x[sub]-cx)/rx)**2-((y[sub]-cy)/ry)**2-((z[sub]-cz)/rz)**2
        q+=noise[sub]*(.04 if wood else .58)
        ins=q>dist[sub]
        dist[sub][ins]=q[ins];pigment[sub][ins]=hue
    frac=((.60,.21),(.29,.47),(.32,.23),(.59,.23))[k%4]
    for i in range(26):
        az=i*2.39996+rng.uniform(-.27,.27)
        r=24*np.sqrt(i/26)
        cx,cz=N*.5+np.cos(az)*r,N*.5+np.sin(az)*r
        h=rng.uniform(30,55)*(1-.15*r/24)
        width=h*rng.uniform(.12,.19)
        sp=rng.choice(3,p=(*frac,1-sum(frac)))
        hue=rng.uniform(.04,.19) if sp!=2 else rng.uniform(.60,.87)
        puff(cx,h*.49,cz,.66,h*.50,.66,.03,True)
        if sp==0:
            for j in range(64):
                t=(j+.4)/65; theta=j*2.40+i
                rad=width*(1-t)**.72
                # Conifer whorls progressively droop and widen down the crown.
                bx=cx+np.cos(theta)*rad*.54;bz=cz+np.sin(theta)*rad*.54
                puff(bx,h*(.11+.87*t),bz,rad*.54+.36,h*(.06+.065*(1-t)),rad*.55+.35,hue)
        else:
            base=.41 if sp==1 else .26
            for j in range(38):
                t=(j+.5)/38;theta=j*2.4+i
                rad=width*np.sin(np.pi*(.10+.85*t))**.64*(1.13 if sp==1 else .96)
                bx=cx+np.cos(theta)*rad*rng.uniform(.40,.81);bz=cz+np.sin(theta)*rad*rng.uniform(.4,.81)
                puff(bx,h*(base+(.97-base)*t),bz,width*rng.uniform(.37,.77),
                     h*rng.uniform(.043,.105),width*rng.uniform(.34,.78),hue)
    solid=np.clip((dist+.08)*2.7,0,1)
    # No clipping wall at the atlas footprint.
    edge=np.minimum.reduce([x,z,63-x,63-z])
    solid*=np.clip((edge-1)/2,0,1)
    # Hemispherical occlusion proxy: vertically and obliquely shaded crown
    # interiors. No baked azimuth or geographical measurements are encoded.
    occ=np.zeros_like(solid)
    for step,weight in [(2,.36),(5,.31),(10,.21),(16,.12)]:
        layer=np.zeros_like(solid);layer[:-step]=solid[step:]
        occ+=weight*gaussian_filter(layer,(.3,step*.40,step*.40),mode='constant')
    sky=np.clip(.31+.46*(1-occ)+.14*y/64+.07*noise,0,1)
    # In the horizontal plane, estimate the open hemispheres around each
    # occupied voxel. The shader can relight either side as the sun rotates.
    cloud=gaussian_filter(solid,1.25,mode='constant')
    def obscured(axis):
        sm=np.zeros_like(solid)
        for q,wt in [(1,.32),(3,.34),(6,.23),(10,.11)]:
            sm+=wt*(np.roll(cloud,-q,axis)-np.roll(cloud,q,axis))
        return -.95*sm
    return solid,sky,pigment,obscured(2),obscured(1)

def build():
    output=np.zeros((10*N+1,12*N,4),'uint8')
    for k in range(VARIANTS):
        a,b,c,dx,dz=grove(k)
        for axis,component in enumerate((2,0,1)):
            for sl,section in enumerate([*np.array_split(np.arange(N),SLICES),np.arange(N)]):
                cut=[slice(None)]*3;cut[component]=slice(section[0],section[-1]+1);cut=tuple(cut)
                w=a[cut]
                # Prefer the visible shell of the vegetation to averaging the
                # deep centre of a tree into every pixel of its outer crown.
                trans=np.cumprod(1-w,axis=component)
                rev=np.flip(np.cumprod(1-np.flip(w,axis=component),axis=component),axis=component)
                front=np.roll(trans,1,axis=component);back=np.roll(rev,-1,axis=component)
                ix=[slice(None)]*3;ix[component]=0;front[tuple(ix)]=1
                ix[component]=-1;back[tuple(ix)]=1
                sw=w*(front+back)*.5
                cov=1-np.prod(1-w,axis=component);den=np.maximum(.001,sw.sum(component))
                def mean(f): return (sw*f[cut]).sum(component)/den
                lum=np.clip((mean(b)-.22)*1.36,0,1)
                # Store true coverage separately. The three colour channels
                # are premultiplied so texture filtering cannot black-line
                # the crown edges: R combines ambient exposure/autumn tint,
                # G/B are the two horizontal directional visibility moments.
                tone=.50*lum+.50*mean(c)
                tile=np.stack([tone*cov,(.5+.5*mean(dx))*cov,(.5+.5*mean(dz))*cov,cov],axis=-1)
                tile=np.round(np.clip(tile,0,1)*[14,8,8,8])*(255/np.array([14,8,8,8]))
                i=(k*3+axis)*(SLICES+1)+sl;row,col=divmod(i,12)
                # Header row: conservative UV hull for this volume slice.
                # Include two texels for mip support and quantisation.
                yy,xx=np.where(cov>.08)
                if len(xx):
                    low=np.maximum(0,np.array([xx.min(),yy.min()])-2)/63
                    high=np.minimum(63,np.array([xx.max(),yy.max()])+2)/63
                    bounds=np.r_[np.floor(255*low),np.ceil(255*high)]
                else: bounds=[127,127,127,127]
                output[0,i]=bounds
                output[1+row*N:1+(row+1)*N,col*N:(col+1)*N]=np.round(tile[::-1]).astype('uint8')
    return Image.fromarray(output)
def save(image, path):
    path=Path(path)
    if path.suffix.lower() not in ('.webp','.png'):
        raise ValueError('Choose .webp (runtime) or .png (offline inspection).')
    with path.open('xb') as f:
        if path.suffix.lower()=='.webp': image.save(f,format='WEBP',lossless=True,method=6,exact=True)
        else: image.save(f,format='PNG',optimize=True)
if __name__=='__main__': save(build(),sys.argv[1])
