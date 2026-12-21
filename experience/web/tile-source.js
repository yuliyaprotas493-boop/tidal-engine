// 02 terrain: browser async TileSource (HTTP Range) + FlightLookahead streamer.
// Continuous global world: tiles are addressed by real slippy z/x/y from the
// route's actual lat/lon. A missing tile is an explicit {status:'missing'}
// result the renderer must show as degraded (flat/void + badge) — there is
// NO Finland/template fallback and no looping. 200 (server ignored Range)
// is accepted only under a byte cap and flagged degraded:'range-ignored'.
(function (global) {
  'use strict';
  var MAX_LAT = 85.05112878;
  function lonLatToTile(lat, lon, z) {
    if (!isFinite(lat) || !isFinite(lon) || !Number.isInteger(z) || z < 0 || z > 22) return null;
    var la = Math.max(-MAX_LAT, Math.min(MAX_LAT, lat));
    var lo = ((lon + 180) % 360 + 360) % 360 - 180;
    var n = Math.pow(2, z);
    var x = Math.floor((lo + 180) / 360 * n) % n;
    var r = la * Math.PI / 180;
    var y = Math.floor((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * n);
    return { z: z, x: x, y: Math.max(0, Math.min(n - 1, y)) };
  }
  function tileKey(t) { return t.z + '/' + t.x + '/' + t.y; }
  // Zoom from altitude/speed with hysteresis handled by caller keeping last z.
  function zoomFor(altM, speedMps) {
    if (!isFinite(altM)) return null;
    if (altM < 800) return 13; if (altM < 2500) return 12;
    if (altM < 7000) return 11; if (altM < 20000) return 10; return 9;
  }
  function createTileSource(opts) {
    opts = opts || {};
    var fetchFn = opts.fetch || (typeof fetch !== 'undefined' ? fetch : null);
    var urlFor = opts.urlFor; // (tile) -> url, required, no default host invented
    var maxBytes = opts.maxBytes || 64 * 1024 * 1024;
    var maxConcurrent = opts.maxConcurrent || 3;
    var timeoutMs = opts.timeoutMs || 8000;
    var maxTileBytes = opts.maxTileBytes || 4 * 1024 * 1024;
    var cache = new Map(), cacheBytes = 0, inflight = new Map(), running = 0, queue = [];
    function cachePut(key, buf) {
      if (buf.byteLength > maxBytes) return;
      while (cacheBytes + buf.byteLength > maxBytes && cache.size) {
        var k = cache.keys().next().value;
        cacheBytes -= cache.get(k).byteLength; cache.delete(k);
      }
      cache.set(key, buf); cacheBytes += buf.byteLength;
    }
    function pump() {
      while (running < maxConcurrent && queue.length) {
        var job = queue.shift(); running++;
        job().then(function () { running--; pump(); }, function () { running--; pump(); });
      }
    }
    function fetchTile(tile, range) {
      if (range && !(Array.isArray(range) && range.length === 2 &&
          Number.isInteger(range[0]) && Number.isInteger(range[1]) &&
          range[0] >= 0 && range[1] >= range[0]))
        return Promise.resolve({ tile: tile, status: 'error', reason: 'invalid range' });
      var key = tileKey(tile) + (range ? '@' + range[0] + '-' + range[1] : '');
      if (cache.has(key)) { var b = cache.get(key); cache.delete(key); cache.set(key, b);
        return Promise.resolve({ tile: tile, status: 'cached', data: b }); }
      if (inflight.has(key)) return inflight.get(key);
      if (!fetchFn || !urlFor) return Promise.resolve(
        { tile: tile, status: 'missing', reason: 'no tile source configured' });
      var p = new Promise(function (resolve) {
        queue.push(function () {
          var ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
          var timer = ctrl ? setTimeout(function () { ctrl.abort(); }, timeoutMs) : null;
          var headers = range ? { Range: 'bytes=' + range[0] + '-' + range[1] } : {};
          return fetchFn(urlFor(tile), { headers: headers, signal: ctrl ? ctrl.signal : undefined })
            .then(function (resp) {
              // Timeout stays armed until the body is fully read.
              if (resp.status === 404 || resp.status === 204) {
                if (timer) clearTimeout(timer);
                return { tile: tile, status: 'missing', reason: 'http ' + resp.status };
              }
              if (resp.status !== 200 && resp.status !== 206) {
                if (timer) clearTimeout(timer);
                // 416/401/5xx are errors, not missing tiles: caller retries/alerts.
                return { tile: tile, status: 'error', reason: 'http ' + resp.status };
              }
              var cl = resp.headers && resp.headers.get
                ? parseInt(resp.headers.get('content-length'), 10) : NaN;
              if (isFinite(cl) && cl > maxTileBytes) {
                if (timer) clearTimeout(timer);
                return { tile: tile, status: 'error', reason: 'content-length ' + cl + ' over cap' };
              }
              return resp.arrayBuffer().then(function (buf) {
                if (timer) clearTimeout(timer);
                if (buf.byteLength > maxTileBytes)
                  return { tile: tile, status: 'missing', reason: 'tile too large: ' + buf.byteLength };
                cachePut(key, buf);
                return { tile: tile, status: resp.status === 206 ? 'range' : 'full',
                         degraded: (range && resp.status === 200) ? 'range-ignored' : null,
                         contentRange: resp.headers && resp.headers.get
                           ? resp.headers.get('content-range') : null,
                         data: buf };
              });
            })
            .catch(function (e) {
              if (timer) clearTimeout(timer);
              return { tile: tile, status: 'missing',
                       reason: (e && e.name === 'AbortError') ? 'timeout' : 'fetch failed' };
            })
            .then(function (r) { inflight.delete(key); resolve(r); });
        });
        pump();
      });
      inflight.set(key, p); return p;
    }
    // FlightLookahead {current:{lat,lon}, futureWaypoints:[{lat,lon}], altM}
    // -> ordered unique tiles, current first, then along-route prefetch.
    function planTiles(lookahead, radius) {
      if (!lookahead || !lookahead.current) return [];
      var z = zoomFor(lookahead.altM, lookahead.speedMps);
      if (z === null) return [];
      var seen = {}, out = [];
      var pts = [lookahead.current].concat(lookahead.futureWaypoints || []);
      pts.forEach(function (pt, i) {
        var t = lonLatToTile(pt.lat, pt.lon, z); if (!t) return;
        var r = i === 0 ? (radius == null ? 1 : radius) : 0;
        for (var dx = -r; dx <= r; dx++) for (var dy = -r; dy <= r; dy++) {
          var n = Math.pow(2, z);
          var tt = { z: z, x: ((t.x + dx) % n + n) % n,
                     y: Math.max(0, Math.min(n - 1, t.y + dy)) };
          var k = tileKey(tt);
          if (!seen[k]) { seen[k] = 1; out.push(tt); }
        }
      });
      return out;
    }
    function stream(lookahead) {
      return Promise.all(planTiles(lookahead).map(function (t) { return fetchTile(t); }));
    }
    return { fetchTile: fetchTile, planTiles: planTiles, stream: stream,
             stats: function () { return { cacheBytes: cacheBytes, cached: cache.size,
                                            inflight: inflight.size, queued: queue.length }; } };
  }
  var api = { lonLatToTile: lonLatToTile, tileKey: tileKey, zoomFor: zoomFor,
              createTileSource: createTileSource };
  global.TidalTileSource = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
