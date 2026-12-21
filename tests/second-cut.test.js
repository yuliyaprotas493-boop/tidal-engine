// Independent tests for second-cut JS patches (mock fetch / mock TidalAudio).
// Does NOT execute repo code. Run: node patch/tests/second-cut.test.js
'use strict';
const assert = require('assert');
const path = require('path');
const tiles = require(path.join(__dirname, '..', 'experience', 'web', 'tile-source.js'));

// --- tile addressing: real geography, wrap, poles ---
assert.deepStrictEqual(tiles.lonLatToTile(0, 0, 1), { z: 1, x: 1, y: 1 });
assert.strictEqual(tiles.lonLatToTile(60.17, 24.94, 10).x, tiles.lonLatToTile(60.17, 24.94 + 360, 10).x);
assert.strictEqual(tiles.lonLatToTile(89, 0, 5).y, 0); // pole clamped
assert.strictEqual(tiles.lonLatToTile(NaN, 0, 5), null);
assert.strictEqual(tiles.zoomFor(NaN), null);

function mockResp(status, bytes, headers) {
  return { status, headers: { get: k => (headers || {})[k] || null },
           arrayBuffer: async () => new ArrayBuffer(bytes) };
}
(async () => {
  // 206 range honoured
  let seenHeaders = null;
  const src = tiles.createTileSource({
    urlFor: t => 'https://tiles.example/' + t.z + '/' + t.x + '/' + t.y,
    fetch: async (url, o) => { seenHeaders = o.headers;
      return mockResp(206, 100, { 'content-range': 'bytes 0-99/500' }); } });
  let r = await src.fetchTile({ z: 10, x: 1, y: 2 }, [0, 99]);
  assert.strictEqual(r.status, 'range'); assert.strictEqual(seenHeaders.Range, 'bytes=0-99');
  assert.strictEqual(r.contentRange, 'bytes 0-99/500');
  r = await src.fetchTile({ z: 10, x: 1, y: 2 }, [0, 99]);
  assert.strictEqual(r.status, 'cached');
  // 200 range-ignored flagged degraded; 404 missing explicit, no fallback tile
  const src2 = tiles.createTileSource({ urlFor: () => 'u',
    fetch: async () => mockResp(200, 50) });
  r = await src2.fetchTile({ z: 9, x: 0, y: 0 }, [0, 9]);
  assert.strictEqual(r.degraded, 'range-ignored');
  const src3 = tiles.createTileSource({ urlFor: () => 'u',
    fetch: async () => mockResp(404, 0) });
  r = await src3.fetchTile({ z: 9, x: 0, y: 0 });
  assert.strictEqual(r.status, 'missing'); assert.ok(!r.data);
  // no source configured -> missing, never invented host
  r = await tiles.createTileSource({}).fetchTile({ z: 1, x: 0, y: 0 });
  assert.strictEqual(r.status, 'missing');
  // lookahead plan: current 3x3 first, then along-route, deduped
  const plan = src.planTiles({ current: { lat: 60.17, lon: 24.94 }, altM: 1000,
    futureWaypoints: [{ lat: 59.0, lon: 24.0 }, { lat: 60.17, lon: 24.94 }] });
  assert.ok(plan.length >= 10); assert.strictEqual(new Set(plan.map(tiles.tileKey)).size, plan.length);

  // --- audio bridge v2 contract ---
  const calls = [];
  global.TidalAudio = {
    unlock: async () => 'running',           // audio.js returns ctx.state string
    showPanel: () => calls.push(['panel']),
    setListener: (p, f, u, v) => calls.push(['listener', p, f, v]),
    setBeds: b => calls.push(['beds', b]),
    setEnvironment: () => { throw new Error('setEnvironment must never be called'); },
    emit: (id, s) => calls.push(['emit', id, s]),
  };
  delete require.cache[require.resolve(path.join(__dirname, '..', 'experience', 'web', 'audio-bridge.js'))];
  const bridge = require(path.join(__dirname, '..', 'experience', 'web', 'audio-bridge.js'));
  assert.strictEqual(await bridge.unlock(), true);   // 'running' latches (v1 bug fixed)
  assert.strictEqual(bridge.unlocked, true);
  // unknown env -> beds 0 + unknown list, no fixed forest .6 etc.
  let out = bridge.bedsFromWorldState({ env: {}, sun: null });
  assert.strictEqual(out.beds.wind_forest, 0);
  assert.ok(out.unknown.includes('wind_forest') && out.unknown.includes('ambience'));
  assert.ok(!('bed_lowpass_hz' in out.beds));
  // measured env -> levels scale with measurement
  const lo = bridge.bedsFromWorldState({ env: { wind_speed_mps: 2, forest_cover: 0.2 }, sun: { is_night: false } });
  const hi = bridge.bedsFromWorldState({ env: { wind_speed_mps: 12, forest_cover: 0.9 }, sun: { is_night: false } });
  assert.ok(hi.beds.wind_forest > lo.beds.wind_forest * 3);
  assert.ok(!hi.unknown.includes('wind_forest'));
  // sync: listener forward not mirrored (yaw +90deg faces -X), wing emit only with bird pos
  bridge.sync({ x: 0, y: 0, z: 0, yaw: Math.PI / 2, pitch: 0 },
              { motion_playing: true, motion_phase: 0.9, motion_utc_ms: 1000, bird_pos_local: [5, 0, 0] },
              { env: {}, sun: null }, 1000);
  bridge.sync({ x: 1, y: 0, z: 0, yaw: Math.PI / 2, pitch: 0 },
              { motion_playing: true, motion_phase: 0.1, motion_utc_ms: 2000, bird_pos_local: [6, 0, 0] },
              { env: {}, sun: null }, 2000);
  const lis = calls.filter(c => c[0] === 'listener').pop();
  assert.ok(lis[2][0] < -0.99, 'forward -X at yaw90: ' + lis[2]);
  assert.ok(calls.some(c => c[0] === 'emit' && c[1] === 'wing_flap'));
  // review regressions: 5xx is error not missing; invalid range; negative dist unknown
  const src4 = tiles.createTileSource({ urlFor: () => 'u', fetch: async () => mockResp(503, 0) });
  assert.strictEqual((await src4.fetchTile({ z: 9, x: 0, y: 0 })).status, 'error');
  assert.strictEqual((await src4.fetchTile({ z: 9, x: 0, y: 0 }, [9, 0])).status, 'error');
  assert.strictEqual(tiles.lonLatToTile(0, 0, 1.5), null);
  const neg = bridge.bedsFromWorldState({ env: { stream_dist_m: -5 }, sun: null });
  assert.strictEqual(neg.beds.stream, 0); assert.ok(neg.unknown.includes('stream'));
  console.log('second-cut JS tests: ALL PASS');
})().catch(e => { console.error(e); process.exit(1); });
