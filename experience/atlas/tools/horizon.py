"""用本地已校验的地形块生成远景，不联网。"""
import gzip, hashlib, json
from pathlib import Path
import numpy as np

root = Path(__file__).resolve().parents[1]
web = root / "web"
checks = json.loads((web / "source.json").read_text())["tiles"]
out = np.empty((320, 320, 4), dtype=np.uint8)
for y in range(8):
    for x in range(8):
        key = f"{x}-{y}"
        data = gzip.decompress((web / "tiles" / (key + ".gz")).read_bytes())
        if hashlib.sha256(data).hexdigest() != checks[key]:
            raise ValueError(key)
        h = np.frombuffer(data, "<u2", 25600).reshape(40, 4, 40, 4)
        land = np.frombuffer(data, "u1", offset=51200).reshape(40, 16, 40, 16)
        tile = out[y*40:y*40+40, x*40:x*40+40]
        height = h.mean((1, 3)).round().astype("u2")
        tile[..., 0] = height >> 8
        tile[..., 1] = height & 255
        for channel, code in [(2, 10), (3, 80)]:
            tile[..., channel] = ((land == code).mean((1, 3))*255).round()
(root / "src/horizon.bin").write_bytes(out.tobytes())
print(out.nbytes, hashlib.sha256(out).hexdigest())
