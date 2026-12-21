// 02/06/07 reserve B (fifth cut): verified-candidate tile source catalog.
// Every entry was checked against a public source on 2026-12-21; anything
// whose license/coverage/endpoint could not be verified is registered
// verified:false (resolveTile then yields missing, no url, no fetch) with
// the exact missing reason. No source is invented, no Finland fallback,
// no looping. dem/landcover/imagery stay separate kinds.
//  - dem: AWS Terrain Tiles (terrarium) is global z0-15 but blends many
//    providers (SRTM/GMTED/EU-DEM/3DEP/...) with per-source attribution;
//    there is no single SPDX license, so it is NOT verified here:
//    license:null + missingReason, verified:false is the operative gate
//    and must not be flipped until terms are reviewed per source region.
//  - landcover: VersaTiles landcover vectors (ESA WorldCover 2021 v200
//    CC-BY-4.0 with OSM land use burned in -> tileset ODbL-1.0), z0-10,
//    bounds from its live tiles.json (checked 2026-12-21). License and
//    coverage are verified, but the only endpoint is an experimental
//    demo host, so verified:false until self-hosted (no demo url is
//    ever handed to the renderer).
//  - imagery: EOX Sentinel-2 cloudless 2017 WMTS; EOX officially states
//    2016=CC-BY-4.0 and 2018+=CC-BY-NC-SA-4.0, the 2017 layer license is
//    not stated on the official page, so verified:false until clarified.
(function (global) {
  'use strict';
  var MERCATOR = [-180, -85.051129, 180, 85.051129];
  var CATALOG = [
    {
      id: 'aws-terrain-tiles-terrarium', kind: 'dem',
      urlTemplate: 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png',
      license: null, // never guess an SPDX id; see missingReason
      attribution: 'Terrain Tiles on AWS (Mapzen/Tilezen); sources incl. SRTM (NASA/USGS), GMTED2010 (USGS), EU-DEM (Copernicus), 3DEP (USGS), ETOPO1 (NOAA) - full per-source attribution required',
      minZoom: 0, maxZoom: 15, coverage: MERCATOR.slice(), verified: false,
      missingReason: 'mixed-provider license: no single SPDX license verified; per-region attribution terms not yet reviewed',
      format: 'terrarium-png', checkedAt: '2026-12-21',
      evidence: 'registry.opendata.aws/terrain-tiles; AWS blog: zooms 0-15, global, SRTM 30m + EU-DEM + 3DEP + GMTED + ETOPO1',
    },
    {
      id: 'versatiles-landcover-worldcover2021', kind: 'landcover',
      urlTemplate: 'https://tiles.versatiles.org/tiles/landcover-vector/{z}/{x}/{y}',
      license: 'ODbL-1.0',
      attribution: '© OpenStreetMap contributors (ODbL) · © ESA WorldCover project 2021 / Contains modified Copernicus Sentinel data (2021) processed by ESA WorldCover consortium (CC BY 4.0)',
      minZoom: 0, maxZoom: 10, coverage: MERCATOR.slice(), verified: false,
      licenses: ['ODbL-1.0', 'CC-BY-4.0'],
      missingReason: 'license/coverage verified but endpoint is experimental demo host; self-host the tileset before verified:true',
      format: 'mvt', checkedAt: '2026-12-21',
      evidence: 'live tiles.json 2026-12-21: bounds [-180,-85.051129,180,85.051129], minzoom 0 maxzoom 10, layer landcover kind; docs: experimental, demo host, ODbL + ESA CC BY 4.0 both attributions required',
      caveat: 'experimental tileset on demo host; z>10 is overzoom (coarse), self-host before production',
    },
    {
      id: 'eox-s2cloudless-2017', kind: 'imagery',
      urlTemplate: 'https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2017_3857/default/g/{z}/{y}/{x}.jpg',
      license: null, // never guess an SPDX id; see missingReason
      attribution: 'Sentinel-2 cloudless - https://s2maps.eu by EOX IT Services GmbH (Contains modified Copernicus Sentinel data 2016 & 2017)',
      minZoom: 0, maxZoom: 14, coverage: MERCATOR.slice(), verified: false,
      missingReason: 'EOX official page states 2016=CC BY 4.0, 2018+=CC BY-NC-SA 4.0; 2017 layer license not officially stated, fair-use limits also apply',
      format: 'jpeg-wmts', checkedAt: '2026-12-21',
      evidence: 'eox.at Sentinel-2 cloudless 2018 license-change note; third-party tile lists claim 2016/2017 CC BY 4.0 (not official)',
    },
  ];
  function deepFreeze(o) {
    Object.keys(o).forEach(function (k) {
      if (o[k] && typeof o[k] === 'object') deepFreeze(o[k]);
    });
    return Object.freeze(o);
  }
  // Register the whole catalog into a tile-source-config registry.
  // Returns per-kind status; unverified kinds resolve to missing.
  function registerCatalog(registry) {
    var out = [];
    CATALOG.forEach(function (cfg) {
      var r = registry.register(cfg);
      out.push({ kind: cfg.kind, id: cfg.id, ok: r.ok,
                 verified: cfg.verified === true,
                 missingReason: cfg.verified === true ? null : cfg.missingReason,
                 errors: r.errors || [] });
    });
    return out;
  }
  // Route coverage check: does the declared coverage contain every
  // waypoint? Unknown waypoints (null lat/lon) fail closed.
  function routeCoverage(cfg, waypoints) {
    if (!cfg || cfg.verified !== true)
      return { status: 'missing', reason: 'source not verified: ' + (cfg && cfg.id) };
    if (!Array.isArray(waypoints) || !waypoints.length)
      return { status: 'missing', reason: 'no waypoints to check' };
    var c = cfg.coverage;
    for (var i = 0; i < waypoints.length; i++) {
      var w = waypoints[i];
      if (!w || !Number.isFinite(w.lat) || !Number.isFinite(w.lon))
        return { status: 'missing', reason: 'waypoint ' + i + ' unknown' };
      if (w.lon < c[0] || w.lon > c[2] || w.lat < c[1] || w.lat > c[3])
        return { status: 'missing', reason: 'waypoint ' + i + ' outside coverage' };
    }
    return { status: 'ok', reason: null };
  }
  var api = { CATALOG: deepFreeze(JSON.parse(JSON.stringify(CATALOG))),
              registerCatalog: registerCatalog, routeCoverage: routeCoverage };
  global.TidalTileSourceCatalog = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
