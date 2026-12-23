# Optional Riisa mature-pine optics
This is an illustrative visual shape for two real measured *German* pine specimens, NOT observed Estonian stem location, genus, foliage colour, needle placement, 2014 conditions, or a historical bird observation. Public local terrain, measured stand heights and the original illustrative roots stay unchanged.

Hannah Weiser et al., [PANGAEA.942856](https://doi.org/10.1594/PANGAEA.942856), [methods](https://doi.org/10.5194/essd-14-2989-2022), [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). Shape and appearance approximations in `../../seed-views` are derived data distributed under the same CC BY-SA 4.0 terms (separate from engine source). Used: paired leaf-on TLS and ULS from Karlsruhe plots KA10_04 and KA11_P17Tree72. Changes: label/filter stem base, downsample coordinates to observed occupancy, infer solar/sky visibility, bake six depth slices at each of 24 sample bearings. Colours and optical opacities are illustrative, not captured RGB.

## Rebuild (offline)
Install Python, NumPy, SciPy, laspy and lazrs. Place the two companion .geojson and ONLY the four exact source LAZ listed below in a new directory; verify their SHA-256. Use the seed build below. No player-side GIS or third-party request. The 48 intermediate reference sectors total 7.07 MB and are not shipped; the three shipping assets total 770,599 bytes. Do not include the original source point clouds in the game.
* [PinSyl_KA10_04_2019-07-30_q2_TLS-on.laz](https://3dweb.geog.uni-heidelberg.de/treedb/PinSyl_KA10_04_2019-07-30_q2_TLS-on.laz), SHA-256 `19bc98e74db1689020681d2b1190054c3786d4893383ebe955535b62431a17a0`.
* [PinSyl_KA10_04_2019-09-13_q2_ULS-on.laz](https://3dweb.geog.uni-heidelberg.de/treedb/PinSyl_KA10_04_2019-09-13_q2_ULS-on.laz), SHA-256 `4a8d3e7ec38d74a62db98d9dfe55392140e4df54b29d4d6d02a67474b59f6b83`.
* [PinSyl_KA11_P17Tree72_2019-09-03_q2_TLS-on.laz](https://3dweb.geog.uni-heidelberg.de/treedb/PinSyl_KA11_P17Tree72_2019-09-03_q2_TLS-on.laz), SHA-256 `c1adf494eb20130e616113726c6edfb51c805bc1513b284344ae07441623cfea`.
* [PinSyl_KA11_P17Tree72_2019-09-06_q3_ULS-on.laz](https://3dweb.geog.uni-heidelberg.de/treedb/PinSyl_KA11_P17Tree72_2019-09-06_q3_ULS-on.laz), SHA-256 `c4da3fdcdb2bd0baeece74ad27b8ffd82b263362abd6a4cf67aece7b99ada207`.

## Rebuild the shipping seed-only representation
1. Place the four public source clouds named above and the two provided source descriptors in a working input directory. Install NumPy, SciPy and laspy with LAZ support.
2. `python reference_pines.py INPUT WORK/angles` creates unshipped canonical angular references and source samples.
3. `python pack_seeds.py WORK/angles WORK/seeds` derives a compact optical support field.
4. `mkdir -p OUT && node corrections.mjs WORK/angles WORK/seeds OUT` preserves the reference angular textures exactly. The build runs only this project’s own pure projection functions in Node; it does not evaluate input data. Compare the three output SHA-256 values to the manifest.
Runtime: public surveyed Riisa only, manual Detail/Large only, no raw point clouds or photos. 8 azimuths × 3 elevations × 2 exemplars. One cancellable dedicated Worker, maximum six direction textures/requests total. If unavailable, retain the existing forest. `--detail-canopy` is opt-in and can only be used with `--demo --terrain=riisa`.
