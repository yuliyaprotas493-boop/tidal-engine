#!/bin/sh
# Builds the independent migration gate only, never the current player package.
set -eu
cd "$(dirname "$0")/.."
WB="${WASM_BINDGEN:-wasm-bindgen}"
test "$("$WB" --version)" = "wasm-bindgen 0.2.130" || { echo 'Requires wasm-bindgen-cli 0.2.130 (locked)' >&2; exit 1; }
cargo build --locked --release --target wasm32-unknown-unknown --features geo-passage-pilot --example passage_geo_pilot
target=$(cargo metadata --locked --no-deps --format-version 1 | python3 -c 'import sys,json; print(json.load(sys.stdin)["target_directory"])')
"$WB" --target web --no-typescript --out-dir ../web/geo-pilot-pkg "$target/wasm32-unknown-unknown/release/examples/passage_geo_pilot.wasm"
