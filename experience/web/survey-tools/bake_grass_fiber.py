"""Bake the CC0 scalar detail; see RIISA_GRASS.md for licence and limits."""
from pathlib import Path
from hashlib import sha256
import sys
import numpy as np
from scipy.ndimage import gaussian_filter
from PIL import Image
src,dst=map(Path,sys.argv[1:])
if sha256(src.read_bytes()).hexdigest()!='8bebfb639ef74f651bc445526c46c845beee52a86d831848b82eb2bbbf2d98ee':raise ValueError('expected the documented CC0 1k diffuse source')
rgb=np.asarray(Image.open(src).convert('RGB'),dtype=np.float32)/255
lin=np.where(rgb>.04045,((rgb+.055)/1.055)**2.4,rgb/12.92)
luma=np.sum(lin*np.array([.2126,.7152,.0722]),axis=-1)
# In log reflectance, remove all broad photo/albedo changes with a periodic
# gaussian radius sigma=9.4 cm. Fibrous centimetre and decimetre detail remains.
log=np.log(np.maximum(luma,.003))
hi=log-gaussian_filter(log,48.,mode='wrap')
# One uniform-scale encoding shared across levels; average to avoid false aliases.
# Mean-centred 0.5 is neutral; brightness multiplier approximately exp((r-.5)*.95).
# Encode dynamic range via soft clip; decode as linear data, not sRGB.
hi-=hi.mean()
micro=np.clip(.5+hi/.95,0.,1.)
g=micro.reshape(256,4,256,4).mean(axis=(1,3))
with dst.open('xb') as f: Image.fromarray(np.rint(255*g).astype('uint8')).save(f,'WEBP',quality=82,method=6)
