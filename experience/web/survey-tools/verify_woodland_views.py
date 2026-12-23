"""Independently verify all six overhead views against the top-first voxel columns.
Developer asset test (the same numpy/scipy/Pillow dependencies used to author woodland.webp).
No render snapshots, route data, network access, or logical trial flags required.
"""
from pathlib import Path
import sys

import numpy as np
from PIL import Image

home = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(home))
from build_woodland_volume import cached_single

atlas = np.asarray(Image.open(Path(sys.argv[1]) if len(sys.argv) > 1 else home/'woodland.webp').convert('RGBA'))
for model in range(6):
    fill, sky, _, east, north = cached_single(model)
    # Above the canopy, screen +X is local +X and screen +Y is local +Z.
    # Read complete columns from the highest covered voxel toward the roots.
    # The authored camera cube covers source Y=-5..58; no tree exceeds it.
    assert not fill[59:].any()
    f = fill[58::-1]
    trans = np.concatenate([np.ones_like(f[:1]), np.cumprod(1-f[:-1], axis=0)])
    hit = f*trans
    den = np.maximum(.001, hit.sum(0)); cov = 1 - np.prod(1-f, axis=0)
    def projected(a):
        return np.sum(hit*a[58::-1], axis=0)/den
    tone = np.clip((projected(sky)-.23)*1.53, 0, 1)
    ref = np.stack([tone*cov, (.5+.5*projected(east))*cov,
                    (.5+.5*projected(north))*cov, cov], axis=-1)
    levels = np.array([14, 8, 8, 8])
    ref = np.rint(np.rint(np.clip(ref, 0, 1)*levels)*(255/levels)).astype(np.uint8)[::-1]
    i = model*4 + 3; row, col = divmod(i, 12)
    act = atlas[642+row*64:706+row*64, col*64:(col+1)*64]
    # Edge quantisation can round differently at a half-step across SciPy builds.
    # Compare a meaningful fraction of nontransparent rays, not empty tile background.
    rays = (act[:,:,3]>0) | (ref[:,:,3]>0)
    agreement = np.mean(np.all(act[rays] == ref[rays], axis=1))
    print(f'model {model}: {rays.sum()} overhead rays, {agreement:.3%} match')
    if agreement < .985:
        raise SystemExit('shipped overhead view disagrees with the top-facing voxel rays')
