import base64, gzip, hashlib, json, os, sys
from pathlib import Path
import numpy as np

old = Path(sys.argv[1]).resolve() if len(sys.argv) > 1 else None
os.chdir(Path(__file__).resolve().parents[1])
meta = json.loads(Path("web/source.json").read_text())
height = np.zeros((1280, 1280), "<u2")
cover = np.zeros((5120, 5120), "u1")
total_bytes = 0
for y in range(8):
    for x in range(8):
        key = f"{x}-{y}"
        gz_path = Path(f"web/tiles/{key}.gz")
        b64_path = Path(f"web/tiles/{key}.gz.b64")
        if gz_path.exists():
            raw_gz = gz_path.read_bytes()
        elif b64_path.exists():
            raw_gz = base64.b64decode(b64_path.read_bytes())
        else:
            raise FileNotFoundError(f"missing tile: {gz_path} or {b64_path}")
        total_bytes += len(raw_gz)
        d = gzip.decompress(raw_gz)
        assert len(d) == 460800 and hashlib.sha256(d).hexdigest() == meta["tiles"][key]
        height[y * 160 : (y + 1) * 160, x * 160 : (x + 1) * 160] = np.frombuffer(
            d[:51200], "<u2"
        ).reshape((160, 160))
        cover[y * 640 : (y + 1) * 640, x * 640 : (x + 1) * 640] = np.frombuffer(
            d[51200:], "u1"
        ).reshape((640, 640))
for name, a in [
    ("height", height[320:961, 320:961]),
    ("cover", cover[1280:3840, 1280:3840]),
]:
    if old is None:
        continue
    b = gzip.decompress((old / f"{name}.gz").read_bytes())
    print(name, a.size, "differing bytes", sum(i != j for i, j in zip(a.tobytes(), b)))
    assert a.tobytes() == b
print("64 SHA-256 OK", total_bytes)
