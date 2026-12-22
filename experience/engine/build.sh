#!/usr/bin/env bash
# Linux/macOS equivalent of build.ps1 for Codespaces and GitHub Actions.
# Builds the WASM engine and emits experience/web/pkg/{tidal_engine.js,
# tidal_engine_bg.wasm}. Sizes printed at the end are measured from disk.
set -euo pipefail

ENGINE_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
EXPERIENCE_DIR="$(dirname "$ENGINE_DIR")"
WEB_DIR="$EXPERIENCE_DIR/web"
PKG_DIR="$WEB_DIR/pkg"
EXPECTED_BINDGEN="wasm-bindgen 0.2.130"

# Public terrain sample: fetch only when missing (same rule as build.ps1).
DATA_SAMPLE="$EXPERIENCE_DIR/data/terrain/finland-129x129.f32"
if [[ ! -f "$DATA_SAMPLE" ]]; then
  python3 "$ENGINE_DIR/scripts/fetch_terrarium.py"
fi

command -v cargo >/dev/null || { echo "cargo not found" >&2; exit 1; }
command -v wasm-bindgen >/dev/null || {
  echo "wasm-bindgen not found; install 0.2.130 (see .devcontainer/Dockerfile)" >&2
  exit 1
}
ACTUAL_BINDGEN="$(wasm-bindgen --version)"
if [[ "$ACTUAL_BINDGEN" != "$EXPECTED_BINDGEN" ]]; then
  echo "Expected $EXPECTED_BINDGEN, found $ACTUAL_BINDGEN" >&2
  exit 1
fi

RUSTFLAGS="${RUSTFLAGS:-} -C target-feature=+simd128" \
  cargo build --locked --release --target wasm32-unknown-unknown \
  --manifest-path "$ENGINE_DIR/Cargo.toml"

WASM="$ENGINE_DIR/target/wasm32-unknown-unknown/release/tidal_engine.wasm"
[[ -f "$WASM" ]] || { echo "Expected WASM artifact missing: $WASM" >&2; exit 1; }

mkdir -p "$PKG_DIR"
# Input must be named tidal_engine.wasm so bindgen derives the pkg file names.
wasm-bindgen "$WASM" --target web --out-dir "$PKG_DIR"

PKG_WASM="$PKG_DIR/tidal_engine_bg.wasm"
[[ -f "$PKG_WASM" && -f "$PKG_DIR/tidal_engine.js" ]] || {
  echo "wasm-bindgen output incomplete in $PKG_DIR" >&2
  exit 1
}

# wasm-opt -Oz on the wasm-bindgen output only. Optimizing the raw cargo wasm
# before bindgen produced a module that trapped at runtime; do not reorder.
PAIR_CHECK="$ENGINE_DIR/../../tools/release/check-pair.mjs"
if command -v wasm-opt >/dev/null; then
  BEFORE=$(stat -c%s "$PKG_WASM" 2>/dev/null || stat -f%z "$PKG_WASM")
  TMP_OPT="$PKG_DIR/tidal_engine_bg.opt.wasm"
  if wasm-opt \
      --enable-sign-ext --enable-bulk-memory --enable-mutable-globals \
      --enable-nontrapping-float-to-int --enable-reference-types \
      --enable-multivalue --enable-simd \
      -Oz "$PKG_WASM" -o "$TMP_OPT"; then
    AFTER=$(stat -c%s "$TMP_OPT" 2>/dev/null || stat -f%z "$TMP_OPT")
    if [[ "$AFTER" -lt "$BEFORE" ]] && node "$PAIR_CHECK" "$PKG_DIR/tidal_engine.js" "$TMP_OPT" start set_biome; then
      mv "$TMP_OPT" "$PKG_WASM"
      echo "wasm-opt -Oz applied: $BEFORE -> $AFTER bytes"
    else
      rm -f "$TMP_OPT"
      echo "candidate did not shrink or failed initialization; kept bindgen output"
    fi
  else
    rm -f "$TMP_OPT"
    echo "wasm-opt failed; kept bindgen output" >&2
  fi
else
  echo "wasm-opt not found; optimization skipped"
fi

echo "tidal_engine.js:      $(stat -c%s "$PKG_DIR/tidal_engine.js" 2>/dev/null || stat -f%z "$PKG_DIR/tidal_engine.js") bytes"
echo "tidal_engine_bg.wasm: $(stat -c%s "$PKG_WASM" 2>/dev/null || stat -f%z "$PKG_WASM") bytes"
# snapshot.html and text-only hosts must receive these exact optimized bytes.
node "$PAIR_CHECK" "$PKG_DIR/tidal_engine.js" "$PKG_WASM" start set_biome
python3 -m base64 "$PKG_WASM" > "$PKG_WASM.b64"
echo "Build OK"
