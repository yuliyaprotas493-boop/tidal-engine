// Sixth-cut assertions: B2 self-host/DEM attribution, C2 DOM wiring,
// D2 recording primary-check gate. Fake DOM only; no browser claimed.
'use strict';
const assert = require('assert');
const path = require('path');
const web = p => require(path.join(__dirname, '..', 'experience', 'web', p));
const selfhost = web('tile-selfhost.js');
const entry = web('earth-entry.js');
const entryUi = web('earth-entry-ui.js');
const entryDom = web('earth-entry-dom.js');
const recCat = web('recording-catalog.js');
const recReg = web('recording-registry.js');

// --- B2: self-host plan fail-closed, DEM credits ---
{
  const p = selfhost.LANDCOVER_SELFHOST;
  assert.strictEqual(p.selfHostedUrlTemplate, null, 'no endpoint until self-hosted');
  assert.deepStrictEqual([...p.licenses], ['ODbL-1.0', 'CC-BY-4.0']);
  assert.ok(/download\.versatiles\.org/.test(p.downloadUrl));
  assert.ok(!/tiles\.versatiles\.org/.test(p.downloadUrl));
  assert.strictEqual(selfhost.flipReadiness({}).ready, false);
  const goodSha = '171514eabfc8c3f8d2ede6bdc721480a0d902434409a09df5ac366455be1a41c';
  const base = { containerSha256: goodSha, companionSha256: goodSha,
    tilesJsonProbe: '2026-12-21 tiles.json HTTP 200', sampleTilesProbe: '2026-12-21 z0 z5 z10 HTTP 200',
    dualAttributionShown: true };
  assert.strictEqual(selfhost.flipReadiness({ ...base,
    selfHostedUrlTemplate: 'https://TILES.VERSATILES.ORG/tiles/landcover-vector/{z}/{x}/{y}',
  }).ready, false, 'demo host case-insensitive can never flip verified');
  assert.strictEqual(selfhost.flipReadiness({ ...base,
    containerSha256: 'a'.repeat(64), companionSha256: 'a'.repeat(64),
    selfHostedUrlTemplate: 'https://tiles.own-host.org/landcover/{z}/{x}/{y}',
  }).ready, false, 'placeholder sha rejected');
  assert.strictEqual(selfhost.flipReadiness({ ...base,
    selfHostedUrlTemplate: 'https://tiles.own-host.org/landcover/{z}',
  }).ready, false, 'missing {x}/{y} rejected');
  assert.strictEqual(selfhost.flipReadiness({ ...base,
    selfHostedUrlTemplate: 'https://tiles.example.org/landcover/{z}/{x}/{y}',
  }).ready, false, 'reserved example host rejected');
  assert.strictEqual(selfhost.flipReadiness({ ...base,
    selfHostedUrlTemplate: 'https://tiles.own-host.org/landcover/{z}/{x}/{y}',
  }).ready, true);
  const full = selfhost.demCreditsFor(null);
  assert.strictEqual(full.status, 'full-list');
  assert.strictEqual(full.credits.length, selfhost.DEM_ATTRIBUTIONS.length);
  assert.strictEqual(selfhost.demCreditsFor(['Europe (EU-DEM)', 'Narnia']).status, 'full-list',
    'unknown region fails closed to full list');
  const sub = selfhost.demCreditsFor(['Europe (EU-DEM)', 'Europe (EU-DEM)']);
  assert.strictEqual(sub.status, 'subset');
  assert.strictEqual(sub.credits.length, 4, 'EU-DEM + always-blended ETOPO1/SRTM/ArcticDEM');
  assert.ok(sub.credits.some(c => /ETOPO1/.test(c.credit)));
  assert.ok(sub.credits.some(c => /SRTM/.test(c.credit)));
  assert.ok(/Copernicus/.test(sub.credits[0].credit));
  for (const e of selfhost.DEM_ATTRIBUTIONS) {
    assert.ok(e.credit.length > 10 && e.terms, e.region);
    if (e.spdx) assert.ok(/^(CC-BY|ODbL)/.test(e.spdx), e.region + ' ' + e.spdx);
  }
}

// --- C2: DOM spec + fake-DOM render across stages ---
function fakeDoc() {
  function make(tag) {
    return { tag, children: [], dataset: {}, disabled: false, className: '',
      textContent: '', listeners: {}, ownerDocument: null,
      get firstChild() { return this.children[0] || null; },
      appendChild(c) { c.ownerDocument = this.ownerDocument; this.children.push(c); return c; },
      removeChild(c) { this.children = this.children.filter(x => x !== c); return c; },
      addEventListener(ev, fn) { (this.listeners[ev] = this.listeners[ev] || []).push(fn); },
      click() { (this.listeners.click || []).forEach(f => f()); },
      find(pred, out = []) { if (pred(this)) out.push(this);
        this.children.forEach(c => c.find(pred, out)); return out; } };
  }
  const doc = { createElement: t => { const n = make(t); n.ownerDocument = doc; return n; } };
  const root = make('div'); root.ownerDocument = doc;
  return root;
}
{
  const catalog = [
    { id: '3104', label: '3104 白额雁', v1Verified: true,
      provenance: 'registry:3104', scope: 'experience' },
    { id: 'other', label: '未验证案例', v1Verified: false,
      provenance: 'registry:other', scope: 'experience' },
    { id: 'sci1', label: '科研物种', v1Verified: true,
      provenance: 'registry:sci1', scope: 'science' },
  ];
  const e = entry.createEntry(catalog, {});
  const root = fakeDoc();
  const events = [];
  const handlers = { onEvent: (ev, arg) => { events.push(ev); return e.apply(ev, arg); },
                     onResetOrbit: () => events.push('resetOrbit') };
  const renderNow = science => entryDom.render(root,
    entryUi.viewModel(e), science, handlers);
  let spec = renderNow(null);
  assert.strictEqual(spec.stage, 'Globe');
  assert.deepStrictEqual(spec.panels, ['globe']);
  assert.strictEqual(spec.buttons.find(b => b.id === 'openSelect').enabled, true);
  assert.strictEqual(spec.buttons.find(b => b.id === 'resetOrbit').enabled, false);
  assert.ok(!spec.subjects.some(s => s.id === 'sci1'), 'science-6 never in experience list');
  // click OpenSelect via DOM
  root.find(n => n.dataset && n.dataset.action === 'openSelect')[0].click();
  assert.strictEqual(e.stage(), 'Select');
  spec = renderNow(null);
  assert.ok(spec.panels.includes('subjectList'));
  const subjBtns = root.find(n => n.dataset && n.dataset.subjectId);
  assert.strictEqual(subjBtns.length, 2);
  subjBtns.find(b => b.dataset.subjectId === '3104').click();
  assert.strictEqual(e.subjectId(), '3104');
  spec = renderNow(null);
  assert.strictEqual(spec.buttons.find(b => b.id === 'startFollow').enabled, true);
  assert.strictEqual(spec.subjects.find(s => s.id === 'other').startable, false);
  root.find(n => n.dataset && n.dataset.action === 'startFollow')[0].click();
  assert.strictEqual(e.stage(), 'Follow');
  spec = renderNow(null);
  assert.deepStrictEqual(spec.panels, ['followHud']);
  assert.strictEqual(spec.buttons.find(b => b.id === 'resetOrbit').enabled, true);
  root.find(n => n.dataset && n.dataset.action === 'resetOrbit')[0].click();
  assert.strictEqual(e.stage(), 'Follow', 'resetOrbit does not change stage');
  assert.ok(events.includes('resetOrbit'));
  e.apply('Arrive'); spec = renderNow(null);
  assert.ok(spec.panels.includes('arrived'));
  e.apply('OpenScience');
  const science = entryUi.scienceView({ subjectId: '3104', speciesScope: 6,
    tracks: { value: 409, source: 'registry', confirmed: true },
    detections: { value: null, source: null, confirmed: false },
    inCircle: { value: null, source: null, confirmed: false } });
  spec = renderNow(science);
  assert.strictEqual(spec.science.speciesScope, 6);
  assert.strictEqual(spec.science.rows[0].display, '409');
  assert.strictEqual(spec.science.rows[1].display, 'unknown');
  assert.ok(/未确认/.test(spec.science.verdictLabel));
  spec = renderNow(null);
  assert.strictEqual(spec.scienceMissing, true);
  // re-render idempotent: exactly one wrap child
  renderNow(null); renderNow(null);
  assert.strictEqual(root.children.length, 1);
  root.find(n => n.dataset && n.dataset.action === 'returnGlobe')[0].click();
  assert.strictEqual(e.stage(), 'Globe');
  assert.strictEqual(e.subjectId(), '3104', 'subject retained on return');
}

// --- D2: primary-check gate, 7 slots gap ---
{
  assert.strictEqual(recCat.ENTRIES.length, 0);
  assert.strictEqual(recCat.PRIMARY_CHECKS.length, 4);
  assert.ok(recCat.PRIMARY_CHECKS.every(c => c.state === 'unverified'));
  assert.strictEqual(recCat.candidateState({}).registrable, false);
  assert.strictEqual(recCat.candidateState({
    primaryPageChecked: false, license: 'CC0-1.0',
    attribution: 'x', sha256: 'b'.repeat(64) }).registrable, false,
    'secondary CC0 claim never registers');
  assert.strictEqual(recCat.candidateState({
    primaryPageChecked: true, license: 'CC-BY-SA',
    attribution: 'x', sha256: 'b'.repeat(64) }).registrable, false,
    'version-less CC-BY-SA rejected');
  const goodSha2 = '96040b5055f9cb69f1a7d7a23cd035e2eba96694463bcd3c2a86b0810b58ea1b';
  assert.strictEqual(recCat.candidateState({
    primaryPageChecked: true, license: 'CC-BY-SA',
    attribution: 'x', sha256: goodSha2 }).state, 'unverified',
    'version-less license never license-verified');
  assert.strictEqual(recCat.candidateState({
    primaryPageChecked: true, checkedAt: '2026-12-21',
    primarySnapshotRef: 'archive:XC1089033-20261221', license: 'CC-BY-SA-4.0',
    attribution: 'Robert Petersen / xeno-canto', recordedAt: '2025-01-01',
    sha256: 'b'.repeat(64) }).registrable, false, 'placeholder sha rejected');
  const okState = recCat.candidateState({
    primaryPageChecked: true, checkedAt: '2026-12-21',
    primarySnapshotRef: 'archive:XC1089033-20261221', license: 'CC-BY-NC-SA-4.0',
    attribution: 'Robert Petersen / xeno-canto', recordedAt: '2025-01-01',
    sha256: goodSha2, nonCommercialUseAcknowledged: true,
    shareAlikeAcknowledged: true });
  assert.strictEqual(okState.registrable, true);
  assert.strictEqual(okState.nonCommercial, true);
  assert.strictEqual(okState.shareAlike, true);
  const reg = recCat.registerInto(recReg);
  assert.strictEqual(reg.gaps().length, 7, 'all 7 slots explicit gap');
  for (const slot of recReg.REQUIRED_SLOTS)
    assert.strictEqual(reg.getPlayable(slot), null, slot);
}
// --- review fixes: disabled click zero callbacks, wrong science scope ---
{
  const e2 = entry.createEntry([{ id: '3104', label: '3104', v1Verified: true,
    provenance: 'registry:3104', scope: 'experience' }], {});
  const root2 = fakeDoc(); let calls = 0;
  const h2 = { onEvent: () => { calls++; }, onResetOrbit: () => { calls++; } };
  entryDom.render(root2, entryUi.viewModel(e2), null, h2);
  root2.find(n => n.dataset && n.dataset.action === 'resetOrbit')[0].click();
  root2.find(n => n.dataset && n.dataset.action === 'startFollow')[0].click();
  assert.strictEqual(calls, 0, 'disabled buttons: zero callbacks');
  e2.apply('OpenSelect'); e2.apply('ChooseSubject', '3104');
  e2.apply('StartFollow'); e2.apply('Arrive'); e2.apply('OpenScience');
  const wrong = entryDom.domSpec(entryUi.viewModel(e2),
    { ok: true, speciesScope: 9, subjectId: '3104',
      tracks: { display: '1' }, detections: { display: '1' },
      inCircle: { display: '1' }, verdictLabel: 'x' });
  assert.strictEqual(wrong.science, null);
  assert.strictEqual(wrong.scienceMissing, true);
}
// --- review round2: url bypasses, placeholder patterns, fake dates ---
{
  const sha = '171514eabfc8c3f8d2ede6bdc721480a0d902434409a09df5ac366455be1a41c';
  const base2 = { containerSha256: sha, companionSha256: sha,
    tilesJsonProbe: '2026-12-21 HTTP 200',
    sampleTilesProbe: '2026-12-21 z0 z5 z10 HTTP 200',
    dualAttributionShown: true };
  for (const bad of [
    'https://tiles.versatiles.org./landcover/{z}/{x}/{y}',
    'https://a.b@versatiles.org/landcover/{z}/{x}/{y}',
    'https://127.0.0.1/landcover/{z}/{x}/{y}',
    'https://tiles.own-host.org:8443/landcover/{z}/{x}/{y}'])
    assert.strictEqual(selfhost.flipReadiness({ ...base2,
      selfHostedUrlTemplate: bad }).ready, false, bad);
  assert.strictEqual(selfhost.flipReadiness({ ...base2,
    containerSha256: '01'.repeat(32), companionSha256: '01'.repeat(32),
    selfHostedUrlTemplate: 'https://tiles.own-host.org/l/{z}/{x}/{y}',
  }).ready, false, '01x32 placeholder sha');
  assert.strictEqual(selfhost.flipReadiness({ ...base2,
    tilesJsonProbe: 'x',
    selfHostedUrlTemplate: 'https://tiles.own-host.org/l/{z}/{x}/{y}',
  }).ready, false, 'probe without date/200');
  assert.strictEqual(recCat.candidateState({
    primaryPageChecked: true, checkedAt: '9999-99-99',
    primarySnapshotRef: 'archive:xc-20261221', license: 'CC-BY-SA-4.0', attribution: 'x',
    recordedAt: '2025-01-01', sha256: sha }).state, 'unverified');
  assert.strictEqual(recCat.candidateState({
    primaryPageChecked: true, checkedAt: '2026-12-21',
    license: 'CC-BY-SA-4.0', attribution: 'x',
    recordedAt: '2025-01-01', sha256: sha }).state, 'unverified',
    'no snapshot: cannot advance');
  assert.strictEqual(recCat.candidateState({
    primaryPageChecked: true, checkedAt: '2026-12-21',
    primarySnapshotRef: 'a', license: 'CC-BY-SA-4.0', attribution: 'x',
    recordedAt: '2025-01-01',
    sha256: '0123456789abcdef'.repeat(4) }).registrable, false);
}
console.log('sixth-cut.test.js OK');
