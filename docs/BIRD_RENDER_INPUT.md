# Reusing the live bird in a single-device renderer

`experience/web/bird-render-input.js` is a **CPU data adapter**, not a renderer. It reads the already decoded public `white-fronted-goose.glb`. It neither requests an adapter/device, constructs a WebGL renderer nor starts a second clock. Do not fetch the GLB a second time to switch backends. The stock browser still chooses and lights its own renderer; using this module does not prove visual parity with it.

```js
// asset = the GLTFLoader result already owned by the host. Pass its existing decoded object.
// indexBytes optional: request the current wingmate.idx only if near/middle LOD is needed.
const src = readBirdRenderSource(asset, indexBytes);
const group = await openPoseGroup(src.clips).catch(() => null); // optional shared Rust CPU group
const actors = [src.instantiate(group)]; // persistent, one per actor, up to 8 in each group

// Both times are authored clip seconds. Heading/roll/scale are in the model-to-world matrix.
// Include no second orientation correction: the adapter supplies the live asset's forward alignment.
for (const [i,a] of actors.entries()) {
  a.prepare(world[i], beatSeconds[i], glideSeconds[i], glideWeight[i]); // 0 = flap, 1 = glide
}
for (const a of actors) {
  const f = a.finish(); // first flush computes this Rust cohort, callers do not run another Mixer
  // For a single actor, a.update(world, beatSeconds, glideSeconds, glideWeight) does both steps.
  // Upload f.palette once per posed actor, then bind/draw each primitive with f.matrices[i].
}
```

- `primitives[]`: all twelve glTF parts, including iris film, eyelids, bill and feather field. Each has its material index and optional typed attributes. Do not silently use the two reduced wingmate LODs as the close hero. Attribute `byteOffset` is relative to its exported **typed view**, not its backing ArrayBuffer. Honor byteStride, normalized flag, component type, index type and count. Source storage is read-only/shared.
- `materials[]`: source linear base color and opacity (do not multiply twice), vertex colors, roughness, metalness, alpha/double-sidedness, normal and scalar textures, normal scale, glTF specular/IOR. For each texture use the original image once, correct UV channel/transform, flip, wrapping/filtering and color space. Feather/base color maps are sRGB, normals are **not**. UV arrays may be absent for untextured primitives. Apply mapped normals in tangent space; when tangents are absent, reconstruct a tangent basis from normal and UV derivatives, rather than interpreting the normal map as world directions. Connect the same sun/sky/weather state as the world.
- `lod.near/middle` (if requested): existing 17,526 / 4,830 triangle **indices**, sharing one set of 5,811 vertices. Per-vertex `part` indexes `lod.materials`. The combined LOD **color already includes** the base color factor and source vertex color; don't multiply it twice. These are the same indices/material selections used by the current wingmates.
- `frame.palette`: 62 original joint matrices, column-major f32, 992 values/3,968 B. Each `matrices[i]` gives the original per-primitive column-major model/bind/bindInverse views. Vertex position is `model * bindInverse * sum(weight * jointMatrix) * bind * position`. The model and bind matrices change with the actor; do not apply world transforms twice. Pad GPU dynamic offsets only according to that device's alignment. Normals need the corresponding direction transform.
- CPU animations are public authored **simulations**, not a tracked pose of bird 3104. JavaScript fallback uses the two original clips rather than altering their timing. Each actor owns a copied rig but shares vertex data, textures and the two clip definitions. Dispose the cohort and actors together, not by repeatedly registering new actors in a single persistent eight-slot group.

## Checking the adapter

In a local checkout, `python -m http.server 8000`; then run `python tests/check_bird_render_input.py http://127.0.0.1:8000` with Playwright Chromium installed (optional explicit path via `TIDAL_CHROMIUM`). The test denies graphics-context creation and compares the original public glTF loader/Mixer to the adapter for 1/3/7 birds and five phases, including tilted/translating model matrices. It checks sRGB vs linear normals, all material names/eye optics, shared vertex arrays, one model request, 54,560 palette values, and 3D world-space vertex agreement. It does not report GPU speed or game screenshots.

### Shared source buffers for close/middle flock companions

If the hero is already resident on a rendering device, use `readBirdRenderSource(asset)` **without** requesting compact geometry, then `readCompanionIndexGroups(source, wingmateBytes)`. Each of the 12 entries identifies an existing source `primitive` and `material`, and two read-only Uint16 views, `near` and `middle`, into the original official 44,864-byte LOD-index file. These indices are local to that exact original primitive; **do not** use the shared compact vertex array from `source.lod`, or apply its vertex base-colour multiplication a second time. No extra vertex, texture, model, graphics context, or per-actor index buffer is required. Each actor still has its own world transform and sampled 62-joint palette.

Typical little-endian devices may upload the entire index file once (its total length is four-byte aligned); draw a group using its two-byte start index and element count. Subtract the supplied view's own byte offset when the file occupies a slice. Unaligned/non-native input falls back to decoded arrays; in that case pack each returned segment into a suitably aligned device index buffer instead of deriving a source-file offset. LOD is optional: absence/incompatibility must not interrupt the surrounding scene.

The existing localhost CPU gate above checks both levels against all 357,696 original position, normal, UV, joint and weight components indexed in the compact meshes, plus truncation, invalid indices, sliced input, one GLB request, and zero graphics contexts. This verifies geometry equivalence, not device FPS or a complete renderer.
