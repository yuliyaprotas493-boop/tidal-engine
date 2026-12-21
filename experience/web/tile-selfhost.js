// 02/06/07 B2 (sixth cut): landcover self-host plan + DEM per-region
// attribution audit. Checked 2026-12-21 against official VersaTiles docs
// (docs.versatiles.org tilesets/download guides) and the Tilezen
// attribution list (github.com/tilezen/joerd/docs/attribution.md, via
// Stadia Maps docs reproduction). This module NEVER flips verified:
// flipping requires the checklist in flipReadiness() to be satisfied by
// real evidence (downloaded container + sha256 match + own endpoint
// serving tiles + dual attribution shown). No invented source, no demo
// host handed to the renderer, fail-closed throughout.
(function (global) {
  'use strict';
  // Official facts (2026-12-21): landcover-vector.versatiles ~4.4 GB,
  // beta, z0-10, one layer `landcover` attr `kind`; download server
  // offers .sha256 companions, bbox/zoom extracts and format conversion
  // (.versatiles/.pmtiles/.mbtiles/.tar); hosted tiles.versatiles.org is
  // a demo server without uptime guarantees -> self-host for production.
  var LANDCOVER_SELFHOST = Object.freeze({
    tileset: 'landcover-vector',
    containerFile: 'landcover-vector.versatiles',
    downloadUrl: 'https://download.versatiles.org/landcover-vector/landcover-vector.versatiles',
    sha256Companion: 'https://download.versatiles.org/landcover-vector/landcover-vector.versatiles.sha256',
    approxSizeGB: 4.4, maturity: 'beta', minZoom: 0, maxZoom: 10,
    licenses: Object.freeze(['ODbL-1.0', 'CC-BY-4.0']),
    attribution: '© OpenStreetMap contributors (ODbL) · © ESA WorldCover project 2021 / Contains modified Copernicus Sentinel data (2021) processed by ESA WorldCover consortium (CC BY 4.0)',
    // Endpoint stays null until we actually serve the container; a null
    // endpoint must resolve to missing, never to the demo host.
    selfHostedUrlTemplate: null,
    steps: Object.freeze([
      'download container (or bbox/zoom extract covering the route) from download.versatiles.org',
      'verify sha256 against the .sha256 companion; record hash + date',
      'serve from our own host (versatiles server / pmtiles / mbtiles); record endpoint',
      'probe tiles.json + sample tiles z0/z5/z10 over the route; record evidence',
      'show dual ODbL + CC-BY-4.0 attribution in UI credits',
      'only then set verified:true with the self-hosted urlTemplate',
    ]),
  });
  // DEM (AWS Terrain Tiles / Tilezen joerd) required attributions, per
  // source region. There is no single SPDX license for the blend, so the
  // catalog entry stays license:null + verified:false; this table is the
  // audit result. `spdx` is null where the terms are not an SPDX license
  // (public domain / Copernicus / OGL variants are named, not guessed).
  var DEM_ATTRIBUTIONS = [
    { region: 'ArcticDEM', spdx: null, terms: 'PGC/NSF awards 1043681, 1559691, 1542736',
      credit: 'ArcticDEM terrain data DEM(s) were created from DigitalGlobe, Inc., imagery and funded under National Science Foundation awards 1043681, 1559691, and 1542736' },
    { region: 'Australia', spdx: null, terms: 'Geoscience Australia',
      credit: 'Australia terrain data © Commonwealth of Australia (Geoscience Australia) 2017' },
    { region: 'Austria', spdx: null, terms: 'offene Daten Österreichs',
      credit: 'Austria terrain data © offene Daten Österreichs – Digitales Geländemodell (DGM) Österreich' },
    { region: 'Canada', spdx: null, terms: 'Open Government Licence – Canada',
      credit: 'Canada terrain data contains information licensed under the Open Government Licence – Canada' },
    { region: 'Europe (EU-DEM)', spdx: null, terms: 'Copernicus free and open data',
      credit: 'Europe terrain data produced using Copernicus data and information funded by the European Union - EU-DEM layers' },
    { region: 'Global ETOPO1', spdx: null, terms: 'U.S. public domain (NOAA)',
      credit: 'Global ETOPO1 terrain data U.S. National Oceanic and Atmospheric Administration' },
    { region: 'Mexico', spdx: null, terms: 'INEGI terms',
      credit: 'Mexico terrain data source: INEGI, Continental relief, 2016' },
    { region: 'New Zealand', spdx: null, terms: 'LINZ Crown copyright',
      credit: 'New Zealand terrain data Copyright 2011 Crown copyright (c) Land Information New Zealand and the New Zealand Government (All rights reserved)' },
    { region: 'Norway', spdx: null, terms: 'Kartverket',
      credit: 'Norway terrain data © Kartverket' },
    { region: 'United Kingdom', spdx: null, terms: 'Open Government Licence v3.0',
      credit: 'United Kingdom terrain data © Environment Agency copyright and/or database right 2015. All rights reserved' },
    { region: 'United States / global SRTM+GMTED', spdx: null,
      terms: 'U.S. public domain (USGS); SRTM copyright asserted outside US in its specification',
      credit: 'United States 3DEP (formerly NED) and global GMTED2010 and SRTM terrain data courtesy of the U.S. Geological Survey' },
  ];
  DEM_ATTRIBUTIONS.forEach(function (e) { Object.freeze(e); });
  Object.freeze(DEM_ATTRIBUTIONS);
  // Which credits must be shown for a route. Unknown regions (null /
  // unrecognised) fail closed to the FULL list: showing extra credits is
  // safe, dropping a required one is not.
  function demCreditsFor(regions) {
    if (!Array.isArray(regions) || !regions.length)
      return { status: 'full-list', credits: DEM_ATTRIBUTIONS.slice(),
               reason: 'route regions unknown: show full attribution list' };
    var known = Object.create(null);
    DEM_ATTRIBUTIONS.forEach(function (e) { known[e.region] = e; });
    var out = [];
    for (var i = 0; i < regions.length; i++) {
      if (!known[regions[i]])
        return { status: 'full-list', credits: DEM_ATTRIBUTIONS.slice(),
                 reason: 'unrecognised region: ' + regions[i] };
      if (out.indexOf(known[regions[i]]) < 0) out.push(known[regions[i]]);
    }
    // Tiles blend sources: global ETOPO1 + SRTM/GMTED underlie every
    // tile, so they are always credited alongside regional sources.
    ['Global ETOPO1', 'United States / global SRTM+GMTED', 'ArcticDEM'].forEach(
      function (r) { if (out.indexOf(known[r]) < 0) out.push(known[r]); });
    return { status: 'subset', credits: out,
             reason: 'global blended sources always included' };
  }
  // Gate for flipping landcover to verified:true. Evidence must be real
  // values supplied by whoever self-hosted; placeholders fail closed.
  function isPlaceholderSha(s) {
    if (typeof s !== 'string' || !/^[0-9a-f]{64}$/.test(s)) return true;
    if (/^(.)\1{63}$/.test(s)) return true;
    // repeated short patterns: 01x32, 0123456789abcdef x4, abcd x16...
    for (var n = 1; n <= 32; n++)
      if (s === s.slice(0, n).repeat(64 / n)) return true;
    // low-entropy fakes: '0'*63+'1', sequential runs
    if (new Set(s).size < 8) return true;
    return false;
  }
  function flipReadiness(ev) {
    var missing = [];
    ev = ev || {};
    if (isPlaceholderSha(ev.containerSha256) ||
        ev.companionSha256 !== ev.containerSha256)
      missing.push('containerSha256 equal to downloaded .sha256 companion (placeholder/repeated hashes rejected)');
    var url = typeof ev.selfHostedUrlTemplate === 'string'
      ? ev.selfHostedUrlTemplate : '';
    var host = '', urlOk = false;
    try {
      var u = new URL(url.replace('{z}', '0').replace('{x}', '0')
        .replace('{y}', '0'));
      host = u.hostname.toLowerCase().replace(/\.+$/, '');
      urlOk = u.protocol === 'https:' && !u.username && !u.password &&
        !u.port && !u.hash && !u.search;
    } catch (e) { urlOk = false; }
    var isIp = /^\d+\.\d+\.\d+\.\d+$/.test(host) ||
      host.indexOf(':') >= 0;
    if (!urlOk || !host || host.indexOf('.') < 0 || isIp ||
        /(^|\.)versatiles\.org$/.test(host) ||
        host === 'localhost' || /\.(localhost|example|invalid|test|local|internal|home|lan|corp)$/.test(host) ||
        /^(example|test)\./.test(host) ||
        /(^|\.)example\.(org|com|net)$/.test(host) ||
        url.indexOf('{z}') < 0 || url.indexOf('{x}') < 0 ||
        url.indexOf('{y}') < 0)
      missing.push('selfHostedUrlTemplate (own https host with {z}/{x}/{y}; userinfo/port/IP/versatiles.org/demo/reserved hosts rejected)');
    var probeOk = function (v, needZ) {
      if (typeof v !== 'string' || /\b(400|401|403|404|408|429|500|502|503|504)\b/.test(v))
        return false;
      var m = v.match(/(\d{4}-\d{2}-\d{2})/);
      if (!m || m[1] > new Date().toISOString().slice(0, 10) ||
          isNaN(Date.parse(m[1] + 'T00:00:00Z')) ||
          new Date(m[1] + 'T00:00:00Z').toISOString().slice(0, 10) !== m[1])
        return false;
      return /HTTP 200\b/.test(v) &&
        (!needZ || (/z0\b/.test(v) && /z5\b/.test(v) && /z10\b/.test(v)));
    };
    if (!probeOk(ev.tilesJsonProbe, false) ||
        !/tiles\.json/.test(ev.tilesJsonProbe || ''))
      missing.push('tilesJsonProbe evidence (date<=today + tiles.json + HTTP 200, no error codes)');
    if (!probeOk(ev.sampleTilesProbe, true))
      missing.push('sampleTilesProbe evidence (date + HTTP 200 + z0/z5/z10)');
    if (ev.dualAttributionShown !== true)
      missing.push('dualAttributionShown (ODbL + CC-BY-4.0 in UI credits)');
    return { ready: missing.length === 0, missing: missing };
  }
  var api = { LANDCOVER_SELFHOST: LANDCOVER_SELFHOST,
              DEM_ATTRIBUTIONS: DEM_ATTRIBUTIONS,
              demCreditsFor: demCreditsFor, flipReadiness: flipReadiness };
  global.TidalTileSelfhost = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
