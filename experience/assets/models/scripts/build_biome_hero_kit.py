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




def build_b09_wadden_groynes_dike():
    """06 Wadden Sea: intertidal timber brushwood groyne (Lahnungen), basalt armor & saltmarsh."""
    mb = MeshBuilder()
    rng = random.Random(909)
    # Wet intertidal mudflat bar
    add_organic_mound(
        mb, 0.0, 0.0, 3.6, 1.85, 0.28,
        lin(0.16, 0.14, 0.11), lin(0.26, 0.23, 0.18),
        uv_tile=TILE_GRANITE, segs=18, rings=4, seed=91,
    )
    # Double row of weathered oak timber pilings + packed brushwood faggots between rows
    c_post = lin(0.28, 0.23, 0.18)
    c_brush = lin(0.34, 0.27, 0.17)
    for row_z in (-0.32, 0.32):
        for i in range(9):
            px = -2.8 + i * 0.70 + rng.uniform(-0.04, 0.04)
            ph = 1.15 + 0.22 * math.sin(i * 0.8) + rng.uniform(-0.08, 0.08)
            tilt_x = rng.uniform(-0.06, 0.06)
            tilt_z = rng.uniform(-0.06, 0.06)
            mb.add_tube(
                [np.array([px, 0.05, row_z]), np.array([px + tilt_x, ph, row_z + tilt_z])],
                [0.085, 0.072],
                [c_post * 0.72, c_post * 1.05],
                segs=7,
                uv_tile=TILE_CONIFER_BARK,
            )
    # Horizontal timber waling rails + packed brushwood bundles
    for row_z in (-0.36, 0.36):
        mb.add_beam(np.array([-2.85, 0.78, row_z]), np.array([2.85, 0.78, row_z]), 0.08, 0.10, c_post * 0.92, uv_tile=TILE_WOOD_PLANKS)
    for bi in range(6):
        bx = -2.35 + bi * 0.94
        for layer_y in (0.34, 0.56, 0.74):
            mb.add_tube(
                [np.array([bx - 0.44, layer_y, rng.uniform(-0.14, 0.14)]),
                 np.array([bx + 0.44, layer_y + rng.uniform(-0.04, 0.04), rng.uniform(-0.14, 0.14)])],
                [0.14, 0.13],
                [c_brush * 0.85, c_brush * 1.05],
                segs=7,
                uv_tile=TILE_CONIFER_BARK,
            )
    # Dark basalt dike armor boulders along front toe
    c_basalt = lin(0.24, 0.26, 0.27)
    for ri in range(7):
        rx = -2.4 + ri * 0.80 + rng.uniform(-0.15, 0.15)
        rz = rng.choice([-0.82, 0.82]) + rng.uniform(-0.15, 0.15)
        add_icosphere_rock(
            mb, (rx, 0.18, rz),
            (0.32 + rng.uniform(0, 0.14), 0.22 + rng.uniform(0, 0.09), 0.28 + rng.uniform(0, 0.12)),
            950 + ri,
            c_basalt * rng.uniform(0.85, 1.15),
            lin(0.24, 0.30, 0.18),
            lin(0.14, 0.15, 0.14),
            subdiv=2,
        )
    # Saltmarsh cordgrass & reddish-olive glasswort clumps
    for gi in range(24):
        gx = rng.uniform(-2.9, 2.9)
        gz = rng.uniform(-1.25, 1.25)
        if abs(gz) < 0.42:
            continue
        ang = rng.uniform(0.0, math.tau)
        fwd = np.array([math.cos(ang), 0.0, math.sin(ang)], dtype=np.float32)
        is_glasswort = gi % 3 == 0
        add_foliage_blade_card(
            mb, np.array([gx, 0.14, gz], dtype=np.float32), fwd,
            width=0.07, height=rng.uniform(0.32, 0.62), droop=0.14,
            color_base=lin(0.24, 0.30, 0.16) if not is_glasswort else lin(0.34, 0.22, 0.16),
            color_tip=lin(0.42, 0.48, 0.24) if not is_glasswort else lin(0.56, 0.30, 0.20),
            uv_tile=TILE_ALDER_LEAF,
        )
    return mb


def build_b10_wadden_windmill_shed():
    """06 Wadden Sea: North Sea coastal Frisian polder drainage mill + timber dike shed."""
    mb = MeshBuilder()
    c_brick = lin(0.50, 0.26, 0.18)
    c_timber = lin(0.20, 0.24, 0.20)
    c_trim = lin(0.86, 0.85, 0.80)
    c_cap = lin(0.24, 0.27, 0.30)
    c_sail_wood = lin(0.38, 0.27, 0.18)
    c_canvas = lin(0.84, 0.78, 0.66)
    # Octagonal brick base + tapered dark-green timber smock tower
    mb.add_tube(
        [np.array([0.0, 0.0, 0.0]), np.array([0.0, 1.55, 0.0])],
        [2.25, 2.08], [c_brick * 0.85, c_brick], segs=8, uv_tile=TILE_GRANITE,
    )
    mb.add_tube(
        [np.array([0.0, 1.50, 0.0]), np.array([0.0, 6.20, 0.0])],
        [2.05, 1.28], [c_timber * 0.88, c_timber * 1.08], segs=8, uv_tile=TILE_WOOD_PLANKS,
    )
    # Domed cap + rear tailpole brace
    mb.add_tube(
        [np.array([0.0, 6.15, 0.0]), np.array([0.0, 7.05, 0.0]), np.array([0.0, 7.65, 0.0])],
        [1.36, 1.05, 0.12], [c_cap * 0.90, c_cap, c_cap * 1.12], segs=8, uv_tile=TILE_WOOD_PLANKS,
    )
    mb.add_beam(np.array([0.0, 6.65, -1.15]), np.array([0.0, 0.90, -3.55]), 0.14, 0.14, c_trim, uv_tile=TILE_WOOD_PLANKS)
    # Wooden hub + 4 lattice windmill sails on +Z face
    hub = np.array([0.0, 6.45, 1.48], dtype=np.float32)
    mb.add_tube([np.array([0.0, 6.45, 0.95]), hub + np.array([0.0, 0.0, 0.25])], [0.22, 0.18], [c_sail_wood, c_trim], segs=8, uv_tile=TILE_WOOD_PLANKS)
    for si in range(4):
        ang = math.radians(32.0 + si * 90.0)
        dx, dy = math.cos(ang), math.sin(ang)
        px, py = -dy, dx
        tip = hub + np.array([dx * 4.45, dy * 4.45, 0.14], dtype=np.float32)
        mb.add_beam(hub + np.array([0.0, 0.0, 0.14]), tip, 0.11, 0.11, c_sail_wood, uv_tile=TILE_WOOD_PLANKS)
        # Sail cloth strip + lattice crossbars
        p0 = hub + np.array([dx * 0.95, dy * 0.95, 0.16], dtype=np.float32)
        p1 = hub + np.array([dx * 4.30, dy * 4.30, 0.16], dtype=np.float32)
        p2 = p1 + np.array([px * 0.78, py * 0.78, -0.06], dtype=np.float32)
        p3 = p0 + np.array([px * 0.78, py * 0.78, -0.06], dtype=np.float32)
        mb.add_quad(p0, p1, p2, p3, c_canvas * 0.92, c_canvas, c_canvas * 1.04, c_canvas * 0.95, double_sided=True, uv_tile=TILE_WOOD_PLANKS)
        for ri in range(5):
            rf = 1.0 + ri * 0.80
            a0 = hub + np.array([dx * rf, dy * rf, 0.15], dtype=np.float32)
            a1 = a0 + np.array([px * 0.82, py * 0.82, -0.05], dtype=np.float32)
            mb.add_beam(a0, a1, 0.045, 0.045, c_trim * 0.9, uv_tile=TILE_WOOD_PLANKS)
    # Attached timber dike shed with white-trimmed doorway
    mb.add_box((2.95, 1.25, -0.20), (2.80, 2.50, 2.90), c_timber * 0.95, uv_tile=TILE_WOOD_PLANKS)
    mb.add_quad(
        np.array([1.45, 2.48, 1.42]), np.array([4.50, 2.48, 1.42]),
        np.array([4.50, 3.45, -0.20]), np.array([1.45, 3.45, -0.20]),
        c_cap * 0.9, c_cap * 0.9, c_cap * 1.08, c_cap * 1.08, double_sided=True, uv_tile=TILE_GRANITE,
    )
    mb.add_quad(
        np.array([4.50, 2.48, -1.82]), np.array([1.45, 2.48, -1.82]),
        np.array([1.45, 3.45, -0.20]), np.array([4.50, 3.45, -0.20]),
        c_cap * 0.9, c_cap * 0.9, c_cap * 1.08, c_cap * 1.08, double_sided=True, uv_tile=TILE_GRANITE,
    )
    mb.add_box((0.0, 0.90, 2.15), (0.85, 1.65, 0.14), c_trim, uv_tile=TILE_WOOD_PLANKS)
    return mb


def build_b11_alpine_crag_larch():
    """07 European Alps: snow-dusted granite crag + autumn golden European larch & Swiss pine."""
    mb = MeshBuilder()
    rng = random.Random(1111)
    c_granite = lin(0.48, 0.50, 0.54)
    c_snow = lin(0.88, 0.91, 0.95)
    # Layered jagged Alpine granite crag with natural snow-dusted ledges
    c_crag_base = lin(0.32, 0.34, 0.37)
    add_icosphere_rock(mb, (0.0, 0.72, 0.0), (2.25, 1.15, 1.85), 1101, c_granite, c_snow * 0.92, c_crag_base, subdiv=2)
    add_icosphere_rock(mb, (-1.15, 1.15, -0.45), (1.35, 1.55, 1.20), 1102, c_granite * 1.06, c_snow, c_crag_base, subdiv=2)
    add_icosphere_rock(mb, (1.20, 0.55, 0.65), (1.15, 0.72, 1.05), 1103, c_granite * 0.92, c_snow * 0.85, c_crag_base, subdiv=2)
    # Autumn golden European larch (Larix decidua) rising from crag shelf
    c_bark = lin(0.34, 0.25, 0.19)
    larch_base = np.array([0.45, 1.25, -0.10], dtype=np.float32)
    h = 7.4
    t_pts = [
        larch_base,
        larch_base + np.array([0.12, h * 0.35, 0.05]),
        larch_base + np.array([-0.05, h * 0.72, -0.04]),
        larch_base + np.array([0.02, h, 0.0]),
    ]
    mb.add_tube(t_pts, [0.22, 0.15, 0.08, 0.025], [c_bark * 0.85, c_bark, c_bark, c_bark], segs=8, uv_tile=TILE_CONIFER_BARK)
    crown_c = larch_base + np.array([0.0, h * 0.55, 0.0], dtype=np.float32)
    for ti in range(9):
        frac = ti / 8.0
        y = larch_base[1] + 1.35 + frac * (h - 1.55)
        rad = 1.65 * (1.0 - 0.74 * frac)
        n_b = 5 if frac < 0.6 else 4
        for bi in range(n_b):
            ang = (bi / n_b) * math.tau + ti * 0.65
            p0 = np.array([larch_base[0], y, larch_base[2]], dtype=np.float32)
            p1 = p0 + np.array([math.cos(ang) * rad, -0.22 * (1.0 - frac), math.sin(ang) * rad], dtype=np.float32)
            mb.add_tube([p0, p1], [0.05 * (1.0 - 0.5 * frac), 0.018], [c_bark, c_bark], segs=5, uv_tile=TILE_CONIFER_BARK)
            mb.add_foliage_tuft(
                p1, (0.82 * (1.0 - 0.35 * frac), 0.40, 0.82 * (1.0 - 0.35 * frac)), crown_c,
                lin(0.82, 0.50, 0.08), lin(0.96, 0.68, 0.12), lin(1.00, 0.84, 0.22),
                rng, n_cards=4, uv_tile=TILE_BIRCH_LEAF,
            )
    # Compact deep-green Swiss stone pine (Pinus cembra) beside crag
    pine_base = np.array([1.55, 0.85, 0.55], dtype=np.float32)
    mb.add_tube([pine_base, pine_base + np.array([0.18, 2.35, 0.10])], [0.13, 0.04], [c_bark, c_bark], segs=6, uv_tile=TILE_CONIFER_BARK)
    mb.add_foliage_tuft(
        pine_base + np.array([0.20, 2.15, 0.12]), (1.15, 0.95, 1.15), pine_base + np.array([0.20, 1.90, 0.12]),
        lin(0.10, 0.22, 0.14), lin(0.16, 0.32, 0.20), lin(0.24, 0.42, 0.26),
        rng, n_cards=8, uv_tile=TILE_PINE_NEEDLE,
    )
    return mb


def build_b12_sahel_baobab():
    """08 Sahel Savanna Wetland: ancient African baobab (Adansonia digitata) with fluted bottle trunk."""
    mb = MeshBuilder()
    rng = random.Random(1212)
    # Warm laterite earth mound
    add_organic_mound(
        mb, 0.0, 0.0, 2.45, 2.25, 0.38,
        lin(0.56, 0.38, 0.22), lin(0.66, 0.46, 0.27),
        uv_tile=TILE_GRANITE, segs=16, rings=3, seed=1201,
    )
    # Swollen silvery-pinkish-gray fluted bottle trunk
    c_bark_lo = lin(0.48, 0.42, 0.38)
    c_bark_hi = lin(0.62, 0.56, 0.50)
    trunk_pts = [
        np.array([0.0, 0.10, 0.0]),
        np.array([0.05, 1.45, -0.04]),
        np.array([-0.04, 3.10, 0.05]),
        np.array([0.02, 4.75, 0.0]),
        np.array([0.0, 5.45, 0.0]),
    ]
    mb.add_tube(
        trunk_pts, [1.55, 1.48, 1.56, 1.28, 0.96],
        [c_bark_lo, c_bark_hi * 0.94, c_bark_hi, c_bark_hi * 0.98, c_bark_lo * 1.05],
        segs=12, uv_tile=TILE_BIRCH_BARK,
    )
    # 5 buttress flutes around base
    for fi in range(5):
        ang = (fi / 5.0) * math.tau + 0.25
        mb.add_tube(
            [np.array([math.cos(ang) * 1.65, 0.05, math.sin(ang) * 1.65]),
             np.array([math.cos(ang) * 1.15, 2.45, math.sin(ang) * 1.15])],
            [0.52, 0.24], [c_bark_lo, c_bark_hi], segs=6, uv_tile=TILE_BIRCH_BARK,
        )
    # 7 thick upturned root-like crown limbs + sparse sunlit savanna foliage
    top = np.array([0.0, 5.15, 0.0], dtype=np.float32)
    crown_c = np.array([0.0, 7.8, 0.0], dtype=np.float32)
    for bi in range(7):
        ang = (bi / 7.0) * math.tau + rng.uniform(-0.14, 0.14)
        reach = rng.uniform(2.8, 3.9)
        h_tip = rng.uniform(2.4, 3.6)
        p1 = top + np.array([math.cos(ang) * reach * 0.45, h_tip * 0.48, math.sin(ang) * reach * 0.45])
        p2 = top + np.array([math.cos(ang) * reach * 0.82, h_tip * 0.84, math.sin(ang) * reach * 0.82])
        p3 = top + np.array([math.cos(ang) * reach, h_tip, math.sin(ang) * reach])
        mb.add_tube([top, p1, p2, p3], [0.46, 0.30, 0.18, 0.07], [c_bark_hi, c_bark_hi, c_bark_lo * 1.1, c_bark_lo], segs=7, uv_tile=TILE_BIRCH_BARK)
        # Secondary fork
        ang2 = ang + rng.choice([-0.48, 0.48])
        pf = p1 + np.array([math.cos(ang2) * reach * 0.52, h_tip * 0.46, math.sin(ang2) * reach * 0.52])
        mb.add_tube([p1, pf], [0.22, 0.06], [c_bark_hi, c_bark_lo], segs=6, uv_tile=TILE_BIRCH_BARK)
        for tip_pt in (p3, pf):
            mb.add_foliage_tuft(
                tip_pt + np.array([0.0, 0.15, 0.0], dtype=np.float32),
                (1.25, 0.55, 1.25), crown_c,
                lin(0.24, 0.34, 0.15), lin(0.36, 0.46, 0.20), lin(0.48, 0.56, 0.26),
                rng, n_cards=5, uv_tile=TILE_ALDER_LEAF,
            )
    return mb


def build_b13_nile_felucca_boat():
    """05 Egypt / 08 Sahel: traditional wooden Nile felucca sailboat with billowing lateen sail."""
    mb = MeshBuilder()
    c_hull = lin(0.46, 0.30, 0.18)
    c_trim = lin(0.16, 0.44, 0.46)
    c_deck = lin(0.58, 0.44, 0.29)
    c_mast = lin(0.40, 0.28, 0.18)
    c_sail = lin(0.92, 0.87, 0.76)
    # Contoured wooden hull from 7 longitudinal stations (bow +Z to stern -Z)
    stations = [
        (-2.90, 0.18, 0.58, 0.24),
        (-2.20, 0.72, 0.52, 0.10),
        (-1.10, 1.05, 0.48, 0.04),
        (0.00,  1.15, 0.46, 0.02),
        (1.20,  1.02, 0.50, 0.05),
        (2.35,  0.56, 0.58, 0.14),
        (3.25,  0.06, 0.74, 0.34),
    ]
    for i in range(len(stations) - 1):
        z0, w0, g0, k0 = stations[i]
        z1, w1, g1, k1 = stations[i + 1]
        for side in (-1.0, 1.0):
            # Lower hull planking
            a = np.array([side * w0 * 0.55, k0 + 0.14, z0], dtype=np.float32)
            b = np.array([side * w1 * 0.55, k1 + 0.14, z1], dtype=np.float32)
            c = np.array([side * w1, g1, z1], dtype=np.float32)
            d = np.array([side * w0, g0, z0], dtype=np.float32)
            mb.add_quad(a, b, c, d, c_hull * 0.84, c_hull * 0.84, c_hull * 1.04, c_hull * 1.04, double_sided=True, uv_tile=TILE_WOOD_PLANKS)
            # Bottom hull to keel
            e = np.array([0.0, k0, z0], dtype=np.float32)
            f = np.array([0.0, k1, z1], dtype=np.float32)
            mb.add_quad(e, f, b, a, c_hull * 0.72, c_hull * 0.72, c_hull * 0.84, c_hull * 0.84, double_sided=True, uv_tile=TILE_WOOD_PLANKS)
            # Painted Nile-teal gunwale stripe
            mb.add_beam(d, c, 0.08, 0.10, c_trim, uv_tile=TILE_WOOD_PLANKS)
    # Interior wooden benches + stern tiller
    for bz, bw in ((-1.6, 1.40), (-0.4, 1.98), (0.9, 1.80)):
        mb.add_box((0.0, 0.42, bz), (bw, 0.08, 0.38), c_deck, uv_tile=TILE_WOOD_PLANKS)
    mb.add_beam(np.array([0.0, 0.55, -2.85]), np.array([0.0, 0.72, -1.95]), 0.06, 0.06, c_mast, uv_tile=TILE_WOOD_PLANKS)
    # Forward-raked mast + long diagonal lateen yard
    mast_base = np.array([0.0, 0.12, 0.45], dtype=np.float32)
    mast_top = np.array([0.0, 5.10, 0.85], dtype=np.float32)
    mb.add_tube([mast_base, mast_top], [0.09, 0.055], [c_mast, c_mast * 1.05], segs=7, uv_tile=TILE_CONIFER_BARK)
    yard_lo = np.array([0.08, 1.45, 2.55], dtype=np.float32)
    yard_hi = np.array([0.12, 7.65, -2.15], dtype=np.float32)
    mb.add_tube([yard_lo, yard_hi], [0.06, 0.035], [c_mast, c_mast * 1.08], segs=6, uv_tile=TILE_CONIFER_BARK)
    # Billowing triangular cream lateen sail (curved multi-strip quad mesh)
    clew = np.array([0.22, 1.25, -2.25], dtype=np.float32)
    n_u, n_v = 5, 4
    grid = []
    for iu in range(n_u + 1):
        u = iu / n_u
        row = []
        edge_yard = yard_lo * (1.0 - u) + yard_hi * u
        edge_foot = yard_lo * (1.0 - u) + clew * u
        for iv in range(n_v + 1):
            v = iv / n_v
            pt = edge_yard * (1.0 - v) + edge_foot * v
            # Graceful wind belly bulging toward +X
            belly = math.sin(u * math.pi) * math.sin(v * math.pi) * 0.72
            pt = pt + np.array([belly, 0.0, 0.0], dtype=np.float32)
            shade = 0.90 + 0.14 * (1.0 - v) + 0.06 * math.sin(u * math.pi)
            row.append((pt, c_sail * shade))
        grid.append(row)
    for iu in range(n_u):
        for iv in range(n_v):
            p00, c00 = grid[iu][iv]
            p10, c10 = grid[iu + 1][iv]
            p11, c11 = grid[iu + 1][iv + 1]
            p01, c01 = grid[iu][iv + 1]
            mb.add_quad(p00, p10, p11, p01, c00, c10, c11, c01, double_sided=True, uv_tile=TILE_WOOD_PLANKS)
    return mb


def build_b14_arctic_driftwood_ice():
    """02 Arctic Tundra: frost-rimmed sea-ice floe slabs + bleached Siberian driftwood logs."""
    mb = MeshBuilder()
    rng = random.Random(1414)
    c_ice_top = lin(0.84, 0.92, 0.97)
    c_ice_side = lin(0.56, 0.76, 0.88)
    c_shingle = lin(0.28, 0.30, 0.32)
    c_drift = lin(0.68, 0.66, 0.62)
    # Dark Arctic wet gravel beach pad
    add_organic_mound(
        mb, 0.0, 0.0, 2.65, 2.05, 0.18,
        c_shingle * 0.8, c_shingle * 1.05, uv_tile=TILE_GRANITE, segs=16, rings=3, seed=1401,
    )
    # Layered translucent-blue-white sea-ice floe slabs
    for cx, cz, rx, ry, rz, sd in [
        (-0.85, 0.25, 1.35, 0.26, 1.05, 1402),
        (0.95, -0.35, 1.15, 0.22, 0.92, 1403),
        (-0.20, -0.75, 0.82, 0.36, 0.65, 1404),
    ]:
        add_icosphere_rock(mb, (cx, ry * 0.85, cz), (rx, ry, rz), sd, c_ice_side, c_ice_top, lin(0.34, 0.52, 0.66), subdiv=2)
        add_icosphere_rock(mb, (cx + 0.15, ry * 0.45, cz + 0.12), (rx * 0.85, ry * 0.7, rz * 0.82), sd + 10, c_ice_side * 0.92, c_ice_top * 0.96, lin(0.28, 0.44, 0.58), subdiv=2)
    # Bleached silver Siberian driftwood logs resting across ice & shingle
    logs = [
        ([np.array([-2.1, 0.22, -0.15]), np.array([-0.4, 0.38, 0.15]), np.array([1.75, 0.26, 0.42])], [0.18, 0.14, 0.09]),
        ([np.array([-0.6, 0.18, 1.10]), np.array([0.85, 0.32, 0.25]), np.array([2.05, 0.20, -0.55])], [0.14, 0.11, 0.06]),
        ([np.array([-1.6, 0.24, -0.95]), np.array([-0.1, 0.36, -0.60]), np.array([1.15, 0.22, -0.90])], [0.12, 0.09, 0.05]),
    ]
    for pts, rads in logs:
        mb.add_tube(pts, rads, [c_drift * 0.88, c_drift * 1.04, c_drift * 0.94], segs=7, uv_tile=TILE_BIRCH_BARK)
    # Root stub forks on main log
    mb.add_tube([np.array([-1.95, 0.24, -0.10]), np.array([-2.45, 0.56, -0.45])], [0.10, 0.03], [c_drift, c_drift * 1.06], segs=5, uv_tile=TILE_BIRCH_BARK)
    mb.add_tube([np.array([-1.85, 0.24, -0.10]), np.array([-2.30, 0.42, 0.35])], [0.09, 0.03], [c_drift, c_drift * 1.04], segs=5, uv_tile=TILE_BIRCH_BARK)
    return mb




def _add_stylized_goose(mb, cx, cy, cz, yaw_rad, scale=1.0, grazing=False):
    """Barnacle goose (Branta leucopsis): black neck/chest, white face, silver-grey back."""
    ca, sa = math.cos(yaw_rad), math.sin(yaw_rad)
    def xf(lx, ly, lz):
        return np.array([cx + (lx * ca - lz * sa) * scale, cy + ly * scale, cz + (lx * sa + lz * ca) * scale], dtype=np.float32)
    c_body = lin(0.68, 0.70, 0.72)
    c_wing = lin(0.32, 0.34, 0.36)
    c_blk = lin(0.10, 0.10, 0.11)
    c_wht = lin(0.92, 0.92, 0.90)
    # Legs
    for sx in (-0.06, 0.06):
        mb.add_tube([xf(sx, 0.0, 0.0), xf(sx, 0.22, 0.0)], [0.016 * scale, 0.014 * scale], [c_blk, c_blk], segs=5, uv_tile=TILE_GRANITE)
    # Body + tail + dark folded wings
    mb.add_tube(
        [xf(0.0, 0.26, -0.34), xf(0.0, 0.30, -0.10), xf(0.0, 0.31, 0.16), xf(0.0, 0.28, 0.28)],
        [0.05 * scale, 0.16 * scale, 0.15 * scale, 0.09 * scale],
        [c_blk, c_wing, c_body, c_blk], segs=7, uv_tile=TILE_BIRCH_BARK,
    )
    # Neck & head (grazing vs alert)
    if grazing:
        n_pts = [xf(0.0, 0.28, 0.24), xf(0.0, 0.18, 0.38), xf(0.0, 0.09, 0.46)]
        head = xf(0.0, 0.08, 0.49)
        bill = xf(0.0, 0.04, 0.56)
    else:
        n_pts = [xf(0.0, 0.29, 0.22), xf(0.0, 0.44, 0.28), xf(0.0, 0.56, 0.30)]
        head = xf(0.0, 0.58, 0.32)
        bill = xf(0.0, 0.56, 0.41)
    mb.add_tube(n_pts, [0.065 * scale, 0.045 * scale, 0.042 * scale], [c_blk, c_blk, c_wht], segs=6, uv_tile=TILE_BIRCH_BARK)
    mb.add_tube([head, bill], [0.048 * scale, 0.012 * scale], [c_wht, c_blk], segs=5, uv_tile=TILE_GRANITE)


def build_b15_wadden_saltmarsh_flock():
    """06 Wadden Sea: intertidal blue-mussel bed, Salicornia saltmarsh & foraging barnacle geese."""
    mb = MeshBuilder()
    rng = random.Random(1515)
    # Wet intertidal sandflat + raised dark-indigo blue mussel bed (30-40 cm relief)
    add_organic_mound(
        mb, 0.0, 0.0, 2.75, 2.15, 0.22,
        lin(0.18, 0.16, 0.13), lin(0.27, 0.24, 0.19),
        uv_tile=TILE_GRANITE, segs=18, rings=4, seed=1501,
    )
    add_organic_mound(
        mb, -0.65, 0.25, 1.35, 0.95, 0.34,
        lin(0.11, 0.13, 0.18), lin(0.16, 0.19, 0.26),
        uv_tile=TILE_GRANITE, segs=14, rings=3, seed=1502,
    )
    # Saltmarsh cordgrass & reddish glasswort rim
    for i in range(28):
        ang = rng.uniform(0.0, math.tau)
        r = rng.uniform(0.75, 2.15)
        gx, gz = math.cos(ang) * r, math.sin(ang) * r * 0.8
        fwd = np.array([math.cos(ang + 0.5), 0.0, math.sin(ang + 0.5)], dtype=np.float32)
        reddish = i % 3 == 0
        add_foliage_blade_card(
            mb, np.array([gx, 0.12, gz], dtype=np.float32), fwd,
            width=0.075, height=rng.uniform(0.32, 0.58), droop=0.14,
            color_base=lin(0.24, 0.32, 0.16) if not reddish else lin(0.42, 0.22, 0.16),
            color_tip=lin(0.44, 0.50, 0.24) if not reddish else lin(0.62, 0.30, 0.22),
            uv_tile=TILE_ALDER_LEAF,
        )
    # 5 foraging barnacle geese (Branta leucopsis)
    geese = [
        (0.55, 0.20, 0.15, 0.4, 1.15, False),
        (1.15, 0.16, -0.35, 1.6, 1.08, True),
        (0.10, 0.22, -0.75, -0.9, 1.10, True),
        (-0.85, 0.28, 0.35, 2.3, 1.05, False),
        (0.85, 0.17, 0.85, -1.8, 1.02, True),
    ]
    for gx, gy, gz, yaw, sc, grz in geese:
        _add_stylized_goose(mb, gx, gy, gz, yaw, sc, grz)
    return mb


def build_b16_alpine_ibex_stone_cairn():
    """07 European Alps: high-pass stacked stone cairn (Steinmann), trail blaze & Alpine ibex."""
    mb = MeshBuilder()
    rng = random.Random(1616)
    c_gran = lin(0.50, 0.52, 0.56)
    c_snow = lin(0.88, 0.91, 0.96)
    # Rocky alpine trail ledge
    add_icosphere_rock(mb, (0.0, 0.35, 0.0), (2.10, 0.55, 1.65), 1601, c_gran, c_snow * 0.88, lin(0.30, 0.32, 0.35), subdiv=2)
    # Stacked Steinmann stone cairn (6 tapering flat granite slabs)
    cy = 0.72
    for i in range(6):
        rad = 0.58 - i * 0.08
        th = 0.22 - i * 0.015
        add_icosphere_rock(
            mb, (-0.75 + rng.uniform(-0.04, 0.04), cy + th * 0.5, 0.10 + rng.uniform(-0.04, 0.04)),
            (rad, th, rad * 0.88), 1610 + i,
            c_gran * rng.uniform(0.90, 1.12), c_snow * 0.92, c_gran * 0.72, subdiv=2,
        )
        cy += th * 1.45
    # Alpine wooden trail marker post with red-white-red hiking blaze
    c_wood = lin(0.38, 0.29, 0.21)
    mb.add_tube([np.array([-1.45, 0.35, -0.35]), np.array([-1.45, 2.05, -0.35])], [0.065, 0.055], [c_wood * 0.85, c_wood], segs=6, uv_tile=TILE_CONIFER_BARK)
    mb.add_box((-1.45, 1.78, -0.35), (0.15, 0.14, 0.15), lin(0.84, 0.18, 0.14), uv_tile=TILE_WOOD_PLANKS)
    mb.add_box((-1.45, 1.64, -0.35), (0.15, 0.14, 0.15), lin(0.94, 0.94, 0.92), uv_tile=TILE_WOOD_PLANKS)
    mb.add_box((-1.45, 1.50, -0.35), (0.15, 0.14, 0.15), lin(0.84, 0.18, 0.14), uv_tile=TILE_WOOD_PLANKS)
    # Standing Alpine Ibex (Capra ibex) with dramatic curved ridged horns on rocky perch
    c_ibex = lin(0.46, 0.39, 0.31)
    c_horn = lin(0.24, 0.21, 0.18)
    ox, oy, oz = 0.72, 0.68, -0.10
    for lx, lz in ((-0.16, -0.36), (0.16, -0.36), (-0.15, 0.38), (0.15, 0.38)):
        mb.add_tube([np.array([ox + lx, oy, oz + lz]), np.array([ox + lx, oy + 0.68, oz + lz])], [0.042, 0.055], [c_horn, c_ibex], segs=6, uv_tile=TILE_CONIFER_BARK)
    mb.add_tube(
        [np.array([ox, oy + 0.78, oz - 0.52]), np.array([ox, oy + 0.82, oz]), np.array([ox, oy + 0.86, oz + 0.48])],
        [0.14, 0.25, 0.22], [c_ibex * 0.88, c_ibex, c_ibex * 1.06], segs=8, uv_tile=TILE_BIRCH_BARK,
    )
    # Neck + head + swept-back curved ibex horns
    head = np.array([ox, oy + 1.24, oz + 0.64], dtype=np.float32)
    mb.add_tube([np.array([ox, oy + 0.88, oz + 0.42]), head, head + np.array([0.0, -0.06, 0.24])], [0.13, 0.11, 0.05], [c_ibex, c_ibex * 1.05, c_horn], segs=7, uv_tile=TILE_BIRCH_BARK)
    for side in (-1.0, 1.0):
        h_pts = [
            head + np.array([side * 0.05, 0.08, 0.0]),
            head + np.array([side * 0.14, 0.36, -0.14]),
            head + np.array([side * 0.22, 0.44, -0.44]),
            head + np.array([side * 0.24, 0.28, -0.68]),
        ]
        mb.add_tube(h_pts, [0.045, 0.036, 0.024, 0.010], [c_horn] * 4, segs=6, uv_tile=TILE_CONIFER_BARK)
    # Alpine gentian blue & edelweiss white flower tufts
    for fi in range(10):
        ang = rng.uniform(0.0, math.tau)
        r = rng.uniform(0.8, 1.65)
        fx, fz = math.cos(ang) * r, math.sin(ang) * r * 0.75
        col = lin(0.18, 0.36, 0.88) if fi % 2 == 0 else lin(0.92, 0.92, 0.86)
        add_foliage_blade_card(
            mb, np.array([fx, 0.48, fz], dtype=np.float32), np.array([math.cos(ang), 0.0, math.sin(ang)], dtype=np.float32),
            width=0.14, height=0.26, droop=0.06, color_base=lin(0.20, 0.32, 0.16), color_tip=col, uv_tile=TILE_BIRCH_LEAF,
        )
    return mb


def build_b17_adriatic_harbor_pier_boat():
    """03 Adriatic Coast: pale Dalmatian limestone quay pier + traditional Croatian batana boat."""
    mb = MeshBuilder()
    c_stone = lin(0.84, 0.81, 0.74)
    c_stone_w = lin(0.60, 0.58, 0.52)
    c_wood = lin(0.46, 0.33, 0.22)
    c_wht = lin(0.92, 0.91, 0.88)
    c_blu = lin(0.16, 0.42, 0.68)
    c_red = lin(0.76, 0.22, 0.16)
    # Dressed Dalmatian karst limestone quay pier + stone mooring bollards
    mb.add_box((-1.55, 0.42, 0.0), (2.40, 0.95, 5.20), c_stone_w, ao_bottom=0.76, ao_top=1.02, uv_tile=TILE_GRANITE)
    mb.add_box((-1.55, 0.95, 0.0), (2.52, 0.18, 5.32), c_stone, uv_tile=TILE_GRANITE)
    for bz in (-1.95, 0.0, 1.95):
        mb.add_tube([np.array([-0.62, 1.02, bz]), np.array([-0.62, 1.48, bz])], [0.16, 0.13], [c_stone * 0.92, c_stone * 1.05], segs=8, uv_tile=TILE_GRANITE)
    # Traditional flat-bottomed Croatian batana fishing boat moored alongside (+X)
    bx = 1.15
    stations = [
        (-2.25, 0.10, 0.56, 0.14),
        (-1.60, 0.62, 0.48, 0.08),
        (-0.55, 0.88, 0.44, 0.05),
        (0.65,  0.86, 0.44, 0.05),
        (1.65,  0.54, 0.50, 0.09),
        (2.35,  0.08, 0.62, 0.18),
    ]
    for i in range(len(stations) - 1):
        z0, w0, g0, k0 = stations[i]
        z1, w1, g1, k1 = stations[i + 1]
        for side in (-1.0, 1.0):
            a = np.array([bx + side * w0 * 0.72, k0, z0], dtype=np.float32)
            b = np.array([bx + side * w1 * 0.72, k1, z1], dtype=np.float32)
            c = np.array([bx + side * w1, g1, z1], dtype=np.float32)
            d = np.array([bx + side * w0, g0, z0], dtype=np.float32)
            mb.add_quad(a, b, c, d, c_blu, c_blu, c_wht, c_wht, double_sided=True, uv_tile=TILE_WOOD_PLANKS)
            mb.add_beam(d, c, 0.06, 0.07, c_red, uv_tile=TILE_WOOD_PLANKS)
        # Flat batana floor
        p0 = np.array([bx - w0 * 0.72, k0, z0], dtype=np.float32)
        p1 = np.array([bx + w0 * 0.72, k0, z0], dtype=np.float32)
        p2 = np.array([bx + w1 * 0.72, k1, z1], dtype=np.float32)
        p3 = np.array([bx - w1 * 0.72, k1, z1], dtype=np.float32)
        mb.add_quad(p0, p1, p2, p3, c_wood * 0.85, c_wood * 0.85, c_wood * 0.95, c_wood * 0.95, double_sided=True, uv_tile=TILE_WOOD_PLANKS)
    # Wooden thwarts & pair of resting oars
    for tz, tw in ((-1.1, 1.15), (0.05, 1.55), (1.15, 1.10)):
        mb.add_box((bx, 0.38, tz), (tw, 0.07, 0.30), c_wood, uv_tile=TILE_WOOD_PLANKS)
    mb.add_beam(np.array([bx - 0.30, 0.45, -1.55]), np.array([bx + 0.15, 0.48, 1.65]), 0.045, 0.045, c_wood * 1.15, uv_tile=TILE_WOOD_PLANKS)
    mb.add_beam(np.array([bx + 0.30, 0.45, -1.45]), np.array([bx - 0.10, 0.48, 1.55]), 0.045, 0.045, c_wood * 1.15, uv_tile=TILE_WOOD_PLANKS)
    # Mooring line from bow to stone bollard
    mb.add_beam(np.array([-0.62, 1.25, 1.95]), np.array([bx, 0.62, 2.25]), 0.03, 0.03, lin(0.68, 0.60, 0.44), uv_tile=TILE_WOOD_PLANKS)
    return mb


def build_b18_levant_papyrus_stork_marsh():
    """04 Levant / 05 Egypt / 08 Sahel: Hula papyrus brake & wading white storks (Ciconia ciconia)."""
    mb = MeshBuilder()
    rng = random.Random(1818)
    # Shallow marsh tussock + muddy rim
    add_organic_mound(
        mb, 0.0, 0.0, 2.40, 2.05, 0.22,
        lin(0.20, 0.22, 0.13), lin(0.32, 0.36, 0.18),
        uv_tile=TILE_GRANITE, segs=16, rings=3, seed=1801,
    )
    # Tall Cyperus papyrus stalks + feathery umbel crowns
    c_stalk = lin(0.24, 0.40, 0.16)
    c_umbel_in = lin(0.28, 0.46, 0.18)
    c_umbel_out = lin(0.52, 0.62, 0.26)
    for i in range(18):
        ang = rng.uniform(0.0, math.tau)
        r = rng.uniform(0.20, 1.35)
        sx = -0.55 + math.cos(ang) * r
        sz = -0.25 + math.sin(ang) * r * 0.85
        h = rng.uniform(1.85, 2.85)
        lean_x = rng.uniform(-0.22, 0.22)
        lean_z = rng.uniform(-0.22, 0.22)
        top = np.array([sx + lean_x, h, sz + lean_z], dtype=np.float32)
        mb.add_tube(
            [np.array([sx, 0.08, sz]), np.array([sx + lean_x * 0.45, h * 0.55, sz + lean_z * 0.45]), top],
            [0.032, 0.022, 0.014], [c_stalk * 0.85, c_stalk, c_stalk * 1.1], segs=5, uv_tile=TILE_WOOD_PLANKS,
        )
        # Feathery papyrus starburst crown
        mb.add_foliage_tuft(
            top, (0.42, 0.28, 0.42), top + np.array([0.0, 0.1, 0.0]),
            c_umbel_in, c_umbel_out, lin(0.64, 0.70, 0.30), rng, n_cards=4, uv_tile=TILE_ALDER_LEAF,
        )
    # 3 wading White Storks (Ciconia ciconia): long red legs, white plumage, black flight feathers, red bill
    c_red = lin(0.84, 0.24, 0.14)
    c_wht = lin(0.94, 0.93, 0.90)
    c_blk = lin(0.11, 0.11, 0.12)
    for stx, stz, syaw in ((1.05, 0.55, -0.7), (1.45, -0.35, 1.8), (0.45, 1.10, 0.4)):
        ca, sa = math.cos(syaw), math.sin(syaw)
        def xf(lx, ly, lz):
            return np.array([stx + lx * ca - lz * sa, 0.14 + ly, stz + lx * sa + lz * ca], dtype=np.float32)
        for lx in (-0.055, 0.055):
            mb.add_tube([xf(lx, 0.0, 0.0), xf(lx, 0.62, 0.0)], [0.015, 0.014], [c_red, c_red], segs=5, uv_tile=TILE_GRANITE)
        mb.add_tube(
            [xf(0.0, 0.66, -0.32), xf(0.0, 0.72, -0.05), xf(0.0, 0.76, 0.22)],
            [0.06, 0.15, 0.12], [c_blk, c_wht, c_wht], segs=7, uv_tile=TILE_BIRCH_BARK,
        )
        # Black folded primary wing accent
        mb.add_tube([xf(0.0, 0.72, -0.34), xf(0.0, 0.75, -0.08)], [0.07, 0.12], [c_blk, c_blk], segs=6, uv_tile=TILE_GRANITE)
        # Long curved white neck + head + long red bill
        mb.add_tube(
            [xf(0.0, 0.78, 0.18), xf(0.0, 1.06, 0.24), xf(0.0, 1.24, 0.28)],
            [0.06, 0.042, 0.052], [c_wht, c_wht, c_wht], segs=6, uv_tile=TILE_BIRCH_BARK,
        )
        mb.add_tube([xf(0.0, 1.24, 0.30), xf(0.0, 1.18, 0.54)], [0.026, 0.006], [c_red, c_red * 1.1], segs=5, uv_tile=TILE_GRANITE)
    return mb


def build_b19_sahel_termite_mound_grass():
    """08 Sahel Savanna: tall fluted Macrotermes laterite termite mound + forked Hyphaene doum palm."""
    mb = MeshBuilder()
    rng = random.Random(1919)
    c_lat_lo = lin(0.54, 0.30, 0.16)
    c_lat_hi = lin(0.74, 0.44, 0.24)
    # Laterite savanna mound base
    add_organic_mound(
        mb, -0.65, 0.0, 1.65, 1.45, 0.48,
        c_lat_lo, c_lat_hi, uv_tile=TILE_GRANITE, segs=16, rings=3, seed=1901,
    )
    # Multi-chimney cathedral termite mound (Macrotermes)
    spires = [
        (-0.65, 0.0, 3.35, 0.68, 0.12),
        (-1.18, 0.32, 2.25, 0.46, 0.09),
        (-0.18, -0.35, 1.95, 0.42, 0.09),
        (-0.82, -0.48, 1.55, 0.36, 0.08),
    ]
    for sx, sz, sh, r0, r1 in spires:
        mb.add_tube(
            [np.array([sx, 0.12, sz]), np.array([sx + 0.05, sh * 0.45, sz - 0.04]), np.array([sx - 0.03, sh, sz + 0.03])],
            [r0, r0 * 0.58, r1], [c_lat_lo, c_lat_hi * 0.94, c_lat_hi * 1.08], segs=8, uv_tile=TILE_GRANITE,
        )
    # Iconic Y-forked Sahel doum palm (Hyphaene thebaica) beside mound
    c_palm_tr = lin(0.46, 0.37, 0.28)
    base = np.array([1.25, 0.0, -0.25], dtype=np.float32)
    fork = np.array([1.35, 2.55, -0.15], dtype=np.float32)
    mb.add_tube([base, fork], [0.24, 0.17], [c_palm_tr * 0.85, c_palm_tr], segs=8, uv_tile=TILE_CONIFER_BARK)
    for dx, dz, h2 in ((-0.75, 0.45, 2.35), (0.85, -0.40, 2.65)):
        tip = fork + np.array([dx, h2, dz], dtype=np.float32)
        mb.add_tube([fork, fork + np.array([dx * 0.5, h2 * 0.52, dz * 0.5]), tip], [0.15, 0.12, 0.09], [c_palm_tr, c_palm_tr, c_palm_tr * 1.06], segs=7, uv_tile=TILE_CONIFER_BARK)
        # Fan-shaped palm crown
        for fi in range(9):
            ang = (fi / 9.0) * math.tau + rng.uniform(-0.1, 0.1)
            fwd = np.array([math.cos(ang), 0.0, math.sin(ang)], dtype=np.float32)
            add_foliage_blade_card(
                mb, tip, fwd, width=0.72, height=1.55, droop=0.55,
                color_base=lin(0.24, 0.36, 0.16), color_tip=lin(0.44, 0.54, 0.24),
                uv_tile=TILE_SPRUCE_FROND, segs=3,
            )
    # Golden savanna elephant grass tufts
    for gi in range(22):
        ang = rng.uniform(0.0, math.tau)
        r = rng.uniform(0.8, 2.3)
        orig = np.array([math.cos(ang) * r, 0.08, math.sin(ang) * r * 0.85], dtype=np.float32)
        add_foliage_blade_card(
            mb, orig, np.array([math.cos(ang + 0.6), 0.0, math.sin(ang + 0.6)], dtype=np.float32),
            width=0.09, height=rng.uniform(0.70, 1.25), droop=0.28,
            color_base=lin(0.44, 0.38, 0.18), color_tip=lin(0.76, 0.64, 0.30), uv_tile=TILE_ALDER_LEAF,
        )
    return mb


def build_b20_egypt_desert_dune_shrubs():
    """05 Egypt / 04 Levant: wind-rippled barchan sand ridge, weathered sandstone pillar & tamarisk."""
    mb = MeshBuilder()
    rng = random.Random(2020)
    c_sand_lo = lin(0.68, 0.53, 0.32)
    c_sand_hi = lin(0.84, 0.69, 0.44)
    c_stone = lin(0.76, 0.62, 0.42)
    # Sculpted crescent barchan dune ridge
    add_organic_mound(mb, 0.0, 0.0, 3.25, 1.75, 0.85, c_sand_lo, c_sand_hi, uv_tile=TILE_GRANITE, segs=20, rings=4, seed=2001)
    add_organic_mound(mb, 1.15, 0.45, 1.85, 1.15, 0.52, c_sand_lo * 0.94, c_sand_hi * 1.04, uv_tile=TILE_GRANITE, segs=16, rings=3, seed=2002)
    # Weathered ancient sandstone boundary stele / broken column leaning in dune
    mb.add_tube(
        [np.array([-1.05, 0.25, 0.15]), np.array([-0.92, 2.35, 0.05])],
        [0.34, 0.26], [c_stone * 0.84, c_stone * 1.06], segs=6, uv_tile=TILE_GRANITE,
    )
    add_icosphere_rock(mb, (-1.65, 0.38, 0.42), (0.58, 0.34, 0.48), 2005, c_stone, c_sand_hi, c_stone * 0.72, subdiv=2)
    # Gnarled desert tamarisk shrub anchored on lee slope
    c_bark = lin(0.38, 0.28, 0.20)
    crown_c = np.array([1.15, 1.25, -0.25], dtype=np.float32)
    for bi in range(6):
        ang = (bi / 6.0) * math.tau + 0.3
        p0 = np.array([1.10, 0.35, -0.25], dtype=np.float32)
        p1 = p0 + np.array([math.cos(ang) * 0.75, 0.65 + rng.uniform(0.0, 0.35), math.sin(ang) * 0.75], dtype=np.float32)
        mb.add_tube([p0, p1], [0.055, 0.018], [c_bark, c_bark * 1.08], segs=5, uv_tile=TILE_CONIFER_BARK)
        mb.add_foliage_tuft(
            p1, (0.68, 0.42, 0.68), crown_c,
            lin(0.28, 0.36, 0.22), lin(0.42, 0.50, 0.32), lin(0.56, 0.60, 0.40),
            rng, n_cards=4, uv_tile=TILE_BIRCH_LEAF,
        )
    return mb



def build_b21_finland_boardwalk_watchtower():
    """01 Finland / 06 Wadden: Nordic wetland timber duckboard boardwalk & birdwatching hide platform."""
    mb = MeshBuilder()
    rng = random.Random(2101)
    c_mud = lin(0.24, 0.22, 0.17)
    c_moss = lin(0.32, 0.38, 0.20)
    c_wood = lin(0.46, 0.37, 0.27)
    c_wood_dk = lin(0.32, 0.25, 0.18)
    c_roof = lin(0.26, 0.28, 0.30)

    # Low wet marsh hummock base
    add_organic_mound(mb, 0.0, 0.0, 3.6, 2.4, 0.28, c_mud, c_moss, uv_tile=TILE_GRANITE, segs=18, rings=3, seed=2102)

    # Duckboard boardwalk approach (left to platform)
    for pi in range(5):
        px = -2.85 + pi * 0.62
        mb.add_box((px, 0.26, -0.52), (0.14, 0.42, 0.14), c_wood_dk, uv_tile=TILE_WOOD_PLANKS)
        mb.add_box((px, 0.26, 0.52), (0.14, 0.42, 0.14), c_wood_dk, uv_tile=TILE_WOOD_PLANKS)
    mb.add_box((-1.55, 0.44, -0.45), (3.10, 0.10, 0.14), c_wood_dk, uv_tile=TILE_WOOD_PLANKS)
    mb.add_box((-1.55, 0.44, 0.45), (3.10, 0.10, 0.14), c_wood_dk, uv_tile=TILE_WOOD_PLANKS)
    for bi in range(11):
        bx = -2.95 + bi * 0.28
        mb.add_box((bx, 0.52, 0.0), (0.22, 0.06, 1.24), c_wood * (0.94 + 0.10 * (bi % 2)), uv_tile=TILE_WOOD_PLANKS)

    # Elevated birdwatching hide platform (right)
    cx = 1.25
    for sx in (-0.95, 0.95):
        for sz in (-0.95, 0.95):
            mb.add_box((cx + sx, 1.55, sz), (0.16, 3.10, 0.16), c_wood_dk, uv_tile=TILE_WOOD_PLANKS)
    # Platform floor deck
    mb.add_box((cx, 1.18, 0.0), (2.20, 0.14, 2.20), c_wood, uv_tile=TILE_WOOD_PLANKS)
    # Wooden safety railing & observation wall (front viewing slit)
    mb.add_box((cx, 1.75, 0.98), (2.15, 0.92, 0.10), c_wood * 0.92, uv_tile=TILE_WOOD_PLANKS)
    mb.add_box((cx, 1.75, -0.98), (2.15, 0.92, 0.10), c_wood * 0.88, uv_tile=TILE_WOOD_PLANKS)
    mb.add_box((cx + 0.98, 1.75, 0.0), (0.10, 0.92, 2.05), c_wood * 0.90, uv_tile=TILE_WOOD_PLANKS)
    # Sloped shelter roof (2 stepped beams)
    mb.add_box((cx, 3.12, -0.32), (2.45, 0.12, 1.35), c_roof, uv_tile=TILE_WOOD_PLANKS)
    mb.add_box((cx, 3.00, 0.42), (2.45, 0.12, 1.25), c_roof * 1.08, uv_tile=TILE_WOOD_PLANKS)

    # Tall Nordic coastal reed clumps around pilings
    for ri in range(26):
        ang = rng.uniform(0.0, math.tau)
        rx = rng.uniform(1.1, 3.3) * math.cos(ang)
        rz = rng.uniform(0.9, 2.1) * math.sin(ang)
        if -0.7 < rz < 0.7 and rx < 0.2:
            continue
        add_foliage_blade_card(
            mb, np.array([rx, 0.14, rz], dtype=np.float32),
            np.array([math.cos(ang), 0.0, math.sin(ang)], dtype=np.float32),
            width=0.11, height=rng.uniform(0.95, 1.65), droop=0.20,
            color_base=lin(0.28, 0.36, 0.18), color_tip=lin(0.62, 0.56, 0.30),
            uv_tile=TILE_ALDER_LEAF,
        )
    return mb


def _add_reindeer(mb, cx, cy, cz, yaw_rad, scale=1.0, grazing=False):
    c_body = lin(0.46, 0.42, 0.36)
    c_ruff = lin(0.76, 0.74, 0.68)
    c_leg = lin(0.28, 0.24, 0.20)
    c_antler = lin(0.62, 0.56, 0.44)
    cy_y, sy_y = math.cos(yaw_rad), math.sin(yaw_rad)

    def xf(lx, ly, lz):
        return np.array([cx + (lx * cy_y - lz * sy_y) * scale, cy + ly * scale, cz + (lx * sy_y + lz * cy_y) * scale], dtype=np.float32)

    # Torso
    mb.add_tube([xf(-0.62, 1.02, 0.0), xf(0.0, 1.06, 0.0), xf(0.58, 1.10, 0.0)], [0.22 * scale, 0.28 * scale, 0.24 * scale], [c_body, c_body * 1.04, c_ruff], segs=8, uv_tile=TILE_BIRCH_BARK)
    # 4 legs
    for lx in (-0.48, 0.44):
        for lz in (-0.15, 0.15):
            mb.add_tube([xf(lx, 0.0, lz), xf(lx * 0.96, 0.52, lz), xf(lx, 1.00, lz)], [0.042 * scale, 0.052 * scale, 0.075 * scale], [c_leg, c_leg, c_body], segs=6, uv_tile=TILE_CONIFER_BARK)
    # Neck + Head
    if grazing:
        p_neck = xf(0.88, 0.72, 0.0)
        p_head = xf(1.16, 0.48, 0.0)
        p_crown = xf(0.96, 0.78, 0.0)
    else:
        p_neck = xf(0.82, 1.48, 0.0)
        p_head = xf(1.16, 1.44, 0.0)
        p_crown = xf(0.92, 1.56, 0.0)
    mb.add_tube([xf(0.52, 1.12, 0.0), p_neck, p_head], [0.16 * scale, 0.13 * scale, 0.075 * scale], [c_ruff, c_ruff, c_body], segs=7, uv_tile=TILE_BIRCH_BARK)
    # Curved branched reindeer antlers
    for side in (-1.0, 1.0):
        a1 = p_crown + np.array([(-0.08 * cy_y - side * 0.22 * sy_y) * scale, 0.36 * scale, (-0.08 * sy_y + side * 0.22 * cy_y) * scale], dtype=np.float32)
        a2 = p_crown + np.array([(-0.28 * cy_y - side * 0.42 * sy_y) * scale, 0.68 * scale, (-0.28 * sy_y + side * 0.42 * cy_y) * scale], dtype=np.float32)
        a3 = p_crown + np.array([(0.16 * cy_y - side * 0.30 * sy_y) * scale, 0.78 * scale, (0.16 * sy_y + side * 0.30 * cy_y) * scale], dtype=np.float32)
        mb.add_tube([p_crown, a1, a2, a3], [0.026 * scale, 0.022 * scale, 0.018 * scale, 0.010 * scale], [c_antler] * 4, segs=5, uv_tile=TILE_BIRCH_BARK)
        # Brow tine
        bt = p_crown + np.array([(0.24 * cy_y - side * 0.10 * sy_y) * scale, 0.22 * scale, (0.24 * sy_y + side * 0.10 * cy_y) * scale], dtype=np.float32)
        mb.add_tube([a1, bt], [0.018 * scale, 0.010 * scale], [c_antler, c_antler], segs=4, uv_tile=TILE_BIRCH_BARK)


def build_b22_tundra_reindeer_herd_antlers():
    """02 Tundra: Arctic permafrost frost hummock, lichen boulders & pair of grazing reindeer."""
    mb = MeshBuilder()
    rng = random.Random(2201)
    c_peat = lin(0.32, 0.28, 0.22)
    c_lichen = lin(0.62, 0.64, 0.50)
    c_rock = lin(0.42, 0.44, 0.46)

    add_organic_mound(mb, 0.0, 0.0, 3.1, 2.3, 0.42, c_peat, c_lichen, uv_tile=TILE_GRANITE, segs=18, rings=4, seed=2202)
    add_icosphere_rock(mb, (-1.45, 0.38, -0.65), (0.72, 0.42, 0.58), 2203, c_rock, c_lichen, c_peat, subdiv=2)
    add_icosphere_rock(mb, (1.55, 0.32, 0.72), (0.58, 0.32, 0.48), 2204, c_rock * 0.92, c_lichen, c_peat, subdiv=2)

    # Two reindeer: one vigilant, one grazing lichen
    _add_reindeer(mb, -0.45, 0.32, 0.15, 0.35, scale=1.02, grazing=False)
    _add_reindeer(mb, 0.95, 0.28, -0.35, -2.15, scale=0.90, grazing=True)

    # Low rust-red autumn dwarf birch / Arctic willow tufts
    for ti in range(12):
        ang = rng.uniform(0.0, math.tau)
        r = rng.uniform(1.1, 2.4)
        orig = np.array([math.cos(ang) * r, 0.24, math.sin(ang) * r * 0.75], dtype=np.float32)
        add_foliage_blade_card(
            mb, orig, np.array([math.cos(ang + 0.5), 0.0, math.sin(ang + 0.5)], dtype=np.float32),
            width=0.22, height=rng.uniform(0.28, 0.52), droop=0.35,
            color_base=lin(0.46, 0.22, 0.14), color_tip=lin(0.68, 0.34, 0.16), uv_tile=TILE_BIRCH_LEAF,
        )
    return mb


def build_b23_adriatic_limestone_chapel_arch():
    """03 Adriatic / 04 Levant: sun-bleached Dalmatian limestone ruin arch & wild Mediterranean shrubs."""
    mb = MeshBuilder()
    rng = random.Random(2301)
    c_stone = lin(0.76, 0.73, 0.65)
    c_stone_dk = lin(0.56, 0.53, 0.47)
    c_terra = lin(0.68, 0.34, 0.22)

    # Karst limestone platform plinth
    add_organic_mound(mb, 0.0, 0.0, 3.2, 2.0, 0.30, c_stone_dk, c_stone * 0.92, uv_tile=TILE_GRANITE, segs=16, rings=3, seed=2302)

    # Twin weathered stone piers
    mb.add_box((-1.32, 1.35, 0.0), (0.68, 2.35, 0.72), c_stone, uv_tile=TILE_GRANITE)
    mb.add_box((1.32, 1.35, 0.0), (0.68, 2.35, 0.72), c_stone * 0.96, uv_tile=TILE_GRANITE)
    # Extending crumbling side terrace wall
    mb.add_box((-2.25, 0.85, 0.0), (1.25, 1.25, 0.56), c_stone * 0.94, uv_tile=TILE_GRANITE)
    mb.add_box((2.15, 0.68, 0.0), (1.05, 0.92, 0.54), c_stone_dk * 1.12, uv_tile=TILE_GRANITE)

    # Semicircular limestone arch (9 voussoirs bridging -1.25..+1.25)
    arch_r = 1.28
    arch_cy = 2.42
    for vi in range(9):
        a = math.pi * (0.06 + 0.88 * (vi / 8.0))
        vx = math.cos(a) * arch_r
        vy = arch_cy + math.sin(a) * arch_r
        # Slight alternating stone warmth
        col = c_stone * (0.92 + 0.12 * (vi % 2))
        mb.add_box((vx, vy, 0.0), (0.52, 0.42, 0.66), col, uv_tile=TILE_GRANITE)
    # Top cornice & weathered terracotta tile cap fragments
    mb.add_box((-1.32, 2.65, 0.0), (0.78, 0.22, 0.80), c_terra, uv_tile=TILE_WOOD_PLANKS)
    mb.add_box((1.32, 2.65, 0.0), (0.78, 0.22, 0.80), c_terra * 0.92, uv_tile=TILE_WOOD_PLANKS)
    mb.add_box((0.0, arch_cy + arch_r + 0.24, 0.0), (1.15, 0.24, 0.74), c_stone * 1.04, uv_tile=TILE_GRANITE)

    # Fallen stone blocks + aromatic Mediterranean shrub cluster
    add_icosphere_rock(mb, (0.65, 0.35, 0.95), (0.48, 0.28, 0.38), 2305, c_stone, c_stone_dk, c_stone_dk, subdiv=2)
    crown_c = np.array([-2.15, 1.55, 0.55], dtype=np.float32)
    for si in range(4):
        ang = (si / 4.0) * math.tau + 0.4
        p1 = np.array([-2.15 + math.cos(ang) * 0.45, 1.25 + 0.25 * (si % 2), 0.55 + math.sin(ang) * 0.45], dtype=np.float32)
        mb.add_foliage_tuft(
            p1, (0.58, 0.46, 0.58), crown_c,
            lin(0.18, 0.28, 0.14), lin(0.28, 0.40, 0.20), lin(0.42, 0.52, 0.28),
            rng, n_cards=4, uv_tile=TILE_BIRCH_LEAF,
        )
    return mb


def build_b24_egypt_oasis_well_shaduf():
    """05 Egypt / 08 Sahel: mudbrick desert oasis well, counterweighted wooden shaduf & amphorae."""
    mb = MeshBuilder()
    rng = random.Random(2401)
    c_sand = lin(0.76, 0.62, 0.40)
    c_mud = lin(0.64, 0.50, 0.34)
    c_wood = lin(0.36, 0.25, 0.16)
    c_terra = lin(0.68, 0.36, 0.22)
    c_water = lin(0.10, 0.26, 0.32)

    # Oasis sand-clay mound
    add_organic_mound(mb, 0.0, 0.0, 3.0, 2.2, 0.30, c_sand, c_mud * 1.12, uv_tile=TILE_GRANITE, segs=18, rings=3, seed=2402)

    # Circular mudbrick well wall (8 thick curved segments around (-0.65, 0.0))
    wx, wz = -0.65, 0.0
    well_r = 0.85
    for wi in range(10):
        a = (wi / 10.0) * math.tau
        mb.add_box((wx + math.cos(a) * well_r, 0.62, wz + math.sin(a) * well_r), (0.54, 0.82, 0.34), c_mud * (0.94 + 0.10 * (wi % 2)), uv_tile=TILE_GRANITE)
    # Shimmering oasis water inside well
    mb.add_tube([np.array([wx, 0.52, wz]), np.array([wx, 0.58, wz])], [0.74, 0.74], [c_water, c_water * 1.18], segs=12, uv_tile=TILE_GRANITE)

    # Twin forked wooden shaduf uprights
    px, pz = 0.85, 0.0
    mb.add_tube([np.array([px, 0.18, pz - 0.38]), np.array([px, 2.35, pz - 0.32])], [0.10, 0.075], [c_wood, c_wood * 1.06], segs=6, uv_tile=TILE_CONIFER_BARK)
    mb.add_tube([np.array([px, 0.18, pz + 0.38]), np.array([px, 2.35, pz + 0.32])], [0.10, 0.075], [c_wood, c_wood * 1.06], segs=6, uv_tile=TILE_CONIFER_BARK)
    # Crossbar pivot
    mb.add_tube([np.array([px, 2.22, pz - 0.42]), np.array([px, 2.22, pz + 0.42])], [0.06, 0.06], [c_wood, c_wood], segs=6, uv_tile=TILE_CONIFER_BARK)
    # Long angled counterweighted shaduf lever pole
    p_back = np.array([2.25, 1.48, 0.0], dtype=np.float32)
    p_front = np.array([-0.75, 3.05, 0.0], dtype=np.float32)
    mb.add_tube([p_back, np.array([px, 2.24, 0.0]), p_front], [0.085, 0.070, 0.045], [c_wood, c_wood, c_wood * 1.1], segs=6, uv_tile=TILE_CONIFER_BARK)
    # Dried-mud counterweight ball at back end
    add_icosphere_rock(mb, (2.22, 1.38, 0.0), (0.34, 0.30, 0.32), 2405, c_mud * 0.82, c_mud, c_mud * 0.72, subdiv=2)
    # Suspended rope & bucket hanging over well
    mb.add_tube([p_front, np.array([-0.75, 1.35, 0.0])], [0.018, 0.018], [lin(0.68, 0.58, 0.42)] * 2, segs=4, uv_tile=TILE_WOOD_PLANKS)
    mb.add_tube([np.array([-0.75, 1.08, 0.0]), np.array([-0.75, 1.36, 0.0])], [0.16, 0.20], [c_wood * 0.85, c_wood], segs=8, uv_tile=TILE_WOOD_PLANKS)

    # Terracotta water amphorae beside well
    for ax, az, sc in [(-1.65, 0.65, 1.0), (-1.28, 0.95, 0.82)]:
        mb.add_tube(
            [np.array([ax, 0.22, az]), np.array([ax, 0.48 * sc + 0.20, az]), np.array([ax, 0.78 * sc + 0.20, az]), np.array([ax, 0.92 * sc + 0.20, az])],
            [0.12 * sc, 0.24 * sc, 0.09 * sc, 0.13 * sc], [c_terra * 0.85, c_terra, c_terra * 1.05, c_terra], segs=8, uv_tile=TILE_GRANITE,
        )
    # Young date-palm shoots beside oasis moisture
    for fi in range(8):
        ang = (fi / 8.0) * math.tau + 0.2
        add_foliage_blade_card(
            mb, np.array([0.45, 0.28, 1.15], dtype=np.float32),
            np.array([math.cos(ang), 0.0, math.sin(ang)], dtype=np.float32),
            width=0.36, height=1.25, droop=0.45,
            color_base=lin(0.22, 0.36, 0.16), color_tip=lin(0.40, 0.54, 0.24), uv_tile=TILE_SPRUCE_FROND, segs=3,
        )
    return mb


def build_b25_alpine_valais_stadel_barn():
    """07 Alpine: traditional Swiss Valais larch-wood stadel hay barn on mouse-plate stone stilts."""
    mb = MeshBuilder()
    c_stone = lin(0.56, 0.58, 0.60)
    c_larch = lin(0.32, 0.23, 0.16)
    c_larch_lt = lin(0.42, 0.31, 0.22)
    c_slate = lin(0.30, 0.32, 0.36)
    c_grass = lin(0.28, 0.38, 0.20)

    # Alpine meadow foundation mound
    add_organic_mound(mb, 0.0, 0.0, 3.2, 2.5, 0.30, c_grass, c_stone * 0.85, uv_tile=TILE_GRANITE, segs=16, rings=3, seed=2501)
    # Dry-stone base plinth
    mb.add_box((0.0, 0.45, 0.0), (2.75, 0.55, 2.15), c_stone, uv_tile=TILE_GRANITE)

    # 4 short wooden stilts + wide rounded slate "mouse-plates" (Mäuseplatten)
    for sx in (-1.05, 1.05):
        for sz in (-0.82, 0.82):
            mb.add_box((sx, 0.95, sz), (0.28, 0.48, 0.28), c_larch, uv_tile=TILE_CONIFER_BARK)
            mb.add_tube([np.array([sx, 1.16, sz]), np.array([sx, 1.24, sz])], [0.38, 0.36], [c_slate * 1.25, c_slate * 1.32], segs=10, uv_tile=TILE_GRANITE)

    # Stacked dark weathered larch-wood log body (with protruding corner log ends)
    mb.add_box((0.0, 2.18, 0.0), (2.85, 1.85, 2.25), c_larch, uv_tile=TILE_WOOD_PLANKS)
    for ly in (1.42, 1.82, 2.22, 2.62, 2.98):
        mb.add_box((0.0, ly, -1.16), (3.18, 0.16, 0.16), c_larch_lt, uv_tile=TILE_CONIFER_BARK)
        mb.add_box((0.0, ly, 1.16), (3.18, 0.16, 0.16), c_larch_lt, uv_tile=TILE_CONIFER_BARK)
        mb.add_box((-1.46, ly, 0.0), (0.16, 0.16, 2.58), c_larch_lt * 0.94, uv_tile=TILE_CONIFER_BARK)
        mb.add_box((1.46, ly, 0.0), (0.16, 0.16, 2.58), c_larch_lt * 0.94, uv_tile=TILE_CONIFER_BARK)
    # Barn loft door
    mb.add_box((0.0, 2.02, 1.16), (0.76, 1.18, 0.12), c_larch * 0.72, uv_tile=TILE_WOOD_PLANKS)

    # Steep pitched stone-shingle gable roof (stepped horizontal slabs for crisp silhouette)
    for ri in range(6):
        frac = ri / 5.0
        ry = 3.16 + frac * 1.12
        rz_span = 2.95 * (1.0 - frac * 0.86)
        mb.add_box((0.0, ry, 0.0), (3.45, 0.22, rz_span), c_slate * (0.94 + 0.14 * frac), uv_tile=TILE_GRANITE)
    # Ridge beam
    mb.add_box((0.0, 4.35, 0.0), (3.62, 0.16, 0.20), c_larch_lt, uv_tile=TILE_CONIFER_BARK)
    return mb


def build_b26_sahel_floodplain_heron_pirogue():
    """08 Sahel / 04 Levant: Inner Niger Delta wooden pirogue canoe, mudbank pool & wading egrets."""
    mb = MeshBuilder()
    rng = random.Random(2601)
    c_ochre = lin(0.64, 0.42, 0.24)
    c_ochre_dk = lin(0.46, 0.28, 0.16)
    c_water = lin(0.18, 0.28, 0.24)
    c_hull = lin(0.36, 0.24, 0.15)
    c_stripe = lin(0.16, 0.34, 0.56)
    c_white = lin(0.95, 0.94, 0.90)
    c_beak = lin(0.88, 0.62, 0.16)

    # Cracked Sahel clay bank + shallow floodplain pool
    add_organic_mound(mb, -0.35, 0.0, 3.2, 2.2, 0.26, c_ochre_dk, c_ochre, uv_tile=TILE_GRANITE, segs=18, rings=3, seed=2602)
    mb.add_tube([np.array([0.85, 0.14, 0.35]), np.array([0.85, 0.18, 0.35])], [1.35, 1.35], [c_water, c_water * 1.15], segs=14, uv_tile=TILE_GRANITE)

    # Narrow wooden pirogue dugout canoe angled on mudbank
    stations = [
        (-2.15, 0.48, 0.08),
        (-1.35, 0.26, 0.34),
        (-0.25, 0.22, 0.42),
        (0.85, 0.24, 0.36),
        (1.85, 0.44, 0.08),
    ]
    for side in (-1.0, 1.0):
        pts_lo = [np.array([x, y, side * w * 0.68 - 0.55], dtype=np.float32) for x, y, w in stations]
        pts_hi = [np.array([x, y + 0.26, side * w - 0.55], dtype=np.float32) for x, y, w in stations]
        mb.add_tube(pts_lo, [0.06, 0.10, 0.11, 0.10, 0.06], [c_hull] * 5, segs=5, uv_tile=TILE_WOOD_PLANKS)
        mb.add_tube(pts_hi, [0.05, 0.07, 0.075, 0.07, 0.05], [c_stripe] * 5, segs=5, uv_tile=TILE_WOOD_PLANKS)
    # Canoe floor & thwarts + poling oar
    mb.add_box((-0.15, 0.24, -0.55), (2.85, 0.08, 0.56), c_hull * 0.85, uv_tile=TILE_WOOD_PLANKS)
    for tx in (-0.95, 0.0, 0.85):
        mb.add_box((tx, 0.42, -0.55), (0.20, 0.06, 0.68), lin(0.54, 0.38, 0.24), uv_tile=TILE_WOOD_PLANKS)
    mb.add_tube([np.array([-1.45, 0.48, -0.35]), np.array([1.25, 0.54, -0.78])], [0.032, 0.028], [lin(0.62, 0.48, 0.30)] * 2, segs=5, uv_tile=TILE_WOOD_PLANKS)

    # 2 slender white wading egrets/herons in the shallow floodplain pool
    for ex, ez, yaw in [(0.75, 0.55, 0.6), (1.42, 0.15, -1.8)]:
        cy_e, sy_e = math.cos(yaw), math.sin(yaw)
        # Long slender dark legs
        for lo in (-0.05, 0.05):
            mb.add_tube([np.array([ex, 0.16, ez + lo]), np.array([ex, 0.72, ez + lo])], [0.015, 0.018], [lin(0.18, 0.18, 0.16)] * 2, segs=4, uv_tile=TILE_CONIFER_BARK)
        # Graceful white body + S-curved neck + sharp yellow beak
        mb.add_tube([np.array([ex - 0.18 * cy_e, 0.74, ez - 0.18 * sy_e]), np.array([ex + 0.16 * cy_e, 0.80, ez + 0.16 * sy_e])], [0.09, 0.11], [c_white, c_white], segs=7, uv_tile=TILE_BIRCH_BARK)
        p_nk = np.array([ex + 0.24 * cy_e, 1.12, ez + 0.24 * sy_e], dtype=np.float32)
        p_hd = np.array([ex + 0.32 * cy_e, 1.24, ez + 0.32 * sy_e], dtype=np.float32)
        p_bk = np.array([ex + 0.52 * cy_e, 1.20, ez + 0.52 * sy_e], dtype=np.float32)
        mb.add_tube([np.array([ex + 0.14 * cy_e, 0.82, ez + 0.14 * sy_e]), p_nk, p_hd], [0.045, 0.032, 0.042], [c_white] * 3, segs=6, uv_tile=TILE_BIRCH_BARK)
        mb.add_tube([p_hd, p_bk], [0.022, 0.005], [c_beak, c_beak], segs=4, uv_tile=TILE_WOOD_PLANKS)

    # Floodplain reeds along bank edge
    for ri in range(18):
        ang = rng.uniform(0.0, math.tau)
        rx = -1.65 + math.cos(ang) * rng.uniform(0.3, 1.1)
        rz = 0.65 + math.sin(ang) * rng.uniform(0.3, 0.9)
        add_foliage_blade_card(
            mb, np.array([rx, 0.18, rz], dtype=np.float32),
            np.array([math.cos(ang), 0.0, math.sin(ang)], dtype=np.float32),
            width=0.10, height=rng.uniform(0.85, 1.45), droop=0.26,
            color_base=lin(0.34, 0.38, 0.18), color_tip=lin(0.66, 0.58, 0.28), uv_tile=TILE_ALDER_LEAF,
        )
    return mb


def build_b27_alpine_glacial_moraine_ridge():
    """07 Alpine / 02 Tundra: jagged granite moraine ridge outcrop, snow pockets & Krummholz dwarf pine."""
    mb = MeshBuilder()
    rng = random.Random(2701)
    c_gran = lin(0.46, 0.48, 0.52)
    c_gran_dk = lin(0.28, 0.30, 0.35)
    c_snow = lin(0.90, 0.93, 0.97)
    c_bark = lin(0.30, 0.22, 0.16)

    # Wide scree/moraine base apron
    add_organic_mound(mb, 0.0, 0.0, 4.4, 2.8, 0.72, c_gran_dk, c_gran, uv_tile=TILE_GRANITE, segs=18, rings=4, seed=2702)
    # Three jagged tiered granite crag spires along ridge axis
    add_icosphere_rock(mb, (-1.45, 1.55, -0.15), (1.35, 1.85, 1.05), 2703, c_gran, c_snow, c_gran_dk, subdiv=2)
    add_icosphere_rock(mb, (0.35, 2.15, 0.10), (1.55, 2.45, 1.18), 2704, c_gran * 1.05, c_snow, c_gran_dk, subdiv=2)
    add_icosphere_rock(mb, (2.05, 1.25, -0.25), (1.25, 1.45, 0.95), 2705, c_gran * 0.94, c_snow, c_gran_dk, subdiv=2)
    # Snow-packed drift pocket in lee of crag
    add_organic_mound(mb, -0.35, 0.72, 1.95, 1.05, 0.48, c_snow * 0.88, c_snow, uv_tile=TILE_GRANITE, segs=14, rings=3, seed=2706)
    # Wind-twisted Krummholz dwarf mountain pine clinging to lower scree
    p0 = np.array([-2.35, 0.45, 0.75], dtype=np.float32)
    p1 = np.array([-1.95, 1.05, 1.10], dtype=np.float32)
    p2 = np.array([-1.45, 1.38, 1.35], dtype=np.float32)
    mb.add_tube([p0, p1, p2], [0.14, 0.09, 0.04], [c_bark, c_bark, c_bark * 1.1], segs=6, uv_tile=TILE_CONIFER_BARK)
    mb.add_foliage_tuft(
        p2, (1.15, 0.62, 0.95), p2 + np.array([0.0, 0.25, 0.0]),
        lin(0.10, 0.20, 0.11), lin(0.16, 0.28, 0.16), lin(0.24, 0.36, 0.20),
        rng, n_cards=6, uv_tile=TILE_SPRUCE_FROND,
    )
    return mb


def build_b28_adriatic_karst_sea_cliff_arch():
    """03 Adriatic / 04 Levant: layered pale Dalmatian karst limestone cliff spur with natural sea-arch."""
    mb = MeshBuilder()
    rng = random.Random(2801)
    c_lime = lin(0.80, 0.77, 0.69)
    c_lime_dk = lin(0.56, 0.54, 0.48)
    c_ochre = lin(0.68, 0.60, 0.46)

    # Stepped karst terrace base
    add_organic_mound(mb, 0.0, 0.0, 4.3, 2.5, 0.45, c_lime_dk, c_lime, uv_tile=TILE_GRANITE, segs=18, rings=3, seed=2802)
    # Left & right stratified sea-cliff buttresses
    for yi, (w_l, w_r, col) in enumerate([(1.65, 1.35, c_lime_dk), (1.45, 1.20, c_lime), (1.28, 1.05, c_ochre), (1.18, 0.98, c_lime * 1.04)]):
        by = 0.55 + yi * 0.68
        mb.add_box((-1.85, by, 0.0), (w_l, 0.66, 1.65 - yi * 0.10), col, uv_tile=TILE_GRANITE)
        mb.add_box((1.95, by, 0.0), (w_r, 0.66, 1.45 - yi * 0.08), col * 0.96, uv_tile=TILE_GRANITE)
    # Natural wave-cut limestone bridge spanning the sea-arch
    mb.add_box((0.05, 3.12, 0.0), (4.65, 0.68, 1.38), c_lime, uv_tile=TILE_GRANITE)
    mb.add_box((-0.25, 3.68, -0.08), (3.45, 0.52, 1.15), c_lime * 1.05, uv_tile=TILE_GRANITE)
    add_icosphere_rock(mb, (-1.35, 3.85, 0.05), (1.05, 0.55, 0.78), 2805, c_lime, c_ochre, c_lime_dk, subdiv=2)
    # Clinging Mediterranean maquis scrub on top of the limestone arch
    for mx, my, mz in [(-0.85, 4.05, 0.15), (0.65, 3.88, -0.10), (2.10, 3.05, 0.20)]:
        center = np.array([mx, my, mz], dtype=np.float32)
        mb.add_foliage_tuft(
            center, (0.85, 0.48, 0.78), center + np.array([0.0, 0.25, 0.0]),
            lin(0.16, 0.26, 0.14), lin(0.26, 0.38, 0.20), lin(0.38, 0.48, 0.26),
            rng, n_cards=5, uv_tile=TILE_BIRCH_LEAF,
        )
    return mb


def build_b29_wadden_tidal_creek_sluice():
    """06 Wadden / 01 Finland: intertidal saltmarsh creek bend, timber sluice gate & Salicornia carpet."""
    mb = MeshBuilder()
    rng = random.Random(2901)
    c_silt = lin(0.28, 0.26, 0.22)
    c_marsh = lin(0.30, 0.36, 0.22)
    c_water = lin(0.14, 0.24, 0.26)
    c_wood = lin(0.36, 0.29, 0.21)
    c_wood_wet = lin(0.22, 0.18, 0.14)

    # Twin saltmarsh silt banks flanking a central tidal creek channel
    add_organic_mound(mb, -1.75, 0.0, 1.85, 2.55, 0.58, c_silt, c_marsh, uv_tile=TILE_GRANITE, segs=16, rings=3, seed=2902)
    add_organic_mound(mb, 1.75, 0.0, 1.85, 2.55, 0.58, c_silt, c_marsh, uv_tile=TILE_GRANITE, segs=16, rings=3, seed=2903)
    # Shimmering tidal creek water strip running through the middle
    mb.add_box((0.0, 0.10, 0.0), (1.35, 0.06, 4.45), c_water, uv_tile=TILE_GRANITE)

    # Weathered timber drainage sluice bridge & vertical gate posts spanning the creek
    for sx in (-0.82, 0.82):
        for sz in (-0.65, 0.65):
            mb.add_box((sx, 0.88, sz), (0.18, 1.75, 0.18), c_wood_wet, uv_tile=TILE_WOOD_PLANKS)
    # Cross footbridge & sluice gate boards
    mb.add_box((0.0, 0.92, 0.0), (2.35, 0.12, 1.15), c_wood, uv_tile=TILE_WOOD_PLANKS)
    mb.add_box((0.0, 0.58, -0.58), (1.55, 0.72, 0.12), c_wood_wet * 1.12, uv_tile=TILE_WOOD_PLANKS)
    # Sluice wheel / hand-crank top beam
    mb.add_box((0.0, 1.72, -0.62), (1.95, 0.16, 0.16), c_wood * 1.06, uv_tile=TILE_WOOD_PLANKS)
    mb.add_tube([np.array([0.0, 0.85, -0.58]), np.array([0.0, 2.08, -0.58])], [0.055, 0.055], [lin(0.32, 0.34, 0.36)] * 2, segs=6, uv_tile=TILE_GRANITE)

    # Salicornia glasswort & Spartina cordgrass tufts colonizing both banks
    for gi in range(28):
        side = -1.0 if gi % 2 == 0 else 1.0
        gx = side * rng.uniform(0.95, 2.95)
        gz = rng.uniform(-2.05, 2.05)
        add_foliage_blade_card(
            mb, np.array([gx, 0.32, gz], dtype=np.float32),
            np.array([math.cos(gi * 1.3), 0.0, math.sin(gi * 1.3)], dtype=np.float32),
            width=0.14, height=rng.uniform(0.38, 0.78), droop=0.22,
            color_base=lin(0.24, 0.36, 0.18), color_tip=lin(0.56, 0.36, 0.20), uv_tile=TILE_ALDER_LEAF,
        )
    return mb


def build_b30_egypt_red_sea_coral_headland():
    """05 Egypt / 04 Levant: wind-carved stratified Nubian sandstone yardang mesa & desert boulders."""
    mb = MeshBuilder()
    c_sand = lin(0.80, 0.65, 0.42)
    c_ochre = lin(0.72, 0.48, 0.28)
    c_sienna = lin(0.58, 0.34, 0.20)
    c_pale = lin(0.86, 0.74, 0.52)

    # Sand drift apron around mesa base
    add_organic_mound(mb, 0.0, 0.0, 4.4, 2.6, 0.55, c_sand, c_ochre, uv_tile=TILE_GRANITE, segs=18, rings=3, seed=3001)
    # Stratified wind-sculpted Nubian sandstone yardang tiers (undercut wind-eroded profile)
    tiers = [
        (0.0, 0.85, 0.0, 5.4, 0.62, 2.4, c_ochre),
        (-0.15, 1.48, 0.05, 4.4, 0.64, 1.9, c_sienna),
        (-0.25, 2.10, 0.0, 4.8, 0.58, 2.1, c_pale),
        (-0.45, 2.68, -0.05, 3.6, 0.56, 1.65, c_ochre * 1.08),
        (-0.65, 3.22, -0.08, 2.5, 0.48, 1.25, c_sand * 1.04),
    ]
    for tx, ty, tz, sx, sy, sz, col in tiers:
        mb.add_box((tx, ty, tz), (sx, sy, sz), col, uv_tile=TILE_GRANITE)
    # Companion wind-carved mushroom hoodoo rock & dry wadi talus
    add_icosphere_rock(mb, (2.35, 0.95, 0.55), (0.85, 1.15, 0.72), 3005, c_ochre, c_pale, c_sienna, subdiv=2)
    add_icosphere_rock(mb, (-2.55, 0.52, 0.82), (0.72, 0.42, 0.58), 3006, c_sienna, c_ochre, c_sienna * 0.8, subdiv=2)
    return mb


def build_b31_sahel_inselberg_granite_kopje():
    """08 Sahel / 05 Egypt: ancient sun-baked African granite inselberg kopje boulder dome & savanna scrub."""
    mb = MeshBuilder()
    rng = random.Random(3101)
    c_soil = lin(0.62, 0.40, 0.22)
    c_kopje = lin(0.56, 0.45, 0.34)
    c_kopje_hi = lin(0.72, 0.58, 0.42)
    c_kopje_dk = lin(0.36, 0.28, 0.22)

    # Red-ochre Sahel laterite apron
    add_organic_mound(mb, 0.0, 0.0, 4.2, 3.2, 0.52, c_soil * 0.85, c_soil, uv_tile=TILE_GRANITE, segs=18, rings=3, seed=3102)
    # Iconic stacked rounded exfoliation granite kopje boulders
    add_icosphere_rock(mb, (-0.45, 1.35, 0.05), (2.25, 1.55, 1.75), 3103, c_kopje, c_kopje_hi, c_kopje_dk, subdiv=2)
    add_icosphere_rock(mb, (1.45, 0.98, -0.45), (1.35, 1.05, 1.20), 3104, c_kopje * 0.95, c_kopje_hi, c_kopje_dk, subdiv=2)
    add_icosphere_rock(mb, (-0.85, 2.55, -0.15), (1.25, 0.92, 1.05), 3105, c_kopje_hi * 0.94, c_kopje_hi, c_kopje, subdiv=2)
    add_icosphere_rock(mb, (0.45, 2.15, 0.65), (0.95, 0.72, 0.82), 3106, c_kopje, c_kopje_hi, c_kopje_dk, subdiv=2)

    # Rock-crevice acacia sapling sprouting from kopje cleft
    p0 = np.array([0.85, 1.65, 0.25], dtype=np.float32)
    p1 = np.array([1.25, 2.55, 0.45], dtype=np.float32)
    mb.add_tube([p0, p1], [0.11, 0.05], [lin(0.32, 0.24, 0.16)] * 2, segs=6, uv_tile=TILE_CONIFER_BARK)
    mb.add_foliage_tuft(
        p1, (1.55, 0.42, 1.35), p1 + np.array([0.0, 0.2, 0.0]),
        lin(0.22, 0.32, 0.14), lin(0.36, 0.46, 0.20), lin(0.48, 0.56, 0.26),
        rng, n_cards=6, uv_tile=TILE_BIRCH_LEAF,
    )
    # Dry golden savanna grass around kopje base
    for gi in range(24):
        ang = rng.uniform(0.0, math.tau)
        r = rng.uniform(2.0, 3.6)
        add_foliage_blade_card(
            mb, np.array([math.cos(ang) * r, 0.18, math.sin(ang) * r * 0.78], dtype=np.float32),
            np.array([math.cos(ang + 0.5), 0.0, math.sin(ang + 0.5)], dtype=np.float32),
            width=0.10, height=rng.uniform(0.65, 1.15), droop=0.28,
            color_base=lin(0.48, 0.38, 0.18), color_tip=lin(0.80, 0.66, 0.32), uv_tile=TILE_ALDER_LEAF,
        )
    return mb


def build_b32_tundra_pingos_ice_ledge():
    """02 Tundra / 07 Alpine: Arctic permafrost pingo dome with exposed blue-white ice core & cottongrass."""
    mb = MeshBuilder()
    rng = random.Random(3201)
    c_peat = lin(0.30, 0.26, 0.20)
    c_moss = lin(0.42, 0.46, 0.28)
    c_ice = lin(0.72, 0.86, 0.96)
    c_ice_dk = lin(0.42, 0.62, 0.78)
    c_cotton = lin(0.94, 0.94, 0.92)

    # Frost-heaved conical permafrost pingo mound
    add_organic_mound(mb, 0.0, 0.0, 4.1, 3.5, 2.05, c_peat, c_moss, uv_tile=TILE_GRANITE, segs=20, rings=5, seed=3202)
    # Ruptured frost-crack crown revealing glistening blue-white permafrost ice lens
    add_icosphere_rock(mb, (0.35, 1.55, 0.55), (1.35, 0.78, 0.95), 3203, c_ice, lin(0.92, 0.96, 1.0), c_ice_dk, subdiv=2)
    add_icosphere_rock(mb, (-0.75, 1.32, 0.85), (0.85, 0.52, 0.68), 3204, c_ice_dk * 1.15, c_ice, c_ice_dk, subdiv=2)
    # Surrounding frost-heaved peat/lichen boulders
    add_icosphere_rock(mb, (-2.35, 0.38, -0.75), (0.78, 0.42, 0.62), 3205, lin(0.40, 0.42, 0.44), c_moss, c_peat, subdiv=2)
    # Arctic cottongrass tufts around thaw apron
    for ci in range(18):
        ang = rng.uniform(0.0, math.tau)
        r = rng.uniform(2.2, 3.4)
        bx, bz = math.cos(ang) * r, math.sin(ang) * r * 0.85
        mb.add_tube([np.array([bx, 0.14, bz]), np.array([bx, 0.58, bz])], [0.014, 0.010], [lin(0.28, 0.34, 0.18)] * 2, segs=4, uv_tile=TILE_ALDER_LEAF)
        mb.add_tube([np.array([bx, 0.56, bz]), np.array([bx, 0.66, bz])], [0.055, 0.025], [c_cotton, c_cotton], segs=6, uv_tile=TILE_BIRCH_BARK)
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
        ("B09_WaddenGroynesDike", build_b09_wadden_groynes_dike()),
        ("B10_WaddenWindmillShed", build_b10_wadden_windmill_shed()),
        ("B11_AlpineCragLarch", build_b11_alpine_crag_larch()),
        ("B12_SahelBaobab", build_b12_sahel_baobab()),
        ("B13_NileFeluccaBoat", build_b13_nile_felucca_boat()),
        ("B14_ArcticDriftwoodIce", build_b14_arctic_driftwood_ice()),
        ("B15_WaddenSaltmarshFlock", build_b15_wadden_saltmarsh_flock()),
        ("B16_AlpineIbexStoneCairn", build_b16_alpine_ibex_stone_cairn()),
        ("B17_AdriaticHarborPierBoat", build_b17_adriatic_harbor_pier_boat()),
        ("B18_LevantPapyrusStorkMarsh", build_b18_levant_papyrus_stork_marsh()),
        ("B19_SahelTermiteMoundGrass", build_b19_sahel_termite_mound_grass()),
        ("B20_EgyptDesertDuneShrubs", build_b20_egypt_desert_dune_shrubs()),
        ("B21_FinlandBoardwalkWatchtower", build_b21_finland_boardwalk_watchtower()),
        ("B22_TundraReindeerHerdAntlers", build_b22_tundra_reindeer_herd_antlers()),
        ("B23_AdriaticLimestoneChapelArch", build_b23_adriatic_limestone_chapel_arch()),
        ("B24_EgyptOasisWellShaduf", build_b24_egypt_oasis_well_shaduf()),
        ("B25_AlpineValaisStadelBarn", build_b25_alpine_valais_stadel_barn()),
        ("B26_SahelFloodplainHeronPirogue", build_b26_sahel_floodplain_heron_pirogue()),
        ("B27_AlpineGlacialMoraineRidge", build_b27_alpine_glacial_moraine_ridge()),
        ("B28_AdriaticKarstSeaCliffArch", build_b28_adriatic_karst_sea_cliff_arch()),
        ("B29_WaddenTidalCreekSluice", build_b29_wadden_tidal_creek_sluice()),
        ("B30_EgyptRedSeaCoralHeadland", build_b30_egypt_red_sea_coral_headland()),
        ("B31_SahelInselbergGraniteKopje", build_b31_sahel_inselberg_granite_kopje()),
        ("B32_TundraPingosIceLedge", build_b32_tundra_pingos_ice_ledge()),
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
