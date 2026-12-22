# Eurasian White-fronted Goose: facial field marks

The public hero and nearby companions use the same adult *Anser albifrons* model. This is a reference-informed species illustration, **not an identifiable portrait, subspecies determination or measurement of tracked bird 3104**. No location data or photographs are embedded.

* **Why change the shape:** The original bill was very broad and shallow when viewed from three-quarters. A vertical ray through the sagittal plane found the upper plumage/bill intersection; the chord from that intersection to the distal nail was 63.3 mm, and the complete bill mesh section at this depth was 54.2 mm wide. On the new model the same tests give 50.4 and 27.6 mm. These are rig-rest **model** measurements, not field calipers. The feathered foreface now narrows into the keratin base instead of masking a wide spoon.
* **Why change the colors:** The adult Eurasian form commonly has a pink bill, unlike the orange-billed Greenland form. The white frontlet hugs the bill; the brown crown and area around the eye should remain visible. The existing feather atlas and nostril recess were retained. The near-eye geometry and iris are unchanged. The pale bill nail, forehead border and naris are still stylized in extreme close-up.
* **Source limits:** [Wildfowl, measurements of European White-fronted Geese, Table I](https://tidsskrift.dk/Wildfowl/article/download/156004/198496/343371) gives an exposed-culmen mean of 47.1 mm (males), 44.9 mm (females); the field protocol is not identical to the mesh chord. [Western Birds, population morphology](https://journal.westernfieldornithologists.org/index.php/westernbirds/article/download/1693/1605) distinguishes bill-base width from depth. [RSPB](https://www.rspb.org.uk/birds-and-wildlife/white-fronted-goose/) and [Cornell Lab, ID photographs](https://www.allaboutbirds.org/guide/Greater_White-fronted_Goose/id) provide field marks; [BirdGuides photograph](https://www.birdguides-cdn.com/cdn/gallery/birds/IMG_1667.jpeg) was consulted for the forehead margin and bill profile only.
* **No runtime cost from extra geometry:** 73,140 triangles, 12 materials, seven texture images, 62 joints, six clips, the near/mid index mapping and all vertex weights are unchanged. The same single GLB grows 8,368 bytes (4,049,868 → 4,058,236). Only six of 1,204 binary views differ: five position/normal/UV accessors and one existing JPEG. No new shader, draw pass, texture or request. This is not a measured FPS gain.

Rebuild from the public predecessor with the existing studio NumPy, SciPy and Pillow environment:

```sh
git show 4f6b8f6ddbd71a5596a668cc8f873ae5337d39bd:experience/flight-studio/models/white-fronted-goose.glb > /tmp/goose-before.glb
python experience/flight-studio/refine_whitefront_face.py /tmp/goose-before.glb /tmp/goose-after.glb
```

The script rejects double application and in-place output. JPEG encoder versions may affect exact compressed bytes. The shipped GLB hash is recorded in the existing studio audit.
