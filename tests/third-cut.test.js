// Third-cut contract regression (mocks only; does NOT execute repo code).
// Run: node patch/tests/third-cut.test.js
'use strict';
const assert = require('assert');
const path = require('path');
const probe = require(path.join(__dirname, '..', 'experience', 'web', 'acceptance-probe.js'));

// frame stats: empty = unknown, never pass; p95 criterion 33.3ms (720p30)
assert.strictEqual(probe.frameStats([]).p95Ok, null);
assert.strictEqual(probe.frameStats([16, 17, 16, 33]).p95Ok, true); assert.ok(!('pass720p30' in probe.frameStats([16]))) // stats alone never pass);
assert.strictEqual(probe.frameStats(Array(100).fill(50)).p95Ok, false);
assert.strictEqual(probe.frameStats([NaN, -1, 'x']).n, 0);

// yaw same-sign four anchors; mirrored forward passes yaw0 but fails +-90
assert.strictEqual(probe.yawSameSign(0, 0, [0, 0, -1]), true);
assert.strictEqual(probe.yawSameSign(Math.PI / 2, 0, [-1, 0, 0]), true);
assert.strictEqual(probe.yawSameSign(Math.PI, 0, [0, 0, 1]), true);
assert.strictEqual(probe.yawSameSign(-Math.PI / 2, 0, [1, 0, 0]), true);
assert.strictEqual(probe.yawSameSign(Math.PI / 2, 0, [1, 0, 0]), false); // mirror
assert.strictEqual(probe.yawSameSign(0, 0, null), null);
assert.strictEqual(probe.yawSameSign(NaN, 0, [0, 0, -1]), null);

// stereo side: +1 = bird on listener's left, -1 = right, 0 = ahead
assert.strictEqual(probe.birdSide([0, 0, -1], [-1, 0, -1]), 1);
assert.strictEqual(probe.birdSide([0, 0, -1], [1, 0, -1]), -1);
assert.strictEqual(probe.birdSide([-1, 0, 0], [0, 0, 1]), 1); // facing west, south=left
assert.strictEqual(probe.birdSide([0, 0, -1], [0, 0, -5]), 0);
assert.strictEqual(probe.birdSide([], []), null); // invalid = unknown not ahead
assert.strictEqual(probe.birdSide([0, 0, -1], [NaN, 0, 0]), null);
assert.strictEqual(probe.birdSide([0, 0, 0], [1, 0, 0]), null); // degenerate
assert.strictEqual(probe.birdSide([0, 0, -1], [0, 0, 5]), 0); // dead behind
// non-zero pitch anchor
assert.ok(probe.yawDot(0, Math.PI / 6, [0, 0.5, -Math.cos(Math.PI / 6)]) > 0.999);

// collector with fake rAF clock: short run cannot pass 720p30
let now = 0, cb = null;
const env = { performance: { now: () => now },
  requestAnimationFrame: f => { cb = f; return 1; },
  cancelAnimationFrame: () => { cb = null; } };
let frames = 0; env.__tidal = { get_presented_frames: () => frames };
const col = probe.createCollector(env);
assert.strictEqual(col.start(), true);
for (let i = 0; i < 10; i++) { now += 16; frames++; const f = cb; cb = null; f(now); }
const ev = col.stop({ width: 1280, height: 720, renderer: 'ANGLE (Test GPU)' });
assert.strictEqual(ev.stats.n, 9);
assert.strictEqual(ev.pass720p30, false); // duration <60s
// sparse 60s cannot fake pass; missing renderer/resolution = unknown
let now2 = 0, cb2 = null;
const env2 = { performance: { now: () => now2 },
  requestAnimationFrame: f => { cb2 = f; return 1; }, cancelAnimationFrame: () => {} };
env2.__tidal = { get_presented_frames: () => frames };
const col2 = probe.createCollector(env2); col2.start(); // t0=0 must still count
for (let i = 0; i < 10; i++) { now2 += 6000; frames++; const f = cb2; cb2 = null; f(now2); }
const ev2 = col2.stop({ width: 1280, height: 720, renderer: 'ANGLE (Test GPU)' });
assert.strictEqual(ev2.durationS, 60);
assert.strictEqual(ev2.pass720p30, false); // sparse frames
const col3 = probe.createCollector(env2); col3.start();
const ev3 = col3.stop(); assert.strictEqual(ev3.gates.resOk, null); assert.strictEqual(ev3.pass720p30, false); // known duration fail
assert.strictEqual(probe.createCollector(env2).stop().pass720p30, null); // never started = unknown
// dense 60s but missing metadata -> unknown, never pass; blank renderer unknown
let now3 = 0, cb3 = null;
const env3 = { performance: { now: () => now3 },
  requestAnimationFrame: f => { cb3 = f; return 1; }, cancelAnimationFrame: () => {} };
env3.__tidal = { get_presented_frames: () => frames };
const col4 = probe.createCollector(env3); col4.start();
for (let i = 0; i < 2000; i++) { now3 += 30; frames++; const f = cb3; cb3 = null; f(now3); }
assert.strictEqual(col4.stop({}).pass720p30, null);
const col5 = probe.createCollector(env3); now3 = 0; col5.start();
for (let i = 0; i < 2000; i++) { now3 += 30; frames++; const f = cb3; cb3 = null; f(now3); }
assert.strictEqual(col5.stop({ width: 1280, height: NaN, renderer: '  ' }).pass720p30, null);
function capture(getCount) {
  let clock = 0, tick, i = 0;
  const c = probe.createCollector({ performance: { now: () => clock },
    __tidal: { get_presented_frames: () => getCount(i) },
    requestAnimationFrame: f => (tick = f, 1) });
  c.start(); for (i = 1; i <= 3750; i++) { clock += 16; tick(clock); }
  i--; return c.stop({ width: 1280, height: 720, renderer: 'Test GPU' });
}
assert.strictEqual(capture(i => i).pass720p30, true);
assert.strictEqual(capture(() => 0).pass720p30, false); // 60s of rAF but zero submits
assert.strictEqual(capture(() => undefined).pass720p30, null);
assert.strictEqual(capture(i => i*2).pass720p30, null); // missing individual timings
assert.strictEqual(capture(i => i % 200).pass720p30, null); // engine reset
assert.strictEqual(col.screenshot(null), null); // unsupported = unknown
assert.strictEqual(col.record(null, 1), null);

// bridge v2 vs new integrate head contract: unlock 'running' (already in
// index audioToggle), setEnvironment must never be called (index syncAudio
// fixed forest .6/grass .8/stream 8/lake 120 must be replaced, not kept)
const calls = [];
global.TidalAudio = {
  unlock: async () => 'running',
  showPanel: () => {},
  setListener: (p, f) => calls.push(['listener', f]),
  setBeds: b => calls.push(['beds', b]),
  setEnvironment: () => { throw new Error('fixed-param path must be removed'); },
  emit: () => calls.push(['emit']),
};
delete require.cache[require.resolve(path.join(__dirname, '..', 'experience', 'web', 'audio-bridge.js'))];
const bridge = require(path.join(__dirname, '..', 'experience', 'web', 'audio-bridge.js'));
(async () => {
  assert.strictEqual(await bridge.unlock(), true);
  bridge.sync({ x: 0, y: 0, z: 0, yaw: Math.PI / 2, pitch: 0 },
              { motion_playing: false }, { env: {}, sun: null }, 1000);
  const fwd = calls.find(c => c[0] === 'listener')[1];
  assert.strictEqual(probe.yawSameSign(Math.PI / 2, 0, fwd), true);
  // wing phase wrap without bird position -> no spatial emit
  bridge.sync({ x: 0, y: 0, z: 0, yaw: 0, pitch: 0 },
              { motion_playing: true, motion_phase: 0.9 }, { env: {}, sun: null }, 2000);
  bridge.sync({ x: 0, y: 0, z: 0, yaw: 0, pitch: 0 },
              { motion_playing: true, motion_phase: 0.1 }, { env: {}, sun: null }, 3000);
  assert.ok(!calls.some(c => c[0] === 'emit'));
  const beds = calls.find(c => c[0] === 'beds')[1];
  assert.strictEqual(beds.wind_forest, 0); // unknown, not fixed .6-derived
  console.log('third-cut JS tests: ALL PASS');
})().catch(e => { console.error(e); process.exit(1); });
