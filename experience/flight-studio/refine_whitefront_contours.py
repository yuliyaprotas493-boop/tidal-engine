"""Offline adult greater white-fronted goose contour/pigment pass.
Usage: python refine_whitefront_contours.py PREVIOUS.glb NEW.glb
Alter no rig, animation, other LOD, research record or runtime shader. Never
infer individual 3104’s plumage from an artist’s representative adult.
"""
import argparse, hashlib, json, struct
from io import BytesIO
from pathlib import Path
import numpy as np
from PIL import Image, JpegImagePlugin
from scipy.ndimage import gaussian_filter, percentile_filter, zoom
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import connected_components
from core import read, arr

SOURCE = "ba6b3fa5b87df0309df549f9262a644cb5c1295538936cafd5a07f630523bbb8"

def S(lo, hi, x):
    t = np.clip((x-lo)/(hi-lo), 0, 1)
    return t*t*(3-2*t)

def inner_vanes(g,b):
    p=next(p for p in g['meshes'][0]['primitives'] if g['materials'][p['material']]['name']=='Plumage / feather vane atlas');A=p['attributes']
    v=arr(g,b,A['POSITION']);norm=arr(g,b,A['NORMAL']);j=arr(g,b,A['JOINTS_0']);w=arr(g,b,A['WEIGHTS_0']);ix=arr(g,b,p['indices']).reshape(-1,3)
    sk=g['skins'][0]['joints'];n,lab=connected_components(coo_matrix((np.ones(ix.size),(ix.ravel(),ix[:,[1,2,0]].ravel())),shape=(len(v),len(v))),directed=False)
    v0=v.copy();norm0=norm.copy();cnt={}
    for k in range(n):
     ids=np.flatnonzero(lab==k);names=set(g['nodes'][sk[z]]['name'] for z in np.unique(j[ids][w[ids]>.001]))
     primary=next((int(a[5:7]) for a in names if a.startswith('remex') and '_base' in a),None)
     if primary is not None and primary<6:cols=9;amount=(1-.12*primary)
     elif primary is None and len(ids)==40 and any(('wing.' in a or 'hand.' in a) for a in names):cols=5;amount=1.
     else:continue
     u=v0[ids].reshape(-1,cols,3);row=len(u);m=cols//2;center=u[:,m:m+1,:].copy();new=u.copy()
     for r in range(1,row-1):
      t=r/(row-1)
      if t<=.52:continue
      # Shift the transverse sections towards the tip so a lifted distal sheet
      # stays broad longer. Leave the shaft centre fixed: leading and trailing
      # barbs sweep away from the spike, not translated bodily along the bone.
      # The terminal row stays the original endpoint; resulting cap is rounded.
      bnd=(np.abs((np.arange(cols)-m)/m)**.92)[:,None]
      f=np.clip((t-.50)/.50,0,1)
      sh=amount * min(.64,1.04*f*f)
      dv=u[r]-center[r]
      new[r]=u[r]+bnd*(center[-1]-center[r])*sh+dv*(amount*.84*f**1.6)
     v[ids]=new.reshape(-1,3)
     cnt[('secondary' if primary is None else 'inner-primary')]=cnt.get(('secondary' if primary is None else 'inner-primary'),0)+1
    # Reconstruct the changed neighbourhood only. Orient against original normal,
    # keep zero-area e.g. the authored degenerate five-fold tip rows safely intact.
    change=np.any(v!=v0,axis=1);nz=change[ix].any(axis=1);near=np.unique(ix[nz]);ns=np.zeros_like(v)
    e=np.cross(v[ix[:,1]]-v[ix[:,0]],v[ix[:,2]]-v[ix[:,0]])
    for a in range(3):np.add.at(ns,ix[:,a],e)
    l=np.linalg.norm(ns[near],axis=1);good=near[l>1e-9];ns[good]/=np.linalg.norm(ns[good],axis=1)[:,None];flip=(ns[good]*norm0[good]).sum(1)<0;ns[good[flip]]*=-1
    # Retain fine authored shading: transport each shading normal by the change of
    # geometric tangent-space normal, not by replacing the underlying smooth field.
    n0=np.zeros_like(v);e0=np.cross(v0[ix[:,1]]-v0[ix[:,0]],v0[ix[:,2]]-v0[ix[:,0]])
    for a in range(3):np.add.at(n0,ix[:,a],e0)
    lz=np.linalg.norm(n0[good],axis=1);good=good[lz>1e-9];n0[good]/=np.linalg.norm(n0[good],axis=1)[:,None];flip=(n0[good]*norm0[good]).sum(1)<0;n0[good[flip]]*=-1
    upd=norm0[good]+ns[good]-n0[good];upd/=np.linalg.norm(upd,axis=1)[:,None];norm[good]=upd
    assert np.isfinite(v).all() and np.isfinite(norm).all() and cnt=={'inner-primary':12,'secondary':28},cnt
    for name,vs in [('POSITION',v),('NORMAL',norm)]:
     a=g['accessors'][A[name]]
     if 'min' in a:a['min']=vs.min(0).astype(float).tolist();a['max']=vs.max(0).astype(float).tolist()

def ventral_barring(g,b):
    v=g['bufferViews'][g['images'][1]['bufferView']];j=v['byteOffset'];n=v['byteLength']
    im=Image.open(BytesIO(b[j:j+n]));w,h=im.size;orig=np.asarray(im).astype('f4');rgb=orig.copy()
    # Work on one continuous ventral swatch across the image seam; no seam down the belly.
    m=int(h*.31);xx=int(w*.70);iy=np.arange(-m,m+1)%h;patch=orig[iy,:xx,:];uu=np.arange(xx)[None,:]/w;vv=np.arange(-m,m+1)[:,None]/h
    # Opening with a transverse crop would smear the cream vent: recover the
    # underlying local ground colour ALONG the body only, leaving flank/neck/vent untouched.
    coarse=percentile_filter(patch[::8,::8],percentile=84,size=(3,33,1),mode='nearest')
    clean=zoom(gaussian_filter(coarse,(1.2,1.,0)),(len(iy)/coarse.shape[0],xx/coarse.shape[1],1),order=1,prefilter=False)[:len(iy),:xx]
    # Near the boundaries avoid residual shadows from formerly printed dark stamps.
    remove=S(.085,.144,uu)*(1-S(.595,.666,uu))*(1-S(.194,.264,np.abs(vv)))
    base=patch+remove[...,None]*(clean-patch)
    dark=np.zeros((len(iy),xx));soft=dark.copy()
    for u,am,reach,lean,phase in [(.167,.35,.105,.075,.3),(.204,.65,.148,-.12,.9),(.246,.85,.198,-.16,1.2),(.298,.91,.188,-.16,4.),(.335,.31,.108,.16,2.),(.355,.75,.197,-.025,.4),(.381,.96,.161,-.24,1.85),(.472,.68,.211,-.065,4.1),(.520,.93,.124,.23,4.5),(.547,.43,.102,-.045,1.8)]:
     # Broken cross-body barring; each side has its own length, slenderness and 
     # crest. Features on the belly flow into adjacent contour feathers rather than
     # the identical calligraphic bird-shaped repeats of the former material.
     side=np.tanh(vv*22);au=np.abs(vv);tip=reach*1.46*(1+.14*side*np.sin(5*phase))
     f=np.clip(au/tip,0,1);c=u+lean*vv+.0075*np.sin(vv*24+phase)+.0024*np.sin(vv*67+phase*2)
     c+=.0012*np.sin(vv*446+phase*.5)+.0016*np.sin(vv*205+phase*1.2)
     width=(.0195+.0078*np.sin(vv*42+phase))*(1-.52*f)*(.87+.13*np.sin(vv*110+phase*.8))
     length=1-S(.72,1.06,f)
     gaps=.46+.54*S(-.38,.55,np.sin(vv*75+phase)+.49*np.sin(vv*143-phase*.7))
     pig=(1-S(width*.32,width*1.35,np.abs(uu-c)))*length*gaps
     dark=1-(1-dark)*(1-pig*am)
     soft=1-(1-soft)*(1-(1-S(width*.82,width*1.65,np.abs(uu-c)))*length*am*.55)
    # Adjacent contour feathers often carry a single broad patch, not an even row
    # of tied knots. Keep a cream interval farther forward, and separate the fork
    # into two feather tracts as it approaches the breast on each side.
    av=np.abs(vv);sg=np.tanh(18*vv);centre=.358+.024*np.sin(8*vv+.75)-.09*vv
    wid=.022+.009*np.cos(16*vv+.3*sg)
    patch=S(.006,.044,av)*(1-S(.125,.201+.035*sg,av))*(1-S(wid*.43,wid,np.abs(uu-centre)))
    dark=1-(1-dark)*(1-.81*patch)
    # Maximal markings stay brown-black at their centre. A single line drawing or
    # generic noise is not used as the base plumage. Retain optical transitions.
    area=S(.10,.148,uu)*(1-S(.585,.655,uu))*(1-S(.24,.312,np.abs(vv)))
    pigment=area*np.clip(1.15*dark+.13*soft,0,1)
    tone=np.array([29.,27.,25.]);out=base*(1-pigment[:,:,None])+tone*pigment[:,:,None]
    rgb[iy,:xx]=out
    assert np.isfinite(rgb).all();im2=Image.fromarray(np.clip(rgb,0,255).astype('uint8'));f=BytesIO();im2.save(f,format='JPEG',qtables=im.quantization,subsampling=JpegImagePlugin.get_sampling(im),optimize=True)
    a=f.getvalue();oldpad=(n+3)&~3;newpad=(len(a)+3)&~3;delta=newpad-oldpad
    for bv in g['bufferViews']:
     if bv.get('byteOffset',0)>j:bv['byteOffset']+=delta
    v['byteLength']=len(a);b=b[:j]+a+bytes(newpad-len(a))+b[j+oldpad:];g['buffers'][0]['byteLength']=len(b)
    return b

def refine(source, dest):
    if source.resolve()==dest.resolve(): raise ValueError("choose a separate output; retain the editable original")
    if hashlib.sha256(source.read_bytes()).hexdigest()!=SOURCE: raise ValueError("unexpected source or double application; refusing")
    g,b=read(source);inner_vanes(g,b);b=ventral_barring(g,b)
    head=json.dumps(g,separators=(',',':'),ensure_ascii=False).encode()
    head+=b' '*(-len(head)%4)
    data=struct.pack('<III',0x46546c67,2,28+len(head)+len(b))+struct.pack('<I4s',len(head),b'JSON')+head+struct.pack('<I4s',len(b),b'BIN\0')+b
    dest.write_bytes(data)

if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('source',type=Path);p.add_argument('dest',type=Path)
    a=p.parse_args();refine(a.source,a.dest)
