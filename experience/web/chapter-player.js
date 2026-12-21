// 10/01 C4 (eighth cut): S1-S6 110s chapter playback state machine
// over the seventh-cut chapter-table DATA. Pure state, no DOM, no
// rendering: playing it proves nothing about visuals and every row
// stays implemented:false. Hard labels are derived, never optional:
// S1 states within 5s that the Finland meadow (barnacle goose sample)
// is NOT the 3104 white-fronted goose case; S2/S6 badge illustrative
// (takeoff/landing outside the 23-point record); S5 full dark ~9h
// starlight/town-lights only, fakeLight:false, moonset error <5min
// not yet met. Seek/jump/exit never trigger wing/audio events and
// never invent a UTC: only chapter UTC anchors are known, anything
// between them is null (unknown), not interpolated fact.
(function (global) {
  'use strict';
  function tableOf(injected) {
    if (injected) return injected;
    if (global.TidalChapterTable) return global.TidalChapterTable;
    if (typeof require === 'function') {
      try { return require('./chapter-table.js'); } catch (e) { /* fall */ }
    }
    return null;
  }
  function createPlayer(injected) {
    var table = tableOf(injected);
    if (!table || typeof table.validateChapters !== 'function' ||
        table.validateChapters(table.CHAPTERS).length)
      return null; // invalid chapter data: fail closed, no player
    var mode = 'idle'; // idle|playing|paused|free|ended
    var t = 0;
    function snapshot() {
      var ch = t >= 110 ? null : table.chapterAt(t);
      return Object.freeze({
        mode: mode, t: t, totalSeconds: 110,
        chapterId: ch ? ch.id : null,
        scene: ch ? ch.scene : null,
        badge: ch ? ch.badge : 'none',
        subtitleKey: ch ? ch.subtitleKey : null,
        // S1 two-cases disclaimer visible only in its first 5s.
        disclaimerVisible: !!(ch && ch.id === 'S1' &&
                              t - ch.startS < ch.disclaimerWithinS),
        fakeLight: false,
        moonsetErrorUnder5Min: false,
        implemented: false,
        utcAnchor: ch ? ch.utc : null, // anchor only; else unknown
        utcExact: null, compressionRatio: null,
        audioTrigger: false, wingTrigger: false,
      });
    }
    function reject() { return snapshot(); } // zero side effects
    return {
      snapshot: snapshot,
      play: function () {
        if (mode === 'ended') return reject(); // restart() is explicit
        mode = 'playing'; return snapshot();
      },
      pause: function () {
        if (mode === 'playing') mode = 'paused';
        return snapshot();
      },
      restart: function () { t = 0; mode = 'playing'; return snapshot(); },
      tick: function (dt) {
        if (mode !== 'playing') return reject();
        if (typeof dt !== 'number' || !isFinite(dt) || dt < 0)
          return reject();
        t = Math.min(110, t + dt);
        if (t >= 110) mode = 'ended';
        return snapshot();
      },
      seek: function (second) {
        if (typeof second !== 'number' || !isFinite(second) ||
            second < 0 || second > 110) return reject();
        t = second;
        mode = t >= 110 ? 'ended' : (mode === 'playing' ? 'playing'
                                     : 'paused');
        return snapshot(); // audioTrigger/wingTrigger stay false
      },
      jumpTo: function (chapterId) {
        for (var i = 0; i < table.CHAPTERS.length; i++) {
          if (table.CHAPTERS[i].id === chapterId) {
            t = table.CHAPTERS[i].startS;
            if (mode !== 'playing') mode = 'paused';
            return snapshot();
          }
        }
        return reject();
      },
      exitToFree: function () {
        if (mode !== 'ended') mode = 'free'; // keeps t/chapter/UTC anchor
        return snapshot();
      },
      resumeGuided: function () {
        if (mode === 'free') mode = 'paused';
        return snapshot();
      },
    };
  }
  var api = { createPlayer: createPlayer };
  global.TidalChapterPlayer = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
