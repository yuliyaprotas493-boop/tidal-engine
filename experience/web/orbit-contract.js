// 01/10b C3 (seventh cut): earth-entry DOM <-> desktop orbit/yaw
// contract. Desktop head 91beca4 exposes set_replay_orbit(yaw,
// elevation, zoom), Follow-only (read-only check 2026-12-21, no repo
// code run). This pure contract clamps/wraps inputs, gates by stage,
// separates drag from button click, and reset never changes stage.
// Yaw sign / elevation direction are NOT asserted here: they need
// live browser measurement after clone confirmation (unknown until
// then, never guessed). Dragging must not unlock audio; only an
// explicit play gesture does (audio-bridge owns unlock).
(function (global) {
  'use strict';
  var LIMITS = Object.freeze({
    elevationMin: -1.2, elevationMax: 1.2, // rad, contract clamp
    zoomMin: 0.5, zoomMax: 4, dragThresholdPx: 6,
  });
  function finite(v) { return typeof v === 'number' && isFinite(v); }
  function wrapYaw(yaw) {
    if (!finite(yaw)) return null;
    var y = yaw % (2 * Math.PI);
    if (y > Math.PI) y -= 2 * Math.PI;
    if (y <= -Math.PI) y += 2 * Math.PI;
    return y;
  }
  function clamp(v, lo, hi) { return Math.min(hi, Math.max(lo, v)); }
  // Normalise an orbit request; null = reject with zero side effects.
  function normaliseOrbit(req, stage) {
    if (stage !== 'follow') return null; // Follow-only gate
    req = req || {};
    var yaw = wrapYaw(req.yaw);
    if (yaw === null || !finite(req.elevation) || !finite(req.zoom))
      return null;
    return { yaw: yaw,
             elevation: clamp(req.elevation, LIMITS.elevationMin,
                              LIMITS.elevationMax),
             zoom: clamp(req.zoom, LIMITS.zoomMin, LIMITS.zoomMax),
             yawSignVerified: false };
  }
  // Pointer sequence classification: movement under threshold is a
  // click (buttons work), at/over is a drag (orbit, no button fire).
  function classifyPointer(dx, dy, maxDisp) {
    if (!finite(dx) || !finite(dy)) return 'invalid';
    var d = Math.hypot(dx, dy);
    if (maxDisp != null) {
      if (!finite(maxDisp) || maxDisp < 0) return 'invalid';
      d = Math.max(d, maxDisp); // drag-out-and-back is still a drag
    }
    return d >= LIMITS.dragThresholdPx ? 'drag' : 'click';
  }
  // Apply through injected setter only when normalised; returns the
  // applied orbit or null. Stage/subject are never mutated here.
  function applyOrbit(req, stage, setter) {
    var o = normaliseOrbit(req, stage);
    if (!o || typeof setter !== 'function') return null;
    setter(o.yaw, o.elevation, o.zoom);
    return o;
  }
  function resetOrbit(stage, setter) {
    return applyOrbit({ yaw: 0, elevation: 0, zoom: 1 }, stage, setter);
  }
  var api = { LIMITS: LIMITS, wrapYaw: wrapYaw,
              normaliseOrbit: normaliseOrbit,
              classifyPointer: classifyPointer,
              applyOrbit: applyOrbit, resetOrbit: resetOrbit };
  global.TidalOrbitContract = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
