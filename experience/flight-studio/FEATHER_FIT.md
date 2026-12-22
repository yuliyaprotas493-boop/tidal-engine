# White-fronted goose: free upper-wing coverts

This is an offline fix to the close-flight bird, not a new shader/LOD or a claim
that all feather aliasing has disappeared. Distinguish the natural transition
from an embedded root to a free tip from an already exposed vane going *back*
under the supporting wing surface. Only the latter is corrected.

The existing authoring path, `refine.py`, dresses the bird first, then fits this
one species before saving. `fit_feather_tips.py` casts against the existing two
wing surfaces in bind pose, follows their triangles through the original glTF
animations, and corrects only a failing part of an outer vane. Skin weights
follow the supporting triangle. Where clearance is needed it comes from that
vane's neighbours, not a fixed extrusion. The first three of seven vane rows,
primary wing outline, original editable sources, animations and other LODs are
untouched. The fitted asset retains its 62 joints, 6 clips and 4,078,464 bytes.

Run the independent, read-only pose regression from this directory:

    python fit_feather_tips.py

NumPy and SciPy are existing authoring dependencies; none is loaded by the
browser. The check compares signed distance along the animated guide normal:
a point more than 1 mm above a vane's guide followed by a point more than 1 mm
below it on that vane's outer strip counts as one re-entry. Fit uses a 0.1 mm
safety margin on the sampled poses. This is a local surface check, not a
collision proof for all triangles or continuous animation time.

For this release the fixed mesh reproduces byte-for-byte from the previous
generated mesh. Across a separate seeded sample of 53 phases in each of the six
clips plus bind, re-entries fell from 19,606 to zero. Events are counted across
poses rather than distinct feathers. The fix touched 216/5,040 covert vertices;
only 88 received a height change, with a maximum of 8.44 mm. No root changed.
The bind pose was checked; this flight model contains no standing clip.
The previous asset remains in Git at blob
`bf3d1d779e3d0853c2b9451bc1fd42785870fea3`. Revert this change as a unit to
restore matching source, generated model, and audit manifest.
