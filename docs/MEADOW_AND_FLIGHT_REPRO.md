# Field presentation: grass work and white-fronted goose flight

These are rendering and authored-anatomy changes, not fixes to GPS, measured bird behaviour, snow chronology, or species presence. The eye, flight clips and grass use existing runtime resources. No new request or operating charge is required.

**Grass:** in the public meadow, reject an instance before GPU submission only when the GPU's existing bilinear, repeat-wrapped thinning rule will discard it for every fragment. Safety margin includes filter rounding, seed jitter and camera-cell motion. If the byte texture or sampling contract is unknown, use the existing conservative geometry path. Signed map coverage (including open water, exposed rock and ice) is not edited. Run `node --test tests/turf-conservative.test.js`.

**Goose:** the eye refines the existing geometry/material response; its glint follows lighting, not a painted screen highlight. The FlightBeat change removes an extra display bob and stabilizes the head relative to the flapping body. FlightGlide and the six named clips, 62 joints and existing LOD index contract remain. Playback and scientific records do not change. The pose calibration is artistic, not an observed amplitude from bird 3104.

To reproduce the combined GLB from the source published in PR #106 (keep the original separately):
```sh
cd experience/flight-studio
python refine_whitefront_eye.py /path/to/pr106.glb /tmp/white-front-eye.glb
python calibrate_flightbeat.py /tmp/white-front-eye.glb /tmp/white-front-final.glb
```
The resulting GLB is 4,057,660 bytes, SHA-256 `c518afb2f6c1daff09e0f6996fb587df891d24404b1f848e25fbff8840021f81`. Run `node --test tests/whitefront-stabilization.test.js` at repository root. In the real flight studio viewer, compare eye highlights while changing sun angle; in the game compare the main bird with nearby companions across wingbeat and glide. Do not infer whole-game FPS from reduced grass submission counts or publish a still-frame comparison as field footage.
