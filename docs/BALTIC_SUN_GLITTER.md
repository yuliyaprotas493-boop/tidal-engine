# Baltic light over public teaching water

A reflective ocean is not a band painted below the sun. The sky seen in
reflection follows a reflected view ray; the solar illumination on each water
point instead follows the ray from that point toward the geographical sun.
Moving the observer changes the necessary facet, not which cloud lies between
the point and the sun.

## Land, lake and privacy boundary

The existing Natural Earth 5.1.1 Ocean polygon mask is eroded on its regional
raster to exclude ambiguous coasts. In the public lessons only, a positive ocean
mask plus WorldCover class 80 gets a rendering marker; an unclassified ocean cell
retains its original display fallback. The source array and HUD stay untouched.
Class 80 alone is not proof of salt water. The same Lake Peipus water class does
not opt in. An absent older shoreline module does not block the game. A private
track never requests extra data for this feature, does not use teaching weather,
and is not used to test it.

## Model and boundaries

- East/north wind comes from the public teaching weather. It is a proxy for the
  near-surface wind in the Cox–Munk directional slope statistics, **not** a buoy
  reading or a reconstruction. After clamping the wind magnitude to 1–14 m/s,
  the variances along/across wind are 0.00316 W and 0.003 + 0.00192 W. Use the
  normalized, centered Gaussian approximation, Fresnel reflection and a
  visibility term, not a full wave-spectrum, polarization or whitecap model.
- Evaluate the required half-vector slope in world east/north, independent of
  camera heading. Direct sunlight uses the same spectral attenuation coefficients
  as the sky at sea level; cloud transmission samples the existing moving sky
  field on the incoming ray at the public cloud-base height.
- Preserve the close broken reflection where the pixel still resolves waves.
  Cross-fade to the integrated distribution over 0.8–4.2 m/pixel rather than
  painting a hard boundary at a fixed flight altitude. A four-regular-wave
  prototype produced a checker pattern at 6 m and was rejected.
- No new ocean map, model, sampler, weather request or draw pass. Glint is not
  an emission, the observer's exposure is unchanged and no observed route is
  invented. Other rendering backends can use the same east/north conventions
  and equations; they must verify their own camera and radiometric units.

References: [NASA/JPL HyspIRI Sunglint Report, §3.1](https://hyspiri.jpl.nasa.gov/downloads/2011_Sunglint_Report/2011_HyspIRI_Sunglint_Report_11-4.pdf#page=17);
[Syke: wind and sunglint north of Åland](https://wwwi4.ymparisto.fi/i4/eng/eowiki/q_glint.html);
[NASA astronaut photograph ISS062-E-44814](https://science.nasa.gov/earth/earth-observatory/mediterranean-sunglint/).
The photographs inform the angular behavior only; none is sampled or bundled.
