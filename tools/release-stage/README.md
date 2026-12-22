# Two-release online flight staging (opt-in; does not deploy)

This tool builds a **new local directory** containing two actual public game revisions. It does not push, change GitHub Pages settings, publish a site, contact the CDN, or modify the old single-file/offline export. The normal game and publishing workflow remain untouched.

```sh
cd tools/release-stage
npm ci --ignore-scripts
npm test
node stage.mjs --repo=/path/to/public-checkout --old=<40-character-previous-main> --new=<40-character-current-main> --out=/new/local/site/tidal-engine
python -m http.server 8000 --bind 127.0.0.1 --directory /new/local/site
```

Open `http://127.0.0.1:8000/tidal-engine/experience/web/?journey=1&habitat=riisa&sky=clear`. Prefix is configurable (default `/tidal-engine/`). `public-paths.json` deliberately allowlists only tracked public camera, cartography, JS/WASM, surveyed teaching, model and score files for this entry graph. New resources need explicit review. No local GPS or untracked files are copied. No request containing a player position is introduced. Operational authoring tools and other separately hosted subsystems are not publishing targets of this program.

### What this prevents
A tab holds onto the immutable code under `r/<commit>/` when a new version is published. A same-origin resolver maps the release's known data/WASM to immutable pool objects; relative imports and vendors keep their module semantics. The Three.js vendor group is cached once per vendor revision. Two new downloads are not forced. We parse actual JS with Acorn rather than editing shader strings/comments or globally monkeypatching browser fetch/URL. Public assets, variable queries and request options retain meaning. Regular file, map-only and local upload paths are not routed to a server for validation.

### Recovery and release limits
The staging folder includes a current pointer (`experience/web/index.html`), a copy in `switch/active.html`, and a rollback copy in `switch/rollback.html`. While exercising rollback one may **copy** the desired pointer over the staging HTML; old tabs keep their generation. A missing core entry never silently substitutes another generation: its visible recovery link takes the user to the previous full release and keeps the query/fragment. If the resolver itself is missing, HTML provides its own rescue control. Optional unsupported or missing wildlife retains the usual per-feature fallback.

**Do not replace the live repository/site root with this isolated output.** An actual cutover requires preserving pre-existing canonical links for older tabs and other subsystems, atomically activating a separately verified whole artifact, retaining previous releases for an explicit time window (not just the two samples here), collecting only objects unreachable from every retained generation, and observing byte quotas. The fallback link requires the last successful release to remain present. A local user-selectable original 3104 file is not part of this repository; its validated positive playback is an outstanding local acceptance gate if no authorized fixture is available. Software GPU measurements aren't phone frame-rate evidence.

A browser integration gate is available: `python check_browser.py --site /new/local/site --chromium /path/to/chromium --out /tmp/public-test-receipt.json --offline /path/to/PUBLIC-teaching.html --native`. It mutates only the local rehearsal pointer to exercise rollback; don't point it at a live document root. `--native` requires a usable WebGPU browser/device to test a real device-loss handoff. The old/new precise-goose pair tested is #95 → #94 (`cd5e288c` → `14e0ff67`); the check can also exercise a generic pair when the optional goose pack is unchanged. The local-input negative test does not imply successful positive research-file replay.
