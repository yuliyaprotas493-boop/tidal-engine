"""按八向可见地平线估算两次漫反射。"""

import gzip
import numpy as np
from light import root, load, meta


def links(h, step):
    # 每个方向只计入新露出地平线的部分，边界不环绕。
    for dx, dy in [
        (1, 0),
        (1, 1),
        (0, 1),
        (-1, 1),
        (-1, 0),
        (-1, -1),
        (0, -1),
        (1, -1),
    ]:
        peak = np.zeros_like(h)
        for r in (1, 2, 3, 5, 8, 13, 21, 34):
            if r >= min(h.shape):
                break
            x, y = r * dx, r * dy

            def patch(x, y):
                return (
                    slice(max(0, y), h.shape[0] + min(0, y)),
                    slice(max(0, x), h.shape[1] + min(0, x)),
                )

            dst, src = patch(-x, -y), patch(x, y)
            slope = np.maximum(0, h[src] - h[dst]) / (step * np.hypot(x, y))
            arc = (slope / np.sqrt(1 + slope * slope)).astype("f")
            # 地面与竖直植被混合接收面。
            arc = (0.6 * arc**2 + 0.4 * arc) / 8
            weight = np.maximum(0, arc - peak[dst])
            peak[dst] += weight
            yield dst, src, weight


def bake(h, rho, step):
    blocked = np.zeros_like(h)
    for dst, _, w in links(h, step):
        blocked[dst] += w
    incoming = (1 - blocked[..., None]) * np.ones_like(rho)
    total = np.zeros_like(rho)
    for i in range(2):
        reflected = incoming * rho
        incoming = np.zeros_like(rho)
        for dst, src, w in links(h, step):
            incoming[dst] += reflected[src] * w[..., None]
        total += incoming
        print("反弹", i + 1, float(incoming.mean()), float(incoming.max()))
    assert np.isfinite(total).all() and np.all((blocked >= 0) & (blocked <= 1))
    return total, blocked


if __name__ == "__main__":
    h = load().reshape(640, 2, 640, 2).mean((1, 3))
    cover = np.empty((640, 640, 3), dtype="f")
    palette = np.full((256, 3), 0.16, dtype="f")
    palette[[10, 30, 40, 50, 60, 80, 90]] = [
        [0.072, 0.125, 0.063],
        [0.2, 0.27, 0.11],
        [0.31, 0.29, 0.15],
        [0.24, 0.22, 0.21],
        [0.25, 0.24, 0.21],
        [0.028, 0.055, 0.068],
        [0.115, 0.133, 0.074],
    ]
    for y in range(8):
        for x in range(8):
            raw = gzip.decompress((root / f"web/tiles/{x}-{y}.gz").read_bytes())
            code = np.frombuffer(raw, "u1", offset=51200).reshape(80, 8, 80, 8)
            cover[y * 80 : y * 80 + 80, x * 80 : x * 80 + 80] = palette[code].mean(
                (1, 3)
            )
            h[y * 80 : y * 80 + 80, x * 80 : x * 80 + 80] += 16 * (code == 10).mean(
                (1, 3)
            )
    rgb, occ = bake(h, cover, meta["step_m"] * 2)
    packed = np.dstack((np.sqrt(rgb), occ))
    assert packed.max() < 0.25
    (root / "src/bounce.bin").write_bytes(np.rint(packed * 1020).astype("u1").tobytes())
