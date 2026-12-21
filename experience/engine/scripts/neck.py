from pathlib import Path
import json, struct


def load(path):
    global j, b
    buf = path.read_bytes()
    l = struct.unpack_from("<I", buf, 12)[0]
    j = json.loads(buf[20 : 20 + l])
    b = buf[28 + l :]


def read(k):
    a = j["accessors"][k]
    v = j["bufferViews"][a["bufferView"]]
    fmt = (
        "<"
        + {"VEC3": "3", "SCALAR": ""}[a["type"]]
        + {5126: "f", 5123: "H", 5125: "I", 5121: "B"}[a["componentType"]]
    )
    return [
        struct.unpack_from(
            fmt,
            b,
            v.get("byteOffset", 0)
            + a.get("byteOffset", 0)
            + i * v.get("byteStride", struct.calcsize(fmt)),
        )
        for i in range(a["count"])
    ]


def parts(p):
    vs = read(p["attributes"]["POSITION"])
    ix = [i[0] for i in read(p["indices"])]
    adj = {}
    for k in range(0, len(ix), 3):
        t = ix[k : k + 3]
        for v in t:
            adj.setdefault(v, set()).update(t)
    while adj:
        todo = {next(iter(adj))}
        seen = set()
        while todo:
            v = todo.pop()
            seen.add(v)
            todo.update(adj.pop(v) - seen)
        yield seen, [min(a) for a in zip(*(vs[i] for i in seen))], [
            max(a) for a in zip(*(vs[i] for i in seen))
        ]


from math import sin, cos, tau, hypot, comb

# 控制点为模型局部高度和前后位置，单位毫米。仅用于视觉重建。
paths = {
    "Standing": [(12, 168), (95, 242), (187, 155), (269, 214)],
    "Alert": [(16, 172), (106, 216), (252, 154), (371, 197)],
    "Foraging": [(22, 167), (42, 333), (-120, 291), (-219, 306)],
}


def sweep(pose, coarse):
    n, k = (7, 7) if coarse else (18, 14)
    curve = paths[pose]
    pos = []
    normal = []
    indices = []

    def spline(points, t):
        degree = len(points) - 1
        return sum(
            comb(degree, i) * v * (1 - t) ** (degree - i) * t**i
            for i, v in enumerate(points)
        )

    ys, zs = zip(*curve)

    def center(t):
        return spline(ys, t), spline(zs, t)

    for i in range(n + 1):
        t = i / n
        y, z = center(t)
        a, c = center(t - 0.001)
        d, e = center(t + 0.001)
        length = hypot(d - a, e - c)
        dy, dz = (d - a) / length, (e - c) / length
        r = spline([69, 66, 36, 30, 28, 30], t)
        for h in range(k):
            angle = tau * h / k
            nx, ny, nz = cos(angle), -dz * sin(angle), dy * sin(angle)
            pos.append((nx * r / 1000, (y + ny * r) / 1000, (z + nz * r) / 1000))
            normal.append((nx, ny, nz))
            if i:
                u = (i - 1) * k + h
                v = (i - 1) * k + (h + 1) % k
                indices.extend([u, u + k, v, v, u + k, v + k])
    return pos, normal, indices


def accessor(data, scalar=False):
    global b
    fmt = "<H" if scalar else "<fff"
    payload = b"".join(
        struct.pack(fmt, x) if scalar else struct.pack(fmt, *x) for x in data
    )
    b += bytes(-len(b) % 4)
    view = {
        "buffer": 0,
        "byteOffset": len(b),
        "byteLength": len(payload),
        "target": 34963 if scalar else 34962,
    }
    j["bufferViews"].append(view)
    b += payload
    a = {
        "bufferView": len(j["bufferViews"]) - 1,
        "componentType": 5123 if scalar else 5126,
        "count": len(data),
        "type": "SCALAR" if scalar else "VEC3",
    }
    if not scalar:
        a.update(min=list(map(min, zip(*data))), max=list(map(max, zip(*data))))
    j["accessors"].append(a)
    return len(j["accessors"]) - 1


def build(path, coarse):
    global b
    load(path)
    for m in j["meshes"]:
        pose = m["name"].split("_")[1]
        p = next(
            p
            for p in m["primitives"]
            if j["materials"][p["material"]]["name"] == "goose_black"
        )
        # 原模型每段有一个侧面和两个封口。保留胸、头、尾和眼睛。
        groups = [
            ids
            for ids, lo, hi in parts(p)
            if lo[2] > 0.10 and len(ids) in ((6, 10) if coarse else (10, 18))
        ]
        if len(groups) != 9:
            raise ValueError("输入网格已改变，停止替换")
        cut = set.union(*groups)
        old = [x[0] for x in read(p["indices"])]
        keep = sorted(set(old) - cut)
        lookup = {x: i for i, x in enumerate(keep)}
        idx = [lookup[x] for x in old if x not in cut]
        points, normals, faces = sweep(pose, coarse)
        for attr, new in [("POSITION", points), ("NORMAL", normals)]:
            vs = read(p["attributes"][attr])
            p["attributes"][attr] = accessor([vs[i] for i in keep] + new)
        idx.extend(i + len(keep) for i in faces)
        assert len(idx) % 3 == 0 and max(idx) < len(keep) + len(points)
        p["indices"] = accessor(idx, True)
    save(path)


def save(path):
    global b
    b += bytes(-len(b) % 4)
    j["buffers"][0]["byteLength"] = len(b)
    meta = json.dumps(j, separators=(",", ":")).encode()
    meta += b" " * (-len(meta) % 4)
    data = (
        struct.pack(
            "<4sIIII", b"glTF", 2, 28 + len(meta) + len(b), len(meta), 0x4E4F534A
        )
        + meta
        + struct.pack("<II", len(b), 0x004E4942)
        + b
    )
    target = path.with_name(path.name.replace("粗模_", "Field_"))
    if not target.exists():
        target.write_bytes(data)
    elif target.read_bytes() != data:
        raise ValueError("目标已有不同版本")
    print(target.name, len(data))


def flowers(path):
    load(path)
    for mesh in j["meshes"]:
        purple = [p for p in mesh["primitives"] if p["material"] in (1, 2)]
        if not purple:
            continue
        src = read(purple[0]["attributes"]["POSITION"])
        if len(src) not in (246, 492):
            raise ValueError("花序布局已改变")
        for level, p in enumerate(purple):
            pos = []
            norm = []
            idx = []
            colors = []
            # 从原花序边界恢复茎轴，依黄金角围绕花茎分布小花。
            for i in range(0, len(src), 82):
                xs, ys, zs = zip(*src[i : i + 82])
                x, z = (min(xs) + max(xs)) / 2, (min(zs) + max(zs)) / 2
                for k in range(level, 48, 2):
                    t = k / 48
                    angle = k * 2.399963 + i
                    dx, dz = cos(angle), sin(angle)
                    r = 0.037 * (1 - 0.64 * t)
                    y = min(ys) + (max(ys) - min(ys)) * t
                    start = len(pos)
                    for f, w, h in [
                        (0, 0, 0),
                        (0.63, -0.46, 0.17),
                        (1, 0, 0.68),
                        (0.63, 0.46, 0.17),
                        (0.59, 0, 0.47),
                    ]:
                        pos.append(
                            (
                                x + r * (f * dx - w * dz),
                                y + r * h,
                                z + r * (f * dz + w * dx),
                            )
                        )
                        # 原花色储存在顶点，重新分配花瓣根部与尖端的明度。
                        tint = (0.48 + 0.48 * h + 0.28 * t) * (1 - level * 0.31)
                        colors.append((0.22 * tint, 0.105 * tint, 0.39 * tint))
                        norm.append((0.8 * dx, 0.6, 0.8 * dz))
                    for q in range(4):
                        idx.extend([start + q, start + 4, start + (q + 1) % 4])
            p["attributes"] = {
                "POSITION": accessor(pos),
                "NORMAL": accessor(norm),
                "COLOR_0": accessor(colors),
            }
            p["indices"] = accessor(idx, True)
    save(path)


if __name__ == "__main__":
    root = Path(__file__).resolve().parents[2] / "assets/models"
    for lod in (0, 1):
        build(root / f"粗模_M01_BarnacleGoose_LOD{lod}.glb", bool(lod))
    flowers(root / "lanes7_12/粗模_M34_WildflowerPatch_LOD0.glb")
