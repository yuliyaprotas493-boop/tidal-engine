#!/usr/bin/env bash
set -euo pipefail

ATLAS_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
WEB_DIR="$ATLAS_DIR/web"
EXPECTED_BINDGEN="wasm-bindgen 0.2.130"

ACTUAL_BINDGEN="$(wasm-bindgen --version)"
if [[ "$ACTUAL_BINDGEN" != "$EXPECTED_BINDGEN" ]]; then
  echo "Expected $EXPECTED_BINDGEN, found $ACTUAL_BINDGEN" >&2
  exit 1
fi

cargo build --locked --release --target wasm32-unknown-unknown \
  --manifest-path "$ATLAS_DIR/Cargo.toml"

WASM="$ATLAS_DIR/target/wasm32-unknown-unknown/release/tidal_atlas.wasm"
[[ -f "$WASM" ]] || { echo "Expected WASM missing: $WASM" >&2; exit 1; }

wasm-bindgen "$WASM" --target web --out-dir "$WEB_DIR" --no-typescript

PKG_WASM="$WEB_DIR/tidal_atlas_bg.wasm"
PAIR_CHECK="$ATLAS_DIR/../../tools/release/check-pair.mjs"
if command -v wasm-opt >/dev/null; then
  BEFORE=$(stat -c%s "$PKG_WASM" 2>/dev/null || stat -f%z "$PKG_WASM")
  TMP_OPT="$WEB_DIR/tidal_atlas_bg.opt.wasm"
  if wasm-opt \
      --enable-sign-ext --enable-bulk-memory --enable-mutable-globals \
      --enable-nontrapping-float-to-int --enable-reference-types \
      --enable-multivalue \
      -Oz "$PKG_WASM" -o "$TMP_OPT"; then
    AFTER=$(stat -c%s "$TMP_OPT" 2>/dev/null || stat -f%z "$TMP_OPT")
    if [[ "$AFTER" -lt "$BEFORE" ]] && node "$PAIR_CHECK" "$WEB_DIR/tidal_atlas.js" "$TMP_OPT" open_atlas; then
      mv "$TMP_OPT" "$PKG_WASM"
      echo "wasm-opt -Oz applied: $BEFORE -> $AFTER bytes"
    else
      echo "candidate did not shrink or failed initialization; kept bindgen output"
      rm -f "$TMP_OPT"
    fi
  else
    rm -f "$TMP_OPT"
  fi
fi

node "$PAIR_CHECK" "$WEB_DIR/tidal_atlas.js" "$PKG_WASM" open_atlas
python3 -m base64 "$PKG_WASM" > "$PKG_WASM.b64"

SIZE=$(wc -c < "$PKG_WASM")
B64_SIZE=$(stat -c%s "$WEB_DIR/tidal_atlas_bg.wasm.b64")
echo "tidal_atlas_bg.wasm (decoded): $SIZE bytes"
echo "tidal_atlas_bg.wasm.b64:       $B64_SIZE bytes"
if [ "$SIZE" -gt 3145728 ]; then
  echo "ERROR: atlas wasm exceeds 3 MB budget" >&2
  exit 1
fi
echo "Atlas Build OK"
