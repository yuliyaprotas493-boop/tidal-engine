# Riisa · single-device Rust/WebGPU migration gate

Open [the renderer comparison pilot](../../../web/geo-pilot.html) over HTTPS or localhost. The default game does not import, prefetch, or initialise this pilot. It is not a replacement player or a private tracking-file reader. Choose the three buttons to see 6 m, 100 m and 400 m nominal bird clearance from the same public teaching location. The actual eye offset and measured ground elevation differ from the nominal bird height.

## One source, one device

* One WebGPU surface/device/queue, one colour/depth render pass, depth-tested sky, surveyed ground, canopy and botanical-branch pipelines. `prepare_survey_pass` accepts the device and queue of its caller; the host owns them. Never create a second graphics device. On this page, only after pressing the bird button, the existing glTF loader and data adapters from Three r173 are imported for CPU-side asset decoding; no WebGL renderer is created.
* Fixed same-origin Riisa table only. The two established decoders in `survey-ground.mjs` and `study-cover.mjs` read the existing public assets, not copies. Packed height and bank distance are south-first; ESA class IDs are north-first. The existing `geo_surface.rs` uploads one height R8Unorm plus two categorical/distance R8Uint views. The class tint and interpolated bank mask are for drawing only. No smoothing or reinterpretation of the source categorical IDs.
* The measurements are from the Estonian Land and Spatial Development Board: 5 m airborne-laser bare-earth surface (EH2000, not AGL, ellipsoid height or river depth), and ETAK water area boundaries. See [source dates, authors, licence, transforms and footprint](../../../web/survey-tools/GROUND.md). The [ESA WorldCover 2021 v200 class source and attribution](../../../web/riisa-worldcover-2021.json) provide nominal 10 m classes, not individual tree locations or historical land use in 2014. Outside the finite DTM, this port does not invent any terrain. The current production 2% blend ring against the regional mosaic is not yet present; see the cut at the survey boundary.
* `geo-pilot-poses.json` contains fixed public presentation snapshots, 2014-10-05 09:45 UTC at Riisa (58.49247 N, 24.97180 E), captured from the live Three renderer with its surveyed height and full ESA blend active. The 25 camera numbers are eye longitude/latitude/EH2000, yaw/pitch/vertical FOV, reference latitude, sun up/azimuth, then 16 column-major elements of the current clip-from-camera matrix. The 12 optical numbers are the real four-component cloud placement, four-component teaching weather state and four-component secondary sky state from the same draw. These are demonstration cameras, not tracking or weather observations.
* The sky uses the production sky-view optical table (`passage-skylight.js`) and existing cloud/material atlas. Terrain uses the shared geographic matrix, categorical colour, actual signed distance to the bank and a distance-filtered Fresnel water surface. Same matrix does not imply equal visual fidelity: the sampled stands and shared physical stems are now visible, but the ground-level canopy shadows, full overhead optical cover, flock, rain geometry, exact night rendering, sound and maps are not yet equivalent. No new scientific inference.
* Conservative CPU frustum coverage keeps every 5 m terrain cell that could be visible, including at the near plane; it never invents coarser heights. A still view draws only on change. The explicit flight button uses the existing public simulation, WGS84/metre pose, space/shift to climb/descend and A/D to turn. The real 5 m bare-earth surface enforces clearance. Reaching the surveyed window boundary or leaving the tab pauses flight. There is no claim of full play/collision parity, no public pilot route masquerading as 3104, and no background second renderer.

The same three-species numerical branch/root/leaf template and individual stem generator used in the production Three path supply the close trees; middle crowns and distant integrated stand tiles reuse the same woodland atlas. Source land classification is measured, but stem locations and species composition are illustrative, not inventory data.

## Rebuild and verify

Rust target `wasm32-unknown-unknown`, the repository Cargo.lock, `wasm-bindgen-cli 0.2.130`, Python 3. From the repository root:

    sh experience/engine/scripts/build_geo_pilot.sh
    python3 -m http.server --bind 127.0.0.1 8000
    # Open http://localhost:8000/experience/web/geo-pilot.html

To independently verify in a WebGPU browser, open the page, choose each height, inspect the drawing buffer at 720×405, and verify the normal game made zero requests for this opt-in package. The two paths under `geo-pilot-pkg/` are generated only by the above script; don't use the default player's WASM bindings for this example. A browser without WebGPU must display a readable error here; the normal game is unaffected. This is not a hardware frame-rate certification.

## Migration exit gate

The goal is to install these layers on the common Rust/wgpu renderer, consuming the live shared camera/terrain/weather and a single device, not to maintain an independent second game. Keep the existing playable Three path until the same navigation, forest/animal animation, effects, controls and mobile performance pass side-by-side on hardware. Measurements for this standalone pass cannot be reported as a whole-game speed-up.


## Optional primary subject

The bird button loads the same public white-fronted-goose glTF once (12 original primitives, 73,140 triangles, 43,995 source vertices, 62 joints). Seven authored images are shared across primitives. The same glTF geometry, UVs, original normals, base colour, eye IOR/specular factor, joint weights and bind matrices drive the single WebGPU depth buffer. The original 62-joint module is used when available; the same animation mixer is a labelled CPU fallback. This is a simulated teaching bird, not a measured trajectory. Other species, formation AI, near/far bird LOD, all existing optics and platform parity are not claimed here.

Base images are interpreted as sRGB, authored normal maps as linear data. After first load WebGPU builds the permanent, trilinearly filtered mip chain once, on this device, without any second asset. Only the selected bird's 4,160-byte model/bind/palette packet changes on a moving frame; static shots do not run a hidden animation loop. Original sun/hemisphere/rim light values and the AgX display transform are ported from the project's Three r173 path (Three.js under MIT; see the vendored licence). Cold first frame, not exact animation phase, is not an appropriate visual comparison; compare source geometry in a fixed physical pose.


With Playwright/Pillow/NumPy installed, run `python3 experience/engine/scripts/check_geo_hero.py --out ./geo-evidence`; for an explicitly software-only run add `--swiftshader` (and optionally `--chromium PATH`). The check starts a loopback HTTP server in the repository, captures before/after and a real keyboard turn, and independently checks actual draw counts, device/context counts, one GLB request, observed pose backend and projected silhouette changes.
