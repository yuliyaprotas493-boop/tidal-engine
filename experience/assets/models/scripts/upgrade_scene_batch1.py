#!/usr/bin/env python3
"""
V14-Scene Batch 1 (Polished): Replace low-poly blockout GLBs (M04, M06, M07, M08, M09, M10)
with high-detail, organically sculpted, vertex-AO-baked Nordic documentary 3D assets.

Principles & Contract preserved 100%:
- Zero changes to measured DEM, shoreline, or 3104 Movebank GPS data
- Exact filenames (粗模_M04_RedBarn_LOD0.glb, etc.) & glTF 2.0 node names
- +Y up, metres, ground-center local origin per variant
- POSITION + NORMAL + COLOR_0 (linear RGB) + indexed TRIANGLES (compatible with glb.rs)
- Soft crown-transferred foliage normals + volumetric canopy AO (zero origami diamonds, zero smooth balloons)
"""
import json
import math
import struct
from pathlib import Path
import numpy as np

MODELS_DIR = Path("experience/assets/models")


def srgb_to_lin(c):
    c = np.asarray(c, dtype=np.float32)
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


def euler_mat(rx, ry, rz):
    cx, sx = math.cos(rx), math.sin(rx)
    cy, sy = math.cos(ry), math.sin(ry)
    cz, sz = math.cos(rz), math.sin(rz)
    Rx = np.array([[1, 0, 0], [0, cx, -sx], [0, sx, cx]], dtype=np.float32)
    Ry = np.array([[cy, 0, sy], [0, 1, 0], [-sy, 0, cy]], dtype=np.float32)
    Rz = np.array([[cz, -sz, 0], [sz, cz, 0], [0, 0, 1]], dtype=np.float32)
    return Rz @ Ry @ Rx


# Precompute unit icosahedron for organic perturbed foliage tufts
_PHI = (1.0 + math.sqrt(5.0)) * 0.5
_ICO_V = np.array([
    [-1, _PHI, 0], [1, _PHI, 0], [-1, -_PHI, 0], [1, -_PHI, 0],
    [0, -1, _PHI], [0, 1, _PHI], [0, -1, -_PHI], [0, 1, -_PHI],
    [_PHI, 0, -1], [_PHI, 0, 1], [-_PHI, 0, -1], [-_PHI, 0, 1],
], dtype=np.float32)
_ICO_V /= np.linalg.norm(_ICO_V, axis=1, keepdims=True)
_ICO_F = np.array([
    [0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11],
    [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8],
    [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9],
    [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1],
], dtype=np.uint32)


# 4x2 Nordic PBR Atlas UV tiles (u0, v0, u1, v1) in glTF top-left UV space
TILE_BIRCH_LEAF   = (0.008, 0.008, 0.242, 0.492)
TILE_PINE_NEEDLE  = (0.258, 0.008, 0.492, 0.492)
TILE_SPRUCE_FROND = (0.508, 0.008, 0.742, 0.492)
TILE_ALDER_LEAF   = (0.758, 0.008, 0.992, 0.492)
TILE_WOOD_PLANKS  = (0.008, 0.508, 0.242, 0.992)
TILE_BIRCH_BARK   = (0.258, 0.508, 0.492, 0.992)
TILE_CONIFER_BARK = (0.508, 0.508, 0.742, 0.992)
TILE_GRANITE      = (0.758, 0.508, 0.992, 0.992)


class _SubBuf:
    def __init__(self):
        self.pos = []
        self.nrm = []
        self.col = []
        self.uv  = []
        self.idx = []

    def to_arrays(self):
        P = np.asarray(self.pos, dtype=np.float32)
        N = np.asarray(self.nrm, dtype=np.float32)
        nl = np.linalg.norm(N, axis=1, keepdims=True)
        N = np.where(nl > 1e-6, N / np.maximum(nl, 1e-6), np.array([0.0, 1.0, 0.0], dtype=np.float32))
        C = np.clip(np.asarray(self.col, dtype=np.float32), 0.0, 1.0)
        U = np.asarray(self.uv, dtype=np.float32)
        I = np.asarray(self.idx, dtype=np.uint32)
        return P, N, C, U, I


class MeshBuilder:
    def __init__(self):
        self.opaque = _SubBuf()
        self.foliage = _SubBuf()

    def add_quad(self, a, b, c, d, ca, cb=None, cc=None, cd=None, double_sided=False, uv_tile=None):
        a, b, c, d = map(lambda v: np.asarray(v, dtype=np.float32), (a, b, c, d))
        if cb is None: cb = ca
        if cc is None: cc = ca
        if cd is None: cd = ca
        n = np.cross(b - a, c - a)
        nl = np.linalg.norm(n)
        n = n / nl if nl > 1e-8 else np.array([0.0, 1.0, 0.0], dtype=np.float32)
        if uv_tile is not None:
            u0, v0, u1, v1 = uv_tile
            uvs = [[u0, v1], [u1, v1], [u1, v0], [u0, v0]]
        else:
            uvs = [[-1.0, -1.0]] * 4
        buf = self.opaque
        base = len(buf.pos)
        buf.pos.extend([a, b, c, d])
        buf.nrm.extend([n, n, n, n])
        buf.col.extend([ca, cb, cc, cd])
        buf.uv.extend(uvs)
        buf.idx.extend([base, base + 1, base + 2, base, base + 2, base + 3])
        if double_sided:
            base2 = len(buf.pos)
            buf.pos.extend([a, d, c, b])
            buf.nrm.extend([-n, -n, -n, -n])
            buf.col.extend([ca, cd, cc, cb])
            buf.uv.extend([uvs[0], uvs[3], uvs[2], uvs[1]])
            buf.idx.extend([base2, base2 + 1, base2 + 2, base2, base2 + 2, base2 + 3])

    def add_box(self, center, size, color, ao_bottom=0.72, ao_top=1.0, rot_y=0.0, rot_x=0.0, rot_z=0.0, uv_tile=None):
        hx, hy, hz = size[0] * 0.5, size[1] * 0.5, size[2] * 0.5
        corners = np.array([
            [-hx, -hy, -hz], [hx, -hy, -hz], [hx, hy, -hz], [-hx, hy, -hz],
            [-hx, -hy,  hz], [hx, -hy,  hz], [hx, hy,  hz], [-hx, hy,  hz],
        ], dtype=np.float32)
        R = euler_mat(rot_x, rot_y, rot_z)
        corners = corners @ R.T + np.asarray(center, dtype=np.float32)
        c_bot = np.asarray(color, dtype=np.float32) * ao_bottom
        c_top = np.asarray(color, dtype=np.float32) * ao_top
        faces = [
            (0, 3, 2, 1, c_bot, c_top, c_top, c_bot),
            (4, 5, 6, 7, c_bot, c_bot, c_top, c_top),
            (0, 4, 7, 3, c_bot, c_bot, c_top, c_top),
            (1, 2, 6, 5, c_bot, c_top, c_top, c_bot),
            (3, 7, 6, 2, c_top, c_top, c_top, c_top),
            (0, 1, 5, 4, c_bot, c_bot, c_bot, c_bot),
        ]
        for i0, i1, i2, i3, c0, c1, c2, c3 in faces:
            self.add_quad(corners[i0], corners[i1], corners[i2], corners[i3], c0, c1, c2, c3, uv_tile=uv_tile)

    def add_beam(self, p0, p1, w, h, color, ao=0.92, uv_tile=None):
        p0 = np.asarray(p0, dtype=np.float32)
        p1 = np.asarray(p1, dtype=np.float32)
        d = p1 - p0
        L = float(np.linalg.norm(d))
        if L < 1e-5:
            return
        fwd = d / L
        up = np.array([0.0, 1.0, 0.0], dtype=np.float32)
        if abs(np.dot(fwd, up)) > 0.96:
            up = np.array([1.0, 0.0, 0.0], dtype=np.float32)
        right = np.cross(up, fwd)
        right /= np.linalg.norm(right)
        up = np.cross(fwd, right)
        hw, hh = w * 0.5, h * 0.5
        c0 = [p0 - right * hw - up * hh, p0 + right * hw - up * hh, p0 + right * hw + up * hh, p0 - right * hw + up * hh]
        c1 = [p1 - right * hw - up * hh, p1 + right * hw - up * hh, p1 + right * hw + up * hh, p1 - right * hw + up * hh]
        col = np.asarray(color, dtype=np.float32) * ao
        col_dark = col * 0.80
        for k in range(4):
            kn = (k + 1) % 4
            c_face = col_dark if k == 0 else col
            self.add_quad(c0[k], c0[kn], c1[kn], c1[k], c_face, uv_tile=uv_tile)
        self.add_quad(c0[0], c0[3], c0[2], c0[1], col_dark, uv_tile=uv_tile)
        self.add_quad(c1[0], c1[1], c1[2], c1[3], col, uv_tile=uv_tile)

    def add_tube(self, pts, radii, colors, segs=8, cap_top=True, uv_tile=None):
        n_rings = len(pts)
        if n_rings < 2:
            return
        buf = self.opaque
        base = len(buf.pos)
        prev_u = None
        # Wrap seam cleanly by emitting segs + 1 columns when textured
        cols_n = segs + 1 if uv_tile is not None else segs
        for r_idx in range(n_rings):
            p = np.asarray(pts[r_idx], dtype=np.float32)
            if r_idx == 0:
                t = np.asarray(pts[1], dtype=np.float32) - p
            elif r_idx == n_rings - 1:
                t = p - np.asarray(pts[r_idx - 1], dtype=np.float32)
            else:
                t = np.asarray(pts[r_idx + 1], dtype=np.float32) - np.asarray(pts[r_idx - 1], dtype=np.float32)
            tl = np.linalg.norm(t)
            t = t / tl if tl > 1e-6 else np.array([0.0, 1.0, 0.0], dtype=np.float32)
            if prev_u is None:
                ref = np.array([1.0, 0.0, 0.0], dtype=np.float32) if abs(t[0]) < 0.85 else np.array([0.0, 0.0, 1.0], dtype=np.float32)
                u = np.cross(t, ref)
                u /= np.linalg.norm(u)
            else:
                u = prev_u - t * np.dot(prev_u, t)
                ul = np.linalg.norm(u)
                u = u / ul if ul > 1e-6 else prev_u
            v = np.cross(t, u)
            prev_u = u
            rad = float(radii[r_idx])
            col = np.asarray(colors[r_idx], dtype=np.float32)
            vf = r_idx / max(n_rings - 1, 1)
            for s in range(cols_n):
                sf = s / segs
                ang = 2.0 * math.pi * sf
                d = u * math.cos(ang) + v * math.sin(ang)
                flute = 1.0 + (0.08 * math.sin(ang * 3.0 + r_idx) if r_idx == 0 else 0.0)
                buf.pos.append(p + d * (rad * flute))
                buf.nrm.append(d)
                buf.col.append(col * (0.92 + 0.12 * max(0.0, d[1] * 0.5 + 0.5)))
                if uv_tile is not None:
                    u0, v0, u1, v1 = uv_tile
                    # Tile vertically along trunk length by wrapping inside tile
                    tv = (vf * 2.5) % 1.0
                    buf.uv.append([u0 + (u1 - u0) * sf, v1 - (v1 - v0) * tv])
                else:
                    buf.uv.append([-1.0, -1.0])
        for r_idx in range(n_rings - 1):
            r0 = base + r_idx * cols_n
            r1 = base + (r_idx + 1) * cols_n
            for s in range(segs):
                sn = (s + 1) if uv_tile is not None else ((s + 1) % segs)
                buf.idx.extend([r0 + s, r0 + sn, r1 + sn, r0 + s, r1 + sn, r1 + s])
        if cap_top and radii[-1] > 1e-4:
            tip_i = len(buf.pos)
            buf.pos.append(np.asarray(pts[-1], dtype=np.float32))
            buf.nrm.append(np.array([0.0, 1.0, 0.0], dtype=np.float32))
            buf.col.append(np.asarray(colors[-1], dtype=np.float32))
            if uv_tile is not None:
                u0, v0, u1, v1 = uv_tile
                buf.uv.append([(u0 + u1) * 0.5, (v0 + v1) * 0.5])
            else:
                buf.uv.append([-1.0, -1.0])
            r_last = base + (n_rings - 1) * cols_n
            for s in range(segs):
                sn = (s + 1) if uv_tile is not None else ((s + 1) % segs)
                buf.idx.extend([r_last + s, r_last + sn, tip_i])

    def add_foliage_tuft(self, center, scale_xyz, crown_center, col_dark, col_mid, col_sun, rng,
                         jagged=0.34, droop=0.0, uv_tile=TILE_BIRCH_LEAF, n_cards=4, tint_boost=None):
        """
        Botanical alpha-cutout branchlet card cluster (curved 2x2 arched cards, NOT spheres or flat billboards).
        Uses SpeedTree-style radial crown-transferred normals + baked canopy AO + exact PBR atlas UVs.
        """
        c = np.asarray(center, dtype=np.float32)
        sc = np.asarray(scale_xyz, dtype=np.float32)
        crown_c = np.asarray(crown_center, dtype=np.float32)
        buf = self.foliage
        u0, v0, u1, v1 = uv_tile

        # Outward radial direction from crown center
        out_dir = c - crown_c
        ol = float(np.linalg.norm(out_dir))
        out_dir = out_dir / ol if ol > 1e-4 else np.array([0.0, 1.0, 0.0], dtype=np.float32)

        # Card physical dimensions scaled from tuft radius so alpha-cutout branchlets interlock lushly
        card_w = float((sc[0] + sc[2]) * 0.5) * 2.15
        card_h = float(sc[1]) * 2.25

        # Neutral-warm AO tint multiplier (albedo atlas carries the rich botanical leaf color!)
        if tint_boost is None:
            tint_boost = np.array([1.0, 1.0, 1.0], dtype=np.float32)
        else:
            tint_boost = np.asarray(tint_boost, dtype=np.float32)

        base_yaw = rng.uniform(0.0, 2.0 * math.pi)
        for ci in range(n_cards):
            # Arrange cards in intersecting 3D star/rosette with varied pitch & roll
            yaw = base_yaw + ci * (math.pi / max(n_cards, 1)) + rng.uniform(-0.28, 0.28)
            pitch = rng.uniform(-0.42, 0.52) - droop * 0.55
            roll = rng.uniform(-0.35, 0.35)
            R = euler_mat(pitch, yaw, roll)
            cw = card_w * rng.uniform(0.84, 1.16)
            ch = card_h * rng.uniform(0.84, 1.16)
            arch = ch * (0.16 + droop * 0.22)
            cup = cw * 0.12
            jitter = np.array([rng.uniform(-0.18, 0.18) * sc[0],
                               rng.uniform(-0.15, 0.15) * sc[1],
                               rng.uniform(-0.18, 0.18) * sc[2]], dtype=np.float32)
            # 3x3 grid (4 quads = 8 tris) curved branchlet card centered slightly outward
            grid_idx = []
            card_tint = rng.uniform(0.86, 1.12)
            for iy in range(3):
                ty = iy / 2.0  # 0 = twig base, 1 = leaf tip
                local_y = (ty - 0.38) * ch
                # Arch outward/downward along length
                arch_z = -arch * (ty * ty)
                for ix in range(3):
                    tx = ix / 2.0  # 0..1 across width
                    local_x = (tx - 0.5) * cw
                    # Gentle cup curvature across width
                    cup_z = cup * (1.0 - (2.0 * tx - 1.0) ** 2)
                    lp = np.array([local_x, local_y, arch_z + cup_z], dtype=np.float32)
                    wp = c + jitter + (R @ lp)

                    # SpeedTree radial crown-transferred normal (82% crown outward + 18% upward)
                    nc = wp - crown_c
                    ncl = float(np.linalg.norm(nc))
                    nc = nc / max(ncl, 1e-5)
                    n = nc * 0.78 + np.array([0.0, 0.34, 0.0], dtype=np.float32)
                    n /= max(float(np.linalg.norm(n)), 1e-5)

                    # Volumetric canopy AO: darker near twig base & underside, sunlit at outer tips
                    up_w = float(np.clip(n[1] * 0.5 + 0.5, 0.0, 1.0))
                    ao = (0.56 + 0.48 * up_w) * (0.84 + 0.22 * ty) * card_tint
                    # Subtle cool shadow / warm sun tint on top of atlas albedo
                    col = np.array([
                        ao * (0.94 + 0.12 * up_w),
                        ao * (0.96 + 0.08 * up_w),
                        ao * (0.92 + 0.04 * up_w),
                    ], dtype=np.float32) * tint_boost

                    v_idx = len(buf.pos)
                    buf.pos.append(wp)
                    buf.nrm.append(n)
                    buf.col.append(col)
                    buf.uv.append([u0 + (u1 - u0) * tx, v1 - (v1 - v0) * ty])
                    grid_idx.append(v_idx)

            # 4 quads -> 8 triangles (doubleSided material handles both sides cleanly)
            for iy in range(2):
                for ix in range(2):
                    i00 = grid_idx[iy * 3 + ix]
                    i10 = grid_idx[iy * 3 + ix + 1]
                    i01 = grid_idx[(iy + 1) * 3 + ix]
                    i11 = grid_idx[(iy + 1) * 3 + ix + 1]
                    buf.idx.extend([i00, i10, i11, i00, i11, i01])


def write_glb(path: Path, parts: list):
    buf = bytearray()
    buffer_views, accessors, meshes, nodes = [], [], [], []

    def append_bytes(b: bytes, target=None):
        while len(buf) % 4 != 0:
            buf.append(0)
        offset = len(buf)
        buf.extend(b)
        bv = {"buffer": 0, "byteOffset": offset, "byteLength": len(b)}
        if target is not None:
            bv["target"] = target
        idx = len(buffer_views)
        buffer_views.append(bv)
        return idx

    def emit_prim(sub: _SubBuf, mat_idx: int):
        if len(sub.pos) == 0:
            return None
        P, N, C, U, I = sub.to_arrays()
        if len(P) < 65535:
            I_arr, i_ct = I.astype(np.uint16), 5123
        else:
            I_arr, i_ct = I.astype(np.uint32), 5125
        bv_p = append_bytes(P.tobytes(), 34962)
        bv_n = append_bytes(N.tobytes(), 34962)
        C_rgba = np.ones((len(C), 4), dtype=np.uint8) * 255
        C_rgba[:, :3] = np.clip(np.round(C * 255.0), 0, 255).astype(np.uint8)
        bv_c = append_bytes(C_rgba.tobytes(), 34962)
        bv_u = append_bytes(U.tobytes(), 34962)
        bv_i = append_bytes(I_arr.tobytes(), 34963)

        acc_p = len(accessors)
        accessors.append({"bufferView": bv_p, "componentType": 5126, "count": len(P), "type": "VEC3",
                          "min": P.min(axis=0).tolist(), "max": P.max(axis=0).tolist()})
        acc_n = len(accessors)
        accessors.append({"bufferView": bv_n, "componentType": 5126, "count": len(N), "type": "VEC3"})
        acc_c = len(accessors)
        accessors.append({"bufferView": bv_c, "componentType": 5121, "normalized": True, "count": len(C), "type": "VEC4"})
        acc_u = len(accessors)
        accessors.append({"bufferView": bv_u, "componentType": 5126, "count": len(U), "type": "VEC2"})
        acc_i = len(accessors)
        accessors.append({"bufferView": bv_i, "componentType": i_ct, "count": len(I_arr), "type": "SCALAR"})

        return {
            "attributes": {"POSITION": acc_p, "NORMAL": acc_n, "COLOR_0": acc_c, "TEXCOORD_0": acc_u},
            "indices": acc_i,
            "material": mat_idx,
            "mode": 4,
        }

    for name, builder in parts:
        prims = []
        p_op = emit_prim(builder.opaque, 0)
        if p_op is not None:
            prims.append(p_op)
        p_fo = emit_prim(builder.foliage, 1)
        if p_fo is not None:
            prims.append(p_fo)
        mesh_idx = len(meshes)
        meshes.append({"name": name, "primitives": prims})
        nodes.append({"name": name, "mesh": mesh_idx})

    while len(buf) % 4 != 0:
        buf.append(0)

    gltf = {
        "asset": {"version": "2.0", "generator": "tidal-engine V14-Scene Batch1 PBR"},
        "scene": 0,
        "scenes": [{"nodes": list(range(len(nodes)))}],
        "nodes": nodes,
        "meshes": meshes,
        "materials": [
            {
                "name": "pbr_atlas_opaque",
                "pbrMetallicRoughness": {"baseColorFactor": [1, 1, 1, 1], "metallicFactor": 0.0, "roughnessFactor": 0.85},
                "doubleSided": True,
            },
            {
                "name": "pbr_atlas_foliage",
                "pbrMetallicRoughness": {"baseColorFactor": [1, 1, 1, 1], "metallicFactor": 0.0, "roughnessFactor": 0.55},
                "alphaMode": "MASK",
                "alphaCutoff": 0.45,
                "doubleSided": True,
            },
        ],
        "accessors": accessors,
        "bufferViews": buffer_views,
        "buffers": [{"byteLength": len(buf)}],
    }
    json_bytes = json.dumps(gltf, separators=(",", ":")).encode("utf-8")
    while len(json_bytes) % 4 != 0:
        json_bytes += b" "
    total_len = 12 + 8 + len(json_bytes) + 8 + len(buf)
    header = struct.pack("<III", 0x46546C67, 2, total_len)
    chunk0 = struct.pack("<I4s", len(json_bytes), b"JSON") + json_bytes
    chunk1 = struct.pack("<I4s", len(buf), b"BIN\0") + bytes(buf)
    path.write_bytes(header + chunk0 + chunk1)
    total_tris = sum((len(b.opaque.idx) + len(b.foliage.idx)) // 3 for _, b in parts)
    print(f"Wrote {path.name}: {len(parts)} parts, {total_tris} tris, {total_len / 1024:.1f} KB")


def build_birch_variant(seed, height, lean_x, lean_z, twin=False, broad=1.0, autumn=0.0, lod1=False):
    rng = np.random.default_rng(seed)
    mb = MeshBuilder()
    bark_dark = srgb_to_lin([0.14, 0.12, 0.10])
    bark_white = srgb_to_lin([0.85, 0.83, 0.78])
    bark_band = srgb_to_lin([0.20, 0.18, 0.17])
    twig_col = srgb_to_lin([0.24, 0.17, 0.13])

    leaf_dark = srgb_to_lin([0.10, 0.22, 0.06]) if autumn < 0.5 else srgb_to_lin([0.36, 0.28, 0.05])
    leaf_mid  = srgb_to_lin([0.26, 0.44, 0.11]) if autumn < 0.5 else srgb_to_lin([0.66, 0.52, 0.10])
    leaf_sun  = srgb_to_lin([0.48, 0.66, 0.17]) if autumn < 0.5 else srgb_to_lin([0.86, 0.72, 0.16])

    stems = [(-0.22, 0.0, height, lean_x - 0.5, lean_z), (0.24, 0.0, height * 0.90, lean_x + 0.85, lean_z + 0.3)] if twin else [(0.0, 0.0, height, lean_x, lean_z)]
    segs = 6 if lod1 else 9
    n_boughs = 7 if lod1 else 13
    tufts_per_bough = 3 if lod1 else 7

    for sx, sz, H, lx, lz in stems:
        n_rings = 10 if lod1 else 16
        pts, rads, cols = [], [], []
        base_r = 0.17 * (H / 14.0) * (0.85 if twin else 1.0)
        for i in range(n_rings):
            t = i / (n_rings - 1)
            y = t * H
            sway_x = sx + lx * (t ** 1.4) + math.sin(t * 4.2 + seed) * 0.22 * t
            sway_z = sz + lz * (t ** 1.4) + math.cos(t * 3.5 + seed) * 0.18 * t
            r = base_r * ((1.0 - t * 0.88) ** 0.85) * (1.35 if i == 0 else 1.0)
            pts.append([sway_x, y, sway_z])
            rads.append(max(r, 0.018))
            if t < 0.13:
                c = bark_dark * (0.75 + 0.25 * (t / 0.13))
            elif (i % 3 == 1) and t < 0.82:
                c = bark_white * 0.58 + bark_band * 0.42
            else:
                c = bark_white * rng.uniform(0.92, 1.04)
            cols.append(c)
        mb.add_tube(pts, rads, cols, segs=segs, uv_tile=TILE_BIRCH_BARK)

        crown_center = np.array([sx + lx * 0.7, H * 0.66, sz + lz * 0.7], dtype=np.float32)
        for b in range(n_boughs):
            bt = 0.32 + 0.64 * (b / max(1, n_boughs - 1))
            idx_f = bt * (n_rings - 1)
            i0 = min(int(idx_f), n_rings - 2)
            frac = idx_f - i0
            origin = np.array(pts[i0]) * (1 - frac) + np.array(pts[i0 + 1]) * frac
            az = b * 2.39996 + rng.uniform(-0.35, 0.35) + seed
            blen = (1.5 + 2.2 * math.sin(math.pi * (bt - 0.22) / 0.82)) * broad * (H / 14.0)
            blen = max(0.85, blen)
            dir_h = np.array([math.cos(az), 0.0, math.sin(az)], dtype=np.float32)
            b_pts = [
                origin,
                origin + dir_h * (blen * 0.42) + np.array([0.0, blen * 0.45, 0.0]),
                origin + dir_h * (blen * 0.82) + np.array([0.0, blen * 0.52, 0.0]),
                origin + dir_h * blen + np.array([0.0, blen * 0.22, 0.0]),
            ]
            br = rads[i0] * 0.42
            mb.add_tube(b_pts, [br, br * 0.60, br * 0.30, 0.012],
                        [bark_white * 0.85, twig_col * 1.15, twig_col, twig_col * 0.9], segs=4 if lod1 else 5)

            for k in range(tufts_per_bough):
                u = rng.uniform(0.35, 1.05)
                si = min(int(u * 2.99), 2)
                sf = u * 2.99 - si
                pb = b_pts[si] * (1 - sf) + b_pts[si + 1] * sf
                jit = rng.normal(0.0, 0.55 * broad, size=3).astype(np.float32)
                jit[1] -= rng.uniform(0.0, 0.45)  # weeping silhouette
                pos = pb + jit
                rad = rng.uniform(0.55, 0.95) * (1.35 if lod1 else 1.0) * broad
                sc = [rad * rng.uniform(0.85, 1.15), rad * rng.uniform(0.90, 1.25), rad * rng.uniform(0.85, 1.15)]
                mb.add_foliage_tuft(pos, sc, crown_center, leaf_dark, leaf_mid, leaf_sun, rng, droop=0.30, uv_tile=TILE_BIRCH_LEAF, n_cards=2 if lod1 else 4, tint_boost=[1.0 + 0.16*autumn, 1.0 - 0.04*autumn, 1.0 - 0.36*autumn])
        # Crown top tufts
        top_p = np.array(pts[-1], dtype=np.float32)
        for k in range(3 if lod1 else 6):
            pos = top_p + rng.normal(0.0, 0.65 * broad, size=3).astype(np.float32)
            rad = rng.uniform(0.65, 1.05) * broad
            mb.add_foliage_tuft(pos, [rad, rad * 1.15, rad], crown_center, leaf_dark, leaf_mid, leaf_sun, rng, droop=0.22, uv_tile=TILE_BIRCH_LEAF, n_cards=2 if lod1 else 4, tint_boost=[1.0 + 0.16*autumn, 1.0 - 0.04*autumn, 1.0 - 0.36*autumn])

    return mb


def build_m07_birch():
    specs = [
        ("Birch_V1_TallSlim",     101, 12.6,  0.25,  0.10, False, 0.85, 0.0),
        ("Birch_V2_TwinStem",     102, 13.8,  0.15, -0.15, True,  0.95, 0.0),
        ("Birch_V3_Leaning",      103, 14.8,  1.45,  0.35, False, 1.00, 0.0),
        ("Birch_V4_BroadCrown",   104, 16.4, -0.35,  0.20, False, 1.22, 0.0),
        ("Birch_V5_CurvedSparse", 105, 17.2,  0.95, -0.45, False, 0.88, 0.8),
    ]
    for lod1, suffix in [(False, "LOD0"), (True, "LOD1")]:
        parts = [(name, build_birch_variant(sd, h, lx, lz, tw, br, au, lod1=lod1))
                 for name, sd, h, lx, lz, tw, br, au in specs]
        write_glb(MODELS_DIR / f"粗模_M07_Birch_{suffix}.glb", parts)


# =============================================================================
# 2. M08 Scots Pine (Pinus sylvestris) — Flat-topped layered pine needle pads
# =============================================================================
def build_pine_variant(seed, height, lean_x, broad=1.0, forked=False, lod1=False):
    rng = np.random.default_rng(seed)
    mb = MeshBuilder()
    bark_low = srgb_to_lin([0.22, 0.16, 0.12])
    bark_copper = srgb_to_lin([0.60, 0.31, 0.15])
    needle_dark = srgb_to_lin([0.05, 0.12, 0.05])
    needle_mid  = srgb_to_lin([0.11, 0.23, 0.09])
    needle_sun  = srgb_to_lin([0.20, 0.34, 0.13])

    segs = 6 if lod1 else 9
    n_rings = 10 if lod1 else 15
    pts, rads, cols = [], [], []
    base_r = 0.24 * (height / 16.0)
    for i in range(n_rings):
        t = i / (n_rings - 1)
        y = t * height * 0.92
        sx = lean_x * (t ** 1.3) + math.sin(t * 3.1 + seed) * 0.24 * t
        sz = math.cos(t * 2.7 + seed) * 0.18 * t
        r = base_r * ((1.0 - t * 0.82) ** 0.8) * (1.30 if i == 0 else 1.0)
        pts.append([sx, y, sz])
        rads.append(max(r, 0.03))
        mix_c = np.clip((t - 0.34) / 0.34, 0.0, 1.0)
        cols.append((bark_low * (1.0 - mix_c) + bark_copper * mix_c) * rng.uniform(0.92, 1.06))
    mb.add_tube(pts, rads, cols, segs=segs, uv_tile=TILE_CONIFER_BARK)

    for st in range(3):
        bt = 0.30 + st * 0.11
        i0 = min(int(bt * (n_rings - 1)), n_rings - 2)
        orig = np.array(pts[i0])
        az = st * 2.1 + seed
        d = np.array([math.cos(az), -0.18, math.sin(az)], dtype=np.float32)
        mb.add_tube([orig, orig + d * 0.95], [0.035, 0.012], [bark_low * 0.8, bark_low * 0.7], segs=4)

    n_boughs = 7 if lod1 else 13
    tufts_per = 3 if lod1 else 7
    crown_c = np.array([lean_x * 0.8, height * 0.78, 0.0], dtype=np.float32)
    for b in range(n_boughs):
        bt = 0.54 + 0.44 * (b / max(1, n_boughs - 1))
        i0 = min(int(bt * (n_rings - 1)), n_rings - 2)
        orig = np.array(pts[i0])
        az = b * 2.39996 + rng.uniform(-0.3, 0.3) + seed
        blen = (3.2 * broad) if (forked and b >= n_boughs - 2) else max(1.0, (2.1 + 1.8 * math.sin(math.pi * (bt - 0.50) / 0.54)) * broad * (height / 16.0))
        dh = np.array([math.cos(az), 0.0, math.sin(az)], dtype=np.float32)
        b_pts = [
            orig,
            orig + dh * (blen * 0.45) + np.array([0.0, blen * 0.16, 0.0]),
            orig + dh * (blen * 0.85) + np.array([0.0, blen * 0.30, 0.0]),
            orig + dh * blen + np.array([0.0, blen * 0.34, 0.0]),
        ]
        br = rads[i0] * 0.46
        mb.add_tube(b_pts, [br, br * 0.65, br * 0.38, 0.02],
                    [bark_copper, bark_copper * 0.95, bark_copper * 0.85, bark_low], segs=4 if lod1 else 5)

        for k in range(tufts_per):
            u = rng.uniform(0.45, 1.08)
            si = min(int(u * 2.99), 2)
            sf = u * 2.99 - si
            pb = b_pts[si] * (1 - sf) + b_pts[si + 1] * sf
            jit = rng.normal(0.0, 0.58 * broad, size=3).astype(np.float32)
            jit[1] *= 0.38  # Flat-topped umbrella needle pads
            pos = pb + jit
            rx = rng.uniform(0.75, 1.25) * (1.35 if lod1 else 1.0) * broad
            ry = rx * rng.uniform(0.42, 0.60)  # Horizontal pine pad proportion
            mb.add_foliage_tuft(pos, [rx, ry, rx * rng.uniform(0.85, 1.15)], crown_c, needle_dark, needle_mid, needle_sun, rng, droop=0.06, uv_tile=TILE_PINE_NEEDLE, n_cards=2 if lod1 else 4)

    top_p = np.array(pts[-1], dtype=np.float32) + np.array([0, 0.4, 0], dtype=np.float32)
    for k in range(3 if lod1 else 6):
        pos = top_p + np.array([rng.normal(0, 0.9 * broad), rng.uniform(-0.2, 0.5), rng.normal(0, 0.9 * broad)], dtype=np.float32)
        rx = rng.uniform(0.95, 1.45) * broad
        mb.add_foliage_tuft(pos, [rx, rx * 0.56, rx], crown_c, needle_dark, needle_mid, needle_sun, rng, droop=0.04, uv_tile=TILE_PINE_NEEDLE, n_cards=2 if lod1 else 4)
    return mb


def build_m08_scots_pine():
    specs = [
        ("ScotsPine_V1_YoungStraight",   201, 14.2,  0.15, 0.88, False),
        ("ScotsPine_V2_LeaningWindswept",202, 15.6,  1.65, 1.05, False),
        ("ScotsPine_V3_ForkedCrown",     203, 16.8, -0.30, 1.12, True),
        ("ScotsPine_V4_OldBroad",        204, 17.5,  0.25, 1.25, False),
        ("ScotsPine_V5_TallFlatTop",     205, 19.2, -0.20, 1.00, False),
    ]
    for lod1, suffix in [(False, "LOD0"), (True, "LOD1")]:
        parts = [(name, build_pine_variant(sd, h, lx, br, fk, lod1=lod1))
                 for name, sd, h, lx, br, fk in specs]
        write_glb(MODELS_DIR / f"粗模_M08_ScotsPine_{suffix}.glb", parts)


# =============================================================================
# 3. M09 Norway Spruce (Picea abies) — Dense tiered drooping conifer skirts
# =============================================================================
def build_spruce_variant(seed, height, width_scale=1.0, lod1=False):
    rng = np.random.default_rng(seed)
    mb = MeshBuilder()
    bark = srgb_to_lin([0.21, 0.14, 0.11])
    spruce_deep = srgb_to_lin([0.03, 0.09, 0.04])
    spruce_mid  = srgb_to_lin([0.07, 0.18, 0.07])
    spruce_tip  = srgb_to_lin([0.13, 0.27, 0.10])

    n_rings = 9 if lod1 else 14
    pts, rads, cols = [], [], []
    base_r = 0.24 * (height / 18.0)
    for i in range(n_rings):
        t = i / (n_rings - 1)
        pts.append([math.sin(t * 2.5 + seed) * 0.08, t * height, math.cos(t * 2.2 + seed) * 0.08])
        rads.append(max(base_r * (1.0 - t * 0.94) * (1.3 if i == 0 else 1.0), 0.015))
        cols.append(bark * (0.75 + 0.25 * t))
    mb.add_tube(pts, rads, cols, segs=5 if lod1 else 8, uv_tile=TILE_CONIFER_BARK)

    crown_c = np.array([0.0, height * 0.45, 0.0], dtype=np.float32)
    n_whorls = 9 if lod1 else 15
    for w_i in range(n_whorls):
        wt = 0.11 + 0.85 * (w_i / max(1, n_whorls - 1))
        y = wt * height
        env = ((1.0 - wt) ** 0.78) * 3.15 * width_scale * (height / 18.0)
        n_branches = (4 if lod1 else 6) if wt < 0.72 else (3 if lod1 else 5)
        for b in range(n_branches):
            az = w_i * 1.15 + (2.0 * math.pi * b / n_branches) + rng.uniform(-0.22, 0.22)
            blen = max(0.35, env * rng.uniform(0.84, 1.16))
            dh = np.array([math.cos(az), 0.0, math.sin(az)], dtype=np.float32)
            droop = blen * 0.30 * (1.0 - wt * 0.45)
            p0 = np.array([0.0, y, 0.0], dtype=np.float32)
            p2 = p0 + dh * blen - np.array([0.0, droop, 0.0])
            n_tufts = 1 if lod1 else 2
            for f_i in range(n_tufts):
                u = 0.55 if n_tufts == 1 else (0.42 + 0.52 * f_i)
                fp = p0 * (1 - u) + p2 * u
                rx = max(0.36, blen * (0.46 if lod1 else 0.36))
                ry = rx * 0.56
                mb.add_foliage_tuft(fp, [rx, ry, rx], crown_c, spruce_deep, spruce_mid, spruce_tip, rng, droop=0.38, uv_tile=TILE_SPRUCE_FROND, n_cards=2 if lod1 else 3)
    # Sharp spire top
    mb.add_foliage_tuft([0, height * 0.96, 0], [0.48, 1.15, 0.48], crown_c, spruce_deep, spruce_mid, spruce_tip, rng, droop=0.15, uv_tile=TILE_SPRUCE_FROND, n_cards=3)
    return mb


def build_m09_norway_spruce():
    specs = [
        ("NorwaySpruce_V1_ClassicCone",  301, 16.5, 1.00),
        ("NorwaySpruce_V2_TallDense",    302, 19.2, 0.95),
        ("NorwaySpruce_V3_NarrowSparse", 303, 15.8, 0.74),
        ("NorwaySpruce_V4_OldWide",      304, 18.0, 1.24),
        ("NorwaySpruce_V5_GiantSpire",   305, 22.0, 1.08),
    ]
    for lod1, suffix in [(False, "LOD0"), (True, "LOD1")]:
        parts = [(name, build_spruce_variant(sd, h, ws, lod1=lod1))
                 for name, sd, h, ws in specs]
        write_glb(MODELS_DIR / f"粗模_M09_NorwaySpruce_{suffix}.glb", parts)


# =============================================================================
# 4. M10 Alder / Willow Shrub — Dense organic bush tufts
# =============================================================================
def build_shrub_variant(seed, height, radius, silvery=False, lod1=False):
    rng = np.random.default_rng(seed)
    mb = MeshBuilder()
    stem_c = srgb_to_lin([0.24, 0.20, 0.16])
    l_dark = srgb_to_lin([0.09, 0.19, 0.08]) if not silvery else srgb_to_lin([0.14, 0.23, 0.14])
    l_mid  = srgb_to_lin([0.18, 0.33, 0.12]) if not silvery else srgb_to_lin([0.26, 0.37, 0.24])
    l_sun  = srgb_to_lin([0.32, 0.48, 0.18]) if not silvery else srgb_to_lin([0.40, 0.52, 0.36])

    crown_c = np.array([0.0, height * 0.45, 0.0], dtype=np.float32)
    n_stems = 5 if lod1 else 9
    tufts_per = 2 if lod1 else 5
    for s in range(n_stems):
        az = s * 2.39996 + rng.uniform(-0.3, 0.3) + seed
        sh = height * rng.uniform(0.72, 1.06)
        sr = radius * rng.uniform(0.50, 1.00)
        dh = np.array([math.cos(az), 0.0, math.sin(az)], dtype=np.float32)
        pts = [dh * 0.12, dh * (sr * 0.48) + np.array([0, sh * 0.55, 0]), dh * sr + np.array([0, sh, 0])]
        mb.add_tube(pts, [0.045, 0.025, 0.01], [stem_c * 0.8, stem_c, stem_c * 1.1], segs=4, uv_tile=TILE_CONIFER_BARK)
        for k in range(tufts_per):
            u = rng.uniform(0.35, 1.05)
            pos = pts[0] * max(0, 1 - u) + pts[2] * min(1, u) + rng.normal(0.0, 0.35, size=3).astype(np.float32)
            pos[1] = max(0.35, pos[1])
            r = rng.uniform(0.45, 0.78) * (1.3 if lod1 else 1.0)
            mb.add_foliage_tuft(pos, [r, r * 0.92, r], crown_c, l_dark, l_mid, l_sun, rng, droop=0.18, uv_tile=TILE_ALDER_LEAF, n_cards=2 if lod1 else 4, tint_boost=[0.96, 1.02, 1.06] if silvery else [1.0, 1.0, 1.0])
    return mb


def build_m10_shrub():
    specs = [
        ("AlderWillowShrub_V1_GreyAlderClump", 401, 4.2, 2.3, False),
        ("AlderWillowShrub_V2_UprightWillow",  402, 4.8, 2.0, True),
        ("AlderWillowShrub_V3_LowDenseShrub",  403, 2.6, 2.5, False),
    ]
    for lod1, suffix in [(False, "LOD0"), (True, "LOD1")]:
        parts = [(name, build_shrub_variant(sd, h, r, sil, lod1=lod1))
                 for name, sd, h, r, sil in specs]
        write_glb(MODELS_DIR / f"粗模_M10_AlderWillowShrub_{suffix}.glb", parts)


# =============================================================================
# 5. M04 Finnish Falun-Red Barn — FIXED A-Frame pitched standing-seam roof!
# =============================================================================
def build_red_barn(variant: str, lod1=False):
    rng = np.random.default_rng({"V1": 501, "V2": 502, "V3": 503}[variant])
    mb = MeshBuilder()
    W, D, wall_h, ridge_h = 12.6, 7.2, 4.35, 7.95
    hw, hd = W * 0.5, D * 0.5

    falun_red = srgb_to_lin([0.48, 0.11, 0.08])
    weathered_wood = srgb_to_lin([0.34, 0.29, 0.24])
    dark_interior = srgb_to_lin([0.07, 0.05, 0.04])
    white_trim = srgb_to_lin([0.86, 0.85, 0.80])
    stone_base = srgb_to_lin([0.36, 0.35, 0.33])
    roof_tin = srgb_to_lin([0.38, 0.41, 0.44])
    roof_rust = srgb_to_lin([0.38, 0.22, 0.14])
    glass_dark = srgb_to_lin([0.05, 0.08, 0.11])
    iron_dark = srgb_to_lin([0.11, 0.11, 0.12])

    # 1. Granite fieldstone foundation plinth
    plinth_h = 0.58
    mb.add_box([0, plinth_h * 0.5, 0], [W + 0.14, plinth_h, D + 0.14], stone_base * 0.92, ao_bottom=0.60, ao_top=1.0, uv_tile=TILE_GRANITE)
    if not lod1:
        for side_z in (-hd - 0.08, hd + 0.08):
            x = -hw
            while x < hw - 0.2:
                sw = rng.uniform(0.55, 1.05)
                sh = rng.uniform(0.42, 0.54)
                mb.add_box([x + sw * 0.5, sh * 0.5, side_z], [sw - 0.04, sh, 0.14],
                           stone_base * rng.uniform(0.82, 1.18), ao_bottom=0.60, ao_top=1.0)
                x += sw
        for side_x in (-hw - 0.08, hw + 0.08):
            z = -hd
            while z < hd - 0.2:
                sw = rng.uniform(0.55, 1.0)
                sh = rng.uniform(0.42, 0.54)
                mb.add_box([side_x, sh * 0.5, z + sw * 0.5], [0.14, sh, sw - 0.04],
                           stone_base * rng.uniform(0.82, 1.18), ao_bottom=0.60, ao_top=1.0)
                z += sw

    # 2. Dark timber core backing
    mb.add_box([0, plinth_h + (wall_h - plinth_h) * 0.5, 0], [W - 0.12, wall_h - plinth_h, D - 0.12], dark_interior, ao_bottom=0.5, ao_top=0.8)

    # 3. Board-and-batten Falun-red vertical planks
    plank_w = 0.65 if lod1 else 0.34
    n_front = int(W / plank_w)
    for side_sign in (-1.0, 1.0):
        z_wall = side_sign * hd
        for i in range(n_front):
            px = -hw + (i + 0.5) * (W / n_front)
            if side_sign < 0 and abs(px) < 1.25:
                continue
            if variant == "V3" and rng.random() < 0.18:
                continue
            is_weath = (variant in ("V2", "V3")) and (rng.random() < (0.28 if variant == "V2" else 0.45))
            c = weathered_wood * rng.uniform(0.82, 1.12) if is_weath else falun_red * rng.uniform(0.84, 1.14)
            ph = wall_h - plinth_h
            mb.add_box([px, plinth_h + ph * 0.5, z_wall], [W / n_front - 0.025, ph, 0.08], c * 1.18, ao_bottom=0.70, ao_top=0.98, uv_tile=TILE_WOOD_PLANKS)
            if not lod1 and i < n_front - 1:
                bx = px + (W / n_front) * 0.5
                mb.add_box([bx, plinth_h + ph * 0.5, z_wall + side_sign * 0.045], [0.055, ph, 0.035], c * 0.88, ao_bottom=0.65, ao_top=0.90)

    n_side = int(D / plank_w)
    for side_sign in (-1.0, 1.0):
        x_wall = side_sign * hw
        for i in range(n_side):
            pz = -hd + (i + 0.5) * (D / n_side)
            roof_y = ridge_h - (ridge_h - wall_h) * (abs(pz) / hd)
            if variant == "V3" and rng.random() < 0.16:
                continue
            is_weath = (variant in ("V2", "V3")) and (rng.random() < 0.30)
            c = weathered_wood * rng.uniform(0.82, 1.12) if is_weath else falun_red * rng.uniform(0.84, 1.14)
            ph = max(0.3, roof_y - plinth_h)
            mb.add_box([x_wall, plinth_h + ph * 0.5, pz], [0.08, ph, D / n_side - 0.025], c * 1.18, ao_bottom=0.70, ao_top=0.98, uv_tile=TILE_WOOD_PLANKS)
            if not lod1 and i < n_side - 1:
                bz = pz + (D / n_side) * 0.5
                mb.add_box([x_wall + side_sign * 0.045, plinth_h + ph * 0.5, bz], [0.035, ph, 0.055], c * 0.88, ao_bottom=0.65, ao_top=0.92)

    # 4. Corner trims
    for sx in (-1.0, 1.0):
        for sz in (-1.0, 1.0):
            mb.add_box([sx * (hw + 0.04), plinth_h + (wall_h - plinth_h) * 0.5, sz * (hd + 0.04)],
                       [0.18, wall_h - plinth_h + 0.04, 0.18], white_trim * 0.94, ao_bottom=0.72, ao_top=0.98)

    # 5. Recessed double barn doors + cross-bracing + iron hinges
    door_h, door_w = 2.95, 2.45
    mb.add_box([0, plinth_h + door_h + 0.09, -hd - 0.06], [door_w + 0.34, 0.16, 0.14], white_trim)
    for ds in (-1.0, 1.0):
        mb.add_box([ds * (door_w * 0.5 + 0.09), plinth_h + door_h * 0.5, -hd - 0.06], [0.16, door_h, 0.14], white_trim)
        yaw = (0.28 if (variant == "V3" and ds > 0) else 0.0)
        dx = ds * (door_w * 0.25)
        mb.add_box([dx, plinth_h + door_h * 0.5, -hd + 0.02], [door_w * 0.48, door_h - 0.06, 0.07],
                   weathered_wood * 0.88, ao_bottom=0.65, ao_top=0.96, rot_y=yaw)
        if not lod1:
            mb.add_box([dx, plinth_h + door_h * 0.82, -hd - 0.03], [door_w * 0.44, 0.12, 0.04], weathered_wood * 0.75, rot_y=yaw)
            mb.add_box([dx, plinth_h + door_h * 0.18, -hd - 0.03], [door_w * 0.44, 0.12, 0.04], weathered_wood * 0.75, rot_y=yaw)
            mb.add_box([dx + ds * 0.25, plinth_h + door_h * 0.78, -hd - 0.05], [0.45, 0.06, 0.03], iron_dark, rot_y=yaw)
            mb.add_box([dx + ds * 0.25, plinth_h + door_h * 0.22, -hd - 0.05], [0.45, 0.06, 0.03], iron_dark, rot_y=yaw)

    # 6. Multi-pane Nordic white-framed windows
    win_specs = [
        (3.4, 2.75, -hd - 0.05, 1.10, 1.10, False),
        (-3.6, 2.75, -hd - 0.05, 1.10, 1.10, False),
        (hw + 0.05, 5.55, 0.0, 0.95, 1.05, True),
        (-hw - 0.05, 5.55, 0.0, 0.95, 1.05, True),
    ]
    for wx, wy, wz, ww, wh, is_x in win_specs:
        if not is_x:
            mb.add_box([wx, wy, wz + 0.02], [ww, wh, 0.06], glass_dark)
            mb.add_box([wx, wy + wh * 0.5, wz - 0.02], [ww + 0.18, 0.11, 0.10], white_trim)
            mb.add_box([wx, wy - wh * 0.5, wz - 0.02], [ww + 0.20, 0.12, 0.12], white_trim)
            mb.add_box([wx - ww * 0.5, wy, wz - 0.02], [0.11, wh, 0.10], white_trim)
            mb.add_box([wx + ww * 0.5, wy, wz - 0.02], [0.11, wh, 0.10], white_trim)
            mb.add_box([wx, wy, wz - 0.01], [0.05, wh, 0.05], white_trim)
            mb.add_box([wx, wy, wz - 0.01], [ww, 0.05, 0.05], white_trim)
        else:
            mb.add_box([wx, wy, wz], [0.06, wh, ww], glass_dark)
            mb.add_box([wx, wy + wh * 0.5, wz], [0.10, 0.11, ww + 0.18], white_trim)
            mb.add_box([wx, wy - wh * 0.5, wz], [0.12, 0.12, ww + 0.20], white_trim)
            mb.add_box([wx, wy, wz - ww * 0.5], [0.10, wh, 0.11], white_trim)
            mb.add_box([wx, wy, wz + ww * 0.5], [0.10, wh, 0.11], white_trim)
            mb.add_box([wx, wy, wz], [0.05, wh, 0.05], white_trim)
            mb.add_box([wx, wy, wz], [0.05, 0.05, ww], white_trim)

    # 7. TRUE A-FRAME PITCHED STANDING-SEAM ROOF (+side_sign * slope_ang so ridge is high & eaves are low!)
    overhang_x = 0.62
    overhang_z = 0.58
    slope_dy = ridge_h - wall_h
    slope_dz = hd
    slope_ang = math.atan2(slope_dy, slope_dz)
    slope_len = math.hypot(slope_dy, slope_dz) + overhang_z
    roof_w = W + overhang_x * 2.0

    for side_sign in (-1.0, 1.0):
        # Note: Rx(+a) maps +Z -> (0, -sin(a), cos(a)), i.e. slopes DOWN toward +Z!
        # So +Z slope uses +slope_ang, -Z slope uses -slope_ang!
        ang = side_sign * slope_ang
        # Slope runs from ridge (z=0, y=ridge_h) down past eave (z=side_sign*(hd+oh_z_proj), y=wall_h-oh_y_proj)
        cos_a, sin_a = math.cos(slope_ang), math.sin(slope_ang)
        eave_z = side_sign * (hd + overhang_z * cos_a)
        eave_y = wall_h - overhang_z * sin_a
        mid_z = 0.5 * eave_z
        mid_y = 0.5 * (ridge_h + eave_y) + 0.10
        c_roof = roof_tin * (0.94 if variant == "V1" else 0.86)
        mb.add_box([0, mid_y, mid_z], [roof_w, 0.12, slope_len], c_roof, ao_bottom=0.65, ao_top=1.02, rot_x=ang)

        # Standing-seam ribs along roof slope
        n_seams = 10 if lod1 else 22
        for s_i in range(n_seams):
            rx = -roof_w * 0.5 + (s_i + 0.5) * (roof_w / n_seams)
            if variant == "V3" and side_sign < 0 and -1.5 < rx < 2.2:
                continue
            rc = roof_rust * rng.uniform(0.85, 1.15) if (variant != "V1" and rng.random() < 0.25) else roof_tin * rng.uniform(0.90, 1.12)
            # Offset normal outward from roof plane: (0, cos_a, side_sign*sin_a)
            mb.add_box([rx, mid_y + 0.075 * cos_a, mid_z + side_sign * 0.075 * sin_a],
                       [0.055, 0.065, slope_len + 0.02], rc, rot_x=ang)

        # Exposed rafter tails tucked neatly under eaves
        if not lod1:
            for r_i in range(11):
                rx = -roof_w * 0.48 + r_i * (roof_w * 0.96 / 10.0)
                mb.add_box([rx, eave_y + 0.12, side_sign * (hd + overhang_z * 0.42)],
                           [0.09, 0.13, 0.68], weathered_wood * 0.76, rot_x=ang)

        # White gable bargeboards at both X ends
        for sx in (-1.0, 1.0):
            mb.add_box([sx * (roof_w * 0.5 + 0.02), mid_y - 0.04, mid_z],
                       [0.09, 0.22, slope_len + 0.06], white_trim * 0.92, rot_x=ang)

    # Ridge cap flashing
    mb.add_box([0, ridge_h + 0.18, 0], [roof_w + 0.10, 0.15, 0.28], roof_tin * 1.10)
    return mb


def build_m04_red_barn():
    for lod1, suffix in [(False, "LOD0"), (True, "LOD1")]:
        parts = [
            ("RedBarn_V1_Intact",      build_red_barn("V1", lod1=lod1)),
            ("RedBarn_V2_Weathered",   build_red_barn("V2", lod1=lod1)),
            ("RedBarn_V3_Dilapidated", build_red_barn("V3", lod1=lod1)),
        ]
        write_glb(MODELS_DIR / f"粗模_M04_RedBarn_{suffix}.glb", parts)


# =============================================================================
# 6. M06 Birdwatching Tower — Already passed visual check!
# =============================================================================
def build_birdwatching_tower(lod1=False):
    mb = MeshBuilder()
    timber_main = srgb_to_lin([0.44, 0.33, 0.22])
    timber_dark = srgb_to_lin([0.30, 0.22, 0.15])
    timber_deck = srgb_to_lin([0.48, 0.39, 0.28])
    concrete = srgb_to_lin([0.45, 0.45, 0.43])
    steel = srgb_to_lin([0.18, 0.20, 0.22])
    roof_col = srgb_to_lin([0.24, 0.27, 0.31])

    deck_y, roof_eave_y, roof_peak_y = 5.45, 7.85, 9.20
    bot_r, top_r = 1.95, 1.50

    bot_pts = [(-bot_r, 0.0, -bot_r), (bot_r, 0.0, -bot_r), (bot_r, 0.0, bot_r), (-bot_r, 0.0, bot_r)]
    top_pts = [(-top_r, deck_y, -top_r), (top_r, deck_y, -top_r), (top_r, deck_y, top_r), (-top_r, deck_y, top_r)]
    for i in range(4):
        bx, _, bz = bot_pts[i]
        mb.add_box([bx, 0.22, bz], [0.48, 0.44, 0.48], concrete * 1.08, ao_bottom=0.60, ao_top=1.0, uv_tile=TILE_GRANITE)
        mb.add_beam(bot_pts[i], top_pts[i], 0.22, 0.22, timber_main * 1.15, ao=0.95, uv_tile=TILE_WOOD_PLANKS)
        tx, _, tz = top_pts[i]
        mb.add_beam([tx, deck_y, tz], [tx, roof_eave_y, tz], 0.16, 0.16, timber_main * 1.04)

    for y0, y1 in [(0.45, 2.85), (2.85, deck_y - 0.15)]:
        f0, f1 = y0 / deck_y, y1 / deck_y
        r0 = bot_r * (1 - f0) + top_r * f0
        r1 = bot_r * (1 - f1) + top_r * f1
        p0s = [(-r0, y0, -r0), (r0, y0, -r0), (r0, y0, r0), (-r0, y0, r0)]
        p1s = [(-r1, y1, -r1), (r1, y1, -r1), (r1, y1, r1), (-r1, y1, r1)]
        for k in range(4):
            kn = (k + 1) % 4
            mb.add_beam(p0s[k], p0s[kn], 0.13, 0.16, timber_dark)
            mb.add_beam(p1s[k], p1s[kn], 0.14, 0.18, timber_dark)
            mb.add_beam(p0s[k], p1s[kn], 0.09, 0.11, timber_main * 0.90)
            mb.add_beam(p0s[kn], p1s[k], 0.09, 0.11, timber_main * 0.86)
            if not lod1:
                mid = (np.array(p0s[k]) + np.array(p1s[kn])) * 0.5
                mb.add_box(mid, [0.16, 0.16, 0.16], steel)

    deck_w = top_r * 2.0 + 0.55
    mb.add_box([0, deck_y - 0.14, 0], [deck_w, 0.16, deck_w], timber_dark, ao_bottom=0.55, ao_top=0.85)
    n_planks = 8 if lod1 else 16
    for i in range(n_planks):
        pz = -deck_w * 0.5 + (i + 0.5) * (deck_w / n_planks)
        shade = 0.88 + 0.18 * ((i * 7) % 5) / 4.0
        mb.add_box([0, deck_y + 0.03, pz], [deck_w, 0.06, deck_w / n_planks - 0.025], timber_deck * shade * 1.14, uv_tile=TILE_WOOD_PLANKS)

    rail_h, hw = 1.12, deck_w * 0.5 - 0.06
    mb.add_box([0, deck_y + rail_h, -hw], [deck_w, 0.09, 0.14], timber_main * 1.06)
    mb.add_box([0, deck_y + 0.55, -hw], [deck_w, 0.62, 0.06], timber_dark * 1.05, ao_bottom=0.70, ao_top=0.95)
    mb.add_box([0, deck_y + 0.95, -hw + 0.24], [deck_w - 0.3, 0.06, 0.34], timber_deck * 0.96)
    mb.add_box([0, deck_y + rail_h, hw], [deck_w, 0.09, 0.14], timber_main * 1.06)
    mb.add_box([0, deck_y + 0.55, hw], [deck_w, 0.62, 0.06], timber_dark * 1.05, ao_bottom=0.70, ao_top=0.95)
    mb.add_box([-hw, deck_y + rail_h, 0], [0.14, 0.09, deck_w], timber_main * 1.06)
    mb.add_box([-hw, deck_y + 0.55, 0], [0.06, 0.62, deck_w], timber_dark * 1.05, ao_bottom=0.70, ao_top=0.95)
    mb.add_box([hw, deck_y + rail_h, -hw * 0.65], [0.14, 0.09, deck_w * 0.32], timber_main * 1.06)
    mb.add_box([hw, deck_y + rail_h, hw * 0.65], [0.14, 0.09, deck_w * 0.32], timber_main * 1.06)

    st_top = np.array([hw, deck_y, 0.0], dtype=np.float32)
    st_bot = np.array([hw + 3.45, 0.0, 0.0], dtype=np.float32)
    st_w = 0.95
    for sz in (-st_w * 0.5, st_w * 0.5):
        mb.add_beam(st_bot + [0, 0.05, sz], st_top + [0, -0.05, sz], 0.08, 0.20, timber_dark)
        mb.add_beam(st_bot + [0, 0.95, sz], st_top + [0, 1.05, sz], 0.07, 0.07, timber_main * 1.05)
        for k in range(4):
            u = k / 3.0
            p = st_bot * (1 - u) + st_top * u + np.array([0, 0.0, sz])
            mb.add_beam(p, p + [0, 0.98, 0], 0.06, 0.06, timber_dark)
    n_steps = 10 if lod1 else 18
    for i in range(n_steps):
        u = (i + 0.5) / n_steps
        sp = st_bot * (1 - u) + st_top * u
        mb.add_box(sp, [0.28, 0.055, st_w - 0.06], timber_deck * (0.90 + 0.12 * (i % 2)))

    eave_r = top_r + 0.72
    eave_ring = [(-eave_r, roof_eave_y, -eave_r), (eave_r, roof_eave_y, -eave_r),
                 (eave_r, roof_eave_y, eave_r), (-eave_r, roof_eave_y, eave_r)]
    peak = np.array([0.0, roof_peak_y, 0.0], dtype=np.float32)
    for k in range(4):
        kn = (k + 1) % 4
        mb.add_beam(eave_ring[k], eave_ring[kn], 0.14, 0.18, timber_dark)
        mb.add_beam(eave_ring[k], peak, 0.11, 0.12, roof_col * 1.18)
        p0, p1 = np.array(eave_ring[k], dtype=np.float32), np.array(eave_ring[kn], dtype=np.float32)
        mb.add_quad(p0, p1, peak, peak, roof_col * 0.90, roof_col * 0.90, roof_col * 1.08, roof_col * 1.08, double_sided=True)
        if not lod1:
            for r_i in range(1, 5):
                u = r_i / 5.0
                eb = p0 * (1 - u) + p1 * u
                mb.add_beam(eb + [0, 0.04, 0], peak + [0, 0.04, 0], 0.045, 0.05, roof_col * 1.12)
    mb.add_box(peak + [0, 0.06, 0], [0.24, 0.14, 0.24], steel)
    return mb


def build_m06_tower():
    write_glb(MODELS_DIR / "粗模_M06_BirdwatchingTower_LOD0.glb", [("BirdwatchingTower_LOD0", build_birdwatching_tower(lod1=False))])
    write_glb(MODELS_DIR / "粗模_M06_BirdwatchingTower_LOD1.glb", [("BirdwatchingTower_LOD1", build_birdwatching_tower(lod1=True))])


if __name__ == "__main__":
    build_m04_red_barn()
    build_m06_tower()
    build_m07_birch()
    build_m08_scots_pine()
    build_m09_norway_spruce()
    build_m10_shrub()
    print("ALL BATCH 1 MODELS REBUILT & POLISHED!")
