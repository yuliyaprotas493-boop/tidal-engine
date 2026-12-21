import sys, os
import gzip, hashlib, json, numpy as np
from pathlib import Path

old = Path(sys.argv[1]).resolve() if len(sys.argv) > 1 else None
os.chdir(Path(__file__).resolve().parents[1])
meta = json.loads(Path("web/source.json").read_text())
height = np.zeros((1280, 1280), "<u2")
cover = np.zeros((5120, 5120), "u1")
for y in range(8):
    for x in range(8):
        key = f"{x}-{y}"
        d = gzip.decompress(Path(f"web/tiles/{key}.gz").read_bytes())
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
print("64 SHA-256 OK", sum(p.stat().st_size for p in Path("web/tiles").glob("*.gz")))
