// 10/09 reserve C (fifth cut): earth-entry UI view-model + science arrival.
// Pure functions: the single writer renders DOM from these; buttons only
// send earth-entry events, stage stays owned by earth-entry/journey_state.
// Globe -> Select(3104) -> Follow -> Arrived -> Science -> Globe.
// Science scope = 6 species, experience scope = 9: never mixed. Missing
// science numbers stay null/'unknown', never 0; verdict stays
// false-prosperity-unconfirmed unless reviewed evidence outside the
// renderer changes it (this module cannot upgrade it). 3104 = first case.
(function (global) {
  'use strict';
  var STAGES = ['Globe', 'Select', 'Follow', 'Arrived', 'Science'];
  var PLACEHOLDER = /(tbd|unknown|pending|todo|example|待定|未知|版权保留|保留所有权利|all rights reserved)/i;
  var PLACEHOLDER_EXACT = /^(none|n\/a)$/i;
  function isPlaceholder(v) {
    return typeof v === 'string' &&
      (PLACEHOLDER.test(v.trim()) || PLACEHOLDER_EXACT.test(v.trim()));
  }
  // What each stage shows/enables. flightMode derived from stage only.
  function viewModel(entry, catalog) {
    if (!entry || typeof entry.stage !== 'function' ||
        !STAGES.includes(entry.stage()))
      return { ok: false, reason: 'invalid entry/stage' };
    var stage = entry.stage(), subjectId = entry.subjectId();
    var controls = entry.controls();
    // Single source of truth: prefer the entry's own catalog so the UI
    // table can never diverge from the contract's subjects.
    var table = (entry && typeof entry.catalog === 'function')
      ? entry.catalog() : (catalog || []);
    var seen = Object.create(null);
    var subjects = table.filter(function (s) {
      // mirror earth-entry: experience scope only, first id wins
      if (!s || s.scope !== 'experience' || typeof s.id !== 'string' ||
          !s.id.trim() || seen[s.id.trim()]) return false;
      seen[s.id.trim()] = 1; return true;
    }).map(function (s) {
      var provOk = typeof s.provenance === 'string' &&
                   s.provenance.trim() && !isPlaceholder(s.provenance);
      return { id: s.id.trim(), label: s.label || s.id,
               selectable: stage === 'Select' && provOk,
               startable: stage === 'Select' && subjectId === s.id.trim() &&
                          s.v1Verified === true && provOk,
               v1Verified: s.v1Verified === true,
               firstCase: s.id.trim() === '3104',
               note: s.v1Verified === true ? null
                     : '该案例完整链未验证，V1 不开放伴飞' };
    });
    return {
      ok: true, stage: stage, subjectId: subjectId,
      panels: {
        globe: stage === 'Globe' || stage === 'Select',
        subjectList: stage === 'Select',
        followHud: stage === 'Follow',
        arrived: stage === 'Arrived',
        science: stage === 'Science',
      },
      buttons: {
        openSelect: stage === 'Globe',
        startFollow: subjects.some(function (s) { return s.startable; }),
        openScience: stage === 'Arrived',
        returnGlobe: stage !== 'Globe',
        resetOrbit: controls.resetOrbit === true,
      },
      controls: controls, subjects: subjects,
      flightMode: stage === 'Follow',
    };
  }
  // Science arrival data as supplied by the research layer (real numbers
  // only): {subjectId, speciesScope:6, tracks:{value,source,confirmed},
  // detections:{...}, inCircle:{...}}. Mirrors science_arrival.rs validate.
  function scienceView(data) {
    if (!data || typeof data !== 'object')
      return { ok: false, reason: 'science data missing' };
    if (data.speciesScope !== 6)
      return { ok: false, reason: 'scope mismatch: science is 6 species, experience 9 must not mix' };
    if (typeof data.subjectId !== 'string' || !data.subjectId.trim() ||
        isPlaceholder(data.subjectId))
      return { ok: false, reason: 'subjectId required, non-placeholder' };
    var fields = ['tracks', 'detections', 'inCircle'], out = {};
    for (var i = 0; i < fields.length; i++) {
      var f = fields[i], p = data[f];
      if (!p || typeof p !== 'object')
        return { ok: false, reason: f + ' provenance record missing' };
      if (p.value === undefined)
        return { ok: false, reason: f + ' value must be integer or explicit null' };
      if (p.value === null && p.confirmed === true)
        return { ok: false, reason: f + ' null value cannot be confirmed' };
      if (p.value !== null) {
        if (!Number.isInteger(p.value) || p.value < 0)
          return { ok: false, reason: f + ' value must be non-negative integer or null' };
        if (typeof p.source !== 'string' || !p.source.trim() ||
            isPlaceholder(p.source))
          return { ok: false, reason: f + ' value without provenance' };
        if (p.confirmed !== true)
          return { ok: false, reason: f + ' unconfirmed value must stay unknown (null)' };
      }
      out[f] = { value: p.value === null ? null : p.value,
                 display: p.value === null ? 'unknown' : String(p.value),
                 source: p.value === null ? null : p.source };
    }
    if (out.tracks.value != null && out.detections.value != null &&
        out.detections.value > out.tracks.value)
      return { ok: false, reason: 'detections exceed tracks' };
    return {
      ok: true, subjectId: data.subjectId.trim(),
      firstCase: data.subjectId.trim() === '3104',
      speciesScope: 6, tracks: out.tracks, detections: out.detections,
      inCircle: out.inCircle,
      verdict: 'false-prosperity-unconfirmed',
      verdictLabel: '虚假繁荣未确认（结论不由体验层升级）',
    };
  }
  var api = { viewModel: viewModel, scienceView: scienceView };
  global.TidalEarthEntryUi = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
