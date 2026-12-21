// 10/01 reserve C: earth-entry contract, JS mirror of journey_state.rs.
// Chain: Globe -> Select -> Follow -> Arrived -> Science -> Globe.
// 3104 is the first case, not the only subject: any catalog subject may be
// selected, but V1 only promises the 3104 chain, so StartFollow is rejected
// for a subject whose chain is not v1Verified (never fake a follow).
// Illegal transitions are rejected with zero side effects. Buttons only
// send requests; this contract owns the stage. Desktop controls
// (feat/desktop-controls b80401e: enterLook/WASD/drag) are gated by stage:
// free look only in Globe/Select (field), Space play/pause only in Follow,
// nothing in Arrived/Science. Every stage change requires releaseDesktop().
(function (global) {
  'use strict';
  var STAGES = ['Globe', 'Select', 'Follow', 'Arrived', 'Science'];
  var PLACEHOLDER = /(tbd|unknown|pending|todo|example|待定|未知|版权保留|保留所有权利|all rights reserved)/i;
  var PLACEHOLDER_EXACT = /^(none|n\/a)$/i;
  function isPlaceholder(v) { return typeof v === 'string' && (PLACEHOLDER.test(v.trim()) || PLACEHOLDER_EXACT.test(v.trim())); }
  function createEntry(catalog, hooks) {
    // catalog: [{id, label, v1Verified:boolean, provenance:string,
    //            scope:'experience'}] — research-six subjects are NOT
    // selectable in the experience-nine entry (scope isolation).
    var subjects = Object.create(null);
    (catalog || []).forEach(function (s) {
      // duplicate id: first entry wins, later overwrite attempts ignored
      if (s && typeof s.id === 'string' && s.id.trim() && !subjects[s.id.trim()])
        subjects[s.id.trim()] = Object.freeze(Object.assign({}, s, { id: s.id.trim() }));
    });
    var stage = 'Globe', subjectId = null, lastReject = null;
    function reject(reason) { lastReject = reason; return { ok: false, reason: reason, stage: stage }; }
    function accept(next) {
      var prev = stage; stage = next; lastReject = null;
      if (prev !== next && hooks && typeof hooks.onReleaseDesktop === 'function')
        hooks.onReleaseDesktop(prev, next);
      return { ok: true, stage: stage, previous: prev,
               releaseDesktop: prev !== next, subjectId: subjectId };
    }
    return {
      stage: function () { return stage; },
      catalog: function () {
        return Object.keys(subjects).map(function (k) { return subjects[k]; });
      },
      subjectId: function () { return subjectId; },
      lastReject: function () { return lastReject; },
      apply: function (event, arg) {
        switch (event) {
          case 'OpenSelect':
            return stage === 'Globe' ? accept('Select') : reject('illegal transition');
          case 'ChooseSubject': {
            if (stage !== 'Select') return reject('illegal transition');
            if (typeof arg !== 'string') return reject('subject id must be string');
            arg = arg.trim();
            var s = subjects[arg];
            if (!s) return reject('unknown subject: ' + arg);
            if (s.scope !== 'experience')
              return reject('subject not in experience scope: ' + arg);
            if (typeof s.provenance !== 'string' || !s.provenance.trim() || isPlaceholder(s.provenance))
              return reject('subject provenance required: ' + arg);
            subjectId = arg; return accept('Select');
          }
          case 'StartFollow': {
            if (stage !== 'Select') return reject('illegal transition');
            if (!subjectId) return reject('no subject chosen');
            if (subjects[subjectId].v1Verified !== true)
              return reject('subject chain not verified for V1: ' + subjectId);
            return accept('Follow');
          }
          case 'Arrive':
            return stage === 'Follow' ? accept('Arrived') : reject('illegal transition');
          case 'OpenScience':
            return stage === 'Arrived' ? accept('Science') : reject('illegal transition');
          case 'ReturnGlobe':
            // subjectId retained so the globe can re-select the same case.
            return stage === 'Globe' ? reject('illegal transition') : accept('Globe');
          default:
            return reject('unknown event: ' + event);
        }
      },
      // Sync from Rust journey_state snapshot (engine is source of truth
      // after integration); invalid snapshots rejected, state unchanged.
      syncFromEngine: function (snap) {
        if (!snap || !STAGES.includes(snap.stage)) return reject('invalid engine stage');
        if (snap.subjectId != null && typeof snap.subjectId !== 'string')
          return reject('engine subject id must be string');
        if (typeof snap.subjectId === 'string') snap = Object.assign({}, snap, { subjectId: snap.subjectId.trim() });
        var subj = snap.subjectId != null ? subjects[snap.subjectId] : null;
        if (snap.subjectId != null && !subj)
          return reject('unknown engine subject: ' + snap.subjectId);
        if (subj && (subj.scope !== 'experience' ||
            typeof subj.provenance !== 'string' || !subj.provenance.trim() ||
            isPlaceholder(subj.provenance)))
          return reject('engine subject fails scope/provenance: ' + snap.subjectId);
        if (['Follow', 'Arrived', 'Science'].includes(snap.stage) &&
            (!subj || subj.v1Verified !== true))
          return reject('engine ' + snap.stage + ' without verified subject');
        var prev = stage; stage = snap.stage;
        subjectId = snap.subjectId != null ? snap.subjectId.trim() : null;
        if (prev !== stage && hooks && typeof hooks.onReleaseDesktop === 'function')
          hooks.onReleaseDesktop(prev, stage);
        lastReject = null;
        return { ok: true, stage: stage, previous: prev,
                 releaseDesktop: prev !== stage, subjectId: subjectId };
      },
      // Desktop-control gate for index.html (single writer wires this in;
      // flightMode boolean must be derived from stage, not set independently).
      controls: function () {
        return {
          freeLook: stage === 'Globe' || stage === 'Select',
          wasd: stage === 'Globe' || stage === 'Select',
          dragLook: stage === 'Globe' || stage === 'Select',
          spacePlayPause: stage === 'Follow',
          orbitDrag: stage === 'Follow',
          wheelZoom: stage === 'Follow',
          resetOrbit: stage === 'Follow',
          flightMode: stage === 'Follow',
        };
      },
    };
  }
  var api = { STAGES: STAGES, createEntry: createEntry };
  global.TidalEarthEntry = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
