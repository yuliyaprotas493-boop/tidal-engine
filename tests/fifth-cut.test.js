// Fifth-cut assertions: B tile catalog, C earth-entry UI + science,
// D recording catalog, orbit controls gate (desktop 91beca4).
'use strict';
const assert = require('assert');
const path = require('path');
const web = p => require(path.join(__dirname, '..', 'experience', 'web', p));
const tileCfg = web('tile-source-config.js');
const tileCat = web('tile-source-catalog.js');
const entry = web('earth-entry.js');
const entryUi = web('earth-entry-ui.js');
const recReg = web('recording-registry.js');
const recCat = web('recording-catalog.js');

// --- B: only landcover verified; dem/imagery missing with reasons ---
{
  const reg = tileCfg.createRegistry();
  const st = tileCat.registerCatalog(reg);
  assert.strictEqual(st.length, 3);
  const byKind = Object.fromEntries(st.map(s => [s.kind, s]));
  assert.ok(st.every(s => s.ok), 'all catalog entries schema-valid: ' + JSON.stringify(st));
  assert.strictEqual(byKind.landcover.verified, false,
    'demo-host endpoint must not be verified');
  assert.ok(/demo host/.test(byKind.landcover.missingReason));
  assert.deepStrictEqual(
    tileCat.CATALOG.find(c => c.kind === 'landcover').licenses,
    ['ODbL-1.0', 'CC-BY-4.0']);
  assert.strictEqual(byKind.dem.verified, false);
  assert.ok(/mixed-provider/.test(byKind.dem.missingReason));
  assert.strictEqual(byKind.imagery.verified, false);
  assert.ok(/2017/.test(byKind.imagery.missingReason));
  // Finland-area tile (route start region) at z8: x/y from slippy formula
  const z = 8, lon = 30.23, lat = 62.32;
  const x = Math.floor((lon + 180) / 360 * 2 ** z);
  const y = Math.floor((1 - Math.asinh(Math.tan(lat * Math.PI / 180)) / Math.PI) / 2 * 2 ** z);
  const lc = tileCfg.resolveTile(reg, 'landcover', { z, x, y }, { lat, lon });
  assert.strictEqual(lc.status, 'missing', 'no demo-host url handed out');
  assert.strictEqual(lc.url, null);
  for (const kind of ['dem', 'imagery']) {
    const r = tileCfg.resolveTile(reg, kind, { z, x, y }, { lat, lon });
    assert.strictEqual(r.status, 'missing', kind);
    assert.strictEqual(r.url, null, kind + ' must not yield fetchable url');
  }
  // landcover beyond z10 -> missing (overzoom is render-side, not fetch)
  const r11 = tileCfg.resolveTile(reg, 'landcover',
    { z: 11, x: x * 2, y: y * 2 }, { lat, lon });
  assert.strictEqual(r11.status, 'missing');
  // route coverage fail-closed
  const lcCfg = tileCat.CATALOG.find(c => c.kind === 'landcover');
  assert.strictEqual(tileCat.routeCoverage(lcCfg,
    [{ lat: 62.32, lon: 30.23 }, { lat: 50, lon: 20 }]).status, 'missing',
    'unverified (demo host) route coverage fails closed');
  assert.strictEqual(tileCat.routeCoverage(lcCfg,
    [{ lat: null, lon: 20 }]).status, 'missing');
  assert.strictEqual(tileCat.routeCoverage(
    tileCat.CATALOG.find(c => c.kind === 'dem'),
    [{ lat: 62, lon: 30 }]).status, 'missing');
  // catalog frozen; unverified entries carry license:null, never guessed SPDX
  assert.ok(Object.isFrozen(tileCat.CATALOG));
  for (const c of tileCat.CATALOG.filter(c => !c.verified)) {
    assert.ok(c.missingReason && c.missingReason.length > 10, c.id);
  }
  // license unknown -> null (dem/imagery); license known -> real SPDX (landcover)
  assert.strictEqual(tileCat.CATALOG.find(c => c.kind === 'dem').license, null);
  assert.strictEqual(tileCat.CATALOG.find(c => c.kind === 'imagery').license, null);
  assert.strictEqual(tileCat.CATALOG.find(c => c.kind === 'landcover').license, 'ODbL-1.0');
  // verified source with license:null is rejected by schema
  const bad = tileCfg.createRegistry().register({
    id: 'bad', kind: 'dem', urlTemplate: 'https://tiles.openstreetmap.org/{z}/{x}/{y}.png',
    license: null, attribution: 'someone', minZoom: 0, maxZoom: 10,
    coverage: [-180, -85, 180, 85], verified: true });
  assert.strictEqual(bad.ok, false);
}

// --- C: earth-entry UI gating + orbit controls + science view ---
{
  const catalog = [
    { id: '3104', label: '3104 白额雁', v1Verified: true,
      provenance: 'registry:3104', scope: 'experience' },
    { id: 'other', label: '未验证案例', v1Verified: false,
      provenance: 'registry:other', scope: 'experience' },
    { id: 'research-only', label: '科研物种', v1Verified: true,
      provenance: 'registry:r', scope: 'research' },
  ];
  const e = entry.createEntry(catalog, {});
  let vm = entryUi.viewModel(e, catalog);
  assert.strictEqual(vm.stage, 'Globe');
  assert.strictEqual(vm.buttons.openSelect, true);
  assert.strictEqual(vm.buttons.startFollow, false);
  assert.strictEqual(vm.controls.wasd, true);
  assert.strictEqual(vm.controls.orbitDrag, false);
  assert.strictEqual(vm.subjects.length, 2, 'research scope isolated from entry');
  assert.strictEqual(e.apply('StartFollow').ok, false, 'illegal from Globe');
  assert.strictEqual(e.apply('OpenSelect').ok, true);
  vm = entryUi.viewModel(e, catalog);
  assert.strictEqual(vm.panels.subjectList, true);
  assert.strictEqual(e.apply('ChooseSubject', 'other').ok, true);
  assert.strictEqual(e.apply('StartFollow').ok, false, 'unverified chain banned');
  assert.strictEqual(e.apply('ChooseSubject', '3104').ok, true);
  vm = entryUi.viewModel(e, catalog);
  assert.strictEqual(vm.buttons.startFollow, true);
  assert.strictEqual(vm.subjects.find(s => s.id === '3104').firstCase, true);
  assert.strictEqual(e.apply('StartFollow').ok, true);
  vm = entryUi.viewModel(e, catalog);
  assert.strictEqual(vm.flightMode, true);
  assert.strictEqual(vm.controls.orbitDrag, true);
  assert.strictEqual(vm.controls.wheelZoom, true);
  assert.strictEqual(vm.controls.resetOrbit, true);
  assert.strictEqual(vm.controls.wasd, false);
  assert.strictEqual(vm.controls.freeLook, false);
  assert.strictEqual(vm.controls.spacePlayPause, true);
  assert.strictEqual(e.apply('Arrive').ok, true);
  vm = entryUi.viewModel(e, catalog);
  assert.strictEqual(vm.controls.orbitDrag, false);
  assert.strictEqual(vm.buttons.openScience, true);
  assert.strictEqual(e.apply('OpenScience').ok, true);
  vm = entryUi.viewModel(e, catalog);
  assert.strictEqual(vm.panels.science, true);
  assert.strictEqual(vm.controls.spacePlayPause, false);
  assert.strictEqual(e.apply('ReturnGlobe').ok, true);
  assert.strictEqual(e.subjectId(), '3104', 'subject retained');
  assert.strictEqual(entryUi.viewModel(null, catalog).ok, false);
  // duplicate id first wins; provenance-less subject never startable
  const dup = entryUi.viewModel(e, catalog.concat([
    { id: '3104', label: 'dup', v1Verified: false,
      provenance: 'registry:dup', scope: 'experience' },
    { id: 'noprov', label: 'x', v1Verified: true,
      provenance: 'unknown', scope: 'experience' }]));
  assert.strictEqual(dup.subjects.filter(x => x.id === '3104').length, 1);
  assert.strictEqual(dup.subjects.find(x => x.id === '3104').v1Verified, true,
    'external divergent catalog ignored, entry catalog is truth');
  assert.strictEqual(dup.subjects.find(x => x.id === 'noprov'), undefined);

  const sci = entryUi.scienceView({
    subjectId: '3104', speciesScope: 6,
    tracks: { value: 409, source: 'registry:tracks', confirmed: true },
    detections: { value: 283, source: 'registry:detections', confirmed: true },
    inCircle: { value: 5184, source: 'registry:in-circle', confirmed: true },
  });
  assert.strictEqual(sci.ok, true, JSON.stringify(sci));
  assert.strictEqual(sci.verdict, 'false-prosperity-unconfirmed');
  assert.strictEqual(sci.firstCase, true);
  const unk = entryUi.scienceView({
    subjectId: '3105', speciesScope: 6,
    tracks: { value: 10, source: 'registry', confirmed: true },
    detections: { value: null, source: null, confirmed: false },
    inCircle: { value: null, source: null, confirmed: false },
  });
  assert.strictEqual(unk.detections.display, 'unknown');
  assert.strictEqual(unk.firstCase, false);
  assert.strictEqual(entryUi.scienceView({
    subjectId: '3104', speciesScope: 9,
    tracks: { value: 1, source: 'r', confirmed: true },
    detections: { value: 1, source: 'r', confirmed: true },
    inCircle: { value: 1, source: 'r', confirmed: true },
  }).ok, false, 'experience scope rejected');
  assert.strictEqual(entryUi.scienceView({
    subjectId: '3104', speciesScope: 6,
    tracks: { value: 1, source: 'r', confirmed: false },
    detections: { value: null }, inCircle: { value: null },
  }).ok, false, 'unconfirmed value rejected');
  assert.strictEqual(entryUi.scienceView({
    subjectId: '3104', speciesScope: 6,
    tracks: { value: 1, source: '', confirmed: true },
    detections: { value: null }, inCircle: { value: null },
  }).ok, false, 'sourceless value rejected');
  assert.strictEqual(entryUi.scienceView({
    subjectId: 'none', speciesScope: 6,
    tracks: { value: null }, detections: { value: null },
    inCircle: { value: null } }).ok, false, 'placeholder subjectId rejected');
  assert.strictEqual(entryUi.scienceView({
    subjectId: '3104', speciesScope: 6,
    tracks: { value: 1, source: 'n/a', confirmed: true },
    detections: { value: null }, inCircle: { value: null },
  }).ok, false, 'exact-placeholder source rejected');
  assert.strictEqual(entryUi.scienceView({
    subjectId: '3104', speciesScope: 6,
    tracks: { source: 'r', confirmed: false },
    detections: { value: null }, inCircle: { value: null },
  }).ok, false, 'undefined value rejected');
  assert.strictEqual(entryUi.scienceView({
    subjectId: '3104', speciesScope: 6,
    tracks: { value: null, source: 'r', confirmed: true },
    detections: { value: null }, inCircle: { value: null },
  }).ok, false, 'null+confirmed rejected');
}

// --- D: recording catalog honest gaps, nothing playable as real ---
{
  const reg = recCat.registerInto(recReg);
  assert.deepStrictEqual(reg.rejected(), []);
  assert.strictEqual(reg.slotStatus('goose_call'), 'gap',
    'CC0 secondary listing only: not registered');
  assert.strictEqual(reg.getPlayable('goose_call'), null);
  assert.strictEqual(reg.getPlayable('goose_call', { allowSynthetic: true }), null);
  assert.strictEqual(recCat.ENTRIES.length, 0);
  assert.ok(Object.isFrozen(recCat.ENTRIES));
  assert.ok(Object.isFrozen(recCat.NOT_REGISTERED));
  for (const slot of recReg.REQUIRED_SLOTS) {
    assert.strictEqual(reg.slotStatus(slot), 'gap', slot);
    assert.strictEqual(reg.getPlayable(slot, { allowSynthetic: true }), null, slot);
  }
  assert.strictEqual(reg.gaps().length, 7, 'all 7 slots still gaps until verified');
  assert.ok(recCat.ENTRIES.every(e => e.verified === false));
  assert.ok(recCat.NOT_REGISTERED.length >= 7);
  assert.ok(recCat.NOT_REGISTERED.every(n => n.reason && n.reason.length > 10));
}
console.log('fifth-cut.test.js: all assertions passed');
