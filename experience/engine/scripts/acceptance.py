#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
W5 可重复运行的验收度量脚本（Tidal Engine 3A 优化）。

只读：本脚本不修改仓库内任何文件，不运行构建，不操作浏览器/CDP。
仅使用 Python 3 标准库，不依赖 numpy。

用法：
    python acceptance.py            # 普通中文 PASS/FAIL 清单
    python acceptance.py --json     # 机器可读 JSON 结果

退出码：任一硬校验（数据完整性 / 体积过线 / 首下载过线）失败时为 1，否则为 0。
待测项（如低配帧率）状态记为 pending，不计为失败。
"""

from __future__ import annotations

import argparse
import hashlib
import json
import math
import re
import subprocess
import sys
from datetime import datetime, timezone
from pathlib import Path

# ---------------------------------------------------------------------------
# 路径定位（脚本位于 experience/engine/scripts/acceptance.py）
# ---------------------------------------------------------------------------
SCRIPT = Path(__file__).resolve()
EXPERIENCE_DIR = SCRIPT.parents[2]
DATA_DIR = EXPERIENCE_DIR / "data"
TERRAIN_DIR = DATA_DIR / "terrain"
WEB_DIR = EXPERIENCE_DIR / "web"
ENGINE_DIR = EXPERIENCE_DIR / "engine"
RELEASE_DIR = ENGINE_DIR / "target" / "wasm32-unknown-unknown" / "release"

CSV_PATH = DATA_DIR / "白额雁3104夜间轨迹_20140930.csv"
F32_PATH = TERRAIN_DIR / "finland-129x129.f32"
PNG_PATH = TERRAIN_DIR / "terrarium-z10-x598-y284.png"
MANIFEST_PATH = TERRAIN_DIR / "manifest.json"
INDEX_HTML = WEB_DIR / "index.html"
PKG_DIR = WEB_DIR / "pkg"

# 验收口径（契约 §6 / 3a 验收判定表）
WASM_GATE_BYTES = 3_000_000          # 3 MB（十进制）
WASM_GATE_MIB = 3_145_728           # 3 MiB（二进制定义，括号注明用）
DOWNLOAD_GATE_BYTES = 20_000_000    # 20 MB（十进制）
DOWNLOAD_GATE_MIB = 19.073_486_328_125  # 20,000,000 B 换算的 MiB
R_EARTH_KM = 6371.0088               # 均值半径（km），haversine 用
TRACK_TARGET_KM = 860.14
TRACK_TOL_KM = 0.01
HOURLY_DOWNSAMPLE_TARGET_KM = 858.24
EXPECTED_HEADER = [
    "timestamp_utc", "lat", "lon", "height_above_ellipsoid_m",
    "heading_deg", "dist_from_prev_km", "derived_speed_kmh",
]
EXPECTED_ROWS = 23
EXPECTED_START = "2014-09-30 17:00:06.000"
EXPECTED_END = "2014-10-01 04:00:06.000"
GAP_LIMIT_MIN = 90

STATUS_PASS = "PASS"
STATUS_FAIL = "FAIL"
STATUS_PENDING = "PENDING"
STATUS_INFO = "INFO"


# ---------------------------------------------------------------------------
# 小工具
# ---------------------------------------------------------------------------
def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1 << 16), b""):
            h.update(chunk)
    return h.hexdigest()


def bytes_to_mib(n: int) -> float:
    return n / (1024 * 1024)


def bytes_to_mb(n: int) -> float:
    return n / 1_000_000


def fmt_bytes(n: int) -> str:
    return f"{n:,} B ({bytes_to_mb(n):.3f} MB / {bytes_to_mib(n):.3f} MiB)"


def parse_time(s: str) -> datetime:
    return datetime.strptime(s.strip(), "%Y-%m-%d %H:%M:%S.%f").replace(
        tzinfo=timezone.utc
    )


def haversine_km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dphi = math.radians(lat2 - lat1)
    dlam = math.radians(lon2 - lon1)
    a = math.sin(dphi / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dlam / 2) ** 2
    return 2 * R_EARTH_KM * math.asin(math.sqrt(a))


def check(name: str, status: str, detail: str, hard: bool = True) -> dict:
    return {"name": name, "status": status, "detail": detail, "hard": hard}


# ---------------------------------------------------------------------------
# A. 数据完整性
# ---------------------------------------------------------------------------
def check_terrain_hashes() -> list[dict]:
    checks: list[dict] = []
    if not MANIFEST_PATH.exists():
        return [check("terrain manifest", STATUS_FAIL, f"缺少 {MANIFEST_PATH}")]

    manifest = json.loads(MANIFEST_PATH.read_text(encoding="utf-8"))

    for label, path, key in (
        ("DEM f32", F32_PATH, "sample_sha256"),
        ("Terrarium PNG", PNG_PATH, "png_sha256"),
    ):
        if not path.exists():
            checks.append(check(label, STATUS_FAIL, f"缺少 {path}"))
            continue
        digest = sha256_file(path)
        size = path.stat().st_size
        expected = manifest.get(key, "")
        ok = digest == expected
        detail = (
            f"{path.name}: {size:,} B · 哈希前 8 位 {digest[:8]} · "
            f"清单 {expected[:8] if expected else '缺失'} · "
            + ("一致" if ok else "不一致")
        )
        checks.append(check(f"{label} SHA-256", STATUS_PASS if ok else STATUS_FAIL, detail))
    return checks


def check_track_csv() -> list[dict]:
    checks: list[dict] = []
    if not CSV_PATH.exists():
        return [check("3104 CSV", STATUS_FAIL, f"缺少 {CSV_PATH}")]

    import csv as csv_mod

    text = CSV_PATH.read_text(encoding="utf-8-sig")
    rows = list(csv_mod.reader(text.splitlines()))
    header, data = rows[0], rows[1:]
    # 去掉尾部空行
    data = [r for r in data if r and any(c.strip() for c in r)]

    # 表头
    header_ok = header == EXPECTED_HEADER
    checks.append(check(
        "CSV 表头列名",
        STATUS_PASS if header_ok else STATUS_FAIL,
        f"实际 {header} · 期望 {EXPECTED_HEADER}",
    ))

    # 行数
    n_rows = len(data)
    checks.append(check(
        "CSV 记录行数",
        STATUS_PASS if n_rows == EXPECTED_ROWS else STATUS_FAIL,
        f"实际 {n_rows} 行 · 期望 {EXPECTED_ROWS} 行",
    ))

    if n_rows != EXPECTED_ROWS:
        return checks

    times, lats, lons, heights = [], [], [], []
    missing_height = 0
    for r in data:
        times.append(parse_time(r[0]))
        lats.append(float(r[1]))
        lons.append(float(r[2]))
        h = r[3].strip()
        heights.append(None if h == "" else float(h))
        if h == "":
            missing_height += 1

    # 时间严格递增
    increasing = all(times[i] < times[i + 1] for i in range(len(times) - 1))
    checks.append(check(
        "CSV 时间严格递增",
        STATUS_PASS if increasing else STATUS_FAIL,
        f"{times[0].isoformat()} → {times[-1].isoformat()}",
    ))

    # 首末时间
    start_str = data[0][0].strip()
    end_str = data[-1][0].strip()
    checks.append(check(
        "CSV 起始/结束时间",
        STATUS_PASS if start_str == EXPECTED_START and end_str == EXPECTED_END else STATUS_FAIL,
        f"起始 {start_str} · 结束 {end_str}（期望 {EXPECTED_START} / {EXPECTED_END}）",
    ))

    # 高度统计
    nonempty_height = n_rows - missing_height
    checks.append(check(
        "CSV 椭球高非空/缺高",
        STATUS_PASS if missing_height == 0 else STATUS_INFO,
        f"非空 {nonempty_height} · 缺高 {missing_height}",
    ))

    # 间隔 >90 分钟
    big_gaps = 0
    for i in range(1, len(times)):
        gap_min = (times[i] - times[i - 1]).total_seconds() / 60
        if gap_min > GAP_LIMIT_MIN:
            big_gaps += 1
    checks.append(check(
        "CSV 间隔 >90 分钟",
        STATUS_PASS if big_gaps == 0 else STATUS_INFO,
        f"间隔 >{GAP_LIMIT_MIN} 分钟的行数 {big_gaps}",
    ))

    # 逐段 haversine 总距离
    total_km = 0.0
    for i in range(1, len(lats)):
        total_km += haversine_km(lats[i - 1], lons[i - 1], lats[i], lons[i])
    diff_km = total_km - TRACK_TARGET_KM
    dist_ok = abs(diff_km) <= TRACK_TOL_KM
    checks.append(check(
        "CSV 逐段重算总距离",
        STATUS_PASS if dist_ok else STATUS_FAIL,
        f"haversine(R={R_EARTH_KM} km) 合计 {total_km:.4f} km · "
        f"目标 {TRACK_TARGET_KM} km · 差值 {diff_km:+.4f} km（容差 ±{TRACK_TOL_KM}）",
    ))

    # 12 点整点抽稀口径（每 2 点取 1，0,2,4,...,22），仅注记，不混加
    idx = list(range(0, n_rows, 2))
    down_km = 0.0
    for i in range(1, len(idx)):
        a, b = idx[i - 1], idx[i]
        down_km += haversine_km(lats[a], lons[a], lats[b], lons[b])
    checks.append(check(
        "CSV 12 点整点抽稀距离（仅注记）",
        STATUS_INFO,
        f"抽稀口径 {len(idx)} 点合计 {down_km:.4f} km · 参考 {HOURLY_DOWNSAMPLE_TARGET_KM} km · "
        f"差值 {down_km - HOURLY_DOWNSAMPLE_TARGET_KM:+.4f} km（不并入总距离）",
        hard=False,
    ))

    # 首末点
    checks.append(check(
        "CSV 首末点坐标",
        STATUS_INFO,
        f"首点 lat={lats[0]:.7f}, lon={lons[0]:.7f}, height={heights[0]} · "
        f"末点 lat={lats[-1]:.7f}, lon={lons[-1]:.7f}, height={heights[-1]}",
        hard=False,
    ))
    return checks


# ---------------------------------------------------------------------------
# B. 构建产物体积
# ---------------------------------------------------------------------------
def check_build_artifacts() -> dict:
    artifacts: list[dict] = []

    # 目标 release 根目录 wasm（含变体，如 .opt.wasm）
    target_wasms: list[Path] = []
    if RELEASE_DIR.exists():
        target_wasms = sorted(RELEASE_DIR.glob("*.wasm"))
    for p in target_wasms:
        artifacts.append({
            "path": str(p.relative_to(EXPERIENCE_DIR)),
            "bytes": p.stat().st_size,
            "note": "release 构建产物",
        })

    # web/pkg 部署产物
    pkg_wasm = PKG_DIR / "tidal_engine_bg.wasm"
    pkg_js = PKG_DIR / "tidal_engine.js"
    for p, note in ((pkg_wasm, "web 部署 wasm"), (pkg_js, "web 部署 JS glue")):
        if p.exists():
            artifacts.append({
                "path": str(p.relative_to(EXPERIENCE_DIR)),
                "bytes": p.stat().st_size,
                "note": note,
            })

    # 体积判定：release 构建产物与 web 部署产物分别按 3 MB 口径判定，任一超线即 FAIL。
    checks: list[dict] = []
    wasm_artifacts = [a for a in artifacts if a["path"].endswith(".wasm")]
    for a in wasm_artifacts:
        n = a["bytes"]
        over = n > WASM_GATE_BYTES
        checks.append(check(
            f"{a['note'].split()[0]} WASM 体积 ≤3 MB",
            STATUS_FAIL if over else STATUS_PASS,
            f"{a['path']}: {fmt_bytes(n)} · 过线 {WASM_GATE_BYTES:,} B "
            f"（3 MB；3 MiB={WASM_GATE_MIB:,} B）· "
            + ("超过目标" if over else "未超目标"),
        ))

    return {"artifacts": artifacts, "checks": checks}


# ---------------------------------------------------------------------------
# C. 首次下载资源清单
# ---------------------------------------------------------------------------
def collect_first_download() -> dict:
    resources: list[dict] = []
    notes: list[str] = []

    if not INDEX_HTML.exists():
        return {"resources": resources, "notes": ["index.html 不存在"],
                "checks": [check("首下载清单", STATUS_FAIL, "缺少 index.html")]}

    html = INDEX_HTML.read_text(encoding="utf-8")

    # index.html 入口文档本身（首屏最先请求）
    resources.append({
        "path": "web/index.html",
        "bytes": INDEX_HTML.stat().st_size,
        "note": "入口 HTML（内联 <style>/<script>，无额外请求）",
    })

    # 从 HTML 提取本地引用：import('./pkg/...')、fetch('../data/...')、src/href
    local_refs: list[str] = []
    for m in re.finditer(r"""(?:import|fetch)\(\s*['"]([^'"]+)['"]\s*\)""", html):
        local_refs.append(m.group(1))
    for m in re.finditer(r"""["']((?:\./|\.\./|/)[^'"]+)["']""", html):
        ref = m.group(1)
        if ref not in local_refs:
            local_refs.append(ref)

    seen = {"web/index.html"}
    for ref in local_refs:
        # 相对 index.html 解析
        resolved = (INDEX_HTML.parent / ref).resolve()
        try:
            rel = str(resolved.relative_to(EXPERIENCE_DIR))
        except ValueError:
            continue
        if rel in seen:
            continue
        seen.add(rel)
        if resolved.exists():
            resources.append({"path": rel, "bytes": resolved.stat().st_size, "note": "index.html 引用"})
        else:
            resources.append({"path": rel, "bytes": None, "note": "index.html 引用（文件缺失）"})

    # 从 tidal_engine.js 正则找 *.wasm
    js_file = PKG_DIR / "tidal_engine.js"
    if js_file.exists():
        js_text = js_file.read_text(encoding="utf-8")
        for m in re.finditer(r"['\"]([^'\"]+\.wasm)['\"]", js_text):
            wasm_name = m.group(1)
            resolved = (PKG_DIR / wasm_name).resolve()
            rel = str(resolved.relative_to(EXPERIENCE_DIR))
            if rel not in seen:
                seen.add(rel)
                if resolved.exists():
                    resources.append({"path": rel, "bytes": resolved.stat().st_size,
                                      "note": "tidal_engine.js 正则引用"})
                else:
                    resources.append({"path": rel, "bytes": None,
                                      "note": "tidal_engine.js 引用（文件缺失）"})

    notes.append("finland-129x129.f32 通过 include_bytes 内嵌在 WASM 中，不单独下载。")
    notes.append("index.html 内联 <style> 与 <script> 无额外网络请求。")

    total = sum(r["bytes"] for r in resources if r["bytes"] is not None)
    missing = [r["path"] for r in resources if r["bytes"] is None]
    over = total > DOWNLOAD_GATE_BYTES
    checks: list[dict] = []
    if missing:
        checks.append(check("首下载资源完整性", STATUS_FAIL, f"缺失资源：{missing}"))
    checks.append(check(
        "首次下载 ≤20 MB",
        STATUS_FAIL if over else STATUS_PASS,
        f"清单合计 {total:,} B ({bytes_to_mb(total):.3f} MB / {bytes_to_mib(total):.3f} MiB) · "
        f"过线 {DOWNLOAD_GATE_BYTES:,} B（20 MB ≈ {DOWNLOAD_GATE_MIB:.3f} MiB）· "
        + ("超过目标" if over else "未超目标"),
    ))
    return {"resources": resources, "notes": notes, "total_bytes": total, "checks": checks}


# ---------------------------------------------------------------------------
# D. 设备与浏览器信息采集（只读，PowerShell CIM）
# ---------------------------------------------------------------------------
def collect_device() -> dict:
    device: dict = {"collected": False}
    ps_commands = [
        ("gpu", "Get-CimInstance Win32_VideoController | Select-Object Name,AdapterRAM,CurrentHorizontalResolution,CurrentVerticalResolution | ConvertTo-Json -Compress"),
        ("cpu", "Get-CimInstance Win32_Processor | Select-Object Name,NumberOfCores,NumberOfLogicalProcessors | ConvertTo-Json -Compress"),
        ("ram", "(Get-CimInstance Win32_ComputerSystem).TotalPhysicalMemory"),
    ]
    results: dict[str, object] = {}
    last_err = ""
    for key, cmd in ps_commands:
        run_cmd = ["pwsh", "-NoProfile", "-Command", cmd]
        try:
            proc = subprocess.run(run_cmd, capture_output=True, text=True, timeout=15)
            if proc.returncode != 0:
                raise RuntimeError(proc.stderr.strip() or "non-zero exit")
            results[key] = proc.stdout.strip()
        except Exception as exc:  # noqa: BLE001 - 失败如实记录
            try:
                run_cmd = ["powershell", "-NoProfile", "-Command", cmd]
                proc = subprocess.run(run_cmd, capture_output=True, text=True, timeout=15)
                if proc.returncode != 0:
                    raise RuntimeError(proc.stderr.strip() or "non-zero exit")
                results[key] = proc.stdout.strip()
            except Exception as exc2:  # noqa: BLE001
                last_err = f"{exc}; fallback: {exc2}"
                results[key] = None

    if any(v is not None for v in results.values()):
        device = {"collected": True, "info": results}
    else:
        device = {"collected": False, "info": None, "error": last_err or "未采集到"}
    return device


# ---------------------------------------------------------------------------
# E. 待测项占位
# ---------------------------------------------------------------------------
def pending_checks() -> list[dict]:
    return [
        check(
            "720p 低配帧率",
            STATUS_PENDING,
            "目标低配设备实测：720p 平均 ≥30 FPS 或 p95 帧时间 ≤33.3 ms；"
            "当前未测，不填猜测值。",
            hard=False,
        ),
    ]


# ---------------------------------------------------------------------------
# 汇总
# ---------------------------------------------------------------------------
def run() -> dict:
    terrain_checks = check_terrain_hashes()
    track_checks = check_track_csv()
    build = check_build_artifacts()
    download = collect_first_download()
    device = collect_device()
    pending = pending_checks()

    all_checks = terrain_checks + track_checks + build["checks"] + download["checks"] + pending
    hard_failures = [c for c in all_checks if c["hard"] and c["status"] == STATUS_FAIL]

    report = {
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "repo": str(EXPERIENCE_DIR.parent),
        "sections": {
            "data_integrity": {
                "terrain": terrain_checks,
                "track": track_checks,
            },
            "build_artifacts": build,
            "first_download": download,
            "device": device,
            "pending": pending,
        },
        "checks": all_checks,
        "hard_failures": [c["name"] for c in hard_failures],
        "overall": STATUS_FAIL if hard_failures else STATUS_PASS,
    }
    return report


def render_text(report: dict) -> str:
    lines: list[str] = []
    lines.append("=" * 72)
    lines.append("Tidal Engine 3A · 验收度量（只读，不修改数据/构建产物）")
    lines.append(f"生成时间(UTC)：{report['generated_at']}")
    lines.append("=" * 72)

    def block(title: str, checks: list[dict]):
        lines.append("")
        lines.append(f"【{title}】")
        for c in checks:
            lines.append(f"  [{c['status']}] {c['name']}")
            lines.append(f"        {c['detail']}")

    block("A1 地形数据完整性", report["sections"]["data_integrity"]["terrain"])
    block("A2 3104 轨迹 CSV", report["sections"]["data_integrity"]["track"])

    lines.append("")
    lines.append("【B 构建产物体积】")
    for a in report["sections"]["build_artifacts"]["artifacts"]:
        if a["bytes"] is None:
            lines.append(f"  - {a['path']}：缺失（{a['note']}）")
        else:
            lines.append(f"  - {a['path']}：{fmt_bytes(a['bytes'])}（{a['note']}）")
    block("B 体积判定", report["sections"]["build_artifacts"]["checks"])

    lines.append("")
    lines.append("【C 首次下载资源清单】")
    for r in report["sections"]["first_download"]["resources"]:
        if r["bytes"] is None:
            lines.append(f"  - {r['path']}：缺失（{r['note']}）")
        else:
            lines.append(f"  - {r['path']}：{fmt_bytes(r['bytes'])}（{r['note']}）")
    for n in report["sections"]["first_download"]["notes"]:
        lines.append(f"  · 注：{n}")
    total = report["sections"]["first_download"].get("total_bytes")
    if total is not None:
        lines.append(f"  合计：{total:,} B ({bytes_to_mb(total):.3f} MB / {bytes_to_mib(total):.3f} MiB)")
    block("C 首下载判定", report["sections"]["first_download"]["checks"])

    lines.append("")
    lines.append("【D 设备信息】")
    dev = report["sections"]["device"]
    if dev["collected"]:
        for k, v in dev["info"].items():
            lines.append(f"  - {k}: {v}")
    else:
        lines.append(f"  - 未采集到：{dev.get('error', '')}")

    block("E 待测项", report["sections"]["pending"])

    lines.append("")
    lines.append("=" * 72)
    lines.append(f"总判定：{report['overall']}")
    if report["hard_failures"]:
        lines.append(f"硬校验失败：{', '.join(report['hard_failures'])}")
    lines.append("=" * 72)
    return "\n".join(lines)


def main() -> int:
    parser = argparse.ArgumentParser(description="Tidal Engine 3A 验收度量脚本")
    parser.add_argument("--json", action="store_true", help="输出机器可读 JSON")
    args = parser.parse_args()

    report = run()

    if args.json:
        print(json.dumps(report, ensure_ascii=False, indent=2))
    else:
        print(render_text(report))

    return 1 if report["overall"] == STATUS_FAIL else 0


if __name__ == "__main__":
    sys.exit(main())
