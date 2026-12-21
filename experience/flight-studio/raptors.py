"""以米为单位的原创建模草案。X 为翼展，Y 向上，Z 向前。"""

from core import *
from math import pi, sin, cos

species = [
    ("red-kite", 1.82, 0.26, 0.34, 0.365),
    ("short-toed-eagle", 1.84, 0.335, 0.245, 0.413),
    ("long-legged-buzzard", 1.46, 0.284, 0.234, 0.392),
]


def build(k):
    name, span, chord, length, period = species[k]
    g = dict(
        asset=dict(version="2.0", generator="Tidal flight studies"),
        scene=0,
        scenes=[dict(nodes=[0, 1])],
        nodes=[dict(name="root", children=[]), dict(name=name, mesh=0, skin=0)],
        meshes=[],
        accessors=[],
        bufferViews=[],
        animations=[],
        materials=[
            dict(
                name="Feathers",
                doubleSided=True,
                pbrMetallicRoughness=dict(metallicFactor=0, roughnessFactor=0.82),
            )
        ],
    )
    b = bytearray()
    joints = [0]
    pivot = [np.zeros(3)]

    def bone(label, xyz, parent=0):
        n = len(g["nodes"])
        p = np.array(xyz)
        g["nodes"].append(
            dict(name=label, translation=(p - pivot[parent]).tolist(), children=[])
        )
        g["nodes"][joints[parent]]["children"].append(n)
        joints.append(n)
        pivot.append(p)
        return len(joints) - 1

    head = bone("head", [0, 0.026, 0.148])
    tail = bone("tail", [0, 0, -0.144])
    V = []
    C = []
    J = []
    W = []
    F = []

    def point(p, c, j):
        V.append(p)
        C.append(np.clip(c, 0, 1))
        if isinstance(j, tuple):
            a, d, t = j
            J.append([a, d, 0, 0])
            W.append([1 - t, t, 0, 0])
        else:
            J.append([j, 0, 0, 0])
            W.append([1, 0, 0, 0])

    def grid(u, v, fn):
        start = len(V)
        for i in range(u + 1):
            for m in range(v + 1):
                fn(i / u, m / v)
                if i and m:
                    a = start + i * (v + 1) + m
                    F.extend([[a - v - 2, a - v - 1, a], [a - v - 2, a, a - 1]])

    def oval(center, r, c, j=0, lower=None):
        def fn(t, q):
            h = -cos(pi * t)
            r1 = sin(pi * t)
            ink = c if h > -0.1 or lower is None else lower
            point(
                np.array(center)
                + np.array(r) * [r1 * cos(q * 2 * pi), h, r1 * sin(q * 2 * pi)],
                np.array(ink) * (0.94 + 0.06 * sin(q * 38)),
                j,
            )

        grid(12, 24, fn)

    dark = np.array([0.034, 0.024, 0.019])
    pale = np.array([0.77, 0.70, 0.55])
    rust = np.array([0.37, 0.112, 0.038])
    back = [rust * 0.69, dark * 2.6, rust * 0.59][k]
    breast = [rust, pale, pale * 0.82][k]
    oval([0, 0, 0], [0.079, 0.091, 0.228], back, 0, breast)
    oval([0, 0.035, 0.146], [0.069, 0.074, 0.09], back, head, breast * 0.8)
    face = [pale * 0.64, dark * 3.7, rust * 0.87][k]
    oval([0, 0.059, 0.214], [0.061, 0.064, 0.069], face, head, face * 0.9)
    # 头顶至颈背的细纵纹，绕开眼区。
    for slot in range(-14, 15):
        base = slot * 0.095

        def crown(t, q):
            phi = 0.93 - t * (1.84 + 0.2 * sin(slot * 4.0))
            a = base + 0.044 * (2 * q - 1) * sin(t * pi) ** 0.7 + 0.13 * sin(phi) * base
            point(
                [
                    0.0616 * cos(phi) * sin(a),
                    0.059 + 0.0647 * cos(phi) * cos(a),
                    0.214 + 0.0696 * sin(phi),
                ],
                face * (0.36 + 0.32 * t),
                head,
            )

        grid(10, 2, crown)
    for s in (-1, 1):
        oval([s * 0.050, 0.068, 0.243], [0.012, 0.014, 0.017], dark * 0.62, head)
        # 眉脊向前收低，喙基加鼻孔。
        oval([s * 0.049, 0.081, 0.242], [0.015, 0.005, 0.024], face * 0.79, head)
        oval([s * 0.021, 0.054, 0.284], [0.003, 0.003, 0.005], dark * 0.4, head)

        oval(
            [s * 0.052, 0.069, 0.245], [0.011, 0.011, 0.011], [0.81, 0.44, 0.044], head
        )
        oval(
            [s * 0.058, 0.07, 0.249], [0.007, 0.008, 0.008], [0.005, 0.003, 0.002], head
        )
        oval([s * 0.061, 0.073, 0.253], [0.002, 0.002, 0.002], [1, 1, 1], head)
        oval([s * 0.032, -0.054, -0.117], [0.019, 0.018, 0.053], [0.35, 0.19, 0.042])
    oval([0, 0.048, 0.272], [0.024, 0.017, 0.025], [0.66, 0.34, 0.018], head)

    def bill(t, q):
        r = (1 - t) ** 0.7
        point(
            [
                0.022 * r * cos(q * 2 * pi),
                0.052 - 0.032 * t**3 + 0.018 * r * sin(q * 2 * pi),
                0.28 + 0.041 * t,
            ],
            dark * 0.62,
            head,
        )

    grid(10, 12, bill)
    oval([0, 0.039, 0.29], [0.015, 0.006, 0.023], dark * 0.78, head)
    # 胸部纵纹沿椭球表面展开。
    for row in range(6):
        for slot in range(15):
            a = (slot - 7) * 0.179 + 0.04 * sin(row * 4)
            z = 0.13 - row * 0.043 + 0.007 * sin(slot * 4)

            def mark(t, q):
                zz = z + 0.027 * (t - 0.5)
                angle = a + 0.038 * (q - 0.5) * sin(pi * t)
                v = (1 - (zz / 0.228) ** 2) ** 0.5
                point(
                    [0.0796 * v * sin(angle), -0.0917 * v * cos(angle), zz],
                    back * 0.52,
                    0,
                )

            grid(4, 2, mark)

    def vane(a, d, width, col, j, bar=False):
        a = np.array(a)
        d = np.array(d)
        axis = d - a
        side = np.array([axis[2], 0, -axis[0]])
        side /= np.linalg.norm(side)

        def fn(t, q):
            m = q * 2 - 1
            bulge = sin(t * pi) ** 0.55
            pos = (
                a
                + t * axis
                + side * m * width * bulge * (1.39 - 0.9 * t)
                + [0, 0.005 * bulge * (1 - m * m), 0]
            )
            tint = col * (0.88 + 0.12 * q + 0.12 * (q == 0.5))
            if (
                k == 1
                and g["nodes"][joints[j if isinstance(j, int) else j[0]]][
                    "name"
                ].endswith(".hand")
                and t < 0.62
            ):
                tint = pale * (0.21 + 0.25 * (1 - t))
            if bar and (
                0.76 < t < 0.9 or k == 1 and (0.3 < t < 0.4 or 0.55 < t < 0.63)
            ):
                tint = dark
            # 羽根与掌翼连续混合，减少转腕时硬折。
            if isinstance(j, int) and g["nodes"][joints[j]]["name"].endswith(".hand"):
                point(pos, tint, (wrist, j, 0.18 + 0.82 * min(1.0, t * 2.15)))
            else:
                point(pos, tint, j)

        grid(16, 4, fn)

    for f in range(12):
        h = (f - 5.5) / 5.5
        tip = length * (0.61 + 0.39 * abs(h) ** 1.4 if k == 0 else 1 - 0.13 * h * h)
        j = bone("rectrix%02d" % f, [h * 0.025, 0, -0.15], tail)
        vane(
            [h * 0.023, 0, -0.13],
            [h * 0.126, 0.005 - abs(h) * 0.012, -0.15 - tip],
            0.027,
            [rust * 1.2, pale * 0.86, rust * 1.6][k],
            j,
            k == 1,
        )
    for s in [-1, 1]:
        label = "L" if s > 0 else "R"
        half = span / 2
        arm = bone(label + ".arm", [s * 0.049, 0.025, 0.05])
        wrist = bone(label + ".wrist", [s * half * 0.47, 0.038, 0.068], arm)
        hand = bone(label + ".hand", [s * half * 0.73, 0.035, 0.04], wrist)

        def joint(t):
            if t < 0.12:
                return (0, arm, min(1, max(0, (t - 0.035) / 0.085)))
            if t < 0.60:
                return (arm, wrist, float(np.clip((t - 0.36) / 0.20, 0, 1)))
            return (wrist, hand, float(np.clip((t - 0.62) / 0.18, 0, 1)))

        def wing(t, q):
            x = 0.036 + 0.718 * t
            lead = 0.105 + 0.046 * sin(x * pi) - 0.19 * x**4
            y = 0.02 + 0.047 * sin(x * pi) + 0.012 * sin(q * pi)
            point(
                [s * half * x, y, lead - q * chord * (1 - 0.79 * x**4)],
                back * (1 - 0.48 * q),
                joint(x),
            )

        grid(32, 10, wing)
        for f in range(18):
            u = f / 17
            x = 0.09 + 0.66 * u
            z = 0.093 + 0.04 * sin(x * pi)
            vane(
                [s * half * x, 0.04, z - 0.061],
                [
                    s * half * (x + 0.055 + 0.069 * u),
                    0.003 + 0.044 * sin(x * pi),
                    z - chord * (1.11 - 0.13 * u),
                ],
                0.041,
                back * (0.6 + 0.13 * sin(f * 7)),
                joint(x),
                k == 1,
            )
        for f in range(10):
            u = f / 9
            x = 0.596 + 0.125 * u
            # 每种猛禽采用不同的外翼轮廓。
            end = [
                [0.75, 0.793, 0.844, 0.891, 0.94, 0.981, 1.0, 0.996, 0.957, 0.913],
                [0.765, 0.826, 0.887, 0.946, 0.988, 1.0, 0.996, 0.977, 0.941, 0.879],
                [0.752, 0.817, 0.881, 0.929, 0.983, 1.0, 0.982, 0.957, 0.904, 0.868],
            ][k][f]
            z = -chord * (1.04 - [1.11, 1.34, 1.23][k] * u)
            vane(
                [s * x * half, 0.048, 0.082 - 0.19 * (1 - u)],
                [s * end * half, 0.032 + [0.056, 0.032, 0.042][k] * u, z],
                (0.033 if k != 1 else 0.037) * (0.97 + 0.13 * cos(f)),
                dark * (1.48 + 0.26 * cos(f)) if k != 1 else dark * 2.1,
                hand,
                False,
            )
        for f in range(27):
            x = 0.09 + f * 0.024
            lead = 0.105 + 0.046 * sin(x * pi) - 0.19 * x**4
            y = 0.034 + 0.046 * sin(x * pi)
            vane(
                [s * x * half, y, lead - 0.02],
                [
                    s * (x + 0.053) * half,
                    y + 0.004,
                    lead - chord * (0.58 + 0.044 * sin(f * 1.36)),
                ],
                0.026,
                back * (1 + 0.12 * sin(f * 3)),
                joint(x),
            )
    # 顶点法线与蒙皮
    a = np.array(V)
    faces = np.array(F)
    norm = np.zeros_like(a)
    n = np.cross(a[faces[:, 1]] - a[faces[:, 0]], a[faces[:, 2]] - a[faces[:, 0]])
    for i in range(3):
        np.add.at(norm, faces[:, i], n)
    size = np.linalg.norm(norm, axis=1)
    norm[size < 1e-12] = [0, 1, 0]
    norm /= np.linalg.norm(norm, axis=1)[:, None]
    attrs = {
        key: add(g, b, val, kind, typ)
        for key, val, kind, typ in [
            ("POSITION", a, "VEC3", 5126),
            ("NORMAL", norm, "VEC3", 5126),
            ("COLOR_0", C, "VEC3", 5126),
            ("WEIGHTS_0", W, "VEC4", 5126),
            ("JOINTS_0", J, "VEC4", 5123),
        ]
    }
    g["meshes"] = [
        dict(
            primitives=[
                dict(
                    attributes=attrs,
                    material=0,
                    indices=add(g, b, faces.flatten(), "SCALAR", 5123),
                )
            ]
        )
    ]
    inv = np.tile(np.eye(4), (len(joints), 1, 1))
    inv[:, 3, :3] = -np.array(pivot)
    g["skins"] = [
        dict(
            joints=joints,
            inverseBindMatrices=add(g, b, inv.reshape(-1, 16), "MAT4"),
            skeleton=0,
        )
    ]
    for node in g["nodes"]:
        if node.get("children") == []:
            del node["children"]
    phase = np.linspace(0, 2 * pi, 49)
    for mode, duration in zip(
        [
            "FlightBeat",
            "FlightGlide",
            "FlightBank",
            ["TailRudder", "Hover", "WindHover"][k],
        ],
        [period, 3.6, 4.8, period if k else 2.7],
    ):
        tracks = []
        bank = mode == "FlightBank"
        flap = mode in ("FlightBeat", "Hover", "WindHover")
        for j in joints:
            key = g["nodes"][j]["name"]
            s = 1 if key.startswith("L") else -1
            rot = np.zeros((len(phase), 3))
            if "." in key:
                l = ["arm", "wrist", "hand"].index(key.split(".")[1])
                w = phase - l * 0.37 + 0.11 * np.sin(phase)
                rot[:, 2] = s * (
                    [29, 13, 10][l] * np.cos(w)
                    if flap
                    else [8, -6, 5][l] + 2 * np.sin(w)
                )
                rot[:, 1] = s * (
                    [1, 12, 8][l] * np.maximum(0, np.sin(-w))
                    if flap
                    else 1.5 * np.sin(w)
                )
                rot[:, 0] = [1, 5, 10][l] * np.sin(w) if flap else -2
            if key == "root":
                rot[:, 2] = 22 * np.sin(phase) if bank else 1.2 * np.sin(phase)
                rot[:, 0] = -16 if "Hover" in mode else 1.7 * np.cos(phase)
            if key == "head":
                rot[:, 2] = -0.81 * (22 if bank else 1.2) * np.sin(phase)
                rot[:, 0] = 20 if "Hover" in mode else -1.3 * np.cos(phase)
            if key == "tail":
                rot[:, 1] = (16 if mode == "TailRudder" else 5) * np.sin(phase)
                rot[:, 2] = (-19 if k == 0 else -6) * np.sin(phase)
            if key.startswith("rectrix"):
                rot[:, 1] = -(int(key[-2:]) - 5.5) * (0.47 + 0.36 * np.sin(phase))
            tracks.append(
                (j, "rotation", R.from_euler("xyz", rot, degrees=True).as_quat())
            )
        clip(g, b, mode, duration, tracks)
    from plumage import dress

    dress(g, b, name)
    save(g, b, name)


if __name__ == "__main__":
    for k in range(3):
        build(k)
