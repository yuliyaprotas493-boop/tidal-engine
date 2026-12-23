# Riisa: measured canopy, illustrative trees

**Source:** Estonian Land and Spatial Development Board (Maa- ja Ruumiamet; survey acquired by Maa-amet), 2023 summer airborne laser scanning vegetation height model. Catalogue: [elevation data, download and reuse conditions](https://geoportaal.maaruum.ee/eng/spatial-data/elevation-data/download-elevation-data-p664.html). Select **Vegetation height model (CHM), GeoTIFF**, 1:20,000 sheet **5385**, file **5385_chm_suvi_2023.tif**. Original 4 m L-EST97/EPSG:3301 cells, height above local ground in metres. [Official open-data licence](https://geoportaal.maaruum.ee/opendata-licence). Extraction: 2026-12-22 UTC. Map data: Republic of Estonia Land and Spatial Development Board. No raw flights, GPS tracks, cadastral owners or personal data are included.

**Not a 2014 reconstruction.** This additive layer only changes the shape and height of the procedurally positioned game forest in the public Riisa lesson. It does not measure individual stems, species, ages, understory or 3104’s altitude. Where values are unknown we keep the ordinary illustrative forest. Water/land boundaries still come from their separate labelled sources. Buildings and river-root exclusions continue using the authoritative footprints.

To reproduce from the file above (GDAL, NumPy, Python with Pillow, Node):
```
python3 canopy_grid.py 5385_chm_suvi_2023.tif riisa-stand-2023.bin.gz
node bake_canopy.mjs riisa-stand-2023.bin.gz riisa-regional-preset.bin
```
The source SHA-256 is pinned in the extractor. The portable intermediate is 146×167 north-up cells spanning WGS84 west 24.958°, south 58.479°, east 24.998°, north 58.503°, around 2.3×2.7 km. The initial resample uses nearest original values, not inventing finer detail. Per 4×4 block of native samples, eight valid samples are required. R=0 missing; otherwise (R−1)×0.25 metres is the 85th percentile canopy height. G/255 is the share of valid samples with height ≥2.5 m. The interpreted source is 48,764 bytes raw; SHA-256 62cd2e8e0446cac68e4c45a0f9b98507fd67d00bd1be64f08525e23bcddd7fbe.

The online client fetches only a **5,320-byte** single-channel stand lookup, and only when near this study in a public exercise. Same root templates, placements and species as the engine. Project all 26 local roots into the measured window, require at least 85% valid support, use upper-stand height rather than treating the anchor pixel as an individual tree. The final cells correspond to the existing stable (i,j) geometry grid, j increasing north, origin (17149,23267), 70×76. R=0: unknown or insufficient overstory evidence, preserve the illustration; R=1: every possible root is known, upper canopy below 2.5 m and no significant tall returns; R≥2: upper-canopy target calibrated against the same template’s upper height distribution, (R−1)×0.25 metres. 3,864 measured height-scale cells, 611 known open-canopy cells, 845 retained baseline cells; **not tree counts**. Widths of individual crowns and collision volumes reduce for lower stature, but are not enlarged on taller plots: the height raster cannot establish individual crown widths or trunk diameters. When changing the studio templates, rerun the generator and compare.

## Public Riisa ridge: conservative ALS height bounds

The regional-byte calibration above occasionally put an illustrative tree much higher than **any** laser return across its entire grove. The local revision uses the public 2023 summer forestry flight tile **483556_2023_mets.laz** and the public 1 m bare-terrain sheet **53852** (EPSG:3301, EH2000). Download from the [Estonian Land and Spatial Development Board](https://geoportaal.maaruum.ee/eng/spatial-data/elevation-data/download-elevation-data-p664.html); [open-data terms](https://geoportaal.maaruum.ee/opendata-licence). No raw laser points, IDs of real trees, orthophotography, or bird tracks ship in the player.

In a 432 m public window, 104 complete grove support rectangles are available. A procedural tree's stored width R is a scale, **not** its maximum reach. For each of the 26 roots we cover the larger near solid and the full uncropped, tilted 64-texel representation: the conservative horizontal radius is bounded by `hypot(sqrt(2) × 3.2 R, (16/52) H)`. Use the largest of those radii around all roots, then add another 2 m. The intentionally loose 4,624–13,456 m² rectangles can contain unrelated taller neighbours: they veto a reduction rather than remove genuine trees.

Require at least four non-withheld, non-synthetic, non-noise laser returns in **every** 4 m support cell and include unclassified returns. Only six grove codes differ from the original national-CHM preset: in each, the previous tallest illustrative stem exceeded **every** return throughout the expanded footprint by at least five metres. Leave two metres of tip allowance and round the common height scale upwards. The other 5,314 bytes are unchanged, including unknown or open land. This is a bound on a procedural stand, not an inventory of actual treetops, trees or species, and not evidence of 2014 conditions. No individual roots are added, removed or relocated.

With GDAL CLI, Python (NumPy, Pillow, laspy/lazrs) and Node, after the regional bake above:

```sh
python3 refine_riisa_grove_envelopes.py --las 483556_2023_mets.laz --dtm 53852_1m.tif \
  --input riisa-regional-preset.bin --web .. --output ../riisa-canopy-2023.bin --receipt local-cell-check.json
```

Source hashes, exact output digest and per-grove support counts/values: [calibration receipt](riisa-ridge-envelope-audit.json). Rebuild and revalidate after changing the input flight, ground model, or procedural tree template. Neither the receipt nor these offline tools are runtime requests.
