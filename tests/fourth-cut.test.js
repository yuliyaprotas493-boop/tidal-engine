// Fourth-cut tests: B tile-source-config, C earth-entry, D recording-registry.
// Run: node patch/tests/fourth-cut.test.js
'use strict';
const assert = require('assert');
const B = require('../experience/web/tile-source-config.js');
const C = require('../experience/web/earth-entry.js');
const D = require('../experience/web/recording-registry.js');

// --- B: no invented source, explicit degradation ---
{
  const reg = B.createRegistry();
  let r = B.resolveTile(reg, 'dem', { z: 10, x: 1, y: 1 }, { lat: 60, lon: 25 });
  assert.strictEqual(r.status, 'missing'); assert.strictEqual(r.url, null);
  // invalid configs rejected: http, missing placeholders, no license, creds
  assert.ok(B.validateSource({ id: 'x', kind: 'dem', urlTemplate: 'http://h/{z}/{x}/{y}',
    license: 'L', attribution: 'A', minZoom: 0, maxZoom: 10, verified: false }).length);
  assert.ok(B.validateSource({ id: 'x', kind: 'dem', urlTemplate: 'https://h/{z}/{x}',
    license: 'L', attribution: 'A', minZoom: 0, maxZoom: 10, verified: false }).length);
  assert.ok(B.validateSource({ id: 'x', kind: 'dem', urlTemplate: 'https://h/{z}/{x}/{y}',
    attribution: 'A', minZoom: 0, maxZoom: 10, verified: false }).length);
  assert.ok(B.validateSource({ id: 'x', kind: 'dem', urlTemplate: 'https://u:p@h/{z}/{x}/{y}',
    license: 'L', attribution: 'A', minZoom: 0, maxZoom: 10, verified: false }).length);
  const dem = { id: 'dem-example', kind: 'dem', urlTemplate: 'https://tiles.fixture-host.org/{z}/{x}/{y}.png',
    license: 'CC-BY-4.0', attribution: 'Test Fixture', minZoom: 5, maxZoom: 13,
    coverage: [10, 50, 40, 70], verified: true };
  assert.strictEqual(reg.register(dem).ok, true);
  // same kind cannot silently replace; landcover is a separate source
  assert.strictEqual(reg.register(dem).ok, false);
  assert.strictEqual(B.resolveTile(reg, 'landcover', { z: 10, x: 1, y: 1 }).status, 'missing');
  r = B.resolveTile(reg, 'dem', { z: 10, x: 582, y: 297 }, { lat: 61, lon: 25 });
  assert.strictEqual(r.status, 'ok'); assert.strictEqual(r.degraded, null);
  assert.ok(r.url.endsWith('/10/582/297.png'));
  // outside coverage / zoom: missing, no url, no Finland fallback
  r = B.resolveTile(reg, 'dem', { z: 10, x: 1, y: 1 }, { lat: 0, lon: 0 });
  assert.strictEqual(r.status, 'missing'); assert.strictEqual(r.url, null);
  assert.strictEqual(B.resolveTile(reg, 'dem', { z: 3, x: 1, y: 1 }, { lat: 61, lon: 25 }).status, 'missing');
  assert.strictEqual(B.resolveTile(reg, 'dem', { z: 10, x: 99999, y: 1 }, { lat: 61, lon: 25 }).status, 'missing');
  // unverified source is flagged, never presented as verified truth
  const reg2 = B.createRegistry();
  reg2.register({ ...dem, id: 'dem-unv', verified: false, coverage: null });
  // unverified source fails closed: no fetchable url (review fix)
  const unv = B.resolveTile(reg2, 'dem', { z: 10, x: 1, y: 1 }, { lat: 61, lon: 25 });
  assert.strictEqual(unv.status, 'missing'); assert.strictEqual(unv.url, null);
  // declared coverage without centre cannot be checked: missing, not ok
  assert.strictEqual(B.resolveTile(reg, 'dem', { z: 10, x: 582, y: 297 }).status, 'missing');
  assert.strictEqual(B.urlForFrom(reg, 'dem')({ z: 10, x: 582, y: 297 }), null);
  assert.ok(B.urlForFrom(reg, 'dem', () => ({ lat: 61, lon: 25 }))({ z: 10, x: 582, y: 297 }));
  assert.strictEqual(B.urlForFrom(reg, 'landcover')({ z: 10, x: 1, y: 1 }), null);
  // placeholder license / null coverage entries rejected
  assert.ok(B.validateSource({ ...dem, license: 'TBD' }).length);
  assert.ok(B.validateSource({ ...dem, coverage: [null, 50, 40, 70] }).length);
  assert.ok(B.validateSource({ ...dem, license: 'pending' }).length);
  // verified but no declared coverage: fail closed, no url
  const reg3 = B.createRegistry();
  reg3.register({ ...dem, id: 'dem-nocov', coverage: null });
  assert.strictEqual(B.resolveTile(reg3, 'dem', { z: 10, x: 1, y: 1 }, { lat: 61, lon: 25 }).status, 'missing');
  assert.strictEqual(B.resolveTile(reg, 'dem', { z: 10, x: 582, y: 297 }, { lat: 999, lon: 25 }).status, 'missing');
  // far tile + in-coverage centre: tile bbox does not intersect coverage
  assert.strictEqual(B.resolveTile(reg, 'dem', { z: 10, x: 1, y: 1 }, { lat: 61, lon: 25 }).status, 'missing');
  assert.ok(B.validateSource({ ...dem, kind: 'toString' }).length);
  assert.ok(B.validateSource({ ...dem, license: '待定' }).length);
  assert.ok(B.validateSource({ ...dem, urlTemplate: 'https://tiles.fixture-host.org/{z}/{x}/{y}?api_key=abc' }).length);
  assert.ok(B.validateSource({ ...dem, urlTemplate: 'https:///{z}/{x}/{y}' }).length);
  assert.ok(B.validateSource({ ...dem, urlTemplate: 'https://tiles.fixture-host.org/{z}/{x}/{y}?API_KEY=abc' }).length);
  assert.ok(B.validateSource({ ...dem, urlTemplate: 'https://localhost/{z}/{x}/{y}' }).length);
  assert.ok(B.validateSource({ ...dem, license: 'Some Custom Terms' }).length);
  assert.ok(B.validateSource({ ...dem, license: 'CC-BY-fake' }).length);
  assert.ok(B.validateSource({ ...dem, attribution: 'TBD later' }).length);
  assert.ok(B.validateSource({ ...dem, urlTemplate: 'https://203.0.113.9/{z}/{x}/{y}' }).length);
  assert.ok(B.validateSource({ ...dem, urlTemplate: 'https://{s}.tiles.fixture-host.org/{z}/{x}/{y}' }).length);
}
// --- C: earth entry chain + desktop gate ---
{
  let releases = 0;
  const e = C.createEntry([
    { id: '3104', label: '白额雁 3104', v1Verified: true, provenance: 'catalog:first-case', scope: 'experience' },
    { id: 'other', label: '未验证个体', v1Verified: 'false', provenance: 'catalog:awaiting-check', scope: 'experience' },
    { id: 'noprov', label: '无出处', v1Verified: true, provenance: '  ', scope: 'experience' },
    { id: 'research1', label: '科研六物种', v1Verified: true, provenance: 'research', scope: 'research' },
  ], { onReleaseDesktop: () => { releases++; } });
  assert.strictEqual(e.apply('StartFollow').ok, false); // Globe cannot follow
  assert.strictEqual(e.controls().wasd, true);
  assert.strictEqual(e.apply('OpenSelect').releaseDesktop, true);
  assert.strictEqual(e.apply('StartFollow').ok, false); // no subject yet
  assert.strictEqual(e.apply('ChooseSubject', 'ghost').ok, false);
  assert.strictEqual(e.apply('ChooseSubject', 'noprov').ok, false);
  assert.strictEqual(e.apply('ChooseSubject', 'research1').ok, false); // 6/9 scope isolation
  assert.strictEqual(e.apply('ChooseSubject', 'other').ok, true);
  assert.strictEqual(e.apply('StartFollow').ok, false); // unverified chain: no fake follow
  assert.strictEqual(e.stage(), 'Select'); // reject = zero side effects
  e.apply('ChooseSubject', '3104');
  assert.strictEqual(e.apply('StartFollow').ok, true);
  const ctl = e.controls();
  assert.strictEqual(ctl.wasd, false); assert.strictEqual(ctl.freeLook, false);
  assert.strictEqual(ctl.spacePlayPause, true); assert.strictEqual(ctl.flightMode, true);
  assert.strictEqual(e.apply('OpenScience').ok, false); // must arrive first
  e.apply('Arrive'); assert.strictEqual(e.controls().spacePlayPause, false);
  e.apply('OpenScience'); assert.strictEqual(e.controls().wasd, false);
  e.apply('ReturnGlobe');
  assert.strictEqual(e.subjectId(), '3104'); // retained, 3104 first not only
  assert.strictEqual(e.apply('ReturnGlobe').ok, false);
  assert.ok(releases >= 5); // every stage change fired release hook
  // duplicate catalog id cannot overwrite v1Verified; non-string arg rejected
  const e2 = C.createEntry([
    { id: '3104', v1Verified: false, provenance: 'a', scope: 'experience' },
    { id: '3104', v1Verified: true, provenance: 'b', scope: 'experience' },
  ]);
  e2.apply('OpenSelect'); e2.apply('ChooseSubject', '3104');
  assert.strictEqual(e2.apply('StartFollow').ok, false);
  assert.strictEqual(e2.apply('ChooseSubject', ['3104']).ok, false);
  assert.strictEqual(e2.syncFromEngine({ stage: 'Follow', subjectId: '3104' }).ok, false);
  assert.strictEqual(e2.syncFromEngine({ stage: 'Bogus' }).ok, false);
  assert.strictEqual(e2.syncFromEngine({ stage: 'Globe', subjectId: '3104' }).ok, true);
  const e3 = C.createEntry([
    { id: '3104', v1Verified: true, provenance: 'a', scope: 'experience' },
    { id: 'research1', v1Verified: true, provenance: 'r', scope: 'research' },
    { id: 'noprov', v1Verified: true, provenance: '', scope: 'experience' },
  ]);
  assert.strictEqual(e3.syncFromEngine({ stage: 'Follow', subjectId: 'research1' }).ok, false);
  assert.strictEqual(e3.syncFromEngine({ stage: 'Follow', subjectId: ['3104'] }).ok, false);
  assert.strictEqual(e3.syncFromEngine({ stage: 'Arrived', subjectId: 'noprov' }).ok, false);
  assert.strictEqual(e3.syncFromEngine({ stage: 'Science' }).ok, false);
  assert.strictEqual(e3.syncFromEngine({ stage: 'Follow', subjectId: '3104' }).ok, true);
  const back = e3.syncFromEngine({ stage: 'Globe', subjectId: null });
  assert.strictEqual(back.ok, true); assert.strictEqual(back.releaseDesktop, true);
  assert.strictEqual(e3.subjectId(), null);
}
// --- D: recording registry, gaps explicit, synthetic never real ---
{
  const empty = D.createRegistry([]);
  assert.strictEqual(empty.gaps().length, D.REQUIRED_SLOTS.length);
  assert.strictEqual(empty.slotStatus('wing_flap'), 'gap');
  const reg = D.createRegistry([
    { id: 'syn1', slot: 'wing_flap', kind: 'synthetic', synthesisNote: 'procedural', verified: true },
    { id: 'bad1', slot: 'goose_call', kind: 'field-recording', verified: true }, // no license/source
    { id: 'lib1', slot: 'forest_ambience', kind: 'library', license: 'CC0-1.0',
      source: 'test-library-fixture', attribution: 'Test Fixture', url: 'https://recordings.fixture-host.org/forest.mp3', verified: false },
    { id: 'fld1', slot: 'lake_ambience', kind: 'field-recording', license: 'CC-BY-4.0',
      source: 'field-trip-fixture', attribution: 'Test Fixture', recordedAt: '2026-01-01',
      recordedPlace: 'test lake fixture', url: 'https://recordings.fixture-host.org/lake.mp3', sha256: 'a'.repeat(64), verified: true },
    { id: 'syn2', slot: 'wind', kind: 'synthetic', synthesisNote: 'noise',
      isHistorical: true, verified: true }, // synthetic claiming historical: rejected
  ]);
  assert.strictEqual(reg.slotStatus('wing_flap'), 'synthetic-only');
  assert.ok(reg.label('wing_flap').includes('非历史录音'));
  assert.strictEqual(reg.slotStatus('goose_call'), 'gap'); // unlicensed entry rejected
  assert.strictEqual(reg.slotStatus('forest_ambience'), 'real-unverified');
  assert.strictEqual(reg.slotStatus('lake_ambience'), 'real-verified');
  assert.strictEqual(reg.slotStatus('wind'), 'gap');
  assert.strictEqual(reg.rejected().length, 2);
  assert.ok(reg.gaps().every(g => g.slot !== 'lake_ambience'));
  // playback gate: unverified/synthetic never leak as real
  assert.strictEqual(reg.getPlayable('forest_ambience'), null);
  assert.strictEqual(reg.getPlayable('wing_flap'), null);
  assert.strictEqual(reg.getPlayable('wing_flap', { allowSynthetic: true }).claim, 'synthetic-only');
  assert.strictEqual(reg.getPlayable('lake_ambience').claim, 'real-verified');
  const dup = D.createRegistry([
    { id: 'x', slot: 'wind', kind: 'synthetic', synthesisNote: 'n', verified: true },
    { id: 'x', slot: 'wind', kind: 'synthetic', synthesisNote: 'n', verified: true },
    { id: 'y', slot: 'stream', kind: 'library', license: 'TBD', source: 's',
      attribution: 'a', url: 'https://recordings.fixture-host.org/s.mp3', verified: false },
    { id: 'z', slot: 'stream', kind: 'library', license: 'CC0-1.0', source: 's',
      attribution: 'a', url: 'https://recordings.fixture-host.org/s.mp3', verified: true }, // verified without sha256: rejected
  ]);
  assert.strictEqual(dup.rejected().length, 3);
  // unverified synthetic not playable; mixed label aligns with playable claim
  const mix = D.createRegistry([
    { id: 'u1', slot: 'wind', kind: 'library', license: 'CC0-1.0', source: 's', attribution: 'a', url: 'https://recordings.fixture-host.org/w.mp3', verified: false },
    { id: 's1', slot: 'wind', kind: 'synthetic', synthesisNote: 'n', verified: false },
    { id: 's2', slot: 'stream', kind: 'synthetic', synthesisNote: 'n', verified: true },
    { id: 'u2', slot: 'stream', kind: 'library', license: 'pending', source: 's', attribution: 'a', url: 'https://recordings.fixture-host.org/s.mp3', verified: false },
  ]);
  assert.strictEqual(mix.getPlayable('wind', { allowSynthetic: true }), null);
  assert.strictEqual(mix.getPlayable('stream', { allowSynthetic: true }).claim, 'synthetic-only');
  assert.ok(mix.label('stream').includes('合成声'));
  assert.strictEqual(mix.rejected().length, 1); // pending license rejected
  assert.strictEqual(mix.slotStatus('wind'), 'real-unverified');
  const ph = D.createRegistry([
    { id: 'p1', slot: 'wind', kind: 'library', license: 'CC0-1.0', source: 'TBD', attribution: 'a', url: 'https://recordings.fixture-host.org/w.mp3', verified: false },
  ]);
  assert.strictEqual(ph.rejected().length, 1);
  assert.strictEqual(D.createRegistry([]).slotStatus('toString'), 'gap');
  assert.strictEqual(D.createRegistry([
    { id: 'q1', slot: 'toString', kind: 'library', license: 'CC0-1.0', source: 's',
      attribution: 'a', sha256: 'b'.repeat(64), verified: true },
    { id: 'q2', slot: 'wind', kind: 'library', license: '版权保留', source: 's',
      attribution: 'a', verified: false },
  ]).rejected().length, 2);
}
console.log('fourth-cut.test.js: all assertions passed');
