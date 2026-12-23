# Two public teaching windows: measured bare earth and surveyed banks

The player, camera and terrain use the same modern public geographic source in a **small part of Estonia**. This is not a global 5 m earth, a record of the 2014 landscape, an observation of bird 3104, a measured bird altitude, or bathymetry. Buildings and trees remain 3D. No aerial photograph is used as ground albedo. Trees are simulated objects; their root centres cannot be inside the known wide channels or permanent-water polygons. Trees on banks are allowed to overhang.

| Fixed window | WGS84 west / south / east / north | Raster | Height encoding | Download |
|---|---|---|---|---|
| Riisa, Soomaa | 24.947 / 58.459 / 25.025 / 58.499 | 896 × 896 | 15.8 + 0.047 × R metres | 308,550 bytes |
| Koeru / public entry | 25.974 / 58.946 / 26.057 / 59.013 | 960 × 1472 | 80.7 + 0.121 × R metres | 377,973 bytes |

**Provenance.** Estonian Land and Spatial Development Board (Maa- ja Ruumiamet), [5 m Digital Terrain Model download](https://geoportaal.maaruum.ee/eng/spatial-data/elevation-data/download-elevation-data-p664.html), [elevation data documentation](https://geoportaal.maaruum.ee/eng/Spatial-Data/Elevation-data-p308.html), national ALS 2021–2024 product; original EPSG:3301, **EH2000 vertical datum** (metres above the Baltic height reference, not WGS84 ellipsoid or above-ground height). Present-day ETAK geometry-only water layers from the agency's [public WFS](https://geoportaal.maaruum.ee/eng/services/public-wms-wfs-p346.html), retrieved 2026-12-22 UTC: 167 standing-water polygons and four flowing-water polygons at Riisa, 27 and zero respectively at Koeru. No inference that unmapped narrow channels are dry. [Open data licence and attribution](https://geoportaal.maaruum.ee/opendata-licence). Do not reuse these files without this attribution and vintage.

## Contract for Rust/WASM, WGSL and the existing WebGL reader

* One fixed same-origin filename per public region. A private or alpine route must not initiate a request. Selecting a public window on a globe is not permission to send a player position or tracking file to an external map service.
* Inflate gzip. W×H row-delta bytes for height, then W×H shoreline bytes, then a sparse TWF1 *root-centre exclusion* table tied to the actual shoreline and atlas stem templates. Restore each height row separately by modulo-256 cumulative addition. **Row zero is SOUTH**, unlike the north-up source GeoTIFF. X increases east, Y increases north. The optional mask is not a measured tree inventory.
* Common metre height: normalized geographic fraction times the raster size minus 0.5; bilinear sampling at pixel centres; source height = base + code × step. Within the outer 2% use smoothstep to blend to the regional mosaic. The transition ring is a visualization, not a fresh measurement. The runtime also eases a newly received tile in over two seconds. Both renderer and CPU use the same decoded data, no per-renderer height offsets.
* Green is signed **horizontal distance to the mapped bank** in metres, quantized as clamp(0.5+distance/32,0,1)×255 after 2× supersampling. It is not depth, exact historic level or a list of all streams. Root exclusions require a centre over ~3 m inside a surveyed polygon, not just a canopy overlapping a bank. DTM plus surveyed bank makes a 3D approximation; there is no hydrological model or measured surface level.
* One RG8 texture and one CPU view of the same interleaved bytes, 1.53 / 2.70 MiB plus bounded metadata. Release both when leaving the region. Finer geometry shades with the shared solar/weather state; the regional layer, current player controls and private source remain the fallback.
* Tutorial offline build can embed **one** selected window: `pack_private.py --demo /outside/lesson.html --terrain=riisa` (or `koeru`). The chosen public package losslessly compresses the unchanged 4,049,868-byte bird GLB and relies on the same native gzip decoder as its terrain; no model or scientific data is substituted. No implicit network access when opening a single HTML file. A private pack never receives the survey data.
* The current optical terrain is a view-dependent mesh; this source spacing is not a claim that every distant 5 m relief detail survives rasterization. Height quantization is not surveying accuracy. Tiny objects, individual tree species/locations, river discharge and old weather are unknown.

## Repeat the bake outside the repository

Fetch the [official 1:10,000 sheet index](https://geoportaal.maaruum.ee/docs/Avaandmed/epk10_eng.zip). Download 53852 (Riisa), or 64313, 64314, 64411, 64412 (Koeru) as `SHEET.tif`. Official download URL template: `https://geoportaal.maaruum.ee/index.php?lang_id=2&plugin_act=otsing&kaardiruut=SHEET&andmetyyp=dem_5m_geotiff&dl=1&f=SHEET_dtm_5m.tif&page_id=664`. Use an empty working directory and the public source hashes in ground-sources.json. Requires GDAL/OGR + NumPy/SciPy, Python/Pillow and Node. No user records or credentials.

    cd /path/to/empty-work
    python3 "$TOOLS/fetch_ground_water.py"
    /usr/bin/python3 "$TOOLS/bake_terrain.py" . "$OUTPUT"
    node "$TOOLS/bake_wet_roots.mjs" "$OUTPUT"

A live WFS may change since extraction; inspect changes rather than silently replacing a pinned source. The optional mask is rebuilt from the same project's already-shipped tree atlas. A change in that atlas invalidates the mask alignment and must be reviewed.

## Two low-flight bank windows (public Riisa)
The open bog pond and the river bend are fixed 256 × 256 cell windows (about 1 m per cell) within the 5 m survey. Source, licence, precise bounds, packed checksums and validation against the public GIS data are in `bank-sources.json`. R is bare-earth EH2000 height; G is the signed distance to a mapped water boundary, **not** measured water depth or a historical water level. The survey does not identify individual stems or animals.

Each file is requested only during nearby, low public flight (the authored daylight habitat exercise or hand flight). Missing/corrupt bytes, an inaccessible hash checker, private replay and portable teaching packs without those files keep the 5 m or regional ground. The file names are fixed: no player position is sent to an external service. Only the explicitly requested Riisa portable pack embeds them. Coverage edges and the climb to the parent layer blend; terrain, ground-clearance, water classification and the trailing eye use the shared geographic samples. Native WebGPU presently uses the published 5 m sheet; no 1 m claim is made for it.

To regenerate offline, supply the official 53852 1 m EH2000 GeoTIFF as `53852-full.tif` plus the two ETAK GeoJSON layers named in `bank-sources.json`, then run `python3 bake_banks.py <source-directory>` (GDAL, SciPy, NumPy). It writes only two small derived tiles and a receipt; do not publish the source raster or private tracks.

In one public simulated crossing of about 72 m, the 1 m source rose 5.90 m under the bird. Subtracting the independently sampled official GeoTIFF from simulated altitude gave a minimum 6.72 m clearance (28 frames); the largest difference between the displayed ground and the source on this steep bank was 0.16 m. No hard lift occurred. This single run does not define global accuracy or water level.
