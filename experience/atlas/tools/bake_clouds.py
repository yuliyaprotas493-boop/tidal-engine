#!/usr/bin/env python3
"""Offline 128x128x128 tileable Perlin-Worley 3D volumetric cloud noise baker (Schneider/Nubis style)."""
import base64, gzip, os, time
import numpy as np

N = 128

def tileable_value_noise_3d(n, period, seed):
    rng = np.random.default_rng(seed)
    grid = rng.random((period, period, period), dtype=np.float32)
    coords = np.linspace(0, period, n, endpoint=False, dtype=np.float32)
    i0 = np.floor(coords).astype(np.int32) % period
    i1 = (i0 + 1) % period
    f = coords - np.floor(coords)
    u = f * f * (3.0 - 2.0 * f)
    # Separable trilinear interpolation (fast & exact)
    c00 = grid[i0][:, i0][:, :, i0]
    c10 = grid[i1][:, i0][:, :, i0]
    c01 = grid[i0][:, i1][:, :, i0]
    c11 = grid[i1][:, i1][:, :, i0]
    x0 = c00 * (1 - u[:, None, None]) + c10 * u[:, None, None]
    x1 = c01 * (1 - u[:, None, None]) + c11 * u[:, None, None]
    xy0 = x0 * (1 - u[None, :, None]) + x1 * u[None, :, None]

    c00 = grid[i0][:, i0][:, :, i1]
    c10 = grid[i1][:, i0][:, :, i1]
    c01 = grid[i0][:, i1][:, :, i1]
    c11 = grid[i1][:, i1][:, :, i1]
    x0 = c00 * (1 - u[:, None, None]) + c10 * u[:, None, None]
    x1 = c01 * (1 - u[:, None, None]) + c11 * u[:, None, None]
    xy1 = x0 * (1 - u[None, :, None]) + x1 * u[None, :, None]
    return xy0 * (1 - u[None, None, :]) + xy1 * u[None, None, :]

def tileable_worley_3d(n, cells, seed):
    """Exact 3D tileable inverted Worley cellular noise (cauliflower cloud puffs)."""
    rng = np.random.default_rng(seed)
    pts = rng.random((cells, cells, cells, 3), dtype=np.float32)
    # Coordinates in [0, cells)
    c = np.linspace(0, cells, n, endpoint=False, dtype=np.float32)
    ci = np.floor(c).astype(np.int32)
    cf = c - ci
    gx, gy, gz = np.meshgrid(ci, ci, ci, indexing="ij")
    fx, fy, fz = np.meshgrid(cf, cf, cf, indexing="ij")
    min_d2 = np.full((n, n, n), 10.0, dtype=np.float32)
    for ox in (-1, 0, 1):
        nx = (gx + ox) % cells
        for oy in (-1, 0, 1):
            ny = (gy + oy) % cells
            for oz in (-1, 0, 1):
                nz = (gz + oz) % cells
                p = pts[nx, ny, nz]
                dx = (ox + p[..., 0]) - fx
                dy = (oy + p[..., 1]) - fy
                dz = (oz + p[..., 2]) - fz
                d2 = dx * dx + dy * dy + dz * dz
                np.minimum(min_d2, d2, out=min_d2)
    dist = np.sqrt(np.clip(min_d2, 0.0, 1.0))
    return np.clip(1.0 - dist, 0.0, 1.0)

def main():
    t0 = time.time()
    print(f"Baking {N}x{N}x{N} tileable Perlin-Worley 3D cloud volume...")
    # Multi-octave smooth Perlin/value fBM for large cloud weather shapes
    p_fbm = (
        0.52 * tileable_value_noise_3d(N, 4, 101)
        + 0.28 * tileable_value_noise_3d(N, 8, 202)
        + 0.14 * tileable_value_noise_3d(N, 16, 303)
        + 0.06 * tileable_value_noise_3d(N, 32, 404)
    )
    # Multi-octave inverted Worley for sculpted billowing cauliflower cumulus puffs
    w_fbm = (
        0.625 * tileable_worley_3d(N, 5, 505)
        + 0.250 * tileable_worley_3d(N, 10, 606)
        + 0.125 * tileable_worley_3d(N, 20, 707)
    )
    # Schneider/Nubis Perlin-Worley remap: soft large puffs carved by Worley billows
    lo = -(1.0 - w_fbm) * 0.65
    pw = np.clip((p_fbm - lo) / np.maximum(1.0 - lo, 1e-4), 0.0, 1.0)
    # Normalize gently so [0.05..0.95] uses full 8-bit dynamic range
    p2, p98 = np.percentile(pw, [2, 98])
    pw = np.clip((pw - p2) / max(p98 - p2, 1e-4), 0.0, 1.0)
    u8 = (pw * 255.0 + 0.5).astype(np.uint8)

    out_dir = os.path.join(os.path.dirname(__file__), "..", "web", "maps")
    os.makedirs(out_dir, exist_ok=True)
    raw = u8.tobytes()
    gz = gzip.compress(raw, compresslevel=9)
    b64 = base64.b64encode(gz)
    dst = os.path.join(out_dir, "cloud_volume.bin.gz.b64")
    with open(dst, "wb") as f:
        f.write(b64)
    # Also write raw bin to intermediate preview dir
    inter_maps = "/working_dir/c_bd2beb7fc227865c/artifacts/file_generation/ttl=63d/intermediate/v12_preview/maps"
    os.makedirs(inter_maps, exist_ok=True)
    with open(os.path.join(inter_maps, "cloud_volume.bin"), "wb") as f:
        f.write(raw)
    print(f"Done in {time.time()-t0:.1f}s: raw={len(raw):,} B, gz={len(gz):,} B, b64={len(b64):,} B -> {dst}")

if __name__ == "__main__":
    main()
