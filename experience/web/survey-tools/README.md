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
