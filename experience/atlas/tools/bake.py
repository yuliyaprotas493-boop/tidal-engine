"""离线拼接。依赖 GDAL、NumPy。参数为原始瓦片缓存目录。"""

from pathlib import Path
from osgeo import gdal
import gzip, hashlib, json, sys, math, urllib.request
import numpy as np

gdal.UseExceptions()
cache = Path(sys.argv[1])
cache.mkdir(exist_ok=True, parents=True)
out = Path(__file__).resolve().parents[1] / "web"
sources = {}


def get(name, url):
    p = cache / name
    if not p.exists():
        urllib.request.urlretrieve(url, p)
    sources[name] = [url, hashlib.sha256(p.read_bytes()).hexdigest()]
    return str(p)


def tile(x, y):
    p = get(
        f"{x}-{y}.png",
        f"https://s3.amazonaws.com/elevation-tiles-prod/terrarium/10/{x}/{y}.png",
    )
    r, g, b = gdal.Open(p).ReadAsArray()[:3].astype("float32")
    return r * 256 + g + b / 256 - 32768


dem = np.block([[tile(x, y) for x in range(595, 601)] for y in range(281, 287)])
original = dem[810:939, 768:897].astype("<f4").tobytes()
old = out.parents[1] / "data/terrain/finland-129x129.f32"
if old.exists():
    assert original == old.read_bytes(), "原地形与下载瓦片不一致"
grid = dem[234:1514, 192:1472]
center = (598 * 256 + 64.5, 284 * 256 + 106.5)
lat = math.atan(math.sinh(math.pi * (1 - 2 * center[1] / 262144)))
lon = center[0] * 360 / 262144 - 180
step = math.pi * 6378137 / 131072
scale = step * math.cos(lat)
cx, cy = (center[0] - 131072) * step, (131072 - center[1]) * step
r = 640 * step
paths = [
    get(
        f"{x}.tif",
        f"https://esa-worldcover.s3.eu-central-1.amazonaws.com/v200/2021/map/ESA_WorldCover_10m_2021_v200_N60E{x}_Map.tif",
    )
    for x in ("027", "030")
]
cover = gdal.Warp(
    "",
    paths,
    format="MEM",
    dstSRS="EPSG:3857",
    outputBounds=(cx - r, cy - r, cx + r, cy + r),
    width=5120,
    height=5120,
    resampleAlg="near",
    errorThreshold=0,
).ReadAsArray()
classes, cnt = np.unique(cover, return_counts=True)
assert 0 not in classes and grid.shape == (1280, 1280)


assert grid.min() > 0 and grid.max() < 260
(out / "tiles").mkdir(exist_ok=True)
checks = {}
for y in range(8):
    for x in range(8):
        a = grid[y * 160 : (y + 1) * 160, x * 160 : (x + 1) * 160]
        b = cover[y * 640 : (y + 1) * 640, x * 640 : (x + 1) * 640]
        data = np.round(a * 10).astype("<u2").tobytes() + b.astype("u1").tobytes()
        key = f"{x}-{y}"
        checks[key] = hashlib.sha256(data).hexdigest()
        (out / "tiles" / f"{key}.gz").write_bytes(
            gzip.compress(data, compresslevel=6, mtime=0)
        )
meta = dict(
    center=[math.degrees(lat), lon],
    step_m=scale,
    width_m=1280 * scale,
    height_m=[float(grid.min()), float(grid.max())],
    classes=dict(zip(map(str, classes), map(int, cnt))),
    original_sha256=hashlib.sha256(original).hexdigest(),
    sources=sources,
    tiles=checks,
)
print(meta["center"], scale, meta["height_m"], meta["classes"])
(out / "source.json").write_text(json.dumps(meta, indent=2))
