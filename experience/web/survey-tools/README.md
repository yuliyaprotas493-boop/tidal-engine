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
The regional mask samples about 9 m per pixel; this loses streams of traffic space narrower than one pixel. In the optional low-altitude public teaching view, a fixed same-origin 99,765-byte gzip file preserves 2,944 clipped ETAK road sections (25,626 vertices, quantized to 0.5 m). Published line widths in metres are preserved where available. For the 254 segments without width, a nominal 2 m drawing is a **depiction**, not a measurement. The preview colour of surfaces is illustrative; surface material, road markings, driveways, people and 2014 pavement condition are not inferred. No new coordinates or names leave the browser. Rebuild using the same geometry-only WFS exports:
    
    /usr/bin/python3 "$TOOLS/bake_streets.py" estonia-structure/e_501_tee_j.json koeru-streets.bin.gz

A 768×768 visual footprint (1.44 km across, 1.875 m/texel) is cached locally and does not repaint on camera rotation. For slow flight below 27 m the same buffer concentrates on 500 m (0.65 m/texel); it widens again above 42 m. No second texture or higher resolution is allocated. At altitude or outside the source region the original wide-area map remains available. Projected settlement shadows reuse the existing LoD2 roof/wall triangles and the shared terrain altitude and UTC Sun, instead of inventing an extra light or adding shadow meshes. The sole 512² R8 solar-footprint target is allocated on first nearby sunlit visit, cached by sun direction and position, and disposed when leaving the settlement. Built surface materials, weather, shadow softness, and shadow reception still approximate real conditions.

The building at the centre of Koeru is registered by its exact normalized public geometry anchor, not selected by name matching or a household ID. The generically tiled residential facade is intentionally **not** applied to the nave/tower. Pale mineral wall, dark narrow openings and the spire are an illustrative interpretation of the surveyed form and photographic records: [Estonian public tourism page](https://puhkaeestis.ee/et/koeru-maarja-magdaleena-kirik), [Future for Religious Heritage, Koeru exterior](https://www.frh-europe.org/the-religious-heritage-of-estonia/), [Ivo Kruusamägi, 6 June 2025, front elevation](https://commons.wikimedia.org/wiki/File:Koeru_kirik_eestvaates.jpg). No copyrighted picture is contained in the engine or used as a texture. Exact masonry, roofing materials, appearance in 2014, and the position of every window are **not** survey claims.


### Close-range road appearance (public teaching)
The network position and known widths still come from ETAK. At low flight altitude the shader depicts filtered aggregate, a blended mineral/grass shoulder and rain-dependent diffuse/reflected light on that footprint; it does **not** assert the pavement composition or shoulder condition of a particular street. Coarse albedo and moisture variation are separate from centimetre-scale appearance. The fine signal is minified, not left as unfiltered screen-space grain. Real sealed pavement has texture over several physical scales; see [FHWA pavement surface texture](https://www.fhwa.dot.gov/pavement/t504036.cfm). No source photograph, extra texture or invented traffic marking is distributed. The effect fades between 19 and 42 m AGL and is omitted from private tracks, unmapped regions and wide views.
