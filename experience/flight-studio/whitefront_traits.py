"""Tune the existing adult Greater White-fronted Goose reference plumage (not individual 3104 telemetry).
Usage: python whitefront_traits.py existing.glb output.glb
Only the already-painted forehead UVs and existing top-covert linear vertex colours change.
"""
import hashlib,json,struct,sys
from pathlib import Path
import numpy as np

def patch(raw):
    gsize=struct.unpack_from('<I',raw,12)[0]; model=json.loads(raw[20:20+gsize]); b=bytearray(raw); start=28+gsize
    def field(q,name,dims):
        a=model['accessors'][q['attributes'][name]];view=model['bufferViews'][a['bufferView']]
        if a['componentType']!=5126:raise ValueError('expected float accessor')
        return np.ndarray((a['count'],dims),'<f4',buffer=b,offset=start+view.get('byteOffset',0)+a.get('byteOffset',0),strides=(view.get('byteStride',dims*4),4))
    qs={model['materials'][q['material']]['name']:q for q in model['meshes'][0]['primitives']}
    body=qs['Plumage / hand-painted contours'];cover=qs['Scapulars and coverts']
    face=field(body,'TEXCOORD_0',2); xyz=field(body,'POSITION',3);col=field(cover,'COLOR_0',3);wing=field(cover,'POSITION',3)
    # Guard the authored inputs, making a second or mismatched application fail without changing them.
    signatures=[hashlib.sha256(v.copy().tobytes()).hexdigest() for v in (face,col)]
    if signatures!=INPUTS:raise ValueError('source UV/pigment no longer match this adjustment')
    def smooth(a,z,x):
        k=np.clip((x-a)/(z-a),0,1);return k*k*(3-2*k)
    u=face[:,0].copy()
    face[:,0]=u+.033*smooth(.922,.946,u)*(1-smooth(.963,1,u))*smooth(.102,.131,xyz[:,1])
    # The grey upperwing band sits between brown body/scapulars and the dark flight feathers.
    # Preserve individual vanes, rachis relief, authored variation and the ventral pattern.
    ix=np.arange(len(col)); t=(ix%35//5)/6; row=ix//35; span=np.abs(wing[:,0])
    band=np.clip((span-.17)/.22,0,1);tip=np.maximum(0,(t-.72)/.28)
    lum=col.astype('f8') @ np.array([.2126,.7152,.0722])
    light=lum*(1+.28*band)*(1+(.22+.09*np.sin(row*2.31))*tip**2)
    col[:]=light[:,None]*np.stack([1.055+.12*(1-band),1+.025*band,.92+.16*band],axis=1)
    return bytes(b)
INPUTS=['6774cdfd0f5d4bedcf80a3e3ca7901c6e7671f3f906f61872cd55befbb5fee4e', '05516f5881cad768027aea22ab488aca6e61fcfff13d2fa86cd9c3f1776a9a8a']
if __name__=='__main__':Path(sys.argv[2]).write_bytes(patch(Path(sys.argv[1]).read_bytes()))
