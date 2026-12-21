// Seventh-cut assertions: B3 extract runbook, C3 orbit contract,
// D3 verified recording candidate, S1-S6 chapter table. No browser,
// no repo code, no V1-complete claim.
'use strict';
const assert = require('assert');
const path = require('path');
const web = p => require(path.join(__dirname, '..', 'experience', 'web', p));
const extract = web('tile-extract-runbook.js');
const orbit = web('orbit-contract.js');
const chapters = web('chapter-table.js');
const recCat = web('recording-catalog.js');

// B3: bbox fail-closed, command numeric-only, sha parse, probe strict
assert.strictEqual(extract.routeBbox([], 1), null);
assert.strictEqual(extract.routeBbox(null, 1), null);
assert.strictEqual(extract.routeBbox([[999, 0]], 1), null);
assert.strictEqual(extract.routeBbox([[0, 0], [1, 1]], 99), null);
assert.strictEqual(extract.routeBbox([[-170, 0], [170, 1]], 0), null);
assert.deepStrictEqual(extract.routeBbox([[10, 50], [20, 55]], 1),
  [9, 49, 21, 56]);
const cmd = extract.extractCommand([9, 49, 21, 56], {});
assert.ok(cmd.startsWith('versatiles convert --bbox=9,49,21,56'));
assert.ok(cmd.includes('download.versatiles.org/landcover-vector'));
assert.ok(!/[;|&$`"]/.test(cmd));
assert.ok(extract.extractCommand([-9, 49, 21, 56], {}).includes('--bbox=-9,49,21,56'));
assert.strictEqual(extract.extractCommand([21, 49, 9, 56], {}), null);
assert.strictEqual(extract.extractCommand([9, 49, 21, 56],
  { maxZoom: 14 }), null, 'landcover z>10 rejected');
assert.strictEqual(extract.extractCommand('9,49;rm', {}), null);
const sha = 'a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f90';
assert.strictEqual(extract.parseShaCompanion(
  sha + '  landcover-vector.versatiles\n', 'landcover-vector.versatiles'), sha);
assert.strictEqual(extract.parseShaCompanion(sha + '  other.versatiles',
  'landcover-vector.versatiles'), null);
assert.strictEqual(extract.parseShaCompanion('not-a-hash  x'), null);
assert.strictEqual(extract.parseShaCompanion(sha + '  landcover-vector.versatiles'), null, 'expectFile required');
assert.strictEqual(extract.RUNBOOK.verified, false);
assert.strictEqual(extract.RUNBOOK.endpoint, null);
const probe = { status: 200, bytes: 1234,
  contentType: 'application/vnd.mapbox-vector-tile',
  finalUrl: 'https://tiles.own-host.org/landcover/5/1/2',
  date: '2026-12-21' };
assert.strictEqual(extract.probeEvidenceOk(probe, 'tiles.own-host.org'), true);
assert.strictEqual(extract.probeEvidenceOk(
  { ...probe, contentType: 'text/html' }, 'tiles.own-host.org'), false,
  '200 challenge page rejected');
assert.strictEqual(extract.probeEvidenceOk(
  { ...probe, bytes: 0 }, 'tiles.own-host.org'), false);
assert.strictEqual(extract.probeEvidenceOk(probe, 'evil.org'), false);
assert.strictEqual(extract.probeEvidenceOk(probe), false, 'expectHost required');
assert.strictEqual(extract.probeEvidenceOk({ ...probe, contentType: 'application/json-evil' }, 'tiles.own-host.org'), false);
assert.strictEqual(extract.probeEvidenceOk({ ...probe, finalUrl: 'https://tiles.own-host.org:8443/x' }, 'tiles.own-host.org'), false);
assert.strictEqual(extract.probeEvidenceOk(
  { ...probe, date: '2999-01-01' }, 'tiles.own-host.org'), false);

// C3: Follow-only, clamp/wrap, drag vs click, reset, zero side effects
assert.strictEqual(orbit.normaliseOrbit(
  { yaw: 0, elevation: 0, zoom: 1 }, 'earth'), null);
const o = orbit.normaliseOrbit({ yaw: 3 * Math.PI, elevation: 9, zoom: 99 },
  'follow');
assert.ok(Math.abs(o.yaw - Math.PI) < 1e-9 || Math.abs(o.yaw + Math.PI) < 1e-9);
assert.strictEqual(o.elevation, orbit.LIMITS.elevationMax);
assert.strictEqual(o.zoom, orbit.LIMITS.zoomMax);
assert.strictEqual(o.yawSignVerified, false);
assert.strictEqual(orbit.normaliseOrbit(
  { yaw: NaN, elevation: 0, zoom: 1 }, 'follow'), null);
assert.strictEqual(orbit.classifyPointer(1, 1), 'click');
assert.strictEqual(orbit.classifyPointer(10, 0), 'drag');
assert.strictEqual(orbit.classifyPointer(NaN, 0), 'invalid');
assert.strictEqual(orbit.classifyPointer(0, 0, 20), 'drag', 'drag-out-and-back');
assert.strictEqual(orbit.classifyPointer(6, 0), 'drag');
assert.ok(orbit.normaliseOrbit({ yaw: -Math.PI / 2, elevation: -9, zoom: 0 }, 'follow').elevation === orbit.LIMITS.elevationMin);
let calls = [];
assert.strictEqual(orbit.applyOrbit({ yaw: 0, elevation: 0, zoom: 1 },
  'earth', (...a) => calls.push(a)), null);
assert.strictEqual(calls.length, 0, 'rejected orbit zero side effects');
orbit.resetOrbit('follow', (...a) => calls.push(a));
assert.deepStrictEqual(calls, [[0, 0, 1]]);

// D3: Commons XC96532 CC-BY-SA-3.0 verified+hashed, SA gate holds,
// ENTRIES still empty (goose_call gap until SA acknowledged)
const d3 = recCat.D3_VERIFIED_CANDIDATE;
assert.strictEqual(d3.license, 'CC-BY-SA-3.0');
assert.strictEqual(recCat.ENTRIES.length, 0);
const st = recCat.candidateState(d3);
assert.strictEqual(st.state, 'downloaded-hashed');
assert.strictEqual(st.registrable, false);
assert.ok(st.missing.some(m => /shareAlike/.test(m)));
const st2 = recCat.candidateState({ ...d3, shareAlikeAcknowledged: true });
assert.strictEqual(st2.state, 'registrable');
assert.strictEqual(recCat.candidateState(
  { ...d3, license: 'CC-BY-SA', shareAlikeAcknowledged: true }).state,
  'unverified', 'version-less license still rejected');

// S1-S6: 110s table, badges, not implemented, S1 disclaimer, S5 dark
assert.deepStrictEqual(chapters.validateChapters(chapters.CHAPTERS), []);
assert.strictEqual(chapters.chapterAt(0).id, 'S1');
assert.strictEqual(chapters.chapterAt(20).badge, 'illustrative');
assert.strictEqual(chapters.chapterAt(80).id, 'S5');
assert.strictEqual(chapters.chapterAt(80).fakeLight, false);
assert.strictEqual(chapters.chapterAt(109).id, 'RETURN');
assert.strictEqual(chapters.chapterAt(110), null);
assert.ok(chapters.CHAPTERS.every(c => c.implemented === false));
const bad = chapters.CHAPTERS.map(c => ({ ...c, deps: [...c.deps] }));
bad[4].fakeLight = true;
assert.ok(chapters.validateChapters(bad).length > 0);
console.log('seventh-cut.test.js OK');
