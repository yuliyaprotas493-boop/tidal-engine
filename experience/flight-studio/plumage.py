"""从绑定姿态的上表面提取羽区，转移骨骼权重并铺设弯曲覆羽。"""

from core import *
from scipy.spatial import cKDTree


def dress(g, b, name):
    goose = name == "white-fronted-goose"
    branta = name == "barnacle-goose"

    raptor = name in ("red-kite", "short-toed-eagle", "long-legged-buzzard")
    idx = 0 if goose or branta or raptor else 3
    mesh = g["meshes"][idx]
    prim = mesh["primitives"][5 if goose else 0]
    a = prim["attributes"]
    v, n, j, w = [
        arr(g, b, a[k]).copy() for k in ("POSITION", "NORMAL", "JOINTS_0", "WEIGHTS_0")
    ]
    # 局部坐标依次为翼展、高度、向前。
    order = [2, 1, 0] if branta else [0, 1, 2]
    sign = -1 if goose else 1
    v = v[:, order].copy()
    v[:, 2] *= sign
    span = abs(v[:, 0]).max()
    rng = np.random.default_rng(132 + sum(name.encode()))
    pos = []
    colors = []
    faces = []
    palette = {
        "white-fronted-goose": [0.145, 0.114, 0.094],
        "barnacle-goose": [0.24, 0.264, 0.281],
        "red-kite": [0.235, 0.065, 0.022],
        "short-toed-eagle": [0.11, 0.075, 0.054],
        "long-legged-buzzard": [0.225, 0.107, 0.053],
        "rough-legged-hawk": [0.21, 0.15, 0.104],
        "white-stork": [0.79, 0.758, 0.71],
        "wood-stork": [0.723, 0.716, 0.685],
        "caspian-tern": [0.62, 0.679, 0.725],
    }
    base = np.array(palette[name])
    # 两侧分开拟合。限制取样区间，避开尾部、脚爪与嘴。
    for side in [-1, 1]:
        x = side * v[:, 0] / span
        use = (
            (x > 0.092)
            & (x < 0.89)
            & (v[:, 2] > -0.39 * span)
            & (v[:, 2] < 0.29 * span)
        )
        ids = np.flatnonzero(use)

        for layer, count in enumerate([19, 24, 29]):
            for f in range(count):
                r = (f + 0.5 + 0.16 * rng.normal()) / count
                u = 0.108 + r * (0.585 if raptor else 0.616)
                strip = v[ids][np.abs(v[ids][:, 0] / span * side - u) < 0.047]
                if len(strip) < 6:
                    continue
                back, front = np.percentile(strip[:, 2], [7, 94])
                if front - back < 0.031:
                    continue
                chord = min(front - back, 0.38 * span)
                root = front - chord * [0.32, 0.178, 0.074][layer]
                length = chord * [0.455, 0.354, 0.236][layer] * rng.uniform(0.86, 1.13)
                width = span * 0.46 / count * rng.uniform(0.91, 1.16)
                start = len(pos)
                hue = base * rng.uniform(0.87, 1.10) * (1 + 0.045 * layer)
                if raptor:
                    hue *= 0.64 + 0.51 * rng.random()
                if branta:
                    hue *= 0.59 + 0.58 * layer / 2
                if name in ("white-stork", "wood-stork") and u > 0.62:
                    hue *= 1 - (u - 0.62) * 5.8
                # 偏心羽轴、细浅凹槽与较暗的相叠边缘。
                for row in range(7):
                    t = row / 6
                    for col in range(5):
                        q = (col - 2) / 2
                        px = side * (
                            span * (u + (0.022 + 0.039 * u) * t)
                            + q
                            * width
                            * (0.26 + 0.74 * np.sin(np.pi * t**0.74) ** 0.52)
                        )
                        pz = root - length * t + q * q * length * 0.085
                        pos.append([px, t, pz, q, layer])
                        shade = (
                            0.74
                            + 0.185 * (1 - q * q)
                            + 0.10 * t
                            + 0.058 * (col == 2)
                            + 0.05 * np.sin(11 * t + q * 5 + f)
                        )
                        colors.append(np.clip(hue * shade, 0, 1))
                        if row and col:
                            end = len(pos) - 1
                            for tri in [
                                [end - 6, end - 5, end],
                                [end - 6, end, end - 1],
                            ]:
                                faces.append(
                                    tri
                                    if side * sign * (1 if not branta else -1) > 0
                                    else tri[::-1]
                                )
    pos = np.array(pos)
    # 以邻近翼面上层为参考，避免从下翼吸附权重。
    d, ix = cKDTree(v[:, [0, 2]]).query(pos[:, [0, 2]], k=14)
    h = v[ix, 1]
    score = (h - h.max(1)[:, None]) / (span * 0.009) - d / (span * 0.012)
    blend = np.exp(score - score.max(1)[:, None])
    blend /= blend.sum(1)[:, None]
    y = (h * blend).sum(1)
    t, q, level = pos[:, 1], pos[:, 3], pos[:, 4]
    y += span * (
        0.004
        + 0.003 * level
        + 0.005 * np.sin(t * np.pi) * (1 - 0.66 * q * q)
        - 0.022 * (1 - t) ** 4
    )
    direct = np.column_stack([pos[:, 0], y, pos[:, 2] * sign])[:, order]
    # 剔除超出真实翼廓、跨度异常或贴到腿部的羽片。
    keep = (d[:, 0].reshape(-1, 35).max(1) < 0.048 * span) & (
        np.ptp(y.reshape(-1, 35), axis=1) < 0.071 * span
    )
    mask = np.repeat(keep, 35)
    faces = np.array(faces)
    faces = faces[mask[faces[:, 0]]]
    faces = (np.cumsum(mask) - 1)[faces]
    normals = (n[ix] * blend[:, :, None]).sum(1)
    normals[normals[:, 1] < 0] *= -1
    normals[:, 1] += 0.8
    normals[:, order[0]] += q * 0.31 * np.sign(pos[:, 0])
    normals /= np.maximum(np.linalg.norm(normals, axis=1, keepdims=True), 1e-7)
    joint = np.zeros((len(pos), len(g["skins"][0]["joints"])))
    np.add.at(
        joint, (np.arange(len(pos))[:, None, None], j[ix]), w[ix] * blend[:, :, None]
    )
    pick = joint.argsort(1)[:, -4:]
    weight = np.take_along_axis(joint, pick, 1)
    weight /= weight.sum(1)[:, None]
    attrs = {
        key: add(g, b, np.array(val)[mask], kind, typ)
        for key, val, kind, typ in [
            ("POSITION", direct, "VEC3", 5126),
            ("NORMAL", normals, "VEC3", 5126),
            ("COLOR_0", colors, "VEC3", 5126),
            ("WEIGHTS_0", weight, "VEC4", 5126),
            ("JOINTS_0", pick, "VEC4", 5123),
        ]
    }
    g["materials"].append(
        dict(
            name="Scapulars and coverts",
            doubleSided=True,
            pbrMetallicRoughness=dict(metallicFactor=0, roughnessFactor=0.86),
        )
    )
    mesh["primitives"].append(
        dict(
            attributes=attrs,
            material=len(g["materials"]) - 1,
            indices=add(g, b, faces.ravel(), "SCALAR", 5123),
        )
    )
    print(name, "覆羽", keep.sum())
