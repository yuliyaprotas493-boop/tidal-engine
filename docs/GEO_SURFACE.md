# GeoSurface: public survey grids on the existing Rust renderer

`experience/engine/src/geo_surface.rs` supplies WGS84 outer-edge bounds, explicit north-first/south-first row order, optional NoData, class-at-coordinate, and height-in-a-named-datum. A geographic cell outside the window is not silently clamped to the last cell. Categorical textures are `R8Uint` and must use WGSL integer `textureLoad`. For `R8Unorm` elevation, filter at cell centres and scale the normalized result by `255 * metres_per_code`, then add `zero_m`. If a producer uses NoData, shaders must implement the same validity rules as the CPU; hardware interpolation alone is not a validity check. Do not treat measured ground as a bird's measured altitude.

`GpuRaster::upload(&device, &queue, grid, raw)` consumes the existing renderer's device and queue. It allocates one byte per cell, one level, no extra graphics context. The module performs no fetch, private data access, inference about routes, or per-frame readback. Source licensing, public teaching gates, streaming, regional fallback and the 2% height seam blend belong at the dataset/scene boundary.

## Acceptance and limits

`cargo test --locked --release geo_surface` covers boundary ownership, both row orders, true zero elevation, invalid dimensions/coverage, and NoData with nonzero filter weights. In Chromium on SwiftShader the separate migration probe read the public ESA WorldCover 2021 Riisa grid (1,656 × 852, raw SHA-256 `ebfc2661f0c07aa77b05731ab53291ac4bc579cffdcfd439502947f97731721e`). All 1,410,912 cells agreed between CPU JS, CPU Rust/WASM, actual Three/WebGL2 R8, and a Rust/wgpu/WGSL R8Uint render/readback. This is raster semantics evidence, not a game benchmark or a finished WebGPU scene.

The default Three flight does **not** change in this step. Migrate camera/world snapshots, measured terrain, lighting, canopy, birds, then switch renderer at startup only after the same flights pass; never run two devices side by side in gameplay. Use feature parity, 720p frame-time distribution on actual hardware, cold-start and size budgets as switch gates. Keep the current route available where WebGPU is unavailable.
