## Free-flight forest

These trees are illustrative vegetation associated with the land-cover mask,
not surveyed individual trees. No photos, tracking data or third-party runtime
requests are added. The checked-in woodland.webp is a deterministic set of
lossless optical projections of eight procedurally grown boreal stands. Its alpha is
coverage; the colour channels encode ambient exposure, species variation,
and the two horizontal directions for relighting. The header row contains
conservative footprint bounds. Standard WebGL2 reads it from the same image.

In this candidate, the middle range contains individual projected trees for stand distances up to 260 m (400 m in the volume mode). Inside about 29 m the nearest plants use real 3D trunks and boughs. At cruise height the near physical draw is empty. Distant grove silhouettes still use the compact optical projections, not millions of polygons. The prior main-line PR #17 default of 120 m depth slices is the performance baseline, not this candidate’s performance result.

Individual plants are illustrative. Their relative number, structural form, tilt and local positions are shared between rendering and contact; the cover map does not give an observed stem survey. At very close range the bark and branch geometry remains stylised. There is not yet a verified physical GPU or phone performance measurement for this new candidate.

### Reproduce

Run `python experience/web/build_woodland_volume.py /new/path/woodland.webp`
with the existing offline NumPy/SciPy/Pillow toolchain. Compare with the
checked-in WebP. The offline generator also accepts PNG for inspection. No bake is run by players. Run `node --test tests/*.test.js`
and the normal free-flight browser smoke test.

Genuine visual comparison reference: the public teaching map, 59.273°N,
25.716°E (Estonia), 2014-09-30 11:00 UTC, heading 0.44 rad, camera pitch
−0.24 rad, with additional true 6 m AGL and camera–trunk clearance tests.
Materials and season are illustrative; this test is not a historical fix of
bird 3104. A second view at 700 m checks the distant LOD.

Visual references, not assets: [Koli landscape](https://www.koli.fi/en/love/national-landscape/)
and [Finland national photography](https://finland.fi/wp-content/uploads/2026/12/finland-visitkarelia-pro-lakeland-north-karelia-summer-petkeljarvi-jussi-silvennoinen__3200.jpg).


## Physical local forest candidate
The program builds a 768×834 lossless WebP (206,064 B with our build) rather than downloading photographs or tree models. It stores eight stand silhouettes, 208 deterministic stem sites and shared close shoots. Run `python build_woodland_volume.py new-woodland.webp` (NumPy, SciPy, Pillow). Native regenerated file SHA-256: `b7299c8a4445e80e2c1059297a22433f66295882ca8700af89c24fd02c2a4560`. Shrub/leaf shape and individual tree locations are illustrative. Public land-cover and DEM are the factual geographic inputs, not a survey of individual trees; the mountainous class map remains modeled.

The world now exposes two isolated operations for the geographic-camera and public free-flight integrations: `treeSweep({lat,lon,heightM},publicFreeFlight)` returns a query over east/up/north offsets in metres; `moveForest(previous,proposed,dt,{publicFreeFlight,turning})` returns a collision-limited pose. The same rendered local stems define finite tapered solids. Needles and leaf sprays are not solid. An off/private flag is a strict no-op; historical trajectories are not changed. A weak shape cache ties the reusable structural segment list to each immutable rendered stem; local origin translations remain per query. The renderer is a candidate, not a performance or photoreal certification. A 51-step native WebGL software-rendered test per route showed: unprotected straight approach, two body and one camera overlap; protected approach and crown-edge routes, zero. The geographically constrained chase camera was separately verified using the same live stem endpoint. No mobile/physical-GPU FPS is asserted.

### Surveyed buildings take precedence over illustrative plants

Inside the published Koeru building dataset, the projected centre of every
tree trunk is tested against the actual horizontal footprint of roof
triangles. A crown overhanging a roof from a legal yard tree is **not**
grounds for removing that tree. Physical wood, camera/body queries and
individual optical trees use the same 26-bit mask. A far grove which actually
contains a rejected stem uses those same individual projections rather than
restoring the rejected tree from an opaque distant silhouette. Neighbouring
unaffected groves retain their usual LOD.

The public teaching town optionally loads `koeru-wood-roofs.bin.gz` alongside
its surveyed geometry, not on normal startup or in private historical play.
The companion is tied to the decompressed survey's SHA-256 and all 208
published stem-centre pairs. A missing or old mask falls back to the actual
loaded geometry, not a stale guess. A reproducible, offline authoritative
check is `node experience/web/bake_wood_roofs.mjs` (Node.js and Pillow);
`--write` regenerates the sparse table after source revisions. This is
geometric bookkeeping, not evidence for real tree species or historical
vegetation.

### Picture quality and cost

All display modes keep the same existing trees, canopy span, physical wood,
and scientific/data boundary. Detail favours native pixels; Smooth favours
a smaller rendering surface; Auto adapts pixel cost to the recent frame
budget. They do not make trees vanish or change species. Very low forest
flight costs more than the old flat cards; there is no hardware FPS claim.
A 12-m simplification was rejected because visible boughs turned into flat
crowns for only a 1.4% frame-time saving on our software-rendered test scene.
Air extinction from the shared weather simulation applies to every optical
level, fades in beyond 60 m, and is strictly disabled for private imagery.

### Shared plant identity across optical distances

The low-altitude trees, individual crown projections and whole-grove images
use the same 208 seeded stems. Light is not a species: a brightly lit
conifer stays green across a level-of-detail change. Grove texels carry
coverage, a diffuse exposure, one directional visibility moment and a
coverage-weighted mixture of leaf types. Young, mature and emergent trees
produce smaller clearings inside a stand. These are illustrative boreal
growth patterns, not measured individual tree ages or tree records.

The optically reprojected trees retain the exact previous public root centres,
species order and individual hue keys, including the reproducible Koeru roof
exclusions. Verify the committed atlas and seed registry with
`python experience/web/check_woodland_cohorts.py`. Rebuild both in an
isolated directory if art or the seed contract is edited. Visual references:
[Estonian State Forest Management Centre: Oandu old-growth forest](https://rmk.ee/en/exploring-nature/where-to-go/oandu-old-growth-forest-nature-trail-4-7-km/).
The visual reference is not shipped in the atlas, nor does it identify a
particular tree below the teaching flight.
