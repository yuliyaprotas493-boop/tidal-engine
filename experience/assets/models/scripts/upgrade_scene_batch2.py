#!/usr/bin/env python3
"""
V16-Scene Batch 2: Ground-up Nordic documentary rebuild of 12 scene assets:
  - M05 ObservationShedScope (LOD0 + LOD1) -> experience/assets/models/
  - M21 LakeReedShore, M23 BoardwalkBridge, M24 WhiteRowboat, M25 RedSauna,
    M26 PastureFence, M27 RoundHayBale, M28 RedTractor, M29 GlacialBoulders,
    M30 DeadSnag, M35 FernShrub, M36 InfoBoardSign -> experience/assets/models/lanes7_12/

Uses the exact 4x2 Nordic PBR Atlas UV layout and glTF 2.0 contract of Batch 1.
Zero changes to DEM, shoreline, or 3104 Movebank GPS data.
"""
import math
import random
import sys
from pathlib import Path
import numpy as np

SCRIPT_DIR = Path(__file__).resolve().parent
sys.path.insert(0, str(SCRIPT_DIR))

from upgrade_scene_batch1 import (
    MeshBuilder,
    write_glb,
    srgb_to_lin,
    euler_mat,
    TILE_BIRCH_LEAF,
    TILE_PINE_NEEDLE,
    TILE_SPRUCE_FROND,
    TILE_ALDER_LEAF,
    TILE_WOOD_PLANKS,
    TILE_BIRCH_BARK,
    TILE_CONIFER_BARK,
    TILE_GRANITE,
)

MODELS_DIR = Path("experience/assets/models")
LANES_DIR = MODELS_DIR / "lanes7_12"


# ---------------------------------------------------------------------------
# Geometry Helpers
# ---------------------------------------------------------------------------

def add_cyl(mb: MeshBuilder, p0, p1, r0, r1, color, segs=12, cap0=True, cap1=True, uv_tile=None):
    p0 = np.asarray(p0, dtype=np.float32)
    p1 = np.asarray(p1, dtype=np.float32)
    c = np.asarray(color, dtype=np.float32)
    mb.add_tube([p0, p1], [r0, r1], [c * 0.92, c], segs=segs, cap_top=cap1, uv_tile=uv_tile)
    if cap0 and r0 > 1e-4:
        # bottom cap via short inverted stub
        d = p1 - p0
        dl = np.linalg.norm(d)
        if dl > 1e-5:
            dn = d / dl
            ref = np.array([1, 0, 0], dtype=np.float32) if abs(dn[0]) < 0.85 else np.array([0, 0, 1], dtype=np.float32)
            u = np.cross(dn, ref); u /= np.linalg.norm(u)
            v = np.cross(dn, u)
            buf = mb.opaque
            ci = len(buf.pos)
            buf.pos.append(p0); buf.nrm.append(-dn); buf.col.append(c * 0.78)
            buf.uv.append([(uv_tile[0]+uv_tile[2])*0.5, (uv_tile[1]+uv_tile[3])*0.5] if uv_tile else [-1.0, -1.0])
            ring = []
            for s in range(segs):
                a = 2.0 * math.pi * s / segs
                pt = p0 + (u * math.cos(a) + v * math.sin(a)) * r0
                ring.append(len(buf.pos))
                buf.pos.append(pt); buf.nrm.append(-dn); buf.col.append(c * 0.82)
                buf.uv.append([(uv_tile[0]+uv_tile[2])*0.5, (uv_tile[1]+uv_tile[3])*0.5] if uv_tile else [-1.0, -1.0])
            for s in range(segs):
                buf.idx.extend([ci, ring[(s+1)%segs], ring[s]])


def add_wheel(mb: MeshBuilder, center, axis_x, radius, width, col_tire, col_rim, segs=18):
    """Build an agricultural tire with chunky lugs and recessed rim."""
    cx, cy, cz = center
    x0 = cx - width * 0.5
    x1 = cx + width * 0.5
    # Tire body (beveled 4-ring profile along X)
    pts = [
        [x0, cy, cz],
        [x0 + width * 0.14, cy, cz],
        [x1 - width * 0.14, cy, cz],
        [x1, cy, cz],
    ]
    rads = [radius * 0.84, radius, radius, radius * 0.84]
    cols = [col_tire * 0.85, col_tire, col_tire, col_tire * 0.85]
    mb.add_tube(pts, rads, cols, segs=segs, cap_top=False, uv_tile=None)
    # Recessed rim discs
    add_cyl(mb, [x0 + width * 0.10, cy, cz], [x1 - width * 0.10, cy, cz],
            radius * 0.58, radius * 0.58, col_rim, segs=max(10, segs - 4), cap0=True, cap1=True)
    # Hubcap
    add_cyl(mb, [x0 + width * 0.04, cy, cz], [x1 - width * 0.04, cy, cz],
            radius * 0.22, radius * 0.22, col_rim * 0.72, segs=10, cap0=True, cap1=True)
    # Tread lugs around circumference
    n_lugs = max(10, segs // 2 + 4)
    for i in range(n_lugs):
        a = 2.0 * math.pi * i / n_lugs
        ly = cy + math.sin(a) * (radius * 0.99)
        lz = cz + math.cos(a) * (radius * 0.99)
        mb.add_box([cx, ly, lz], [width * 0.78, radius * 0.075, radius * 0.11],
                   col_tire * 0.78, ao_bottom=0.85, ao_top=1.0, rot_x=-a)


def add_icosphere_rock(mb: MeshBuilder, center, radii, seed, col_rock, col_moss, col_wet, subdiv=2):
    """Subdivided icosahedron sculpted with deterministic geological fracture planes & moss top."""
    rng = random.Random(seed)
    phi = (1.0 + math.sqrt(5.0)) * 0.5
    verts = [
        [-1, phi, 0], [1, phi, 0], [-1, -phi, 0], [1, -phi, 0],
        [0, -1, phi], [0, 1, phi], [0, -1, -phi], [0, 1, -phi],
        [phi, 0, -1], [phi, 0, 1], [-phi, 0, -1], [-phi, 0, 1],
    ]
    verts = [np.array(v, dtype=np.float32) / math.sqrt(1 + phi * phi) for v in verts]
    faces = [
        (0,11,5),(0,5,1),(0,1,7),(0,7,10),(0,10,11),
        (1,5,9),(5,11,4),(11,10,2),(10,7,6),(7,1,8),
        (3,9,4),(3,4,2),(3,2,6),(3,6,8),(3,8,9),
        (4,9,5),(2,4,11),(6,2,10),(8,6,7),(9,8,1),
    ]
    for _ in range(subdiv):
        mid_cache = {}
        new_faces = []
        def mid(i, j):
            k = (min(i, j), max(i, j))
            if k in mid_cache:
                return mid_cache[k]
            m = verts[i] + verts[j]
            m = m / np.linalg.norm(m)
            idx = len(verts)
            verts.append(m)
            mid_cache[k] = idx
            return idx
        for a, b, c in faces:
            ab = mid(a, b); bc = mid(b, c); ca = mid(c, a)
            new_faces.extend([(a, ab, ca), (b, bc, ab), (c, ca, bc), (ab, bc, ca)])
        faces = new_faces

    # Geological cleavage planes + organic noise
    planes = []
    for _ in range(5):
        n = np.array([rng.uniform(-1, 1), rng.uniform(-0.6, 1.0), rng.uniform(-1, 1)], dtype=np.float32)
        n /= np.linalg.norm(n)
        d = rng.uniform(0.68, 0.94)
        planes.append((n, d))

    ph1 = rng.uniform(0, 6.28); ph2 = rng.uniform(0, 6.28)
    rx, ry, rz = radii
    cx, cy, cz = center
    P = []
    for v in verts:
        p = v.copy()
        # Apply fracture plane flattening
        for pn, pd in planes:
            proj = float(np.dot(p, pn))
            if proj > pd:
                p -= pn * (proj - pd) * 0.72
        # Multi-frequency granite lumpiness
        bump = (1.0
                + 0.11 * math.sin(p[0]*3.7 + ph1) * math.cos(p[2]*3.3 + ph2)
                + 0.06 * math.sin(p[1]*6.1 - ph2) * math.sin(p[0]*5.4 + p[2]*4.9))
        p = p * bump
        # Flatten underside slightly so boulder seats naturally into soil
        if p[1] < -0.35:
            p[1] = -0.35 + (p[1] + 0.35) * 0.45
        P.append(np.array([cx + p[0]*rx, cy + p[1]*ry, cz + p[2]*rz], dtype=np.float32))

    # Compute smooth/faceted blended normals
    N = [np.zeros(3, dtype=np.float32) for _ in P]
    for a, b, c in faces:
        fn = np.cross(P[b] - P[a], P[c] - P[a])
        N[a] += fn; N[b] += fn; N[c] += fn
    for i in range(len(N)):
        nl = np.linalg.norm(N[i])
        N[i] = N[i] / nl if nl > 1e-6 else np.array([0, 1, 0], dtype=np.float32)

    u0, v0, u1, v1 = TILE_GRANITE
    buf = mb.opaque
    base = len(buf.pos)
    for p, n in zip(P, N):
        # Moss on top upward faces, wet dark skirt near ground
        moss_t = max(0.0, min(1.0, (n[1] - 0.46) / 0.38))
        # Patchy lichen/moss variation
        moss_t *= (0.55 + 0.45 * math.sin(p[0]*2.9 + p[2]*2.4 + ph1))
        wet_t = max(0.0, min(1.0, (0.28 - (p[1] - (cy - ry * 0.4))) / 0.35))
        col = col_rock * (1.0 - moss_t) + col_moss * moss_t
        col = col * (1.0 - wet_t * 0.45) + col_wet * (wet_t * 0.45)
        # Subtle vertex AO
        ao = 0.72 + 0.28 * max(0.0, min(1.0, (p[1] - (cy - ry * 0.5)) / max(ry * 1.4, 0.2)))
        buf.pos.append(p)
        buf.nrm.append(n)
        buf.col.append(col * ao)
        # Tri-planar-like spherical UV mapped cleanly into TILE_GRANITE
        su = (0.5 + math.atan2(n[2], n[0]) / (2.0 * math.pi)) % 1.0
        sv = max(0.0, min(1.0, 0.5 - n[1] * 0.48))
        buf.uv.append([u0 + (u1 - u0) * su, v0 + (v1 - v0) * sv])
    for a, b, c in faces:
        buf.idx.extend([base + a, base + b, base + c])


def add_foliage_blade_card(mb: MeshBuilder, origin, forward, width, height, droop,
                           color_base, color_tip, uv_tile, segs=3):
    """Curved arching botanical blade/frond card into foliage alpha-cutout buffer."""
    o = np.asarray(origin, dtype=np.float32)
    f = np.asarray(forward, dtype=np.float32)
    f[1] = 0.0
    fl = np.linalg.norm(f)
    f = f / fl if fl > 1e-5 else np.array([0.0, 0.0, 1.0], dtype=np.float32)
    up = np.array([0.0, 1.0, 0.0], dtype=np.float32)
    r = np.cross(up, f); r /= np.linalg.norm(r)
    u0, v0, u1, v1 = uv_tile
    buf = mb.foliage
    cb = np.asarray(color_base, dtype=np.float32)
    ct = np.asarray(color_tip, dtype=np.float32)

    # Emit front and back faces for double-sided foliage visibility
    for side in (1.0, -1.0):
        base = len(buf.pos)
        for i in range(segs + 1):
            t = i / segs
            # Graceful arch outward and upward, drooping at tip
            arc_out = t * height * 0.82
            arc_up = math.sin(t * math.pi * 0.62) * height * 0.65 - (t * t) * droop
            w = width * (0.45 + 0.55 * math.sin(t * math.pi))
            c_pt = o + f * arc_out + up * arc_up
            col = cb * (1.0 - t) + ct * t
            n = (up * 0.85 + f * 0.35) * side
            n /= np.linalg.norm(n)
            v_uv = v1 - (v1 - v0) * t
            buf.pos.append(c_pt - r * (w * 0.5))
            buf.nrm.append(n); buf.col.append(col); buf.uv.append([u0, v_uv])
            buf.pos.append(c_pt + r * (w * 0.5))
            buf.nrm.append(n); buf.col.append(col); buf.uv.append([u1, v_uv])
        for i in range(segs):
            k = base + i * 2
            if side > 0:
                buf.idx.extend([k, k+1, k+3, k, k+3, k+2])
            else:
                buf.idx.extend([k, k+3, k+1, k, k+2, k+3])


# ---------------------------------------------------------------------------
# 1. M05: Observation Shed + Spotting Scope (LOD0 & LOD1)
# ---------------------------------------------------------------------------
def build_m05(lod=0):
    mb = MeshBuilder()
    c_wood_ext = srgb_to_lin([0.46, 0.39, 0.31])   # weathered Nordic pine hide
    c_wood_trim = srgb_to_lin([0.34, 0.28, 0.22])
    c_wood_int = srgb_to_lin([0.22, 0.18, 0.14])
    c_roof = srgb_to_lin([0.16, 0.17, 0.19])       # dark tar-felt / corrugated metal
    c_stone = srgb_to_lin([0.45, 0.44, 0.42])
    c_scope = srgb_to_lin([0.14, 0.22, 0.16])      # olive optical housing
    c_black = srgb_to_lin([0.08, 0.08, 0.09])
    c_lens = srgb_to_lin([0.12, 0.28, 0.44])       # coated objective glass

    W, D = 4.2, 3.2
    H_front, H_back = 2.85, 2.35
    y0 = 0.24  # raised on granite corner piers

    # Granite corner foundation blocks
    for sx in (-W*0.46, 0.0, W*0.46):
        for sz in (-D*0.45, D*0.45):
            mb.add_box([sx, y0*0.5, sz], [0.42, y0 + 0.08, 0.42], c_stone, ao_bottom=0.65, uv_tile=TILE_GRANITE)

    # Heavy sill & floor deck
    mb.add_box([0, y0 + 0.09, 0], [W + 0.10, 0.18, D + 0.10], c_wood_trim, ao_bottom=0.65, uv_tile=TILE_WOOD_PLANKS)

    # Back wall (-Z)
    mb.add_box([0, y0 + 0.18 + H_back*0.5, -D*0.5 + 0.07], [W, H_back, 0.14], c_wood_ext, ao_bottom=0.72, uv_tile=TILE_WOOD_PLANKS)

    # Side walls (-X with door recess, +X solid)
    H_mid = (H_front + H_back) * 0.5
    mb.add_box([W*0.5 - 0.07, y0 + 0.18 + H_mid*0.5, 0], [0.14, H_mid, D], c_wood_ext, ao_bottom=0.72, uv_tile=TILE_WOOD_PLANKS)
    # Left wall (-X) split around recessed doorway
    mb.add_box([-W*0.5 + 0.07, y0 + 0.18 + H_mid*0.5, -D*0.28], [0.14, H_mid, D*0.44], c_wood_ext, ao_bottom=0.72, uv_tile=TILE_WOOD_PLANKS)
    mb.add_box([-W*0.5 + 0.07, y0 + 0.18 + H_mid*0.5, D*0.36], [0.14, H_mid, D*0.28], c_wood_ext, ao_bottom=0.72, uv_tile=TILE_WOOD_PLANKS)
    # Recessed wooden door + doorframe
    mb.add_box([-W*0.5 + 0.11, y0 + 0.18 + 0.98, D*0.08], [0.09, 1.96, 0.88], c_wood_trim * 0.88, ao_bottom=0.7, uv_tile=TILE_WOOD_PLANKS)
    mb.add_box([-W*0.5 + 0.07, y0 + 0.18 + 2.26, D*0.08], [0.14, 0.62, 0.94], c_wood_ext, uv_tile=TILE_WOOD_PLANKS)

    # Front wall (+Z) with panoramic birdwatching viewing slit (y_local = 1.15..1.85)
    mb.add_box([0, y0 + 0.18 + 0.575, D*0.5 - 0.07], [W, 1.15, 0.14], c_wood_ext, ao_bottom=0.72, uv_tile=TILE_WOOD_PLANKS)
    mb.add_box([0, y0 + 0.18 + 2.35, D*0.5 - 0.07], [W, 1.00, 0.14], c_wood_ext, ao_bottom=0.82, uv_tile=TILE_WOOD_PLANKS)
    # Front corner pillars framing the viewing slit
    for sx in (-W*0.5 + 0.24, W*0.5 - 0.24):
        mb.add_box([sx, y0 + 0.18 + 1.50, D*0.5 - 0.07], [0.48, 0.72, 0.14], c_wood_ext, uv_tile=TILE_WOOD_PLANKS)

    # Propped-open hinged wooden shutter above the viewing slit (angled upward to shade observers)
    mb.add_box([0, y0 + 0.18 + 1.98, D*0.5 + 0.30], [W - 0.96, 0.07, 0.68], c_wood_trim, rot_x=-0.28, uv_tile=TILE_WOOD_PLANKS)
    for sx in (-1.35, 1.35):
        mb.add_beam([sx, y0 + 0.18 + 1.25, D*0.5], [sx, y0 + 0.18 + 2.04, D*0.5 + 0.55], 0.04, 0.04, c_black)

    # Vertical exterior board-and-batten ribs (LOD0)
    if lod == 0:
        for bx in np.linspace(-W*0.48, W*0.48, 12):
            mb.add_box([bx, y0 + 0.18 + 0.58, D*0.5 + 0.015], [0.05, 1.15, 0.03], c_wood_trim, ao_bottom=0.75)
            mb.add_box([bx, y0 + 0.18 + H_back*0.5, -D*0.5 - 0.015], [0.05, H_back, 0.03], c_wood_trim, ao_bottom=0.75)

    # Interior dark backdrop + viewing shelf + observer bench
    mb.add_box([0, y0 + 0.18 + 1.12, D*0.5 - 0.32], [W - 0.36, 0.06, 0.42], c_wood_int, uv_tile=TILE_WOOD_PLANKS)
    mb.add_box([0, y0 + 0.18 + 0.48, D*0.5 - 0.92], [W - 0.50, 0.06, 0.36], c_wood_int, uv_tile=TILE_WOOD_PLANKS)

    # Sloped mono-pitch roof with overhanging eaves & rafters
    roof_pitch = math.atan2(H_front - H_back, D)
    roof_y = y0 + 0.18 + (H_front + H_back) * 0.5 + 0.12
    roof_len = math.hypot(D + 0.72, H_front - H_back)
    mb.add_box([0, roof_y, 0.06], [W + 0.62, 0.12, roof_len], c_roof, ao_bottom=0.68, rot_x=-roof_pitch)
    # Standing seams on roof
    n_seams = 11 if lod == 0 else 6
    for rx in np.linspace(-(W + 0.54)*0.5, (W + 0.54)*0.5, n_seams):
        mb.add_box([rx, roof_y + 0.065, 0.06], [0.04, 0.045, roof_len], c_roof * 0.75, rot_x=-roof_pitch)
    # Entry step on -X side
    mb.add_box([-W*0.5 - 0.24, 0.14, D*0.08], [0.44, 0.12, 0.96], c_wood_trim, uv_tile=TILE_WOOD_PLANKS)

    # Hero Tripod-Mounted Spotting Scope poking through viewing slit (+Z)
    sx, sy, sz = 0.45, y0 + 0.18 + 1.48, D*0.5 + 0.08
    # 3 tripod legs down to floor
    for a_deg in (30, 150, 270):
        a = math.radians(a_deg)
        foot = [sx + math.cos(a) * 0.42, y0 + 0.18, sz - 0.28 + math.sin(a) * 0.38]
        mb.add_beam([sx, sy - 0.12, sz - 0.26], foot, 0.032, 0.032, c_black)
    # Pan-tilt head & mounting collar
    add_cyl(mb, [sx, sy - 0.14, sz - 0.26], [sx, sy - 0.02, sz - 0.26], 0.045, 0.045, c_black, segs=10)
    # Optical barrel (tilted slightly down toward meadow)
    p_eye = np.array([sx, sy - 0.02, sz - 0.44], dtype=np.float32)
    p_obj = np.array([sx, sy + 0.04, sz + 0.26], dtype=np.float32)
    add_cyl(mb, p_eye, p_obj, 0.042, 0.068, c_scope, segs=14 if lod == 0 else 8)
    # Objective lens hood + coated blue glass objective
    add_cyl(mb, p_obj, p_obj + np.array([0, 0.01, 0.10], dtype=np.float32), 0.072, 0.072, c_black, segs=14 if lod == 0 else 8)
    add_cyl(mb, p_obj + np.array([0, 0.008, 0.07], dtype=np.float32),
            p_obj + np.array([0, 0.011, 0.095], dtype=np.float32), 0.060, 0.060, c_lens, segs=12 if lod == 0 else 8)
    # Angled eyepiece
    add_cyl(mb, p_eye, p_eye + np.array([0, 0.09, -0.10], dtype=np.float32), 0.034, 0.028, c_black, segs=10)

    return mb


# ---------------------------------------------------------------------------
# 2. M23: Boardwalk Bridge & Viewing Pier
# ---------------------------------------------------------------------------
def build_m23_causeway():
    mb = MeshBuilder()
    rng = random.Random(2301)
    c_plank = srgb_to_lin([0.48, 0.43, 0.37])   # weathered silver-grey pine
    c_post = srgb_to_lin([0.36, 0.31, 0.25])
    c_wet = srgb_to_lin([0.20, 0.17, 0.14])

    L, W, deck_y = 12.0, 1.38, 0.56
    # 7 pairs of driven marsh pilings (down to -0.85) + cross-bearers
    for px in np.linspace(-L*0.46, L*0.46, 7):
        for sz in (-W*0.44, W*0.44):
            mb.add_tube([[px, -0.85, sz], [px, 0.05, sz], [px, deck_y - 0.04, sz]],
                        [0.095, 0.090, 0.085], [c_wet, c_post * 0.85, c_post], segs=8, uv_tile=TILE_CONIFER_BARK)
        mb.add_box([px, deck_y - 0.08, 0], [0.14, 0.12, W + 0.16], c_post, ao_bottom=0.72, uv_tile=TILE_WOOD_PLANKS)

    # Twin longitudinal log stringers
    for sz in (-W*0.36, W*0.36):
        mb.add_box([0, deck_y - 0.02, sz], [L, 0.12, 0.12], c_post, ao_bottom=0.74, uv_tile=TILE_WOOD_PLANKS)

    # 44 individual weathered deck planks with subtle organic jitter
    n_planks = 44
    step = L / n_planks
    for i in range(n_planks):
        px = -L*0.5 + (i + 0.5) * step
        tint = rng.uniform(0.86, 1.10)
        dy = rng.uniform(-0.008, 0.008)
        mb.add_box([px, deck_y + 0.065 + dy, rng.uniform(-0.015, 0.015)],
                   [step * 0.84, 0.045, W], c_plank * tint, ao_bottom=0.78, uv_tile=TILE_WOOD_PLANKS)

    # Rustic handrail posts & dual horizontal rails on both sides
    for sz in (-W*0.47, W*0.47):
        for px in np.linspace(-L*0.46, L*0.46, 7):
            mb.add_box([px, deck_y + 0.58, sz], [0.095, 1.12, 0.095], c_post, ao_bottom=0.75, uv_tile=TILE_WOOD_PLANKS)
        mb.add_box([0, deck_y + 1.08, sz], [L * 0.96, 0.075, 0.09], c_plank * 1.04, uv_tile=TILE_WOOD_PLANKS)
        mb.add_box([0, deck_y + 0.62, sz], [L * 0.96, 0.060, 0.07], c_plank * 0.94, uv_tile=TILE_WOOD_PLANKS)
    return mb


def build_m23_pier():
    mb = MeshBuilder()
    rng = random.Random(2302)
    c_plank = srgb_to_lin([0.46, 0.41, 0.35])
    c_post = srgb_to_lin([0.34, 0.29, 0.23])
    c_wet = srgb_to_lin([0.19, 0.16, 0.13])

    deck_y = 0.54
    # Narrow approach (x in [-3.7, 0.5], width 1.5m) + wide viewing head (x in [0.5, 3.7], width 3.1m)
    for px in (-3.4, -1.7, 0.2, 1.9, 3.5):
        half_w = 0.72 if px < 0.4 else 1.44
        for sz in (-half_w, half_w):
            mb.add_tube([[px, -0.90, sz], [px, 0.0, sz], [px, deck_y - 0.04, sz]],
                        [0.10, 0.095, 0.09], [c_wet, c_post * 0.85, c_post], segs=8, uv_tile=TILE_CONIFER_BARK)
        mb.add_box([px, deck_y - 0.08, 0], [0.15, 0.12, half_w * 2.0 + 0.20], c_post, uv_tile=TILE_WOOD_PLANKS)

    # Planks along approach + viewing deck
    for i in range(28):
        px = -3.65 + (i + 0.5) * (7.3 / 28.0)
        w = 1.52 if px < 0.45 else 3.12
        mb.add_box([px, deck_y + 0.065 + rng.uniform(-0.007, 0.007), 0],
                   [0.21, 0.045, w], c_plank * rng.uniform(0.88, 1.08), ao_bottom=0.78, uv_tile=TILE_WOOD_PLANKS)

    # Perimeter posts & railing around viewing head + built-in wooden bench
    for px in (0.6, 2.05, 3.55):
        for sz in (-1.48, 1.48):
            mb.add_box([px, deck_y + 0.56, sz], [0.10, 1.08, 0.10], c_post, uv_tile=TILE_WOOD_PLANKS)
    for sz in (-1.48, 1.48):
        mb.add_box([2.08, deck_y + 1.05, sz], [3.08, 0.08, 0.095], c_plank * 1.04, uv_tile=TILE_WOOD_PLANKS)
    # Front end rail at x = 3.55
    mb.add_box([3.55, deck_y + 1.05, 0], [0.095, 0.08, 3.06], c_plank * 1.04, uv_tile=TILE_WOOD_PLANKS)
    # Wooden viewing bench on the deck
    mb.add_box([2.2, deck_y + 0.48, -0.95], [1.65, 0.06, 0.42], c_plank * 1.06, uv_tile=TILE_WOOD_PLANKS)
    for bx in (1.55, 2.85):
        mb.add_box([bx, deck_y + 0.26, -0.95], [0.09, 0.44, 0.36], c_post, uv_tile=TILE_WOOD_PLANKS)
    return mb


# ---------------------------------------------------------------------------
# 3. M24: Nordic Clinker-Built White Rowboat
# ---------------------------------------------------------------------------
def build_m24_boat(beached=False):
    mb = MeshBuilder()
    c_hull = srgb_to_lin([0.88, 0.87, 0.83])     # matte Nordic white painted timber
    c_keel = srgb_to_lin([0.32, 0.24, 0.17])     # tarred pine keel & gunwale
    c_thwart = srgb_to_lin([0.62, 0.44, 0.26])   # varnished pine benches
    c_oar = srgb_to_lin([0.70, 0.54, 0.34])
    c_post = srgb_to_lin([0.38, 0.33, 0.27])
    c_rope = srgb_to_lin([0.66, 0.58, 0.42])

    # Parametric Nordic clinker hull (length 4.5m along Z, beam 1.48m along X)
    L = 4.50
    n_st = 14
    n_pr = 9  # cross-section stations from keel to gunwale (both sides)
    roll = math.radians(14.0) if beached else 0.0
    y_shift = 0.28 if beached else 0.02
    R_roll = euler_mat(0.0, 0.0, roll)

    def hull_pt(s_t, p_t, side):
        # s_t in [-1, 1] along length; p_t in [0, 1] from keel to gunwale
        z = s_t * (L * 0.5)
        # Elegant double-ended Nordic beam envelope (fuller amidships, tapered bow/stern)
        beam_env = max(0.0, 1.0 - (abs(s_t) ** 2.15))
        sheer = 0.24 * (s_t * s_t)  # upturned bow & stern sheer line
        x = side * (0.74 * beam_env * math.sin(p_t * math.pi * 0.52) + 0.015 * (1.0 - p_t))
        # Clinker strake step subtlety
        clinker = 0.012 * math.sin(p_t * 5.0 * math.pi) * beam_env
        x += side * clinker
        y = -0.18 * beam_env + (0.64 + sheer) * (p_t ** 1.45)
        v = np.array([x, y, z], dtype=np.float32) @ R_roll.T
        v[1] += y_shift
        return v

    # Outer & inner hull skin
    for side in (-1.0, 1.0):
        grid = []
        for i in range(n_st + 1):
            st = -1.0 + 2.0 * i / n_st
            row = [hull_pt(st, j / n_pr, side) for j in range(n_pr + 1)]
            grid.append(row)
        for i in range(n_st):
            for j in range(n_pr):
                a, b, c, d = grid[i][j], grid[i+1][j], grid[i+1][j+1], grid[i][j+1]
                # Darken lower waterline hull subtly
                t_col = c_hull * (0.80 + 0.20 * (j / n_pr))
                if side > 0:
                    mb.add_quad(a, b, c, d, t_col, double_sided=True)
                else:
                    mb.add_quad(a, d, c, b, t_col, double_sided=True)

    # Gunwale trim rails (port & starboard)
    for side in (-1.0, 1.0):
        g_pts = [hull_pt(-1.0 + 2.0 * i / n_st, 1.0, side) for i in range(n_st + 1)]
        mb.add_tube(g_pts, [0.036] * len(g_pts), [c_keel] * len(g_pts), segs=6, cap_top=True)

    # Keel timber bar along bottom
    k_pts = [hull_pt(-1.0 + 2.0 * i / n_st, 0.0, 0.0) for i in range(n_st + 1)]
    mb.add_tube(k_pts, [0.042] * len(k_pts), [c_keel * 0.8] * len(k_pts), segs=6, cap_top=True)

    # 3 wooden thwarts (benches) + floorboards
    for z_pos, w_th in ((-1.15, 0.96), (0.0, 1.32), (1.15, 0.96)):
        p = np.array([0.0, 0.34, z_pos], dtype=np.float32) @ R_roll.T
        p[1] += y_shift
        mb.add_box(p, [w_th, 0.045, 0.28], c_thwart, rot_z=roll, uv_tile=TILE_WOOD_PLANKS)

    # Pair of wooden oars resting diagonally inside hull
    for ox, oz0, oz1 in ((-0.22, -1.55, 1.35), (0.24, -1.35, 1.55)):
        p0 = np.array([ox, 0.36, oz0], dtype=np.float32) @ R_roll.T; p0[1] += y_shift
        p1 = np.array([ox * 0.6, 0.42, oz1], dtype=np.float32) @ R_roll.T; p1[1] += y_shift
        add_cyl(mb, p0, p1, 0.022, 0.024, c_oar, segs=8)
        # Oar blade
        p_bl = p1 + (p1 - p0) / np.linalg.norm(p1 - p0) * 0.28
        mb.add_box(p_bl, [0.13, 0.018, 0.56], c_oar * 0.94, rot_z=roll)

    # Mooring post + coiled rope (V1 moored)
    if not beached:
        post_z = 2.65
        mb.add_tube([[0.12, -0.35, post_z], [0.10, 0.92, post_z]], [0.085, 0.075],
                    [c_post * 0.72, c_post], segs=8, uv_tile=TILE_CONIFER_BARK)
        bow = hull_pt(0.96, 1.0, 0.0)
        mb.add_beam(bow, [0.10, 0.72, post_z], 0.024, 0.024, c_rope)
    return mb


# ---------------------------------------------------------------------------
# 4. M25: Finnish Red Lakeside Sauna & Weathered Woodshed
# ---------------------------------------------------------------------------
def build_m25_sauna():
    mb = MeshBuilder()
    c_red = srgb_to_lin([0.52, 0.14, 0.11])      # Falun red
    c_white = srgb_to_lin([0.88, 0.87, 0.83])    # Nordic crisp white trim
    c_roof = srgb_to_lin([0.14, 0.15, 0.17])     # dark slate standing seam
    c_glass = srgb_to_lin([0.11, 0.16, 0.22])
    c_deck = srgb_to_lin([0.46, 0.40, 0.33])
    c_stone = srgb_to_lin([0.44, 0.43, 0.40])
    c_metal = srgb_to_lin([0.32, 0.34, 0.36])
    c_birch = srgb_to_lin([0.82, 0.79, 0.72])

    W, D_body, D_porch = 6.2, 4.2, 1.75
    H_wall, H_ridge = 2.65, 4.65
    y0 = 0.28

    # Granite foundation skirt
    mb.add_box([0, y0 * 0.5 - 0.10, -D_porch * 0.42], [W + 0.12, y0 + 0.22, D_body + 0.12],
               c_stone, ao_bottom=0.62, uv_tile=TILE_GRANITE)

    # Main Falun-red sauna body
    cz_body = -D_porch * 0.42
    mb.add_box([0, y0 + H_wall * 0.5, cz_body], [W, H_wall, D_body],
               c_red, ao_bottom=0.72, uv_tile=TILE_WOOD_PLANKS)

    # Vertical batten strips + crisp white corner boards
    for sx in (-W * 0.5, W * 0.5):
        for sz in (cz_body - D_body * 0.5, cz_body + D_body * 0.5):
            mb.add_box([sx, y0 + H_wall * 0.5, sz], [0.16, H_wall + 0.04, 0.16], c_white, ao_bottom=0.80)

    # True crisp triangular gable walls (front & back, zero stair-steps)
    z_g_front = cz_body + D_body * 0.5
    z_g_back  = cz_body - D_body * 0.5
    y_eave = y0 + H_wall
    y_peak = y0 + H_ridge + 0.06
    c_red_top = c_red * 0.96
    # Front gable (+Z) & back gable (-Z) as degenerate-top quads
    mb.add_quad([-W*0.5, y_eave, z_g_front], [W*0.5, y_eave, z_g_front],
                [0.01, y_peak, z_g_front], [-0.01, y_peak, z_g_front], c_red, c_red, c_red_top, c_red_top, uv_tile=TILE_WOOD_PLANKS)
    mb.add_quad([W*0.5, y_eave, z_g_back], [-W*0.5, y_eave, z_g_back],
                [-0.01, y_peak, z_g_back], [0.01, y_peak, z_g_back], c_red, c_red, c_red_top, c_red_top, uv_tile=TILE_WOOD_PLANKS)

    # Overhanging gable roof (covers body + front porch!)
    D_total = D_body + D_porch + 0.75
    cz_roof = cz_body + D_porch * 0.48
    roof_dx = W * 0.5 + 0.52
    roof_dy = H_ridge - H_wall + 0.18
    slope_len = math.hypot(roof_dx, roof_dy)
    slope_ang = math.atan2(roof_dy, roof_dx)
    for side in (-1.0, 1.0):
        rx = side * roof_dx * 0.5
        ry = y0 + H_wall + roof_dy * 0.5 - 0.04
        mb.add_box([rx, ry, cz_roof], [slope_len, 0.12, D_total], c_roof, ao_bottom=0.70, rot_z=-side * slope_ang)
        # White fascia trim at eaves
        mb.add_box([side * roof_dx, y0 + H_wall - 0.08, cz_roof], [0.06, 0.16, D_total], c_white)
    # Ridge cap
    mb.add_box([0, y0 + H_ridge + 0.16, cz_roof], [0.22, 0.12, D_total + 0.06], c_roof * 0.85)

    # Covered front porch (+Z)
    cz_porch = cz_body + D_body * 0.5 + D_porch * 0.5
    mb.add_box([0, y0 - 0.02, cz_porch], [W, 0.14, D_porch], c_deck, ao_bottom=0.70, uv_tile=TILE_WOOD_PLANKS)
    # Porch corner piers & timber posts
    for px in (-W * 0.46, -W * 0.14, W * 0.14, W * 0.46):
        mb.add_box([px, y0 * 0.45 - 0.08, cz_porch + D_porch * 0.44], [0.28, y0 + 0.16, 0.28], c_stone, uv_tile=TILE_GRANITE)
        mb.add_box([px, y0 + H_wall * 0.5, cz_porch + D_porch * 0.44], [0.13, H_wall, 0.13], c_white)
    # Porch railings (left & right of entry steps)
    for sx in (-W * 0.30, W * 0.30):
        mb.add_box([sx, y0 + 0.92, cz_porch + D_porch * 0.44], [W * 0.32, 0.07, 0.08], c_white)
        mb.add_box([sx, y0 + 0.48, cz_porch + D_porch * 0.44], [W * 0.32, 0.06, 0.06], c_white)
    # Entry steps
    mb.add_box([0, y0 * 0.5, cz_porch + D_porch * 0.62], [1.65, 0.14, 0.44], c_deck, uv_tile=TILE_WOOD_PLANKS)

    # Sauna wooden door + multi-pane white-trimmed windows
    z_front = cz_body + D_body * 0.5 + 0.02
    mb.add_box([0, y0 + 1.02, z_front], [0.96, 2.02, 0.08], c_deck * 0.85, uv_tile=TILE_WOOD_PLANKS)
    mb.add_box([0, y0 + 1.02, z_front - 0.01], [1.14, 2.14, 0.05], c_white)
    for wx in (-1.95, 1.95):
        mb.add_box([wx, y0 + 1.48, z_front], [0.96, 0.96, 0.06], c_white)
        mb.add_box([wx, y0 + 1.48, z_front + 0.02], [0.76, 0.76, 0.04], c_glass)
        mb.add_box([wx, y0 + 1.48, z_front + 0.04], [0.76, 0.04, 0.03], c_white)
        mb.add_box([wx, y0 + 1.48, z_front + 0.04], [0.04, 0.76, 0.03], c_white)
    # Side windows
    for sx in (-W * 0.5 - 0.02, W * 0.5 + 0.02):
        mb.add_box([sx, y0 + 1.48, cz_body], [0.06, 0.92, 0.92], c_white)
        mb.add_box([sx + (0.02 if sx > 0 else -0.02), y0 + 1.48, cz_body], [0.04, 0.74, 0.74], c_glass)

    # Sauna stove stainless chimney + rain cap
    add_cyl(mb, [1.25, y0 + H_wall + 0.5, cz_body - 0.55], [1.25, y0 + H_ridge + 0.95, cz_body - 0.55],
            0.13, 0.13, c_metal, segs=12)
    add_cyl(mb, [1.25, y0 + H_ridge + 0.96, cz_body - 0.55], [1.25, y0 + H_ridge + 1.08, cz_body - 0.55],
            0.26, 0.04, c_metal * 0.85, segs=12)

    # Stacked silver-birch firewood rack tucked under right eave
    for row in range(4):
        for col_i in range(5):
            ly = y0 + 0.08 + row * 0.16
            lz = cz_body - 0.9 + col_i * 0.22
            add_cyl(mb, [W * 0.5 + 0.08, ly, lz], [W * 0.5 + 0.44, ly, lz],
                    0.072, 0.068, c_birch * (0.9 + 0.1 * ((row + col_i) % 2)), segs=7, uv_tile=TILE_BIRCH_BARK)

    return mb


def build_m25_shed():
    mb = MeshBuilder()
    c_wood = srgb_to_lin([0.42, 0.36, 0.30])
    c_trim = srgb_to_lin([0.30, 0.25, 0.20])
    c_roof = srgb_to_lin([0.17, 0.18, 0.20])
    c_stone = srgb_to_lin([0.44, 0.43, 0.40])

    W, D, H1, H2 = 6.0, 3.6, 3.25, 2.45
    y0 = 0.22
    mb.add_box([0, y0 * 0.5 - 0.08, 0], [W + 0.1, y0 + 0.18, D + 0.1], c_stone, uv_tile=TILE_GRANITE)
    mb.add_box([0, y0 + (H1 + H2) * 0.25, 0], [W, (H1 + H2) * 0.5, D], c_wood, ao_bottom=0.70, uv_tile=TILE_WOOD_PLANKS)
    pitch = math.atan2(H1 - H2, D)
    mb.add_box([0, y0 + (H1 + H2) * 0.5 + 0.15, 0], [W + 0.56, 0.12, math.hypot(D + 0.6, H1 - H2)],
               c_roof, rot_x=-pitch)
    # Double timber shed doors on +Z
    for dx in (-0.58, 0.58):
        mb.add_box([dx, y0 + 1.05, D * 0.5 + 0.03], [1.08, 2.08, 0.07], c_trim, uv_tile=TILE_WOOD_PLANKS)
    return mb


# ---------------------------------------------------------------------------
# 5. M26: Traditional Finnish Split-Rail Pasture Fence (Riukuaita)
# ---------------------------------------------------------------------------
def build_m26_fence(mode="rail"):
    mb = MeshBuilder()
    rng = random.Random(2600 + hash(mode) % 997)
    c_rail = srgb_to_lin([0.47, 0.42, 0.35])
    c_stake = srgb_to_lin([0.36, 0.31, 0.25])
    c_wire = srgb_to_lin([0.28, 0.29, 0.31])

    L = 20.0
    n_bays = 10
    step = L / n_bays
    if mode == "wire":
        for i in range(n_bays + 1):
            px = -L * 0.5 + i * step
            lean = rng.uniform(-0.04, 0.04)
            mb.add_tube([[px, -0.30, 0], [px + lean, 1.38, lean * 0.6]], [0.068, 0.058],
                        [c_stake * 0.72, c_stake], segs=7, uv_tile=TILE_CONIFER_BARK)
        for wy in (0.42, 0.80, 1.18):
            mb.add_beam([-L * 0.5, wy, 0.06], [L * 0.5, wy, 0.06], 0.016, 0.016, c_wire)
        return mb

    # Traditional Finnish riukuaita (paired vertical stakes + diagonal split-spruce rails)
    for i in range(n_bays + 1):
        px = -L * 0.5 + i * step
        broken = (mode == "broken" and i in (3, 4, 7))
        tilt_z = rng.uniform(0.32, 0.55) if broken else rng.uniform(-0.05, 0.05)
        h_top = rng.uniform(1.35, 1.82) if not broken else rng.uniform(0.95, 1.22)
        for dz in (-0.08, 0.08):
            mb.add_tube([[px, -0.25, dz], [px + rng.uniform(-0.05, 0.05), h_top, dz + tilt_z]],
                        [0.052, 0.036], [c_stake * 0.72, c_stake * rng.uniform(0.9, 1.08)],
                        segs=6, uv_tile=TILE_CONIFER_BARK)

    # Diagonal overlapping split rails across bays
    for i in range(n_bays):
        x0 = -L * 0.5 + i * step
        x1 = x0 + step * 1.18
        broken = (mode == "broken" and i in (3, 6))
        for tier, (y0, y1) in enumerate(((0.32, 0.72), (0.68, 1.08), (1.04, 1.44))):
            if broken and tier == 2:
                continue  # missing top rail
            if broken and tier == 1:
                mb.add_beam([x0, 0.45, 0.0], [x1, 0.06, 0.35], 0.058, 0.042, c_rail * 0.86, uv_tile=TILE_WOOD_PLANKS)
            else:
                mb.add_beam([x0, y0, rng.uniform(-0.02, 0.02)], [x1, y1, rng.uniform(-0.02, 0.02)],
                            0.056, 0.040, c_rail * rng.uniform(0.88, 1.08), uv_tile=TILE_WOOD_PLANKS)
    return mb


# ---------------------------------------------------------------------------
# 6. M27: Round Hay & Silage Bales
# ---------------------------------------------------------------------------
def build_m27_bale(variant="white"):
    mb = MeshBuilder()
    if variant == "white":
        c_main = srgb_to_lin([0.86, 0.85, 0.80])
    elif variant == "green":
        c_main = srgb_to_lin([0.24, 0.36, 0.22])
    else:
        c_main = srgb_to_lin([0.66, 0.54, 0.28])

    def one_bale(cx, cz, yaw, r=0.74, length=1.28, col=c_main, straw=False):
        R = euler_mat(0, yaw, 0)
        def xform(pt):
            return np.asarray(pt, dtype=np.float32) @ R.T + np.array([cx, r, cz], dtype=np.float32)
        # Beveled 6-ring cylinder along X
        xs = [-length*0.5, -length*0.44, -length*0.20, length*0.20, length*0.44, length*0.5]
        rs = [r*0.84, r*0.98, r*1.01, r*1.01, r*0.98, r*0.84]
        cols = [col*0.86, col*0.96, col, col, col*0.96, col*0.86]
        pts = [xform([x, 0, 0]) for x in xs]
        uv = TILE_WOOD_PLANKS if straw else None
        mb.add_tube(pts, rs, cols, segs=18, cap_top=True, uv_tile=uv)
        # Cap -X end
        add_cyl(mb, xform([-length*0.5, 0, 0]), xform([-length*0.46, 0, 0]), r*0.84, r*0.84, col*0.84, segs=18, cap0=True, cap1=False, uv_tile=uv)

    if variant in ("white", "green"):
        one_bale(0.0, 0.0, 0.0)
    else:
        one_bale(-0.66, -0.18, 0.22, r=0.72, length=1.26, col=c_main, straw=True)
        one_bale(0.68, 0.26, -0.45, r=0.70, length=1.24, col=c_main * 0.94, straw=True)
        # Loose straw collar at base
        mb.add_box([0.0, 0.05, 0.05], [2.45, 0.10, 1.85], c_main * 0.80, ao_bottom=0.70)
    return mb


# ---------------------------------------------------------------------------
# 7. M28: Vintage Finnish Red Farm Tractor (Valmet-inspired)
# ---------------------------------------------------------------------------
def build_m28_tractor(with_cab=False):
    mb = MeshBuilder()
    c_red = srgb_to_lin([0.62, 0.11, 0.09])       # Valmet red enamel
    c_chassis = srgb_to_lin([0.16, 0.17, 0.18])   # cast iron grey-black
    c_tire = srgb_to_lin([0.09, 0.09, 0.10])
    c_rim = srgb_to_lin([0.82, 0.78, 0.66])       # cream-silver wheel rim
    c_grille = srgb_to_lin([0.12, 0.12, 0.13])
    c_chrome = srgb_to_lin([0.74, 0.76, 0.78])
    c_glass = srgb_to_lin([0.15, 0.22, 0.28])
    c_seat = srgb_to_lin([0.14, 0.12, 0.11])

    # Rear big agricultural tires (z = -0.95) & front steered tires (z = +1.18)
    for sx in (-0.86, 0.86):
        add_wheel(mb, [sx, 0.76, -0.95], 1.0, 0.76, 0.44, c_tire, c_rim, segs=18)
    for sx in (-0.74, 0.74):
        add_wheel(mb, [sx, 0.42, 1.18], 1.0, 0.42, 0.24, c_tire, c_rim, segs=14)

    # Rear & front axles + cast-iron transmission / engine block
    add_cyl(mb, [-0.84, 0.76, -0.95], [0.84, 0.76, -0.95], 0.11, 0.11, c_chassis, segs=10)
    add_cyl(mb, [-0.72, 0.42, 1.18], [0.72, 0.42, 1.18], 0.07, 0.07, c_chassis, segs=8)
    mb.add_box([0, 0.84, 0.15], [0.68, 0.56, 2.35], c_chassis, ao_bottom=0.68)

    # Sculpted Valmet red engine hood + nose grille
    mb.add_box([0, 1.34, 0.48], [0.72, 0.58, 1.82], c_red, ao_bottom=0.82)
    mb.add_box([0, 1.66, 0.48], [0.64, 0.10, 1.76], c_red * 1.04)  # crowned hood top
    mb.add_box([0, 1.32, 1.40], [0.60, 0.52, 0.06], c_grille)      # front radiator grille
    # Headlamps
    for sx in (-0.42, 0.42):
        add_cyl(mb, [sx, 1.22, 1.24], [sx, 1.22, 1.36], 0.08, 0.08, c_chrome, segs=10)

    # Vertical exhaust stack with angled rain flapper
    add_cyl(mb, [0.36, 1.50, 0.72], [0.36, 2.30, 0.72], 0.042, 0.038, c_chassis * 0.75, segs=10)
    add_cyl(mb, [0.36, 2.30, 0.72], [0.42, 2.38, 0.72], 0.038, 0.036, c_chassis * 0.75, segs=8)

    # Curved red rear fenders over big tires
    for sx in (-0.82, 0.82):
        mb.add_box([sx, 1.58, -0.95], [0.48, 0.07, 0.96], c_red, ao_bottom=0.82)
        mb.add_box([sx, 1.38, -1.46], [0.48, 0.48, 0.07], c_red, rot_x=0.35)
        mb.add_box([sx, 1.34, -0.44], [0.48, 0.42, 0.07], c_red, rot_x=-0.35)

    # Operator platform, steering column & wheel, sprung seat
    mb.add_box([0, 1.05, -0.75], [1.10, 0.08, 0.95], c_chassis)
    mb.add_box([0, 1.36, -1.02], [0.46, 0.12, 0.44], c_seat)
    mb.add_box([0, 1.56, -1.22], [0.44, 0.36, 0.09], c_seat)
    mb.add_beam([0, 1.12, -0.35], [0, 1.62, -0.68], 0.055, 0.055, c_chassis)
    add_cyl(mb, [0, 1.62, -0.68], [0, 1.66, -0.71], 0.21, 0.21, c_seat, segs=12)

    # Rear 3-point hitch arms
    for sx in (-0.34, 0.34):
        mb.add_beam([sx, 0.68, -1.15], [sx, 0.56, -1.85], 0.05, 0.06, c_chassis)
    mb.add_beam([-0.36, 0.56, -1.85], [0.36, 0.56, -1.85], 0.05, 0.05, c_chassis)

    # Optional 4-post ROPS safety cab (V2)
    if with_cab:
        for sx in (-0.58, 0.58):
            for sz in (-0.32, -1.36):
                mb.add_beam([sx, 1.15, sz], [sx * 0.92, 2.50, sz], 0.065, 0.065, c_chassis)
        # Cab roof cap (white-red Nordic Valmet cab)
        mb.add_box([0, 2.56, -0.84], [1.26, 0.14, 1.24], c_rim, ao_bottom=0.85)
        mb.add_box([0, 2.48, -0.84], [1.18, 0.08, 1.16], c_red)
        # Windshield glazing
        mb.add_box([0, 1.96, -0.32], [1.04, 0.88, 0.03], c_glass)
    return mb


# ---------------------------------------------------------------------------
# 8. M29: Mossy Glacial Erratic Boulders (All 10 Variants)
# ---------------------------------------------------------------------------
def build_m29_variants():
    c_rock = srgb_to_lin([0.46, 0.45, 0.43])
    c_moss = srgb_to_lin([0.24, 0.34, 0.16])
    c_wet  = srgb_to_lin([0.18, 0.17, 0.15])

    specs = [
        ("M29_V01_SmallRound",    [(0, 0.14, 0, (0.33, 0.24, 0.30), 2901)]),
        ("M29_V02_MediumRound",   [(0, 0.24, 0, (0.60, 0.44, 0.52), 2902)]),
        ("M29_V03_LongGlacial",   [(0, 0.25, 0, (0.99, 0.46, 0.56), 2903)]),
        ("M29_V04_BigErratic",    [(0, 0.42, 0, (1.32, 0.78, 0.95), 2904)]),
        ("M29_V05_GiantErratic",  [(0, 0.56, 0, (1.90, 1.04, 1.28), 2905)]),
        ("M29_V06_SplitRock",     [(-0.36, 0.28, 0.04, (0.52, 0.56, 0.62), 2906),
                                   ( 0.34, 0.24, -0.05, (0.48, 0.46, 0.54), 2916)]),
        ("M29_V07_FlatSlab",      [(0, 0.16, 0, (1.10, 0.33, 0.75), 2907)]),
        ("M29_V08_TallStone",     [(0, 0.36, 0, (0.45, 0.68, 0.42), 2908)]),
        ("M29_V09_MossyTwin",     [(-0.42, 0.28, 0.08, (0.70, 0.54, 0.60), 2909),
                                   ( 0.52, 0.18, -0.14, (0.56, 0.38, 0.48), 2919)]),
        ("M29_V10_PebbleCluster", [(-0.38, 0.14,  0.12, (0.38, 0.24, 0.30), 2910),
                                   ( 0.26, 0.16, -0.08, (0.42, 0.28, 0.34), 2920),
                                   ( 0.04, 0.10,  0.30, (0.28, 0.18, 0.24), 2930),
                                   (-0.18, 0.09, -0.26, (0.26, 0.16, 0.22), 2940)]),
    ]
    out = []
    for name, rocks in specs:
        mb = MeshBuilder()
        for cx, cy, cz, rad, seed in rocks:
            add_icosphere_rock(mb, [cx, cy, cz], rad, seed, c_rock, c_moss, c_wet, subdiv=2)
        out.append((name, mb))
    return out


# ---------------------------------------------------------------------------
# 9. M30: Weathered Silver Boreal Deadwood Snags & Fallen Log
# ---------------------------------------------------------------------------
def build_m30_snag(mode="standing"):
    mb = MeshBuilder()
    rng = random.Random(3000 + hash(mode) % 997)
    c_kelo = srgb_to_lin([0.52, 0.50, 0.47])     # sun-bleached silver kelo pine
    c_base = srgb_to_lin([0.28, 0.25, 0.22])
    c_moss = srgb_to_lin([0.25, 0.34, 0.17])

    if mode == "fallen":
        # 7.5m mossy nurse log along X with broken stubs
        pts = [[x, 0.36 + 0.08 * math.sin(x * 0.7), 0.12 * math.sin(x * 0.5)] for x in np.linspace(-3.6, 3.8, 9)]
        rads = [0.38, 0.32, 0.28, 0.25, 0.23, 0.20, 0.17, 0.13, 0.06]
        cols = [c_base] + [c_kelo * 0.86 + c_moss * 0.14] * 6 + [c_kelo] * 2
        mb.add_tube(pts, rads, cols, segs=9, cap_top=True, uv_tile=TILE_CONIFER_BARK)
        # Broken deadwood stubs sticking up from fallen log
        for bx, by_ang, blen in ((-2.1, 0.5, 1.35), (-0.4, -0.4, 1.10), (1.3, 0.65, 1.25), (2.4, -0.5, 0.85)):
            p0 = np.array([bx, 0.42, 0.0], dtype=np.float32)
            p1 = p0 + np.array([rng.uniform(-0.3, 0.4), blen * 0.85, math.sin(by_ang) * blen * 0.6], dtype=np.float32)
            mb.add_tube([p0, p1], [0.09, 0.025], [c_kelo * 0.85, c_kelo], segs=6, uv_tile=TILE_CONIFER_BARK)
        return mb

    H = 12.2 if mode == "tall" else 9.2
    n_seg = 10
    pts, rads, cols = [], [], []
    for i in range(n_seg):
        t = i / (n_seg - 1)
        y = -0.40 + t * (H + 0.40)
        sway_x = 0.26 * math.sin(t * 2.6) + 0.15 * t
        sway_z = 0.20 * math.cos(t * 2.2) - 0.12
        pts.append([sway_x, y, sway_z])
        rads.append(0.30 * (1.0 - t * 0.78) + (0.08 if i == 0 else 0.0))
        cols.append(c_base * (1.0 - min(1.0, t * 2.5)) + c_kelo * min(1.0, t * 2.5))
    mb.add_tube(pts, rads, cols, segs=9, cap_top=True, uv_tile=TILE_CONIFER_BARK)

    # Gnarled gnarled dead limbs
    n_limbs = 9 if mode == "tall" else 7
    for li in range(n_limbs):
        t = 0.34 + 0.58 * (li / max(n_limbs - 1, 1))
        idx = min(n_seg - 2, int(t * (n_seg - 1)))
        p0 = np.array(pts[idx], dtype=np.float32)
        ang = li * 2.399 + rng.uniform(-0.3, 0.3)
        blen = rng.uniform(0.95, 1.85) * (1.15 - 0.45 * t)
        p1 = p0 + np.array([math.cos(ang)*blen*0.55, blen*0.22, math.sin(ang)*blen*0.55], dtype=np.float32)
        p2 = p1 + np.array([math.cos(ang+0.35)*blen*0.48, blen*0.36, math.sin(ang+0.35)*blen*0.48], dtype=np.float32)
        mb.add_tube([p0, p1, p2], [0.068, 0.042, 0.015], [c_kelo * 0.88, c_kelo, c_kelo * 1.05],
                    segs=5, uv_tile=TILE_CONIFER_BARK)
    return mb


# ---------------------------------------------------------------------------
# 10. M21: Dense Lake Reed & Cattail Shore
# ---------------------------------------------------------------------------
def build_m21_reeds(variant="bay"):
    mb = MeshBuilder()
    rng = random.Random(2101 if variant == "bay" else 2102)
    c_stalk_b = srgb_to_lin([0.24, 0.32, 0.14])
    c_stalk_t = srgb_to_lin([0.56, 0.50, 0.30])
    c_plume   = srgb_to_lin([0.64, 0.56, 0.38])
    c_cattail = srgb_to_lin([0.24, 0.13, 0.07])
    c_leaf_b  = srgb_to_lin([0.66, 0.84, 0.48])
    c_leaf_t  = srgb_to_lin([0.95, 0.94, 0.62])

    span_x = 26.0 if variant == "bay" else 17.5
    depth_z = 9.5 if variant == "bay" else 8.5
    n_clumps = 46 if variant == "bay" else 34

    for ci in range(n_clumps):
        u = ci / max(n_clumps - 1, 1)
        x = (u - 0.5) * span_x + rng.uniform(-0.8, 0.8)
        # Organic bay/point arc
        arc = math.sin(u * math.pi) * (depth_z * 0.52) * (1.0 if variant == "bay" else -0.85)
        z = arc + rng.uniform(-2.1, 2.1)
        # 4 reed stalks per clump + 2 alpha-cutout sedge foliage tufts
        for _ in range(4):
            sx = x + rng.uniform(-0.55, 0.55)
            sz = z + rng.uniform(-0.55, 0.55)
            h = rng.uniform(1.35, 2.05)
            lean_x = rng.uniform(-0.28, 0.28)
            lean_z = rng.uniform(-0.28, 0.28)
            p0 = [sx, -0.55, sz]
            p1 = [sx + lean_x * 0.45, h * 0.55, sz + lean_z * 0.45]
            p2 = [sx + lean_x, h, sz + lean_z]
            mb.add_tube([p0, p1, p2], [0.022, 0.015, 0.008], [c_stalk_b, c_stalk_b * 1.15, c_stalk_t], segs=4)
            # 35% velvety cattail head, 65% golden feathery Phragmites plume
            if rng.random() < 0.35:
                p_c0 = [sx + lean_x * 0.82, h * 0.82, sz + lean_z * 0.82]
                p_c1 = [sx + lean_x * 0.96, h * 0.96, sz + lean_z * 0.96]
                mb.add_tube([p_c0, p_c1], [0.036, 0.034], [c_cattail, c_cattail * 1.1], segs=5)
            else:
                add_foliage_blade_card(mb, [sx + lean_x * 0.78, h * 0.78, sz + lean_z * 0.78],
                                       [lean_x + 0.1, 0, lean_z + 0.1], 0.22, 0.45, 0.18,
                                       c_plume * 0.9, c_plume * 1.1, TILE_SPRUCE_FROND, segs=2)
        # Lush intersecting sedge/reed foliage blades around clump base
        for _ in range(3):
            ang = rng.uniform(0, 2.0 * math.pi)
            add_foliage_blade_card(mb, [x, -0.15, z], [math.cos(ang), 0, math.sin(ang)],
                                   rng.uniform(0.55, 0.85), rng.uniform(1.15, 1.70), rng.uniform(0.25, 0.55),
                                   c_leaf_b, c_leaf_t, TILE_ALDER_LEAF, segs=3)
    return mb


# ---------------------------------------------------------------------------
# 11. M35: Woodland Fern & Nordic Bilberry Shrub
# ---------------------------------------------------------------------------
def build_m35_fern(variant="rosette"):
    mb = MeshBuilder()
    rng = random.Random(3500 + hash(variant) % 997)
    c_fern_b = srgb_to_lin([0.62, 0.86, 0.44])
    c_fern_t = srgb_to_lin([0.92, 1.00, 0.64])
    c_twig   = srgb_to_lin([0.28, 0.22, 0.16])
    c_berry  = srgb_to_lin([0.11, 0.14, 0.32])

    if variant == "blueberry":
        # Low woody Nordic bilberry bush with lush leaves + tiny indigo berries
        for _ in range(7):
            ang = rng.uniform(0, 2.0 * math.pi)
            r = rng.uniform(0.14, 0.26)
            h = rng.uniform(0.24, 0.38)
            p1 = [math.cos(ang)*r, h, math.sin(ang)*r]
            mb.add_tube([[0, -0.02, 0], p1], [0.016, 0.008], [c_twig, c_twig * 1.15], segs=4)
            add_foliage_blade_card(mb, [math.cos(ang)*r*0.3, h*0.35, math.sin(ang)*r*0.3],
                                   [math.cos(ang), 0, math.sin(ang)], 0.28, 0.32, 0.08,
                                   c_fern_b * 1.1, c_fern_t * 0.95, TILE_ALDER_LEAF, segs=2)
            # Tiny bilberry
            mb.add_box([p1[0]*0.85, p1[1]*0.82, p1[2]*0.85], [0.028, 0.028, 0.028], c_berry)
        return mb

    n_fronds = 12 if variant == "rosette" else 18
    for i in range(n_fronds):
        ang = 2.0 * math.pi * i / n_fronds + rng.uniform(-0.18, 0.18)
        ox = rng.uniform(-0.12, 0.12) if variant == "clump" else 0.0
        oz = rng.uniform(-0.12, 0.12) if variant == "clump" else 0.0
        add_foliage_blade_card(
            mb, [ox, 0.02, oz], [math.cos(ang), 0, math.sin(ang)],
            width=rng.uniform(0.26, 0.38),
            height=rng.uniform(0.55, 0.78),
            droop=rng.uniform(0.16, 0.28),
            color_base=c_fern_b,
            color_tip=c_fern_t * rng.uniform(0.92, 1.10),
            uv_tile=TILE_SPRUCE_FROND,
            segs=3,
        )
    return mb


# ---------------------------------------------------------------------------
# 12. M36: Finnish Nature Reserve Info Board & Trail Signposts
# ---------------------------------------------------------------------------
def build_m36_infoboard():
    mb = MeshBuilder()
    c_post = srgb_to_lin([0.38, 0.32, 0.25])
    c_roof = srgb_to_lin([0.22, 0.21, 0.20])
    c_frame = srgb_to_lin([0.26, 0.22, 0.18])
    c_header = srgb_to_lin([0.14, 0.32, 0.20])   # Finnish Metsähallitus dark reserve green
    c_paper = srgb_to_lin([0.86, 0.84, 0.78])
    c_lake = srgb_to_lin([0.22, 0.44, 0.62])
    c_marsh = srgb_to_lin([0.46, 0.56, 0.32])

    # Twin timber posts
    for sx in (-0.56, 0.56):
        mb.add_box([sx, 0.88, 0], [0.11, 2.02, 0.11], c_post, ao_bottom=0.72, uv_tile=TILE_WOOD_PLANKS)
    # Framed display case
    mb.add_box([0, 1.24, 0], [1.14, 0.84, 0.10], c_frame, uv_tile=TILE_WOOD_PLANKS)
    # Map panel + Metsähallitus green header + lake/wetland graphic blocks (front & back)
    for sz in (-0.056, 0.056):
        mb.add_box([0, 1.19, sz], [1.00, 0.62, 0.015], c_paper)
        mb.add_box([0, 1.54, sz], [1.00, 0.14, 0.018], c_header)
        mb.add_box([-0.16, 1.20, sz + (0.008 if sz > 0 else -0.008)], [0.36, 0.28, 0.008], c_lake)
        mb.add_box([0.22, 1.16, sz + (0.008 if sz > 0 else -0.008)], [0.30, 0.34, 0.008], c_marsh)
    # Overhanging mini-gable shingled rain shelter
    for side in (-1.0, 1.0):
        mb.add_box([0, 1.90, side * 0.15], [1.40, 0.06, 0.36], c_roof, rot_x=side * 0.42)
    mb.add_box([0, 1.98, 0], [1.42, 0.06, 0.08], c_roof * 0.85)
    return mb


def build_m36_arrow():
    mb = MeshBuilder()
    c_post = srgb_to_lin([0.38, 0.32, 0.25])
    c_sign = srgb_to_lin([0.76, 0.72, 0.62])
    c_text = srgb_to_lin([0.16, 0.22, 0.16])

    mb.add_box([0, 1.04, 0], [0.11, 2.12, 0.11], c_post, ao_bottom=0.72, uv_tile=TILE_WOOD_PLANKS)
    # Two directional wooden arrow boards
    mb.add_box([0.36, 1.78, 0.06], [0.84, 0.18, 0.035], c_sign, uv_tile=TILE_WOOD_PLANKS)
    mb.add_box([0.36, 1.78, 0.082], [0.58, 0.05, 0.01], c_text)
    mb.add_box([-0.34, 1.52, -0.06], [0.80, 0.18, 0.035], c_sign * 0.94, uv_tile=TILE_WOOD_PLANKS)
    mb.add_box([-0.34, 1.52, -0.082], [0.54, 0.05, 0.01], c_text)
    return mb


def build_m36_milepost():
    mb = MeshBuilder()
    c_post = srgb_to_lin([0.40, 0.34, 0.27])
    c_blaze = srgb_to_lin([0.78, 0.22, 0.16])
    c_white = srgb_to_lin([0.88, 0.87, 0.83])
    mb.add_box([0, 0.49, 0], [0.14, 0.98, 0.14], c_post, ao_bottom=0.70, uv_tile=TILE_WOOD_PLANKS)
    mb.add_box([0, 0.78, 0], [0.15, 0.12, 0.15], c_blaze)
    mb.add_box([0, 0.65, 0], [0.15, 0.09, 0.15], c_white)
    return mb


def main():
    LANES_DIR.mkdir(parents=True, exist_ok=True)
    jobs = [
        # M05 (LOD0 + LOD1 in experience/assets/models/)
        (MODELS_DIR / "粗模_M05_ObservationShedScope_LOD0.glb", [("ObservationShedScope_LOD0", build_m05(0))]),
        (MODELS_DIR / "粗模_M05_ObservationShedScope_LOD1.glb", [("ObservationShedScope_LOD1", build_m05(1))]),
        # lanes7_12 rebuilt assets
        (LANES_DIR / "粗模_M21_LakeReedShore_LOD0.glb", [
            ("M21_V1_ReedBay", build_m21_reeds("bay")),
            ("M21_V2_ReedPoint", build_m21_reeds("point")),
        ]),
        (LANES_DIR / "粗模_M23_BoardwalkBridge_LOD0.glb", [
            ("M23_V1_CausewayBridge", build_m23_causeway()),
            ("M23_V2_ViewingPier", build_m23_pier()),
        ]),
        (LANES_DIR / "粗模_M24_WhiteRowboat_LOD0.glb", [
            ("M24_V1_Moored", build_m24_boat(False)),
            ("M24_V2_Beached", build_m24_boat(True)),
        ]),
        (LANES_DIR / "粗模_M25_RedSauna_LOD0.glb", [
            ("M25_V1_ClassicPorch", build_m25_sauna()),
            ("M25_V2_WeatheredShed", build_m25_shed()),
        ]),
        (LANES_DIR / "粗模_M26_PastureFence_LOD0.glb", [
            ("M26_V1_RailFence", build_m26_fence("rail")),
            ("M26_V2_BrokenLeaning", build_m26_fence("broken")),
            ("M26_V3_WireFence", build_m26_fence("wire")),
        ]),
        (LANES_DIR / "粗模_M27_RoundHayBale_LOD0.glb", [
            ("M27_V1_WhiteWrapped", build_m27_bale("white")),
            ("M27_V2_GreenWrapped", build_m27_bale("green")),
            ("M27_V3_OpenHay", build_m27_bale("open")),
        ]),
        (LANES_DIR / "粗模_M28_RedTractor_LOD0.glb", [
            ("M28_V1_VintageRed", build_m28_tractor(False)),
            ("M28_V2_CabTractor", build_m28_tractor(True)),
        ]),
        (LANES_DIR / "粗模_M29_GlacialBoulders_LOD0.glb", build_m29_variants()),
        (LANES_DIR / "粗模_M30_DeadSnag_LOD0.glb", [
            ("M30_V1_StandingSnag", build_m30_snag("standing")),
            ("M30_V2_TallBrokenSnag", build_m30_snag("tall")),
            ("M30_V3_FallenLog", build_m30_snag("fallen")),
        ]),
        (LANES_DIR / "粗模_M35_FernShrub_LOD0.glb", [
            ("M35_V1_FernRosette", build_m35_fern("rosette")),
            ("M35_V2_FernClump", build_m35_fern("clump")),
            ("M35_V3_BlueberryShrub", build_m35_fern("blueberry")),
        ]),
        (LANES_DIR / "粗模_M36_InfoBoardSign_LOD0.glb", [
            ("M36_V1_DoublePostInfoBoard", build_m36_infoboard()),
            ("M36_V2_ArrowSignpost", build_m36_arrow()),
            ("M36_V3_MilePost", build_m36_milepost()),
        ]),
    ]

    total_kb = 0.0
    for out_path, variants in jobs:
        write_glb(out_path, variants)
        sz = out_path.stat().st_size / 1024.0
        total_kb += sz
        print(f"Wrote {out_path} ({sz:.1f} KB, {len(variants)} variants)")
    print(f"=== Total Batch 2 GLB size: {total_kb/1024.0:.2f} MB ===")


if __name__ == "__main__":
    main()
