# V1 Seventh Cut Integration (2026-12-21)

Heads (read-only ls-remote + GitHub API, no clone/run/build):
main 61a5d0e (new since sixth cut; only experience/web/index.html,
"Replay: reuse great-circle constants within a route segment") /
feat/desktop-controls 91beca4 / integrate/00-world c94cdec /
feat/global-terrain-streaming f7a4193 /
feat/physical-sky-atmosphere 143c196 / audio/spatial-engine
c0b887f. Six branches, no showcase. One-to-six-cut patch files
(24) x 6 heads = 144 x 404: not applied anywhere.

Sixth-cut Gemini fifth-round re-review (short prompt): conditional
pass; residuals = independent diff review + rerun tests, live
browser measurement, probe content-type/non-empty/redirect bounds.
B3 probeEvidenceOk addresses the probe bound; live measurement
still pending clone confirmation (do not repeatedly urge).

New patch files (single writer, shared entry untouched):
- experience/web/tile-extract-runbook.js (B3): route bbox from
  caller-supplied points (unknown route fail-closed, no invented
  coordinates, private trajectory never copied), numeric-only
  `versatiles convert --bbox ... --bbox-border 3 --min-zoom 0
  --max-zoom 10` remote extract command (no 4.4GB planet download),
  .sha256 companion parse, strict probe evidence. Verified stays
  false, endpoint null; flip only via tile-selfhost flipReadiness.
- experience/web/orbit-contract.js (C3): DOM <-> desktop
  set_replay_orbit(yaw,elevation,zoom) contract, Follow-only,
  wrap/clamp, drag-vs-click threshold, reset preserves stage.
  Yaw sign unverified until live measurement.
- experience/web/chapter-table.js (10/10b): S1-S6 110s skeleton as
  data, all implemented:false; S1 states Finland meadow != 3104
  case; S2/S6 badge illustrative; S5 full dark no fake light,
  moonset <5min not yet met. Quality five are deps sequenced after
  00 integration terrain; copy photo method, not baked sun.
- recording-catalog.js D3: XC96532 via Wikimedia Commons verified
  CC-BY-SA-3.0 (Jonathon Jongsma, 2012-03-10, 323115B, sha256
  recorded, Commons sha1 matches download). SA not yet
  acknowledged: ENTRIES stays empty, goose_call gap, other 6 slots
  gap, synthetic labelled non-historical.

Order after clone confirmation (reserve A): single writer
c94cdec -> merge main 61a5d0e (watch index.html single-writer
mount) -> cherry-pick desktop -> apply one-to-seven-cut patches ->
mount earth-entry-dom + chapter-table + orbit-contract in index ->
rebuild pkg from source -> push integrate/00-world, read back ->
browser full chain screenshots/recording + stereo + 720p30 +
yaw/orbit anchors. Not V1 complete, not device-verified.
