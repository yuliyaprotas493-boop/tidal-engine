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


## Physical local forest candidate
The program builds a 768×834 lossless WebP (206,064 B with our build) rather than downloading photographs or tree models. It stores eight stand silhouettes, 208 deterministic stem sites and shared close shoots. Run `python build_woodland_volume.py new-woodland.webp` (NumPy, SciPy, Pillow). Native regenerated file SHA-256: `b7299c8a4445e80e2c1059297a22433f66295882ca8700af89c24fd02c2a4560`. Shrub/leaf shape and individual tree locations are illustrative. Public land-cover and DEM are the factual geographic inputs, not a survey of individual trees; the mountainous class map remains modeled.

The world now exposes two isolated operations for the geographic-camera and public free-flight integrations: `treeSweep({lat,lon,heightM},publicFreeFlight)` returns a query over east/up/north offsets in metres; `moveForest(previous,proposed,dt,{publicFreeFlight,turning})` returns a collision-limited pose. The same rendered local stems define finite tapered solids. Needles and leaf sprays are not solid. An off/private flag is a strict no-op; historical trajectories are not changed. The renderer is a candidate, not a performance or photoreal certification. A 51-step native WebGL software-rendered test per route showed: unprotected straight approach, two body and one camera overlap; protected approach and crown-edge routes, zero. The geographically constrained chase camera was separately verified using the same live stem endpoint. No mobile/physical-GPU FPS is asserted.
