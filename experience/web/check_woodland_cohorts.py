"""Validate the baked woodland identities, dissimilar cohorts and LOD material channels.
Only the published illustrative atlas is read. Optionally pass another atlas path.
"""
import hashlib
import sys
from pathlib import Path

import numpy as np
from PIL import Image

here = Path(__file__).resolve().parent
path = Path(sys.argv[1]) if len(sys.argv) > 1 else here / 'woodland.webp'
a = np.asarray(Image.open(path).convert('RGBA'))
assert a.shape == (834, 768, 4)
roots = a[1, :416:2, :2]
kinds = a[1, 1:416:2, 1]
hues = a[1, 1:416:2, 2]
# Changes to this identity contract also require regenerating and testing
# Koeru roof exclusions, not just updating this fingerprint.
assert hashlib.sha256(roots.tobytes()+kinds.tobytes()+hues.tobytes()).hexdigest() == \
       '5269372f937bf3915af5c79a57aeca0afb7f6c2ef2fa81cb7c6bcb2d0681bd79'
height = a[1, :416:2, 2].reshape(8, 26) * (64/255)
assert (np.ptp(height, axis=1) > 21).all(), 'each stand needs a visible lower layer and a mature canopy'
assert (kinds == 0).any() and (kinds == 128).any() and (kinds == 255).any()
# For each resolved whole-grove view, bright samples must include evergreen
# foliage; a screen-brightness threshold alone must never imply a golden crown.
for i in range(4, 120, 5):
    y, x = divmod(i, 12)
    tile = a[2+64*y:66+64*y,64*x:64*x+64].astype(float)
    good = tile[:,:,3] >= 192
    assert good.any()
    lum, taxon = (tile[:,:,j][good]/tile[:,:,3][good] for j in (0,2))
    assert np.any((lum >= np.quantile(lum, .6)) & (taxon < .38)), f'bright conifers lost in view {i}'
print('208 root/species/hue records, 8 height cohorts and 24 close-to-far optical views verified')

# Separate wood and lamina survive the cutout. Long real-world shoots use the
# two small-leaf tiles; this catches painting them back into a single broad sheet.
leaves = []
for t in range(4):
    tile = a[770:834, (t+8)*64:(t+9)*64]
    opaque = tile[...,3] >= 90
    stem = opaque & (tile[...,2] < 60)
    lamina = opaque & (tile[...,2] > 195)
    assert stem.any(axis=0)[3:43].all(), 'a twig needs visible wood across its main length'
    assert lamina.sum() > 30, 'visible birch leaves must not vanish under the alpha cut'
    leaves.append(int(lamina.sum()))
assert max(leaves[:2]) < min(leaves[2:]), 'the distant end of long twigs must carry smaller individual laminas'
