#!/usr/bin/env python3
"""
V17-Nature Batch 3 (Botanical Polish): Ecologically grounded Finnish Ostrobothnia / Liminka Bay wetland flora & rural assets:
  - M22 MarshPools: smooth organic wet-peat bog pools + mossy rims + curved sedge tussocks + fluffy Arctic cotton-grass plumes
  - M34 WildflowerPatch (.glb.b64): zero-cube sculpted botanical flowers — conical lupine racemes, radial 6-petal oxeye daisies &
        Ostrobothnia meadowsweet umbels, cupped 5-petal golden marsh marigolds, and mixed coastal-meadow mosaic
  - M37 PowerPoleLine: Nordic weathered creosote-pine poles, steel cross-arms, porcelain insulators, catenary wires
"""
import base64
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
    TILE_ALDER_LEAF,
    TILE_SPRUCE_FROND,
    TILE_CONIFER_BARK,
)
from upgrade_scene_batch2 import add_cyl, add_foliage_blade_card

LANES_DIR = Path("experience/assets/models/lanes7_12")


def add_petal_cup(mb: MeshBuilder, center, n_petals, radius, cup_h, col_inner, col_outer, yaw0=0.0):
    """Organic radial multi-petal flower blossom (zero cubes!)."""
    cx, cy, cz = center
    c0 = np.array([cx, cy, cz], dtype=np.float32)
    for i in range(n_petals):
        a = yaw0 + 2.0 * math.pi * i / n_petals
        a_l = a - math.pi / n_petals * 0.72
        a_r = a + math.pi / n_petals * 0.72
        p_l = np.array([cx + math.cos(a_l) * radius * 0.62, cy + cup_h * 0.55, cz + math.sin(a_l) * radius * 0.62], dtype=np.float32)
        p_t = np.array([cx + math.cos(a) * radius, cy + cup_h, cz + math.sin(a) * radius], dtype=np.float32)
        p_r = np.array([cx + math.cos(a_r) * radius * 0.62, cy + cup_h * 0.55, cz + math.sin(a_r) * radius * 0.62], dtype=np.float32)
        mb.add_quad(c0, p_l, p_t, p_r, col_inner, col_outer, col_outer * 1.05, col_outer, double_sided=True)


def add_fluffy_tuft(mb: MeshBuilder, center, radius, col):
    """Soft crossed-diamond silky tuft for Arctic cotton-grass (Eriophorum) & meadowsweet florets."""
    cx, cy, cz = center
    for k in range(3):
        a = k * math.pi / 3.0
        dx, dz = math.cos(a) * radius, math.sin(a) * radius
        p0 = [cx - dx, cy, cz - dz]
        p1 = [cx, cy - radius * 0.65, cz]
        p2 = [cx + dx, cy, cz + dz]
        p3 = [cx, cy + radius * 1.05, cz]
        mb.add_quad(p0, p1, p2, p3, col * 0.90, col * 0.85, col * 0.95, col * 1.05, double_sided=True)


# ---------------------------------------------------------------------------
# 1. M22: Ostrobothnia Peat Marsh Pools & Tussock Sedge Margins
# ---------------------------------------------------------------------------
def add_organic_pool(mb: MeshBuilder, cx, cz, rx, rz, seed):
    rng = random.Random(seed)
    c_water_mid = srgb_to_lin([0.10, 0.16, 0.22])   # sky-reflecting dark bog water
    c_water_edge = srgb_to_lin([0.14, 0.14, 0.11])  # shallow tannin-stained peat edge
    c_mud_wet = srgb_to_lin([0.14, 0.12, 0.09])     # wet organic peat mud (NO stone masonry!)
    c_moss_rim = srgb_to_lin([0.21, 0.25, 0.13])    # mossy Sphagnum outer slope
    c_sedge_b = srgb_to_lin([0.62, 0.80, 0.42])
    c_sedge_t = srgb_to_lin([0.92, 0.94, 0.56])
    c_cotton  = srgb_to_lin([0.95, 0.94, 0.90])     # white Arctic cotton-grass plume

    segs = 24
    ph1, ph2 = rng.uniform(0, 6.28), rng.uniform(0, 6.28)
    ring_in, ring_mid, ring_out = [], [], []
    for i in range(segs):
        a = 2.0 * math.pi * i / segs
        wob = 1.0 + 0.19 * math.sin(a * 2.0 + ph1) + 0.12 * math.cos(a * 3.0 + ph2) + 0.05 * math.sin(a * 5.0)
        ux, uz = math.cos(a) * rx * wob, math.sin(a) * rz * wob
        ring_in.append(np.array([cx + ux * 0.86, 0.042, cz + uz * 0.86], dtype=np.float32))
        ring_mid.append(np.array([cx + ux * 1.04, 0.068 + rng.uniform(-0.01, 0.018), cz + uz * 1.04], dtype=np.float32))
        ring_out.append(np.array([cx + ux * 1.38, -0.15, cz + uz * 1.38], dtype=np.float32))

    # Reflective water fan
    buf = mb.opaque
    ci = len(buf.pos)
    buf.pos.append(np.array([cx, 0.046, cz], dtype=np.float32))
    buf.nrm.append(np.array([0.0, 1.0, 0.0], dtype=np.float32))
    buf.col.append(c_water_mid)
    buf.uv.append([-1.0, -1.0])
    r0_idx = []
    for p in ring_in:
        r0_idx.append(len(buf.pos))
        buf.pos.append(p)
        buf.nrm.append(np.array([0.0, 1.0, 0.0], dtype=np.float32))
        buf.col.append(c_water_edge)
        buf.uv.append([-1.0, -1.0])
    for i in range(segs):
        buf.idx.extend([ci, r0_idx[(i + 1) % segs], r0_idx[i]])

    # Smooth organic peat-to-moss bank (no masonry tile!)
    for i in range(segs):
        ni = (i + 1) % segs
        v1 = rng.uniform(0.90, 1.10)
        mb.add_quad(ring_in[i], ring_in[ni], ring_mid[ni], ring_mid[i],
                    c_mud_wet, c_mud_wet, c_moss_rim * v1, c_moss_rim * v1, uv_tile=None)
        mb.add_quad(ring_mid[i], ring_mid[ni], ring_out[ni], ring_out[i],
                    c_moss_rim * v1, c_moss_rim * v1, c_mud_wet * 0.88, c_mud_wet * 0.88, uv_tile=None)

    # Tussock sedge & silky cotton-grass clumps along damp pool rim
    n_tuss = max(8, int((rx + rz) * 2.4))
    for i in range(n_tuss):
        idx = int((i + rng.uniform(0.0, 0.7)) * segs / n_tuss) % segs
        pt = ring_mid[idx]
        for _ in range(3):
            ang = rng.uniform(0, 2.0 * math.pi)
            add_foliage_blade_card(
                mb, [pt[0] + rng.uniform(-0.18, 0.18), 0.03, pt[2] + rng.uniform(-0.18, 0.18)],
                [math.cos(ang), 0, math.sin(ang)],
                width=rng.uniform(0.24, 0.36), height=rng.uniform(0.42, 0.68), droop=0.16,
                color_base=c_sedge_b, color_tip=c_sedge_t, uv_tile=TILE_ALDER_LEAF, segs=2,
            )
        if rng.random() < 0.45:
            sx = pt[0] + rng.uniform(-0.22, 0.22)
            sz = pt[2] + rng.uniform(-0.22, 0.22)
            h = rng.uniform(0.36, 0.56)
            mb.add_tube([[sx, 0.02, sz], [sx + 0.05, h, sz + 0.04]], [0.007, 0.004], [c_sedge_b, c_sedge_t], segs=4)
            add_fluffy_tuft(mb, [sx + 0.055, h + 0.015, sz + 0.045], 0.045, c_cotton)


def build_m22_pools(variant="three"):
    mb = MeshBuilder()
    if variant == "three":
        specs = [(-4.2, -0.6, 2.6, 1.9, 2201), (0.6, 0.9, 2.9, 2.1, 2202), (4.5, -0.8, 2.3, 1.7, 2203)]
    elif variant == "fen":
        specs = [(-6.8, -0.8, 2.7, 2.0, 2211), (-2.1, 1.1, 2.8, 1.8, 2212),
                 (2.5, -0.9, 2.6, 2.1, 2213), (6.9, 0.7, 2.4, 1.7, 2214)]
    else:
        specs = [(-1.8, -0.7, 2.0, 1.6, 2221), (1.7, 0.8, 2.1, 1.7, 2222), (0.1, -1.6, 1.4, 1.2, 2223)]
    for cx, cz, rx, rz, seed in specs:
        add_organic_pool(mb, cx, cz, rx, rz, seed)
    return mb


# ---------------------------------------------------------------------------
# 2. M34: Sculpted Botanical Nordic Coastal-Meadow Wildflowers (Zero Cubes!)
# ---------------------------------------------------------------------------
def build_m34_patch(variant="lupine"):
    mb = MeshBuilder()
    rng = random.Random(3400 + hash(variant) % 997)
    c_stem = srgb_to_lin([0.24, 0.40, 0.16])
    c_leaf_b = srgb_to_lin([0.62, 0.86, 0.44])
    c_leaf_t = srgb_to_lin([0.90, 0.98, 0.62])

    c_lup_lo = srgb_to_lin([0.34, 0.18, 0.62])      # Nordic lupine violet-purple
    c_lup_hi = srgb_to_lin([0.66, 0.50, 0.88])
    c_white  = srgb_to_lin([0.95, 0.94, 0.88])      # Oxeye daisy / Ostrobothnia meadowsweet
    c_gold   = srgb_to_lin([0.96, 0.76, 0.12])      # Marsh marigold (Caltha palustris) / daisy center
    c_gold_d = srgb_to_lin([0.82, 0.54, 0.06])

    for i in range(6):
        ang = 2.0 * math.pi * i / 6.0 + rng.uniform(-0.25, 0.25)
        add_foliage_blade_card(
            mb, [rng.uniform(-0.08, 0.08), 0.01, rng.uniform(-0.08, 0.08)],
            [math.cos(ang), 0, math.sin(ang)],
            width=0.18, height=0.28, droop=0.07,
            color_base=c_leaf_b, color_tip=c_leaf_t, uv_tile=TILE_ALDER_LEAF, segs=2,
        )

    def add_lupine_spire(ox, oz, h):
        lx, lz = rng.uniform(-0.04, 0.04), rng.uniform(-0.04, 0.04)
        mb.add_tube([[ox, 0.0, oz], [ox + lx * 0.5, h * 0.5, oz + lz * 0.5], [ox + lx, h, oz + lz]],
                    [0.011, 0.008, 0.004], [c_stem, c_stem * 1.1, c_stem * 1.15], segs=4)
        # Tapered conical lupine raceme made of radial petal whorls
        for k in range(6):
            t = 0.44 + 0.095 * k
            rad = 0.062 * (1.0 - 0.13 * k)
            px, py, pz = ox + lx * t, h * t, oz + lz * t
            col = c_lup_lo * (1.0 - k / 6.0) + c_lup_hi * (k / 6.0)
            add_petal_cup(mb, [px, py, pz], 5, rad, 0.022, col * 0.82, col, yaw0=k * 0.65)

    def add_daisy_meadowsweet(ox, oz, h):
        lx, lz = rng.uniform(-0.06, 0.06), rng.uniform(-0.06, 0.06)
        mb.add_tube([[ox, 0.0, oz], [ox + lx, h, oz + lz]], [0.008, 0.005], [c_stem, c_stem * 1.1], segs=4)
        if rng.random() < 0.55:
            # 6-petal Nordic oxeye daisy with golden center
            add_petal_cup(mb, [ox + lx, h, oz + lz], 6, 0.068, 0.010, c_gold, c_white, yaw0=rng.uniform(0, 3.14))
        else:
            # Feathery creamy Ostrobothnia meadowsweet umbel (Filipendula ulmaria)
            for _ in range(3):
                dx, dy, dz = rng.uniform(-0.04, 0.04), rng.uniform(-0.01, 0.03), rng.uniform(-0.04, 0.04)
                add_fluffy_tuft(mb, [ox + lx + dx, h + dy, oz + lz + dz], 0.046, c_white)

    def add_marigold_bloom(ox, oz, h):
        lx, lz = rng.uniform(-0.06, 0.06), rng.uniform(-0.06, 0.06)
        mb.add_tube([[ox, 0.0, oz], [ox + lx, h, oz + lz]], [0.008, 0.005], [c_stem, c_stem * 1.15], segs=4)
        # 5-petal cupped golden marsh marigold (Caltha palustris)
        add_petal_cup(mb, [ox + lx, h, oz + lz], 5, 0.056, 0.022, c_gold_d, c_gold, yaw0=rng.uniform(0, 3.14))

    if variant == "lupine":
        for _ in range(7):
            add_lupine_spire(rng.uniform(-0.22, 0.22), rng.uniform(-0.22, 0.22), rng.uniform(0.46, 0.72))
    elif variant == "daisy":
        for _ in range(10):
            add_daisy_meadowsweet(rng.uniform(-0.20, 0.20), rng.uniform(-0.20, 0.20), rng.uniform(0.28, 0.46))
    elif variant == "buttercup":
        for _ in range(11):
            add_marigold_bloom(rng.uniform(-0.19, 0.19), rng.uniform(-0.19, 0.19), rng.uniform(0.18, 0.32))
    else:
        for _ in range(3):
            add_lupine_spire(rng.uniform(-0.24, 0.24), rng.uniform(-0.20, 0.20), rng.uniform(0.44, 0.60))
        for _ in range(5):
            add_daisy_meadowsweet(rng.uniform(-0.24, 0.24), rng.uniform(-0.20, 0.20), rng.uniform(0.28, 0.44))
        for _ in range(5):
            add_marigold_bloom(rng.uniform(-0.24, 0.24), rng.uniform(-0.20, 0.20), rng.uniform(0.18, 0.30))
    return mb


# ---------------------------------------------------------------------------
# 3. M37: Finnish Rural Creosote-Pine Power Pole & Catenary Wire Span
# ---------------------------------------------------------------------------
def add_one_pole(mb: MeshBuilder, px):
    c_pole = srgb_to_lin([0.27, 0.22, 0.18])
    c_steel = srgb_to_lin([0.44, 0.46, 0.48])
    c_ceram = srgb_to_lin([0.88, 0.87, 0.84])
    mb.add_tube([[px, -0.80, 0], [px, 4.0, 0], [px, 8.95, 0]],
                [0.145, 0.120, 0.095], [c_pole * 0.72, c_pole, c_pole * 1.06], segs=9, uv_tile=TILE_CONIFER_BARK)
    mb.add_box([px, 8.35, 0.0], [1.72, 0.09, 0.09], c_steel)
    mb.add_beam([px, 7.65, 0.0], [px - 0.56, 8.32, 0.0], 0.036, 0.036, c_steel * 0.85)
    mb.add_beam([px, 7.65, 0.0], [px + 0.56, 8.32, 0.0], 0.036, 0.036, c_steel * 0.85)
    for dx in (-0.74, 0.0, 0.74):
        add_cyl(mb, [px + dx, 8.39, 0.0], [px + dx, 8.56, 0.0], 0.048, 0.036, c_ceram, segs=8)


def build_m37_pole(with_span=False):
    mb = MeshBuilder()
    c_wire = srgb_to_lin([0.11, 0.11, 0.12])
    if not with_span:
        add_one_pole(mb, 0.0)
        return mb
    span = 15.0
    add_one_pole(mb, -span * 0.5)
    add_one_pole(mb, span * 0.5)
    for dz_wire in (-0.74, 0.0, 0.74):
        pts = []
        for i in range(11):
            t = i / 10.0
            x = -span * 0.5 + t * span
            sag = 4.0 * t * (1.0 - t) * 0.62
            pts.append([x, 8.55 - sag, dz_wire * 0.12])
        mb.add_tube(pts, [0.012] * len(pts), [c_wire] * len(pts), segs=4, cap_top=False)
    return mb


def main():
    LANES_DIR.mkdir(parents=True, exist_ok=True)
    p22 = LANES_DIR / "粗模_M22_MarshPools_LOD0.glb"
    write_glb(p22, [
        ("M22_V1_ThreePools", build_m22_pools("three")),
        ("M22_V2_FenChain", build_m22_pools("fen")),
        ("M22_V3_PoolCluster", build_m22_pools("cluster")),
    ])

    p34_tmp = Path("/working_dir/c_bd2beb7fc227865c/artifacts/file_generation/ttl=63d/intermediate/M34_tmp.glb")
    p34_tmp.parent.mkdir(parents=True, exist_ok=True)
    write_glb(p34_tmp, [
        ("M34_V1_LupinePurple", build_m34_patch("lupine")),
        ("M34_V2_DaisyWhite", build_m34_patch("daisy")),
        ("M34_V3_ButtercupYellow", build_m34_patch("buttercup")),
        ("M34_V4_MixedPatch", build_m34_patch("mixed")),
    ])
    p34 = LANES_DIR / "Field_M34_WildflowerPatch_LOD0.glb.b64"
    p34.write_text(base64.b64encode(p34_tmp.read_bytes()).decode("ascii"))
    print(f"Wrote {p34} ({p34.stat().st_size/1024:.1f} KB base64)")

    p37 = LANES_DIR / "粗模_M37_PowerPoleLine_LOD0.glb"
    write_glb(p37, [
        ("M37_V1_SinglePole", build_m37_pole(False)),
        ("M37_V2_PoleSpan", build_m37_pole(True)),
    ])


if __name__ == "__main__":
    main()
