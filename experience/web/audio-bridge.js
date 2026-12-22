// 04 audio bridge v3 (Track B: preserves v2 contract + adds real telemetry
// flight acoustics: altitude, dive airspeed, 460-720m cumulus cloud deck,
// weather precipitation/dust, and continuous 8-biome Afro-Palearctic blend).
//
// Strict non-fabrication contract:
//  - Never calls TidalAudio.setEnvironment() (which fills nulls with fixed defaults).
//  - Every bed & flight-acoustic channel is derived solely from measured
//    WorldState / engine telemetry inputs; any missing, null, or non-finite
//    input yields explicit 0 AND is listed in lastUnknown.
//  - Camera forward uses the single shared Rust/JS convention:
//    yaw=0 faces north (-Z), +yaw turns west (-X).
(function (global) {
  'use strict';

  var CLOUD_BASE_M = 460;
  var CLOUD_TOP_M = 720;
  var CLOUD_PEAK_M = 590;

  // Exact north-to-south flyway latitudes matching experience/engine/src/biome.rs
  var FLYWAY_BIOMES = [
    { slug: 'tundra',   lat: 69.08 },
    { slug: 'finland',  lat: 62.32 },
    { slug: 'wadden',   lat: 53.40 },
    { slug: 'alpine',   lat: 46.50 },
    { slug: 'adriatic', lat: 43.02 },
    { slug: 'levant',   lat: 33.10 },
    { slug: 'egypt',    lat: 31.03 },
    { slug: 'sahel',    lat: 15.20 }
  ];

  function cameraForward(yaw, pitch) { // shared with Rust camera_forward
    var cp = Math.cos(pitch);
    return [-Math.sin(yaw) * cp, Math.sin(pitch), -Math.cos(yaw) * cp];
  }

  function diffVelocity(prev, cur, dtS) {
    if (!prev || !cur || !(dtS > 0) || !isFinite(dtS)) return null;
    var v = [(cur[0] - prev[0]) / dtS, (cur[1] - prev[1]) / dtS, (cur[2] - prev[2]) / dtS];
    return v.every(isFinite) ? v : null;
  }

  function num(v) { return (typeof v === 'number' && isFinite(v)) ? v : null; }
  function clamp01(v) { return Math.min(1, Math.max(0, v)); }
  function smoothstep(edge0, edge1, x) {
    var t = clamp01((x - edge0) / (edge1 - edge0));
    return t * t * (3 - 2 * t);
  }

  // Pure: latitude_deg -> normalized 8-biome continuous weight map.
  // Returns null if latitude is missing/non-finite (never defaults to Finland).
  function biomeWeightsFromLatitude(latDeg) {
    var lat = num(latDeg);
    if (lat === null) return null;
    var w = {
      finland: 0, tundra: 0, adriatic: 0, levant: 0,
      egypt: 0, wadden: 0, alpine: 0, sahel: 0
    };
    if (lat >= FLYWAY_BIOMES[0].lat) {
      w[FLYWAY_BIOMES[0].slug] = 1;
      return w;
    }
    var last = FLYWAY_BIOMES[FLYWAY_BIOMES.length - 1];
    if (lat <= last.lat) {
      w[last.slug] = 1;
      return w;
    }
    for (var i = 0; i < FLYWAY_BIOMES.length - 1; i++) {
      var north = FLYWAY_BIOMES[i];
      var south = FLYWAY_BIOMES[i + 1];
      if (lat <= north.lat && lat >= south.lat) {
        var span = Math.max(1e-4, north.lat - south.lat);
        var t = clamp01((north.lat - lat) / span);
        w[north.slug] = 1 - t;
        w[south.slug] = t;
        return w;
      }
    }
    return w;
  }

  // Pure: WorldState -> {beds, unknown[]}. Preserves v2 contract verbatim:
  // no fixed env constants; every level is a function of a measured input or
  // explicitly 0 + listed in unknown.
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
    var dist = function (d, ref) {
      return (d === null || d < 0) ? null : ref / (ref + Math.max(0, d - ref));
    };
    var beds = {
      ambience: bed('ambience', night === null ? null : 0.35 - 0.15 * night),
      wind_forest: bed('wind_forest', (gust === null || forest === null) ? null : gust * clamp01(forest)),
      wind_grass: bed('wind_grass', (gust === null || grass === null) ? null : gust * 0.7 * clamp01(grass)),
      stream: bed('stream', dist(stream, 2)),
      lake: bed('lake', lake === null ? null : dist(lake, 6) * 0.8),
      waves: bed('waves', null),
      rain: bed('rain', null),
      reverb_send: bed('reverb_send', null)
    };
    unknown.push('bed_lowpass_hz');
    return { beds: beds, unknown: unknown };
  }

  // Pure: real engine telemetry + weather + biome + worldState -> flight &
  // atmospheric acoustics. Missing inputs stay 0 and are flagged in unknown[].
  function flightAcousticsFromTelemetry(telemetry, metrics, weather, biome, worldState) {
    var unknown = [];
    function ch(name, val) {
      if (val === null || !isFinite(val)) { unknown.push(name); return 0; }
      return clamp01(val);
    }

    var agl = num(telemetry && telemetry.agl_m);
    if (agl !== null && agl < 0) agl = null;
    var airspeed = num(telemetry && telemetry.airspeed_mps);
    if (airspeed !== null && airspeed < 0) airspeed = null;
    var worldY = num(metrics && metrics.y);
    var pitch = num(metrics && metrics.pitch);
    var rollDeg = num(telemetry && telemetry.roll_deg);

    // 1. Altitude air thinning & high-altitude wind openness
    var altitudeAir = agl === null ? null : smoothstep(15, 380, agl);

    // 2. Airspeed rush & gravity-assisted dive whistle (16..92 m/s)
    var airspeedRush = airspeed === null ? null : smoothstep(6, 55, airspeed);
    var diveFactor = (airspeed === null)
      ? null
      : smoothstep(32, 84, airspeed) * (pitch !== null ? (0.45 + 0.55 * smoothstep(-0.08, -0.65, pitch)) : 1.0);

    // 3. 460-720m volumetric cumulus cloud deck acoustic envelope (matches sky.wgsl)
    var cloudDensity = null;
    if (worldY !== null) {
      if (worldY <= CLOUD_BASE_M || worldY >= CLOUD_TOP_M) {
        cloudDensity = 0;
      } else if (worldY <= CLOUD_PEAK_M) {
        cloudDensity = smoothstep(CLOUD_BASE_M, CLOUD_PEAK_M, worldY);
      } else {
        cloudDensity = 1 - smoothstep(CLOUD_PEAK_M, CLOUD_TOP_M, worldY);
      }
    }

    // 4. Thermal updraft & wading feedback
    var inThermal = (telemetry && typeof telemetry.in_thermal === 'boolean')
      ? (telemetry.in_thermal ? 1 : 0) : null;
    var wading = (telemetry && typeof telemetry.wading === 'boolean')
      ? (telemetry.wading ? 1 : 0) : null;

    // 5. Weather microclimate (wind, rain/snow signed precip, dust, mist)
    var wxWind = num(weather && weather.wind);
    if (wxWind === null) wxWind = num(metrics && metrics.wind_strength);
    var precip = num(weather && weather.precip);
    var dust = num(weather && weather.dust);
    var mist = (weather && typeof weather.mist === 'boolean') ? (weather.mist ? 1 : 0) : null;

    var rainLevel = precip === null ? null : (precip > 0 ? clamp01(precip) : 0);
    var snowLevel = precip === null ? null : (precip < 0 ? clamp01(-precip) : 0);
    var dustLevel = dust === null ? null : clamp01(dust);

    // 6. Continuous 8-biome weights from real flyway latitude (biome.lat_deg or ws.subject.lat_deg)
    var latDeg = num(biome && biome.lat_deg);
    if (latDeg === null) latDeg = num(worldState && worldState.subject && worldState.subject.lat_deg);
    var biomeWeights = biomeWeightsFromLatitude(latDeg);
    if (biomeWeights === null) {
      unknown.push('biome_weights');
      biomeWeights = {
        finland: 0, tundra: 0, adriatic: 0, levant: 0,
        egypt: 0, wadden: 0, alpine: 0, sahel: 0
      };
    }

    // 7. Dynamic lowpass cutoff driven ONLY by cloud passage / mist / snow damping
    var lowpassHz = null;
    if (cloudDensity !== null || mist !== null || snowLevel !== null) {
      var damp = Math.max(
        (cloudDensity || 0) * 0.85,
        (mist || 0) * 0.35,
        (snowLevel || 0) * 0.25
      );
      // 18000 Hz clear air -> ~2400 Hz deep inside 460-720m cumulus deck
      lowpassHz = Math.round(18000 * Math.pow(2400 / 18000, clamp01(damp)));
    } else {
      unknown.push('lowpass_hz');
    }

    var isNight = (worldState && worldState.sun && typeof worldState.sun.is_night === 'boolean')
      ? (worldState.sun.is_night ? 1 : 0) : null;
    if (isNight === null) unknown.push('night_factor');

    // V34/V36: Above-cloud thinness (720m -> 2600m ceiling), barrier massif ridge shear, orographic lift & bank pan
    var aboveCloudThinness = worldY === null ? null : clamp01((worldY - CLOUD_TOP_M) / 1480);
    var camX = num(metrics && metrics.x);
    var camZ = num(metrics && metrics.z);
    var radialM = (camX !== null && camZ !== null) ? Math.hypot(camX, camZ) : null;
    var ridgeProximity = (radialM === null || worldY === null)
      ? null
      : clamp01((radialM - 740) / 1200) * clamp01((worldY - 140) / 380);
    var orographicLift = (inThermal === null || radialM === null)
      ? null
      : (inThermal > 0.5 && radialM >= 740 ? 1 : 0);
    var bankPan = rollDeg === null ? 0 : Math.max(-1, Math.min(1, rollDeg / 45));

    return {
      altitude_air: ch('altitude_air', altitudeAir),
      above_cloud_thinness: ch('above_cloud_thinness', aboveCloudThinness),
      ridge_proximity: ch('ridge_proximity', ridgeProximity),
      orographic_lift: ch('orographic_lift', orographicLift),
      bank_pan: bankPan,
      airspeed_rush: ch('airspeed_rush', airspeedRush),
      dive_whistle: ch('dive_whistle', diveFactor),
      cloud_density: ch('cloud_density', cloudDensity),
      thermal_hum: ch('thermal_hum', inThermal),
      wading_splash: ch('wading_splash', wading),
      weather_wind: ch('weather_wind', wxWind === null ? null : wxWind / 2.2),
      precip_rain: ch('precip_rain', rainLevel),
      precip_snow: ch('precip_snow', snowLevel),
      dust_hiss: ch('dust_hiss', dustLevel),
      mist_damp: ch('mist_damp', mist),
      bank_intensity: ch('bank_intensity', rollDeg === null ? null : Math.abs(rollDeg) / 45),
      night_factor: isNight === null ? 0 : isNight,
      lowpass_hz: lowpassHz,
      biome_weights: biomeWeights,
      unknown: unknown
    };
  }

  var prevCam = null, prevBird = null, prevBirdT = 0, prevT = 0, prevOriginEpoch = null, unlocked = false;
  var lastUnknown = [], lastVelUnknown = false, lastAcoustics = null;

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
    if (!el || typeof el.addEventListener !== 'function') return;
    var once = function () {
      unlock().then(function (ok) {
        if (ok && typeof el.removeEventListener === 'function') {
          el.removeEventListener('pointerdown', once);
          el.removeEventListener('keydown', once);
        }
      });
    };
    el.addEventListener('pointerdown', once);
    el.addEventListener('keydown', once);
  }

  function sync(metrics, snapshot, worldState, nowMs, extras) {
    if (!global.TidalAudio || !metrics) return;
    if (unlocked && global.TidalAudio.state && global.TidalAudio.state !== 'running')
      unlocked = false;

    // Reset finite-difference velocity history on floating-origin re-anchor
    var epoch = worldState && typeof worldState.origin_epoch === 'number' ? worldState.origin_epoch : null;
    if (epoch !== null && prevOriginEpoch !== null && epoch !== prevOriginEpoch) {
      prevCam = null; prevBird = null; prevBirdT = 0; prevT = 0;
    }
    if (epoch !== null) prevOriginEpoch = epoch;

    var cam = [metrics.x, metrics.y, metrics.z];
    var dt = prevT ? (nowMs - prevT) / 1000 : 0;
    var camVel = diffVelocity(prevCam, cam, dt);
    lastVelUnknown = camVel === null;
    if (typeof global.TidalAudio.setListener === 'function') {
      global.TidalAudio.setListener(cam, cameraForward(metrics.yaw, metrics.pitch),
                                    [0, 1, 0], camVel);
    }

    var out = bedsFromWorldState(worldState);
    var combinedUnknown = out.unknown.slice();
    if (typeof global.TidalAudio.setBeds === 'function') {
      global.TidalAudio.setBeds(out.beds); // never setEnvironment (fixed defaults)
    }

    if (extras && typeof global.TidalAudio.setFlightAcoustics === 'function') {
      var ac = flightAcousticsFromTelemetry(
        extras.telemetry || extras.flightTelemetry || null,
        metrics,
        extras.weather || null,
        extras.biome || extras.activeBiome || null,
        worldState
      );
      lastAcoustics = ac;
      for (var i = 0; i < ac.unknown.length; i++) {
        if (combinedUnknown.indexOf(ac.unknown[i]) < 0) combinedUnknown.push(ac.unknown[i]);
      }
      global.TidalAudio.setFlightAcoustics(ac);
    } else {
      lastAcoustics = null;
    }
    lastUnknown = combinedUnknown;

    if (snapshot && snapshot.motion_playing && snapshot.motion_phase != null) {
      if (sync._lastPhase != null && snapshot.motion_phase < sync._lastPhase) {
        var bird = Array.isArray(snapshot.bird_pos_local) ? snapshot.bird_pos_local : null;
        var evtT = typeof snapshot.motion_utc_ms === 'number' ? snapshot.motion_utc_ms : null;
        var birdVel = bird ? diffVelocity(prevBird, bird,
          (evtT != null && prevBirdT) ? (evtT - prevBirdT) / 1000 : 0) : null;
        if (bird && typeof global.TidalAudio.emit === 'function') {
          global.TidalAudio.emit('wing_flap', { pos: bird, vel: birdVel, occlusion: null });
        }
        if (bird && evtT != null) { prevBird = bird; prevBirdT = evtT; }
      }
      sync._lastPhase = snapshot.motion_phase;
    } else {
      sync._lastPhase = null;
    }
    prevCam = cam;
    prevT = nowMs;
  }

  function reset() {
    prevCam = null; prevBird = null; prevBirdT = 0; prevT = 0;
    prevOriginEpoch = null;
    sync._lastPhase = null;
    lastUnknown = [];
    lastAcoustics = null;
  }

  var api = {
    CLOUD_BASE_M: CLOUD_BASE_M,
    CLOUD_TOP_M: CLOUD_TOP_M,
    FLYWAY_BIOMES: FLYWAY_BIOMES,
    reset: reset,
    cameraForward: cameraForward,
    diffVelocity: diffVelocity,
    biomeWeightsFromLatitude: biomeWeightsFromLatitude,
    bedsFromWorldState: bedsFromWorldState,
    flightAcousticsFromTelemetry: flightAcousticsFromTelemetry,
    unlock: unlock,
    installUnlock: installUnlock,
    sync: sync,
    get lastUnknown() { return lastUnknown.slice(); },
    get lastVelUnknown() { return lastVelUnknown; },
    get lastAcoustics() { return lastAcoustics; },
    get unlocked() { return unlocked; }
  };
  global.TidalAudioBridge = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
