#!/usr/bin/env python3
"""Fetch and decode the exact Terrarium tile used by the engine terrain sample.

Outputs are local working data under experience/data/terrain and are ignored by git.
No third-party Python packages are required.
"""
from __future__ import annotations
import hashlib, json, math, struct, urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
OUT = ROOT / "experience" / "data" / "terrain"
URL = "https://s3.amazonaws.com/elevation-tiles-prod/terrarium/10/598/284.png"
ZOOM, TILE_X, TILE_Y = 10, 598, 284
CROP_X, CROP_Y, SIZE = 0, 42, 129


def paeth(a: int, b: int, c: int) -> int:
    p = a + b - c
    pa, pb, pc = abs(p-a), abs(p-b), abs(p-c)
    return a if pa <= pb and pa <= pc else (b if pb <= pc else c)


def decode_png(data: bytes):
    if data[:8] != b"\x89PNG\r\n\x1a\n":
        raise ValueError("source is not a PNG")
    pos, chunks, width, height, channels = 8, [], None, None, None
    while pos < len(data):
        n = struct.unpack_from(">I", data, pos)[0]
        kind = data[pos+4:pos+8]
        body = data[pos+8:pos+8+n]
        pos += 12+n
        if kind == b"IHDR":
            width, height, depth, color, compression, filtering, interlace = struct.unpack(">IIBBBBB", body)
            if depth != 8 or color not in (2, 6) or interlace != 0:
                raise ValueError(f"unsupported PNG encoding depth={depth} color={color} interlace={interlace}")
            channels = 3 if color == 2 else 4
        elif kind == b"IDAT": chunks.append(body)
        elif kind == b"IEND": break
    raw = __import__("zlib").decompress(b"".join(chunks))
    stride = width * channels
    rows, at, previous = [], 0, bytearray(stride)
    for _ in range(height):
        mode = raw[at]; at += 1
        scan = bytearray(raw[at:at+stride]); at += stride
        for i in range(stride):
            left = scan[i-channels] if i >= channels else 0
            up = previous[i]
            upper_left = previous[i-channels] if i >= channels else 0
            if mode == 1: predictor = left
            elif mode == 2: predictor = up
            elif mode == 3: predictor = (left + up) // 2
            elif mode == 4: predictor = paeth(left, up, upper_left)
            elif mode == 0: predictor = 0
            else: raise ValueError(f"unsupported PNG filter {mode}")
            scan[i] = (scan[i] + predictor) & 255
        rows.append(scan); previous = scan
    return width, height, channels, rows


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    req = urllib.request.Request(URL, headers={"User-Agent": "TidalEngine terrain reproducibility"})
    with urllib.request.urlopen(req, timeout=60) as response:
        png = response.read()
    width, height, channels, rows = decode_png(png)
    if (width, height) != (256, 256): raise ValueError(f"expected 256x256 tile, got {width}x{height}")
    if CROP_X+SIZE > width or CROP_Y+SIZE > height: raise ValueError("crop outside tile")
    heights = []
    for y in range(CROP_Y, CROP_Y+SIZE):
        row = rows[y]
        for x in range(CROP_X, CROP_X+SIZE):
            i = x*channels
            r, g, b = row[i], row[i+1], row[i+2]
            heights.append((r*256 + g + b/256) - 32768)
    tile = OUT / "terrarium-z10-x598-y284.png"
    sample = OUT / "finland-129x129.f32"
    manifest = OUT / "manifest.json"
    tile.write_bytes(png)
    sample.write_bytes(struct.pack("<" + "f"*len(heights), *heights))
    circumference = 40075016.68557849
    lat_rad = math.atan(math.sinh(math.pi*(1 - 2*(TILE_Y + (CROP_Y+SIZE/2)/256)/2**ZOOM)))
    spacing = circumference * math.cos(lat_rad) / (2**ZOOM*256)
    lon = (TILE_X + (CROP_X+SIZE/2)/256)/2**ZOOM*360 - 180
    lat = math.degrees(lat_rad)
    info = {
      "source_url": URL,
      "registry": "https://registry.opendata.aws/terrain-tiles/",
      "encoding": "Terrarium RGB: elevation_m = R*256 + G + B/256 - 32768",
      "tile": {"z": ZOOM, "x": TILE_X, "y": TILE_Y, "width": width, "height": height},
      "crop": {"x": CROP_X, "y": CROP_Y, "width": SIZE, "height": SIZE},
      "projection": "Web Mercator EPSG:3857",
      "approx_center_lat_lon": [lat, lon],
      "approx_spacing_m_at_center": spacing,
      "approx_extent_m": (SIZE-1)*spacing,
      "height_min_m": min(heights), "height_max_m": max(heights),
      "png_sha256": hashlib.sha256(png).hexdigest(),
      "sample_sha256": hashlib.sha256(sample.read_bytes()).hexdigest(),
      "attribution": "Terrain Tiles / Tilezen; trace upstream elevation providers before public redistribution.",
      "purpose": "Internal algorithm reproduction and illustrative regional terrain; not survey-grade field ground truth."
    }
    manifest.write_text(json.dumps(info, indent=2, ensure_ascii=False)+"\n", encoding="utf-8")
    print(json.dumps(info, indent=2, ensure_ascii=False))

if __name__ == "__main__": main()
