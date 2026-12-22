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

test('R6: computeFlightKinematics classifies ground, fast_dive, cloud_pierce, ridge_lift, above_clouds with zeroed unknowns', () => {
  const gnd = hud.computeFlightKinematics({ agl_m: 1.6, airspeed_mps: 0 }, { y: 81, yaw: 0, pitch: 0 }, null, { soaring: false });
  assert.equal(gnd.airborne, false);
  assert.equal(gnd.regime, 'ground');
  assert.equal(gnd.fx.streakIntensity, 0);

  const dive = hud.computeFlightKinematics(
    { agl_m: 180, airspeed_mps: 34, roll_deg: 22 },
    { y: 280, yaw: 0, pitch: -0.35 },
    { dive_whistle: 0.72, cloud_density: 0, orographic_lift: 0 },
    { soaring: true, stamina: 0.84, varioMps: -7.5 }
  );
  assert.equal(dive.airborne, true);
  assert.equal(dive.regime, 'fast_dive');
  assert.equal(dive.tone, 'surge');
  assert.equal(dive.speedKmh, 122);
  assert.equal(dive.staminaPct, 84);
  assert.ok(dive.fx.streakIntensity > 0.6);

  const cloud = hud.computeFlightKinematics(
    { agl_m: 490, airspeed_mps: 24 },
    { y: 580, yaw: 0, pitch: 0.1 },
    { cloud_density: 0.85, dive_whistle: 0.2, orographic_lift: 0 },
    { soaring: true }
  );
  assert.equal(cloud.regime, 'cloud_pierce');
  assert.equal(cloud.tone, 'cloud');
  assert.ok(cloud.fx.cloudBurst >= 0.8);

  const ridge = hud.computeFlightKinematics(
    { agl_m: 260, airspeed_mps: 18, in_thermal: true },
    { y: 390, yaw: 0, pitch: 0.15 },
    { cloud_density: 0, dive_whistle: 0, orographic_lift: 1 },
    { soaring: true }
  );
  assert.equal(ridge.regime, 'ridge_lift');
  assert.equal(ridge.tone, 'lift');
  assert.ok(ridge.fx.updraftGlow >= 0.9);

  const zen = hud.computeFlightKinematics(
    { agl_m: 780, airspeed_mps: 19 },
    { y: 920, yaw: 0, pitch: 0 },
    { cloud_density: 0, dive_whistle: 0, orographic_lift: 0 },
    { soaring: true }
  );
  assert.equal(zen.regime, 'above_clouds');
  assert.equal(zen.tone, 'zen');
  assert.equal(zen.fx.aboveClouds, true);

  const unk = hud.computeFlightKinematics(null, null, null, {});
  assert.equal(unk.airborne, false);
  assert.equal(unk.speedKmh, null);
  assert.equal(unk.fx.streakIntensity, 0);
});

test('R6: index.html wires kinetic flight FX canvas, translucent flight cluster, and reduced-motion guards', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'experience', 'web', 'index.html'), 'utf8');
  assert.ok(html.includes('id="immFlightFx"'));
  assert.ok(html.includes('id="immFlightCluster"'));
  assert.ok(html.includes('id="fcAttitudeLine"'));
  assert.ok(html.includes('id="fcRegime"'));
  assert.ok(html.includes('computeFlightKinematics'));
  assert.ok(html.includes('body.reduced-motion #immFlightFx'));
});

test('R7: spatial-soundscape mock WebAudio graph starts at 0, activates ridgeLayer on orographic_lift, and handles cloud_break', async () => {
  const paramLog = [];
  function makeParam(name, init) {
    return {
      value: init,
      setTargetAtTime(v) { this.value = v; paramLog.push([name, v]); },
      setValueAtTime(v) { this.value = v; },
      linearRampToValueAtTime(v) { this.value = v; },
      exponentialRampToValueAtTime(v) { this.value = v; }
    };
  }
  const gains = [];
  class MockAudioContext {
    constructor() { this.state = 'running'; this.sampleRate = 8000; this.currentTime = 0; this.destination = {}; this.listener = {}; }
    resume() { return Promise.resolve(); }
    suspend() { return Promise.resolve(); }
    createGain() { const g = { gain: makeParam('gain', 1), connect() {} }; gains.push(g); return g; }
    createBiquadFilter() { return { type: 'lowpass', frequency: makeParam('freq', 1000), Q: makeParam('Q', 1), connect() {} }; }
    createStereoPanner() { return { pan: makeParam('pan', 0), connect() {} }; }
    createBuffer(ch, len) { const arr = new Float32Array(len); return { getChannelData() { return arr; } }; }
    createBufferSource() { return { buffer: null, loop: false, connect() {}, start() {}, stop() {} }; }
    createOscillator() { return { type: 'sine', frequency: makeParam('osc', 1), connect() {}, start() {}, stop() {} }; }
  }
  const ss = soundscapeMod.createSoundscape({ AudioContext: MockAudioContext, startMuted: false });
  const st = await ss.unlock();
  assert.equal(st, 'running');
  // 1 master + 7 noise layer gains + 1 lfoGain = 9 gains; all 7 noise layer gains start at 0
  assert.ok(gains.length >= 9);
  for (let i = 1; i <= 7; i++) assert.equal(gains[i].gain.value, 0);

  // Trigger V36 orographic_lift -> ridgeLayer (gains[7]) rises above 0
  ss.setFlightAcoustics({
    biome_weights: { alpine: 1 },
    weather_wind: 0.4,
    altitude_air: 0.5,
    above_cloud_thinness: 0,
    ridge_proximity: 0.8,
    orographic_lift: 1,
    airspeed_rush: 0.5,
    dive_whistle: 0.3,
    bank_intensity: 0.2,
    bank_pan: 0.25,
    cloud_density: 0,
    lowpass_hz: 16000,
    precip_rain: 0,
    precip_snow: 0,
    dust_hiss: 0,
    thermal_hum: 0.6,
    wading_splash: 0,
    night_factor: 0
  });
  const ridgeGain = gains[7].gain.value;
  assert.ok(ridgeGain > 0.15, 'expected ridgeLayer gain > 0.15 on orographic_lift');

  // cloud_break transient schedules cleanly without throwing
  assert.doesNotThrow(() => ss.emit('cloud_break', { altitudeM: 735 }));
  ss.setMuted(true);
  assert.doesNotThrow(() => ss.emit('cloud_break', { altitudeM: 735 }));
});

test('R7: index.html captures rawPrevY before updating prevWorldY and wires H cinema mode + HiDPI minimap', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'experience', 'web', 'index.html'), 'utf8');
  assert.ok(html.includes('const rawPrevY = prevWorldY;'));
  assert.ok(html.includes('smoothedVarioMps'));
  assert.ok(html.includes("soundscape?.emit?.('cloud_break'"));
  assert.ok(html.includes('body.hud-hidden'));
  assert.ok(html.includes("if(k==='h')"));
});

test('R8: resolveSeasonProfile maps all 4 seasons and auto-biome defaults cleanly', () => {
  assert.equal(Object.keys(hud.SEASON_PROFILES).length, 4);
  assert.equal(hud.resolveSeasonProfile('winter', 'finland').particleKind, 'diamond_dust');
  assert.equal(hud.resolveSeasonProfile('autumn', 'finland').particleKind, 'leaf');
  assert.equal(hud.resolveSeasonProfile('spring', 'finland').particleKind, 'pollen');
  assert.equal(hud.resolveSeasonProfile('summer', 'finland').particleKind, 'sunmote');
  assert.equal(hud.resolveSeasonProfile('auto', 'alpine').id, 'winter');
  assert.equal(hud.resolveSeasonProfile('auto', 'tundra').id, 'winter');
  assert.equal(hud.resolveSeasonProfile('auto', 'finland').id, 'autumn');
  assert.equal(hud.resolveSeasonProfile('auto', 'egypt').id, 'summer');
});

test('R8: index.html wires seasonal rim, K shortcut, #hudSeason, and disables grading in 3104/reduced-motion', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'experience', 'web', 'index.html'), 'utf8');
  assert.ok(html.includes('id="immSeasonRim"'));
  assert.ok(html.includes('id="hudSeason"'));
  assert.ok(html.includes("if(k==='k')"));
  assert.ok(html.includes('diamond_dust'));
  assert.ok(html.includes('const disableFx = flightMode || reducedMotion;'));
});

test('R9: FLYWAY_STOPS covers all 8 biomes ordered North-to-South & TIME_OF_DAY_PRESETS + seasonal sunPhase are valid', () => {
  assert.equal(hud.FLYWAY_STOPS.length, 8);
  for (let i = 1; i < hud.FLYWAY_STOPS.length; i++) {
    assert.ok(hud.FLYWAY_STOPS[i - 1].lat > hud.FLYWAY_STOPS[i].lat, 'FLYWAY_STOPS must be strictly North-to-South');
  }
  const seenIdx = new Set(hud.FLYWAY_STOPS.map(s => s.idx));
  assert.equal(seenIdx.size, 8);
  assert.equal(hud.TIME_OF_DAY_PRESETS.length, 5);
  for (const k of Object.keys(hud.SEASON_PROFILES)) {
    const sp = hud.SEASON_PROFILES[k].sunPhase;
    assert.ok(typeof sp === 'number' && sp >= 0 && sp <= 1);
  }
});

test('R9: index.html wires #immFlywayStrip, #hudTimeOfDay, T/M/C shortcuts, and real 3D set_sun_phase on season change', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'experience', 'web', 'index.html'), 'utf8');
  assert.ok(html.includes('id="immFlywayStrip"'));
  assert.ok(html.includes('id="hudTimeOfDay"'));
  assert.ok(html.includes("if(k==='t'&&!flightMode)"));
  assert.ok(html.includes("if(k==='m'&&!flightMode)"));
  assert.ok(html.includes("engine.set_sun_phase?.(prof.sunPhase)"));
});

test('R10: index.html preserves safe non-game-mode boot (0f22305), adds #immBootBanner error fallback & auto-immersive on ready', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'experience', 'web', 'index.html'), 'utf8');
  assert.ok(html.includes('<body>'), 'static body must not hardcode game-mode so boot errors are never hidden');
  assert.ok(!html.includes('<body class="game-mode">'));
  assert.ok(html.includes('id="immBootBanner"'));
  assert.ok(html.includes('id="immLaunchHint"'));
  assert.ok(html.includes("new URLSearchParams(location.search).get('panel') === '1'"));
  assert.ok(html.includes("document.body.classList.remove('game-mode');syncGameModeLabel();"));
});

test('R11: createWorldDirector orchestrates biome-native season & gentle solar drift automatically, stays inactive in 3104 replay', () => {
  const wd = hud.createWorldDirector({ cycleSeconds: 100 });
  const a1 = wd.update({ biomeSlug: 'alpine', replayActive: false }, 0);
  assert.equal(a1.season.id, 'winter');
  assert.equal(a1.biomeChanged, true);
  assert.equal(a1.mist, true);
  const a2 = wd.update({ biomeSlug: 'alpine', replayActive: false }, 25000);
  assert.equal(a2.biomeChanged, false);
  assert.ok(a2.sunPhase !== a1.sunPhase, 'sunPhase should gently drift over time');
  const f1 = wd.update({ biomeSlug: 'finland', replayActive: false }, 30000);
  assert.equal(f1.season.id, 'autumn');
  assert.equal(f1.biomeChanged, true);
  assert.equal(wd.update({ biomeSlug: 'finland', replayActive: true }, 40000), null);
});

test('R11: computeFlightKinematics boosts slipstream on low-altitude skim & index.html keeps secondary chrome collapsed by default', () => {
  const high = hud.computeFlightKinematics({ agl_m: 140, airspeed_mps: 20 }, { y: 220, yaw: 0, pitch: 0 }, { dive_whistle: 0 }, { soaring: true });
  const skim = hud.computeFlightKinematics({ agl_m: 10, airspeed_mps: 20 }, { y: 90, yaw: 0, pitch: 0 }, { dive_whistle: 0 }, { soaring: true });
  assert.ok(skim.fx.streakIntensity > high.fx.streakIntensity, 'low-altitude skim should amplify speed sensation');
  const html = fs.readFileSync(path.join(__dirname, '..', 'experience', 'web', 'index.html'), 'utf8');
  assert.ok(html.includes('#immDockSecondary{display:none}'));
  assert.ok(html.includes('createWorldDirector'));
  assert.ok(html.includes('按 F 展翅升空 · WASD 飞翔'));
});

test('R12: createExpeditionTracker unlocks cloud_pierce, water_skim, glacial_pass, flyway_voyager once each and ignores 3104 replay', () => {
  const tr = hud.createExpeditionTracker();
  assert.equal(tr.check({ replayActive: true, aboveClouds: true }), null);
  const c1 = tr.check({ biomeSlug: 'finland', airborne: true, aboveClouds: true, worldY: 760 });
  assert.equal(c1.id, 'cloud_pierce');
  assert.equal(tr.check({ biomeSlug: 'finland', airborne: true, aboveClouds: true, worldY: 760 }), null, 'should not re-trigger unlocked moment');
  const c2 = tr.check({ biomeSlug: 'finland', airborne: true, aglM: 12, speedMps: 22 });
  assert.equal(c2.id, 'water_skim');
  const c3 = tr.check({ biomeSlug: 'alpine', airborne: true, camX: -260, camZ: -2450, worldY: 600 });
  assert.equal(c3.id, 'glacial_pass');
  const c4 = tr.check({ biomeSlug: 'egypt', airborne: true, worldY: 200 });
  assert.equal(c4.id, 'flyway_voyager');
  assert.equal(tr.count, 4);
});

test('R12: drawRectMinimap renders live golden flight trail and index.html wires discovery_chime + flightTrail', () => {
  const strokes = [];
  const mockCtx = {
    clearRect() {}, fillRect() {}, strokeRect() {}, beginPath() {}, closePath() {},
    moveTo() {}, lineTo() {}, arc() {}, fill() {}, stroke() { strokes.push(this.strokeStyle); },
    save() {}, restore() {}, translate() {}, rotate() {}, fillText() {}, setLineDash() {},
    createLinearGradient() { return { addColorStop() {} }; },
    createRadialGradient() { return { addColorStop() {} }; }
  };
  const res = hud.drawRectMinimap(mockCtx, 196, 118, { player: [10, 10], yaw: 0, birds: [] }, null, {
    trail: [[0, 0], [5, 5], [10, 10]]
  });
  assert.equal(res.mode, 'radar');
  assert.ok(strokes.some(s => String(s).includes('242,202,132')), 'should render fading golden flight breadcrumb trail');
  const html = fs.readFileSync(path.join(__dirname, '..', 'experience', 'web', 'index.html'), 'utf8');
  assert.ok(html.includes('createExpeditionTracker'));
  assert.ok(html.includes("soundscape?.emit?.('discovery_chime'"));
  assert.ok(html.includes('trail: flightTrail'));
});

test('R13: createWildlifeChorus differentiates guilds by biome, triggers flock_takeoff_wave & raptor_dive, and respects 3104 silence', () => {
  const ch = hud.createWildlifeChorus({ minGapMs: 5000 });
  assert.deepEqual(ch.update({ replayActive: true, phase: 'collective_takeoff', raptorDive: true }, 1000), []);
  const ev1 = ch.update({ biomeSlug: 'finland', phase: 'foraging', aglM: 20, birdCount: 8 }, 6000);
  assert.ok(ev1.some(e => e.kind === 'wildlife_call' && e.payload.guild === 'goose'));
  const ev2 = ch.update({ biomeSlug: 'alpine', phase: 'collective_takeoff', raptorDive: true, aglM: 60, birdCount: 10 }, 7000);
  assert.ok(ev2.some(e => e.kind === 'flock_takeoff_wave'));
  assert.ok(ev2.some(e => e.kind === 'raptor_dive'));
  // Above 420m AGL suppresses ground wildlife calls
  const evHigh = ch.update({ biomeSlug: 'wadden', phase: 'cruising', aglM: 520 }, 20000);
  assert.equal(evHigh.length, 0);
  const evWadden = ch.update({ biomeSlug: 'wadden', phase: 'foraging', aglM: 15 }, 21000);
  assert.ok(evWadden.some(e => e.kind === 'wildlife_call' && e.payload.guild === 'wader'));
});

test('R13: minimap renders collective_takeoff alert ripple + raptor dive halo, and index.html wires multi-species skyBirds & wildlifeChorus', () => {
  const strokes = [];
  const mockCtx = {
    clearRect() {}, fillRect() {}, strokeRect() {}, beginPath() {}, closePath() {},
    moveTo() {}, lineTo() {}, arc() {}, fill() {}, stroke() { strokes.push(this.strokeStyle); },
    save() {}, restore() {}, translate() {}, rotate() {}, fillText() {}, setLineDash() {},
    createLinearGradient() { return { addColorStop() {} }; },
    createRadialGradient() { return { addColorStop() {} }; }
  };
  hud.drawRectMinimap(mockCtx, 196, 118, {
    player: [0, 0], yaw: 0, phase: 'collective_takeoff',
    birds: [[10, 10, 0], [12, 12, 0]],
    raptor: [20, 20, 1]
  }, null, { nowMs: 350 });
  assert.ok(strokes.some(s => String(s).includes('235,134,104')), 'should render collective_takeoff expanding ripple');
  assert.ok(strokes.some(s => String(s).includes('235,124,98')), 'should render raptor dive halo');
  const html = fs.readFileSync(path.join(__dirname, '..', 'experience', 'web', 'index.html'), 'utf8');
  assert.ok(html.includes('createWildlifeChorus'));
  assert.ok(html.includes('const skyBirds ='));
  assert.ok(html.includes('thermal_circling'));
});

test('R14: computeWildlifeProximity detects airborne flock drafting, raptor proximity & micro-fauna, silent in 3104 replay', () => {
  const radar = {
    player: [0, 0],
    birds: [[40, -20, 0], [120, -40, 1]],
    raptor: [-50, -30, 1]
  };
  const prox = hud.computeWildlifeProximity(radar, 0, true, 24, false);
  assert.equal(prox.draftingFlock, true);
  assert.ok(prox.flockDistM <= 68);
  assert.ok(prox.flockPan > 0, 'flock to the East (+X) when facing North should pan right');
  assert.equal(prox.raptorNear, true);
  assert.equal(prox.raptorDiving, true);
  assert.ok(prox.raptorPan < 0, 'raptor to the West (-X) when facing North should pan left');
  assert.equal(prox.microFaunaActive, true);

  const highProx = hud.computeWildlifeProximity(radar, 0, true, 120, false);
  assert.equal(highProx.microFaunaActive, false);

  const repProx = hud.computeWildlifeProximity(radar, 0, true, 20, true);
  assert.equal(repProx.draftingFlock, false);
  assert.equal(repProx.microFaunaActive, false);
  assert.equal(repProx.raptorNear, false);
});

test('R14: compass projects raptor pip, wildlifeChorus triggers flock_slipstream & index.html wires murmuration + microBugs', () => {
  const radar = {
    player: [0, 0],
    birds: [[10, -120, 0]],
    raptor: [25, -140, 1]
  };
  const pips = hud.computeCompassLandmarks(0, 0, 0, radar, 75);
  const rapPip = pips.find((p) => p.id === 'raptor');
  assert.ok(rapPip, 'raptor should be projected on top hairline compass');
  assert.equal(rapPip.kind, 'raptor_dive');

  const chorus = hud.createWildlifeChorus({ minGapMs: 60000 });
  const evs = chorus.update({
    biomeSlug: 'finland',
    season: 'summer',
    replayActive: false,
    draftingFlock: true,
    flockPan: 0.4,
    microFaunaActive: true,
    aglM: 22
  }, 5000);
  assert.ok(evs.some((e) => e.kind === 'flock_slipstream' && e.whisper));
  assert.ok(evs.some((e) => e.kind === 'insect_buzz'));

  const sc = soundscapeMod.createSoundscape({ startMuted: true });
  sc.emit('flock_slipstream', { pan: 0.3 });
  sc.emit('insect_buzz', { pan: -0.2 });

  const html = fs.readFileSync(path.join(__dirname, '../experience/web/index.html'), 'utf8');
  assert.ok(html.includes('computeWildlifeProximity'));
  assert.ok(html.includes('const murmuration ='));
  assert.ok(html.includes('const microBugs ='));
  assert.ok(html.includes('raptor-dive'));
});

test('R15: computeCascadeProximity aligns with V45 cascades/tarns, gates desert biomes, hushes winter icefalls & silences 3104 replay', () => {
  const near = hud.computeCascadeProximity(-115, -1900, 210, 'alpine', 'summer', false);
  assert.equal(near.cascadeActive, true);
  assert.equal(near.nearCascadeId, 'west-cascade');
  assert.ok(near.cascadeIntensity > 0.85);
  assert.ok(near.sprayIntensity > 0.75);
  assert.equal(near.icefall, false);

  const winter = hud.computeCascadeProximity(-115, -1900, 210, 'alpine', 'winter', false);
  assert.equal(winter.icefall, true);
  assert.ok(winter.cascadeIntensity < near.cascadeIntensity * 0.5);
  assert.equal(winter.sprayIntensity, 0);

  const desert = hud.computeCascadeProximity(-115, -1900, 210, 'egypt', 'summer', false);
  assert.equal(desert.cascadeActive, false);
  assert.equal(desert.cascadeIntensity, 0);

  const rep = hud.computeCascadeProximity(-115, -1900, 210, 'alpine', 'summer', true);
  assert.equal(rep.cascadeActive, false);
  assert.equal(rep.cascadeIntensity, 0);
});

test('R15: expeditionTracker unlocks meltwater_cascade & cirque_tarn, compass projects them, and soundscape handles cascade_rush', () => {
  const pips = hud.computeCompassLandmarks(-115, -1500, 0, null, 75);
  assert.ok(pips.some((p) => p.id === 'west-cascade' && p.kind === 'cascade'));
  assert.ok(pips.some((p) => p.id === 'nw-tarn' && p.kind === 'tarn'));

  const exp = hud.createExpeditionTracker();
  const cHit = exp.check({ biomeSlug: 'alpine', replayActive: false, cascadeDistM: 180, cascadeActive: true });
  assert.equal(cHit?.id, 'meltwater_cascade');
  const tHit = exp.check({ biomeSlug: 'alpine', replayActive: false, tarnDistM: 220, cascadeActive: true });
  assert.equal(tHit?.id, 'cirque_tarn');

  const sc = soundscapeMod.createSoundscape({ startMuted: true });
  sc.emit('cascade_rush', { intensity: 0.7, icefall: false, pan: 0.1 });

  const html = fs.readFileSync(path.join(__dirname, '../experience/web/index.html'), 'utf8');
  assert.ok(html.includes('computeCascadeProximity'));
  assert.ok(html.includes('setCascadeAcoustics'));
  assert.ok(html.includes('.imm-compass-pip.cascade'));
});

test('R16: spatial-soundscape exposes continuous setCascadeAcoustics bed & index.html drives it seamlessly', () => {
  const sc = soundscapeMod.createSoundscape({ startMuted: true });
  assert.equal(typeof sc.setCascadeAcoustics, 'function');
  sc.setCascadeAcoustics({ intensity: 0.85, icefall: false });
  sc.setCascadeAcoustics({ intensity: 0.30, icefall: true });
  sc.setCascadeAcoustics({ intensity: 0, icefall: false });

  const html = fs.readFileSync(path.join(__dirname, '../experience/web/index.html'), 'utf8');
  assert.ok(html.includes('setCascadeAcoustics'));
  assert.ok(!html.includes('__lastCascadeAudioMs'), 'should replace pulsed cascade timer with continuous bed');
});

test('R17: computeCascadeProximity computes stereo cascadePan & index.html links predator-evasion scatter + panned cascade audio', () => {
  // Facing North (yaw=0), west-cascade (-115, -1920) is to the left (-X) of player at (100, -1920)
  const leftCasc = hud.computeCascadeProximity(100, -1920, 210, 'alpine', 'summer', false, 0);
  assert.ok(leftCasc.cascadePan < -0.5, 'cascade on left wing should pan left');

  const rightCasc = hud.computeCascadeProximity(-330, -1920, 210, 'alpine', 'summer', false, 0);
  assert.ok(rightCasc.cascadePan > 0.5, 'cascade on right wing should pan right');

  const sc = soundscapeMod.createSoundscape({ startMuted: true });
  sc.setCascadeAcoustics({ intensity: 0.7, icefall: false, pan: -0.65 });

  const html = fs.readFileSync(path.join(__dirname, '../experience/web/index.html'), 'utf8');
  assert.ok(html.includes('cascadePan'));
  assert.ok(html.includes('hawkDivingFx'));
});

test('R18: computeFlightKinematics computes wingtipVapor, skimWash & thermalHelix cleanly and zeroes them on ground', () => {
  const bankDive = hud.computeFlightKinematics(
    { agl_m: 120, airspeed_mps: 32, roll_deg: 36, in_thermal: false },
    { y: 240, pitch: -0.25, yaw: 0 },
    { cloud_density: 0.4, dive_whistle: 0.6, orographic_lift: 0 },
    { soaring: true, varioMps: -4.2 }
  );
  assert.ok(bankDive.fx.wingtipVapor > 0.7, 'fast banked dive should produce strong wingtip vapor');
  assert.equal(bankDive.fx.skimWash, 0, 'high altitude should have zero skim wash');

  const waterSkim = hud.computeFlightKinematics(
    { agl_m: 6, airspeed_mps: 24, roll_deg: 5, in_thermal: false },
    { y: 85, pitch: 0, yaw: 0 },
    { cloud_density: 0, dive_whistle: 0.1, orographic_lift: 0 },
    { soaring: true, varioMps: 0 }
  );
  assert.ok(waterSkim.fx.skimWash > 0.5, 'fast low-altitude skim should trigger skimWash');

  const thermal = hud.computeFlightKinematics(
    { agl_m: 180, airspeed_mps: 15, roll_deg: 12, in_thermal: true },
    { y: 280, pitch: 0.12, yaw: 0 },
    { cloud_density: 0, dive_whistle: 0, orographic_lift: 0.6 },
    { soaring: true, varioMps: 4.5 }
  );
  assert.ok(thermal.fx.thermalHelix > 0.8, 'thermal + ridge lift should activate thermalHelix');

  const grounded = hud.computeFlightKinematics({ agl_m: 1.5, airspeed_mps: 0 }, { y: 80 }, {}, { soaring: false });
  assert.equal(grounded.fx.wingtipVapor, 0);
  assert.equal(grounded.fx.skimWash, 0);
  assert.equal(grounded.fx.thermalHelix, 0);
});

test('R18: spatial-soundscape handles dive_pullout & index.html wires wingtipVapor, skimWash, thermalHelix & sunlit wing flash', () => {
  const sc = soundscapeMod.createSoundscape({ startMuted: true });
  sc.emit('dive_pullout', { intensity: 0.85 });

  const html = fs.readFileSync(path.join(__dirname, '../experience/web/index.html'), 'utf8');
  assert.ok(html.includes('fx.wingtipVapor'));
  assert.ok(html.includes('fx.skimWash'));
  assert.ok(html.includes('fx.thermalHelix'));
  assert.ok(html.includes('dive_pullout'));
  assert.ok(html.includes('rgba(255,248,228,0.72)'));
});

test('R19: computeSunGlare peaks when facing golden-hour sun and stays strictly 0 in night or 3104 replay', () => {
  // sunPhase=0.80 -> sunAz = 95 + 0.8*170 = 231 deg (SW). yawRad for heading 231°: yaw = (360-231)*pi/180
  const yawToSun = ((360 - 231) * Math.PI) / 180;
  const g = hud.computeSunGlare(yawToSun, 0.80, 5, false, false);
  assert.ok(g.intensity > 0.5, 'facing golden-hour sun should produce warm glare');
  assert.equal(g.warm, true);

  // Facing opposite direction (NE) -> 0
  const away = hud.computeSunGlare(yawToSun + Math.PI, 0.80, 5, false, false);
  assert.equal(away.intensity, 0);

  // Night & 3104 replay strictly 0
  assert.equal(hud.computeSunGlare(yawToSun, 0.80, 5, true, false).intensity, 0);
  assert.equal(hud.computeSunGlare(yawToSun, 0.80, 5, false, true).intensity, 0);
});

test('R19: spatial-soundscape handles curlew_song & water_bird_splash, and index.html wires sunGlare & shoreBirds', () => {
  const sc = soundscapeMod.createSoundscape({ startMuted: true });
  sc.emit('curlew_song', { pan: 0.4 });
  sc.emit('water_bird_splash', { pan: -0.3 });

  const chorus = hud.createWildlifeChorus({ minGapMs: 60000 });
  const evs = chorus.update({
    biomeSlug: 'wadden',
    season: 'summer',
    replayActive: false,
    shorelineSkim: true,
    aglM: 18
  }, 6000);
  assert.ok(evs.some((e) => e.kind === 'water_bird_splash' || e.kind === 'curlew_song'));

  const html = fs.readFileSync(path.join(__dirname, '../experience/web/index.html'), 'utf8');
  assert.ok(html.includes('computeSunGlare'));
  assert.ok(html.includes('const shoreBirds ='));
  assert.ok(html.includes('__shorelineSkim'));
});

test('R20: computeFollowGuidance locks onto live flock/raptor and createPhotoJournal tracks 10-subject field guide', () => {
  const radar = {
    birds: [[120, -240, 0], [140, -260, 0], [130, -250, 1]],
    raptor: [260, -180, 1]
  };
  const gFlock = hud.computeFollowGuidance('flock', 100, -100, 110, 0, radar);
  assert.equal(gFlock.active, true);
  assert.equal(gFlock.targetLabel, '白颊黑雁阵');
  assert.ok(gFlock.distM > 100);
  assert.ok(gFlock.forward > 0);

  const gRaptor = hud.computeFollowGuidance('raptor', 200, -160, 140, 0, radar);
  assert.equal(gRaptor.active, true);
  assert.equal(gRaptor.targetLabel, '俯冲毛脚鵟');

  const gOff = hud.computeFollowGuidance('off', 0, 0, 100, 0, radar);
  assert.equal(gOff.active, false);

  const journal = hud.createPhotoJournal();
  assert.equal(journal.total, 10);
  const s1 = journal.capture({ raptorDiving: true, raptorDistM: 120 });
  assert.equal(s1.id, 'raptor_dive');
  assert.equal(s1.stars, 3);
  assert.equal(s1.isNew, true);
  assert.equal(s1.count, 1);

  const s2 = journal.capture({ raptorDiving: true, raptorDistM: 120 });
  assert.equal(s2.isNew, false);
  assert.equal(s2.count, 1);

  const s3 = journal.capture({ draftingFlock: true, flockDistM: 40 });
  assert.equal(s3.id, 'flock_flight');
  assert.equal(s3.count, 2);
});

test('R20: spatial-soundscape handles player_call & shutter_click, and index.html wires G/V/P viral gameplay pack', () => {
  const sc = soundscapeMod.createSoundscape({ startMuted: true });
  sc.emit('player_call', { role: 'goose' });
  sc.emit('player_call', { role: 'hawk' });
  sc.emit('shutter_click', {});

  const html = fs.readFileSync(path.join(__dirname, '../experience/web/index.html'), 'utf8');
  assert.ok(html.includes('computeFollowGuidance'));
  assert.ok(html.includes('cycleFollowMode'));
  assert.ok(html.includes('triggerPlayerCall'));
  assert.ok(html.includes('captureWildlifePhoto'));
  assert.ok(html.includes('immPhotoToast'));
});
