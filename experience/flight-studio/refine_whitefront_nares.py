"""Sculpt the existing external nares on the public White-fronted Goose GLB.

Run offline against the #100 model. Only bill POSITION and NORMAL bytes can
change. The GLB header, images, mesh connectivity, and rig are preserved.
"""
import argparse
import hashlib
from pathlib import Path

import numpy as np

from core import arr, read
from refine_whitefront_face import attribute, smooth

SOURCE = "40b40273e529fb641bec55566f42368d6fccca5209ef6ea9b2dd15ed741d599a"


def face_and_vertex_normals(xyz, triangles):
    a, b, c = xyz[triangles].transpose(1, 0, 2)
    faces = np.cross(b - a, c - a)
    vertices = np.zeros_like(xyz)
    for i in range(3):
        np.add.at(vertices, triangles[:, i], faces)
    return faces, vertices


def sculpt(source, output):
    if source.resolve() == output.resolve():
        raise ValueError("Keep the original: input and output must differ.")
    raw = source.read_bytes()
    if hashlib.sha256(raw).hexdigest() != SOURCE:
        raise ValueError("Expected the public post-#100 GLB.")
    gltf, binary = read(source)
    bill = gltf["meshes"][0]["primitives"][7]
    pos = attribute(gltf, binary, bill, "POSITION")
    normal = attribute(gltf, binary, bill, "NORMAL")
    uv = attribute(gltf, binary, bill, "TEXCOORD_0")
    ix = arr(gltf, binary, bill["indices"]).reshape(-1, 3)
    before = pos.astype(np.float64)

    # Each lateral surface has a naris on the same upper-bill UV strip. Form an
    # oblique vestibule into keratin, not an unrealistic hole across the bill.
    u, v = uv.T.astype(np.float64)
    x = (u - .385) / .067
    y = (np.minimum(v, 1 - v) - .192 + .071 * (u - .385)) / .030
    radius = np.sqrt(x*x + y*y)
    floor = -.00165 * (1 - smooth(.48, 1.06, radius)) * (1 - .15*np.clip(x, -1, 1))
    lip = .00038 * np.exp(-((radius-.99)/.29)**2) * smooth(-.85, .28, -y+.15*x)
    shift = (floor + lip) * (1 - smooth(1.25, 1.65, radius))
    pos[:, 0] += np.sign(pos[:, 0]) * shift
    pos[:, 1] += .13 * shift - .00019*np.exp(-((radius-.90)/.30)**2)*smooth(.25, 1, -y)

    # Shortest-arc transport of the previous artist normals preserves the
    # original keratin details around the rim. Only touch neighbouring vertices.
    moved = np.any(before != pos, axis=1)
    f0, n0 = face_and_vertex_normals(before, ix)
    f1, n1 = face_and_vertex_normals(pos.astype(np.float64), ix)
    area = np.linalg.norm(f0, axis=1)
    valid = area > 1e-11
    if np.any(np.sum(f0[valid] * f1[valid], axis=1) <= 0) or np.any(
        np.linalg.norm(f1[valid], axis=1) < .85 * area[valid]
    ):
        raise ValueError("Invalid bill winding or collapsed face.")
    ids = np.unique(ix[moved[ix].any(axis=1)])
    l0, l1 = (np.linalg.norm(n[ids], axis=1) for n in (n0, n1))
    ids = ids[(l0 > 1e-11) & (l1 > 1e-11)]
    a, b = (n[ids]/np.linalg.norm(n[ids], axis=1)[:, None] for n in (n0, n1))
    axis = np.cross(a, b)
    cosine = (a*b).sum(axis=1)
    if np.min(cosine) <= -.8:
        raise ValueError("Ill-conditioned normal rotation.")
    v = normal[ids].astype(np.float64)
    result = v + np.cross(axis, v) + np.cross(axis, np.cross(axis, v))/(1+cosine[:, None])
    normal[ids] = result/np.linalg.norm(result, axis=1)[:, None]

    # Extrema remain on the untouched bill outline, hence no metadata change.
    for key, value in (("POSITION", pos), ("NORMAL", normal)):
        meta = gltf["accessors"][bill["attributes"][key]]
        if ("min" in meta and value.min(0).tolist() != meta["min"]) or (
            "max" in meta and value.max(0).tolist() != meta["max"]
        ):
            raise ValueError("Accessor extrema would need updating.")
    output.write_bytes(raw[:len(raw)-len(binary)] + binary)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    sculpt(args.source, args.output)
