// 04 audio bridge v2 (supersedes first-cut bridge). Web Audio only.
// Contract verified by reading audio.js (not executing repo code):
//  - TidalAudio.unlock() is async and returns ctx.state (a STRING such as
//    'running'), never boolean true. v1 latched only on ===true, so the
//    gesture listener never latched. v2 accepts 'running' or true.
//  - TidalAudio.setEnvironment() fills nulls with FIXED defaults via ??
//    (forest .6 / grass .8 / stream 8 / lake 120 / sea 4000 / wind 3) and
//    reads wind_speed_ms while WorldState sends wind_speed_mps. Calling it
//    would reintroduce fixed parameters, so v2 NEVER calls setEnvironment:
//    it computes bed levels itself from WorldState and calls setBeds().
//    Unknown input -> that bed is 0 AND listed in lastUnknown (explicit,
//    not a measurement, not stale). setBeds ignores undefined keys, so
//    every known bed key is always sent explicitly.
//  - setListener(pos,fwd,up,vel): vel null becomes [0,0,0] inside audio.js;
//    v2 passes null only when velocity is truly unknown and flags it.
(function (global) {
  'use strict';
  // Sign conventions (do not mix): camera yaw=0 faces north (-Z south axis),
  // +yaw turns toward west; sun azimuth (sky_lighting) is clockwise from
  // north. They run opposite directions by design; convert, never equate.
  function cameraForward(yaw, pitch) { // shared with Rust camera_forward
    var cp = Math.cos(pitch);
    return [-Math.sin(yaw) * cp, Math.sin(pitch), -Math.cos(yaw) * cp];
  }
  function diffVelocity(prev, cur, dtS) {
    if (!prev || !cur || !(dtS > 0) || !isFinite(dtS)) return null;
    var v = [(cur[0]-prev[0])/dtS, (cur[1]-prev[1])/dtS, (cur[2]-prev[2])/dtS];
    return v.every(isFinite) ? v : null;
  }
  function num(v) { return (typeof v === 'number' && isFinite(v)) ? v : null; }
  function clamp01(v) { return Math.min(1, Math.max(0, v)); }
  // Pure: WorldState -> {beds, unknown[]}. No fixed env constants: every
  // level is a function of a measured input or explicitly 0+unknown.
  function bedsFromWorldState(ws) {
    var env = (ws && ws.env) || {};
    var wind = num(env.wind_speed_mps), forest = num(env.forest_cover),
        grass = num(env.grass_cover), stream = num(env.stream_dist_m),
        lake = num(env.lake_dist_m);
    var night = (ws && ws.sun && typeof ws.sun.is_night === 'boolean')
      ? (ws.sun.is_night ? 1 : 0) : null;
    var unknown = [];
    var gust = wind === null ? null : 0.15 + 0.85 * clamp01(wind / 14);
    function bed(name, value) {
      if (value === null) { unknown.push(name); return 0; }
      return clamp01(value);
    }
    var dist = function (d, ref) { return (d === null || d < 0) ? null : ref / (ref + Math.max(0, d - ref)); }; // negative distance = bad data -> unknown
    var beds = {
      ambience: bed('ambience', night === null ? null : 0.35 - 0.15 * night),
      wind_forest: bed('wind_forest', (gust === null || forest === null) ? null : gust * clamp01(forest)),
      wind_grass: bed('wind_grass', (gust === null || grass === null) ? null : gust * 0.7 * clamp01(grass)),
      stream: bed('stream', dist(stream, 2)),
      lake: bed('lake', lake === null ? null : dist(lake, 6) * 0.8),
      // sea/rain/indoor are not in WorldState v1: unknown, never defaulted.
      waves: bed('waves', null), rain: bed('rain', null),
      reverb_send: bed('reverb_send', null)
      // bed_lowpass_hz omitted: no WorldState driver. Verified in audio.js:
      // bedFilter starts at 18000 Hz (open), so omission = no muffling,
      // not a stale indoor value. Sending null would coerce to 0 Hz.
    };
    unknown.push('bed_lowpass_hz');
    return { beds: beds, unknown: unknown };
  }
  var prevCam = null, prevBird = null, prevBirdT = 0, prevT = 0, unlocked = false;
  var lastUnknown = [], lastVelUnknown = false;
  function unlock() {
    if (unlocked) return Promise.resolve(true);
    if (!global.TidalAudio || !global.TidalAudio.unlock) return Promise.resolve(false);
    return Promise.resolve(global.TidalAudio.unlock()).then(function (r) {
      if (r !== true && r !== 'running') return false; // audio.js returns ctx.state
      unlocked = true;
      if (global.TidalAudio.showPanel) global.TidalAudio.showPanel();
      return true;
    }).catch(function () { return false; });
  }
  function installUnlock(target) {
    var el = target || global;
    var once = function () {
      unlock().then(function (ok) {
        if (ok) { el.removeEventListener('pointerdown', once); el.removeEventListener('keydown', once); }
      });
    };
    el.addEventListener('pointerdown', once);
    el.addEventListener('keydown', once);
  }
  function sync(metrics, snapshot, worldState, nowMs) {
    if (!global.TidalAudio || !metrics) return;
    // Context can suspend after unlock (OS interruption): unlatch so the
    // next gesture re-unlocks instead of staying silently dead.
    if (unlocked && global.TidalAudio.state && global.TidalAudio.state !== 'running')
      unlocked = false;
    var cam = [metrics.x, metrics.y, metrics.z];
    var dt = prevT ? (nowMs - prevT) / 1000 : 0;
    var camVel = diffVelocity(prevCam, cam, dt);
    lastVelUnknown = camVel === null;
    global.TidalAudio.setListener(cam, cameraForward(metrics.yaw, metrics.pitch),
                                  [0, 1, 0], camVel);
    var out = bedsFromWorldState(worldState);
    lastUnknown = out.unknown;
    global.TidalAudio.setBeds(out.beds); // never setEnvironment (fixed defaults)
    if (snapshot && snapshot.motion_playing && snapshot.motion_phase != null) {
      if (sync._lastPhase != null && snapshot.motion_phase < sync._lastPhase) {
        var bird = Array.isArray(snapshot.bird_pos_local) ? snapshot.bird_pos_local : null;
        var evtT = typeof snapshot.motion_utc_ms === 'number' ? snapshot.motion_utc_ms : null;
        var birdVel = bird ? diffVelocity(prevBird, bird,
          (evtT != null && prevBirdT) ? (evtT - prevBirdT) / 1000 : 0) : null;
        // No bird position -> no spatial emit; never fabricate from camera.
        if (bird) global.TidalAudio.emit('wing_flap',
          { pos: bird, vel: birdVel, occlusion: null });
        if (bird && evtT != null) { prevBird = bird; prevBirdT = evtT; }
      }
      sync._lastPhase = snapshot.motion_phase;
    } else sync._lastPhase = null;
    prevCam = cam; prevT = nowMs;
  }
  function reset() { prevCam = null; prevBird = null; prevBirdT = 0; prevT = 0;
                     sync._lastPhase = null; lastUnknown = []; }
  var api = { reset: reset, cameraForward: cameraForward, diffVelocity: diffVelocity,
              bedsFromWorldState: bedsFromWorldState, unlock: unlock,
              installUnlock: installUnlock, sync: sync,
              get lastUnknown() { return lastUnknown.slice(); },
              get lastVelUnknown() { return lastVelUnknown; },
              get unlocked() { return unlocked; } };
  global.TidalAudioBridge = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
