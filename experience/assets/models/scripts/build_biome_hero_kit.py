#!/usr/bin/env python3
"""
V18 — Cross-Biome Modular Hero Kit (`biome_hero_kit_LOD0.glb`)
8 ecologically authentic PBR hero anchors spanning 4 non-Finland flyway biomes
(02 Arctic Tundra, 03 Adriatic Karst Coast, 04 Levant Rift Valley, 05 Egypt Nile/Desert),
reusing the existing shared 4x2 PBR atlas (`scene_pbr_atlas_albedo.png` / `_detail.png`).
"""
import math
import random
import sys
from pathlib import Path
import numpy as np

SCRIPT_DIR = Path(__file__).resolve().parent
MODELS_DIR = SCRIPT_DIR.parent
sys.path.insert(0, str(SCRIPT_DIR))

from upgrade_scene_batch1 import (
    MeshBuilder,
    write_glb,
    srgb_to_lin,
    TILE_BIRCH_LEAF,
    TILE_PINE_NEEDLE,
    TILE_SPRUCE_FROND,
    TILE_ALDER_LEAF,
    TILE_WOOD_PLANKS,
    TILE_BIRCH_BARK,
    TILE_CONIFER_BARK,
    TILE_GRANITE,
)
from upgrade_scene_batch2 import add_icosphere_rock, add_foliage_blade_card


def lin(r, g, b):
    return np.array(srgb_to_lin((r, g, b)), dtype=np.float32)


def add_organic_mound(mb, cx, cz, rx, rz, height, col_edge, col_top, uv_tile, segs=18, rings=4, seed=1):
    rng = random.Random(seed)
    verts = []
    for r_i in range(rings + 1):
        t = r_i / rings
        ring_v = []
        for s_i in range(segs):
            ang = math.tau * s_i / segs
            wob = 1.0 + 0.14 * math.sin(ang * 3.0 + seed) + 0.08 * math.cos(ang * 5.0 - seed * 1.7)
            rr = t * wob
            x = cx + math.cos(ang) * rx * rr
            z = cz + math.sin(ang) * rz * rr
            y = height * (math.cos(t * math.pi * 0.5) ** 1.35) * (0.92 + 0.16 * rng.random())
            if r_i == rings:
                y = -0.02
            c = col_top * (1.0 - t) + col_edge * t
            ring_v.append((np.array([x, y, z], dtype=np.float32), c))
        verts.append(ring_v)
    for r_i in range(rings):
        for s_i in range(segs):
            sn = (s_i + 1) % segs
            p00, c00 = verts[r_i][s_i]
            p01, c01 = verts[r_i][sn]
            p10, c10 = verts[r_i + 1][s_i]
            p11, c11 = verts[r_i + 1][sn]
            mb.add_quad(p00, p01, p11, p10, c00, c01, c11, c10, uv_tile=uv_tile)


def build_b01_tundra_dwarf_birch():
    """02 Arctic Tundra: frost-heave hummock + pale Cladonia lichen + prostrate dwarf birch."""
    mb = MeshBuilder()
    rng = random.Random(101)
    add_organic_mound(
        mb, 0.0, 0.0, 1.55, 1.35, 0.34,
        lin(0.26, 0.23, 0.15), lin(0.40, 0.36, 0.24),
        uv_tile=TILE_GRANITE, segs=18, rings=4, seed=11,
    )
    # Pale reindeer lichen cushions (Cladonia)
    for i in range(5):
        ang = i * 1.25 + 0.3
        r = 0.42 + 0.45 * rng.random()
        add_organic_mound(
            mb, math.cos(ang) * r, math.sin(ang) * r,
            0.34 + 0.14 * rng.random(), 0.28 + 0.12 * rng.random(), 0.24,
            lin(0.64, 0.68, 0.58), lin(0.82, 0.84, 0.76),
            uv_tile=TILE_BIRCH_BARK, segs=12, rings=3, seed=20 + i,
        )
    # Prostrate gnarled dwarf birch (Betula nana) branches + russet/amber Arctic foliage tufts
    c_bark = lin(0.30, 0.24, 0.19)
    crown_c = np.array([0.0, 0.45, 0.0], dtype=np.float32)
    for i in range(9):
        ang = (i / 9.0) * math.tau + rng.uniform(-0.22, 0.22)
        length = rng.uniform(0.85, 1.45)
        pts = [
            np.array([0.0, 0.24, 0.0]),
            np.array([math.cos(ang) * length * 0.42, 0.38 + rng.uniform(0.0, 0.18), math.sin(ang) * length * 0.42]),
            np.array([math.cos(ang + 0.18) * length * 0.78, 0.46 + rng.uniform(0.0, 0.24), math.sin(ang + 0.18) * length * 0.78]),
            np.array([math.cos(ang + 0.10) * length, 0.55 + rng.uniform(0.0, 0.22), math.sin(ang + 0.10) * length]),
        ]
        mb.add_tube(pts, [0.032, 0.022, 0.014, 0.006], [c_bark * 0.8, c_bark, c_bark * 1.05, c_bark], segs=6, uv_tile=TILE_CONIFER_BARK)
        mb.add_foliage_tuft(
            pts[2], (0.42, 0.26, 0.42), crown_c,
            lin(0.42, 0.25, 0.12), lin(0.58, 0.36, 0.16), lin(0.72, 0.46, 0.20),
            rng, n_cards=4, uv_tile=TILE_ALDER_LEAF,
        )
        mb.add_foliage_tuft(
            pts[3], (0.36, 0.22, 0.36), crown_c,
            lin(0.45, 0.28, 0.13), lin(0.62, 0.40, 0.18), lin(0.76, 0.52, 0.22),
            rng, n_cards=3, uv_tile=TILE_ALDER_LEAF,
        )
    return mb


def build_b02_tundra_permafrost_pool():
    """02 Arctic Tundra: polygonal ice-wedge rim + icy steel-blue meltwater tarn + Arctic sedge."""
    mb = MeshBuilder()
    rng = random.Random(202)
    segs = 20
    c_rim_in = lin(0.22, 0.20, 0.14)
    c_rim_top = lin(0.38, 0.35, 0.25)
    c_rim_out = lin(0.30, 0.28, 0.21)
    rx, rz = 2.65, 2.25
    ring_in, ring_top, ring_out = [], [], []
    for i in range(segs):
        ang = math.tau * i / segs
        poly = 1.0 + 0.10 * math.cos(6.0 * ang + 0.4) + 0.06 * math.sin(3.0 * ang)
        ring_in.append(np.array([math.cos(ang) * rx * 0.70 * poly, 0.02, math.sin(ang) * rz * 0.70 * poly], dtype=np.float32))
        ring_top.append(np.array([math.cos(ang) * rx * 0.92 * poly, 0.20 + 0.06 * math.sin(ang * 4.0), math.sin(ang) * rz * 0.92 * poly], dtype=np.float32))
        ring_out.append(np.array([math.cos(ang) * rx * 1.18 * poly, -0.02, math.sin(ang) * rz * 1.18 * poly], dtype=np.float32))
    for i in range(segs):
        ni = (i + 1) % segs
        mb.add_quad(ring_in[i], ring_in[ni], ring_top[ni], ring_top[i], c_rim_in, c_rim_in, c_rim_top, c_rim_top, uv_tile=TILE_GRANITE)
        mb.add_quad(ring_top[i], ring_top[ni], ring_out[ni], ring_out[i], c_rim_top, c_rim_top, c_rim_out, c_rim_out, uv_tile=TILE_GRANITE)
    # Icy steel-blue meltwater mirror disk
    c_wc = lin(0.16, 0.26, 0.34)
    c_we = lin(0.25, 0.34, 0.40)
    center = np.array([0.0, 0.06, 0.0], dtype=np.float32)
    for i in range(segs):
        ni = (i + 1) % segs
        p1 = ring_in[i].copy(); p1[1] = 0.06
        p2 = ring_in[ni].copy(); p2[1] = 0.06
        mb.add_quad(center, p2, p1, center, c_wc, c_we, c_we, c_wc, uv_tile=None)
    # Perimeter Carex aquatilis sedge blades
    for i in range(28):
        ang = rng.uniform(0.0, math.tau)
        poly = 1.0 + 0.10 * math.cos(6.0 * ang + 0.4) + 0.06 * math.sin(3.0 * ang)
        rr = rng.uniform(0.76, 0.96) * poly
        orig = np.array([math.cos(ang) * rx * rr, 0.12, math.sin(ang) * rz * rr], dtype=np.float32)
        fwd = np.array([math.cos(ang + rng.uniform(-0.8, 0.8)), 0.0, math.sin(ang + rng.uniform(-0.8, 0.8))], dtype=np.float32)
        add_foliage_blade_card(
            mb, orig, fwd, width=0.06, height=rng.uniform(0.32, 0.56), droop=0.14,
            color_base=lin(0.24, 0.28, 0.17), color_tip=lin(0.50, 0.46, 0.26), uv_tile=TILE_ALDER_LEAF,
        )
    return mb


def build_b03_adriatic_cypress():
    """03 Adriatic Coast: tall slender flame-shaped Mediterranean cypress (Cupressus sempervirens)."""
    mb = MeshBuilder()
    rng = random.Random(303)
    h = 9.4
    pts = [
        np.array([0.0, 0.0, 0.0]),
        np.array([0.04, h * 0.35, -0.02]),
        np.array([0.07, h * 0.70, 0.03]),
        np.array([0.04, h * 0.96, 0.01]),
    ]
    c_tr = lin(0.36, 0.29, 0.24)
    mb.add_tube(pts, [0.22, 0.16, 0.10, 0.03], [c_tr * 0.8, c_tr, c_tr, c_tr], segs=8, uv_tile=TILE_CONIFER_BARK)
    crown_c = np.array([0.04, h * 0.52, 0.0], dtype=np.float32)
    tiers = 14
    for ti in range(tiers):
        frac = ti / (tiers - 1)
        y = 1.35 + frac * (h - 1.15)
        env = (math.sin(frac * math.pi) ** 0.65) * (1.0 - 0.32 * frac)
        rad = 0.26 + 0.78 * env
        mb.add_foliage_tuft(
            np.array([0.04 * frac, y, 0.0], dtype=np.float32),
            (rad, 0.62 * (1.0 - 0.25 * frac), rad),
            crown_c,
            lin(0.11, 0.20, 0.11), lin(0.18, 0.30, 0.16), lin(0.26, 0.40, 0.22),
            rng, n_cards=6 if rad > 0.5 else 4, uv_tile=TILE_SPRUCE_FROND,
        )
    return mb


def build_b04_adriatic_olive_terrace():
    """03 Adriatic Coast: gnarled silver-green olive tree + stacked pale Dalmatian limestone dry-stone wall."""
    mb = MeshBuilder()
    rng = random.Random(404)
    # Pale karst limestone dry-stone terrace wall (irregular sculpted boulders/slabs)
    c_stone = lin(0.80, 0.77, 0.70)
    for row in range(3):
        y0 = row * 0.30 + 0.15
        for col_i in range(6):
            x0 = -2.0 + col_i * 0.78 + (0.20 if row % 2 else 0.0)
            z_off = 0.18 * math.sin(x0 * 0.65)
            tone = c_stone * rng.uniform(0.88, 1.08)
            mb.add_box(
                (x0, y0, z_off),
                (0.72 + rng.uniform(-0.07, 0.05), 0.29, 0.48 + rng.uniform(-0.05, 0.05)),
                tone, ao_bottom=0.80, ao_top=1.02, rot_y=rng.uniform(-0.06, 0.06), uv_tile=TILE_GRANITE,
            )
    # Gnarled twisted olive trunk behind terrace wall
    c_bark = lin(0.45, 0.42, 0.36)
    trunk_pts = [
        np.array([0.2, 0.0, -0.82]),
        np.array([0.05, 0.85, -0.74]),
        np.array([0.28, 1.65, -0.88]),
        np.array([0.15, 2.35, -0.76]),
    ]
    mb.add_tube(trunk_pts, [0.34, 0.26, 0.22, 0.14], [c_bark * 0.82, c_bark, c_bark, c_bark * 1.05], segs=8, uv_tile=TILE_CONIFER_BARK)
    crown_base = trunk_pts[-1]
    crown_c = crown_base + np.array([0.0, 1.15, 0.0], dtype=np.float32)
    for bi in range(5):
        ang = (bi / 5.0) * math.tau + 0.35
        reach = rng.uniform(1.4, 2.05)
        b_pts = [
            crown_base,
            crown_base + np.array([math.cos(ang) * reach * 0.55, 0.62, math.sin(ang) * reach * 0.55]),
            crown_base + np.array([math.cos(ang) * reach, 1.12 + rng.uniform(-0.15, 0.25), math.sin(ang) * reach]),
        ]
        mb.add_tube(b_pts, [0.12, 0.07, 0.03], [c_bark, c_bark, c_bark * 1.08], segs=6, uv_tile=TILE_CONIFER_BARK)
        mb.add_foliage_tuft(
            b_pts[-1], (1.25, 0.78, 1.25), crown_c,
            lin(0.32, 0.38, 0.27), lin(0.46, 0.52, 0.38), lin(0.62, 0.67, 0.52),
            rng, n_cards=7, uv_tile=TILE_BIRCH_LEAF,
        )
    return mb


def build_b05_adriatic_stone_villa():
    """03 Adriatic Coast: Dalmatian whitewashed karst limestone coastal house with terracotta tile roof."""
    mb = MeshBuilder()
    c_wall = lin(0.86, 0.83, 0.76)
    c_plinth = lin(0.64, 0.62, 0.56)
    c_roof = lin(0.70, 0.30, 0.17)
    c_shutter = lin(0.22, 0.40, 0.38)
    c_glass = lin(0.11, 0.15, 0.19)
    c_door = lin(0.38, 0.25, 0.16)
    # Plinth + main stone walls
    mb.add_box((0.0, 0.22, 0.0), (7.45, 0.65, 5.05), c_plinth, uv_tile=TILE_GRANITE)
    mb.add_box((0.0, 2.35, 0.0), (7.20, 3.90, 4.80), c_wall, uv_tile=TILE_GRANITE)
    # Gable triangles
    eave_y, ridge_y = 4.25, 6.15
    for sx in (-3.6, 3.6):
        pa = np.array([sx, eave_y, -2.4], dtype=np.float32)
        pb = np.array([sx, eave_y, 2.4], dtype=np.float32)
        pc = np.array([sx, ridge_y, 0.0], dtype=np.float32)
        if sx > 0:
            mb.add_quad(pb, pa, pc, pc, c_wall, c_wall, c_wall * 1.05, c_wall * 1.05, uv_tile=TILE_GRANITE)
        else:
            mb.add_quad(pa, pb, pc, pc, c_wall, c_wall, c_wall * 1.05, c_wall * 1.05, uv_tile=TILE_GRANITE)
    # Terracotta pitched roof slopes + ridge tiles
    ov_x, ov_z = 3.96, 2.78
    mb.add_quad(
        np.array([-ov_x, eave_y - 0.12, ov_z]), np.array([ov_x, eave_y - 0.12, ov_z]),
        np.array([ov_x, ridge_y + 0.08, 0.0]), np.array([-ov_x, ridge_y + 0.08, 0.0]),
        c_roof * 0.90, c_roof * 0.90, c_roof * 1.08, c_roof * 1.08, double_sided=True, uv_tile=TILE_WOOD_PLANKS,
    )
    mb.add_quad(
        np.array([ov_x, eave_y - 0.12, -ov_z]), np.array([-ov_x, eave_y - 0.12, -ov_z]),
        np.array([-ov_x, ridge_y + 0.08, 0.0]), np.array([ov_x, ridge_y + 0.08, 0.0]),
        c_roof * 0.90, c_roof * 0.90, c_roof * 1.08, c_roof * 1.08, double_sided=True, uv_tile=TILE_WOOD_PLANKS,
    )
    mb.add_box((0.0, ridge_y + 0.10, 0.0), (ov_x * 2.0, 0.18, 0.26), c_roof * 1.05, uv_tile=TILE_WOOD_PLANKS)
    # Windows + coastal teal shutters
    for sz in (2.43, -2.43):
        for wx in (-2.05, 0.0, 2.05):
            mb.add_box((wx, 3.10, sz), (0.82, 1.05, 0.10), c_glass, uv_tile=TILE_WOOD_PLANKS)
            mb.add_box((wx - 0.56, 3.10, sz), (0.28, 1.05, 0.12), c_shutter, uv_tile=TILE_WOOD_PLANKS)
            mb.add_box((wx + 0.56, 3.10, sz), (0.28, 1.05, 0.12), c_shutter, uv_tile=TILE_WOOD_PLANKS)
    # Door + stone chimney
    mb.add_box((0.0, 1.45, 2.45), (1.08, 1.85, 0.14), c_door, uv_tile=TILE_WOOD_PLANKS)
    mb.add_box((2.1, 6.0, 0.0), (0.65, 1.75, 0.65), c_wall * 0.92, uv_tile=TILE_GRANITE)
    return mb


def build_b06_levant_acacia_wadi():
    """04 Levant Rift Valley: flat-topped umbrella acacia + layered ochre wadi limestone rock shelf."""
    mb = MeshBuilder()
    rng = random.Random(606)
    add_organic_mound(
        mb, 0.35, -0.25, 2.15, 1.75, 0.52,
        lin(0.58, 0.45, 0.29), lin(0.74, 0.60, 0.40),
        uv_tile=TILE_GRANITE, segs=16, rings=3, seed=61,
    )
    c_bark = lin(0.36, 0.27, 0.20)
    crown_c = np.array([0.0, 5.6, 0.0], dtype=np.float32)
    for si in range(3):
        ang = si * 2.1 + 0.4
        lean_r = 1.45 + 0.45 * rng.random()
        h = 5.2 + 0.6 * rng.random()
        pts = [
            np.array([math.cos(ang) * 0.18, 0.25, math.sin(ang) * 0.18]),
            np.array([math.cos(ang) * lean_r * 0.45, h * 0.45, math.sin(ang) * lean_r * 0.45]),
            np.array([math.cos(ang) * lean_r * 0.88, h * 0.80, math.sin(ang) * lean_r * 0.88]),
            np.array([math.cos(ang) * lean_r * 1.15, h, math.sin(ang) * lean_r * 1.15]),
        ]
        mb.add_tube(pts, [0.20, 0.14, 0.09, 0.04], [c_bark * 0.85, c_bark, c_bark, c_bark * 1.05], segs=7, uv_tile=TILE_CONIFER_BARK)
        for bi in range(3):
            ba = ang + (bi - 1.0) * 0.72
            br = rng.uniform(1.3, 2.1)
            p_start = pts[2]
            p_end = np.array([p_start[0] + math.cos(ba) * br, h + rng.uniform(-0.15, 0.20), p_start[2] + math.sin(ba) * br])
            mb.add_tube([p_start, 0.5 * (p_start + p_end) + np.array([0, 0.18, 0]), p_end], [0.07, 0.045, 0.02], [c_bark] * 3, segs=5, uv_tile=TILE_CONIFER_BARK)
            # Wide flat umbrella foliage layer
            mb.add_foliage_tuft(
                p_end, (1.75, 0.42, 1.75), crown_c,
                lin(0.24, 0.30, 0.15), lin(0.36, 0.43, 0.22), lin(0.48, 0.54, 0.29),
                rng, n_cards=6, uv_tile=TILE_ALDER_LEAF,
            )
    return mb


def build_b07_egypt_date_palm():
    """05 Egypt Nile Delta & Oasis: curved ringed date palm (Phoenix dactylifera) + arching pinnate crown."""
    mb = MeshBuilder()
    rng = random.Random(707)
    h = 9.6
    c_ta = lin(0.48, 0.38, 0.26)
    c_tb = lin(0.38, 0.29, 0.20)
    n_seg = 12
    pts, rads, cols = [], [], []
    for i in range(n_seg + 1):
        t = i / n_seg
        pts.append(np.array([math.sin(t * math.pi * 0.72) * 0.85, t * h, math.sin(t * math.pi * 0.55) * 0.35], dtype=np.float32))
        rads.append((0.30 - 0.10 * t) * (1.07 if i % 2 == 0 else 0.96))
        cols.append(c_ta if i % 2 == 0 else c_tb)
    mb.add_tube(pts, rads, cols, segs=9, uv_tile=TILE_CONIFER_BARK)
    crown = pts[-1]
    # 22 lush arching pinnate fronds in 3 tiers + hanging amber date clusters
    for tier, (n_f, elev_deg, f_len, droop) in enumerate([(7, 42, 3.0, 0.85), (8, 16, 3.6, 1.30), (7, -6, 3.1, 1.45)]):
        for fi in range(n_f):
            ang = (fi / n_f) * math.tau + tier * 0.42 + rng.uniform(-0.08, 0.08)
            el = math.radians(elev_deg)
            r_pts = []
            for k in range(5):
                tk = k / 4.0
                dist = tk * f_len
                r_pts.append(crown + np.array([
                    math.cos(ang) * math.cos(el) * dist,
                    math.sin(el) * dist - droop * (tk ** 1.9),
                    math.sin(ang) * math.cos(el) * dist,
                ], dtype=np.float32))
            c_rach = lin(0.46, 0.50, 0.24)
            mb.add_tube(r_pts, [0.055, 0.038, 0.026, 0.016, 0.007], [c_rach] * 5, segs=4, uv_tile=TILE_WOOD_PLANKS)
            fwd = np.array([math.cos(ang), 0.0, math.sin(ang)], dtype=np.float32)
            # Full arching pinnate frond blades along the rachis
            add_foliage_blade_card(
                mb, r_pts[0] + np.array([0, 0.05, 0], dtype=np.float32), fwd,
                width=1.05, height=f_len * 0.95, droop=droop * 0.85,
                color_base=lin(0.22, 0.36, 0.14), color_tip=lin(0.38, 0.52, 0.22), uv_tile=TILE_SPRUCE_FROND, segs=4,
            )
            add_foliage_blade_card(
                mb, r_pts[1], fwd,
                width=0.90, height=f_len * 0.72, droop=droop * 0.95,
                color_base=lin(0.26, 0.40, 0.16), color_tip=lin(0.42, 0.54, 0.24), uv_tile=TILE_SPRUCE_FROND, segs=3,
            )
    # Hanging amber date clusters tucked under crown
    c_date = lin(0.68, 0.42, 0.14)
    for di in range(4):
        da = di * 1.57 + 0.4
        dp = crown + np.array([math.cos(da) * 0.42, -0.45, math.sin(da) * 0.42], dtype=np.float32)
        mb.add_tube([crown + np.array([math.cos(da) * 0.22, -0.05, math.sin(da) * 0.22]), dp], [0.04, 0.16], [c_date * 0.8, c_date], segs=6, uv_tile=TILE_GRANITE)
    return mb


def build_b08_egypt_mudbrick_house():
    """05 Egypt Nile Delta: sun-baked ochre mudbrick flat-roof village house with roof vigas & papyrus."""
    mb = MeshBuilder()
    rng = random.Random(808)
    c_mud = lin(0.76, 0.62, 0.42)
    c_mud_d = lin(0.58, 0.45, 0.30)
    c_viga = lin(0.36, 0.25, 0.17)
    c_shade = lin(0.15, 0.11, 0.08)
    # Main flat-roof earthen house + side courtyard annex
    mb.add_box((0.0, 1.85, 0.0), (6.4, 3.70, 5.2), c_mud, ao_bottom=0.78, ao_top=1.02, uv_tile=TILE_GRANITE)
    mb.add_box((3.85, 1.25, 0.15), (1.65, 2.50, 3.3), c_mud * 0.93, ao_bottom=0.78, ao_top=1.0, uv_tile=TILE_GRANITE)
    # Raised roof parapet walls
    mb.add_box((0.0, 4.00, 2.42), (6.4, 0.68, 0.36), c_mud * 0.98, uv_tile=TILE_GRANITE)
    mb.add_box((0.0, 4.00, -2.42), (6.4, 0.68, 0.36), c_mud * 0.98, uv_tile=TILE_GRANITE)
    mb.add_box((-3.02, 4.00, 0.0), (0.36, 0.68, 4.5), c_mud * 0.96, uv_tile=TILE_GRANITE)
    mb.add_box((3.02, 4.00, 0.0), (0.36, 0.68, 4.5), c_mud * 0.96, uv_tile=TILE_GRANITE)
    # Projecting palm-log roof vigas
    for vx in (-2.2, -1.1, 0.0, 1.1, 2.2):
        mb.add_tube([np.array([vx, 3.45, -2.90]), np.array([vx, 3.45, 2.90])], [0.075, 0.075], [c_viga, c_viga], segs=6, uv_tile=TILE_CONIFER_BARK)
    # Recessed shaded doorway, timber lintel, high desert ventilation windows, step
    mb.add_box((0.0, 1.05, 2.58), (1.16, 2.05, 0.16), c_shade, uv_tile=TILE_WOOD_PLANKS)
    mb.add_box((0.0, 2.14, 2.60), (1.55, 0.22, 0.24), c_viga, uv_tile=TILE_CONIFER_BARK)
    for wx in (-2.0, 2.0):
        mb.add_box((wx, 2.65, 2.58), (0.60, 0.58, 0.14), c_shade, uv_tile=TILE_WOOD_PLANKS)
    mb.add_box((0.0, 0.12, 2.88), (2.2, 0.24, 0.62), c_mud_d, uv_tile=TILE_GRANITE)
    # Nile papyrus reed cluster beside house
    for i in range(12):
        ang = rng.uniform(0.0, math.tau)
        orig = np.array([-3.45 + rng.uniform(-0.35, 0.35), 0.0, 1.85 + rng.uniform(-0.65, 0.65)], dtype=np.float32)
        fwd = np.array([math.cos(ang), 0.0, math.sin(ang)], dtype=np.float32)
        add_foliage_blade_card(
            mb, orig, fwd, width=0.08, height=rng.uniform(1.15, 1.75), droop=0.18,
            color_base=lin(0.24, 0.38, 0.16), color_tip=lin(0.46, 0.54, 0.24), uv_tile=TILE_ALDER_LEAF,
        )
    return mb


def main():
    parts = [
        ("B01_TundraDwarfBirchLichen", build_b01_tundra_dwarf_birch()),
        ("B02_TundraPermafrostPool", build_b02_tundra_permafrost_pool()),
        ("B03_AdriaticCypress", build_b03_adriatic_cypress()),
        ("B04_AdriaticOliveTerrace", build_b04_adriatic_olive_terrace()),
        ("B05_AdriaticStoneVilla", build_b05_adriatic_stone_villa()),
        ("B06_LevantAcaciaWadi", build_b06_levant_acacia_wadi()),
        ("B07_EgyptDatePalm", build_b07_egypt_date_palm()),
        ("B08_EgyptMudbrickHouse", build_b08_egypt_mudbrick_house()),
    ]
    out_path = MODELS_DIR / "biome_hero_kit_LOD0.glb"
    write_glb(out_path, parts)
    sz = out_path.stat().st_size
    print(f"Exported {out_path.name}: {sz / 1024:.1f} KB, {len(parts)} biome hero parts")
    for name, mb in parts:
        tris = (len(mb.opaque.idx) + len(mb.foliage.idx)) // 3
        print(f"  - {name}: {tris} tris")


if __name__ == "__main__":
    main()
