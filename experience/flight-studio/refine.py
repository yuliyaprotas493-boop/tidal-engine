from core import *
import hashlib, csv

# 输入序号、半翼展、翼型拱度、翼尖后掠、振翅周期、末端延迟。
jobs = [
    (2, 0.68, 0.014, 0.019, 0.292, 0.044),
    (4, 0.60, 0.012, 0.032, 0.253, 0.069),
    (7, 0.69, 0.027, 0.022, 0.365, 0.057),
    (9, 0.74, 0.017, 0.015, 0.317, 0.042),
    (13, 0.98, 0.032, 0.026, 0.452, 0.065),
    (19, 0.86, 0.028, 0.023, 0.421, 0.061),
]
manifest = {
    r["file"]: r["sha256"]
    for r in csv.DictReader((root / "MANIFEST.tsv").open(), delimiter="\t")
}


def refine(job):
    i, span, arch, sweep, period, delay = job
    p = files[i]
    name = p.relative_to(root).parts[0]
    assert (
        hashlib.sha256(p.read_bytes()).hexdigest()
        == manifest[p.relative_to(root).as_posix()]
    )
    g, b = read(p)
    # 对展开翼做连续形变，保留躯干、尾部和附肢。逆转置修正法线。
    x, z = (2, 0) if i == 2 else (0, 2)
    sign = 1 if i == 9 else -1
    for m in g["meshes"]:
        for prim in m["primitives"]:
            attr = prim["attributes"]
            k = attr["POSITION"]
            v = arr(g, b, k)
            if np.max(abs(v[:, x])) < 0.55 * span:
                continue
            t = np.clip((abs(v[:, x]) / span - 0.26) / 0.74, 0, 1)
            dt = np.sign(v[:, x]) / (span * 0.74) * ((t > 0) & (t < 1))
            if i in (4, 7, 13, 19) and "COLOR_0" in attr:
                # 根据外翼位置渐变处理飞羽色带。
                color = arr(g, b, attr["COLOR_0"])
                radius = abs(v[:, 0]) / span
                phase = radius * 34 + v[:, 2] * 3.3
                barb = np.cos(phase * 2 * np.pi)
                color[:, :3] *= 0.931 + 0.069 * barb[:, None]
                if i in (13, 19):
                    dark = np.clip((radius - 0.692) / 0.17, 0, 1)
                    color[:, :3] *= 1 - 0.91 * dark[:, None]
                if i == 4:
                    lower = np.clip((0.179 - v[:, 1]) * 110, 0, 1)
                    color[:, :3] *= 1 - 0.49 * lower[:, None] * np.clip(
                        (radius[:, None] - 0.53) * 3, 0, 1
                    )
                    edge = np.clip((0.035 - v[:, 2]) * 12, 0, 1) * np.clip(
                        radius * 4, 0, 1
                    )
                    v[:, 2] += 0.006 * edge * barb
            v[:, 1] += arch * np.sin(t * np.pi) ** 2
            v[:, z] += sign * sweep * t * t
            n = arr(g, b, attr["NORMAL"])
            n[:, x] -= dt * (
                n[:, 1] * arch * np.pi * np.sin(2 * np.pi * t)
                + n[:, z] * sign * sweep * 2 * t
            )
            n[:] /= np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-8)
            g["accessors"][k].update(min=v.min(0).tolist(), max=v.max(0).tolist())
    b = bytearray(b)
    if i == 4:
        from vanes import fit

        fit(g, b)
    for mat in g["materials"]:
        label = mat["name"].lower()
        pbr = mat["pbrMetallicRoughness"]
        if any(w in label for w in ["plumage", "feather", "covert", "body"]):
            pbr.update(metallicFactor=0, roughnessFactor=0.79)
        if any(w in label for w in ["cornea", "eye / transparent"]):
            pbr.update(metallicFactor=0, roughnessFactor=0.26)
    # 保留原动作。对原姿态做周期重采样，动作相位沿翼展传播。
    for source in list(g["animations"]):
        label = source["name"].lower()
        mode = next(
            (
                j
                for j, keys in enumerate([("flap", "wingbeat"), ("glide",), ("bank",)])
                if any(k in label for k in keys)
            ),
            None,
        )
        if mode is None:
            continue
        a = source
        tracks = []
        u = np.linspace(0, 1, 41)
        for c in a["channels"]:
            target = c["target"]
            node = target["node"]
            path = target["path"]
            key = g["nodes"][node]["name"].lower()
            sm = a["samplers"][c["sampler"]]
            t = arr(g, b, sm["input"]).ravel().astype(float)
            v = arr(g, b, sm["output"]).astype(float)
            if len(t) == 1 or np.max(abs(v - v[0])) < 1e-6:
                vals = np.tile(v[0], (len(u), 1))
            else:
                t = (t - t[0]) / (t[-1] - t[0])
                # 末帧跨回首帧，保留两端的过渡。
                t = np.r_[t * (len(t) - 1) / len(t), 1.0]
                v = np.vstack([v, v[0]])
                lag = 0
                if any(k in key for k in ["radius", "forearm", "forewing"]):
                    lag = 0.32
                if "hand" in key or "remex" in key:
                    lag = 0.65
                if "tip" in key:
                    lag = 1
                if "tail" in key:
                    lag = 0.46
                if "remex" in key:
                    lag += int(key[5:7]) * 0.009
                phase = (
                    (u + 0.039 * np.sin(2 * np.pi * u) - delay * lag) % 1
                    if mode == 0
                    else u
                )
                if path == "rotation":
                    vals = Slerp(t, R.from_quat(v))(phase).as_quat()
                else:
                    vals = np.stack([np.interp(phase, t, q) for q in v.T], 1)
            if path == "rotation" and mode > 0:
                angle = 2 * np.pi * u
                extra = np.zeros((len(u), 3))
                if key == "head":
                    extra[:, 1] = (0.025 if mode == 1 else 0.052) * np.sin(angle)
                if key == "tail":
                    extra[:, 0] = 0.032 * np.sin(angle - 0.4)
                    extra[:, 2] = 0.047 * np.sin(angle)
                if "humerus" in key or "upperwing" in key:
                    extra[:, 0] = (0.016 if ".l" in key else -0.016) * np.sin(angle)
                vals = (R.from_quat(vals) * R.from_rotvec(extra)).as_quat()
            tracks.append((node, path, vals))
        clip(
            g,
            b,
            ["FlightBeat", "FlightGlide", "FlightBank"][mode],
            [period, period * 7, period * 6][mode],
            tracks,
        )
    from plumage import dress

    dress(g, b, name)
    if name == "white-fronted-goose":
        from fit_feather_tips import fit_free_tips
        fit_free_tips(g, b)
    save(g, b, name)
    print(name, len(g["animations"]))


if __name__ == "__main__":
    for job in jobs:
        refine(job)
