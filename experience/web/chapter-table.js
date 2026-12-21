// 10/10b (seventh cut): S1-S6 110s chapter skeleton as DATA
// (2026-12-21 spec to station 10). Six chapters are NOT implemented:
// implemented:false on every row, this table is the contract the UI
// renders badges/subtitles from, never a claim of completion.
// S1 Finland meadow (barnacle goose sample) is NOT the 3104
// white-fronted goose case and must say so in the first 5s; S2 climb
// and S6 landing are illustrative (badge 示意) because takeoff/
// landing are outside the 23-point record; S5 moonset->~9h full dark
// uses starlight/town lights only, no fake light; moonset error
// <5min is not yet met (hourly calc, ~10+min) and stays flagged.
// Quality five (render core / earth-sky scale / layered lighting /
// flock / measurability) are dependencies, sequenced after 00
// integration terrain; photo-realism: copy method, not baked sun.
(function (global) {
  'use strict';
  var CHAPTERS = [
    { id: 'S1', startS: 0, endS: 18, badge: 'sample',
      scene: 's1-meadow-abc', utc: null, implemented: false,
      deps: ['quality-1-render', 'quality-3-lighting', '06-vegetation'],
      subtitleKey: 's1-two-cases-different', disclaimerWithinS: 5 },
    { id: 'S2', startS: 18, endS: 32, badge: 'illustrative',
      scene: 's2-climb-300m', utc: null, implemented: false,
      deps: ['quality-2-scale', '02-terrain', '01-camera'],
      subtitleKey: 's2-climb-illustrative' },
    { id: 'S3', startS: 32, endS: 56, badge: 'real-track',
      scene: 's3-dusk-3104', utc: '17:00', implemented: false,
      deps: ['quality-1-render', 'quality-2-scale',
             'quality-3-lighting', 'quality-4-flock', '01-camera'],
      subtitleKey: 's3-dusk-companion' },
    { id: 'S4', startS: 56, endS: 72, badge: 'real+simulated',
      scene: 's4-flock-64', utc: null, implemented: false,
      deps: ['quality-4-flock', '08-flight-physics'],
      subtitleKey: 's4-flock-labelled' },
    { id: 'S5', startS: 72, endS: 92, badge: 'real-track',
      scene: 's5-moonset', utc: '19:10', implemented: false,
      deps: ['quality-1-render', 'quality-3-lighting', '03-sky'],
      subtitleKey: 's5-dark-no-fake-light',
      moonsetErrorUnder5Min: false, fakeLight: false },
    { id: 'S6', startS: 92, endS: 106, badge: 'illustrative',
      scene: 's6-dawn-landing', utc: '04:00', implemented: false,
      deps: ['quality-2-scale', '07-water', 'quality-4-flock'],
      subtitleKey: 's6-landing-illustrative' },
    { id: 'RETURN', startS: 106, endS: 110, badge: 'none',
      scene: 'earth-return', utc: null, implemented: false,
      deps: ['09-science'], subtitleKey: 'return-earth-science' },
  ];
  CHAPTERS.forEach(function (c) {
    Object.freeze(c.deps); Object.freeze(c);
  });
  Object.freeze(CHAPTERS);
  function validateChapters(rows) {
    var errs = [];
    if (!Array.isArray(rows) || rows.length !== 7)
      return ['need S1-S6 + RETURN rows'];
    var t = 0;
    rows.forEach(function (r, i) {
      if (r.startS !== t || !(r.endS > r.startS))
        errs.push('gap/overlap at row ' + i);
      t = r.endS;
      if (r.implemented !== false)
        errs.push(r.id + ' must stay implemented:false until live proof');
      if (!r.scene || !r.badge || !r.subtitleKey)
        errs.push(r.id + ' missing scene/badge/subtitleKey');
    });
    if (t !== 110) errs.push('total must be 110s, got ' + t);
    var byId = {};
    rows.forEach(function (r) { byId[r.id] = r; });
    if (!byId.S1 || byId.S1.subtitleKey !== 's1-two-cases-different')
      errs.push('S1 must state two cases differ');
    ['S2', 'S6'].forEach(function (id) {
      if (!byId[id] || byId[id].badge !== 'illustrative')
        errs.push(id + ' badge must be illustrative');
    });
    if (!byId.S5 || byId.S5.fakeLight !== false)
      errs.push('S5 fakeLight must be false');
    if (!byId.S5 || byId.S5.moonsetErrorUnder5Min !== false)
      errs.push('S5 moonsetErrorUnder5Min must stay false until measured');
    if (!byId.S1 || !(byId.S1.disclaimerWithinS <= 5))
      errs.push('S1 disclaimer must appear within 5s');
    var want = ['S1','S2','S3','S4','S5','S6','RETURN'];
    rows.forEach(function (r, i) {
      if (r.id !== want[i]) errs.push('row ' + i + ' id must be ' + want[i]);
      if (!Array.isArray(r.deps) || !r.deps.length)
        errs.push(r.id + ' deps must be non-empty');
    });
    return errs;
  }
  function chapterAt(second) {
    if (typeof second !== 'number' || !isFinite(second) ||
        second < 0 || second >= 110) return null;
    for (var i = 0; i < CHAPTERS.length; i++)
      if (second >= CHAPTERS[i].startS && second < CHAPTERS[i].endS)
        return CHAPTERS[i];
    return null;
  }
  var api = { CHAPTERS: CHAPTERS, validateChapters: validateChapters,
              chapterAt: chapterAt, totalSeconds: 110 };
  global.TidalChapterTable = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
