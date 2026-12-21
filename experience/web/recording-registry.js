// 05 reserve D: recording registry. No recording is fabricated here: every
// required slot starts as an explicit gap, a synthetic sound is labelled
// synthetic (never a historical/field recording), and a field/library
// recording without license+source+attribution can never be presented or
// played as a real recording. Unknown stays unknown.
(function (global) {
  'use strict';
  var KINDS = Object.assign(Object.create(null), { synthetic: 1, 'field-recording': 1, library: 1 });
  var LICENSE_OK = /^(CC0-1\.0|CC-BY-4\.0|CC-BY-SA-4\.0|CC-BY-NC-4\.0|CC-BY-NC-SA-4\.0|ODbL-1\.0|Apache-2\.0|MIT|BSD-2-Clause|BSD-3-Clause|ISC|MPL-2\.0|EPL-2\.0|LGPL-3\.0-only|GPL-3\.0-only|AGPL-3\.0-only|PDDL-1\.0|LicenseRef-Proprietary-With-Written-Permission)$/;
  var PLACEHOLDER = /(tbd|unknown|pending|todo|example|待定|未知|版权保留|保留所有权利|all rights reserved)/i;
  var PLACEHOLDER_EXACT = /^(none|n\/a)$/i;
  function isPlaceholder(v) { return typeof v === 'string' && (PLACEHOLDER.test(v.trim()) || PLACEHOLDER_EXACT.test(v.trim())); }
  // Slots the V1 chain needs; absence is a gap, not a silent substitute.
  var REQUIRED_SLOTS = ['wing_flap', 'goose_call', 'forest_ambience',
    'lake_ambience', 'farmland_ambience', 'wind', 'stream'];
  function isStr(v) { return typeof v === 'string' && v.trim().length > 0; }
  function validateEntry(e) {
    var errors = [];
    if (!e || typeof e !== 'object') return ['entry missing'];
    if (!isStr(e.id)) errors.push('id required');
    if (!REQUIRED_SLOTS.includes(e.slot)) errors.push('slot must be a required slot');
    if (!KINDS[e.kind]) errors.push('kind must be synthetic|field-recording|library');
    if (e.kind === 'synthetic') {
      if (e.url != null) errors.push('synthetic must not carry a recording url');
      if (e.isHistorical) errors.push('synthetic must not claim isHistorical');
      if (!isStr(e.synthesisNote) || isPlaceholder(e.synthesisNote))
        errors.push('synthetic requires a non-placeholder synthesisNote');
    } else if (KINDS[e.kind]) {
      if (!isStr(e.license) || isPlaceholder(e.license) ||
          !LICENSE_OK.test(e.license.trim()))
        errors.push('real recording requires a known non-placeholder license');
      if (!isStr(e.url) || !/^https:\/\//.test(e.url))
        errors.push('real recording requires an https url');
      else {
        try {
          var ru = new URL(e.url);
          if (!ru.hostname || ru.hostname.indexOf('.') < 0 || ru.hostname === 'localhost' || ru.hostname.endsWith('.localhost') || ru.hostname.endsWith('.example') ||
              ru.hostname.startsWith('example.') || ru.hostname.indexOf(':') >= 0 ||
              /^\d+\.\d+\.\d+\.\d+$/.test(ru.hostname) || ru.username || ru.password)
            errors.push('recording url invalid/credentialed');
          ru.searchParams.forEach(function (v, k) {
            if (['api_key','apikey','token','key','secret','access_token','auth','sig','signature'].includes(k.toLowerCase()))
              errors.push('credential query param forbidden: ' + k);
          });
        } catch (err) { errors.push('recording url not a valid URL'); }
      }
      if (!isStr(e.source) || isPlaceholder(e.source))
        errors.push('real recording requires a non-placeholder source');
      if (!isStr(e.attribution) || isPlaceholder(e.attribution))
        errors.push('real recording requires a non-placeholder attribution');
      if (e.kind === 'field-recording' && (!isStr(e.recordedAt) || !isStr(e.recordedPlace) ||
          isPlaceholder(e.recordedAt) || isPlaceholder(e.recordedPlace)))
        errors.push('field-recording requires recordedAt and recordedPlace');
      if (e.sha256 != null && !/^[0-9a-f]{64}$/.test(e.sha256))
        errors.push('sha256 must be 64 lowercase hex when present');
      if (e.verified === true && !/^[0-9a-f]{64}$/.test(e.sha256 || ''))
        errors.push('verified real recording requires sha256');
    }
    if (e.verified !== true && e.verified !== false)
      errors.push('verified must be explicit boolean');
    return errors;
  }
  function createRegistry(entries) {
    var bySlot = Object.create(null), rejected = [], seenIds = Object.create(null);
    (entries || []).forEach(function (e) {
      var errors = validateEntry(e);
      if (e && typeof e.id === 'string') e = Object.assign({}, e, { id: e.id.trim() });
      if (e && e.id && seenIds[e.id]) errors.push('duplicate id: ' + e.id);
      if (errors.length) { rejected.push({ id: e && e.id, errors: errors }); return; }
      seenIds[e.id] = 1;
      (bySlot[e.slot] = bySlot[e.slot] || []).push(Object.freeze(Object.assign({}, e)));
    });
    return {
      rejected: function () { return rejected.slice(); },
      // Per-slot truth: 'real-verified' | 'real-unverified' |
      // 'synthetic-only' | 'gap'. Synthetic never upgrades a slot to real.
      slotStatus: function (slot) {
        var list = bySlot[slot] || [];
        if (list.some(function (e) { return e.kind !== 'synthetic' && e.verified; }))
          return 'real-verified';
        if (list.some(function (e) { return e.kind === 'synthetic' && e.verified === true; }))
          return 'synthetic-only';
        if (list.some(function (e) { return e.kind !== 'synthetic'; }))
          return 'real-unverified';
        return 'gap';
      },
      gaps: function () {
        var self = this;
        return REQUIRED_SLOTS.filter(function (s) {
          return self.slotStatus(s) !== 'real-verified';
        }).map(function (s) { return { slot: s, status: self.slotStatus(s) }; });
      },
      // Playback gate: only a verified real recording is playable as real;
      // synthetic only when explicitly allowed and always labelled.
      // Unverified entries are never returned, even mixed with verified.
      getPlayable: function (slot, opts) {
        var list = bySlot[slot] || [];
        var real = list.find(function (e) { return e.kind !== 'synthetic' && e.verified === true; });
        if (real) return { entry: real, claim: 'real-verified' };
        if (opts && opts.allowSynthetic === true) {
          var syn = list.find(function (e) { return e.kind === 'synthetic' && e.verified === true; });
          if (syn) return { entry: syn, claim: 'synthetic-only' };
        }
        return null;
      },
      // What the UI may claim for a slot; gap/unverified must be shown.
      label: function (slot) {
        var list = bySlot[slot] || [];
        if (list.some(function (e) { return e.kind !== 'synthetic' && e.verified === true; }))
          return '真实录音（已核许可）';
        var hasSyn = list.some(function (e) { return e.kind === 'synthetic' && e.verified === true; });
        var hasUnv = list.some(function (e) { return e.kind !== 'synthetic'; });
        if (hasSyn && hasUnv) return '合成声，非历史录音（另有未核录音不播放）';
        if (hasSyn) return '合成声，非历史录音';
        if (hasUnv) return '录音未核许可/来源，不得称真实录音';
        return '录音缺口，未录制';
      },
    };
  }
  var api = { REQUIRED_SLOTS: REQUIRED_SLOTS, validateEntry: validateEntry,
              createRegistry: createRegistry };
  global.TidalRecordingRegistry = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
