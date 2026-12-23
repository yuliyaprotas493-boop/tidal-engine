# Riisa forest-floor study

The public Riisa teaching flight may show illustrative low woody vegetation between the ground surface and the forest canopy. This is a modern visual study, **not** a survey of individual plants, a species identification, a historical reconstruction, or a change to the bird trajectory or its collision terrain.

## What is measured, and what is illustrated

The existing Riisa 5 m terrain determines elevation; the 2021 WorldCover tree class and a positive 2023 stand-canopy sample constrain placement. The surveyed channel, known street/roof footprint and available mapped wooden boardwalks exclude roots. No layer is placed in the 2021 open wetland class by this renderer. At the edge of the mapped boardwalk region, where the walk module is not ready, the affected cells remain bare rather than guessing where the route runs. The canonical study records, citations and terms are unchanged. Space between trees, root positions, branching, leaf morphology, optical properties, wind/weather in the lesson and the two growth forms are illustrative.

Local reference for observation only: [Riisa study trail, Estonian State Forest Management Centre](https://rmk.ee/en/exploring-nature/where-to-go/riisa-study-trail-4-8-km/) and [Soomaa_eingang.jpg, Jörg Rittmeister](https://commons.wikimedia.org/wiki/File:Soomaa_eingang.jpg), 16 June 2009, CC BY-SA 3.0. Camera bearing and height are not known for the latter. A reproducible game camera at 58.486446° N, 24.971086° E is about 0.7 km from that photographer's position. No photograph, cutout or photo-derived texture is shipped or sampled.

## Runtime

The offline authoring script builds curved woody forks, fine side branches and folded leaves in 3D. Optical depth and directional self-shading are sampled from this material. Each clump is rendered in the coordinate system of its own root, with its own slope, rotation, vertical scale and size. The viewer's ray traverses four material intervals along its dominant local direction; tree-cast light and the current sky illuminate them. It is an approximation to a real volume, not individual editable leaves or an entire tree painted onto a camera-facing plane. A pair of convex hulls reduces empty sampling. Rates of ground-cover growth and phenology are not claimed.

Only an eligible low approach to the public survey can request the fixed package and module; private tracks, the generated valley and the Alps are not sources. Leaving the region releases the layer after a grace period. If the optional package, decoding or revision check fails, the existing forest remains playable. Generic offline players do not embed this study. An explicitly public Riisa lesson can carry it for offline use.

Rebuild from the repository root, with Node, into a new temporary file and compare it with the tracked compressed field:

    node experience/web/survey-tools/bake_thicket.mjs ./candidate-riisa-thicket.bin.gz
    cmp ./candidate-riisa-thicket.bin.gz experience/web/riisa-thicket.bin.gz

The source does not require a network connection. The upload is under 160 kB compressed and uses one instance draw for visible clumps, not one draw per plant. Its cost depends on pixel coverage as well as the number of clumps; no hardware frame-rate claim is made. This does not fix the separate middle-distance whole-tree silhouettes.
