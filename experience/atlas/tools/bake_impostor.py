"""
Offline 3D Botanical Octahedral Impostor Baker for Tidal Ghosts (V12).
Generates 8x8 hemispherical octahedral atlases (1024x1024, 128x128 per view) for:
  - Layer 0: Norway Spruce (Picea abies)
  - Layer 1: Silver Birch (Betula pendula)
Outputs:
  - web/maps/impostor_albedo.bin.gz.b64  (2 * 1024 * 1024 * 4 bytes raw: RGBA albedo + alpha)
  - web/maps/impostor_normal.bin.gz.b64  (2 * 1024 * 1024 * 4 bytes raw: RGB world normal + A translucency)
"""
import base64, gzip, math, os
from pathlib import Path
import numpy as np
from PIL import Image

GRID = 8
CELL = 128
ATLAS = GRID * CELL  # 1024
CENTER = np.array([0.0, 0.48, 0.0], dtype=np.float32)
RADIUS = 0.56


def hemi_oct_decode(u: float, v: float) -> np.ndarray:
    a = u * 2.0 - 1.0
    b = v * 2.0 - 1.0
    ox = 0.5 * (a + b)
    oz = 0.5 * (a - b)
    oy = max(0.0, 1.0 - abs(ox) - abs(oz))
    d = np.array([ox, oy, oz], dtype=np.float32)
    return d / max(float(np.linalg.norm(d)), 1e-8)


def view_basis(d: np.ndarray):
    if d[1] > 0.999:
        right = np.array([1.0, 0.0, 0.0], dtype=np.float32)
        up = np.array([0.0, 0.0, -1.0], dtype=np.float32)
    else:
        up_ref = np.array([0.0, 1.0, 0.0], dtype=np.float32)
        right = np.cross(up_ref, d)
        right /= max(float(np.linalg.norm(right)), 1e-8)
        up = np.cross(d, right)
        up /= max(float(np.linalg.norm(up)), 1e-8)
    return right, up


def build_norway_spruce(seed: int = 1042):
    rng = np.random.default_rng(seed)
    pts, rads, cols, norms, trans = [], [], [], [], []

    # 1. Tapering dark-bark trunk with subtle natural lean
    for i in range(42):
        t = i / 41.0
        y = 0.01 + t * 0.95
        lean_x = 0.012 * math.sin(t * 2.4)
        lean_z = 0.008 * math.cos(t * 1.9)
        r = 0.030 * (1.0 - 0.85 * t)
        pts.append([lean_x, y, lean_z])
        rads.append(max(r, 0.006))
        bark = np.array([0.22, 0.15, 0.11]) * (0.85 + 0.3 * rng.random())
        cols.append(bark)
        norms.append([0.0, 0.15, 0.98])
        trans.append(0.0)

    # 2. 22 organic drooping branch whorls with needle-frond clusters
    n_whorls = 22
    for w in range(n_whorls):
        wt = w / (n_whorls - 1.0)  # 0=bottom, 1=top
        base_y = 0.12 + wt * 0.84
        # Classic Nordic spruce conical profile with slight belly
        max_len = (0.37 * ((1.0 - wt) ** 0.78) + 0.03) * (0.88 + 0.24 * rng.random())
        n_branches = int(round(8 - 4 * wt + rng.integers(-1, 2)))
        n_branches = max(3, n_branches)
        base_angle = w * 2.39996 + rng.uniform(-0.25, 0.25)

        for b in range(n_branches):
            ang = base_angle + (2.0 * math.pi * b / n_branches) + rng.uniform(-0.22, 0.22)
            blen = max_len * (0.76 + 0.38 * rng.random())
            bx, bz = math.cos(ang), math.sin(ang)
            # Lower branches droop more, upper branches angle upward
            droop = -0.14 * (1.0 - wt) + 0.07 * wt
            steps = max(4, int(blen * 26))
            for s in range(1, steps + 1):
                st = s / steps
                # Slight upward upturn at very tip of drooping bough
                by = base_y + droop * st * (1.0 - 0.38 * st) + 0.025 * (st ** 3)
                px = bx * blen * st + rng.uniform(-0.012, 0.012)
                pz = bz * blen * st + rng.uniform(-0.012, 0.012)

                # Side needle sprigs along each branch
                n_sprigs = 3 if st > 0.35 else 2
                for sp in range(n_sprigs):
                    side = (sp - (n_sprigs - 1) * 0.5) * 0.055 * (1.0 - 0.45 * st)
                    sx = px - bz * side + rng.uniform(-0.014, 0.014)
                    sz = pz + bx * side + rng.uniform(-0.014, 0.014)
                    sy = by + rng.uniform(-0.016, 0.014)

                    # Radial + vertical ambient occlusion baked into albedo
                    radial_t = np.clip(math.hypot(sx, sz) / max(max_len, 0.05), 0.0, 1.0)
                    ao = 0.42 + 0.38 * radial_t + 0.20 * wt
                    # Deep boreal blue-green interior -> olive-spruce outer tips
                    c_in = np.array([0.07, 0.14, 0.11])
                    c_out = np.array([0.19, 0.29, 0.12])
                    mix_t = np.clip(radial_t * 0.55 + wt * 0.35 + rng.uniform(-0.1, 0.12), 0.0, 1.0)
                    col = (c_in * (1.0 - mix_t) + c_out * mix_t) * ao
                    # Occasional warm brownish-olive twig tint
                    if rng.random() < 0.08:
                        col = col * 0.78 + np.array([0.05, 0.035, 0.015])

                    # True outward+upward foliage normal with organic jitter
                    n_vec = np.array([sx * 1.4 + rng.uniform(-0.18, 0.18),
                                      0.42 + 0.48 * wt + rng.uniform(-0.15, 0.18),
                                      sz * 1.4 + rng.uniform(-0.18, 0.18)], dtype=np.float32)
                    n_vec /= max(float(np.linalg.norm(n_vec)), 1e-6)

                    frond_r = (0.026 + 0.018 * (1.0 - wt * 0.55)) * (0.78 + 0.42 * rng.random())
                    pts.append([sx, sy, sz])
                    rads.append(frond_r)
                    cols.append(np.clip(col, 0.0, 1.0))
                    norms.append(n_vec)
                    trans.append(np.clip(0.25 + 0.65 * radial_t + 0.15 * wt, 0.0, 1.0))

    # 3. Spire crown tip
    for i in range(10):
        t = i / 9.0
        pts.append([rng.uniform(-0.008, 0.008), 0.91 + t * 0.075, rng.uniform(-0.008, 0.008)])
        rads.append(0.020 * (1.0 - 0.55 * t))
        cols.append(np.array([0.18, 0.27, 0.12]))
        norms.append([0.0, 0.95, 0.3])
        trans.append(0.85)

    return (
        np.array(pts, dtype=np.float32),
        np.array(rads, dtype=np.float32),
        np.array(cols, dtype=np.float32),
        np.array(norms, dtype=np.float32),
        np.array(trans, dtype=np.float32),
    )


def build_silver_birch(seed: int = 2088):
    rng = np.random.default_rng(seed)
    pts, rads, cols, norms, trans = [], [], [], [], []

    # 1. White birch trunk with dark horizontal lenticel bands
    for i in range(38):
        t = i / 37.0
        y = 0.01 + t * 0.72
        lx = 0.022 * math.sin(t * 2.8)
        lz = 0.016 * math.cos(t * 2.1)
        r = 0.024 * (1.0 - 0.65 * t)
        pts.append([lx, y, lz])
        rads.append(max(r, 0.007))
        # Dark base fissure + chalky white upper bark
        if t < 0.16 or (rng.random() < 0.18):
            bark = np.array([0.16, 0.15, 0.14])
        else:
            bark = np.array([0.74, 0.72, 0.68]) * (0.9 + 0.14 * rng.random())
        cols.append(bark)
        norms.append([0.2, 0.1, 0.97])
        trans.append(0.0)

    # 2. 4 graceful ascending main limbs + airy weeping leaf clusters
    n_limbs = 5
    for l in range(n_limbs):
        ang = l * (2.0 * math.pi / n_limbs) + rng.uniform(-0.3, 0.3)
        start_y = 0.34 + 0.08 * (l % 3)
        spread = 0.24 + 0.12 * rng.random()
        top_y = 0.78 + 0.18 * rng.random()
        # Limb skeleton
        for s in range(1, 10):
            st = s / 9.0
            px = math.cos(ang) * spread * (st ** 0.85)
            pz = math.sin(ang) * spread * (st ** 0.85)
            py = start_y + (top_y - start_y) * st
            pts.append([px, py, pz])
            rads.append(0.011 * (1.0 - 0.5 * st))
            cols.append(np.array([0.62, 0.60, 0.56]) if st < 0.5 else np.array([0.32, 0.28, 0.24]))
            norms.append([math.cos(ang), 0.3, math.sin(ang)])
            trans.append(0.0)

        # Airy weeping foliage clusters around limb
        for c in range(42):
            ct = 0.25 + 0.75 * rng.random()
            cx = math.cos(ang) * spread * ct + rng.uniform(-0.14, 0.14)
            cz = math.sin(ang) * spread * ct + rng.uniform(-0.14, 0.14)
            cy = start_y + (top_y - start_y) * ct + rng.uniform(-0.08, 0.09)
            # Weeping twiglet droop of 5 leaf tufts
            for d in range(5):
                dt = d / 4.0
                sx = cx + rng.uniform(-0.025, 0.025)
                sz = cz + rng.uniform(-0.025, 0.025)
                sy = cy - dt * 0.085 + rng.uniform(-0.015, 0.015)
                if sy < 0.22:
                    continue
                rad_t = np.clip(math.hypot(sx, sz) / 0.36, 0.0, 1.0)
                h_t = np.clip((sy - 0.25) / 0.70, 0.0, 1.0)
                ao = 0.48 + 0.30 * rad_t + 0.22 * h_t
                # Fresh Nordic birch green with slight golden-olive sunlit tips
                c_in = np.array([0.16, 0.28, 0.10])
                c_out = np.array([0.38, 0.50, 0.16])
                mt = np.clip(h_t * 0.55 + rad_t * 0.35 + rng.uniform(-0.1, 0.12), 0.0, 1.0)
                col = (c_in * (1.0 - mt) + c_out * mt) * ao
                n_vec = np.array([sx * 1.6 + rng.uniform(-0.25, 0.25),
                                  0.45 + 0.55 * h_t + rng.uniform(-0.2, 0.2),
                                  sz * 1.6 + rng.uniform(-0.25, 0.25)], dtype=np.float32)
                n_vec /= max(float(np.linalg.norm(n_vec)), 1e-6)
                pts.append([sx, sy, sz])
                rads.append(0.022 + 0.014 * rng.random())
                cols.append(np.clip(col, 0.0, 1.0))
                norms.append(n_vec)
                trans.append(np.clip(0.55 + 0.40 * rad_t, 0.0, 1.0))

    return (
        np.array(pts, dtype=np.float32),
        np.array(rads, dtype=np.float32),
        np.array(cols, dtype=np.float32),
        np.array(norms, dtype=np.float32),
        np.array(trans, dtype=np.float32),
    )


def render_octahedral_sheet(pts, rads, cols, norms, trans):
    albedo_sheet = np.zeros((ATLAS, ATLAS, 4), dtype=np.uint8)
    normal_sheet = np.zeros((ATLAS, ATLAS, 4), dtype=np.uint8)
    # Default normal = up (0.5, 1.0, 0.5)
    normal_sheet[:, :, 0] = 128
    normal_sheet[:, :, 1] = 255
    normal_sheet[:, :, 2] = 128

    rel = pts - CENTER[None, :]
    # Pixel coordinate grid in [-RADIUS, +RADIUS]
    lin = (np.arange(CELL, dtype=np.float32) + 0.5) / CELL * 2.0 - 1.0

    for gy in range(GRID):
        for gx in range(GRID):
            u = gx / (GRID - 1.0)
            v = gy / (GRID - 1.0)
            d = hemi_oct_decode(u, v)
            right, up = view_basis(d)

            # Project all primitives into view space (x_v, y_v, z_v where larger z_v is closer to camera)
            xv = rel @ right
            yv = rel @ up
            zv = rel @ d

            # Sort front-to-back or back-to-front; we use Z-buffer with organic jagged foliage mask
            zbuf = np.full((CELL, CELL), -1e9, dtype=np.float32)
            cbuf = np.zeros((CELL, CELL, 3), dtype=np.float32)
            nbuf = np.zeros((CELL, CELL, 3), dtype=np.float32)
            tbuf = np.zeros((CELL, CELL), dtype=np.float32)
            abuf = np.zeros((CELL, CELL), dtype=np.float32)

            # Convert center coords to pixel coords
            px_c = (xv / RADIUS * 0.5 + 0.5) * CELL
            py_c = (0.5 - yv / RADIUS * 0.5) * CELL
            pr_c = rads / RADIUS * (CELL * 0.5)

            # Rasterize back-to-front so edges blend organically
            order = np.argsort(zv)
            for idx in order:
                cx, cy, cr = float(px_c[idx]), float(py_c[idx]), float(pr_c[idx])
                if cr < 0.45:
                    continue
                x0 = max(0, int(math.floor(cx - cr - 1)))
                x1 = min(CELL, int(math.ceil(cx + cr + 1)))
                y0 = max(0, int(math.floor(cy - cr - 1)))
                y1 = min(CELL, int(math.ceil(cy + cr + 1)))
                if x0 >= x1 or y0 >= y1:
                    continue

                yy, xx = np.mgrid[y0:y1, x0:x1]
                dx = (xx + 0.5 - cx) / cr
                dy = (yy + 0.5 - cy) / cr
                dist2 = dx * dx + dy * dy
                # Organic needle/leaf ruffled silhouette edge
                ang = np.arctan2(dy, dx)
                ruffle = 0.84 + 0.16 * np.sin(ang * 5.0 + idx * 1.7) * np.cos(ang * 3.0 - idx * 0.9)
                mask = dist2 <= (ruffle * ruffle)
                if not np.any(mask):
                    continue

                # Approximate sphere depth offset so overlapping clusters intersect cleanly in 3D
                dz = np.sqrt(np.maximum(0.0, ruffle * ruffle - dist2)) * rads[idx]
                z_pix = zv[idx] + dz
                sub_z = zbuf[y0:y1, x0:x1]
                win = mask & (z_pix > sub_z)
                if not np.any(win):
                    continue

                sub_z[win] = z_pix[win]
                # Blend slight spherical normal variation onto base botanical normal for micro-relief
                nx_s = dx[win] * 0.45
                ny_s = -dy[win] * 0.45
                nz_s = np.sqrt(np.maximum(0.05, 1.0 - nx_s * nx_s - ny_s * ny_s))
                world_bump = (
                    nx_s[:, None] * right[None, :]
                    + ny_s[:, None] * up[None, :]
                    + nz_s[:, None] * d[None, :]
                )
                n_mix = norms[idx][None, :] * 0.65 + world_bump * 0.35
                n_mix /= np.maximum(np.linalg.norm(n_mix, axis=1, keepdims=True), 1e-6)

                cbuf[y0:y1, x0:x1][win] = cols[idx]
                nbuf[y0:y1, x0:x1][win] = n_mix
                tbuf[y0:y1, x0:x1][win] = trans[idx]
                # Soft anti-aliased outer rim alpha
                edge_a = np.clip((ruffle[win] - np.sqrt(dist2[win])) * 3.8, 0.35, 1.0)
                abuf[y0:y1, x0:x1][win] = np.maximum(abuf[y0:y1, x0:x1][win], edge_a)

            # Dilate 1px RGB/Normal into empty neighbors to prevent black bilinear filtering halos!
            occ = abuf > 0.05
            for _ in range(2):
                for dy_s, dx_s in [(-1, 0), (1, 0), (0, -1), (0, 1)]:
                    shifted_occ = np.roll(occ, (dy_s, dx_s), axis=(0, 1))
                    fill = (~occ) & shifted_occ
                    if np.any(fill):
                        cbuf[fill] = np.roll(cbuf, (dy_s, dx_s), axis=(0, 1))[fill]
                        nbuf[fill] = np.roll(nbuf, (dy_s, dx_s), axis=(0, 1))[fill]
                        tbuf[fill] = np.roll(tbuf, (dy_s, dx_s), axis=(0, 1))[fill]
                        occ[fill] = True

            y_off = gy * CELL
            x_off = gx * CELL
            albedo_sheet[y_off : y_off + CELL, x_off : x_off + CELL, :3] = np.clip(cbuf * 255.0, 0, 255).astype(np.uint8)
            albedo_sheet[y_off : y_off + CELL, x_off : x_off + CELL, 3] = np.clip(abuf * 255.0, 0, 255).astype(np.uint8)
            normal_sheet[y_off : y_off + CELL, x_off : x_off + CELL, :3] = np.clip((nbuf * 0.5 + 0.5) * 255.0, 0, 255).astype(np.uint8)
            normal_sheet[y_off : y_off + CELL, x_off : x_off + CELL, 3] = np.clip(tbuf * 255.0, 0, 255).astype(np.uint8)

    return albedo_sheet, normal_sheet


def write_gz_b64(path: Path, raw: bytes):
    gz = gzip.compress(raw, compresslevel=9, mtime=0)
    b64 = base64.b64encode(gz)
    lines = [b64[i : i + 76] for i in range(0, len(b64), 76)]
    out = b"\n".join(lines) + b"\n"
    path.write_bytes(out)
    print(f"Wrote {path.name}: raw={len(raw):,} B -> gz={len(gz):,} B -> gz.b64={len(out):,} B")


def main():
    root = Path(__file__).resolve().parents[1]
    maps_dir = root / "web/maps"
    maps_dir.mkdir(parents=True, exist_ok=True)
    preview_dir = root / "target/v12_previews"
    preview_dir.mkdir(parents=True, exist_ok=True)

    print("Baking Layer 0: Norway Spruce (Picea abies)...")
    spruce_a, spruce_n = render_octahedral_sheet(*build_norway_spruce())
    print("Baking Layer 1: Silver Birch (Betula pendula)...")
    birch_a, birch_n = render_octahedral_sheet(*build_silver_birch())

    # Save visual inspection previews (composite onto sky-blue background so silhouettes are clear)
    def save_preview(alb, norm, name):
        bg = np.array([150, 185, 215], dtype=np.float32)
        a = alb[:, :, 3:4].astype(np.float32) / 255.0
        comp = (alb[:, :, :3].astype(np.float32) * a + bg * (1.0 - a)).astype(np.uint8)
        Image.fromarray(comp).save(preview_dir / f"{name}_albedo.png")
        Image.fromarray(norm[:, :, :3]).save(preview_dir / f"{name}_normal.png")

    save_preview(spruce_a, spruce_n, "spruce")
    save_preview(birch_a, birch_n, "birch")

    # Pack 2-layer arrays (2 * 1024 * 1024 * 4 = 8,388,608 B raw)
    albedo_all = np.concatenate([spruce_a, birch_a], axis=0).tobytes()
    normal_all = np.concatenate([spruce_n, birch_n], axis=0).tobytes()
    write_gz_b64(maps_dir / "impostor_albedo.bin.gz.b64", albedo_all)
    write_gz_b64(maps_dir / "impostor_normal.bin.gz.b64", normal_all)


if __name__ == "__main__":
    main()
