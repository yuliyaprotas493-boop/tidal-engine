"""Refine the exposed bill and frontlet on the public flight-studio goose.

Run offline: python refine_whitefront_face.py original.glb refined.glb
The input is the previously approved feather-contour asset. No telemetry,
photo textures, runtime dependencies or new mesh primitives are introduced.
"""
import argparse
import hashlib
import io
import json
from pathlib import Path
import struct

import numpy as np
from PIL import Image

from core import arr, read

SOURCE = "b3cc24bb2a559c51cd07c4bacf5adaa866264d0802864e6c9043b631c6c03c3c"


def smooth(low, high, x):
    t = np.clip((x - low) / (high - low), 0, 1)
    return t * t * (3 - 2 * t)


def bill(source):
    x, y, z = source.T
    dist = -z - .354
    exposed = smooth(0, .055, dist)
    width = .51 + .15 * smooth(.044, .083, -z - .338)
    return np.stack((x * width, y - .0034 * exposed, z + .0163 * exposed), axis=1)


def foreface(source):
    x, y, z = source.T
    k = smooth(.3265, .363, -z)
    return np.stack((x * (1 - .30 * k), y - (y - .13) * .21 * k, z), axis=1)


def attribute(g, buf, part, name):
    index = part["attributes"][name]
    a = g["accessors"][index]
    if a["type"] == "VEC2":  # studio.core.arr only handles XYZ, matrices and weights
        v = g["bufferViews"][a["bufferView"]]
        assert a["componentType"] == 5126
        return np.ndarray((a["count"], 2), "<f4", buf, v.get("byteOffset", 0) + a.get("byteOffset", 0),
                          (v.get("byteStride", 8), 4))
    return arr(g, buf, index)


def deform(g, buf, part, shape):
    pos = attribute(g, buf, part, "POSITION")
    normals = attribute(g, buf, part, "NORMAL")
    p = pos.astype("f8")
    changed = np.max(np.abs(shape(p) - p), axis=1) > 1e-12
    p = p[changed]
    pos[changed] = shape(p)
    # Transport the existing sculpted normals; averaging face normals here
    # would erase the pore, bill edge, and smooth shading around the nares.
    delta = 1e-6
    j = np.stack([(shape(p + e) - shape(p - e)) / (2 * delta)
                  for e in delta * np.eye(3)], axis=-1)
    n = np.linalg.solve(j.transpose(0, 2, 1), normals[changed, :, None].astype("f8"))[:, :, 0]
    normals[changed] = n / np.linalg.norm(n, axis=1)[:, None]
    for name in ("POSITION", "NORMAL"):
        a = g["accessors"][part["attributes"][name]]
        v = attribute(g, buf, part, name)
        if "min" in a:
            a["min"] = v.min(0).tolist()
        if "max" in a:
            a["max"] = v.max(0).tolist()


def image(g, buf, i):
    view = g["bufferViews"][g["images"][i]["bufferView"]]
    start = view.get("byteOffset", 0)
    return Image.open(io.BytesIO(buf[start:start + view["byteLength"]]))


def frontlet(g, buf, body):
    uv = attribute(g, buf, body, "TEXCOORD_0")
    pos = attribute(g, buf, body, "POSITION").astype("f8")
    z = -pos[:, 2]
    # Locate the existing feather-shaped brown/white boundary separately
    # for each UV row. Only remap the feathers anterior to the eye.
    rgb = np.asarray(image(g, buf, 1))
    h, w = rgb.shape[:2]
    search = int(.90 * w)
    edge = (search + np.argmax(rgb[:, search:, 0] > 170, axis=1)) / (w - 1)
    u = uv[:, 0].copy()
    row = np.interp(uv[:, 1] * (h - 1), np.arange(h), edge)
    margin = .345 + .010 * (1 - smooth(.116, .144, pos[:, 1])) + .012 * smooth(.150, .170, pos[:, 1])
    target = np.minimum(.999, row + (z - margin) * 1.24)
    uv[:, 0] = u + (target - u) * smooth(.308, .327, z)


def keratin(g, buf, image_id):
    rgb = np.asarray(image(g, buf, image_id).convert("RGB"), dtype="f8") / 255.
    h, w = rgb.shape[:2]
    u = np.linspace(0, 1, w)[None, :]
    v = np.linspace(0, 1, h)[:, None]
    red = rgb[:, :, 0]
    nail = smooth(.83, .98, u)
    t = (1 - nail) * smooth(.26, .6, red)
    rgb[:, :, 0] += .033 * t + .050 * nail
    rgb[:, :, 1] += .010 * t + .043 * nail
    rgb[:, :, 2] += .105 * t + .039 * nail
    v = np.minimum(v, 1 - v)
    oval = ((u - .377) / .045)**2 + ((v - .194 + (u - .377) * .16) / .017)**2
    dark = np.exp(-1.2 * oval)
    rim = np.exp(-((np.sqrt(oval) - 1.17) / .29)**2) * smooth(.18, .212, v)
    rgb[:, :, 0] -= .022 * dark
    rgb[:, :, 1] -= .090 * dark
    rgb[:, :, 2] -= .059 * dark
    rgb[:, :, 0] += .042 * rim
    rgb[:, :, 1] += .028 * rim
    rgb[:, :, 2] += .016 * rim
    ivory = smooth(.84, .965, u) * smooth(.345, .56, red)
    rgb[:, :, 0] += .032 * ivory
    rgb[:, :, 1] += .042 * ivory
    rgb[:, :, 2] += .025 * ivory
    out = io.BytesIO()
    Image.fromarray(np.uint8(np.clip(rgb, 0, 1) * 255 + .5)).save(
        out, format="JPEG", quality=93, subsampling=0, optimize=True)
    new = out.getvalue()
    view = g["bufferViews"][g["images"][image_id]["bufferView"]]
    start = view.get("byteOffset", 0)
    used = (view["byteLength"] + 3) & ~3
    replacement = new + bytes(-len(new) % 4)
    view["byteLength"] = len(new)
    for other in g["bufferViews"]:
        if other.get("byteOffset", 0) > start:
            other["byteOffset"] += len(replacement) - used
    return buf[:start] + replacement + buf[start + used:]


def refine(source, dest):
    if source.resolve() == dest.resolve() or hashlib.sha256(source.read_bytes()).hexdigest() != SOURCE:
        raise ValueError("Keep the input in Git; expected the published previous contour revision.")
    g, buf = read(source)
    body, beak = (g["meshes"][0]["primitives"][i] for i in (0, 7))
    deform(g, buf, body, foreface)
    deform(g, buf, beak, bill)
    frontlet(g, buf, body)
    buf = keratin(g, buf, 5)
    g["buffers"][0]["byteLength"] = len(buf)
    h = json.dumps(g, separators=(",", ":"), ensure_ascii=False).encode()
    h += b" " * (-len(h) % 4)
    dest.write_bytes(struct.pack("<4sIII4s", b"glTF", 2, 28 + len(h) + len(buf), len(h), b"JSON")
                     + h + struct.pack("<I4s", len(buf), b"BIN\0") + buf)


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("source", type=Path)
    p.add_argument("dest", type=Path)
    args = p.parse_args()
    refine(args.source, args.dest)
