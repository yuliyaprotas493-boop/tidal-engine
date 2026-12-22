"""Regenerate the marked data in passage-sea.js, preserving its display code.

Input ZIP: https://naturalearth.s3.amazonaws.com/5.1.1/10m_physical/ne_10m_ocean.zip
License: https://www.naturalearthdata.com/about/terms-of-use/ (public domain).
Grid: WGS84, 15E—33E and 51N—60N, north up. Independent of animal telemetry.
Usage: python build_sea.py ne_10m_ocean.zip passage-sea.js    Needs GDAL and Pillow.
"""
import base64
import hashlib
import itertools
from pathlib import Path
import struct
import subprocess
import sys
import tempfile
import textwrap

from PIL import Image, ImageFilter

source, target = map(Path, sys.argv[1:])
expected = "db626fcd5d50b096b156c78a2cc95011b39f32a61b4e47d147e3f7a77b8b2719"
if hashlib.sha256(source.read_bytes()).hexdigest() != expected:
    raise ValueError("Expected Natural Earth Ocean v5.1.1, not another dataset")
with tempfile.TemporaryDirectory() as tmp:
    tiff = Path(tmp) / "water.tif"
    subprocess.run(["gdal_rasterize", "-burn", "255", "-init", "0", "-ot", "Byte",
                    "-te", "15", "51", "33", "60", "-ts", "1800", "1500",
                    "/vsizip/" + str(source.resolve()) + "/ne_10m_ocean.shp",
                    str(tiff)], check=True)
    # Classification holes near a coastline are ambiguous. Require a full 3×3
    # wet neighbourhood; an unclassified inland or coastal cell remains unknown.
    with Image.open(tiff) as image:
        mask = image.convert("L").filter(ImageFilter.MinFilter(3))
    data = bytearray()
    end = 0
    for y in range(mask.height):
        x = 0
        for colour, group in itertools.groupby(mask.crop((0, y, mask.width, y+1)).tobytes()):
            size = sum(1 for _ in group)
            if colour:
                start = y * mask.width + x
                data.extend(struct.pack("<HH", start - end, size))
                end = start + size
            x += size
    content = target.read_text()
    before, tail = content.split("/* generated ocean spans */", 1)
    _, after = tail.split("/* end ocean spans */", 1)
    lines = textwrap.wrap(base64.b64encode(data).decode("ascii"), 112)
    target.write_text(before + "/* generated ocean spans */\n" +
                      " +\n".join(" '" + s + "'" for s in lines) +
                      " /* end ocean spans */" + after)

