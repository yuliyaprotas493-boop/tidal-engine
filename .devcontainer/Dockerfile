# Cloud build environment for tidal-engine.
# Locks the toolchain so Codespaces, CI and any fresh clone build the same way.
# No secrets are baked in; credentials belong in Codespaces/Actions Secrets only.
FROM mcr.microsoft.com/devcontainers/rust:1-bookworm

# wasm-bindgen CLI must match the wasm-bindgen crate pinned by the build
# (experience/engine/build.ps1 enforces 0.2.130).
ARG WASM_BINDGEN_VERSION=0.2.130

RUN apt-get update \
    && apt-get install -y --no-install-recommends binaryen python3 \
    && rm -rf /var/lib/apt/lists/*

RUN rustup target add wasm32-unknown-unknown \
    && cargo install wasm-bindgen-cli --version "${WASM_BINDGEN_VERSION}" --locked \
    && wasm-bindgen --version \
    && wasm-opt --version
