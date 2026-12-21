"""检查骨架、权重、关键帧、循环接缝及变形幅度。"""

from core import *
import hashlib


def verify(p):
    g, b = read(p)
    skin = g["skins"][0]
    nodes = g["nodes"]
    inverse = (
        arr(g, b, skin["inverseBindMatrices"]).reshape(-1, 4, 4).transpose(0, 2, 1)
    )
    parent = {j: i for i, n in enumerate(nodes) for j in n.get("children", [])}
    pts = []
    joints = []
    weights = []
    for m in g["meshes"]:
        for prim in m["primitives"]:
            a = prim["attributes"]
            v, j, w = [
                arr(g, b, a[key]) for key in ("POSITION", "JOINTS_0", "WEIGHTS_0")
            ]
            assert j.max() < len(skin["joints"]) and np.isfinite(v).all()
            assert np.min(w) >= 0 and np.max(abs(w.sum(1) - 1)) < 0.003
            assert arr(g, b, prim["indices"]).max() < len(v)
            sample = slice(None, None, max(1, len(v) // 200))
            pts.append(v[sample])
            joints.append(j[sample])
            weights.append(w[sample])
    pts = np.vstack(pts)
    pts = np.c_[pts, np.ones(len(pts))]
    joints = np.vstack(joints)
    weights = np.vstack(weights)
    values = {}
    for a in g["animations"]:
        if a["name"] not in [
            "FlightBeat",
            "FlightGlide",
            "FlightBank",
            "TailRudder",
            "WindHover",
        ] and not (a["name"] == "Hover" and p.stem == "short-toed-eagle"):
            continue
        tracks = {}
        for c in a["channels"]:
            sm = a["samplers"][c["sampler"]]
            times = arr(g, b, sm["input"]).ravel()
            v = arr(g, b, sm["output"])
            assert np.isfinite(v).all() and np.all(np.diff(times) > 0)
            assert np.array_equal(v[0], v[-1]) and len(v) == len(times)
            if c["target"]["path"] == "rotation":
                assert np.max(abs(np.linalg.norm(v, axis=1) - 1)) < 0.0001
            tracks[c["target"]["node"], c["target"]["path"]] = v
        frames = []
        for f in range(len(times)):
            cache = {}

            def mat(i):
                if i in cache:
                    return cache[i]
                n = nodes[i]

                def get(k, d):
                    return tracks[i, k][f] if (i, k) in tracks else n.get(k, d)

                local = np.eye(4)
                local[:3, :3] = R.from_quat(
                    get("rotation", [0, 0, 0, 1])
                ).as_matrix() * get("scale", [1] * 3)
                local[:3, 3] = get("translation", [0] * 3)
                cache[i] = mat(parent[i]) @ local if i in parent else local
                return cache[i]

            sk = np.stack([mat(i) for i in skin["joints"]]) @ inverse
            frames.append(np.einsum("nkjl,nl,nk->nj", sk[joints], pts, weights)[:, :3])
        frames = np.array(frames)
        assert np.isfinite(frames).all() and abs(frames).max() < 4
        assert np.max(abs(frames[-1] - frames[0])) < 1e-5
        motion = np.ptp(frames, axis=0).max()
        assert motion > 0.0005, (p, a["name"])
        values[a["name"]] = [round(float(times[-1]), 4), round(float(motion), 4)]
    assert len(values) >= 3
    return dict(
        joints=len(inverse),
        clips=len(g["animations"]),
        new=values,
        sha256=hashlib.sha256(p.read_bytes()).hexdigest(),
    )


if __name__ == "__main__":
    results = {p.stem: verify(p) for p in sorted(out.glob("*.glb"))}
    assert len(results) == 9
    print(
        "PASS",
        len(results),
        sum(len(d["new"]) for d in results.values()),
        sum(d["clips"] for d in results.values()),
    )
    (out.parent / "audit.json").write_text(json.dumps(results, indent=2))
