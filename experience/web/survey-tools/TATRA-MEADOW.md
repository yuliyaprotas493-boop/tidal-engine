# Public Tatra alpine grass optical study (not a historical record)
The two native masks are fixed area crops, not per-person flight requests. Existing offline source: ESA WorldCover 2021 v200, N48E018_Map.tif, SHA-256 505f9390aa5a21ea47aa5cfa101fe0578407535355628fa8ce05c959d87191e7 (same official input as the released 25 m RGBA mixture). [Official data & CC BY 4.0 licence](https://esa-worldcover.org/en/data-access). Native WGS84 cells are 1/12000 degree (at 49.25N about 6.1m E-W by 9.3m N-S); original product advertised 10m, not individual plants. Keep native class 30 only inside the 64×48 Hala and 80×80 public demonstration windows. Coarse protected water/bare/snow still veto roots. 384+800 bytes for the two native binary masks, inlined as textual JS (1,580 Base64 characters). No new image, GPU texture, mesh or draw; no clock/record write. Root counts can change within the two crops because the accepted modern geographic locations change. Wet conditions, camera and 25m map remain untouched. All ground/water vertex and fragment GLSL remain byte-identical to public main c92e9d42. The masks do not show the source distribution of individual flowers, optical height, or simulated weather.
  
The real photograph is [Hala Gąsienicowa – sierpień, Aneta Pawska](https://commons.wikimedia.org/wiki/File:Hala_G%C4%85sienicowa_-_sierpie%C5%84.jpg), CC BY 3.0; known camera position 49.245792N,20.006374E, August 7 2015; position/yaw/height are not full exact registration. [National Park route & summer meadow context](https://tpn.gov.pl/szlaki-turystyczne/dolina-suchej-wody-hala-gasienicowa-czarny-staw-gasienicowy-przelecz-miedzy-kopami-boczan-kuznice). App panels use a real 3D flight camera 6/15/30m AGL, 169.6° teaching heading; near-level uses +0.002 rad, low ground tests -0.31 rad. For sunny weather comparison the lawful simulator's Aug 4 05:46:28Z condition is used, cloud .08/no rain, not the weather in the photograph. The first experiment on Aug 7 same hour actually contained 95.6% simulated cloud and rain. The real photograph is an annotated reference only, not terrain or texture.

## Directional light on close grass

Within the two existing public 10 m land-class windows, grass now receives the
same eight sunward terrain-height probes used for the underlying mountain
surface. A 16 m lattice interpolates the amount of blocked direct sun between
the submitted grass clumps. It leaves diffuse skylight, cloud cover, the meadow
extent, grass geometry and private replay alone. There are no new remote
assets or shadow maps. This is a lighting approximation with the teaching
sun/weather, not a measurement of the lighting of a historical flight.
