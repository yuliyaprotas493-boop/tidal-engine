// 02/06/07 B4 (eighth cut): real-geography route-supply contract +
// extract/self-host preflight. The 3104 trajectory is private and is
// NEVER copied into this patch and NEVER invented here: the route
// owner supplies points at runtime through a provider; anything
// missing, malformed, out of range, non-monotonic in time, spanning
// the antimeridian, or without provenance fails closed (ok:false,
// bbox:null) so B3 extract cannot run on fabricated coordinates.
// Preflight only reports readiness; it downloads nothing, serves
// nothing, and never flips verified (tile-selfhost flipReadiness
// remains the gate). Missing tiles degrade explicitly, never
// Finland backfill, never demo host.
(function (global) {
  'use strict';
  function num(v) { return typeof v === 'number' && isFinite(v); }
  function str(v) { return typeof v === 'string' && v.trim().length > 0; }
  function realDate(v) {
    return typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) &&
      !isNaN(Date.parse(v + 'T00:00:00Z')) &&
      new Date(v + 'T00:00:00Z').toISOString().slice(0, 10) === v &&
      v <= new Date().toISOString().slice(0, 10);
  }
  // supply: { providerId, individualId, layer:'real-track',
  //   sourceRef:'https://…'|'archive:…', suppliedAt:'YYYY-MM-DD',
  //   points:[{lon,lat,utc?,altitudeM?,altitudeDatum?}] }
  // utc is all-or-none and must be strictly increasing; altitude
  // requires an explicit datum (ellipsoid|sea-level|ground) or the
  // altitude is rejected, never guessed.
  function validateRouteSupply(supply, padDeg) {
    var errors = [];
    supply = supply || {};
    if (!str(supply.providerId)) errors.push('providerId required');
    if (!str(supply.individualId)) errors.push('individualId required');
    if (supply.layer !== 'real-track')
      errors.push('layer must be real-track (simulated/reconstructed ' +
                  'points must not drive the real-geography extract)');
    if (!str(supply.sourceRef) ||
        !/^(https:\/\/|archive:)/.test(supply.sourceRef.trim()) ||
        supply.sourceRef.trim().length < 12)
      errors.push('sourceRef provenance required (https:// or archive:)');
    if (!realDate(supply.suppliedAt))
      errors.push('suppliedAt must be a real past calendar date');
    var pad = padDeg == null ? 0.5 : padDeg;
    if (!num(pad) || pad < 0 || pad > 5) errors.push('padDeg 0..5');
    var pts = supply.points;
    if (!Array.isArray(pts) || pts.length < 2) {
      errors.push('at least 2 supplied points required (none invented)');
      return { ok: false, errors: errors, pointCount: 0, bbox: null };
    }
    var w = 180, e = -180, s = 90, n = -90, withUtc = 0, prevUtc = null;
    for (var i = 0; i < pts.length; i++) {
      var p = pts[i] || {};
      if (!num(p.lon) || !num(p.lat) ||
          p.lon < -180 || p.lon > 180 || p.lat < -85 || p.lat > 85) {
        errors.push('point ' + i + ' lon/lat invalid or out of range');
        continue;
      }
      if (i > 0 && num(pts[i - 1].lon) &&
          Math.abs(p.lon - pts[i - 1].lon) > 180)
        errors.push('segment ' + i + ' crosses antimeridian: split first');
      if (i > 0 && p.lon === pts[i - 1].lon && p.lat === pts[i - 1].lat)
        errors.push('point ' + i + ' duplicates previous point');
      if (p.utc != null) {
        withUtc++;
        var t = typeof p.utc === 'string' ? Date.parse(p.utc) : NaN;
        if (isNaN(t)) errors.push('point ' + i + ' utc unparseable');
        else if (prevUtc !== null && t <= prevUtc)
          errors.push('point ' + i + ' utc not strictly increasing');
        else prevUtc = t;
      }
      if (p.altitudeM != null &&
          (!num(p.altitudeM) ||
           ['ellipsoid', 'sea-level', 'ground'].indexOf(p.altitudeDatum) < 0))
        errors.push('point ' + i + ' altitude needs numeric value + datum');
      if (p.lon < w) w = p.lon; if (p.lon > e) e = p.lon;
      if (p.lat < s) s = p.lat; if (p.lat > n) n = p.lat;
    }
    if (withUtc !== 0 && withUtc !== pts.length)
      errors.push('utc must be present on all points or none');
    if (e - w > 180) errors.push('route span >180deg: split first');
    if (errors.length)
      return { ok: false, errors: errors, pointCount: pts.length,
               bbox: null };
    var bbox = [Math.max(-180, w - pad), Math.max(-85, s - pad),
                Math.min(180, e + pad), Math.min(85, n + pad)];
    if (!(bbox[0] < bbox[2] && bbox[1] < bbox[3]))
      return { ok: false, errors: ['degenerate bbox after padding'],
               pointCount: pts.length, bbox: null };
    return { ok: true, errors: [], pointCount: pts.length, bbox: bbox,
             individualId: supply.individualId, layer: supply.layer };
  }
  // Provider wrapper: fn() returns a supply or null/throws. Any
  // failure is fail-closed; this module fabricates no fallback route.
  function supplyFromProvider(fn, padDeg) {
    if (typeof fn !== 'function')
      return { ok: false, errors: ['route provider not supplied'],
               pointCount: 0, bbox: null };
    var supply;
    try { supply = fn(); } catch (err) {
      return { ok: false, errors: ['route provider threw'],
               pointCount: 0, bbox: null };
    }
    if (!supply)
      return { ok: false, errors: ['route provider returned nothing'],
               pointCount: 0, bbox: null };
    return validateRouteSupply(supply, padDeg);
  }
  // Extract/self-host preflight (B4): every input must be explicitly
  // evidenced; unknown disk budget or host is missing, not assumed.
  // ready:true still means only "may run B3 runbook", verified:false.
  function extractPreflight(env) {
    env = env || {};
    var missing = [];
    var b = env.bbox;
    if (!Array.isArray(b) || b.length !== 4 || !b.every(num) ||
        !(b[0] < b[2] && b[1] < b[3]) ||
        b[0] < -180 || b[2] > 180 || b[1] < -85 || b[3] > 85)
      missing.push('validated route bbox (B4 supply ok)');
    if (!str(env.versatilesVersion) ||
        !/^\d+\.\d+\.\d+$/.test(env.versatilesVersion.trim()))
      missing.push('versatilesVersion (x.y.z, actually installed)');
    if (!num(env.diskFreeBytes) || !num(env.minDiskBytes) ||
        env.minDiskBytes <= 0 || env.diskFreeBytes < env.minDiskBytes)
      missing.push('diskFreeBytes >= caller-stated minDiskBytes');
    var hostOk = false;
    try {
      var u = new URL(env.httpsHost || '');
      hostOk = u.protocol === 'https:' && !u.username && !u.password &&
        !u.port && u.hostname.indexOf('.') > 0 &&
        !/versatiles\.org$/.test(u.hostname); // own host, not demo/source
    } catch (err) { hostOk = false; }
    if (!hostOk) missing.push('own https host (no port/credentials/demo)');
    if (env.dualAttributionReady !== true)
      missing.push('ODbL + CC-BY-4.0 dual attribution ready in UI');
    if (env.shaCompanionPlan !== true)
      missing.push('sha256 companion fetch+parse plan (B3)');
    if (env.probePlan !== true)
      missing.push('probe plan tiles.json+z0/z5/z10 (B3 probeEvidenceOk)');
    return { ready: missing.length === 0, missing: missing,
             verified: false, endpoint: null };
  }
  var api = { validateRouteSupply: validateRouteSupply,
              supplyFromProvider: supplyFromProvider,
              extractPreflight: extractPreflight };
  global.TidalRouteProvider = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
