# White-fronted goose: inner flight feathers and adult belly

This is artwork representing an adult Greater White-fronted Goose (*Anser albifrons*); it is not a reconstruction of the plumage of tracked bird 3104. For the range of real adult markings and inner-versus-outer wing silhouettes see [Tom Grey’s wild-geese photographs](https://www.tgreybirds.com/Pages/GreaterWhitefrontedfGoosep.html) and [Cornell Lab’s photo ID guide](https://www.allaboutbirds.org/guide/Greater_White-fronted_Goose/id). No external photography or pixels are distributed in the model.

* **Geometry:** rounded distal inner primaries and overlapping secondaries. Shafts, roots, outer primary endpoints, skeleton, UVs and triangle indices stay fixed. It is the existing mesh, not a second feather layer. The pose check found no >1 mm covert tip re-entry in 319 samples. This is a flight asset, not a standing/grazing animation study.
* **Plumage:** replaced repeating ventral stamps with broken, uneven brown-black cross-bars and intervals of pale belly. The immature or unmarked plumage of other individuals is not represented here. Lighting is still provided by the world.
* **Delivery:** the player and nearby skinned companions continue to share the same GLB. No extra HTTP request, animation, draw pass or runtime dependency. Model bytes: 4,078,464 → 4,049,868. The change is not an FPS or hardware performance result.

Rebuild from the public predecessor, after the whitefront_traits stage, without overwriting the input:

```sh
git show 7b66b190058be919b8855bb759d764df63019ac1:experience/flight-studio/models/white-fronted-goose.glb > /tmp/goose-before.glb
python experience/flight-studio/refine_whitefront_contours.py /tmp/goose-before.glb /tmp/goose-after.glb
python experience/flight-studio/fit_feather_tips.py /tmp/goose-after.glb
```

Uses the studio’s NumPy, SciPy and Pillow as offline authoring tools only. The script checks the input SHA-256 to prevent applying it twice. Release output SHA-256: `b3cc24bb2a559c51cd07c4bacf5adaa866264d0802864e6c9043b631c6c03c3c`. Output JPEG bytes can vary by library or codec version; restore the previous GLB from Git for an exact rollback. Independent review of matched 960×540 browser views accepted the inner trailing edge and the belly as a local improvement; the broad inner underwing and neck still need work.
