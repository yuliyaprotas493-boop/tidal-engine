/* Tidal Engine spatial audio — Web Audio API, procedural, no middleware.
 *
 * Rust (engine/src/audio) decides state/scheduling/environment targets and
 * subtitle cues; this file owns the graph: HRTF PannerNodes, distance
 * attenuation, Doppler via playbackRate, occlusion lowpass, indoor/outdoor
 * reverb, grouped volume/mute, mobile unlock on first gesture, subtitles.
 *
 * Integrator wiring (one line in index.html, owned by the page integrator):
 *   <script src="audio.js" defer></script>
 * Then: TidalAudio.unlock() on a user gesture; per frame
 * TidalAudio.setListener(pos, forward, up, vel) and
 * TidalAudio.applyCommands(commandsFromRust) or setEnvironment(env).
 * Standalone check: open audio-demo.html.
 */
(function () {
  'use strict';
  const GROUPS = ['ambience', 'wind', 'birds', 'water', 'weather', 'footsteps', 'devices'];
  const DEFAULT_GAIN = { ambience: .5, wind: .7, birds: .9, water: .65, weather: .7, footsteps: .8, devices: .35 };
  const SUBTITLES = {
    wing_flap: '[雁群振翅]', glide_feather: '[滑翔时羽毛擦过气流]',
    goose_call: '[白额雁鸣叫]', distant_flock: '[远处雁群的叫声]',
    crane_call: '[灰鹤鸣叫]', swan_call: '[天鹅鸣叫]', wader_call: '[涉禽短促的哨音]',
    footstep_grass: '[脚步踏过草地]', footstep_board: '[脚步踩在木栈道上]',
    footstep_mud: '[脚步陷进泥地]', footstep_shallow: '[脚步涉过浅水]',
    scope_adjust: '[望远镜轻轻转动]', camera_shutter: '[相机快门]',
    recorder_beep: '[记录仪提示音]', rain_onset: '[雨声渐起]', wind_gust: '[一阵风穿过林带]'
  };
  const EVENT_GROUP = {
    wing_flap: 'birds', glide_feather: 'birds', goose_call: 'birds', distant_flock: 'birds',
    crane_call: 'birds', swan_call: 'birds', wader_call: 'birds',
    footstep_grass: 'footsteps', footstep_board: 'footsteps', footstep_mud: 'footsteps',
    footstep_shallow: 'footsteps', scope_adjust: 'devices', camera_shutter: 'devices',
    recorder_beep: 'devices', rain_onset: 'weather', wind_gust: 'wind'
  };

  let ctx = null, master, bedFilter, reverb, reverbGain, noiseBuf;
  const bedTargets = new WeakMap();
  function rampBed(param, target, time, tau) {
    if (bedTargets.get(param) === target) return;
    param.setTargetAtTime(target, time, tau);
    bedTargets.set(param, target);
  }
  const groupGain = {}, beds = {}, groupVol = { ...DEFAULT_GAIN };
  let muted = false, masterVol = 0.9, subtitlesOn = true, onSubtitle = null;
  let subtitleEl = null, subtitleTimer = 0, env = { indoor: 0 }, cachedListener = null, cachedBeds = null;

  function makeNoiseBuffer(seconds) {
    // Pinkish noise: white noise through a one-pole lowpass while filling.
    const len = Math.floor(ctx.sampleRate * seconds);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) {
      const white = Math.random() * 2 - 1;
      last = last * 0.94 + white * 0.06;
      d[i] = last * 3.2;
    }
    return buf;
  }
  function makeImpulse(seconds, decay) {
    const len = Math.floor(ctx.sampleRate * seconds);
    const buf = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = buf.getChannelData(ch);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay);
    }
    return buf;
  }
  function noiseSource(rate) {
    const s = ctx.createBufferSource();
    s.buffer = noiseBuf; s.loop = true; s.playbackRate.value = rate || 1;
    return s;
  }
  function filter(type, freq, q) {
    const f = ctx.createBiquadFilter();
    f.type = type; f.frequency.value = freq; f.Q.value = q || 0.7;
    return f;
  }
  function gain(v) { const g = ctx.createGain(); g.gain.value = v; return g; }
  function lfo(rate, depth, param, base) {
    const o = ctx.createOscillator(), g = gain(depth);
    o.frequency.value = rate; o.connect(g); g.connect(param);
    if (base !== undefined) param.value = base;
    o.start(); return o;
  }

  // Continuous beds: each is filtered looping noise with slow modulation.
  function startBed(name, group, build, modRate, modDepth) {
    // Level node (setBeds target) -> modulation node (multiplicative LFO,
    // base 1) -> group. Additive LFO on the level would swamp quiet beds
    // (inland waves) and could never be turned fully off.
    const level = gain(0), mod = gain(1);
    level.connect(mod); mod.connect(groupGain[group]);
    build(level);
    if (modRate) lfo(modRate, modDepth || 0.35, mod.gain, 1);
    beds[name] = level;
  }
  function startBeds() {
    startBed('ambience', 'ambience', out => {
      const s = noiseSource(0.5), f = filter('lowpass', 420);
      s.connect(f); f.connect(out); s.start();
      lfo(0.07, 90, f.frequency, 420);
    });
    startBed('wind_forest', 'wind', out => {
      const s = noiseSource(0.8), f = filter('bandpass', 480, 0.6);
      s.connect(f); f.connect(out); s.start();
      lfo(0.11, 190, f.frequency, 480);
    }, 0.05, 0.35);
    startBed('wind_grass', 'wind', out => {
      const s = noiseSource(1.3), f = filter('highpass', 2400);
      const g = gain(0.35); s.connect(f); f.connect(g); g.connect(out); s.start();
      lfo(0.23, 700, f.frequency, 2600);
    });
    startBed('stream', 'water', out => {
      const s = noiseSource(1.1), f = filter('bandpass', 1400, 0.8);
      s.connect(f); f.connect(out); s.start();
      lfo(0.9, 350, f.frequency, 1400);
    });
    startBed('lake', 'water', out => {
      const s = noiseSource(0.6), f = filter('lowpass', 700);
      s.connect(f); f.connect(out); s.start();
    }, 0.13, 0.35); // slow lap against the shore
    startBed('waves', 'water', out => {
      const s = noiseSource(0.45), f = filter('lowpass', 520);
      s.connect(f); f.connect(out); s.start();
    }, 0.08, 0.45); // swell period ~12 s
    startBed('rain', 'weather', out => {
      const s = noiseSource(1.6), f = filter('highpass', 1500);
      const g = gain(0.5); s.connect(f); f.connect(g); g.connect(out); s.start();
    });
  }

  function ensureGraph() {
    if (ctx) return;
    ctx = new (window.AudioContext || window.webkitAudioContext)({ latencyHint: 'interactive' });
    noiseBuf = makeNoiseBuffer(4);
    master = gain(muted ? 0 : masterVol);
    bedFilter = filter('lowpass', 18000);
    // Dry path + generated-impulse reverb send (indoor/outdoor by level/decay).
    reverb = ctx.createConvolver(); reverb.buffer = makeImpulse(1.6, 2.6);
    reverbGain = gain(0.08);
    bedFilter.connect(master);
    bedFilter.connect(reverb); reverb.connect(reverbGain); reverbGain.connect(master);
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -12; limiter.ratio.value = 12;
    master.connect(limiter); limiter.connect(ctx.destination);
    for (const g of GROUPS) { groupGain[g] = gain(groupVol[g]); groupGain[g].connect(bedFilter); }
    startBeds();
    // Replay state set before unlock (demo scene, first frame pose).
    if (cachedListener) api.setListener(...cachedListener);
    if (cachedBeds) api.setBeds(cachedBeds); else api.setEnvironment(env);
  }

  // ---- spatial one-shots -------------------------------------------------
  function spatialChain(group, source, listenerVel) {
    const input = gain(1);
    const occ = filter('lowpass', 18000);
    input.connect(occ);
    let rate = 1;
    if (source && source.pos) {
      const p = ctx.createPanner();
      p.panningModel = 'HRTF';           // headphone spatialisation
      p.distanceModel = 'inverse';       // matches Rust distance_gain
      p.refDistance = 1.5; p.rolloffFactor = 1; p.maxDistance = 600;
      p.positionX.value = source.pos[0]; p.positionY.value = source.pos[1]; p.positionZ.value = source.pos[2];
      occ.connect(p); p.connect(groupGain[group]);
      if (source.vel) { // fly-by: image sweeps, not a static point
        const t0 = ctx.currentTime, span = 1.4;
        for (const [param, v, vel] of [[p.positionX, source.pos[0], source.vel[0]], [p.positionY, source.pos[1], source.vel[1]], [p.positionZ, source.pos[2], source.vel[2]]]) {
          param.setValueAtTime(v, t0);
          param.linearRampToValueAtTime(v + vel * span, t0 + span);
        }
      }
      const occlusion = Math.min(1, Math.max(0, source.occlusion || 0));
      occ.frequency.value = 18000 * Math.pow(700 / 18000, occlusion);
      input.gain.value *= 1 - 0.75 * occlusion;
      if (source.vel) {
        // Doppler: radial closing speed / speed of sound (Rust mirrors this).
        const L = ctx.listener;
        const dx = source.pos[0] - L.positionX.value, dy = source.pos[1] - L.positionY.value, dz = source.pos[2] - L.positionZ.value;
        const dist = Math.max(0.01, Math.hypot(dx, dy, dz));
        const lv = listenerVel || [0, 0, 0];
        const closing = ((lv[0] - source.vel[0]) * dx + (lv[1] - source.vel[1]) * dy + (lv[2] - source.vel[2]) * dz) / dist;
        rate = Math.min(1.22, Math.max(0.82, (343 + closing) / 343));
      }
    } else {
      occ.connect(groupGain[group]);
    }
    return { input, rate };
  }

  function burst(group, source, opts) {
    const { input, rate } = spatialChain(group, source, opts.listenerVel);
    const s = noiseSource((opts.rate || 1) * rate);
    const f = filter(opts.type || 'bandpass', opts.freq || 900, opts.q || 0.8);
    const g = gain(0);
    s.connect(f); f.connect(g); g.connect(input);
    const t = ctx.currentTime + (opts.delay || 0), dur = opts.dur || 0.3;
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime((opts.peak || 0.5) * (opts.peakScale ?? 1), t + dur * (opts.attack || 0.25));
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    if (opts.sweepTo) f.frequency.exponentialRampToValueAtTime(opts.sweepTo, t + dur);
    s.onended = () => { try { s.disconnect(); f.disconnect(); g.disconnect(); input.disconnect(); } catch (e) {} };
    s.start(t); s.stop(t + dur + 0.05);
  }
  function tone(group, source, opts) {
    const { input, rate } = spatialChain(group, source, opts.listenerVel);
    const o = ctx.createOscillator(); o.type = opts.wave || 'sine';
    const g = gain(0); o.connect(g); g.connect(input);
    const t = ctx.currentTime + (opts.delay || 0), dur = opts.dur || 0.4;
    o.frequency.setValueAtTime(opts.freq * rate, t);
    if (opts.freqTo) o.frequency.exponentialRampToValueAtTime(opts.freqTo * rate, t + dur);
    // Slight vibrato reads as a living throat, not a synth beep.
    const vib = opts.vibrato ? lfo(opts.vibrato, opts.freq * 0.03, o.frequency) : null;
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime((opts.peak || 0.3) * (opts.peakScale ?? 1), t + 0.04);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.onended = () => { if (vib) vib.stop(); try { o.disconnect(); g.disconnect(); input.disconnect(); } catch (e) {} };
    o.start(t); o.stop(t + dur + 0.05);
  }

  const SYNTH = {
    wing_flap(src, o) { for (let i = 0; i < 4; i++) burst('birds', src, { ...o, delay: i * 0.24, dur: 0.2, freq: 620, sweepTo: 300, peak: 0.55, attack: 0.4 }); },
    glide_feather(src, o) { burst('birds', src, { ...o, dur: 1.4, type: 'highpass', freq: 3200, peak: 0.12, attack: 0.5 }); },
    goose_call(src, o) { for (let i = 0; i < 2; i++) tone('birds', src, { ...o, delay: i * 0.32, freq: 620, freqTo: 430, dur: 0.26, wave: 'sawtooth', peak: 0.16, vibrato: 22 }); },
    distant_flock(src, o) { for (let i = 0; i < 7; i++) tone('birds', src, { ...o, delay: i * 0.21 + Math.random() * 0.08, freq: 540 + Math.random() * 160, freqTo: 400, dur: 0.22, wave: 'sawtooth', peak: 0.07, vibrato: 20 }); },
    crane_call(src, o) { tone('birds', src, { ...o, freq: 980, freqTo: 760, dur: 0.9, peak: 0.2, vibrato: 14 }); },
    swan_call(src, o) { tone('birds', src, { ...o, freq: 720, freqTo: 560, dur: 0.7, wave: 'triangle', peak: 0.2, vibrato: 10 }); },
    wader_call(src, o) { for (let i = 0; i < 3; i++) tone('birds', src, { ...o, delay: i * 0.16, freq: 2400, freqTo: 1900, dur: 0.09, peak: 0.12 }); },
    footstep_grass(src, o) { burst('footsteps', src, { ...o, dur: 0.14, freq: 500, sweepTo: 220, peak: 0.4 }); },
    footstep_board(src, o) { burst('footsteps', src, { ...o, dur: 0.12, freq: 210, q: 6, peak: 0.5 }); tone('footsteps', src, { ...o, freq: 118, dur: 0.16, peak: 0.25 }); },
    footstep_mud(src, o) { burst('footsteps', src, { ...o, dur: 0.22, type: 'lowpass', freq: 380, peak: 0.55, attack: 0.5 }); },
    footstep_shallow(src, o) { burst('footsteps', src, { ...o, dur: 0.3, type: 'highpass', freq: 1800, peak: 0.3, attack: 0.2 }); },
    scope_adjust(src, o) { burst('devices', src, { ...o, dur: 0.08, freq: 2600, q: 4, peak: 0.15 }); },
    camera_shutter(src, o) { burst('devices', src, { ...o, dur: 0.05, type: 'highpass', freq: 3000, peak: 0.3 }); burst('devices', src, { ...o, delay: 0.09, dur: 0.06, type: 'highpass', freq: 2400, peak: 0.22 }); },
    recorder_beep(src, o) { tone('devices', src, { ...o, freq: 1320, dur: 0.12, peak: 0.12 }); },
    rain_onset(src, o) { burst('weather', src, { ...o, dur: 2.5, type: 'highpass', freq: 1600, peak: 0.18, attack: 0.8 }); },
    wind_gust(src, o) { burst('wind', src, { ...o, dur: 3.2, freq: 420, sweepTo: 760, peak: 0.4, attack: 0.45 }); }
  };

  // ---- subtitles ----------------------------------------------------------
  function showSubtitle(text, secs) {
    if (onSubtitle) onSubtitle(text, secs);
    if (!subtitlesOn) return;
    if (!subtitleEl) {
      subtitleEl = document.createElement('div');
      subtitleEl.setAttribute('aria-live', 'polite');
      subtitleEl.style.cssText = 'position:fixed;left:50%;bottom:6vh;transform:translateX(-50%);' +
        'background:rgba(6,14,13,.82);color:#f2ecd9;padding:6px 16px;border:1px solid #48605a;' +
        'font:15px/1.5 Georgia,serif;letter-spacing:.06em;pointer-events:none;z-index:9999;opacity:0;transition:opacity .25s';
      document.body.appendChild(subtitleEl);
    }
    subtitleEl.textContent = text;
    subtitleEl.style.opacity = '1';
    clearTimeout(subtitleTimer);
    subtitleTimer = setTimeout(() => { subtitleEl.style.opacity = '0'; }, (secs || 2) * 1000);
  }

  // ---- UI: unlock + master/group volume + mute + subtitle toggle ---------
  function buildUi() {
    if (document.getElementById('tidal-audio-ui')) return;
    const panel = document.createElement('div');
    panel.id = 'tidal-audio-ui';
    panel.style.cssText = 'position:fixed;right:14px;bottom:14px;z-index:9998;background:rgba(9,22,20,.92);' +
      'border:1px solid #29413d;color:#dce8df;padding:10px 12px;font:11px/1.6 system-ui,sans-serif;width:190px';
    panel.innerHTML = '<div style="letter-spacing:.15em;font-size:9px;color:#8da59c">SPATIAL AUDIO</div>' +
      '<button id="ta-unlock" style="margin:6px 0;width:100%">开启声音</button>' +
      '<label>总音量 <input id="ta-master" type="range" min="0" max="1" step="0.01" value="0.9" style="width:100%"></label>' +
      GROUPS.map(g => '<label>' + g + ' <input data-group="' + g + '" type="range" min="0" max="1" step="0.01" value="' + groupVol[g] + '" style="width:100%"></label>').join('') +
      '<label><input id="ta-mute" type="checkbox"> 静音</label> ' +
      '<label><input id="ta-sub" type="checkbox" checked> 字幕</label>';
    document.body.appendChild(panel);
    panel.querySelector('#ta-unlock').addEventListener('click', () => api.unlock());
    panel.querySelector('#ta-master').addEventListener('input', e => api.setMasterVolume(+e.target.value));
    panel.querySelectorAll('[data-group]').forEach(el =>
      el.addEventListener('input', e => api.setGroupVolume(e.target.dataset.group, +e.target.value)));
    panel.querySelector('#ta-mute').addEventListener('change', e => api.setMuted(e.target.checked));
    panel.querySelector('#ta-sub').addEventListener('change', e => { subtitlesOn = e.target.checked; });
  }

  const api = {
    /** Create/resume the context. Must be called from a user gesture on mobile. */
    async unlock() {
      ensureGraph();
      if (ctx.state !== 'running') await ctx.resume();
      return ctx.state;
    },
    get state() { return ctx ? ctx.state : 'not-created'; },
    setMasterVolume(v) { masterVol = v; if (master && !muted) master.gain.setTargetAtTime(v, ctx.currentTime, 0.05); },
    setMuted(m) { muted = m; if (master) master.gain.setTargetAtTime(m ? 0 : masterVol, ctx.currentTime, 0.03); },
    setGroupVolume(group, v) {
      groupVol[group] = v;
      if (groupGain[group]) groupGain[group].gain.setTargetAtTime(v, ctx.currentTime, 0.05);
    },
    setSubtitles(on, handler) { subtitlesOn = !!on; if (handler) onSubtitle = handler; },
    subtitle: showSubtitle,
    showPanel() { buildUi(); },
    /** Listener from the camera: pos/forward/up/vel are [x,y,z] in metres. */
    setListener(pos, forward, up, vel) {
      cachedListener = [pos, forward, up, vel];
      if (!ctx) return;
      const L = ctx.listener, t = ctx.currentTime;
      const set = (param, v) => param.setTargetAtTime(v, t, 0.03);
      if (L.positionX) {
        set(L.positionX, pos[0]); set(L.positionY, pos[1]); set(L.positionZ, pos[2]);
        set(L.forwardX, forward[0]); set(L.forwardY, forward[1]); set(L.forwardZ, forward[2]);
        set(L.upX, up[0]); set(L.upY, up[1]); set(L.upZ, up[2]);
      } else if (L.setPosition) { L.setPosition(pos[0], pos[1], pos[2]); L.setOrientation(forward[0], forward[1], forward[2], up[0], up[1], up[2]); }
      api._listenerVel = vel || [0, 0, 0];
    },
    /** Bed targets from Rust bed_levels(); smoothed here. */
    setBeds(levels) {
      cachedBeds = levels;
      if (!ctx) return;
      const t = ctx.currentTime;
      for (const name of Object.keys(beds)) {
        if (levels[name] !== undefined) rampBed(beds[name].gain, Math.min(1, levels[name]) * 0.6, t, 0.8);
      }
      if (levels.reverb_send !== undefined) rampBed(reverbGain.gain, levels.reverb_send, t, 0.8);
      if (levels.bed_lowpass_hz !== undefined) rampBed(bedFilter.frequency, levels.bed_lowpass_hz, t, 0.5);
    },
    /** Convenience environment -> beds (mirrors Rust bed_levels). */
    setEnvironment(e) {
      env = { ...env, ...e };
      const clamp01 = v => Math.min(1, Math.max(0, v));
      const dist = (d, ref) => ref / (ref + Math.max(0, d - ref));
      const wind = clamp01((env.wind_speed_ms ?? 3) / 14), gust = 0.15 + 0.85 * wind;
      const muffle = 1 - 0.55 * clamp01(env.indoor || 0);
      api.setBeds({
        ambience: (0.35 - 0.15 * clamp01(env.night || 0)) * muffle,
        wind_forest: gust * clamp01(env.forest_cover ?? 0.6) * muffle,
        wind_grass: gust * 0.7 * clamp01(env.grass_cover ?? 0.8) * muffle,
        stream: dist(env.stream_dist_m ?? 8, 2) * muffle,
        lake: dist(env.lake_dist_m ?? 120, 6) * 0.8 * muffle,
        waves: dist(env.sea_dist_m ?? 4000, 25) * 0.9,
        rain: Math.pow(clamp01(env.rain || 0), 1.4),
        reverb_send: 0.08 + 0.35 * clamp01(env.indoor || 0),
        bed_lowpass_hz: 18000 - 13500 * clamp01(env.indoor || 0)
      });
    },
    /** Emit one event; source = {pos:[x,y,z], vel:[x,y,z], occlusion:0..1} or null. */
    emit(eventId, source, gainScale, opts) {
      const text = SUBTITLES[eventId];
      const secs = ['distant_flock', 'rain_onset', 'wind_gust'].includes(eventId) ? 3.5
        : ['goose_call', 'crane_call', 'swan_call'].includes(eventId) ? 2.5 : 1.6;
      if (text && !(opts && opts.skipSubtitle)) showSubtitle(text, secs);
      if (!ctx || ctx.state !== 'running' || !SYNTH[eventId]) return false;
      SYNTH[eventId](source || null, { listenerVel: api._listenerVel, peakScale: gainScale });
      return true;
    },
    /** Apply Rust AudioCommand list serialised as JSON-ish objects. */
    applyCommands(commands) {
      for (const c of commands || []) {
        if (c.type === 'beds') api.setBeds(c.levels);
        else if (c.type === 'emit') api.emit(c.event, c.source, c.gain, { skipSubtitle: true }); // subtitle command follows
        else if (c.type === 'subtitle') showSubtitle(c.text, c.secs);
      }
    },
    groups: GROUPS.slice(),
    subtitles: { ...SUBTITLES }
  };
  window.TidalAudio = api;
  // Mobile unlock: first pointer/key gesture anywhere resumes the context.
  // Gesture only resumes an already-created graph; creating the context
  // (and 7 bed loops) waits for explicit unlock()/panel button.
  const resumeOnce = () => { if (ctx && ctx.state !== 'running') ctx.resume(); };
  window.addEventListener('pointerdown', resumeOnce);
  window.addEventListener('keydown', resumeOnce);
})();
