'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const bridge = require('../experience/web/audio-bridge.js');
const soundscapeMod = require('../experience/web/spatial-soundscape.js');
const hud = require('../experience/web/immersion-hud.js');
const earthEntry = require('../experience/web/earth-entry.js');
const earthUi = require('../experience/web/earth-entry-ui.js');
const earthDom = require('../experience/web/earth-entry-dom.js');
const chapterTable = require('../experience/web/chapter-table.js');
const chapterPlayer = require('../experience/web/chapter-player.js');

// 1. Audio Bridge v3: zero fixed constants, 460-720m cloud deck, dive airspeed, 8 biomes, origin_epoch
test('audio-bridge: unknown inputs produce zero beds & record lastUnknown, never call setEnvironment', () => {
  bridge.reset();
  let envCalled = false;
  let lastBeds = null;
  let lastAcoustics = null;
  const prevAudio = globalThis.TidalAudio;
  globalThis.TidalAudio = {
    setListener() {},
    setBeds(b) { lastBeds = b; },
    setFlightAcoustics(a) { lastAcoustics = a; },
    setEnvironment() { envCalled = true; },
    emit() {},
  };
  try {
    bridge.sync(
      { x: 0, y: 80, z: 0, yaw: 0, pitch: 0 },
      null,
      { schema_version: 1, env: {} },
      1000,
      { flightTelemetry: {}, weather: null, activeBiome: null }
    );
    assert.equal(envCalled, false, 'must never call setEnvironment');
    assert.deepEqual(lastBeds, { ambience: 0, wind_forest: 0, wind_grass: 0, stream: 0, lake: 0, waves: 0, rain: 0, reverb_send: 0 });
    assert.ok(bridge.lastUnknown.length > 0, 'must report unknown env fields');
    assert.ok(lastAcoustics, 'must pass flight acoustics');
    assert.equal(lastAcoustics.cloud_density, 0, 'below 460m cloud deck must be 0');
  } finally {
    globalThis.TidalAudio = prevAudio;
  }
});

test('audio-bridge: 460-720m cloud deck envelope & gravity-assisted dive airspeed sweep', () => {
  const below = bridge.flightAcousticsFromTelemetry({ agl_m: 300, airspeed_mps: 12 }, { y: 400 }, null, null);
  const inside = bridge.flightAcousticsFromTelemetry({ agl_m: 510, airspeed_mps: 20 }, { y: 590 }, null, null);
  const above = bridge.flightAcousticsFromTelemetry({ agl_m: 820, airspeed_mps: 18 }, { y: 900 }, null, null);
  const dive = bridge.flightAcousticsFromTelemetry({ agl_m: 260, airspeed_mps: 88, in_thermal: false }, { y: 340, pitch: -0.5 }, null, null);

  assert.equal(below.cloud_density, 0);
  assert.ok(inside.cloud_density > 0.85, `expected high cloud_density at y=590m, got ${inside.cloud_density}`);
  assert.ok(inside.lowpass_hz < below.lowpass_hz, 'cloud deck must lower barometric lowpass cutoff');
  assert.equal(above.cloud_density, 0);
  assert.ok(dive.dive_whistle > 0.65, `expected strong dive_whistle at 88 m/s, got ${dive.dive_whistle}`);
  assert.ok(dive.airspeed_rush > below.airspeed_rush);
});

test('audio-bridge: 8-biome Afro-Palearctic latitude weights are continuous and normalized', () => {
  for (const lat of [15.2, 24.0, 31.03, 38.0, 46.5, 53.4, 62.32, 69.08]) {
    const w = bridge.biomeWeightsFromLatitude(lat);
    const sum = Object.values(w).reduce((a, b) => a + b, 0);
    assert.ok(Math.abs(sum - 1) < 1e-6, `weights at ${lat}°N must sum to 1, got ${sum}`);
  }
  const fin = bridge.biomeWeightsFromLatitude(62.32);
  assert.ok(fin.finland > 0.95);
  const sahel = bridge.biomeWeightsFromLatitude(15.2);
  assert.ok(sahel.sahel > 0.95);
  assert.equal(bridge.biomeWeightsFromLatitude(null), null);
});

test('audio-bridge: origin_epoch change resets velocity diff without spike', () => {
  bridge.reset();
  let capturedVel = null;
  const prevAudio = globalThis.TidalAudio;
  globalThis.TidalAudio = {
    setListener(_pos, _fwd, _up, vel) { capturedVel = vel; },
    setBeds() {},
    setFlightAcoustics() {},
    emit() {},
  };
  try {
    bridge.sync({ x: 0, y: 100, z: 0, yaw: 0, pitch: 0 }, null, { origin_epoch: 1 }, 1000);
    // Teleport 5000m in 100ms due to floating-origin re-anchor (origin_epoch increments to 2)
    bridge.sync({ x: 5000, y: 100, z: 0, yaw: 0, pitch: 0 }, null, { origin_epoch: 2 }, 1100);
    assert.equal(capturedVel, null, 'velocity must reset to null (unknown) on origin_epoch re-anchor without spike');
  } finally {
    globalThis.TidalAudio = prevAudio;
  }
});

// 2. Spatial Soundscape: synthetic label & graceful degradation when AudioContext is missing/blocked
test('spatial-soundscape: explicitly synthetic and degrades gracefully without AudioContext', async () => {
  const sc = soundscapeMod.createSoundscape({ AudioContextCtor: null });
  assert.equal(sc.synthetic, true);
  assert.match(sc.disclosureLabel, /合成声景/);
  const ok = await sc.unlock();
  assert.equal(ok, 'unavailable');
  // All runtime calls must be safe no-ops without throwing
  assert.doesNotThrow(() => {
    sc.setListener({ pos: [0, 100, 0], fwd: [0, 0, -1], up: [0, 1, 0], vel: [0, 0, 0] });
    sc.setBeds({ wind: 0.4, water: 0.2, reed: 0.1 });
    sc.setFlightAcoustics({ cloud_density: 0.8, dive_whistle: 0.5, biome_weights: { finland: 1 } });
    sc.emit('wing_flap', { pos: [1, 100, -2], gain: 0.3 });
    sc.setMuted(true);
    sc.pause();
    sc.resume();
  });
});

test('spatial-soundscape: blends all 8 biome acoustic profiles cleanly', () => {
  assert.equal(Object.keys(soundscapeMod.BIOME_PROFILES).length, 8);
  const blended = soundscapeMod.blendBiomeAcousticTarget({ alpine: 0.5, sahel: 0.5 });
  assert.ok(Number.isFinite(blended.windFreq) && blended.windFreq > 100);
  assert.ok(Number.isFinite(blended.waterGain) && blended.waterGain >= 0);
  const fallback = soundscapeMod.blendBiomeAcousticTarget({});
  assert.ok(Number.isFinite(fallback.windFreq));
});

// 3. Immersion HUD: rectangular minimap, compass convention, breathing whispers, Earth Archive 6 vs 9 isolation
test('immersion-hud: minimap is rectangular landscape (196x118) and renders both radar & 3104 replay modes', () => {
  assert.equal(hud.MINIMAP_RECT.shape, 'rectangle');
  assert.equal(hud.MINIMAP_RECT.width, 196);
  assert.equal(hud.MINIMAP_RECT.height, 118);
  assert.ok(hud.MINIMAP_RECT.width > hud.MINIMAP_RECT.height);

  let ops = 0;
  const mockCtx = {
    clearRect() { ops++; },
    beginPath() {},
    moveTo() {},
    lineTo() {},
    stroke() { ops++; },
    fill() { ops++; },
    arc() {},
    closePath() {},
    save() {},
    restore() {},
    setLineDash() {},
    fillText() { ops++; },
    fillRect() { ops++; },
    strokeRect() { ops++; },
  };
  const rRes = hud.drawRectMinimap(mockCtx, 196, 118, {
    player: [0, 0, 0],
    wetland: [12, -18],
    birds: [[5, -8, false], [8, -10, true]],
    raptor: [-14, -22, true],
    phase: 'alert',
  }, null);
  assert.equal(rRes.mode, 'radar');
  assert.ok(ops >= 6, 'radar mode must draw grid, entities, and player');

  ops = 0;
  const tRes = hud.drawRectMinimap(mockCtx, 196, 118, null, {
    active: true,
    points: [
      { time: new Date(Date.UTC(2014, 8, 30, 17, 0)), lat: 68.5, lon: 49.0 },
      { time: new Date(Date.UTC(2014, 8, 30, 17, 30)), lat: 67.2, lon: 47.5 },
      { time: new Date(Date.UTC(2014, 9, 1, 4, 0)), lat: 61.1, lon: 39.2 },
    ],
    current: { lat: 67.2, lon: 47.5 },
  });
  assert.equal(tRes.mode, 'replay');
  assert.ok(ops >= 5, 'replay mode must draw 3104 route & marker');

  // Offline / null data must never throw
  assert.doesNotThrow(() => hud.drawRectMinimap(mockCtx, 196, 118, null, null));
});

test('immersion-hud: compass heading follows yaw=0 North, +yaw West convention', () => {
  assert.equal(hud.headingDegFromYaw(0), 0);
  assert.equal(Math.round(hud.headingDegFromYaw(Math.PI / 2)), 270);
  assert.equal(Math.round(hud.headingDegFromYaw(-Math.PI / 2)), 90);
  const comp = hud.computeCompassMarks(0, 75);
  assert.equal(comp.headingDeg, 0);
  assert.ok(comp.marks.length >= 5);
  assert.ok(comp.marks.some(m => m.label === 'N' && m.major));
  for (const m of comp.marks) {
    assert.ok(m.xNorm >= -1 && m.xNorm <= 1);
    assert.ok(m.opacity >= 0 && m.opacity <= 1);
  }
});

test('immersion-hud: whisper director respects cooldown, priority, and pauses cleanly when hidden', () => {
  const dir = hud.createWhisperDirector({ cooldownMs: 10000, holdMs: 5000 });
  // Initial biome entry triggers whisper
  dir.update({ biomeSlug: 'finland', inCloud: false, airspeedMps: 4 }, 1000);
  const w1 = dir.update({ biomeSlug: 'alpine', inCloud: false, airspeedMps: 10 }, 20000);
  assert.ok(w1 && w1.text.length > 8);

  // Pause freeze: evaluating while paused freezes state
  dir.setPaused(true);
  assert.equal(dir.paused, true);
  const wp = dir.update({ biomeSlug: 'sahel', inCloud: true, diving: true }, 40000);
  assert.equal(wp ? wp.key : null, w1.key, 'paused director must freeze without switching whisper');
  dir.setPaused(false);
  assert.equal(dir.paused, false);

  // Entering cloud deck after cooldown triggers cloud whisper
  const wCloud = dir.update({ biomeSlug: 'alpine', worldY: 590, airspeed: 22 }, 55000);
  assert.ok(wCloud && /云|积云/.test((wCloud.kicker || '') + wCloud.text));
});

test('earth-archive integration: experience catalog and 6-species science arrival remain strictly isolated', () => {
  assert.ok(hud.EXPERIENCE_CATALOG.length >= 3);
  assert.equal(hud.SCIENCE_ARRIVAL_3104.speciesScope, 6);
  const entry = earthEntry.createEntry(hud.EXPERIENCE_CATALOG);
  entry.apply('OpenSelect');
  entry.apply('ChooseSubject', '3104');
  entry.apply('StartFollow');
  entry.apply('Arrive');
  entry.apply('OpenScience');
  const vm = earthUi.viewModel(entry, hud.EXPERIENCE_CATALOG);
  const sci = earthUi.scienceView(hud.SCIENCE_ARRIVAL_3104);
  const spec = earthDom.domSpec(vm, sci);
  assert.equal(spec.ok, true);
  assert.equal(spec.science.speciesScope, 6);
  assert.match(spec.science.verdictLabel, /虚假繁荣未确认/);
});

test('chapter-player integration: S1 disclaimer visible within 5s and fakeLight stays false', () => {
  const player = chapterPlayer.createPlayer(chapterTable);
  assert.ok(player);
  const s0 = player.play();
  assert.equal(s0.chapterId, 'S1');
  assert.equal(s0.disclaimerVisible, true);
  assert.equal(s0.fakeLight, false);
  const s5 = player.jumpTo('S5');
  assert.equal(s5.chapterId, 'S5');
  assert.equal(s5.fakeLight, false);
});

// 4. Static HTML Integrity & Anti-Regression Audit on experience/web/index.html
test('index.html: removes old V25 hardcoded audio, wires Track B modules, and preserves all required IDs', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'experience', 'web', 'index.html'), 'utf8');
  assert.equal(html.includes('createPinkNoise'), false, 'old V25 inline audio must be removed');
  assert.equal(html.includes('soarOn ? 0.42 : 0.18'), false, 'hardcoded wind gain must be removed');

  for (const script of [
    './spatial-soundscape.js',
    './audio-bridge.js',
    './immersion-hud.js',
    './earth-entry.js',
    './earth-entry-ui.js',
    './earth-entry-dom.js',
    './chapter-table.js',
    './chapter-player.js',
  ]) {
    assert.ok(html.includes(script), `index.html must load ${script}`);
  }

  assert.ok(html.includes('id="ecoMinimap" width="196" height="118"'), 'minimap must be 196x118 rectangle');
  assert.ok(html.includes('id="immCompass"'), 'top-center hairline compass must exist');
  assert.ok(html.includes('id="immWhisper"'), 'breathing scientific whisper must exist');
  assert.ok(html.includes('id="immStamp"'), 'bottom-left borderless stamp must exist');
  assert.ok(html.includes('id="earthArchiveModal"'), 'Earth Archive modal must exist');
  assert.ok(html.includes('id="silentDemoToggle"'), 'silent demo toggle must exist');
  assert.ok(html.includes('id="reducedMotionToggle"'), 'reduced motion toggle must exist');
  assert.ok(html.includes('visibilitychange'), 'pause freeze on tab hidden must exist');

  for (const legacyId of [
    'scene', 'weatherFx', 'trackFile', 'timeline', 'play', 'reverse', 'playbackRate',
    'motionEnabled', 'motionBadge', 'fixReadout', 'pointInfo', 'route', 'demRun',
    'demState', 'demRows', 'biomeBar', 'flywayLat', 'latLabel', 'sun', 'sunLabel',
    'fieldMode', 'flightMode', 'scope', 'soarMode', 'cruiseMode', 'ambientAudio',
    'flockPhase', 'flockDisturb', 'roleBar', 'hudTogglePanel', 'hudPointerLock',
    'hudWeather', 'hudNextPhase', 'hudDisturb', 'hudNextBiome', 'v1bar'
  ]) {
    assert.ok(html.includes(`id="${legacyId}"`), `legacy DOM id="${legacyId}" must be preserved`);
  }
});

// 5. Track B Round 2 (V34 sync): high-altitude thinness, barrier massif shear, compass landmarks & basin auto-zoom
test('V34 audio-bridge: computes above_cloud_thinness, ridge_proximity, and bank_pan from real telemetry', () => {
  const lowValley = bridge.flightAcousticsFromTelemetry(
    { agl_m: 15, airspeed_mps: 8, roll_deg: 0 },
    { x: 100, y: 120, z: -100, pitch: 0 },
    null,
    null
  );
  const highMassif = bridge.flightAcousticsFromTelemetry(
    { agl_m: 620, airspeed_mps: 34, roll_deg: 22.5 },
    { x: 900, y: 1460, z: -2100, pitch: 0.1 },
    null,
    null
  );
  assert.equal(lowValley.above_cloud_thinness, 0);
  assert.equal(lowValley.ridge_proximity, 0);
  assert.equal(lowValley.bank_pan, 0);
  assert.ok(highMassif.above_cloud_thinness > 0.45, `expected thinness > 0.45 at y=1460m, got ${highMassif.above_cloud_thinness}`);
  assert.ok(highMassif.ridge_proximity > 0.9, `expected ridge_proximity > 0.9 near massif, got ${highMassif.ridge_proximity}`);
  assert.equal(highMassif.bank_pan, 0.5);
});

test('V34 compass landmarks: projects Glacial Pass & North peaks when facing North and culls behind-camera South peak', () => {
  const pips = hud.computeCompassLandmarks(0, 0, 0, { wetland: [0, -120], birds: [[20, -100], [-20, -100]] }, 75);
  assert.ok(pips.some(p => p.id === 'glacial-pass' && p.glyph === '◇'), 'Glacial Pass must appear when facing North');
  assert.ok(pips.some(p => p.id === 'grand-peak' && p.glyph === '△'), 'Grand Peak must appear when facing North');
  assert.ok(pips.some(p => p.id === 'wetland' && p.glyph === '●'), 'Wetland must appear when facing North');
  assert.equal(pips.some(p => p.id === 'south-peak'), false, 'South Peak behind camera must be culled');
  for (const p of pips) {
    assert.ok(p.xNorm >= -1 && p.xNorm <= 1);
    assert.ok(p.opacity >= 0 && p.opacity <= 1);
  }
});

test('V34 minimap: supports altitude auto-zoom and explicit basin overview with scalebar', () => {
  const mockCtx = {
    clearRect() {}, beginPath() {}, moveTo() {}, lineTo() {}, stroke() {},
    fill() {}, arc() {}, closePath() {}, save() {}, restore() {},
    setLineDash() {}, fillText() {}, fillRect() {}, strokeRect() {},
  };
  const radar = { player: [0, 0, 0], wetland: [10, -20], birds: [[5, -8, false]], phase: 'foraging' };
  const low = hud.drawRectMinimap(mockCtx, 196, 118, radar, null, { zoomMode: 'auto', aglM: 12 });
  const high = hud.drawRectMinimap(mockCtx, 196, 118, radar, null, { zoomMode: 'auto', aglM: 680 });
  const basin = hud.drawRectMinimap(mockCtx, 196, 118, radar, null, { zoomMode: 'basin', aglM: 12 });
  assert.equal(low.scaleLabel, '50 m');
  assert.ok(high.scale < low.scale, 'high altitude must smoothly zoom out');
  assert.equal(basin.zoomMode, 'basin');
  assert.equal(basin.scaleLabel, '2 km');
});

test('V34 whispers: triggers high-altitude thin-air and barrier-massif scientific notes cleanly', () => {
  const dir = hud.createWhisperDirector({ cooldownMs: 8000, holdMs: 4000 });
  const wHigh = dir.update({ biomeSlug: 'alpine', worldY: 1200, camX: 0, camZ: 0, airspeed: 20 }, 10000);
  assert.ok(wHigh && /云海之上|稀薄/.test(wHigh.kicker + wHigh.text));
  const wRidge = dir.update({ biomeSlug: 'alpine', worldY: 320, camX: 1500, camZ: -1500, airspeed: 20 }, 25000);
  assert.ok(wRidge && /山脊|山口/.test(wRidge.kicker + wRidge.text));
});

// 6. Track B Round 3: 8-biome topo palettes, 3104 observed-only elevation profile & 19:10 UTC moonset whisper
test('R3 minimap: covers all 8 biome topographic palettes & renders wind indicator', () => {
  assert.equal(Object.keys(hud.BIOME_MAP_PALETTES).length, 8);
  const texts = [];
  const mockCtx = {
    clearRect() {}, beginPath() {}, moveTo() {}, lineTo() {}, stroke() {},
    fill() {}, arc() {}, closePath() {}, save() {}, restore() {},
    setLineDash() {}, fillRect() {}, strokeRect() {},
    fillText(t) { texts.push(String(t)); },
  };
  const res = hud.drawRectMinimap(
    mockCtx, 196, 118,
    { player: [0, 0, 0], wetland: [10, -20], birds: [[5, -8, false]], phase: 'foraging' },
    null,
    { zoomMode: 'basin', aglM: 320, biomeSlug: 'egypt', wind: 0.65 }
  );
  assert.equal(res.biomeSlug, 'egypt');
  assert.ok(texts.some(t => t === 'W 65%'), 'wind percentage badge must be rendered');
});

test('R3 3104 replay minimap: plots observed heights only (never fabricates null) and marks 19:10 UTC moonset', () => {
  const mockCtx = {
    clearRect() {}, beginPath() {}, moveTo() {}, lineTo() {}, stroke() {},
    fill() {}, arc() {}, closePath() {}, save() {}, restore() {},
    setLineDash() {}, fillText() {}, fillRect() {}, strokeRect() {},
  };
  const res = hud.drawRectMinimap(mockCtx, 196, 118, null, {
    active: true,
    points: [
      { time: new Date(Date.UTC(2014, 8, 30, 17, 0)), lat: 68.5, lon: 49.0, height: 610.2 },
      { time: new Date(Date.UTC(2014, 8, 30, 19, 0)), lat: 66.8, lon: 46.2, height: null },
      { time: new Date(Date.UTC(2014, 9, 1, 4, 0)), lat: 61.1, lon: 39.2, height: 1120.5 },
    ],
    currentPoint: { lat: 66.8, lon: 46.2 },
    utcMs: Date.UTC(2014, 8, 30, 19, 30),
  });
  assert.equal(res.mode, 'replay');
  assert.equal(res.observedHeights, 2, 'must plot only observed non-null heights');
  assert.equal(res.moonsetMarked, true, 'must mark 19:10 UTC moonset line');
});

test('R3 whispers & HTML: triggers 19:10 UTC moonset whisper and includes #immReplayStrip', () => {
  const dir = hud.createWhisperDirector({ cooldownMs: 5000, holdMs: 4000 });
  const wMoon = dir.update({ replayActive: true, replayUtcMs: Date.UTC(2014, 8, 30, 19, 15) }, 12000);
  assert.ok(wMoon && /19:10 UTC/.test(wMoon.kicker + wMoon.text) && /不加假光/.test(wMoon.text));

  const html = fs.readFileSync(path.join(__dirname, '..', 'experience', 'web', 'index.html'), 'utf8');
  assert.ok(html.includes('id="immReplayStrip"'), 'immersive 3104 mini playback strip must exist');
  assert.ok(html.includes('id="immReplayPlay"'), 'immersive 3104 play/pause button must exist');
});

// 7. Track B Round 4: 110s chapter timeline segments, live chapter caption formatting & '?' help modal
test('R4 chapter timeline: computeChapterSegments derives exact proportional widths from chapter-table', () => {
  const segs = hud.computeChapterSegments(chapterTable.CHAPTERS, 110);
  assert.equal(segs.length, chapterTable.CHAPTERS.length);
  const sum = segs.reduce((a, b) => a + b.widthPct, 0);
  assert.ok(Math.abs(sum - 100) < 0.2, `expected ~100% total width, got ${sum}`);
  assert.equal(segs.find(s => s.id === 'S2').illustrative, true);
  assert.equal(segs.find(s => s.id === 'S6').illustrative, true);
});

test('R4 chapter captions & HTML: formats S1 5s disclaimer, S5 no-fake-light, and wires #chapterScrub + #helpModal', () => {
  const player = chapterPlayer.createPlayer(chapterTable);
  const s1Early = hud.formatChapterCaption(player.seek(2));
  assert.equal(s1Early.disclaimerActive, true);
  assert.match(s1Early.text, /并非同一案例/);
  const s1Late = hud.formatChapterCaption(player.seek(7));
  assert.equal(s1Late.disclaimerActive, false);
  const s5 = hud.formatChapterCaption(player.jumpTo('S5'));
  assert.match(s5.text, /不加假光/);

  const html = fs.readFileSync(path.join(__dirname, '..', 'experience', 'web', 'index.html'), 'utf8');
  assert.ok(html.includes('id="chapterScrub"'), '110s chapter scrubber must exist');
  assert.ok(html.includes('id="chapterSegBar"'), '110s chapter segment bar must exist');
  assert.ok(html.includes('id="helpModal"'), 'keyboard guide modal must exist');
  assert.ok(html.includes('id="hudHelpBtn"'), 'help button must exist');
});

// 8. Track B Round 5 (V36 sync): orographic ridge lift, banner-cloud whisper & mobile/a11y polish
test('R5 V36 ridge lift: audio-bridge & telemetry stamp distinguish mountain ridge lift from valley thermal', () => {
  const valleyThermal = bridge.flightAcousticsFromTelemetry(
    { agl_m: 80, airspeed_mps: 14, in_thermal: true },
    { x: 100, y: 160, z: -100, pitch: 0.1 },
    null,
    null
  );
  const ridgeLift = bridge.flightAcousticsFromTelemetry(
    { agl_m: 150, airspeed_mps: 22, in_thermal: true },
    { x: 900, y: 420, z: -1200, pitch: 0.15 },
    null,
    null
  );
  assert.equal(valleyThermal.orographic_lift, 0);
  assert.equal(ridgeLift.orographic_lift, 1);

  const stValley = hud.formatTelemetryStamp({ agl_m: 80, airspeed_mps: 14, in_thermal: true }, { x: 100, y: 160, z: -100 }, null, null);
  const stRidge = hud.formatTelemetryStamp({ agl_m: 150, airspeed_mps: 22, in_thermal: true }, { x: 900, y: 420, z: -1200 }, null, null);
  assert.equal(stValley.tag, '上升热气流');
  assert.equal(stRidge.tag, '山坡动力气流');
});

test('R5 V36 whispers & a11y HTML: triggers banner-cloud ridge-lift whisper and includes focus/contrast/mobile rules', () => {
  const dir = hud.createWhisperDirector({ cooldownMs: 5000, holdMs: 4000 });
  const wRidge = dir.update({ biomeSlug: 'alpine', worldY: 380, camX: 850, camZ: -900, inThermal: true, airspeed: 18 }, 15000);
  assert.ok(wRidge && /旗云|山坡动力气流/.test(wRidge.kicker + wRidge.text));

  const html = fs.readFileSync(path.join(__dirname, '..', 'experience', 'web', 'index.html'), 'utf8');
  assert.ok(html.includes('focus-visible'), 'keyboard focus-visible outline must exist');
  assert.ok(html.includes('prefers-contrast:more'), 'high-contrast media query must exist');
  assert.ok(html.includes('id="immDockMoreBtn"'), 'mobile collapsible dock button must exist');
});
