// Track B: Procedural Spatial Soundscape (Web Audio API, zero external assets).
// Explicitly labelled synthetic ("合成声景 · 非真实录音") per docs/WORLD_STATE.md.
// Implements the window.TidalAudio contract consumed by audio-bridge.js:
//   unlock() -> Promise<AudioContextState | 'unavailable'>
//   setListener(pos, fwd, up, vel)
//   setBeds(beds)
//   setFlightAcoustics(acoustics)
//   emit('wing_flap', { pos, vel, occlusion })
//   setMuted(bool) / isMuted() / pause() / resume()
// Zero fixed environmental defaults: before data arrives all gains start at 0.
(function (global) {
  'use strict';

  // Acoustic character signatures for the 8 Afro-Palearctic flyway biomes
  // (purely spectral synthesis descriptors, driven ONLY by live biome_weights).
  var BIOME_PROFILES = {
    finland:  { windFreq: 310, windQ: 1.1, waterGain: 0.24, surfFreq: 260, airyGain: 0.14, warmDrone: 0.04 },
    tundra:   { windFreq: 540, windQ: 2.2, waterGain: 0.08, surfFreq: 340, airyGain: 0.26, warmDrone: 0.00 },
    wadden:   { windFreq: 360, windQ: 1.3, waterGain: 0.30, surfFreq: 210, airyGain: 0.16, warmDrone: 0.02 },
    alpine:   { windFreq: 490, windQ: 2.6, waterGain: 0.06, surfFreq: 420, airyGain: 0.22, warmDrone: 0.08 },
    adriatic: { windFreq: 390, windQ: 1.2, waterGain: 0.34, surfFreq: 320, airyGain: 0.15, warmDrone: 0.03 },
    levant:   { windFreq: 440, windQ: 1.8, waterGain: 0.05, surfFreq: 290, airyGain: 0.18, warmDrone: 0.06 },
    egypt:    { windFreq: 240, windQ: 1.6, waterGain: 0.04, surfFreq: 190, airyGain: 0.22, warmDrone: 0.12 },
    sahel:    { windFreq: 280, windQ: 1.4, waterGain: 0.09, surfFreq: 220, airyGain: 0.20, warmDrone: 0.10 }
  };

  function clamp01(v) { return Math.min(1, Math.max(0, typeof v === 'number' && isFinite(v) ? v : 0)); }

  // Pure: blend 8 biome acoustic descriptors using normalized weights.
  // Returns zeroed target if total weight is 0 (unknown latitude -> silence).
  function blendBiomeAcousticTarget(weights) {
    var total = 0;
    var out = { windFreq: 0, windQ: 0, waterGain: 0, surfFreq: 0, airyGain: 0, warmDrone: 0, activeWeight: 0 };
    if (!weights || typeof weights !== 'object') return out;
    var keys = Object.keys(BIOME_PROFILES);
    for (var i = 0; i < keys.length; i++) {
      var k = keys[i];
      var wt = clamp01(weights[k]);
      if (wt <= 0) continue;
      var p = BIOME_PROFILES[k];
      total += wt;
      out.windFreq += p.windFreq * wt;
      out.windQ += p.windQ * wt;
      out.waterGain += p.waterGain * wt;
      out.surfFreq += p.surfFreq * wt;
      out.airyGain += p.airyGain * wt;
      out.warmDrone += p.warmDrone * wt;
    }
    if (total > 0) {
      out.windFreq /= total;
      out.windQ /= total;
      out.waterGain /= total;
      out.surfFreq /= total;
      out.airyGain /= total;
      out.warmDrone /= total;
      out.activeWeight = clamp01(total);
    }
    return out;
  }

  function createSoundscape(opts) {
    opts = opts || {};
    var AudioCtxCtor = opts.AudioContext || global.AudioContext || global.webkitAudioContext || null;
    var ctx = null;
    var master = null, masterFilter = null;
    var nodes = null;
    var muted = opts.startMuted === true;
    var paused = false;
    var unavailable = !AudioCtxCtor;
    var lastError = null;
    var listenerPos = [0, 0, 0];

    function setParam(param, value, tc) {
      if (!param || !ctx || !isFinite(value)) return;
      var t = ctx.currentTime || 0;
      if (typeof param.setTargetAtTime === 'function') {
        param.setTargetAtTime(value, t, tc || 0.18);
      } else {
        param.value = value;
      }
    }

    function makePinkNoiseBuffer(audioCtx, seconds) {
      var sr = audioCtx.sampleRate || 44100;
      var len = Math.max(1024, Math.floor(sr * (seconds || 3)));
      var buf = audioCtx.createBuffer(1, len, sr);
      var data = buf.getChannelData(0);
      var b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
      var seed = 0x1234567;
      for (var i = 0; i < len; i++) {
        // Deterministic LCG for reproducible acoustic texture
        seed = (seed * 1664525 + 1013904223) >>> 0;
        var w = (seed / 0xffffffff) * 2 - 1;
        b0 = 0.99886 * b0 + w * 0.0555179;
        b1 = 0.99332 * b1 + w * 0.0750759;
        b2 = 0.96900 * b2 + w * 0.1538520;
        b3 = 0.86650 * b3 + w * 0.3104856;
        b4 = 0.55000 * b4 + w * 0.5329522;
        b5 = -0.7616 * b5 - w * 0.0168980;
        data[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.045;
        b6 = w * 0.115926;
      }
      return buf;
    }

    function buildGraph() {
      if (nodes || !ctx) return;
      master = ctx.createGain();
      master.gain.value = 0;
      masterFilter = ctx.createBiquadFilter();
      masterFilter.type = 'lowpass';
      masterFilter.frequency.value = 18000;
      masterFilter.Q.value = 0.65;
      masterFilter.connect(master);
      var stereoPan = typeof ctx.createStereoPanner === 'function' ? ctx.createStereoPanner() : null;
      if (stereoPan) { stereoPan.pan.value = 0; master.connect(stereoPan); stereoPan.connect(ctx.destination); }
      else { master.connect(ctx.destination); }

      var pink = makePinkNoiseBuffer(ctx, 3);
      function noiseLayer(filterType, freq, q) {
        var src = ctx.createBufferSource();
        src.buffer = pink;
        src.loop = true;
        var filt = ctx.createBiquadFilter();
        filt.type = filterType;
        filt.frequency.value = freq;
        filt.Q.value = q;
        var gain = ctx.createGain();
        gain.gain.value = 0; // strictly 0 until real data arrives
        src.connect(filt);
        filt.connect(gain);
        gain.connect(masterFilter);
        src.start();
        return { src: src, filt: filt, gain: gain };
      }

      var biomeWind = noiseLayer('bandpass', 320, 1.2);
      var waterBed = noiseLayer('lowpass', 260, 0.7);
      var diveAir = noiseLayer('bandpass', 720, 1.9);
      var cloudMist = noiseLayer('bandpass', 980, 0.8);
      var precipLayer = noiseLayer('highpass', 1800, 0.7);
      var warmBed = noiseLayer('lowpass', 150, 0.9);
      var ridgeLayer = noiseLayer('bandpass', 580, 2.4);
      var cascadeLayer = noiseLayer('bandpass', 620, 0.78);
      var cascadePan = (typeof ctx.createStereoPanner === 'function') ? ctx.createStereoPanner() : null;
      if (cascadePan) {
        try { cascadeLayer.gain.disconnect(); cascadeLayer.gain.connect(cascadePan); cascadePan.connect(masterFilter); } catch (_) {}
      }

      // Gentle slow LFO on water shore rhythm
      var lfo = ctx.createOscillator();
      lfo.frequency.value = 0.14;
      var lfoGain = ctx.createGain();
      lfoGain.gain.value = 0.018;
      lfo.connect(lfoGain);
      lfoGain.connect(waterBed.gain.gain);
      lfo.start();

      nodes = {
        stereoPan: stereoPan,
        biomeWind: biomeWind,
        waterBed: waterBed,
        diveAir: diveAir,
        cloudMist: cloudMist,
        precipLayer: precipLayer,
        warmBed: warmBed,
        ridgeLayer: ridgeLayer,
        cascadeLayer: cascadeLayer,
        cascadePan: cascadePan,
        lfo: lfo
      };
    }

    function applyMasterGain() {
      if (!master || !ctx) return;
      var target = (muted || paused) ? 0 : 0.62;
      setParam(master.gain, target, 0.22);
    }

    function unlock() {
      if (unavailable) return Promise.resolve('unavailable');
      try {
        if (!ctx) {
          ctx = new AudioCtxCtor();
          buildGraph();
        }
        var p = (ctx.state === 'suspended' && typeof ctx.resume === 'function')
          ? Promise.resolve(ctx.resume())
          : Promise.resolve();
        return p.then(function () {
          applyMasterGain();
          return ctx.state || 'running';
        }).catch(function (err) {
          lastError = String(err && err.message || err);
          return ctx ? (ctx.state || 'suspended') : 'unavailable';
        });
      } catch (err) {
        lastError = String(err && err.message || err);
        unavailable = true;
        return Promise.resolve('unavailable');
      }
    }

    function setListener(pos, fwd, up) {
      if (Array.isArray(pos) && pos.length === 3) listenerPos = pos.slice();
      if (!ctx || !ctx.listener) return;
      var l = ctx.listener;
      if (Array.isArray(pos) && pos.length === 3 && pos.every(isFinite)) {
        if (l.positionX) {
          setParam(l.positionX, pos[0], 0.05);
          setParam(l.positionY, pos[1], 0.05);
          setParam(l.positionZ, pos[2], 0.05);
        } else if (typeof l.setPosition === 'function') {
          l.setPosition(pos[0], pos[1], pos[2]);
        }
      }
      if (Array.isArray(fwd) && Array.isArray(up) && fwd.every(isFinite) && up.every(isFinite)) {
        if (l.forwardX) {
          setParam(l.forwardX, fwd[0], 0.05);
          setParam(l.forwardY, fwd[1], 0.05);
          setParam(l.forwardZ, fwd[2], 0.05);
          setParam(l.upX, up[0], 0.05);
          setParam(l.upY, up[1], 0.05);
          setParam(l.upZ, up[2], 0.05);
        } else if (typeof l.setOrientation === 'function') {
          l.setOrientation(fwd[0], fwd[1], fwd[2], up[0], up[1], up[2]);
        }
      }
    }

    function setBeds(beds) {
      if (!nodes || !beds) return;
      // Only modulate from explicit WorldState bed values (0 when unknown)
      var wsWind = clamp01((beds.wind_forest || 0) * 0.7 + (beds.wind_grass || 0) * 0.5);
      var wsWater = clamp01((beds.stream || 0) * 0.6 + (beds.lake || 0) * 0.8 + (beds.waves || 0));
      if (wsWind > 0) setParam(nodes.biomeWind.gain.gain, wsWind * 0.35, 0.3);
      if (wsWater > 0) setParam(nodes.waterBed.gain.gain, wsWater * 0.28, 0.35);
    }

    function setFlightAcoustics(ac) {
      if (!nodes || !ac) return;
      var b = blendBiomeAcousticTarget(ac.biome_weights);
      if (nodes.stereoPan && typeof ac.bank_pan === 'number' && isFinite(ac.bank_pan)) {
        setParam(nodes.stereoPan.pan, Math.max(-0.45, Math.min(0.45, ac.bank_pan * 0.45)), 0.25);
      }
      var thinness = clamp01(ac.above_cloud_thinness || 0);
      var ridgeShear = clamp01(ac.ridge_proximity || 0);
      var orographicLift = clamp01(ac.orographic_lift || 0);
      var altScale = (1 - 0.55 * clamp01(ac.altitude_air)) * (1 - 0.42 * thinness);
      var nightCalm = 1 - 0.22 * clamp01(ac.night_factor);

      // 1. Biome + microclimate wind bed (0 if both biome & weather unknown)
      var windEnergy = clamp01(b.activeWeight * (0.14 + 0.36 * ac.weather_wind + 0.18 * ac.altitude_air)) * nightCalm;
      if (b.activeWeight > 0) {
        var sm = ac.season_mod || null;
        var smWind = (sm && typeof sm.windFreqMul === 'number' && isFinite(sm.windFreqMul)) ? sm.windFreqMul : 1;
        setParam(nodes.biomeWind.filt.frequency, b.windFreq * smWind * (0.85 + 0.55 * ac.weather_wind + 0.35 * ac.altitude_air), 0.35);
        setParam(nodes.biomeWind.filt.Q, Math.max(0.7, b.windQ), 0.35);
      }
      setParam(nodes.biomeWind.gain.gain, windEnergy * 0.55, 0.30);

      // 2. Water / shore / wading bed (fades out cleanly as bird climbs high)
      var waterEnergy = clamp01((b.waterGain * altScale) + ac.wading_splash * 0.32) * nightCalm;
      if (b.activeWeight > 0) setParam(nodes.waterBed.filt.frequency, b.surfFreq, 0.4);
      setParam(nodes.waterBed.gain.gain, waterEnergy * 0.48, 0.35);

      // 3. Airspeed rush + rapid dive whistle (visceral dive sensation)
      var diveEnergy = clamp01(ac.airspeed_rush * 0.38 + ac.dive_whistle * 0.62 + ac.bank_intensity * 0.12);
      setParam(nodes.diveAir.filt.frequency, 280 + ac.airspeed_rush * 620 + ac.dive_whistle * 740, 0.14);
      setParam(nodes.diveAir.filt.Q, 1.1 + ac.dive_whistle * 2.1, 0.18);
      setParam(nodes.diveAir.gain.gain, diveEnergy * 0.46, 0.16);

      // 4. 460-720m cumulus cloud deck humidity hiss & barometric lowpass muffle
      setParam(nodes.cloudMist.gain.gain, clamp01(ac.cloud_density) * 0.30, 0.25);
      var lp = (typeof ac.lowpass_hz === 'number' && isFinite(ac.lowpass_hz)) ? ac.lowpass_hz : 18000;
      setParam(masterFilter.frequency, Math.max(1800, Math.min(18000, lp)), 0.28);

      // 5. Weather precipitation (rain crispness / snow soft hiss / desert dust)
      var pxEnergy = clamp01(ac.precip_rain * 0.55 + ac.precip_snow * 0.22 + ac.dust_hiss * 0.40);
      var pxFreq = ac.dust_hiss > ac.precip_rain ? 850 : (ac.precip_snow > ac.precip_rain ? 1400 : 2400);
      setParam(nodes.precipLayer.filt.frequency, pxFreq, 0.3);
      setParam(nodes.precipLayer.gain.gain, pxEnergy * 0.36, 0.28);

      // 6. Thermal updraft & desert/alpine low-frequency resonance
      var smWarm = (ac.season_mod && typeof ac.season_mod.warmthMul === 'number' && isFinite(ac.season_mod.warmthMul)) ? ac.season_mod.warmthMul : 1;
      var warmEnergy = clamp01(b.warmDrone * b.activeWeight * smWarm + ac.thermal_hum * 0.34) * (1 - 0.35 * thinness);
      setParam(nodes.warmBed.gain.gain, warmEnergy * 0.42, 0.35);

      // 7. V36 Orographic ridge-lift & massif wind-shear shimmer (strictly 0 when unknown)
      if (nodes.ridgeLayer) {
        var ridgeEnergy = clamp01(orographicLift * 0.55 + ridgeShear * 0.32);
        setParam(nodes.ridgeLayer.filt.frequency, 480 + orographicLift * 360 + ridgeShear * 220, 0.20);
        setParam(nodes.ridgeLayer.filt.Q, 1.8 + orographicLift * 1.4, 0.22);
        setParam(nodes.ridgeLayer.gain.gain, ridgeEnergy * 0.34, 0.22);
      }
    }

    function setCascadeAcoustics(c) {
      if (!nodes || !nodes.cascadeLayer || !ctx) return;
      var intens = (c && typeof c.intensity === 'number' && isFinite(c.intensity)) ? clamp01(c.intensity) : 0;
      var ice = !!(c && c.icefall);
      setParam(nodes.cascadeLayer.filt.frequency, ice ? 1480 : (540 + intens * 280), 0.28);
      setParam(nodes.cascadeLayer.filt.Q, ice ? 1.85 : 0.78, 0.28);
      setParam(nodes.cascadeLayer.gain.gain, (ice ? 0.08 : 0.26) * intens, 0.25);
      if (nodes.cascadePan && nodes.cascadePan.pan) {
        var cp = (c && typeof c.pan === 'number' && isFinite(c.pan)) ? Math.max(-0.85, Math.min(0.85, c.pan)) : 0;
        setParam(nodes.cascadePan.pan, cp, 0.22);
      }
    }

    function emit(kind, payload) {
      if (!ctx || !master || muted || paused) return;
      if (kind === 'cloud_break') {
        try {
          var t0 = ctx.currentTime || 0;
          var src = ctx.createBufferSource();
          src.buffer = makePinkNoiseBuffer(ctx, 0.75);
          var hp = ctx.createBiquadFilter();
          hp.type = 'bandpass';
          hp.frequency.setValueAtTime(620, t0);
          hp.frequency.exponentialRampToValueAtTime(2200, t0 + 0.55);
          hp.Q.value = 1.2;
          var g = ctx.createGain();
          g.gain.setValueAtTime(0.001, t0);
          g.gain.linearRampToValueAtTime(0.16, t0 + 0.08);
          g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.65);
          src.connect(hp);
          hp.connect(g);
          g.connect(masterFilter);
          src.start(t0);
          src.stop(t0 + 0.68);
        } catch (_) {}
        return;
      }
      if (kind === 'discovery_chime') {
        try {
          var tc = ctx.currentTime || 0;
          var baseHz = (payload && typeof payload.freqHz === 'number' && isFinite(payload.freqHz)) ? payload.freqHz : 528;
          var ratios = [1, 1.5, 2.004];
          for (var ri = 0; ri < ratios.length; ri++) {
            var o = ctx.createOscillator();
            o.type = 'sine';
            o.frequency.setValueAtTime(baseHz * ratios[ri], tc);
            var og = ctx.createGain();
            var peak = ri === 0 ? 0.065 : (ri === 1 ? 0.036 : 0.018);
            og.gain.setValueAtTime(0.0005, tc);
            og.gain.linearRampToValueAtTime(peak, tc + 0.09 + ri * 0.03);
            og.gain.exponentialRampToValueAtTime(0.0005, tc + 1.65 + ri * 0.25);
            o.connect(og);
            og.connect(masterFilter);
            o.start(tc);
            o.stop(tc + 2.0);
          }
        } catch (_) {}
        return;
      }
      if (kind === 'flock_takeoff_wave') {
        try {
          var tw = ctx.currentTime || 0;
          var count = Math.min(8, Math.max(4, (payload && payload.count) || 6));
          for (var wi = 0; wi < count; wi++) {
            var dt = wi * 0.075 + (wi % 2) * 0.025;
            var wo = ctx.createOscillator();
            wo.type = 'triangle';
            wo.frequency.setValueAtTime(128 + (wi % 3) * 18, tw + dt);
            wo.frequency.exponentialRampToValueAtTime(50, tw + dt + 0.19);
            var wg = ctx.createGain();
            wg.gain.setValueAtTime(0.001, tw + dt);
            wg.gain.linearRampToValueAtTime(0.095, tw + dt + 0.03);
            wg.gain.exponentialRampToValueAtTime(0.001, tw + dt + 0.22);
            wo.connect(wg);
            wg.connect(masterFilter);
            wo.start(tw + dt);
            wo.stop(tw + dt + 0.24);
          }
          // Urgent goose alarm double-honk harmonic
          var ho = ctx.createOscillator();
          ho.type = 'sawtooth';
          ho.frequency.setValueAtTime(420, tw + 0.05);
          ho.frequency.linearRampToValueAtTime(510, tw + 0.18);
          ho.frequency.linearRampToValueAtTime(380, tw + 0.34);
          var hf = ctx.createBiquadFilter();
          hf.type = 'bandpass'; hf.frequency.value = 920; hf.Q.value = 3.2;
          var hg = ctx.createGain();
          hg.gain.setValueAtTime(0.001, tw + 0.05);
          hg.gain.linearRampToValueAtTime(0.055, tw + 0.09);
          hg.gain.exponentialRampToValueAtTime(0.001, tw + 0.38);
          ho.connect(hf); hf.connect(hg); hg.connect(masterFilter);
          ho.start(tw + 0.05); ho.stop(tw + 0.40);
        } catch (_) {}
        return;
      }
      if (kind === 'raptor_dive') {
        try {
          var tr = ctx.currentTime || 0;
          var ro = ctx.createOscillator();
          ro.type = 'sine';
          ro.frequency.setValueAtTime(1920, tr);
          ro.frequency.exponentialRampToValueAtTime(1140, tr + 0.46);
          var rg = ctx.createGain();
          rg.gain.setValueAtTime(0.001, tr);
          rg.gain.linearRampToValueAtTime(0.052, tr + 0.06);
          rg.gain.exponentialRampToValueAtTime(0.001, tr + 0.52);
          ro.connect(rg); rg.connect(masterFilter);
          ro.start(tr); ro.stop(tr + 0.55);
        } catch (_) {}
        return;
      }
      if (kind === 'wildlife_call') {
        try {
          var tk = ctx.currentTime || 0;
          var guild = (payload && payload.guild) || 'goose';
          var vol = clamp01(payload && typeof payload.gain === 'number' ? payload.gain : 0.65);
          var co = ctx.createOscillator();
          var cf = ctx.createBiquadFilter();
          cf.type = 'bandpass';
          var cg = ctx.createGain();
          var dur = 0.32;
          if (guild === 'wader') {
            co.type = 'sine';
            co.frequency.setValueAtTime(2150, tk);
            co.frequency.exponentialRampToValueAtTime(1620, tk + 0.24);
            cf.frequency.value = 1900; cf.Q.value = 2.0;
            dur = 0.28;
          } else if (guild === 'raptor') {
            co.type = 'triangle';
            co.frequency.setValueAtTime(1680, tk);
            co.frequency.exponentialRampToValueAtTime(1180, tk + 0.42);
            cf.frequency.value = 1450; cf.Q.value = 2.6;
            dur = 0.46;
          } else if (guild === 'crane') {
            co.type = 'sawtooth';
            co.frequency.setValueAtTime(640, tk);
            co.frequency.linearRampToValueAtTime(790, tk + 0.16);
            co.frequency.linearRampToValueAtTime(610, tk + 0.38);
            cf.frequency.value = 740; cf.Q.value = 3.5;
            dur = 0.42;
          } else {
            // goose conversational foraging / cruising honk
            co.type = 'sawtooth';
            co.frequency.setValueAtTime(355, tk);
            co.frequency.linearRampToValueAtTime(435, tk + 0.12);
            co.frequency.linearRampToValueAtTime(340, tk + 0.26);
            cf.frequency.value = 780; cf.Q.value = 2.8;
            dur = 0.30;
          }
          cg.gain.setValueAtTime(0.0008, tk);
          cg.gain.linearRampToValueAtTime(0.044 * vol, tk + 0.045);
          cg.gain.exponentialRampToValueAtTime(0.0008, tk + dur);
          co.connect(cf); cf.connect(cg);
          if (typeof ctx.createStereoPanner === 'function' && payload && typeof payload.pan === 'number') {
            var sp = ctx.createStereoPanner();
            sp.pan.value = Math.max(-0.85, Math.min(0.85, payload.pan));
            cg.connect(sp); sp.connect(masterFilter);
          } else {
            cg.connect(masterFilter);
          }
          co.start(tk); co.stop(tk + dur + 0.03);
        } catch (_) {}
        return;
      }
      if (kind === 'flock_slipstream') {
        try {
          var tf = ctx.currentTime || 0;
          var fPan = (payload && typeof payload.pan === 'number') ? Math.max(-0.85, Math.min(0.85, payload.pan)) : 0;
          for (var w = 0; w < 2; w++) {
            var tw = tf + w * 0.17;
            var wo = ctx.createOscillator();
            var wg = ctx.createGain();
            wo.type = 'triangle';
            wo.frequency.setValueAtTime(102 + w * 14, tw);
            wo.frequency.exponentialRampToValueAtTime(48, tw + 0.14);
            wg.gain.setValueAtTime(0.0008, tw);
            wg.gain.linearRampToValueAtTime(0.048, tw + 0.025);
            wg.gain.exponentialRampToValueAtTime(0.0008, tw + 0.16);
            wo.connect(wg);
            if (typeof ctx.createStereoPanner === 'function') {
              var wsp = ctx.createStereoPanner();
              wsp.pan.value = fPan;
              wg.connect(wsp); wsp.connect(masterFilter);
            } else {
              wg.connect(masterFilter);
            }
            wo.start(tw); wo.stop(tw + 0.18);
          }
        } catch (_) {}
        return;
      }
      if (kind === 'player_call') {
        try {
          var tp = ctx.currentTime || 0;
          var role = (payload && payload.role) || 'goose';
          var freqs = role === 'hawk' ? [1840, 1420] : [680, 920];
          for (var pi = 0; pi < freqs.length; pi++) {
            var tpi = tp + pi * 0.14;
            var po = ctx.createOscillator();
            var pg = ctx.createGain();
            po.type = role === 'hawk' ? 'sawtooth' : 'triangle';
            po.frequency.setValueAtTime(freqs[pi] * 0.92, tpi);
            po.frequency.exponentialRampToValueAtTime(freqs[pi], tpi + 0.11);
            pg.gain.setValueAtTime(0.0008, tpi);
            pg.gain.linearRampToValueAtTime(0.055, tpi + 0.03);
            pg.gain.exponentialRampToValueAtTime(0.0008, tpi + 0.16);
            po.connect(pg); pg.connect(masterFilter);
            po.start(tpi); po.stop(tpi + 0.18);
          }
        } catch (_) {}
        return;
      }
      if (kind === 'shutter_click') {
        try {
          var tsh = ctx.currentTime || 0;
          var slen = Math.max(512, Math.floor((ctx.sampleRate || 44100) * 0.06));
          var sbuf = ctx.createBuffer(1, slen, ctx.sampleRate || 44100);
          var sdat = sbuf.getChannelData(0);
          for (var si = 0; si < slen; si++) sdat[si] = (Math.random() * 2 - 1) * Math.exp(-si / (slen * 0.22));
          var ssrc = ctx.createBufferSource();
          ssrc.buffer = sbuf;
          var sfilt = ctx.createBiquadFilter();
          sfilt.type = 'highpass'; sfilt.frequency.value = 1800;
          var sg = ctx.createGain();
          sg.gain.setValueAtTime(0.08, tsh);
          sg.gain.exponentialRampToValueAtTime(0.001, tsh + 0.055);
          ssrc.connect(sfilt); sfilt.connect(sg); sg.connect(masterFilter);
          ssrc.start(tsh); ssrc.stop(tsh + 0.065);
        } catch (_) {}
        return;
      }
      if (kind === 'curlew_song') {
        try {
          var tc0 = ctx.currentTime || 0;
          var cPan = (payload && typeof payload.pan === 'number') ? Math.max(-0.85, Math.min(0.85, payload.pan)) : 0;
          var notes = [1420, 1680, 1920, 1560];
          for (var ni = 0; ni < notes.length; ni++) {
            var tn = tc0 + ni * 0.16;
            var co = ctx.createOscillator();
            var cg = ctx.createGain();
            co.type = 'sine';
            co.frequency.setValueAtTime(notes[ni] * 0.94, tn);
            co.frequency.exponentialRampToValueAtTime(notes[ni], tn + 0.12);
            cg.gain.setValueAtTime(0.0006, tn);
            cg.gain.linearRampToValueAtTime(0.028, tn + 0.04);
            cg.gain.exponentialRampToValueAtTime(0.0006, tn + 0.15);
            co.connect(cg);
            if (typeof ctx.createStereoPanner === 'function') {
              var sp = ctx.createStereoPanner();
              sp.pan.value = cPan;
              cg.connect(sp); sp.connect(masterFilter);
            } else {
              cg.connect(masterFilter);
            }
            co.start(tn); co.stop(tn + 0.17);
          }
        } catch (_) {}
        return;
      }
      if (kind === 'water_bird_splash') {
        try {
          var ts = ctx.currentTime || 0;
          var sPan = (payload && typeof payload.pan === 'number') ? Math.max(-0.85, Math.min(0.85, payload.pan)) : 0;
          var len = Math.max(1024, Math.floor((ctx.sampleRate || 44100) * 0.28));
          var buf = ctx.createBuffer(1, len, ctx.sampleRate || 44100);
          var dat = buf.getChannelData(0);
          for (var i = 0; i < len; i++) dat[i] = (Math.random() * 2 - 1) * Math.exp(-i / (len * 0.35)) * 0.5;
          var src = ctx.createBufferSource();
          src.buffer = buf;
          var filt = ctx.createBiquadFilter();
          filt.type = 'bandpass'; filt.frequency.value = 1150; filt.Q.value = 1.1;
          var sg = ctx.createGain();
          sg.gain.setValueAtTime(0.001, ts);
          sg.gain.linearRampToValueAtTime(0.042, ts + 0.03);
          sg.gain.exponentialRampToValueAtTime(0.001, ts + 0.27);
          src.connect(filt); filt.connect(sg);
          if (typeof ctx.createStereoPanner === 'function') {
            var sp2 = ctx.createStereoPanner();
            sp2.pan.value = sPan;
            sg.connect(sp2); sp2.connect(masterFilter);
          } else {
            sg.connect(masterFilter);
          }
          src.start(ts); src.stop(ts + 0.29);
        } catch (_) {}
        return;
      }
      if (kind === 'dive_pullout') {
        try {
          var td = ctx.currentTime || 0;
          var gLoad = Math.max(0.25, Math.min(1, (payload && typeof payload.intensity === 'number') ? payload.intensity : 0.7));
          var sub = ctx.createOscillator();
          var sg = ctx.createGain();
          sub.type = 'sine';
          sub.frequency.setValueAtTime(138, td);
          sub.frequency.exponentialRampToValueAtTime(54, td + 0.42);
          sg.gain.setValueAtTime(0.0008, td);
          sg.gain.linearRampToValueAtTime(0.095 * gLoad, td + 0.08);
          sg.gain.exponentialRampToValueAtTime(0.0008, td + 0.46);
          sub.connect(sg); sg.connect(masterFilter);
          sub.start(td); sub.stop(td + 0.48);
        } catch (_) {}
        return;
      }
      if (kind === 'cascade_rush') {
        try {
          var tc = ctx.currentTime || 0;
          var intens = Math.max(0.05, Math.min(1, (payload && typeof payload.intensity === 'number') ? payload.intensity : 0.5));
          var ice = !!(payload && payload.icefall);
          var cPan = (payload && typeof payload.pan === 'number') ? Math.max(-0.85, Math.min(0.85, payload.pan)) : 0;
          var dur = ice ? 0.55 : 0.95;
          var bufLen = Math.max(1024, Math.floor((ctx.sampleRate || 44100) * dur));
          var nBuf = ctx.createBuffer(1, bufLen, ctx.sampleRate || 44100);
          var ch = nBuf.getChannelData(0);
          for (var i = 0; i < bufLen; i++) ch[i] = (Math.random() * 2 - 1) * 0.45;
          var src = ctx.createBufferSource();
          src.buffer = nBuf;
          var filt = ctx.createBiquadFilter();
          filt.type = 'bandpass';
          filt.frequency.value = ice ? 1480 : 620;
          filt.Q.value = ice ? 1.8 : 0.75;
          var cg = ctx.createGain();
          var peak = (ice ? 0.022 : 0.068) * intens;
          cg.gain.setValueAtTime(0.0008, tc);
          cg.gain.linearRampToValueAtTime(peak, tc + 0.16);
          cg.gain.exponentialRampToValueAtTime(0.0008, tc + dur);
          src.connect(filt); filt.connect(cg);
          if (typeof ctx.createStereoPanner === 'function') {
            var csp = ctx.createStereoPanner();
            csp.pan.value = cPan;
            cg.connect(csp); csp.connect(masterFilter);
          } else {
            cg.connect(masterFilter);
          }
          src.start(tc); src.stop(tc + dur + 0.04);
        } catch (_) {}
        return;
      }
      if (kind === 'insect_buzz') {
        try {
          var tb = ctx.currentTime || 0;
          var bo = ctx.createOscillator();
          var bf = ctx.createBiquadFilter();
          var bg = ctx.createGain();
          bo.type = 'sine';
          bo.frequency.setValueAtTime(2480, tb);
          bo.frequency.exponentialRampToValueAtTime(2160, tb + 0.22);
          bf.type = 'bandpass'; bf.frequency.value = 2320; bf.Q.value = 4.5;
          bg.gain.setValueAtTime(0.0005, tb);
          bg.gain.linearRampToValueAtTime(0.016, tb + 0.05);
          bg.gain.exponentialRampToValueAtTime(0.0005, tb + 0.24);
          bo.connect(bf); bf.connect(bg);
          if (typeof ctx.createStereoPanner === 'function' && payload && typeof payload.pan === 'number') {
            var bsp = ctx.createStereoPanner();
            bsp.pan.value = Math.max(-0.85, Math.min(0.85, payload.pan));
            bg.connect(bsp); bsp.connect(masterFilter);
          } else {
            bg.connect(masterFilter);
          }
          bo.start(tb); bo.stop(tb + 0.26);
        } catch (_) {}
        return;
      }
      if (kind !== 'wing_flap') return;
      if (!payload || !Array.isArray(payload.pos) || payload.pos.length !== 3) return;
      try {
        var t = ctx.currentTime || 0;
        var osc = ctx.createOscillator();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(118, t);
        osc.frequency.exponentialRampToValueAtTime(52, t + 0.16);
        var env = ctx.createGain();
        env.gain.setValueAtTime(0.001, t);
        env.gain.linearRampToValueAtTime(0.14, t + 0.03);
        env.gain.exponentialRampToValueAtTime(0.001, t + 0.18);

        if (typeof ctx.createPanner === 'function') {
          var panner = ctx.createPanner();
          panner.panningModel = 'equalpower';
          panner.distanceModel = 'inverse';
          panner.refDistance = 8;
          panner.maxDistance = 400;
          if (panner.positionX) {
            panner.positionX.value = payload.pos[0];
            panner.positionY.value = payload.pos[1];
            panner.positionZ.value = payload.pos[2];
          } else if (typeof panner.setPosition === 'function') {
            panner.setPosition(payload.pos[0], payload.pos[1], payload.pos[2]);
          }
          osc.connect(env);
          env.connect(panner);
          panner.connect(masterFilter);
        } else {
          osc.connect(env);
          env.connect(masterFilter);
        }
        osc.start(t);
        osc.stop(t + 0.2);
      } catch (_) { /* ignore transient audio scheduling errors */ }
    }

    function setMuted(flag) {
      muted = !!flag;
      applyMasterGain();
      return muted;
    }

    function pause() {
      paused = true;
      applyMasterGain();
      if (ctx && ctx.state === 'running' && typeof ctx.suspend === 'function') {
        try { ctx.suspend(); } catch (_) {}
      }
    }

    function resume() {
      paused = false;
      if (!muted && ctx && ctx.state === 'suspended' && typeof ctx.resume === 'function') {
        try { ctx.resume(); } catch (_) {}
      }
      applyMasterGain();
    }

    return {
      synthetic: true,
      disclosureLabel: '合成声景 · 非真实录音',
      unlock: unlock,
      setListener: setListener,
      setBeds: setBeds,
      setFlightAcoustics: setFlightAcoustics,
      setCascadeAcoustics: setCascadeAcoustics,
      emit: emit,
      setMuted: setMuted,
      isMuted: function () { return muted; },
      pause: pause,
      resume: resume,
      get state() { return unavailable ? 'unavailable' : (ctx ? ctx.state : 'idle'); },
      get unavailable() { return unavailable; },
      get lastError() { return lastError; },
      get listenerPos() { return listenerPos.slice(); }
    };
  }

  var defaultInstance = createSoundscape({ startMuted: true });
  global.TidalSoundscape = global.TidalSpatialSoundscape = {
    BIOME_PROFILES: BIOME_PROFILES,
    blendBiomeAcousticTarget: blendBiomeAcousticTarget,
    createSoundscape: createSoundscape
  };
  if (!global.TidalAudio) {
    global.TidalAudio = defaultInstance;
  }
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = global.TidalSoundscape;
  }
})(typeof window !== 'undefined' ? window : globalThis);
