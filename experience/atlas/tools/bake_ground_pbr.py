"""
Offline Seamless Nordic 4-Layer PBR Ground Detail Baker for Tidal Ghosts (V12).
Generates 4 tileable 512x512 PBR material layers:
  - Layer 0: Boreal Forest Floor (pine needles, humus, feather moss)
  - Layer 1: Wet Nordic Shoreline Gravel & Glacial Cobbles
  - Layer 2: Nordic Meadow / Sedge Grass & Heather
  - Layer 3: Glacial Granite & Lichen Rock
Outputs:
  - web/maps/ground_albedo.bin.gz.b64  (4 * 512 * 512 * 4 B: RGB albedo + A roughness)
  - web/maps/ground_normal.bin.gz.b64  (4 * 512 * 512 * 4 B: RGB tangent normal + A height)
"""
import base64, gzip
from pathlib import Path
import numpy as np
from PIL import Image

N = 512


def periodic_fbm(freq: int, octaves: int, seed: int, persistence: float = 0.5) -> np.ndarray:
    rng = np.random.default_rng(seed)
    out = np.zeros((N, N), dtype=np.float32)
    amp = 1.0
    norm = 0.0
    y = np.arange(N, dtype=np.float32) / N
    x = np.arange(N, dtype=np.float32) / N
    for _ in range(octaves):
        grid = rng.random((freq, freq), dtype=np.float32)
        gx = x * freq
        gy = y * freq
        x0 = np.floor(gx).astype(np.int32) % freq
        y0 = np.floor(gy).astype(np.int32) % freq
        x1 = (x0 + 1) % freq
        y1 = (y0 + 1) % freq
        tx = gx - np.floor(gx)
        ty = gy - np.floor(gy)
        tx = tx * tx * (3.0 - 2.0 * tx)
        ty = ty * ty * (3.0 - 2.0 * ty)
        v00 = grid[np.ix_(y0, x0)]
        v10 = grid[np.ix_(y0, x1)]
        v01 = grid[np.ix_(y1, x0)]
        v11 = grid[np.ix_(y1, x1)]
        val = (v00 * (1.0 - tx)[None, :] + v10 * tx[None, :]) * (1.0 - ty)[:, None] + (
            v01 * (1.0 - tx)[None, :] + v11 * tx[None, :]
        ) * ty[:, None]
        out += val * amp
        norm += amp
        amp *= persistence
        freq = min(N // 2, freq * 2)
    return out / norm


def periodic_worley(cells: int, seed: int) -> tuple[np.ndarray, np.ndarray]:
    rng = np.random.default_rng(seed)
    pts_x = rng.random((cells, cells), dtype=np.float32)
    pts_y = rng.random((cells, cells), dtype=np.float32)
    cell_id = rng.random((cells, cells), dtype=np.float32)

    gy, gx = np.mgrid[0:N, 0:N].astype(np.float32) / N * cells
    ix = np.floor(gx).astype(np.int32)
    iy = np.floor(gy).astype(np.int32)
    fx = gx - ix
    fy = gy - iy

    f1 = np.full((N, N), 1e9, dtype=np.float32)
    f2 = np.full((N, N), 1e9, dtype=np.float32)
    cid = np.zeros((N, N), dtype=np.float32)

    for dy in (-1, 0, 1):
        for dx in (-1, 0, 1):
            nx = (ix + dx) % cells
            ny = (iy + dy) % cells
            px = dx + pts_x[ny, nx] - fx
            py = dy + pts_y[ny, nx] - fy
            d = np.sqrt(px * px + py * py)
            closer = d < f1
            f2 = np.where(closer, f1, np.minimum(f2, d))
            f1 = np.where(closer, d, f1)
            cid = np.where(closer, cell_id[ny, nx], cid)
    return f1, np.clip(f2 - f1, 0.0, 1.0), cid


def height_to_normal(h: np.ndarray, strength: float) -> np.ndarray:
    dx = (np.roll(h, -1, axis=1) - np.roll(h, 1, axis=1)) * 0.5 * strength
    dy = (np.roll(h, -1, axis=0) - np.roll(h, 1, axis=0)) * 0.5 * strength
    nz = np.ones_like(h)
    n = np.stack([-dx, -dy, nz], axis=-1)
    n /= np.maximum(np.linalg.norm(n, axis=-1, keepdims=True), 1e-6)
    return n


def build_layer_forest():
    base = periodic_fbm(6, 5, 101, 0.55)
    moss = np.clip((periodic_fbm(8, 4, 102, 0.5) - 0.42) * 2.8, 0.0, 1.0)
    needles = periodic_fbm(32, 4, 103, 0.62)
    height = np.clip(base * 0.45 + moss * 0.35 + needles * 0.20, 0.0, 1.0)

    humus = np.array([0.11, 0.085, 0.055], dtype=np.float32)
    duff = np.array([0.21, 0.145, 0.078], dtype=np.float32)
    moss_col = np.array([0.14, 0.22, 0.095], dtype=np.float32)

    alb = humus * (1.0 - needles[:, :, None]) + duff * needles[:, :, None]
    alb = alb * (1.0 - moss[:, :, None] * 0.78) + moss_col * (moss[:, :, None] * 0.78)
    rough = np.clip(0.84 + 0.12 * needles - 0.08 * moss, 0.72, 0.96)
    norm = height_to_normal(height, 6.5)
    return alb, rough, norm, height


def build_layer_shore_gravel():
    f1_a, edge_a, cid_a = periodic_worley(18, 201)
    f1_b, edge_b, cid_b = periodic_worley(42, 202)
    sand = periodic_fbm(24, 4, 203, 0.55)

    pebble_a = np.clip(1.0 - f1_a * 1.65, 0.0, 1.0) ** 0.7 * np.clip(edge_a * 6.0, 0.0, 1.0)
    pebble_b = np.clip(1.0 - f1_b * 1.75, 0.0, 1.0) ** 0.7 * np.clip(edge_b * 5.0, 0.0, 1.0)
    height = np.clip(0.22 * sand + 0.56 * pebble_a + 0.28 * pebble_b, 0.0, 1.0)

    # Wet glacial silt + granite/quartzite pebbles
    silt = np.array([0.11, 0.10, 0.085], dtype=np.float32)
    stone_dark = np.array([0.19, 0.185, 0.175], dtype=np.float32)
    stone_warm = np.array([0.33, 0.29, 0.23], dtype=np.float32)
    stone_col = stone_dark * (1.0 - cid_a[:, :, None]) + stone_warm * cid_a[:, :, None]
    stone_col *= 0.82 + 0.30 * cid_b[:, :, None]

    peb_mask = np.clip(pebble_a * 1.35 + pebble_b * 0.7, 0.0, 1.0)[:, :, None]
    alb = silt * (1.0 - peb_mask) + stone_col * peb_mask
    # Wet shoreline: low roughness in silt crevices, slightly rougher on dry pebble tops
    rough = np.clip(0.18 + 0.34 * height, 0.14, 0.62)
    norm = height_to_normal(height, 9.5)
    return alb, rough, norm, height


def build_layer_meadow():
    clumps = periodic_fbm(8, 5, 301, 0.55)
    blades = periodic_fbm(48, 3, 302, 0.65)
    heather = np.clip((periodic_fbm(10, 4, 303, 0.5) - 0.56) * 3.0, 0.0, 1.0)
    height = np.clip(clumps * 0.5 + blades * 0.35 + heather * 0.15, 0.0, 1.0)

    grass_lo = np.array([0.18, 0.24, 0.11], dtype=np.float32)
    grass_hi = np.array([0.34, 0.39, 0.18], dtype=np.float32)
    heather_col = np.array([0.28, 0.21, 0.16], dtype=np.float32)

    alb = grass_lo * (1.0 - blades[:, :, None]) + grass_hi * blades[:, :, None]
    alb = alb * (1.0 - heather[:, :, None] * 0.55) + heather_col * (heather[:, :, None] * 0.55)
    alb *= 0.78 + 0.38 * clumps[:, :, None]
    rough = np.clip(0.76 + 0.16 * blades, 0.70, 0.94)
    norm = height_to_normal(height, 5.5)
    return alb, rough, norm, height


def build_layer_granite():
    # Domain-warped ridged fBM + anisotropic glacial shield bedrock strata (zero Voronoi grid)
    warp_x = periodic_fbm(4, 4, 411, 0.55)
    warp_y = periodic_fbm(4, 4, 412, 0.55)
    base_a = periodic_fbm(6, 5, 401, 0.58)
    base_b = periodic_fbm(12, 5, 402, 0.56)
    # Ridged fracture creases from abs(2*fbm - 1)
    ridge1 = 1.0 - np.abs(base_a * 2.0 - 1.0)
    ridge2 = 1.0 - np.abs(base_b * 2.0 - 1.0)
    # Periodic domain-warped glacial striation bands
    gy, gx = np.mgrid[0:N, 0:N].astype(np.float32) / N
    band_coord = (gy * 7.0 + gx * 2.0 + warp_x * 1.4 + warp_y * 0.6) * (2.0 * np.pi)
    strata = 0.5 + 0.5 * np.sin(band_coord)
    micro = periodic_fbm(32, 4, 403, 0.62)
    speckle = periodic_fbm(64, 3, 405, 0.65)
    lichen = np.clip((periodic_fbm(14, 4, 404, 0.55) - 0.60) * 3.8, 0.0, 1.0)

    crevice = np.clip((ridge1 ** 3.0) * 0.65 + (ridge2 ** 4.0) * 0.35, 0.0, 1.0)
    height = np.clip(0.42 * base_a + 0.22 * strata + 0.20 * micro + 0.16 * (1.0 - crevice), 0.0, 1.0)

    rock_dark = np.array([0.17, 0.17, 0.175], dtype=np.float32)
    rock_mid = np.array([0.30, 0.295, 0.285], dtype=np.float32)
    quartz = np.array([0.44, 0.42, 0.39], dtype=np.float32)
    lichen_col = np.array([0.44, 0.48, 0.36], dtype=np.float32)

    alb = rock_dark * (1.0 - height[:, :, None]) + rock_mid * height[:, :, None]
    alb = alb * (0.85 + 0.28 * speckle[:, :, None]) + quartz * np.clip((speckle - 0.65) * 1.6, 0.0, 1.0)[:, :, None] * 0.35
    alb *= (1.0 - crevice[:, :, None] * 0.52)
    alb = alb * (1.0 - lichen[:, :, None] * 0.58) + lichen_col * (lichen[:, :, None] * 0.58)
    rough = np.clip(0.56 + 0.26 * micro + 0.14 * lichen, 0.48, 0.92)
    norm = height_to_normal(height, 11.0)
    return alb, rough, norm, height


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

    layers = [
        ("forest", build_layer_forest()),
        ("shore", build_layer_shore_gravel()),
        ("meadow", build_layer_meadow()),
        ("granite", build_layer_granite()),
    ]

    alb_packs = []
    norm_packs = []
    preview_top = []
    preview_bot = []

    for name, (alb, rough, norm, height) in layers:
        a_u8 = np.zeros((N, N, 4), dtype=np.uint8)
        a_u8[:, :, :3] = np.clip(alb * 255.0, 0, 255).astype(np.uint8)
        a_u8[:, :, 3] = np.clip(rough * 255.0, 0, 255).astype(np.uint8)
        n_u8 = np.zeros((N, N, 4), dtype=np.uint8)
        n_u8[:, :, :3] = np.clip((norm * 0.5 + 0.5) * 255.0, 0, 255).astype(np.uint8)
        n_u8[:, :, 3] = np.clip(height * 255.0, 0, 255).astype(np.uint8)
        alb_packs.append(a_u8)
        norm_packs.append(n_u8)
        preview_top.append(a_u8[:, :, :3])
        preview_bot.append(n_u8[:, :, :3])

    sheet = np.vstack([np.hstack(preview_top), np.hstack(preview_bot)])
    Image.fromarray(sheet).save(preview_dir / "ground_pbr_sheet.png")

    write_gz_b64(maps_dir / "ground_albedo.bin.gz.b64", np.concatenate(alb_packs, axis=0).tobytes())
    write_gz_b64(maps_dir / "ground_normal.bin.gz.b64", np.concatenate(norm_packs, axis=0).tobytes())


if __name__ == "__main__":
    main()
