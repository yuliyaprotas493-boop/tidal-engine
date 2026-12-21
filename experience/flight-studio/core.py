import json, struct, pathlib

root = pathlib.Path(__file__).resolve().parent.parent / "bird-model-handoff"
files = [
    root / f
    for f in [
        "barnacle-goose/folded-feathers/M01-Branta-Folded-Fine-Bars-LOD0.glb",
        "barnacle-goose/folded-feathers/M01-Branta-Folded-Fine-Bars-LOD1.glb",
        "barnacle-goose/walk-anatomy-lod0/M01-Branta-Both-Upper-Legs-Anatomy-Study-LOD0.glb",
        "barnacle-goose/walk-anatomy-lod1/M01-Branta-Both-Upper-Legs-Anatomy-Study-LOD1.glb",
        "caspian-tern/精模_CaspianTern_LOD0.glb",
        "caspian-tern/精模_CaspianTern_LOD1.glb",
        "red-kite/tail-only/New-RedKite-Tail-Module.glb",
        "rough-legged-hawk/精模_RoughLeggedHawk_LOD0.glb",
        "rough-legged-hawk/精模_RoughLeggedHawk_LOD1.glb",
        "white-fronted-goose/cinematic-source/Anser_albifrons_Cinematic.glb",
        "white-fronted-goose/lighting-study/M02_Anser_Eye_Low_Reflection_LOD0.glb",
        "white-fronted-goose/lighting-study/M02_Anser_Eye_Low_Reflection_LOD1.glb",
        "white-stork/flight-lod1/精模_WhiteStork_LOD1.glb",
        "white-stork/ground-stance/精模_WhiteStork_LOD0.glb",
        "white-stork/ground-stance/精模_WhiteStork_LOD1.glb",
        "white-stork/wing-experiment/精模_WhiteStork_LOD0.glb",
        "white-stork/wing-experiment/精模_WhiteStork_LOD1.glb",
        "wood-stork/eye/精模_WoodStork_LOD0.glb",
        "wood-stork/eye/精模_WoodStork_LOD1.glb",
        "wood-stork/glide/精模_WoodStork_LOD0.glb",
        "wood-stork/glide/精模_WoodStork_LOD1.glb",
    ]
]


def read(p):
    b = p.read_bytes()
    n = struct.unpack_from("<I", b, 12)[0]
    return json.loads(b[20 : 20 + n]), bytearray(b[28 + n :])


import numpy as np
from scipy.spatial.transform import Rotation as R, Slerp


def arr(g, b, k):
    a = g["accessors"][k]
    v = g["bufferViews"][a["bufferView"]]
    return np.frombuffer(
        b,
        {5126: "<f4", 5123: "<u2", 5121: "u1", 5125: "<u4"}[a["componentType"]],
        a["count"] * {"VEC3": 3, "VEC4": 4, "SCALAR": 1, "MAT4": 16}[a["type"]],
        v.get("byteOffset", 0) + a.get("byteOffset", 0),
    ).reshape(a["count"], -1)


out = pathlib.Path(__file__).resolve().parent / "models"


def add(g, b, data, kind, ctype=5126):
    a = np.asarray(data, dtype={5126: "<f4", 5123: "<u2", 5125: "<u4"}[ctype])
    assert np.isfinite(a).all()
    b.extend(bytes(-len(b) % 4))
    g["bufferViews"].append(dict(buffer=0, byteOffset=len(b), byteLength=a.nbytes))
    b.extend(a.tobytes())
    d = dict(
        bufferView=len(g["bufferViews"]) - 1,
        componentType=ctype,
        count=len(a),
        type=kind,
    )
    if kind in ("SCALAR", "VEC3"):
        d.update(
            min=a.reshape(len(a), -1).min(0).tolist(),
            max=a.reshape(len(a), -1).max(0).tolist(),
        )
    g["accessors"].append(d)
    return len(g["accessors"]) - 1


def clip(g, b, name, period, tracks):
    a = dict(name=name, channels=[], samplers=[])
    t = add(g, b, np.linspace(0, period, len(tracks[0][2])), "SCALAR")
    for node, path, v in tracks:
        if path == "rotation":
            v = R.from_quat(v).as_quat()
            for j in range(1, len(v)):
                if v[j] @ v[j - 1] < 0:
                    v[j] *= -1
        v[-1] = v[0]
        a["channels"].append(
            dict(sampler=len(a["samplers"]), target=dict(node=node, path=path))
        )
        a["samplers"].append(
            dict(
                input=t,
                output=add(g, b, v, "VEC4" if path == "rotation" else "VEC3"),
                interpolation="LINEAR",
            )
        )
    g["animations"].append(a)


def save(g, b, name):
    g["buffers"] = [dict(byteLength=len(b))]
    h = json.dumps(g, separators=(",", ":"), ensure_ascii=False).encode()
    h += b" " * (-len(h) % 4)
    b.extend(bytes(-len(b) % 4))
    (out / (name + ".glb")).write_bytes(
        struct.pack("<4sIII4s", b"glTF", 2, 28 + len(h) + len(b), len(h), b"JSON")
        + h
        + struct.pack("<I4s", len(b), b"BIN\0")
        + b
    )
