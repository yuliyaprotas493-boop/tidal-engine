#!/usr/bin/env python3
"""
Bake the Nordic PBR Foliage & Surface Atlas (1024x512, 4x2 tiles of 256x256)
for Tidal Ghosts ground scenes (experience/engine + Blender Cycles previews).

Outputs:
  experience/assets/models/scene_pbr_atlas_albedo.png  (RGBA: sRGB albedo + alpha cutout)
  experience/assets/models/scene_pbr_atlas_detail.png  (RGBA: RG=tangent normal XY, B=roughness, A=foliage translucency)

Tile Layout (4 cols x 2 rows, each 256x256):
  Row 0 (v in [0.0, 0.5] — Alpha-Cutout Botanical Foliage Cards):
    (0, 0) Silver Birch (Betula pendula) serrated diamond leaf branchlet
    (1, 0) Scots Pine (Pinus sylvestris) radiating needle-tuft spray
    (2, 0) Norway Spruce (Picea abies) drooping feathery needle frond
    (3, 0) Grey Alder / Willow (Alnus incana / Salix) lance-ovate leaf spray
  Row 1 (v in [0.5, 1.0] — Opaque PBR Surface & Bark Tiles):
    (0, 1) Neutral rough-sawn vertical wood planks (tintable via vertex COLOR_0)
    (1, 1) Silver Birch peeling papery white bark with dark horizontal lenticels
    (2, 1) Plated conifer / alder bark (tintable for coppery Scots Pine or dark Spruce)
    (3, 1) Nordic coursed granite fieldstone masonry
"""

import math
import os
import random
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

OUT_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
TILE = 256
COLS, ROWS = 4, 2
W, H = TILE * COLS, TILE * ROWS


def fbm_2d(h, w, freqs=(4, 8, 16, 32), weights=(0.5, 0.25, 0.15, 0.1), seed=42):
    rng = np.random.default_rng(seed)
    out = np.zeros((h, w), dtype=np.float32)
    yy = np.linspace(0, 1, h, endpoint=False)[:, None]
    xx = np.linspace(0, 1, w, endpoint=False)[None, :]
    for f, wt in zip(freqs, weights):
        grid = rng.random((f, f)).astype(np.float32)
        gx = xx * f
        gy = yy * f
        x0 = np.floor(gx).astype(np.int32) % f
        y0 = np.floor(gy).astype(np.int32) % f
        x1 = (x0 + 1) % f
        y1 = (y0 + 1) % f
        fx = gx - np.floor(gx)
        fy = gy - np.floor(gy)
        ux = fx * fx * (3.0 - 2.0 * fx)
        uy = fy * fy * (3.0 - 2.0 * fy)
        v00 = grid[y0, x0]
        v10 = grid[y0, x1]
        v01 = grid[y1, x0]
        v11 = grid[y1, x1]
        val = (v00 * (1 - ux) + v10 * ux) * (1 - uy) + (v01 * (1 - ux) + v11 * ux) * uy
        out += val * wt
    return np.clip(out / sum(weights), 0.0, 1.0)


def height_to_normal(height_map, strength=2.2):
    """Convert [0,1] height map to tangent-space normal XY in [0, 255]."""
    dx = np.roll(height_map, -1, axis=1) - np.roll(height_map, 1, axis=1)
    dy = np.roll(height_map, -1, axis=0) - np.roll(height_map, 1, axis=0)
    nx = -dx * strength
    ny = -dy * strength
    nz = np.ones_like(nx)
    inv = 1.0 / np.sqrt(nx * nx + ny * ny + nz * nz + 1e-8)
    nx = np.clip((nx * inv * 0.5 + 0.5) * 255.0, 0, 255).astype(np.uint8)
    ny = np.clip((ny * inv * 0.5 + 0.5) * 255.0, 0, 255).astype(np.uint8)
    return nx, ny


def dilate_rgb_into_transparent(rgba, iters=6):
    """Bleed edge leaf colors into transparent pixels to prevent dark mipmap fringes."""
    arr = rgba.copy().astype(np.float32)
    alpha = arr[:, :, 3]
    mask = alpha > 16
    for _ in range(iters):
        if mask.all():
            break
        rgb = arr[:, :, :3]
        acc = np.zeros_like(rgb)
        cnt = np.zeros((arr.shape[0], arr.shape[1], 1), dtype=np.float32)
        for dy, dx in ((-1, 0), (1, 0), (0, -1), (0, 1)):
            sm = np.roll(np.roll(mask, dy, axis=0), dx, axis=1)
            sr = np.roll(np.roll(rgb, dy, axis=0), dx, axis=1)
            acc += sr * sm[:, :, None]
            cnt += sm[:, :, None]
        fill = (~mask) & (cnt[:, :, 0] > 0)
        arr[fill, :3] = acc[fill] / np.maximum(cnt[fill], 1.0)
        mask = mask | fill
    return np.clip(arr, 0, 255).astype(np.uint8)


def draw_birch_leaf(albedo_draw, height_draw, cx, cy, length, width, angle, color, rng):
    """Draw a doubly-serrated Silver Birch (Betula pendula) diamond/triangular leaf."""
    ca, sa = math.cos(angle), math.sin(angle)
    pts = []
    steps = 18
    for i in range(steps + 1):
        t = i / steps  # 0 = base, 1 = tip
        # Birch leaf profile: broad near base (t~0.28), tapers to pointed apex
        half_w = width * 0.5 * math.sin(math.pi * (t ** 0.72)) * (1.0 - 0.15 * t)
        # Double serration teeth along margin
        tooth = 1.0 + (0.14 * math.sin(t * 9.0 * math.pi) if 0.12 < t < 0.92 else 0.0)
        lx = t * length
        ly = half_w * tooth
        pts.append((cx + lx * ca - ly * sa, cy + lx * sa + ly * ca))
    for i in range(steps - 1, 0, -1):
        t = i / steps
        half_w = width * 0.5 * math.sin(math.pi * (t ** 0.72)) * (1.0 - 0.15 * t)
        tooth = 1.0 + (0.14 * math.sin(t * 9.0 * math.pi) if 0.12 < t < 0.92 else 0.0)
        lx = t * length
        ly = -half_w * tooth
        pts.append((cx + lx * ca - ly * sa, cy + lx * sa + ly * ca))

    albedo_draw.polygon(pts, fill=color)
    # Leaf height (slightly cupped)
    hval = rng.randint(155, 215)
    height_draw.polygon(pts, fill=hval)

    # Central midrib vein (lighter warm green)
    x0, y0 = cx, cy
    x1, y1 = cx + length * 0.92 * ca, cy + length * 0.92 * sa
    vein_col = (
        min(255, int(color[0] * 1.18 + 14)),
        min(255, int(color[1] * 1.16 + 14)),
        min(255, int(color[2] * 1.10 + 6)),
        255,
    )
    albedo_draw.line([(x0, y0), (x1, y1)], fill=vein_col, width=1)
    height_draw.line([(x0, y0), (x1, y1)], fill=min(255, hval + 30), width=1)

    # 4 pairs of lateral veins
    for vt in (0.22, 0.42, 0.62, 0.78):
        vx = cx + length * vt * ca
        vy = cy + length * vt * sa
        vw = width * 0.42 * math.sin(math.pi * (vt ** 0.72))
        for side in (-1.0, 1.0):
            vang = angle + side * 0.68
            ex = vx + vw * math.cos(vang)
            ey = vy + vw * math.sin(vang)
            albedo_draw.line([(vx, vy), (ex, ey)], fill=vein_col, width=1)
            height_draw.line([(vx, vy), (ex, ey)], fill=min(255, hval + 18), width=1)


def bake_birch_tile():
    S = TILE * 2  # 2x supersampling for crisp edges
    rng = random.Random(107)
    alb = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    hgt = Image.new("L", (S, S), 0)
    ad = ImageDraw.Draw(alb)
    hd = ImageDraw.Draw(hgt)

    twig_col = (88, 66, 48, 255)
    # Main slightly arched birch twig + 4 side shoots
    branches = [
        [(S * 0.50, S * 0.96), (S * 0.49, S * 0.72), (S * 0.51, S * 0.44), (S * 0.48, S * 0.14)],
        [(S * 0.49, S * 0.78), (S * 0.30, S * 0.64), (S * 0.16, S * 0.50)],
        [(S * 0.50, S * 0.72), (S * 0.72, S * 0.58), (S * 0.86, S * 0.44)],
        [(S * 0.50, S * 0.50), (S * 0.28, S * 0.36), (S * 0.16, S * 0.22)],
        [(S * 0.51, S * 0.46), (S * 0.74, S * 0.32), (S * 0.85, S * 0.18)],
    ]
    for bi, pts in enumerate(branches):
        w = 5 if bi == 0 else 3
        ad.line(pts, fill=twig_col, width=w, joint="curve")
        hd.line(pts, fill=125, width=w, joint="curve")

    # Scatter 44 lush birch leaves along the shoots (varied spring-green to sunlit lime)
    leaf_palette = [
        (114, 152, 68, 255),
        (128, 166, 76, 255),
        (98, 138, 58, 255),
        (142, 176, 82, 255),
        (86, 124, 52, 255),
        (152, 182, 92, 255),
    ]
    for pts in branches:
        for seg in range(len(pts) - 1):
            x0, y0 = pts[seg]
            x1, y1 = pts[seg + 1]
            dx, dy = x1 - x0, y1 - y0
            base_ang = math.atan2(dy, dx)
            n_leaves = 5 if seg == 0 else 6
            for k in range(n_leaves):
                t = (k + 0.35 + rng.uniform(-0.15, 0.15)) / n_leaves
                t = max(0.05, min(0.98, t))
                px = x0 + dx * t
                py = y0 + dy * t
                side = -1.0 if (k % 2 == 0) else 1.0
                ang = base_ang + side * rng.uniform(0.45, 1.05) + rng.uniform(-0.18, 0.18)
                length = rng.uniform(54, 82)
                width = length * rng.uniform(0.68, 0.84)
                col = rng.choice(leaf_palette)
                # Petiole
                pet = 10.0
                lx = px + pet * math.cos(ang)
                ly = py + pet * math.sin(ang)
                ad.line([(px, py), (lx, ly)], fill=(104, 126, 62, 255), width=2)
                draw_birch_leaf(ad, hd, lx, ly, length, width, ang, col, rng)
        # Terminal leaf at tip
        tx, ty = pts[-1]
        px, py = pts[-2]
        ang = math.atan2(ty - py, tx - px) + rng.uniform(-0.2, 0.2)
        draw_birch_leaf(ad, hd, tx, ty, rng.uniform(52, 72), rng.uniform(38, 52), ang, rng.choice(leaf_palette), rng)

    alb_small = alb.resize((TILE, TILE), Image.LANCZOS)
    hgt_small = hgt.resize((TILE, TILE), Image.LANCZOS)
    arr = dilate_rgb_into_transparent(np.array(alb_small), iters=8)
    nx, ny = height_to_normal(np.array(hgt_small, dtype=np.float32) / 255.0, strength=2.6)
    det = np.zeros((TILE, TILE, 4), dtype=np.uint8)
    det[:, :, 0] = nx
    det[:, :, 1] = ny
    det[:, :, 2] = 128  # roughness ~0.50
    det[:, :, 3] = 220  # strong foliage subsurface translucency
    return arr, det


def bake_pine_tile():
    """Scots Pine (Pinus sylvestris): coppery woody shoots + radiating glaucous blue-green needle tufts."""
    S = TILE * 2
    rng = random.Random(108)
    alb = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    hgt = Image.new("L", (S, S), 0)
    ad = ImageDraw.Draw(alb)
    hd = ImageDraw.Draw(hgt)

    twig_col = (128, 84, 56, 255)
    branches = [
        [(S * 0.50, S * 0.94), (S * 0.50, S * 0.66), (S * 0.48, S * 0.34)],
        [(S * 0.50, S * 0.72), (S * 0.28, S * 0.54), (S * 0.18, S * 0.38)],
        [(S * 0.50, S * 0.68), (S * 0.74, S * 0.52), (S * 0.84, S * 0.34)],
        [(S * 0.49, S * 0.46), (S * 0.30, S * 0.26)],
        [(S * 0.49, S * 0.44), (S * 0.70, S * 0.24)],
    ]
    for bi, pts in enumerate(branches):
        ad.line(pts, fill=twig_col, width=7 if bi == 0 else 5, joint="curve")
        hd.line(pts, fill=120, width=7 if bi == 0 else 5, joint="curve")

    # Radiating pine needle rosettes along upper 70% of each branch
    needle_cols = [
        (56, 94, 62, 255),
        (68, 108, 72, 255),
        (46, 80, 54, 255),
        (78, 118, 78, 255),
        (62, 98, 70, 255),
        (88, 126, 84, 255),
    ]
    for pts in branches:
        for seg in range(len(pts) - 1):
            x0, y0 = pts[seg]
            x1, y1 = pts[seg + 1]
            dx, dy = x1 - x0, y1 - y0
            base_ang = math.atan2(dy, dx)
            for k in range(18):
                t = (k + rng.uniform(0.0, 0.8)) / 18.0
                px = x0 + dx * t
                py = y0 + dy * t
                # Fan of 5 paired needles per fascicle
                for _ in range(5):
                    ang = base_ang + rng.uniform(-1.55, 1.55)
                    nlen = rng.uniform(44, 78)
                    ex = px + nlen * math.cos(ang)
                    ey = py + nlen * math.sin(ang)
                    col = rng.choice(needle_cols)
                    ad.line([(px, py), (ex, ey)], fill=col, width=3)
                    hd.line([(px, py), (ex, ey)], fill=rng.randint(150, 235), width=3)
        # Terminal rosette burst
        tx, ty = pts[-1]
        for _ in range(28):
            ang = rng.uniform(0, 2.0 * math.pi)
            nlen = rng.uniform(38, 72)
            ex = tx + nlen * math.cos(ang)
            ey = ty + nlen * math.sin(ang)
            col = rng.choice(needle_cols)
            ad.line([(tx, ty), (ex, ey)], fill=col, width=3)
            hd.line([(tx, ty), (ex, ey)], fill=rng.randint(170, 240), width=3)
        # Small warm pine bud at tip
        ad.ellipse([tx - 6, ty - 6, tx + 6, ty + 6], fill=(156, 118, 76, 255))

    alb_small = alb.resize((TILE, TILE), Image.LANCZOS)
    hgt_small = hgt.resize((TILE, TILE), Image.LANCZOS)
    arr = dilate_rgb_into_transparent(np.array(alb_small), iters=8)
    nx, ny = height_to_normal(np.array(hgt_small, dtype=np.float32) / 255.0, strength=2.8)
    det = np.zeros((TILE, TILE, 4), dtype=np.uint8)
    det[:, :, 0] = nx
    det[:, :, 1] = ny
    det[:, :, 2] = 160  # roughness ~0.63
    det[:, :, 3] = 150  # moderate needle translucency
    return arr, det


def bake_spruce_tile():
    """Norway Spruce (Picea abies): dark woody bough with dense comb-like feathery emerald fronds."""
    S = TILE * 2
    rng = random.Random(109)
    alb = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    hgt = Image.new("L", (S, S), 0)
    ad = ImageDraw.Draw(alb)
    hd = ImageDraw.Draw(hgt)

    twig_col = (74, 52, 38, 255)
    # Central bough + herringbone side shoots
    main = [(S * 0.50, S * 0.96), (S * 0.50, S * 0.50), (S * 0.50, S * 0.08)]
    shoots = [main]
    for frac, spread in [(0.80, 0.38), (0.64, 0.42), (0.48, 0.36), (0.32, 0.28), (0.18, 0.18)]:
        y0 = S * frac
        for side in (-1.0, 1.0):
            x1 = S * (0.50 + side * spread)
            y1 = y0 - S * spread * 0.48
            xm = (S * 0.50 + x1) * 0.5
            ym = (y0 + y1) * 0.5 + S * 0.03
            shoots.append([(S * 0.50, y0), (xm, ym), (x1, y1)])

    for si, pts in enumerate(shoots):
        ad.line(pts, fill=twig_col, width=6 if si == 0 else 4)
        hd.line(pts, fill=120, width=6 if si == 0 else 4)

    spruce_cols = [
        (38, 72, 46, 255),
        (46, 84, 52, 255),
        (30, 60, 38, 255),
        (56, 96, 58, 255),
        (72, 114, 62, 255),  # young spring shoot tips
    ]
    for pts in shoots:
        for seg in range(len(pts) - 1):
            x0, y0 = pts[seg]
            x1, y1 = pts[seg + 1]
            dx, dy = x1 - x0, y1 - y0
            base_ang = math.atan2(dy, dx)
            steps = 26
            for k in range(steps):
                t = k / steps
                px = x0 + dx * t
                py = y0 + dy * t
                for side in (-1.0, 1.0):
                    for sub in range(2):
                        ang = base_ang + side * rng.uniform(0.55, 1.15)
                        nlen = rng.uniform(22, 40) * (1.0 - 0.25 * t)
                        ex = px + nlen * math.cos(ang)
                        ey = py + nlen * math.sin(ang)
                        # Brighter young tips near shoot ends
                        col = spruce_cols[4] if (seg == len(pts) - 2 and t > 0.72 and rng.random() < 0.65) else rng.choice(spruce_cols[:4])
                        ad.line([(px, py), (ex, ey)], fill=col, width=3)
                        hd.line([(px, py), (ex, ey)], fill=rng.randint(150, 230), width=3)

    alb_small = alb.resize((TILE, TILE), Image.LANCZOS)
    hgt_small = hgt.resize((TILE, TILE), Image.LANCZOS)
    arr = dilate_rgb_into_transparent(np.array(alb_small), iters=8)
    nx, ny = height_to_normal(np.array(hgt_small, dtype=np.float32) / 255.0, strength=2.8)
    det = np.zeros((TILE, TILE, 4), dtype=np.uint8)
    det[:, :, 0] = nx
    det[:, :, 1] = ny
    det[:, :, 2] = 170  # roughness ~0.67
    det[:, :, 3] = 120  # denser spruce needles, lower translucency
    return arr, det


def bake_alder_tile():
    """Grey Alder / Willow (Alnus incana / Salix): wetland grey-green ovate-lanceolate leaf spray."""
    S = TILE * 2
    rng = random.Random(110)
    alb = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    hgt = Image.new("L", (S, S), 0)
    ad = ImageDraw.Draw(alb)
    hd = ImageDraw.Draw(hgt)

    twig_col = (94, 86, 72, 255)
    branches = [
        [(S * 0.50, S * 0.95), (S * 0.46, S * 0.64), (S * 0.52, S * 0.34), (S * 0.48, S * 0.10)],
        [(S * 0.47, S * 0.74), (S * 0.24, S * 0.54), (S * 0.14, S * 0.36)],
        [(S * 0.49, S * 0.66), (S * 0.74, S * 0.48), (S * 0.86, S * 0.28)],
        [(S * 0.50, S * 0.42), (S * 0.28, S * 0.22)],
        [(S * 0.51, S * 0.38), (S * 0.74, S * 0.18)],
    ]
    for bi, pts in enumerate(branches):
        ad.line(pts, fill=twig_col, width=5 if bi == 0 else 3)
        hd.line(pts, fill=125, width=5 if bi == 0 else 3)

    alder_cols = [
        (88, 126, 72, 255),
        (102, 138, 82, 255),
        (76, 114, 64, 255),
        (114, 148, 92, 255),
        (96, 132, 86, 255),  # slightly silvery willow leaf
    ]
    for pts in branches:
        for seg in range(len(pts) - 1):
            x0, y0 = pts[seg]
            x1, y1 = pts[seg + 1]
            dx, dy = x1 - x0, y1 - y0
            base_ang = math.atan2(dy, dx)
            for k in range(5):
                t = (k + 0.3 + rng.uniform(-0.1, 0.1)) / 5.0
                px = x0 + dx * t
                py = y0 + dy * t
                side = -1.0 if (k % 2 == 0) else 1.0
                ang = base_ang + side * rng.uniform(0.45, 1.05)
                # Slightly longer ovate-lanceolate leaf
                length = rng.uniform(62, 92)
                width = length * rng.uniform(0.42, 0.62)
                col = rng.choice(alder_cols)
                draw_birch_leaf(ad, hd, px, py, length, width, ang, col, rng)
        tx, ty = pts[-1]
        px, py = pts[-2]
        ang = math.atan2(ty - py, tx - px)
        draw_birch_leaf(ad, hd, tx, ty, rng.uniform(56, 76), rng.uniform(28, 42), ang, rng.choice(alder_cols), rng)

    alb_small = alb.resize((TILE, TILE), Image.LANCZOS)
    hgt_small = hgt.resize((TILE, TILE), Image.LANCZOS)
    arr = dilate_rgb_into_transparent(np.array(alb_small), iters=8)
    nx, ny = height_to_normal(np.array(hgt_small, dtype=np.float32) / 255.0, strength=2.5)
    det = np.zeros((TILE, TILE, 4), dtype=np.uint8)
    det[:, :, 0] = nx
    det[:, :, 1] = ny
    det[:, :, 2] = 152  # roughness ~0.60
    det[:, :, 3] = 195
    return arr, det


def bake_wood_planks_tile():
    """Neutral rough-sawn vertical wood planks (tintable via vertex COLOR_0 for Falun barn & timber tower)."""
    rng = np.random.default_rng(201)
    # 8 vertical planks across 256 px
    n_planks = 8
    pw = TILE // n_planks
    grain_fine = fbm_2d(TILE, TILE, freqs=(4, 16, 64), weights=(0.3, 0.4, 0.3), seed=202)
    # Stretch vertically for wood fibers
    yy = np.linspace(0, 1, TILE, endpoint=False)[:, None]
    xx = np.linspace(0, 1, TILE, endpoint=False)[None, :]
    fiber = np.zeros((TILE, TILE), dtype=np.float32)
    for p in range(n_planks):
        x0, x1 = p * pw, (p + 1) * pw
        phase = rng.uniform(0, 6.28)
        tint = rng.uniform(0.86, 1.04)
        sub = fbm_2d(TILE, pw, freqs=(4, 12, 32), weights=(0.4, 0.35, 0.25), seed=210 + p)
        # Wood rings stretched along Y
        ring = 0.5 + 0.5 * np.sin((np.linspace(0, 5.5, pw)[None, :] + sub * 1.4 + phase) * 3.14)
        fiber[:, x0:x1] = (0.76 + 0.16 * ring + 0.08 * grain_fine[:, x0:x1]) * tint

    # Deep vertical seams between planks
    seam = np.ones((TILE, TILE), dtype=np.float32)
    for p in range(n_planks):
        x = p * pw
        seam[:, x] = 0.28
        seam[:, (x + 1) % TILE] = 0.62
        seam[:, (x - 1) % TILE] = 0.55

    val = np.clip(fiber * seam, 0.18, 1.0)
    # Neutral warm-grey (high value so vertex color controls hue cleanly!)
    alb = np.zeros((TILE, TILE, 4), dtype=np.uint8)
    alb[:, :, 0] = np.clip(val * 248, 0, 255).astype(np.uint8)
    alb[:, :, 1] = np.clip(val * 244, 0, 255).astype(np.uint8)
    alb[:, :, 2] = np.clip(val * 238, 0, 255).astype(np.uint8)
    alb[:, :, 3] = 255

    nx, ny = height_to_normal(val, strength=3.0)
    det = np.zeros((TILE, TILE, 4), dtype=np.uint8)
    det[:, :, 0] = nx
    det[:, :, 1] = ny
    det[:, :, 2] = np.clip((0.88 - 0.14 * grain_fine) * 255, 160, 245).astype(np.uint8)
    det[:, :, 3] = 0
    return alb, det


def bake_birch_bark_tile():
    """Silver Birch papery white bark with dark horizontal lenticels and subtle peeling strips."""
    rng = random.Random(203)
    base_n = fbm_2d(TILE, TILE, freqs=(4, 12, 32), weights=(0.5, 0.3, 0.2), seed=204)
    # Creamy papery white base
    alb = np.zeros((TILE, TILE, 4), dtype=np.float32)
    alb[:, :, 0] = 216 + 26 * base_n
    alb[:, :, 1] = 212 + 24 * base_n
    alb[:, :, 2] = 204 + 22 * base_n
    alb[:, :, 3] = 255
    hgt = 0.65 + 0.18 * base_n

    # Horizontal dark lenticels & papery cracks
    img = Image.fromarray(np.clip(alb, 0, 255).astype(np.uint8))
    himg = Image.fromarray(np.clip(hgt * 255, 0, 255).astype(np.uint8))
    ad = ImageDraw.Draw(img)
    hd = ImageDraw.Draw(himg)

    # Subtle warm ochre/tan inner bark smudges
    for _ in range(18):
        y = rng.randint(0, TILE - 1)
        x = rng.randint(0, TILE - 1)
        w = rng.randint(24, 72)
        h = rng.randint(4, 12)
        ad.ellipse([x - w // 2, y - h // 2, x + w // 2, y + h // 2], fill=(182, 166, 146, 255))

    # Crisp dark charcoal horizontal lenticels
    for _ in range(110):
        y = rng.randint(0, TILE - 1)
        x = rng.randint(0, TILE - 1)
        w = rng.randint(10, 48)
        thick = rng.choice([1, 1, 2, 2, 3])
        c = rng.randint(42, 84)
        col = (c + 6, c + 2, c - 4, 255)
        ad.line([(x, y), (x + w, y + rng.randint(-1, 1))], fill=col, width=thick)
        hd.line([(x, y), (x + w, y)], fill=max(20, 110 - thick * 22), width=thick)
        # Wrap around horizontally for seamless tiling
        if x + w > TILE:
            ad.line([(x - TILE, y), (x + w - TILE, y)], fill=col, width=thick)
            hd.line([(x - TILE, y), (x + w - TILE, y)], fill=max(20, 110 - thick * 22), width=thick)

    # Occasional dark knot scar
    for _ in range(5):
        kx = rng.randint(16, TILE - 16)
        ky = rng.randint(16, TILE - 16)
        ad.ellipse([kx - 10, ky - 5, kx + 10, ky + 5], fill=(54, 48, 42, 255))
        hd.ellipse([kx - 10, ky - 5, kx + 10, ky + 5], fill=45)

    arr = np.array(img)
    nx, ny = height_to_normal(np.array(himg, dtype=np.float32) / 255.0, strength=2.6)
    det = np.zeros((TILE, TILE, 4), dtype=np.uint8)
    det[:, :, 0] = nx
    det[:, :, 1] = ny
    det[:, :, 2] = 195  # matte papery bark
    det[:, :, 3] = 0
    return arr, det


def bake_conifer_bark_tile():
    """Plated fissured conifer bark (vertical elongated scales & deep furrows, tintable via vertex COLOR_0)."""
    rng = random.Random(205)
    fine = fbm_2d(TILE, TILE, freqs=(16, 32, 64), weights=(0.45, 0.35, 0.20), seed=206)
    # Dark furrow base
    img = Image.new("L", (TILE, TILE), 72)
    himg = Image.new("L", (TILE, TILE), 40)
    ad = ImageDraw.Draw(img)
    hd = ImageDraw.Draw(himg)
    # Draw overlapping vertical elongated bark plates
    for _ in range(190):
        x = rng.randint(0, TILE - 1)
        y = rng.randint(0, TILE - 1)
        pw = rng.randint(8, 22)
        ph = rng.randint(36, 92)
        val = rng.randint(155, 228)
        hv = rng.randint(150, 235)
        for ox in (0, -TILE, TILE):
            for oy in (0, -TILE, TILE):
                if -pw < x + ox < TILE + pw and -ph < y + oy < TILE + ph:
                    box = [x + ox - pw // 2, y + oy - ph // 2, x + ox + pw // 2, y + oy + ph // 2]
                    ad.rounded_rectangle(box, radius=4, fill=val, outline=58, width=2)
                    hd.rounded_rectangle(box, radius=4, fill=hv, outline=30, width=2)
    # Add fine vertical bark fibers
    for _ in range(260):
        x = rng.randint(0, TILE - 1)
        y = rng.randint(0, TILE - 1)
        l = rng.randint(14, 42)
        c = rng.randint(90, 145)
        ad.line([(x, y), (x + rng.randint(-1, 1), (y + l) % TILE)], fill=c, width=1)

    plate = (np.array(img, dtype=np.float32) / 255.0) * (0.82 + 0.28 * fine)
    plate = np.clip(plate, 0.16, 1.0)
    alb = np.zeros((TILE, TILE, 4), dtype=np.uint8)
    alb[:, :, 0] = np.clip(plate * 246, 0, 255).astype(np.uint8)
    alb[:, :, 1] = np.clip(plate * 234, 0, 255).astype(np.uint8)
    alb[:, :, 2] = np.clip(plate * 220, 0, 255).astype(np.uint8)
    alb[:, :, 3] = 255

    h_arr = (np.array(himg, dtype=np.float32) / 255.0) * (0.85 + 0.15 * fine)
    nx, ny = height_to_normal(h_arr, strength=3.4)
    det = np.zeros((TILE, TILE, 4), dtype=np.uint8)
    det[:, :, 0] = nx
    det[:, :, 1] = ny
    det[:, :, 2] = np.clip((0.92 - 0.14 * plate) * 255, 180, 245).astype(np.uint8)
    det[:, :, 3] = 0
    return alb, det


def bake_granite_tile():
    """Nordic coursed granite fieldstone masonry for barn plinths & dry-stone foundations."""
    rng = random.Random(207)
    n_stone = fbm_2d(TILE, TILE, freqs=(8, 24, 64), weights=(0.45, 0.35, 0.20), seed=208)
    # Mortar background
    alb = Image.new("RGBA", (TILE, TILE), (112, 110, 106, 255))
    hgt = Image.new("L", (TILE, TILE), 55)
    ad = ImageDraw.Draw(alb)
    hd = ImageDraw.Draw(hgt)

    rows = 5
    rh = TILE // rows
    for r in range(rows):
        y0 = r * rh + 3
        y1 = (r + 1) * rh - 3
        x = -rng.randint(0, 24)
        while x < TILE:
            sw = rng.randint(42, 74)
            x0 = x + 3
            x1 = x + sw - 3
            base = rng.randint(158, 212)
            warm = rng.randint(-10, 12)
            col = (base + warm, base + warm // 2, base - warm // 2, 255)
            hv = rng.randint(175, 230)
            ad.rounded_rectangle([x0, y0, x1, y1], radius=6, fill=col)
            hd.rounded_rectangle([x0, y0, x1, y1], radius=6, fill=hv)
            x += sw

    arr = np.array(alb, dtype=np.float32)
    # Speckled granite grain
    grain = 0.84 + 0.30 * n_stone[:, :, None]
    arr[:, :, :3] = np.clip(arr[:, :, :3] * grain, 0, 255)
    arr = arr.astype(np.uint8)

    h_arr = np.array(hgt, dtype=np.float32) / 255.0 * (0.85 + 0.15 * n_stone)
    nx, ny = height_to_normal(h_arr, strength=3.4)
    det = np.zeros((TILE, TILE, 4), dtype=np.uint8)
    det[:, :, 0] = nx
    det[:, :, 1] = ny
    det[:, :, 2] = 212  # rough granite
    det[:, :, 3] = 0
    return arr, det


def main():
    albedo = np.zeros((H, W, 4), dtype=np.uint8)
    detail = np.zeros((H, W, 4), dtype=np.uint8)

    tiles = [
        (0, 0, bake_birch_tile),
        (1, 0, bake_pine_tile),
        (2, 0, bake_spruce_tile),
        (3, 0, bake_alder_tile),
        (0, 1, bake_wood_planks_tile),
        (1, 1, bake_birch_bark_tile),
        (2, 1, bake_conifer_bark_tile),
        (3, 1, bake_granite_tile),
    ]
    for col, row, fn in tiles:
        a, d = fn()
        y0, y1 = row * TILE, (row + 1) * TILE
        x0, x1 = col * TILE, (col + 1) * TILE
        albedo[y0:y1, x0:x1] = a
        detail[y0:y1, x0:x1] = d

    alb_path = os.path.join(OUT_DIR, "scene_pbr_atlas_albedo.png")
    det_path = os.path.join(OUT_DIR, "scene_pbr_atlas_detail.png")
    Image.fromarray(albedo, mode="RGBA").save(alb_path, optimize=True)
    Image.fromarray(detail, mode="RGBA").save(det_path, optimize=True)

    # Also save a checkerboard preview for visual inspection
    bg = np.zeros((H, W, 3), dtype=np.uint8)
    yy, xx = np.indices((H, W))
    chk = ((xx // 16 + yy // 16) % 2) * 32 + 36
    bg[:, :, :] = chk[:, :, None]
    a_f = albedo[:, :, 3:4].astype(np.float32) / 255.0
    comp = (albedo[:, :, :3].astype(np.float32) * a_f + bg.astype(np.float32) * (1.0 - a_f)).astype(np.uint8)
    preview_path = "/working_dir/c_bd2beb7fc227865c/artifacts/file_generation/ttl=63d/output/v14_pbr_atlas_check.png"
    os.makedirs(os.path.dirname(preview_path), exist_ok=True)
    Image.fromarray(comp, mode="RGB").save(preview_path)

    print(f"Albedo atlas: {alb_path} ({os.path.getsize(alb_path) / 1024:.1f} KB)")
    print(f"Detail atlas: {det_path} ({os.path.getsize(det_path) / 1024:.1f} KB)")
    print(f"Preview: {preview_path}")


if __name__ == "__main__":
    main()
