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

def grove(k, records=None):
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
        if records is not None: records[k].append((cx,cz,h,width,sp))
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

def groves(records):
    output=np.zeros((10*N+1,12*N,4),'uint8')
    for k in range(VARIANTS):
        a,b,c,dx,dz=grove(k, records)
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

def single(k):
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
    for i in range(1):
        cx,cz,h,width,sp=32,32,52,10,k//2
        hue=(.09,.14,.73)[sp];wood=.035
        def limb(p,q,r0,r1):
            v=np.array(q)-p;steps=max(1,int(np.ceil(np.linalg.norm(v)/1.6)))
            for m in range(steps+1):
                t=m/steps;c=p+v*t;w=r0+(r1-r0)*t
                puff(c[0],c[1],c[2],w,max(w,.90),w,wood,True)
        def tip(az,r,y,ox=0,oz=0):
            return np.array((cx+ox+np.cos(az)*r,y,cz+oz+np.sin(az)*r))
        lean=rng.uniform(-1.7,1.7,2);limb(tip(0.,0.,1.),tip(0.,0.,h,lean[0],lean[1]),.95,.40)
        if sp==0:
            # Spruce: upper branches rise, lower branchlets droop in distinct whorls.
            for tier in range(10):
                t=(tier+.45)/10.;branchY=h*(.14+.83*t);r=width*(1.-t)**.69
                phase=rng.uniform(0,6.28)
                for arm in range(6):
                    theta=arm*1.0472+phase+rng.uniform(-.17,.17)
                    length=r*rng.uniform(.72,1.16); baseY=branchY+rng.uniform(-.6,.6)
                    limb(tip(theta,0,baseY),tip(theta,length*.86,baseY-1.3*(1-t)),.7,.36)
                    for u in (.29,.51,.72,.92):
                        c=tip(theta,length*u,baseY-2.0*u*(1-t)+t*u)
                        puff(c[0],c[1],c[2],1.+r*(.15+.13*(1-u)),1.0+1.6*(1-t)*(1.-.46*u),1.+r*(.15+.13*(1-u)),hue+rng.uniform(-.025,.03))
                    c=tip(theta,length,baseY-2.4*(1.-t));puff(c[0],c[1],c[2],.8,1.8-.7*t,.8,hue)
        elif sp==1:
            # Scots pine: open trunk, irregular broad foliage pads on separated limbs.
            for arm in range(14):
                t=(arm+.3)/14;theta=arm*2.4+.28*rng.normal()
                ys=h*(.43+.45*t);rr=width*(.42+.66*np.sin(np.pi*(.23+.72*t)))*rng.uniform(.78,1.2)
                start=tip(theta,.25,ys);mid=tip(theta,rr*.57,ys+1);end=tip(theta,rr,ys+4+rng.uniform(-.4,2.5))
                limb(start,mid,.78,.55);limb(mid,end,.59,.34)
                for j in range(4):
                    c=end+rng.normal(0,1.45,3);puff(c[0],c[1],c[2],rng.uniform(2,3.6),rng.uniform(1,1.9),rng.uniform(1.9,3.2),hue+rng.uniform(-.025,.025))
        else:
            # Birch: slender forks and loose hanging shoots, asymmetry from actual limbs,
            # not from cutting holes in a ready-made ellipsoid.
            for arm in range(19):
                t=(arm+.5)/19;theta=arm*2.40+rng.uniform(-.23,.23);ys=h*(.23+.68*t)
                rr=width*np.sin(np.pi*(.10+.82*t))**.75*rng.uniform(.78,1.13)
                start=tip(theta,.3,ys);mid=tip(theta,rr*.46,ys+4);end=tip(theta,rr,ys+7-3*t)
                limb(start,mid,.69,.46);limb(mid,end,.50,.29)
                for sign in [-1,1]:
                    twig=tip(theta+sign*.23,rr*1.15,ys+4.8-2*t)
                    limb(end,twig,.45,.25)
                    for j in range(5):
                        c=twig+rng.normal(0,1.4,3);c[1]+=(j-2)*.7
                        puff(c[0],c[1],c[2],rng.uniform(1.2,2.6),rng.uniform(1.4,2.8),rng.uniform(1.1,2.4),hue+rng.uniform(-.05,.065))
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


from PIL import ImageDraw
from scipy.ndimage import affine_transform

def build():
    records=[[] for _ in range(8)]
    atlas=np.asarray(groves(records))
    out=np.zeros((770,768,4),'uint8');out[0]=atlas[0];out[2:642]=atlas[1:]
    for k in range(8):
     for i,(cx,cz,h,w,sp) in enumerate(records[k]):
      idx=2*(26*k+i);out[1,idx]=np.round(np.r_[cx/64,cz/64,h/64,1]*255)
      out[1,idx+1]=np.round(np.r_[w/64,sp/2,((i*13+k*37)%93)/92,1]*255)
    for k in range(6):
     a,b,c,dx,dz=single(k)
     for vi,angle in enumerate([0,30,60,90]):
      th=np.deg2rad(angle);cs=np.cos(th);sn=np.sin(th)
      mat=np.array([[cs,sn,0],[-sn,cs,0],[0,0,1.]])
      delta=np.array([26,32,32])-mat@np.array([32,32,32])
      def warp(x):return affine_transform(x,mat,offset=delta,order=1,mode='constant')
      fields=np.array([warp(x) for x in [a,b,c,dx,dz]])
      fill=fields[0];tr=np.cumprod(1-fill,axis=1)
      wt=fill*np.roll(tr,1,axis=1);wt[:,0]=fill[:,0];den=np.maximum(.001,wt.sum(1))
      cov=1-np.prod(1-fill,axis=1)
      dec=lambda channel:(wt*fields[channel]).sum(1)/den
      tone=np.clip((dec(1)-.23)*1.53,0,1)
      tile=np.stack([tone*cov,(.5+.5*dec(3))*cov,(.5+.5*dec(4))*cov,cov],axis=-1)
      tile=np.round(np.clip(tile,0,1)*[14,8,8,8])*(255/np.array([14,8,8,8]))
      idx=k*4+vi;row,col=divmod(idx,12);out[642+row*64:706+row*64,col*64:(col+1)*64]=np.round(tile[::-1]).astype('uint8')
      yy,xx=np.where(cov>.08);lo=np.maximum(0,np.array([xx.min(),yy.min()])-2)/63;hi=np.minimum(63,np.array([xx.max(),yy.max()])+2)/63
      out[0,120+idx]=np.r_[np.floor(255*lo),np.ceil(255*hi)]
    im=out; heads=im[1].copy()
    for k in range(8):
     rec=[heads[2*(26*k+i)].astype(float)[:3]*64/255 for i in range(26)]
     for i,pt in enumerate(rec):
      slopes=np.zeros(4);xp,zp,h=pt
      for j,(x,z,hi) in enumerate(rec):
       if j==i:continue
       vec=np.array([x-xp,z-zp]);r=np.linalg.norm(vec)
       if r<.1:continue
       width=heads[2*(26*k+j)+1,0]/255*64
       slope=max(0,(.87*hi-.60*h))/max(1,r-.28*width)
       align=np.maximum(0,np.array([vec[0],vec[1],-vec[0],-vec[1]])/r)
       slopes=np.maximum(slopes,slope*align**3.2)
      im[0,150+26*k+i]=np.rint(np.minimum(254,np.arctan(slopes)/np.pi*510)).astype(np.uint8)
    src=Image.fromarray(im)
    out=Image.new('RGBA',(768,834));out.paste(src,(0,0))
    for sp in range(3):
     for var in range(4):
      rng=np.random.default_rng(8293+17*var+53*sp);im=Image.new('RGBA',(256,256));d=ImageDraw.Draw(im);sc=4
      def line(a,b,g,w):
       d.line(tuple(sc*s for s in [*a,*b]),fill=(g,g,g,255),width=max(1,round(w*sc)))
      def bend(u):
       return np.array([1+61*u,32+(.8+var*.4)*np.sin(u*4.3+var)+5*(u-.38)**2])
      def leaf(x,v,g):
       side=np.array([-v[1],v[0]]);ps=[]
       for t in np.linspace(0,1,19):
        width=(.86*np.sin(np.pi*t)**.67)*(1-.52*t)*(.86 if len(ps)%2 else 1.);
        ps.append(x+t*v+side*.43*width)
       for t in np.linspace(1,0,19):
        width=np.sin(np.pi*t)**.67*(1-.50*t)*(.87 if len(ps)%2 else 1.);
        ps.append(x+t*v-side*.39*width)
       d.polygon([(round(sc*a),round(sc*b)) for a,b in ps],fill=(g,g,g,255))
       line(x,x+v*.71,min(228,g+9),.15)
      for j in range(12):
       line(bend(j/12.),bend((j+1)/12.),int(72+33*j/12.),.78-.48*j/12.)
      if sp==2:
       # Alternate serrate leaves on individual petioles, not opposite fishbones.
       for j in range(8):
        t=(j+rng.uniform(.24,.78))/8;p=bend(t);sign=-1 if j%2 else 1
        ang=sign*rng.uniform(.67,1.75)+.14*np.sin(5*t);axis=np.array([np.cos(ang),np.sin(ang)])
        q=p+axis*rng.uniform(1.6,3.8);r=int(rng.integers(89,211))
        line(p,q,113,.37);leaf(q,axis*rng.uniform(6.6,10)*(1-.30*t),r)
      elif sp==0:
       # Short radial spruce needles around one ramifying shoot; desynchronised sides.
       for base,az,ll in [(.04,-.76,31),(.18,.66,29),(.44,-.37,23),(.69,.28,16)]:
        p=bend(base);v=np.array([np.cos(az),np.sin(az)])*ll
        line(p,p+v,105,.54)
        for j in range(50):
         t=rng.uniform(.02,.97);q=p+v*t;phi=j*2.39996+var
         axis=np.array([np.cos(az)*.36-np.sin(az)*np.cos(phi),np.sin(az)*.36+np.cos(az)*np.cos(phi)])
         r=int(rng.integers(82,208));line(q,q+axis*rng.uniform(2.7,6.9)*(1-.35*t),r,.42)
      else:
       # Scots pine: needle pairs emerge in fascicles, clustered at shoot ends.
       for t,az,ll in [(.09,-.75,25),(.19,.70,24),(.44,-.38,20),(.69,.23,16)]:
        p=bend(t);v=np.array([np.cos(az),np.sin(az)])*ll;line(p,p+v,92,.59)
        for j in range(19):
         u=rng.uniform(.29,.98);q=p+v*u;angle=az+rng.uniform(-1.15,1.15)
         for da in (0,rng.uniform(.11,.29)):
          w=angle+da;wdir=np.array([np.cos(w),np.sin(w)]);r=int(rng.integers(91,203));line(q,q+wdir*rng.uniform(5.5,12.0),r,.44)
      a=np.array(im.resize((64,64),Image.Resampling.LANCZOS));a[:,:,:3]=np.rint(a[:,:,:3]/51)*51
      # Preserve all texels on the appropriate side of the runtime alpha cutoff.
      x=a[:,:,3].copy();a[:,:,3]=np.where(x<82,np.rint(x/40)*40,np.maximum(83,np.rint(x/43)*43)).clip(0,255);a[a[:,:,3]==0,:3]=0
      out.paste(Image.fromarray(a),((sp*4+var)*64,770))
    return out

if __name__=='__main__': save(build(),sys.argv[1])
