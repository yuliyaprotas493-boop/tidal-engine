"""依据巨燕鸥的原翼上表面拟合重叠的羽片，复用原骨骼权重。"""

from core import *
from scipy.spatial import cKDTree


def fit(g, b):
    m = g["meshes"][3]
    a = m["primitives"][0]["attributes"]
    v, n, j, w = [
        arr(g, b, a[key]).copy()
        for key in ["POSITION", "NORMAL", "JOINTS_0", "WEIGHTS_0"]
    ]
    pos = []
    colors = []
    weights = []
    joints = []
    faces = []
    normals = []
    for side in [-1, 1]:
        use = (v[:, 0] * side > 0.06) & (n[:, 1] > 0.14)
        ids = np.flatnonzero(use)
        search = cKDTree(v[ids][:, [0, 2]])
        for f in range(24):
            u = f / 23
            x = 0.10 + u * 0.46
            strip = v[(abs(v[:, 0] * side - x) < 0.026) & (v[:, 2] > -0.16)]
            front = np.percentile(strip[:, 2], 92)
            rear = np.percentile(strip[:, 2], 5)
            if front - rear < 0.02:
                continue
            start = len(pos)
            for row in range(10):
                t = row / 9
                for col in range(5):
                    q = col / 2 - 1
                    px = side * (
                        x
                        + (0.012 + 0.029 * u) * t
                        + 0.017 * q * (0.2 + 0.8 * np.sin(t * np.pi) ** 0.55)
                    )
                    pz = front - (front - rear) * (0.32 + 0.74 * t) - 0.009 * t
                    dist, ix = search.query([px, pz], k=5)
                    ix = ids[ix]
                    coef = 1 / (dist + 0.003) ** 2
                    coef /= coef.sum()
                    y = coef @ v[ix, 1] + 0.0035 * (1 - q * q) - 0.005 * t * t
                    pos.append([px, y, pz])
                    wt = np.bincount(
                        j[ix].ravel(),
                        (w[ix] * coef[:, None]).ravel(),
                        minlength=len(g["skins"][0]["joints"]),
                    )
                    pick = wt.argsort()[-4:]
                    joints.append(pick)
                    weights.append(wt[pick] / wt[pick].sum())
                    normal = coef @ n[ix]
                    normal[0] += 0.13 * q * side
                    normals.append(normal / np.linalg.norm(normal))
                    tint = (0.95 - 0.17 * q * q - 0.11 * t + 0.04 * np.cos(f * 2)) * (
                        1 - 0.48 * u**5
                    )
                    colors.append(np.array([0.68, 0.725, 0.775]) * tint)
                    if row and col:
                        r = start + row * 5 + col
                        for tri in [[r - 6, r - 5, r], [r - 6, r, r - 1]]:
                            faces.extend(tri if side > 0 else tri[::-1])
    attrs = {
        key: add(g, b, val, kind, typ)
        for key, val, kind, typ in [
            ("POSITION", pos, "VEC3", 5126),
            ("NORMAL", normals, "VEC3", 5126),
            ("COLOR_0", colors, "VEC3", 5126),
            ("WEIGHTS_0", weights, "VEC4", 5126),
            ("JOINTS_0", joints, "VEC4", 5123),
        ]
    }
    m["primitives"].append(
        dict(attributes=attrs, material=1, indices=add(g, b, faces, "SCALAR", 5123))
    )
