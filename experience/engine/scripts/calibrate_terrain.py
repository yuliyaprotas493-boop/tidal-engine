#!/usr/bin/env python3
"""W2 真 DEM 地形材质标定脚本（仅 Python 标准库，不写回 DEM）。

读取只读 DEM（129x129 little-endian f32，Terrarium 原始高程，单位米），
计算高程统计与相邻格点坡度（度）分布，并按高程/坡度分位给出：
  - 视觉高度分带阈值（世界 y，单位 = 原始米）
  - 坡度阈值（度；同时给出 shader 代理值 1 - cos(theta)）
  - 低频/高频噪声频率（每米）

口径声明：所有分层阈值、坡度阈值、噪声频率均为「视觉参数，按真 DEM
分位标定，非土地覆盖 / 湿地 / 水位观测」。本脚本不修改 experience/data
下任何文件，只读取并打印统计结果。

用法：
    python engine/scripts/calibrate_terrain.py
    python engine/scripts/calibrate_terrain.py <dem_path>
"""

import hashlib
import json
import math
import struct
import sys
from pathlib import Path

# ---- 口径常量（来自 data/terrain/manifest.json，只读） --------------------
GRID = 129
SPACING_M = 71.29891915371225          # 中心处近似格距（米）
EXTENT_M = 9126.261651675168           # 瓦片范围（米）
WATER_LEVEL_M = 79.30                  # 契约固定视觉水位（视觉参数，非实测水位）

DEM_REL = Path("../../data/terrain/finland-129x129.f32")
MANIFEST_REL = Path("../../data/terrain/manifest.json")

PERCENTILES = [1, 5, 10, 20, 25, 50, 75, 80, 90, 95, 99]

# 噪声频率（视觉参数，按米标定；世界尺度约 9.126 km）
NOISE_LOW_FREQ_PER_M = 0.004           # 低频：扰动分层边界，波长约 250 m
NOISE_HIGH_FREQ_PER_M = 0.080          # 高频：微扰粗糙度/法线，波长约 12.5 m
NOISE_HIGH_FREQ_RANGE = (0.060, 0.120)  # 高频频率可调区间（视觉参数）


def load_dem(path: Path):
    raw = path.read_bytes()
    expected = GRID * GRID * 4
    if len(raw) != expected:
        raise ValueError(f"DEM 字节数不符：{len(raw)} != {expected}")
    vals = list(struct.unpack("<" + "f" * (GRID * GRID), raw))
    return vals, hashlib.sha256(raw).hexdigest()


def percentile_sorted(sorted_vals, p):
    """线性插值分位（与 numpy 默认 convention 一致）。"""
    n = len(sorted_vals)
    if n == 1:
        return sorted_vals[0]
    k = (n - 1) * p / 100.0
    lo = math.floor(k)
    hi = math.ceil(k)
    if lo == hi:
        return sorted_vals[int(k)]
    return sorted_vals[lo] + (sorted_vals[hi] - sorted_vals[lo]) * (k - lo)


def slope_distribution(grid, spacing):
    """前向差分合成坡度（度），与契约 §1 口径一致。

    对每个 (r,c) 取东向梯度 gx = (h[c+1]-h[c])/s、南向梯度
    gz = (h[r+1,c]-h[r,c])/s，坡度 = atan(hypot(gx, gz))。
    （逐邻域单独取角会低估；合成梯度口径与契约参考统计吻合。）
    """
    slopes = []
    for r in range(GRID - 1):
        for c in range(GRID - 1):
            h = grid[r * GRID + c]
            gx = (grid[r * GRID + c + 1] - h) / spacing
            gz = (grid[(r + 1) * GRID + c] - h) / spacing
            slopes.append(math.degrees(math.atan(math.hypot(gx, gz))))
    slopes.sort()
    return slopes


def proxy_slope(deg: float) -> float:
    """shader 代理坡度：slope = 1 - clamp(normal.y, 0, 1) = 1 - cos(theta)。"""
    return 1.0 - math.cos(math.radians(deg))


def main():
    here = Path(__file__).resolve().parent
    dem_path = Path(sys.argv[1]) if len(sys.argv) > 1 else (here / DEM_REL).resolve()
    manifest_path = (here / MANIFEST_REL).resolve()

    if not dem_path.exists():
        print(f"[error] DEM 不存在：{dem_path}", file=sys.stderr)
        sys.exit(1)

    grid, sha = load_dem(dem_path)
    sorted_h = sorted(grid)

    manifest = {}
    if manifest_path.exists():
        manifest = json.loads(manifest_path.read_text(encoding="utf-8"))

    height_stats = {
        "min_m": min(grid),
        "max_m": max(grid),
        "mean_m": sum(grid) / len(grid),
        "percentiles_m": {
            f"p{p}": round(percentile_sorted(sorted_h, p), 3) for p in PERCENTILES
        },
    }

    slopes = slope_distribution(grid, SPACING_M)
    slope_stats = {
        "mean_deg": sum(slopes) / len(slopes),
        "p50_deg": percentile_sorted(slopes, 50),
        "p90_deg": percentile_sorted(slopes, 90),
        "p99_deg": percentile_sorted(slopes, 99),
        "max_deg": max(slopes),
    }

    # ---- 视觉阈值（按分位标定；视觉参数，非土地覆盖/湿地/水位观测） ---------
    q = height_stats["percentiles_m"]
    thresholds = {
        "water_level_m": WATER_LEVEL_M,
        "height_band_low_m": q["p10"],
        "height_band_mid_m": q["p25"],
        "height_band_high_m": q["p75"],
        "rock_band_m": q["p90"],
        "slope_gentle_deg": round(slope_stats["p50_deg"], 3),
        "slope_steep_deg": round(slope_stats["p90_deg"], 3),
        "slope_rock_deg": round(slope_stats["p99_deg"], 3),
        "proxy_slope": {
            "slope_gentle": round(proxy_slope(slope_stats["p50_deg"]), 5),
            "slope_steep": round(proxy_slope(slope_stats["p90_deg"]), 5),
            "slope_rock": round(proxy_slope(slope_stats["p99_deg"]), 5),
        },
        "noise": {
            "low_freq_per_m": NOISE_LOW_FREQ_PER_M,
            "low_wavelength_m": round(1.0 / NOISE_LOW_FREQ_PER_M, 1),
            "high_freq_per_m": NOISE_HIGH_FREQ_PER_M,
            "high_wavelength_m": round(1.0 / NOISE_HIGH_FREQ_PER_M, 1),
            "high_freq_range_per_m": list(NOISE_HIGH_FREQ_RANGE),
        },
    }

    meaning = {
        "height_band_low_m": "低带上界 ≈ 高程 p10；低于此带为沿岸低地/深色湿地视觉色（非实测湿地）",
        "height_band_mid_m": "中带（草甸）过渡 ≈ 高程 p25；低带以上、中带以下为湿草甸",
        "height_band_high_m": "高带（高地）下界 ≈ 高程 p75；以上过渡到高地草甸/裸岩",
        "rock_band_m": "裸岩视觉下界 ≈ 高程 p90；需同时满足坡度 steep 以上",
        "slope_gentle_deg": "平缓坡度 ≈ 坡度 p50；平缓低地才允许浅滩/湿地视觉色",
        "slope_steep_deg": "陡坡 ≈ 坡度 p90；陡坡上开始混入裸岩",
        "slope_rock_deg": "强裸露坡度 ≈ 坡度 p99；与高海拔共同驱动裸岩主导",
    }

    result = {
        "dem": {
            "path": str(dem_path),
            "grid": f"{GRID}x{GRID}",
            "spacing_m": SPACING_M,
            "extent_m": EXTENT_M,
            "sha256": sha,
            "manifest_sample_sha256": manifest.get("sample_sha256"),
            "hash_matches_manifest": sha == manifest.get("sample_sha256"),
            "source_url": manifest.get("source_url"),
            "encoding": manifest.get("encoding"),
        },
        "height_stats_m": height_stats,
        "slope_stats_deg": {k: round(v, 3) for k, v in slope_stats.items()},
        "visual_thresholds": thresholds,
        "threshold_meaning": meaning,
        "disclaimer": (
            "以上阈值/坡度/噪声频率均为视觉参数，按真 DEM 分位标定，"
            "非土地覆盖、湿地或水位观测；visual_wetness 仅为材质效果，非观测湿度。"
        ),
    }

    print("=== JSON（可核对） ===")
    print(json.dumps(result, ensure_ascii=False, indent=2))

    print("\n=== Markdown 表 ===")
    print("| 指标 | 数值 | 口径 |")
    print("|---|---|---|")
    print(f"| DEM 网格 | {GRID}×{GRID} f32 (LE) | 原始高程米，只读 |")
    print(f"| 格距 / 范围 | {SPACING_M:.4f} m / {EXTENT_M:.3f} m | manifest 口径 |")
    print(f"| SHA256 | {sha} | 与 manifest.sample_sha256 一致：{result['dem']['hash_matches_manifest']} |")
    print(f"| 高程 min | {height_stats['min_m']:.3f} m | 真 DEM 实测 |")
    print(f"| 高程 max | {height_stats['max_m']:.3f} m | 真 DEM 实测 |")
    print(f"| 高程 mean | {height_stats['mean_m']:.3f} m | 真 DEM 实测 |")
    for p in PERCENTILES:
        print(f"| 高程 p{p} | {q[f'p{p}']:.3f} m | 真 DEM 实测分位 |")
    for k, v in slope_stats.items():
        print(f"| 坡度 {k} | {v:.3f} ° | 前向差分合成梯度，真 DEM 实测 |")

    print("\n| 视觉阈值 | 数值 | 含义（视觉参数，非实测） |")
    print("|---|---|---|")
    print(f"| water_level_m | {thresholds['water_level_m']:.2f} m | 契约固定视觉水位，非实测水位 |")
    print(f"| height_band_low_m | {thresholds['height_band_low_m']:.3f} m | {meaning['height_band_low_m']} |")
    print(f"| height_band_mid_m | {thresholds['height_band_mid_m']:.3f} m | {meaning['height_band_mid_m']} |")
    print(f"| height_band_high_m | {thresholds['height_band_high_m']:.3f} m | {meaning['height_band_high_m']} |")
    print(f"| rock_band_m | {thresholds['rock_band_m']:.3f} m | {meaning['height_band_low_m'] if False else meaning['rock_band_m']} |")
    print(f"| slope_gentle_deg | {thresholds['slope_gentle_deg']:.3f} ° | {meaning['slope_gentle_deg']} |")
    print(f"| slope_steep_deg | {thresholds['slope_steep_deg']:.3f} ° | {meaning['slope_steep_deg']} |")
    print(f"| slope_rock_deg | {thresholds['slope_rock_deg']:.3f} ° | {meaning['slope_rock_deg']} |")
    print(f"| 低频噪声频率 | {NOISE_LOW_FREQ_PER_M} /m（波长 {1.0/NOISE_LOW_FREQ_PER_M:.0f} m） | 扰动分层边界，视觉参数 |")
    print(
        f"| 高频噪声频率 | {NOISE_HIGH_FREQ_PER_M} /m（波长 {1.0/NOISE_HIGH_FREQ_PER_M:.1f} m，"
        f"区间 {NOISE_HIGH_FREQ_RANGE[0]}–{NOISE_HIGH_FREQ_RANGE[1]}） | 微扰粗糙度/法线，视觉参数 |"
    )

    print("\n" + result["disclaimer"])


if __name__ == "__main__":
    main()
