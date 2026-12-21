// 02/06/07 B3 (seventh cut): landcover container extract + self-host
// runbook. Official VersaTiles docs (checked 2026-12-21): remote
// partial download via `versatiles convert --bbox "w,s,e,n"
// --bbox-border N https://download.versatiles.org/landcover-vector/
// landcover-vector.versatiles out.versatiles`, zoom filter
// --min-zoom/--max-zoom, .sha256 companions, `versatiles probe`,
// `versatiles serve`. This module only BUILDS the runbook from
// validated numbers; it never downloads, never invents route
// coordinates (3104 trajectory stays private: caller supplies route
// points, unknown route fails closed), never flips verified
// (tile-selfhost flipReadiness remains the gate). Missing tiles must
// degrade explicitly, never Finland backfill.
(function (global) {
  'use strict';
  var SOURCE_URL = 'https://download.versatiles.org/landcover-vector/landcover-vector.versatiles';
  var SHA_URL = SOURCE_URL + '.sha256';
  function num(v) { return typeof v === 'number' && isFinite(v); }
  // Route bbox from caller-supplied [lon,lat] points + padding degrees.
  // Fail-closed: no points, non-finite, out-of-range, antimeridian span
  // or absurd padding all return null (no invented bbox).
  function routeBbox(points, padDeg) {
    if (!Array.isArray(points) || !points.length) return null;
    if (!num(padDeg) || padDeg < 0 || padDeg > 5) return null;
    var w = 180, e = -180, s = 90, n = -90;
    for (var i = 0; i < points.length; i++) {
      var p = points[i];
      if (!Array.isArray(p) || p.length !== 2 || !num(p[0]) || !num(p[1]))
        return null;
      if (p[0] < -180 || p[0] > 180 || p[1] < -85 || p[1] > 85) return null;
      if (p[0] < w) w = p[0]; if (p[0] > e) e = p[0];
      if (p[1] < s) s = p[1]; if (p[1] > n) n = p[1];
    }
    if (e - w > 180) return null; // antimeridian/planet span: split first
    var bbox = [Math.max(-180, w - padDeg), Math.max(-85, s - padDeg),
                Math.min(180, e + padDeg), Math.min(85, n + padDeg)];
    if (!(bbox[0] < bbox[2] && bbox[1] < bbox[3])) return null;
    return bbox;
  }
  function fmt(v) { return Number(v.toFixed(6)).toString(); }
  // Extract command from a validated bbox only: every interpolated
  // value is a formatted number, so no shell injection surface.
  function extractCommand(bbox, opts) {
    opts = opts || {};
    if (!Array.isArray(bbox) || bbox.length !== 4 ||
        !bbox.every(num) || !(bbox[0] < bbox[2] && bbox[1] < bbox[3]) ||
        bbox[0] < -180 || bbox[2] > 180 || bbox[1] < -85 || bbox[3] > 85)
      return null;
    var border = opts.bboxBorder == null ? 3 : opts.bboxBorder;
    var minZ = opts.minZoom == null ? 0 : opts.minZoom;
    var maxZ = opts.maxZoom == null ? 10 : opts.maxZoom;
    if (!Number.isInteger(border) || border < 0 || border > 10) return null;
    if (!Number.isInteger(minZ) || !Number.isInteger(maxZ) ||
        minZ < 0 || maxZ > 10 || minZ > maxZ) return null; // landcover z0-10
    var out = 'landcover-route.versatiles';
    return 'versatiles convert --bbox=' + bbox.map(fmt).join(',') +
      ' --bbox-border ' + border + ' --min-zoom ' + minZ +
      ' --max-zoom ' + maxZ + ' ' + SOURCE_URL + ' ' + out;
  }
  // Parse a .sha256 companion line: "<64hex>  <filename>" only.
  function parseShaCompanion(text, expectFile) {
    if (typeof text !== 'string' || text.length > 4096) return null;
    var m = text.trim().match(/^([0-9a-f]{64})[ \t]+\*?(\S+)$/);
    if (!m) return null;
    if (!expectFile || m[2] !== expectFile) return null;
    return m[1];
  }
  // Probe evidence stricter than sixth cut (Gemini residual): status
  // 200 alone is not enough; require content-type + non-empty bytes +
  // same-host final URL, so a 200 challenge/redirect page fails.
  function probeEvidenceOk(ev, expectHost) {
    ev = ev || {};
    if (ev.status !== 200) return false;
    if (!Number.isInteger(ev.bytes) || ev.bytes <= 0) return false;
    if (typeof ev.contentType !== 'string' ||
        !/^(application\/(json|vnd\.mapbox-vector-tile|x-protobuf|octet-stream|vnd\.versatiles))(\s*;.*)?$/i.test(ev.contentType))
      return false;
    if (typeof ev.finalUrl !== 'string') return false;
    try {
      var u = new URL(ev.finalUrl);
      if (u.protocol !== 'https:' || u.username || u.password || u.port) return false;
      if (!expectHost || u.hostname.toLowerCase() !==
          String(expectHost).toLowerCase()) return false;
    } catch (e) { return false; }
    if (typeof ev.date !== 'string' ||
        !/^\d{4}-\d{2}-\d{2}$/.test(ev.date) ||
        ev.date > new Date().toISOString().slice(0, 10) || ev.date < '2026-01-01' ||
        isNaN(Date.parse(ev.date + 'T00:00:00Z')) ||
        new Date(ev.date + 'T00:00:00Z').toISOString().slice(0, 10) !== ev.date)
      return false;
    return true;
  }
  var RUNBOOK = Object.freeze({
    sourceUrl: SOURCE_URL, sha256Companion: SHA_URL,
    steps: Object.freeze([
      'route owner supplies 3104 route points (private trajectory never copied into patch); routeBbox(points,pad) or stop fail-closed',
      'run extractCommand(bbox): remote bbox extract, do NOT download 4.4GB planet container',
      'fetch .sha256 companion; parseShaCompanion + sha256sum extract; record both hashes + date (extract hash differs from planet companion: record extract hash as containerSha256, companion proves source integrity chain only with probe)',
      'versatiles probe landcover-route.versatiles; record zoom range/layers',
      'serve from own https host (versatiles serve / pmtiles / mbtiles); endpoint stays null until live',
      'probe tiles.json + z0/z5/z10 sample tiles: status/contentType/bytes/finalUrl/date via probeEvidenceOk',
      'show dual ODbL + CC-BY-4.0 attribution; flip only via tile-selfhost flipReadiness',
      'missing tiles degrade explicitly (missing), never Finland backfill, never demo host',
    ]),
    verified: false, endpoint: null,
  });
  var api = { SOURCE_URL: SOURCE_URL, SHA_URL: SHA_URL,
              routeBbox: routeBbox, extractCommand: extractCommand,
              parseShaCompanion: parseShaCompanion,
              probeEvidenceOk: probeEvidenceOk, RUNBOOK: RUNBOOK };
  global.TidalTileExtract = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
