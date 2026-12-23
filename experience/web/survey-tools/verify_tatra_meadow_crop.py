"""Verify the two WGS84 ESA 2021 native class-30 crops embedded in passage-land.js.
Input: the same CC BY 4.0 N48E018 WorldCover v200 GeoTIFF used by Tatra cover.
Usage: python verify_tatra_meadow_crop.py N48E018.tif experience/web/passage-land.js
This independent audit reads fixed public pixels only. Does not fetch or write data.
"""
import base64, hashlib, re, sys
from pathlib import Path
import numpy as np
from osgeo import gdal
p, js=map(Path,sys.argv[1:])
with p.open("rb") as f:
    h=hashlib.sha256()
    for block in iter(lambda:f.read(1<<20),b""):h.update(block)
assert h.hexdigest()=="505f9390aa5a21ea47aa5cfa101fe0578407535355628fa8ce05c959d87191e7"
r=gdal.Open(str(p),gdal.GA_ReadOnly)
assert (r.RasterXSize,r.RasterYSize,r.RasterCount)==(36000,36000,1)
assert np.allclose(r.GetGeoTransform(),(18,1/12000,0,51,0,-1/12000),rtol=0,atol=1e-9)
text=js.read_text().split('const meadowBoxes=[',1)[1].split('];',1)[0]
for x,y,w,h,n in [(24044,21028,64,48,880),(25198,21375,80,80,1208)]:
    packed=base64.b64decode(re.search(rf"\[{x},{y},{w},{h},'([^']+)'\]",text)[1],validate=True)
    grass=r.ReadAsArray(x,y,w,h)==30
    assert grass.sum()==n
    assert np.packbits(grass,bitorder="little").tobytes()==packed
    print(f"{x},{y}: {n}/{w*h} cells; {len(packed)} bytes verified")
