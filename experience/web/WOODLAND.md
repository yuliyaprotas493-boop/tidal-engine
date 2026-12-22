## Free-flight forest

These trees are illustrative vegetation associated with the land-cover mask,
not surveyed individual trees. No photos, tracking data or third-party runtime
requests are added. The checked-in woodland.webp is a deterministic set of
lossless optical projections of eight procedurally grown boreal stands. Its alpha is
coverage; the colour channels encode ambient exposure, species variation,
and the two horizontal directions for relighting. The header row contains
conservative footprint bounds. Standard WebGL2 reads it from the same image.

The default uses depth-separated slices only within a 120 m slant range.
Farther groves use the integrated projection of the *same* volume. No groves
are removed by switching this LOD. A deliberately gradual depth expansion
keeps crossings continuous. Append `?woodland=volume` (or
`&woodland=volume`) for the more expensive low-flight treatment, up to 460 m.
High flight uses a single projection in either mode. No project settings or
saved data are written; removing the URL option restores the default.

The available three fixed projection axes are an approximation: changing the
dominant axis can still produce a change of silhouette. This method is not a
solution for standing at the base of an individual tree.

### Reproduce

Run `python experience/web/build_woodland_volume.py /new/path/woodland.webp`
with the existing offline NumPy/SciPy/Pillow toolchain. Compare with the
checked-in WebP. The offline generator also accepts PNG for inspection. No bake is run by players. Run `node --test tests/*.test.js`
and the normal free-flight browser smoke test.

Genuine visual comparison reference: the public teaching map, 59.273°N,
25.716°E (Estonia), 2014-09-30 11:00 UTC, heading 0.44 rad, camera pitch
−0.24 rad, closed to the normal minimum 78 m terrain clearance.
Materials and season are illustrative; this test is not a historical fix of
bird 3104. A second view at 700 m checks the distant LOD.

Visual references, not assets: [Koli landscape](https://www.koli.fi/en/love/national-landscape/)
and [Finland national photography](https://finland.fi/wp-content/uploads/2026/12/finland-visitkarelia-pro-lakeland-north-karelia-summer-petkeljarvi-jussi-silvennoinen__3200.jpg).
