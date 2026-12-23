# Public teaching survey: Koeru, Järva County, Estonia

This is **present-day teaching geography**, not a survey of what the migrating bird saw in 2014. Runtime URLs are fixed, same-origin static files. The public tutorial may load these files when it approaches the indicated box. An imported private track is not sent out and does not activate this teaching layer. No names, addresses, building registry identifiers, source photographs, or private positions are distributed by this 3D layer.

**Attribution:** Estonian Land and Spatial Development Board, Estonian Topographic Database (ETAK, land parcels, woodlands, roads and channels); Geo3D, Järva vald LOD2 buildings, source 2026-11-13, retrieved 2026-12-22. [Open-data licence](https://geoportaal.maaruum.ee/opendata-licence) · [official WFS](https://geoportaal.maaruum.ee/eng/services/public-wms-wfs-p346.html) · [Geo3D downloads](https://geoportaal.maaruum.ee/eng/spatial-data/geo3d/download-3d-data-p837.html).

The 3D shape and relative roof/wall heights come from the government's surveyed LoD2 geometry. Each building registers to the same coarse DEM as the flying player, **not** to a claimed exact floor datum. Windows, roof colour, crop colour and light are illustrations. The player sees measured modern roof geometry, not texture-projected orthoimagery or fabricated 2014 observations.

## Rebuild outside the checkout
Use a disposable working directory. Requirements: Python 3 with Pillow/NumPy and the system PROJ library; Node; curl. The triangulator is Three.js's pinned ShapeUtils already vendored in this repository. `TOOLS` is the absolute path to this directory.

    python "$TOOLS/fetch_footprints.py"
    python "$TOOLS/bake_map.py"
    curl -fL --output jarva-public-lod2.zip 'https://geoportaal.maaruum.ee/index.php?lang_id=2&plugin_act=otsing&andmetyyp=hooned_lod2&dl=1&f=hooned_lod2-J%C3%A4rva_vald-obj.zip&page_id=837'
    python "$TOOLS/clip_lod2.py"
    node "$TOOLS/bake_lod2.mjs"

Compare the inputs and two outputs against manifest.json. A live WFS can change: review a new revision rather than copying changed data over the pinned release. The municipal archive and extracted OBJ, coordinates, source identifiers and WFS replies stay outside the repository. Ship only estonia-structure.webp and tutorial-villages.glb.gz, after inspecting the public route and a private-mode isolation run. Removing the survey files leaves the regional terrain as fallback.

### Grounded settlement rendering
The regional mask samples about 9 m per pixel; this loses streams of traffic space narrower than one pixel. In the optional low-altitude public teaching view, a fixed same-origin 100,513-byte gzip file preserves 2,944 clipped ETAK road sections (25,626 vertices, quantized to 0.5 m). Published line widths in metres are preserved where available. For the 254 segments without width, a nominal 2 m drawing is a **depiction**, not a measurement. The modern measured construction family now selects the existing surface response. Actual colour, binder, road markings, driveways, people and 2014 pavement condition are not inferred. No new coordinates or names leave the browser. Rebuild using the same geometry-only WFS exports:
    
    /usr/bin/python3 "$TOOLS/bake_streets.py" estonia-structure/e_501_tee_j.json koeru-streets.bin.gz

A 768×768 visual footprint (1.44 km across, 1.875 m/texel) is cached locally and does not repaint on camera rotation. For slow flight below 27 m the same buffer concentrates on 500 m (0.65 m/texel); it widens again above 42 m. No second texture or higher resolution is allocated. At altitude or outside the source region the original wide-area map remains available. Projected settlement shadows reuse the existing LoD2 roof/wall triangles and the shared terrain altitude and UTC Sun, instead of inventing an extra light or adding shadow meshes. The sole 512² R8 solar-footprint target is allocated on first nearby sunlit visit, cached by sun direction and position, and disposed when leaving the settlement. Built surface materials, weather, shadow softness, and shadow reception still approximate real conditions.

The building at the centre of Koeru is registered by its exact normalized public geometry anchor, not selected by name matching or a household ID. The generically tiled residential facade is intentionally **not** applied to the nave/tower. Pale mineral wall, dark narrow openings and the spire are an illustrative interpretation of the surveyed form and photographic records: [Estonian public tourism page](https://puhkaeestis.ee/et/koeru-maarja-magdaleena-kirik), [Future for Religious Heritage, Koeru exterior](https://www.frh-europe.org/the-religious-heritage-of-estonia/), [Ivo Kruusamägi, 6 June 2025, front elevation](https://commons.wikimedia.org/wiki/File:Koeru_kirik_eestvaates.jpg). No copyrighted picture is contained in the engine or used as a texture. Exact masonry, roofing materials, appearance in 2014, and the position of every window are **not** survey claims.


### Close-range road appearance (public teaching)
The network position and known widths still come from ETAK. At low flight altitude the shader depicts filtered aggregate, a blended mineral/grass shoulder and rain-dependent diffuse/reflected light on that footprint; it does **not** assert the pavement composition or shoulder condition of a particular street. Coarse albedo and moisture variation are separate from centimetre-scale appearance. The fine signal is minified, not left as unfiltered screen-space grain. Real sealed pavement has texture over several physical scales; see [FHWA pavement surface texture](https://www.fhwa.dot.gov/pavement/t504036.cfm). No source photograph, extra texture or invented traffic marking is distributed. The effect fades between 19 and 42 m AGL and is omitted from private tracks, unmapped regions and wide views.


### Road surface, not a road-width guess
The same [ETAK source](https://geoportaal.maaruum.ee/est/Ruumiandmed/Eesti-topograafia-andmekogu/Laadi-ETAK-andmed-alla-p609.html) records the top surface in TEEKATE. The [ETAK catalogue](https://geoportaal.maaruum.ee/docs/ETAK/ETAK_juhend2007-1.pdf) distinguishes permanent/light-treated surfacing (10), aggregate (20), stone pavement (30) and unbound soil/grass (40). Current SHP delivery 2026-12-19; official transport archive SHA-256 `2af78ed8c297f1d6b13f6ccac0ef5f5adbf94cb13e643d85aed123500a777dd2`. This is not a 2014 road survey. We use **constructed versus loose/unbound** to select the existing material responses, not to assert asphalt chemistry, individual paving stones, weather damage, actual colours or asphalt on every hard road.

In the existing 2,944-section teaching window: 1,128 permanent/light-treated, 990 aggregate, 3 stone, 823 soil. Previous width-only rendering misclassified 419 narrow permanent, 3 narrow stone, 206 wide aggregate, and 8 wide soil sections. No new roads, pixels of nominal width, bends, texture requests, GPU samples or draw calls. The 748-byte annotation sits in the gzip optional extra field; legacy readers get **identical decompressed geometry bytes**. New code with old data keeps width-based illustrative materials. The local road mask is still filtered at its original scale; this does not resolve sub-decimetre road detail.

To rebuild: project the official `E_501_tee_j` layer to EPSG:4326 GeoJSON, keeping only `tyyp,teekate,laius` and geometry; select a slightly larger box than 25.84/58.92/26.075/59.05. Reuse the ROD1 file already produced above, then run:

    /usr/bin/python3 "$TOOLS/classify_streets.py" roads.geojson koeru-streets.bin.gz /tmp/annotated-road.bin.gz

Only uniquely matched classifications are written. The matcher requires equal kind, width, vertex count, and every vertex within one half-metre quantization step on both axes, not the nearest road to a player. If matching fails use the old material fallback, not a guessed survey code. No personal, street-name or parcel metadata is exported.

Below 55 m camera clearance, the same fixed linework and **reported widths only** suppress tall grass roots in the core of a known hard/gravel street. Coarse grassland pixels can otherwise cover an entire driveable 6 m road. An indexed 160 m local square, recentered every 32 m, uses point-to-line distances; the 49 cm turf grid’s positional jitter is allowed for. The outer verge remains, and mapped soil/grass tracks, unmapped land, or missing widths do not have a guessed barren strip. This is not a botanical inventory or a claim that no small plants grow in actual pavement cracks. The data is independent of bird position, UTC, flight dynamics and collision; private replay never requests it. Sample QA sites: 58.9584873,26.0383245 (6 m aggregate) and 58.9636814,26.0290747 (1 m constructed footpath). About 38 m north along the first heading the source itself changes from aggregate to permanent/light-treated surfacing. No invented transition width, worn tyre tracks or historic pavement.
