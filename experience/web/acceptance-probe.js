// 11 V1 browser acceptance probe (third cut). Preparation only: loading this
// file proves nothing. A pass requires a real browser run of the full chain
// (globe -> select 3104 -> follow -> arrival -> science -> globe) with
// screenshots, a continuous recording and measured frame times attached.
// Unknown/unavailable capabilities are reported as 'unknown', never faked.
// 720p30 criterion: p95 frame time <= 33.3ms over >=60s at 1280x720.
// Do not use a 60fps criterion for V1; do not report software rendering as
// real-device performance (record renderer string when available).
(function (global) {
  'use strict';
  function percentile(sorted, q) {
    if (!sorted.length) return null;
    var i = Math.min(sorted.length - 1, Math.max(0, Math.ceil(q * sorted.length) - 1));
    return sorted[i];
  }
  // frameTimesMs: measured rAF deltas. Returns nulls when no data.
  function frameStats(frameTimesMs) {
    var t = (frameTimesMs || []).filter(function (v) {
      return typeof v === 'number' && isFinite(v) && v > 0;
    }).slice().sort(function (a, b) { return a - b; });
    if (!t.length) return { n: 0, p50: null, p95: null, max: null,
                            longFrames: null, p95Ok: null };
    var p95 = percentile(t, 0.95);
    return { n: t.length, p50: percentile(t, 0.5), p95: p95,
             max: t[t.length - 1],
             longFrames: t.filter(function (v) { return v > 50; }).length,
             // p95Ok is NOT a pass: duration/frame-count/resolution/
             // renderer gates live in collector.stop(). Stats alone
             // (e.g. 4 frames) must never be reported as 720p30 pass.
             p95Ok: p95 <= 33.3 };
  }
  // Yaw same-sign check: renderer/metrics forward must match the shared
  // cameraForward(yaw,pitch)=[-sin(yaw)cos(pitch), sin(pitch),
  // -cos(yaw)cos(pitch)] (yaw=0 faces -Z/north, +yaw toward -X/west).
  // Anchors: yaw 0 -> [0,0,-1]; +90deg -> [-1,0,0]; 180 -> [0,0,1];
  // -90deg -> [1,0,0]. A mirrored renderer fails +90/-90 while passing 0,
  // so all four anchors are required. Returns dot product or null.
  function yawDot(yaw, pitch, forward) {
    if (![yaw, pitch].every(function (v) { return typeof v === 'number' && isFinite(v); })
        || !Array.isArray(forward) || forward.length !== 3
        || !forward.every(function (v) { return typeof v === 'number' && isFinite(v); }))
      return null;
    var cp = Math.cos(pitch);
    var want = [-Math.sin(yaw) * cp, Math.sin(pitch), -Math.cos(yaw) * cp];
    var len = Math.hypot(forward[0], forward[1], forward[2]);
    if (!(len > 0)) return null;
    return (want[0] * forward[0] + want[1] * forward[1] + want[2] * forward[2]) / len;
  }
  function yawSameSign(yaw, pitch, forward) {
    var d = yawDot(yaw, pitch, forward);
    return d === null ? null : d > 0.999;
  }
  // Stereo expectation helper for the listening check (human-verified):
  // sign of cross(forward, toBird).y in east/up/south local axes tells
  // which side the bird is on; 0 = dead ahead/behind (no stereo claim).
  function birdSide(forward, toBird) {
    var ok = function (a) { return Array.isArray(a) && a.length === 3
      && a.every(function (v) { return typeof v === 'number' && isFinite(v); }); };
    if (!ok(forward) || !ok(toBird)) return null; // invalid = unknown, not 0
    var fl = Math.hypot(forward[0], forward[1], forward[2]);
    var bl = Math.hypot(toBird[0], toBird[1], toBird[2]);
    if (!(fl > 0) || !(bl > 0)) return null; // degenerate = unknown
    var c = (forward[2] * toBird[0] - forward[0] * toBird[2]) / (fl * bl);
    if (!isFinite(c) || Math.abs(c) < 1e-9) return 0;
    return c > 0 ? 1 : -1;
  }
  // Browser collector: start() -> stop() returns evidence object.
  // Screenshot/recording helpers return null when unsupported (unknown).
  function createCollector(env) {
    env = env || global;
    var times = [], last = 0, hasLast = false, raf = 0, t0 = 0, running = false, started = false;
    function loop(now) {
      if (!running) return;
      if (hasLast) times.push(now - last);
      last = now; hasLast = true;
      raf = env.requestAnimationFrame(loop);
    }
    return {
      start: function () {
        if (running || !env.requestAnimationFrame) return false;
        running = true; started = true; times = []; last = 0; hasLast = false; t0 = env.performance.now();
        raf = env.requestAnimationFrame(loop); return true;
      },
      // opts: {width,height,renderer} from the real page; missing = unknown.
      stop: function (opts) {
        running = false;
        if (env.cancelAnimationFrame) env.cancelAnimationFrame(raf);
        var durS = started ? (env.performance.now() - t0) / 1000 : null;
        started = false;
        var stats = frameStats(times);
        opts = opts || {};
        var resKnown = [opts.width, opts.height].every(function (v) {
          return typeof v === 'number' && isFinite(v); });
        var resOk = resKnown ? (opts.width === 1280 && opts.height === 720) : null;
        var rend = typeof opts.renderer === 'string' ? opts.renderer.trim() : '';
        var rendererOk = rend ? !/swiftshader|llvmpipe|software/i.test(rend) : null;
        // Sparse frames cannot fake a pass: >=20 measured frames/sec avg.
        var denseOk = (durS !== null && durS > 0) ? stats.n >= durS * 20 : null;
        var gates = { durationOk: durS === null ? null : durS >= 60,
                      denseOk: denseOk, resOk: resOk, rendererOk: rendererOk,
                      p95Ok: stats.p95Ok };
        var vals = Object.keys(gates).map(function (k) { return gates[k]; });
        return { durationS: durS, stats: stats, gates: gates,
                 pass720p30: vals.every(function (v) { return v === true; }) ? true
                   : (vals.some(function (v) { return v === false; }) ? false : null) };
      },
      screenshot: function (canvas) {
        try { return canvas && canvas.toDataURL ? canvas.toDataURL('image/png') : null; }
        catch (e) { return null; } // tainted/unsupported -> unknown, not blank pass
      },
      record: function (canvas, seconds) {
        if (!canvas || !canvas.captureStream || !env.MediaRecorder) return null;
        var chunks = [], rec = new env.MediaRecorder(canvas.captureStream(30));
        rec.ondataavailable = function (e) { if (e.data && e.data.size) chunks.push(e.data); };
        return new Promise(function (resolve) {
          rec.onerror = function () { resolve(null); };
          rec.onstop = function () {
            resolve(chunks.length ? new env.Blob(chunks, { type: rec.mimeType }) : null);
          };
          rec.start(); env.setTimeout(function () { rec.stop(); }, seconds * 1000);
        });
      }
    };
  }
  var api = { frameStats: frameStats, yawDot: yawDot, yawSameSign: yawSameSign,
              birdSide: birdSide, createCollector: createCollector };
  global.TidalAcceptanceProbe = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
