#!/usr/bin/env python3
"""Construct a portable static web root from *public runtime files* only.

Run both locked builds first. Never recursively copy the checkout or data/.
A fresh destination is required: a previous snapshot cannot leak into a release.
"""
import json
import re
import shutil
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2] / "experience"
DEST = Path(sys.argv[1]).resolve()
tracked = set(subprocess.check_output(
    ["git", "ls-files", "-z", "--", "."], cwd=ROOT).decode().split("\0"))
files = set()


def take(path):
    # Model names are basenames and tile keys are validated below. Check all
    # source components too: never publish a tracked link into a private tree.
    p = ROOT / path
    if p.resolve() != p or not p.is_file() or p.stat().st_size == 0:
        raise ValueError(f"missing, empty or linked runtime file: {path}")
    files.add(path)


def runtime_names(source, pattern):
    names = set(re.findall(pattern, (ROOT / source).read_text(encoding="utf-8")))
    if not names:
        raise ValueError(f"runtime catalog has no entries: {source}")
    return names


# Adjacent scripts are committed site code. Exclude docs, research, build
# products, authoring models, previews, captures and machine-local files.
for path in tracked:
    if re.fullmatch(r"(web/[\w-]+\.(html|js|mjs|css)|atlas/web/[\w-]+\.(js|mjs|html|css|ogg)|"
                    r"flight-studio/([\w-]+\.(html|js|mjs|css)|lib/([\w.-]+\.js|LICENSE)|"
                    r"models/[a-z-]+\.glb))", path):
        take(path)
for path in ("web/index.html", "web/acceptance-probe.js", "atlas/web/index.html",
             "atlas/web/atlas.js", "atlas/web/stream.js", "atlas/web/source.json",
             "flight-studio/index.html", "flight-studio/lib/LICENSE"):
    take(path)
for stem in ("web/pkg/tidal_engine", "atlas/web/tidal_atlas"):
    for suffix in (".js", "_bg.wasm", "_bg.wasm.b64"):
        take(stem + suffix)
for name in ("tidal_engine.d.ts","tidal_engine_bg.wasm.d.ts"):
    take("web/pkg/" + name)
models = "assets/models/"
for name in runtime_names("engine/src/models_m01_m10.rs", r'"([\w.-]+\.glb(?:\.b64)?)"'):
    take(models + name)
for name in runtime_names("engine/src/lanes.rs", r'"([\w.-]+\.glb(?:\.b64)?)"'):
    take(models + ("" if name.startswith("biome_") else "lanes7_12/") + name)
for name in ["albedo", "detail"]:
    take(models + f"scene_pbr_atlas_{name}.png")
atlas = "atlas/web/"
for name in runtime_names(atlas+"atlas.js", r"loadMap\(['\"]([\w-]+)['\"]\)"):
    take(atlas + f"maps/{name}.bin.gz.b64")
tiles = json.loads((ROOT / atlas / "source.json").read_text())["tiles"]
if not tiles or any(not re.fullmatch(r"[0-9]+-[0-9]+", key) for key in tiles):
    raise ValueError("missing or invalid tiles catalog")
for key in tiles:
    take(atlas + f"tiles/{key}.gz.b64")

# Authoring resources are not release inputs. Even a local untracked file
# that replaced a now-missing required asset must not enter the artifact.
generated = {stem + suffix for stem in ("web/pkg/tidal_engine", "atlas/web/tidal_atlas")
             for suffix in (".js", "_bg.wasm", "_bg.wasm.b64")}
if files - tracked - generated:
    raise ValueError("untracked runtime inputs: " + str(sorted(files-tracked-generated)))
DEST.mkdir(parents=True, exist_ok=False)
for path in sorted(files):
    target = DEST / path
    target.parent.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(ROOT / path, target)
print(f"staged {len(files)} files ({sum((DEST/p).stat().st_size for p in files)} B; not cold-load bytes)")
