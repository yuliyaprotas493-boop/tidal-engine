// 02/06/07 reserve B: real TileSource configuration + explicit degradation.
// No data source is invented here: a source only exists when the integrator
// supplies a verified config (https template, license, attribution, zoom
// range, declared coverage). Missing/invalid/unlicensed/out-of-coverage
// resolves to an explicit degraded result with NO url, so no network fetch
// happens and the renderer must badge it. There is no Finland/template
// fallback and no looping. dem / landcover / imagery are separate sources
// and may never share one config entry (kind is part of the identity).
(function (global) {
  'use strict';
  var KINDS = Object.assign(Object.create(null), { dem: 1, landcover: 1, imagery: 1 });
  var LICENSE_OK = /^(CC0-1\.0|CC-BY-4\.0|CC-BY-SA-4\.0|CC-BY-NC-4\.0|CC-BY-NC-SA-4\.0|ODbL-1\.0|Apache-2\.0|MIT|BSD-2-Clause|BSD-3-Clause|ISC|MPL-2\.0|EPL-2\.0|LGPL-3\.0-only|GPL-3\.0-only|AGPL-3\.0-only|PDDL-1\.0|LicenseRef-Proprietary-With-Written-Permission)$/;
  var PLACEHOLDER = /(tbd|unknown|pending|todo|example|待定|未知|版权保留|保留所有权利|all rights reserved)/i;
  var PLACEHOLDER_EXACT = /^(none|n\/a)$/i;
  function isPlaceholder(v) { return typeof v === 'string' && (PLACEHOLDER.test(v.trim()) || PLACEHOLDER_EXACT.test(v.trim())); }
  function isStr(v) { return typeof v === 'string' && v.trim().length > 0; }
  function validateSource(cfg) {
    var errors = [];
    if (!cfg || typeof cfg !== 'object') return ['config missing'];
    if (!isStr(cfg.id)) errors.push('id required');
    if (!KINDS[cfg.kind]) errors.push('kind must be dem|landcover|imagery');
    if (!isStr(cfg.urlTemplate)) errors.push('urlTemplate required');
    else {
      if (!/^https:\/\//.test(cfg.urlTemplate)) errors.push('urlTemplate must be https');
      if (/^https:\/\/[^/]*@/.test(cfg.urlTemplate)) errors.push('credentials in urlTemplate forbidden');
      ['{z}', '{x}', '{y}'].forEach(function (p) {
        if (cfg.urlTemplate.indexOf(p) < 0) errors.push('urlTemplate missing ' + p);
      });
      var hostSeg = /^https:\/\/([^/?#]+)/.exec(cfg.urlTemplate);
      if (!hostSeg || hostSeg[1].indexOf('{') >= 0) errors.push('urlTemplate host required');
      else if (/^\d+\.\d+\.\d+\.\d+/.test(hostSeg[1]) || hostSeg[1].indexOf('[') >= 0)
        errors.push('urlTemplate IP host forbidden (use a named verified host)');
      var ph = cfg.urlTemplate.match(/\{[^}]*\}/g) || [];
      ph.forEach(function (t) {
        if (!['{z}', '{x}', '{y}'].includes(t)) errors.push('unknown placeholder ' + t);
      });
      try {
        var u = new URL(cfg.urlTemplate.split('{z}').join('1').split('{x}').join('2').split('{y}').join('3'));
        if (!u.hostname || u.hostname.indexOf('.') < 0 || u.hostname === 'localhost' ||
            u.hostname.endsWith('.localhost') || u.hostname.endsWith('.example') ||
            u.hostname.startsWith('example.') || /^[0-9.]+$/.test(u.hostname) ||
            u.hostname.indexOf(':') >= 0)
          errors.push('urlTemplate host required');
        if (u.username || u.password) errors.push('credentials in urlTemplate forbidden');
        u.searchParams.forEach(function (v, k) {
          if (['api_key', 'apikey', 'token', 'key', 'secret', 'access_token', 'auth', 'sig', 'signature']
              .includes(k.toLowerCase()))
            errors.push('credential query param forbidden: ' + k);
        });
      } catch (e) { errors.push('urlTemplate not a valid URL'); }
    }
    // Unverified candidates may carry license:null (never a guessed SPDX
    // id) but then must state missingReason; verified sources always
    // require a known SPDX license. resolveTile never fetches unverified.
    if (cfg.license == null) {
      if (cfg.verified !== false)
        errors.push('license null only allowed for unverified candidate');
      if (!isStr(cfg.missingReason) || isPlaceholder(cfg.missingReason))
        errors.push('unverified candidate requires non-placeholder missingReason');
    } else if (!isStr(cfg.license) || isPlaceholder(cfg.license) ||
        !LICENSE_OK.test(cfg.license.trim()))
      errors.push('license required, non-placeholder, and on the known-license list');
    if (cfg.verified === false && cfg.license != null &&
        (!isStr(cfg.missingReason) || isPlaceholder(cfg.missingReason)))
      errors.push('unverified candidate requires non-placeholder missingReason');
    if (!isStr(cfg.attribution) || isPlaceholder(cfg.attribution))
      errors.push('attribution required and must not be a placeholder');
    if (!Number.isInteger(cfg.minZoom) || !Number.isInteger(cfg.maxZoom) ||
        cfg.minZoom < 0 || cfg.maxZoom > 22 || cfg.minZoom > cfg.maxZoom)
      errors.push('zoom range invalid');
    if (cfg.coverage != null) {
      var c = cfg.coverage;
      if (!Array.isArray(c) || c.length !== 4 || !c.every(Number.isFinite) ||
          c[0] < -180 || c[2] > 180 || c[1] < -90 || c[3] > 90 || c[0] >= c[2] || c[1] >= c[3])
        errors.push('coverage bbox [minLon,minLat,maxLon,maxLat] invalid');
    }
    if (cfg.verified !== true && cfg.verified !== false)
      errors.push('verified must be explicit boolean (coverage/license checked or not)');
    return errors;
  }
  // Registry keyed by kind; registering a second source for a kind replaces
  // nothing silently: it is rejected unless replace:true is explicit.
  function createRegistry() {
    var byKind = Object.create(null);
    return {
      register: function (cfg, opts) {
        var errors = validateSource(cfg);
        if (errors.length) return { ok: false, errors: errors };
        if (byKind[cfg.kind] && !(opts && opts.replace))
          return { ok: false, errors: ['kind ' + cfg.kind + ' already registered: ' + byKind[cfg.kind].id] };
        var copy = Object.assign({}, cfg);
        if (Array.isArray(copy.coverage)) copy.coverage = Object.freeze(copy.coverage.slice());
        byKind[cfg.kind] = Object.freeze(copy);
        return { ok: true, id: cfg.id, kind: cfg.kind, verified: cfg.verified };
      },
      get: function (kind) { return byKind[kind] || null; },
      kinds: function () { return Object.keys(byKind); },
    };
  }
  // tile {z,x,y}, centre {lat,lon} optional for coverage test.
  // -> {status:'ok', url, attribution, degraded:null} (fail-closed otherwise)
  //  | {status:'missing', reason, url:null}  (renderer badges, never fetches)
  function resolveTile(registry, kind, tile, centre) {
    var cfg = registry && registry.get(kind);
    if (!cfg) return { status: 'missing', reason: 'no ' + kind + ' tile source configured', url: null };
    if (!tile || !Number.isInteger(tile.z) || !Number.isInteger(tile.x) || !Number.isInteger(tile.y))
      return { status: 'missing', reason: 'invalid tile address', url: null };
    if (tile.z < cfg.minZoom || tile.z > cfg.maxZoom)
      return { status: 'missing', reason: 'zoom ' + tile.z + ' outside declared ' +
               cfg.minZoom + '-' + cfg.maxZoom, url: null };
    var n = Math.pow(2, tile.z);
    if (tile.x < 0 || tile.x >= n || tile.y < 0 || tile.y >= n)
      return { status: 'missing', reason: 'tile address outside zoom grid', url: null };
    // Fail closed: an unverified source never yields a fetchable url, and a
    // declared coverage that cannot be checked (no/invalid centre) neither.
    if (cfg.verified !== true)
      return { status: 'missing', reason: 'source not verified: ' + cfg.id, url: null };
    if (!cfg.coverage)
      return { status: 'missing', reason: 'no declared coverage for ' + cfg.id, url: null };
    {
      if (!centre || !Number.isFinite(centre.lat) || !Number.isFinite(centre.lon) ||
          centre.lat < -90 || centre.lat > 90 || centre.lon < -180 || centre.lon > 180)
        return { status: 'missing', reason: 'coverage cannot be checked without centre', url: null };
      var c = cfg.coverage;
      if (centre.lon < c[0] || centre.lon > c[2] || centre.lat < c[1] || centre.lat > c[3])
        return { status: 'missing', reason: 'outside declared coverage of ' + cfg.id, url: null };
      // Tile bbox (slippy) must itself intersect declared coverage: an
      // in-coverage centre must not bless a far-away tile.
      var nn = Math.pow(2, tile.z);
      var lon0 = tile.x / nn * 360 - 180, lon1 = (tile.x + 1) / nn * 360 - 180;
      var latOf = function (y) {
        return Math.atan(Math.sinh(Math.PI * (1 - 2 * y / nn))) * 180 / Math.PI;
      };
      var lat1 = latOf(tile.y), lat0 = latOf(tile.y + 1);
      if (lon1 <= c[0] || lon0 >= c[2] || lat1 <= c[1] || lat0 >= c[3])
        return { status: 'missing', reason: 'tile outside declared coverage of ' + cfg.id, url: null };
    }
    var url = cfg.urlTemplate.split('{z}').join(tile.z).split('{x}').join(tile.x).split('{y}').join(tile.y);
    if (lon0 < c[0] || lon1 > c[2] || lat0 < c[1] || lat1 > c[3])
      return { status: 'missing', reason: 'tile only partially inside declared coverage', url: null };
    var degraded = null;
    return { status: 'ok', url: url, attribution: cfg.attribution,
             license: cfg.license, sourceId: cfg.id, degraded: degraded };
  }
  // Adapter for tile-source.js createTileSource({urlFor}): returns a urlFor
  // that yields null for missing tiles; caller must check resolveTile first
  // and badge degraded/missing instead of fetching a substitute tile.
  function urlForFrom(registry, kind, centreFor) {
    return function (tile) {
      var centre = typeof centreFor === 'function' ? centreFor(tile) : centreFor;
      var r = resolveTile(registry, kind, tile, centre || null);
      return (r.status === 'ok' && !r.degraded) ? r.url : null; // partial-coverage: no silent fetch
    };
  }
  var api = { validateSource: validateSource, createRegistry: createRegistry,
              resolveTile: resolveTile, urlForFrom: urlForFrom };
  global.TidalTileSourceConfig = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
