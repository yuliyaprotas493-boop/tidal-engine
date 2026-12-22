// Track B: Immersive Documentary/Game HUD, Rectangular Minimap, Hairline Compass,
// and Breathing Scientific Whisper Subtitles ("若隐若现的科研引导字幕").
//
// Design principles:
//  - Pure view-model functions testable in Node without a browser.
//  - Visual tone aligned with experience/atlas/web/index.html & reference video:
//    borderless top-center hairline compass, bottom-left icon + place + AGL/airspeed,
//    top-right rectangular (16:10) translucent minimap, and breathing narrative whispers.
//  - Scientific red lines preserved: never fabricate 0 for unknown altitude/airspeed,
//    keep 6-species science scope isolated from 9-species experience catalog,
//    and never upgrade "false-prosperity-unconfirmed".
(function (global) {
  'use strict';

  var CLOUD_BASE_M = 460;
  var CLOUD_TOP_M = 720;

  var MINIMAP_RECT = Object.freeze({
    width: 196,
    height: 118,
    shape: 'rectangle'
  });

  // V34 Barrier Massif & Glacial Pass world coordinates (read-only mirror of spatial_physics.rs)
  var V34_LANDMARKS = Object.freeze([
    Object.freeze({ id: 'glacial-pass', label: '冰川山口', kind: 'pass', x: -280, z: -2480, glyph: '◇' }),
    Object.freeze({ id: 'grand-peak',   label: '北主峰',   kind: 'peak', x: 760,  z: -2520, glyph: '△' }),
    Object.freeze({ id: 'west-peak',    label: '西峰',     kind: 'peak', x: -1380, z: -2280, glyph: '△' }),
    Object.freeze({ id: 'east-peak',    label: '东峰',     kind: 'peak', x: 2450, z: -2750, glyph: '△' }),
    Object.freeze({ id: 'south-peak',   label: '南脊峰',   kind: 'peak',    x: -620, z: 2650,  glyph: '△' }),
    Object.freeze({ id: 'west-cascade', label: '冰壁融瀑', kind: 'cascade', x: -115, z: -1920, glyph: '≋' }),
    Object.freeze({ id: 'east-cascade', label: '东谷悬瀑', kind: 'cascade', x: 1465, z: -1900, glyph: '≋' }),
    Object.freeze({ id: 'nw-tarn',      label: '西北冰斗湖', kind: 'tarn',  x: -260, z: -2380, glyph: '◎' }),
    Object.freeze({ id: 'east-tarn',    label: '东冰斗湖', kind: 'tarn',    x: 1520, z: -2320, glyph: '◎' })
  ]);

  var MOONSET_3104_UTC_MS = Date.UTC(2014, 8, 30, 19, 10, 0);

  // National Geographic style subtle cartographic tint & contour palette per flyway biome
  var BIOME_MAP_PALETTES = Object.freeze({
    finland:  Object.freeze({ bg: 'rgba(10, 24, 24, 0.78)', contour: 'rgba(138, 200, 185, 0.16)', grid: 'rgba(237, 232, 214, 0.07)' }),
    tundra:   Object.freeze({ bg: 'rgba(14, 22, 30, 0.78)', contour: 'rgba(182, 214, 232, 0.18)', grid: 'rgba(220, 236, 248, 0.07)' }),
    adriatic: Object.freeze({ bg: 'rgba(10, 26, 30, 0.78)', contour: 'rgba(128, 206, 210, 0.18)', grid: 'rgba(237, 232, 214, 0.07)' }),
    levant:   Object.freeze({ bg: 'rgba(26, 21, 15, 0.78)', contour: 'rgba(226, 182, 122, 0.18)', grid: 'rgba(239, 218, 182, 0.07)' }),
    egypt:    Object.freeze({ bg: 'rgba(29, 22, 14, 0.78)', contour: 'rgba(238, 194, 124, 0.20)', grid: 'rgba(244, 222, 178, 0.07)' }),
    wadden:   Object.freeze({ bg: 'rgba(12, 24, 25, 0.78)', contour: 'rgba(150, 198, 188, 0.17)', grid: 'rgba(230, 238, 234, 0.07)' }),
    alpine:   Object.freeze({ bg: 'rgba(15, 22, 27, 0.78)', contour: 'rgba(214, 226, 234, 0.20)', grid: 'rgba(236, 240, 244, 0.07)' }),
    sahel:    Object.freeze({ bg: 'rgba(28, 20, 14, 0.78)', contour: 'rgba(222, 162, 104, 0.19)', grid: 'rgba(240, 210, 172, 0.07)' })
  });

  function formatDistM(d) {
    if (d == null || !isFinite(d)) return '';
    return d >= 1000 ? (d / 1000).toFixed(1) + ' km' : Math.round(d) + ' m';
  }

  // Compute bearing-aligned geometric landmark pips for the top-center hairline compass.
  // Convention: +X east, -Z north; yaw=0 faces North, +yaw turns West.
  function computeCompassLandmarks(camX, camZ, yawRad, radar, halfSpanDeg) {
    var heading = headingDegFromYaw(yawRad);
    if (heading === null || num(camX) === null || num(camZ) === null) return [];
    var span = (typeof halfSpanDeg === 'number' && halfSpanDeg > 10) ? halfSpanDeg : 75;
    var items = [];
    for (var i = 0; i < V34_LANDMARKS.length; i++) {
      items.push(V34_LANDMARKS[i]);
    }
    if (radar && Array.isArray(radar.wetland)) {
      items.push({ id: 'wetland', label: '湿地', kind: 'wetland', x: radar.wetland[0], z: radar.wetland[1], glyph: '●' });
    }
    if (radar && Array.isArray(radar.birds) && radar.birds.length > 0) {
      var bx = 0, bz = 0;
      for (var bi = 0; bi < radar.birds.length; bi++) { bx += radar.birds[bi][0]; bz += radar.birds[bi][1]; }
      items.push({ id: 'flock', label: '雁群', kind: 'flock', x: bx / radar.birds.length, z: bz / radar.birds.length, glyph: '›' });
    }
    if (radar && Array.isArray(radar.raptor) && radar.raptor.length >= 2) {
      var diving = !!radar.raptor[2];
      items.push({ id: 'raptor', label: diving ? '猛禽俯冲' : '猛禽', kind: diving ? 'raptor_dive' : 'raptor', x: radar.raptor[0], z: radar.raptor[1], glyph: '▲' });
    }
    var out = [];
    for (var j = 0; j < items.length; j++) {
      var it = items[j];
      var dx = it.x - camX, dz = it.z - camZ;
      var dist = Math.hypot(dx, dz);
      if (dist < 18) continue;
      // Bearing: 0° = North (-Z), 90° = East (+X), 180° = South (+Z), 270° = West (-X)
      var brg = ((Math.atan2(dx, -dz) * 180) / Math.PI + 360) % 360;
      var diff = ((brg - heading + 540) % 360) - 180;
      if (Math.abs(diff) > span) continue;
      var xNorm = diff / span;
      var edgeFade = Math.max(0, 1 - Math.pow(Math.abs(xNorm), 2.1));
      out.push({
        id: it.id,
        label: it.label,
        kind: it.kind,
        glyph: it.glyph,
        distM: Math.round(dist),
        distText: formatDistM(dist),
        xNorm: Number(xNorm.toFixed(4)),
        opacity: Number(edgeFade.toFixed(3))
      });
    }
    out.sort(function (a, b) { return a.xNorm - b.xNorm; });
    return out;
  }

  var BIOME_WHISPERS = Object.freeze({
    finland: {
      title: '北卡累利阿 · 芬兰湿地',
      whisper: '芬兰草甸生态样板 · 白颊黑雁群在此轮值警戒；白额雁 3104 的真实夜航请在地球档案中单独开启。'
    },
    tundra: {
      title: '科尔古耶夫 · 北极苔原',
      whisper: '北纬 69° 巴伦支海苔原 · 极昼冻土融水池是白额雁与白颊黑雁的夏季繁殖地。'
    },
    wadden: {
      title: '瓦登海 · 潮汐滩涂',
      whisper: '北海潮汐滩涂 · 每年超过 1,200 万只迁徙水鸟在此补给脂肪，决定着跨海续航能力。'
    },
    alpine: {
      title: '阿尔卑斯 · 迁徙山口',
      whisper: '高海拔山口走廊 · 强烈山谷上升气流与冷空气交汇，候鸟常借风势贴脊翻越。'
    },
    adriatic: {
      title: '达尔马提亚 · 亚得里亚海',
      whisper: '喀斯特石灰岩海岸 · 陆风与海风在峭壁上形成稳定气流带，指引越海航向。'
    },
    levant: {
      title: '胡拉裂谷 · 黎凡特湿地',
      whisper: '东非—欧亚大裂谷瓶颈 · 数亿只候鸟春季沿此裂谷热柱北上，避开广袤海面。'
    },
    egypt: {
      title: '尼罗河三角洲 · 埃及绿洲',
      whisper: '沙海与淡水三角洲的刀锋边界 · 绿洲湿地是横跨撒哈拉前最后的补水驿站。'
    },
    sahel: {
      title: '内尼日尔三角洲 · 萨赫勒',
      whisper: '北纬 15° 萨赫勒洪泛湿地 · 季节性洪水在旱季沙原中撑起欧非候鸟的越冬庇护所。'
    }
  });

  // Experience-scope catalog for earth-entry.js (3104 is first verified case, never the only one)
  var EXPERIENCE_CATALOG = Object.freeze([
    Object.freeze({
      id: '3104',
      label: '白额雁 3104（11 小时夜航）',
      v1Verified: true,
      provenance: 'Movebank DOI 10.5441/001/1.31c2v92f · Fig1 r0014 23-point local record',
      scope: 'experience'
    }),
    Object.freeze({
      id: '72415',
      label: '白额雁 72415（对照案例：14 次入圈）',
      v1Verified: false,
      provenance: 'Movebank DOI 10.5441/001/1.31c2v92f · comparative station-trigger record',
      scope: 'experience'
    }),
    Object.freeze({
      id: 'barnacle-sample',
      label: '白颊黑雁（芬兰草甸生态样板）',
      v1Verified: false,
      provenance: 'North Karelia illustrative ecological sample (non-3104)',
      scope: 'experience'
    })
  ]);

  // Verified 6-species science arrival data (strictly isolated from 9-species experience scope)
  var SCIENCE_ARRIVAL_3104 = Object.freeze({
    subjectId: '3104',
    speciesScope: 6,
    tracks: Object.freeze({ value: 409, source: 'Movebank 六物种主研究', confirmed: true }),
    detections: Object.freeze({ value: 283, source: 'Movebank 六物种主研究', confirmed: true }),
    inCircle: Object.freeze({ value: 5184, source: '10 km 模拟站网统计（含同站再访 4,321）', confirmed: true }),
    comparisonNote: '对照：白额雁 3104 整夜飞行约 860 km 却录得 0 次入圈；个体 72415 则触发 14 次入圈——漏检与重复计数并存。'
  });

  function num(v) { return (typeof v === 'number' && isFinite(v)) ? v : null; }

  // Shared yaw convention: yaw=0 faces North (-Z), +yaw turns West (-X).
  // Therefore clockwise compass bearing from North = ((-yaw * 180 / PI) % 360 + 360) % 360.
  function headingDegFromYaw(yawRad) {
    var y = num(yawRad);
    if (y === null) return null;
    var deg = ((-y * 180) / Math.PI) % 360;
    var out = deg < 0 ? deg + 360 : deg; return out === 0 ? 0 : out;
  }

  var CARDINALS = [
    { deg: 0, label: 'N', major: true },
    { deg: 45, label: 'NE', major: false },
    { deg: 90, label: 'E', major: true },
    { deg: 135, label: 'SE', major: false },
    { deg: 180, label: 'S', major: true },
    { deg: 225, label: 'SW', major: false },
    { deg: 270, label: 'W', major: true },
    { deg: 315, label: 'NW', major: false }
  ];

  // Pure: compute visible ticks for the top-center hairline compass (+/- 75 deg window).
  function computeCompassMarks(yawRad) {
    var heading = headingDegFromYaw(yawRad);
    if (heading === null) return { headingDeg: null, marks: [] };
    var halfFov = 75;
    var marks = [];
    for (var deg = 0; deg < 360; deg += 15) {
      var delta = ((deg - heading + 540) % 360) - 180;
      if (Math.abs(delta) > halfFov) continue;
      var xNorm = delta / halfFov; // -1 (left) .. +1 (right)
      var edgeFade = Math.max(0, 1 - Math.pow(Math.abs(xNorm), 2.2));
      var card = null;
      for (var i = 0; i < CARDINALS.length; i++) {
        if (CARDINALS[i].deg === deg) { card = CARDINALS[i]; break; }
      }
      marks.push({
        deg: deg,
        label: card ? card.label : null,
        major: card ? card.major : false,
        xNorm: xNorm,
        opacity: Number(edgeFade.toFixed(3))
      });
    }
    return { headingDeg: Math.round(heading), marks: marks };
  }

  // Pure: bottom-left borderless place + AGL/airspeed stamp (never fabricates 0).
  function formatTelemetryStamp(telemetry, metrics, biome, replay) {
    var agl = num(telemetry && telemetry.agl_m);
    if (agl !== null && agl < 0) agl = null;
    var airspeed = num(telemetry && telemetry.airspeed_mps);
    if (airspeed !== null && airspeed < 0) airspeed = null;
    var worldY = num(metrics && metrics.y);
    var inCloud = worldY !== null && worldY >= CLOUD_BASE_M && worldY <= CLOUD_TOP_M;
    var diving = airspeed !== null && airspeed >= 40;
    var inThermal = !!(telemetry && telemetry.in_thermal === true);
    var wading = !!(telemetry && telemetry.wading === true);
    var replayActive = !!(replay && replay.active);

    var title = replayActive
      ? '白额雁 3104 · 夜航回放'
      : (biome && biome.slug && BIOME_WHISPERS[biome.slug]
          ? BIOME_WHISPERS[biome.slug].title
          : (biome && biome.label_zh ? biome.label_zh : '观测视域'));

    var altText = replayActive
      ? (num(replay.ellipsoidalM) !== null ? ('椭球高 ' + replay.ellipsoidalM.toFixed(0) + ' m') : '椭球高 未知')
      : (agl !== null ? (Math.round(agl) + ' m') : '-- m');

    var speedText = replayActive
      ? (replay.utcLabel || '--:--:-- UTC')
      : (airspeed !== null ? (Math.round(airspeed) + ' m/s') : '-- m/s');

    var tag = null;
    if (replayActive) tag = '历史回放';
    else if (inCloud) tag = '积云层 460–720m';
    else if (diving) tag = '俯冲加速';
    else if (inThermal) {
      var rx = num(metrics && metrics.x), rz = num(metrics && metrics.z);
      var onRidge = rx !== null && rz !== null && Math.hypot(rx, rz) >= 740 && (worldY === null || worldY >= 180);
      tag = onRidge ? '山坡动力气流' : '上升热气流';
    }
    else if (wading) tag = '浅水涉行';

    var latDeg = num(biome && biome.lat_deg);
    var latText = latDeg !== null ? (latDeg.toFixed(1) + '°N') : null;

    return {
      title: title,
      altText: altText,
      speedText: speedText,
      tag: tag,
      latText: latText,
      inCloud: inCloud,
      diving: diving,
      inThermal: inThermal,
      wading: wading,
      replayActive: replayActive
    };
  }

  // Pure: breathing scientific & atmospheric whisper subtitle director.
  // Slow fade-in, readable hold, gentle fade-out, per-key cooldown, pause-safe.
  function createWhisperDirector(opts) {
    opts = opts || {};
    var holdMs = opts.holdMs || 5800;
    var cooldownMs = opts.cooldownMs || 26000;
    var active = null; // { key, text, kicker, shownAtMs, expiresAtMs }
    var lastSeen = Object.create(null);
    var lastBiome = null;
    var paused = false;
    var pausedAtMs = null;

    function trigger(key, kicker, text, nowMs, force) {
      if (!key || !text || typeof nowMs !== 'number' || !isFinite(nowMs)) return false;
      if (paused) return false;
      if (!force && lastSeen[key] != null && (nowMs - lastSeen[key]) < cooldownMs) return false;
      if (!force && active && nowMs < active.expiresAtMs - 1200) return false;
      lastSeen[key] = nowMs;
      active = {
        key: key,
        kicker: kicker || '',
        text: text,
        shownAtMs: nowMs,
        expiresAtMs: nowMs + holdMs
      };
      return true;
    }

    function update(ctx, nowMs) {
      if (paused || typeof nowMs !== 'number' || !isFinite(nowMs)) return current(nowMs);
      ctx = ctx || {};

      // Priority 1: S1 opening distinction (within first 5s)
      if (ctx.s1Opening === true) {
        trigger('s1-open', '生态样板 · S1', BIOME_WHISPERS.finland.whisper, nowMs, false);
      }

      // Priority 2: 3104 historical replay milestones (departure + 19:10 UTC moonset)
      if (ctx.replayActive === true) {
        if (num(ctx.replayUtcMs) !== null && ctx.replayUtcMs >= MOONSET_3104_UTC_MS) {
          trigger(
            'replay-3104-moonset',
            '月落暗夜 · 19:10 UTC',
            '约 19:10 UTC 月落后进入约 9 小时无月暗夜 · 仅保留星光与城镇灯火，不加假光。',
            nowMs,
            false
          );
        } else {
          trigger(
            'replay-3104',
            '真实记录 · S04 / 3104',
            '2014-09-30 17:00 UTC 起飞 · 11 小时跨越约 860 km，整夜零次进入模拟观测圈。',
            nowMs,
            false
          );
        }
      } else {
        // Priority 2.5: Gentle one-time onboarding hint (fades out cleanly, never repeats)
        if (ctx.onboarding === true && lastSeen['onboard-hint'] == null) {
          trigger('onboard-hint', '飞行导引', 'WASD 移动 · F 展翅飞翔 · 1–8 切换迁徙群系 · 点击右上地图切换全景 · Tab 科研面板', nowMs, false);
        }

        // Priority 3: Immersive physical phenomena (high-alt thin air, cloud passage, barrier massif, dive, thermal, wading)
        var worldY = num(ctx.worldY);
        var airspeed = num(ctx.airspeed);
        var radialM = (num(ctx.camX) !== null && num(ctx.camZ) !== null) ? Math.hypot(ctx.camX, ctx.camZ) : null;
        if (worldY !== null && worldY >= 1050) {
          trigger('high-alt-thin', '高空稀薄层 · 云海之上', '爬升至积云之上 · 高空气流平稳而清冽，候鸟常借助顺风走廊长距滑翔。', nowMs, false);
        } else if (worldY !== null && worldY >= CLOUD_BASE_M && worldY <= CLOUD_TOP_M) {
          trigger('cloud-layer', '积云层 · 460–720 m', '穿入三维积云层，水汽包裹耳畔，风噪随气压柔和沉降。', nowMs, false);
        } else if (radialM !== null && radialM >= 1300 && worldY !== null && worldY >= 220) {
          trigger('barrier-massif', '外围山脊 · 冰川山口', '逼近外围屏障山脊与山口瓶颈 · 山坡抬升气流形成天然通道，也伴随切变风。', nowMs, false);
        } else if (airspeed !== null && airspeed >= 44) {
          trigger('rapid-dive', '重力俯冲', '翼展收拢切开气流，俯冲动能转化为高空巡航速度。', nowMs, false);
        } else if (ctx.inThermal === true && radialM !== null && radialM >= 740 && worldY !== null && worldY >= 240) {
          trigger('ridge-lift-v36', '山坡动力气流 · 旗云', '捕获迎风坡动力上升气流 · 强风沿山脊爬升并在背风峰顶拉出旗云，候鸟借此省力翻越山口。', nowMs, false);
        } else if (ctx.inThermal === true) {
          trigger('thermal-lift', '上升暖气流', '捕获地表热柱 · 候鸟无需频繁拍翼即可顺势盘旋爬升。', nowMs, false);
        } else if (ctx.wading === true) {
          trigger('wading-shore', '湖岸浅水', '步入浅水湿岸 · 沼泽浅滩是水鸟起降前最常选择的停歇带。', nowMs, false);
        }

        // Priority 4: Crossing into a new Afro-Palearctic flyway biome
        var slug = ctx.biomeSlug;
        if (slug && BIOME_WHISPERS[slug] && slug !== lastBiome) {
          var isFirst = lastBiome === null;
          lastBiome = slug;
          if (!isFirst) {
            trigger('biome-' + slug, BIOME_WHISPERS[slug].title, BIOME_WHISPERS[slug].whisper, nowMs, true);
          }
        }
      }

      return current(nowMs);
    }

    function current(nowMs) {
      if (!active) return null;
      var t = (paused && pausedAtMs !== null) ? pausedAtMs : (num(nowMs) !== null ? nowMs : active.shownAtMs);
      if (t >= active.expiresAtMs) {
        active = null;
        return null;
      }
      var age = t - active.shownAtMs;
      var rem = active.expiresAtMs - t;
      var fadeIn = Math.min(1, age / 700);
      var fadeOut = Math.min(1, rem / 1100);
      var opacity = Math.max(0, Math.min(fadeIn, fadeOut));
      return {
        key: active.key,
        kicker: active.kicker,
        text: active.text,
        opacity: Number(opacity.toFixed(3))
      };
    }

    function setPaused(flag, nowMs) {
      var next = !!flag;
      if (next === paused) return;
      if (next) {
        paused = true;
        pausedAtMs = num(nowMs) !== null ? nowMs : 0;
      } else {
        if (active && pausedAtMs !== null && num(nowMs) !== null) {
          var delta = Math.max(0, nowMs - pausedAtMs);
          active.shownAtMs += delta;
          active.expiresAtMs += delta;
        }
        paused = false;
        pausedAtMs = null;
      }
    }

    return {
      update: update,
      trigger: trigger,
      current: current,
      setPaused: setPaused,
      get paused() { return paused; }
    };
  }

  // Draw the top-right sleek rectangular minimap (16:10) on any 2D canvas context.
  // Supports both live ecological radar mode AND 3104 historical track mini-view.
  function drawRectMinimap(ctx, w, h, radar, replay, opts) {
    if (!ctx || !(w > 0) || !(h > 0)) return { mode: 'empty' };
    ctx.clearRect(0, 0, w, h);

    opts = opts || {};
    var pal = (opts.biomeSlug && BIOME_MAP_PALETTES[opts.biomeSlug]) || BIOME_MAP_PALETTES.finland;
    // Biome-calibrated National Geographic dark translucent backdrop & crisp grid hairlines
    ctx.fillStyle = pal.bg;
    ctx.fillRect(0, 0, w, h);

    ctx.strokeStyle = pal.grid;
    ctx.lineWidth = 1;
    var stepX = w / 4, stepY = h / 3;
    ctx.beginPath();
    for (var gx = 1; gx < 4; gx++) { ctx.moveTo(gx * stepX, 4); ctx.lineTo(gx * stepX, h - 4); }
    for (var gy = 1; gy < 3; gy++) { ctx.moveTo(4, gy * stepY); ctx.lineTo(w - 4, gy * stepY); }
    ctx.stroke();

    // Subtle corner framing ticks (documentary/topographic aesthetic)
    ctx.strokeStyle = 'rgba(239, 203, 148, 0.45)';
    ctx.lineWidth = 1.2;
    var cLen = 7;
    ctx.beginPath();
    ctx.moveTo(2, 2 + cLen); ctx.lineTo(2, 2); ctx.lineTo(2 + cLen, 2);
    ctx.moveTo(w - 2 - cLen, 2); ctx.lineTo(w - 2, 2); ctx.lineTo(w - 2, 2 + cLen);
    ctx.moveTo(2, h - 2 - cLen); ctx.lineTo(2, h - 2); ctx.lineTo(2 + cLen, h - 2);
    ctx.moveTo(w - 2 - cLen, h - 2); ctx.lineTo(w - 2, h - 2); ctx.lineTo(w - 2, h - 2 - cLen);
    ctx.stroke();

    // North indicator
    ctx.fillStyle = 'rgba(239, 203, 148, 0.82)';
    ctx.font = '600 9px ui-monospace, monospace';
    ctx.textAlign = 'center';
    ctx.fillText('N', w / 2, 12);

    // Mode A: 3104 Historical Track mini-projection
    if (replay && replay.active && Array.isArray(replay.points) && replay.points.length >= 2) {
      var pts = replay.points;
      var minLon = Infinity, maxLon = -Infinity, minLat = Infinity, maxLat = -Infinity;
      for (var i = 0; i < pts.length; i++) {
        if (pts[i].lon < minLon) minLon = pts[i].lon;
        if (pts[i].lon > maxLon) maxLon = pts[i].lon;
        if (pts[i].lat < minLat) minLat = pts[i].lat;
        if (pts[i].lat > maxLat) maxLat = pts[i].lat;
      }
      var dLon = Math.max(0.01, maxLon - minLon);
      var dLat = Math.max(0.01, maxLat - minLat);
      var padX = 14, padTop = 16, padBot = 30;
      var toXY = function (p) {
        return [
          padX + ((p.lon - minLon) / dLon) * (w - padX * 2),
          (h - padBot) - ((p.lat - minLat) / dLat) * (h - padTop - padBot)
        ];
      };
      var GAP_MS = 90 * 60 * 1000;
      ctx.strokeStyle = 'rgba(239, 203, 148, 0.78)';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      for (var j = 0; j < pts.length; j++) {
        var xy = toXY(pts[j]);
        var prevT = j > 0 ? +pts[j - 1].time : 0;
        var curT = +pts[j].time;
        if (j === 0 || (curT - prevT) > GAP_MS) ctx.moveTo(xy[0], xy[1]);
        else ctx.lineTo(xy[0], xy[1]);
      }
      ctx.stroke();

      for (var k = 0; k < pts.length; k++) {
        var pxy = toXY(pts[k]);
        ctx.fillStyle = (k === 0 || k === pts.length - 1) ? '#efcb94' : 'rgba(220, 232, 223, 0.72)';
        ctx.beginPath();
        ctx.arc(pxy[0], pxy[1], (k === 0 || k === pts.length - 1) ? 2.4 : 1.3, 0, Math.PI * 2);
        ctx.fill();
      }
      var curPt = replay.currentPoint || replay.current;
      if (curPt) {
        var cxy = toXY(curPt);
        ctx.fillStyle = '#fff5d6';
        ctx.beginPath();
        ctx.arc(cxy[0], cxy[1], 3.8, 0, Math.PI * 2);
        ctx.fill();
      }
      // Observed-only ellipsoidal elevation profile strip (bottom 22px; never interpolates missing height)
      var tStart = +pts[0].time, tEnd = +pts[pts.length - 1].time;
      var tSpan = Math.max(1, tEnd - tStart);
      var profTop = h - 24, profBot = h - 6;
      ctx.strokeStyle = 'rgba(237, 232, 214, 0.14)';
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(8, profTop); ctx.lineTo(w - 8, profTop); ctx.stroke();

      // 19:10 UTC moonset vertical marker
      var moonX = null;
      if (MOONSET_3104_UTC_MS >= tStart && MOONSET_3104_UTC_MS <= tEnd) {
        moonX = 10 + ((MOONSET_3104_UTC_MS - tStart) / tSpan) * (w - 20);
        ctx.save();
        ctx.strokeStyle = 'rgba(138, 200, 185, 0.55)';
        ctx.setLineDash([2, 2]);
        ctx.beginPath(); ctx.moveTo(moonX, profTop + 1); ctx.lineTo(moonX, profBot); ctx.stroke();
        ctx.restore();
      }
      var maxH = 1700, obsHeights = 0;
      ctx.fillStyle = 'rgba(226, 182, 122, 0.85)';
      for (var hi = 0; hi < pts.length; hi++) {
        var hh = num(pts[hi].height);
        if (hh === null) continue;
        obsHeights++;
        var hx = 10 + ((+pts[hi].time - tStart) / tSpan) * (w - 20);
        var hy = profBot - Math.max(0, Math.min(1, hh / maxH)) * (profBot - profTop - 2);
        ctx.fillRect(hx - 1.2, hy, 2.4, Math.max(1.5, profBot - hy));
      }
      if (num(replay.utcMs) !== null && replay.utcMs >= tStart && replay.utcMs <= tEnd) {
        var playX = 10 + ((replay.utcMs - tStart) / tSpan) * (w - 20);
        ctx.strokeStyle = '#fff5d6';
        ctx.lineWidth = 1.2;
        ctx.beginPath(); ctx.moveTo(playX, profTop + 1); ctx.lineTo(playX, profBot); ctx.stroke();
      }
      return { mode: 'replay', drawnPoints: pts.length, observedHeights: obsHeights, moonsetMarked: moonX !== null };
    }

    // Mode B: Live Field / Free-Flight Rectangular Topographic Radar (with V34 Basin Auto-Zoom)
    if (!radar || !Array.isArray(radar.player)) return { mode: 'standby' };
    opts = opts || {};
    var aglM = num(opts.aglM);
    var zoomMode = opts.zoomMode === 'basin' ? 'basin' : 'auto';
    var cx = w / 2, cy = h / 2;
    var scale = 0.92;
    var scaleLabel = '50 m';
    if (zoomMode === 'basin') {
      scale = 0.017;
      scaleLabel = '2 km';
    } else if (aglM !== null && aglM > 180) {
      var tZoom = Math.min(1, (aglM - 180) / 520);
      scale = 0.92 * (1 - tZoom) + 0.022 * tZoom;
      scaleLabel = scale < 0.06 ? '1 km' : scale < 0.25 ? '250 m' : '50 m';
    }
    var px = radar.player[0], pz = radar.player[1], pyaw = radar.player[2];
    var mapPt = function (x, z) { return [cx + (x - px) * scale, cy + (z - pz) * scale]; };

    // V34 Outer Barrier Massif ring (r = 740m) & Hero Peaks when zoomed out
    if (scale < 0.22) {
      var originXY = mapPt(0, 0);
      ctx.save();
      ctx.strokeStyle = 'rgba(239, 203, 148, 0.22)';
      ctx.setLineDash([4, 4]);
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(originXY[0], originXY[1], 740 * scale, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();

      for (var li = 0; li < V34_LANDMARKS.length; li++) {
        var lm = V34_LANDMARKS[li];
        var lxy = mapPt(lm.x, lm.z);
        if (lxy[0] < 6 || lxy[0] > w - 6 || lxy[1] < 6 || lxy[1] > h - 6) continue;
        if (lm.kind === 'peak') {
          ctx.strokeStyle = pal.contour;
          ctx.lineWidth = 0.9;
          ctx.beginPath(); ctx.arc(lxy[0], lxy[1], 11, 0, Math.PI * 2); ctx.stroke();
          ctx.beginPath(); ctx.arc(lxy[0], lxy[1], 20, 0, Math.PI * 2); ctx.stroke();
        } else if (lm.kind === 'cascade' && !ARID_NO_CASCADE[opts.biomeSlug || 'finland']) {
          var mistPh = ((typeof opts.nowMs === 'number' ? opts.nowMs : 0) % 2400) / 2400;
          ctx.strokeStyle = 'rgba(148, 228, 248, ' + ((1 - mistPh) * 0.36).toFixed(2) + ')';
          ctx.lineWidth = 1.0;
          ctx.beginPath(); ctx.arc(lxy[0], lxy[1], 5 + mistPh * 9, 0, Math.PI * 2); ctx.stroke();
        }
        ctx.fillStyle = lm.kind === 'pass' ? 'rgba(138, 200, 185, 0.9)' : (lm.kind === 'cascade' ? 'rgba(148, 228, 248, 0.92)' : (lm.kind === 'tarn' ? 'rgba(98, 212, 224, 0.90)' : 'rgba(239, 203, 148, 0.78)'));
        ctx.font = '600 9px ui-monospace, monospace';
        ctx.textAlign = 'center';
        ctx.fillText(lm.glyph, lxy[0], lxy[1] + 3);
      }
    }

    // Wetland resting zone ring
    if (Array.isArray(radar.wetland)) {
      var wxy = mapPt(radar.wetland[0], radar.wetland[1]);
      ctx.save();
      ctx.setLineDash([3, 3]);
      ctx.strokeStyle = 'rgba(138, 200, 185, 0.65)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.arc(wxy[0], wxy[1], 10, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // Flock markers (warm documentary palette)
    var flockCol = radar.phase === 'alert' ? '#efcb94'
      : radar.phase === 'foraging' ? '#8ac8b9'
      : '#dce8df';
    var birdCount = 0;
    if (Array.isArray(radar.birds)) {
      for (var bi = 0; bi < radar.birds.length; bi++) {
        var b = radar.birds[bi];
        var bxy = mapPt(b[0], b[1]);
        if (bxy[0] < 3 || bxy[0] > w - 3 || bxy[1] < 3 || bxy[1] > h - 3) continue;
        ctx.fillStyle = b[2] ? '#8ac8b9' : flockCol;
        ctx.beginPath();
        ctx.arc(bxy[0], bxy[1], 2.4, 0, Math.PI * 2);
        ctx.fill();
        birdCount++;
      }
    }

    // Ecological alert / collective takeoff expanding ripple ring around startled flock
    if ((radar.phase === 'alert' || radar.phase === 'collective_takeoff') && Array.isArray(radar.birds) && radar.birds.length > 0) {
      var fcx = 0, fcz = 0;
      for (var fi = 0; fi < radar.birds.length; fi++) { fcx += radar.birds[fi][0]; fcz += radar.birds[fi][1]; }
      var fxy = mapPt(fcx / radar.birds.length, fcz / radar.birds.length);
      var pulseT = ((num(opts.nowMs) || 0) % 1400) / 1400;
      var rad = 6 + pulseT * (radar.phase === 'collective_takeoff' ? 22 : 14);
      ctx.strokeStyle = radar.phase === 'collective_takeoff'
        ? 'rgba(235,134,104,' + (0.72 * (1 - pulseT)).toFixed(3) + ')'
        : 'rgba(239,203,148,' + (0.62 * (1 - pulseT)).toFixed(3) + ')';
      ctx.lineWidth = radar.phase === 'collective_takeoff' ? 1.6 : 1.2;
      ctx.beginPath();
      ctx.arc(fxy[0], fxy[1], rad, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Patrolling / diving raptor marker with live dive halo
    if (Array.isArray(radar.raptor)) {
      var rxy = mapPt(radar.raptor[0], radar.raptor[1]);
      if (rxy[0] >= 3 && rxy[0] <= w - 3 && rxy[1] >= 3 && rxy[1] <= h - 3) {
        if (radar.raptor[2]) {
          ctx.strokeStyle = 'rgba(235,124,98,0.68)';
          ctx.lineWidth = 1.2;
          ctx.beginPath();
          ctx.arc(rxy[0], rxy[1], 7.5, 0, Math.PI * 2);
          ctx.stroke();
        }
        ctx.fillStyle = '#db7c62';
        ctx.beginPath();
        ctx.arc(rxy[0], rxy[1], radar.raptor[2] ? 3.8 : 2.8, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Live fading golden flight breadcrumb trail (last N airborne/explore positions)
    if (Array.isArray(opts.trail) && opts.trail.length >= 2) {
      ctx.lineCap = 'round';
      for (var ti = 1; ti < opts.trail.length; ti++) {
        var ta = mapPt(opts.trail[ti - 1][0], opts.trail[ti - 1][1]);
        var tb = mapPt(opts.trail[ti][0], opts.trail[ti][1]);
        var frac = ti / opts.trail.length;
        ctx.strokeStyle = 'rgba(242,202,132,' + (0.08 + frac * 0.56).toFixed(3) + ')';
        ctx.lineWidth = 0.8 + frac * 1.4;
        ctx.beginPath();
        ctx.moveTo(ta[0], ta[1]);
        ctx.lineTo(tb[0], tb[1]);
        ctx.stroke();
      }
    }

    // Player heading wedge (same sign convention: forward = [-sin(yaw), -cos(yaw)])
    var fwdX = -Math.sin(pyaw), fwdY = -Math.cos(pyaw);
    var ang = Math.atan2(fwdY, fwdX);
    ctx.fillStyle = 'rgba(237, 232, 214, 0.20)';
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.arc(cx, cy, 24, ang - 0.42, ang + 0.42);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#faf9ed';
    ctx.beginPath();
    ctx.arc(cx, cy, 3.2, 0, Math.PI * 2);
    ctx.fill();

    // Cartographic scalebar (bottom-left)
    ctx.strokeStyle = 'rgba(237, 232, 214, 0.55)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(8, h - 9); ctx.lineTo(34, h - 9);
    ctx.moveTo(8, h - 12); ctx.lineTo(8, h - 9);
    ctx.moveTo(34, h - 12); ctx.lineTo(34, h - 9);
    ctx.stroke();
    ctx.fillStyle = 'rgba(237, 232, 214, 0.72)';
    ctx.font = '500 8.5px ui-monospace, monospace';
    ctx.textAlign = 'left';
    ctx.fillText(scaleLabel, 38, h - 7);

    // Subtle wind strength badge (top-right inside minimap) when weather wind is present
    var windVal = num(opts.wind);
    if (windVal !== null && windVal > 0.05) {
      ctx.fillStyle = 'rgba(218, 232, 228, 0.68)';
      ctx.font = '500 8px ui-monospace, monospace';
      ctx.textAlign = 'right';
      ctx.fillText('W ' + Math.round(windVal * 100) + '%', w - 8, 12);
    }

    return { mode: 'radar', birdCount: birdCount, scale: Number(scale.toFixed(4)), zoomMode: zoomMode, scaleLabel: scaleLabel, biomeSlug: opts.biomeSlug || 'finland' };
  }

  // Pure chapter timeline helpers (derived strictly from TidalChapterTable.CHAPTERS)
  var CHAPTER_CAPTIONS = Object.freeze({
    S1: Object.freeze({
      kicker: 'S1 · 芬兰草甸（生态样板）',
      text: '芬兰白颊黑雁草甸是独立生态样板；白额雁 3104 夜航是另一真实案例。',
      disclaimer: '提示：本场景为芬兰白颊黑雁生态样板，与 3104 白额雁夜航并非同一案例。'
    }),
    S2: Object.freeze({
      kicker: 'S2 · 爬升（示意）',
      text: '爬升过程为体验示意：3104 的 23 个实测定位是夜航截段，起飞不在记录内。'
    }),
    S3: Object.freeze({
      kicker: 'S3 · 黄昏伴飞 3104（17:00 UTC）',
      text: '17:00 UTC 暮光与西南月牙下侧后方伴飞，地面与水网远在下方展开。'
    }),
    S4: Object.freeze({
      kicker: 'S4 · 迁徙鸟群',
      text: '真实追踪个体 3104 与伴随模拟鸟群严格分开标注，不混淆实测与示意。'
    }),
    S5: Object.freeze({
      kicker: 'S5 · 月落后暗夜（19:10 UTC）',
      text: '约 19:10 UTC 月落后进入约 9 小时暗夜：仅留星光与城镇灯火，不加假光。'
    }),
    S6: Object.freeze({
      kicker: 'S6 · 黎明降落（示意 · 04:00 UTC）',
      text: '黎明降落为体验示意；3104 为白额雁，04:00 UTC 晨光中结束 11 小时夜航。'
    })
  });

  function computeChapterSegments(chapters, totalSeconds) {
    if (!Array.isArray(chapters) || !chapters.length) return [];
    var total = (typeof totalSeconds === 'number' && totalSeconds > 0) ? totalSeconds : 110;
    return chapters.map(function (c) {
      var start = num(c.startS) || 0;
      var end = num(c.endS) || start;
      var dur = Math.max(0, end - start);
      return {
        id: c.id,
        startS: start,
        endS: end,
        leftPct: Number(((start / total) * 100).toFixed(2)),
        widthPct: Number(((dur / total) * 100).toFixed(2)),
        illustrative: c.badge === 'illustrative'
      };
    });
  }

  function formatChapterCaption(snap) {
    if (!snap || !snap.chapterId) return null;
    var entry = CHAPTER_CAPTIONS[snap.chapterId];
    if (!entry) return null;
    var disc = snap.disclaimerVisible === true && !!entry.disclaimer;
    return {
      chapterId: snap.chapterId,
      kicker: entry.kicker,
      text: disc ? entry.disclaimer : entry.text,
      isIllustrative: snap.badge === 'illustrative',
      disclaimerActive: disc
    };
  }


  function clamp01(v) {
    return Math.min(1, Math.max(0, typeof v === 'number' && isFinite(v) ? v : 0));
  }
  function smoothstep(e0, e1, x) {
    if (typeof x !== 'number' || !isFinite(x)) return 0;
    var t = clamp01((x - e0) / (e1 - e0));
    return t * t * (3 - 2 * t);
  }

  // Pure kinetic flight HUD model (strictly from live engine/WorldState values; unknown -> null/0)
  function computeFlightKinematics(telemetry, metrics, acoustics, opts) {
    opts = opts || {};
    var aglM = telemetry ? num(telemetry.agl_m) : null;
    var speedMps = telemetry ? num(telemetry.airspeed_mps) : null;
    var worldY = metrics ? num(metrics.y) : null;
    var pitchRad = metrics ? num(metrics.pitch) : null;
    var yawRad = metrics ? num(metrics.yaw) : null;
    var rollDegRaw = telemetry ? num(telemetry.roll_deg) : null;
    var inThermal = !!(telemetry && telemetry.in_thermal);
    var cloudDensity = acoustics ? clamp01(acoustics.cloud_density) : 0;
    var diveWhistle = acoustics ? clamp01(acoustics.dive_whistle) : 0;
    var orographicLift = acoustics ? clamp01(acoustics.orographic_lift) : 0;
    var staminaRaw = num(opts.stamina);
    var climbingMps = num(opts.varioMps);

    var airborne = !!(opts.soaring || (aglM !== null && aglM > 3.5) || (speedMps !== null && speedMps > 8));
    var speedKmh = speedMps !== null ? Math.round(speedMps * 3.6) : null;
    var pitchDeg = pitchRad !== null ? Math.max(-60, Math.min(60, pitchRad * 57.2957795)) : 0;
    var rollDeg = rollDegRaw !== null ? Math.max(-45, Math.min(45, rollDegRaw)) : 0;
    var headingDeg = yawRad !== null ? Math.round(headingDegFromYaw(yawRad)) : null;
    var staminaPct = staminaRaw !== null ? Math.round(clamp01(staminaRaw) * 100) : null;

    var regime = 'ground';
    var regimeLabel = '地面观测';
    var tone = 'neutral';
    if (airborne) {
      if (cloudDensity > 0.35) {
        regime = 'cloud_pierce';
        regimeLabel = '破云冲刺';
        tone = 'cloud';
      } else if ((speedMps !== null && speedMps >= 26) || diveWhistle >= 0.45) {
        regime = 'fast_dive';
        regimeLabel = '高速俯冲';
        tone = 'surge';
      } else if (orographicLift > 0.5) {
        regime = 'ridge_lift';
        regimeLabel = '山坡动力升力';
        tone = 'lift';
      } else if (inThermal) {
        regime = 'thermal';
        regimeLabel = '热气流盘升';
        tone = 'lift';
      } else if (worldY !== null && worldY > 720) {
        regime = 'above_clouds';
        regimeLabel = '云海巡航';
        tone = 'zen';
      } else {
        regime = 'glide';
        regimeLabel = '滑翔巡航';
        tone = 'neutral';
      }
    }

    var lowSkim = (airborne && aglM !== null && aglM > 2 && aglM < 35 && speedMps !== null && speedMps > 14)
      ? smoothstep(35, 6, aglM) * smoothstep(14, 26, speedMps) * 0.34
      : 0;
    var streakIntensity = airborne && speedMps !== null
      ? Number(clamp01(smoothstep(13, 36, speedMps) * 0.78 + diveWhistle * 0.32 + lowSkim).toFixed(3))
      : 0;
    var updraftGlow = airborne
      ? Number(clamp01((inThermal ? 0.65 : 0) + orographicLift * 0.35).toFixed(3))
      : 0;
    var bankNorm = Math.abs(rollDeg) / 45;
    var wingtipVapor = (airborne && speedMps !== null)
      ? Number(clamp01(smoothstep(18, 34, speedMps) * (0.35 + bankNorm * 0.65 + cloudDensity * 0.45)).toFixed(3))
      : 0;
    var skimWash = (airborne && aglM !== null && aglM > 1.2 && aglM < 18 && speedMps !== null && speedMps >= 14)
      ? Number(clamp01(smoothstep(18, 3.5, aglM) * smoothstep(14, 28, speedMps)).toFixed(3))
      : 0;
    var thermalHelix = airborne
      ? Number(clamp01((inThermal ? 0.6 : 0) + orographicLift * 0.55 + (climbingMps !== null && climbingMps > 2 ? smoothstep(2, 6, climbingMps) * 0.35 : 0)).toFixed(3))
      : 0;

    return {
      airborne: airborne,
      speedKmh: speedKmh,
      speedMps: speedMps !== null ? Number(speedMps.toFixed(1)) : null,
      altMslM: worldY !== null ? Math.round(worldY) : null,
      aglM: aglM !== null ? Math.round(aglM) : null,
      pitchDeg: Number(pitchDeg.toFixed(1)),
      rollDeg: Number(rollDeg.toFixed(1)),
      headingDeg: headingDeg,
      staminaPct: staminaPct,
      varioMps: climbingMps !== null ? Number(climbingMps.toFixed(1)) : 0,
      regime: regime,
      regimeLabel: regimeLabel,
      tone: tone,
      fx: {
        streakIntensity: streakIntensity,
        cloudBurst: airborne ? Number(cloudDensity.toFixed(3)) : 0,
        updraftGlow: updraftGlow,
        wingtipVapor: wingtipVapor,
        skimWash: skimWash,
        thermalHelix: thermalHelix,
        aboveClouds: !!(airborne && worldY !== null && worldY > 720)
      }
    };
  }


  // Seasonal atmospheric & documentary expressiveness (never overrides 3104 night-flight fakeLight:false)
  var SEASON_PROFILES = Object.freeze({
    spring: Object.freeze({
      id: 'spring',
      labelZh: '春 · 融雪北归',
      shortZh: '春',
      particleKind: 'pollen',
      sunPhase: 0.22,
      mistHint: false,
      rimCss: 'radial-gradient(ellipse at 50% 42%, transparent 54%, rgba(146,214,186,0.16) 100%)',
      filterCss: 'saturate(1.06) brightness(1.02)',
      audioMod: Object.freeze({ windFreqMul: 1.06, airyMul: 1.05, warmthMul: 0.92 }),
      whisper: Object.freeze({
        kicker: '季节律动 · 春季北归',
        text: '融雪与解冻沿 53°N→69°N 逐周向北推进，雁群追随“绿波”前沿补充春季繁殖能量。'
      })
    }),
    summer: Object.freeze({
      id: 'summer',
      labelZh: '夏 · 极昼草甸',
      shortZh: '夏',
      particleKind: 'sunmote',
      sunPhase: 0.50,
      mistHint: false,
      rimCss: 'radial-gradient(ellipse at 50% 40%, transparent 56%, rgba(238,204,130,0.16) 100%)',
      filterCss: 'saturate(1.08) contrast(1.02)',
      audioMod: Object.freeze({ windFreqMul: 0.96, airyMul: 0.95, warmthMul: 1.12 }),
      whisper: Object.freeze({
        kicker: '季节律动 · 极昼育雏',
        text: '高纬短暂极昼让草甸与苔原植被快速繁茂，亲鸟与幼雏在无夜的微风中完成换羽与练飞。'
      })
    }),
    autumn: Object.freeze({
      id: 'autumn',
      labelZh: '秋 · 寒潮南迁',
      shortZh: '秋',
      particleKind: 'leaf',
      sunPhase: 0.78,
      mistHint: false,
      rimCss: 'radial-gradient(ellipse at 50% 46%, transparent 52%, rgba(226,154,84,0.20) 100%)',
      filterCss: 'sepia(0.08) saturate(1.12) contrast(1.03)',
      audioMod: Object.freeze({ windFreqMul: 1.02, airyMul: 1.08, warmthMul: 1.04 }),
      whisper: Object.freeze({
        kicker: '季节律动 · 秋季南迁',
        text: '初霜与顺风冷锋拉开南迁窗口：白额雁与黑雁群借高空尾风跨越森林、海峡与山口。'
      })
    }),
    winter: Object.freeze({
      id: 'winter',
      labelZh: '冬 · 暮色粉雪',
      shortZh: '冬',
      particleKind: 'diamond_dust',
      sunPhase: 0.89,
      mistHint: true,
      rimCss: 'radial-gradient(ellipse at 50% 44%, transparent 48%, rgba(168,118,224,0.24) 84%, rgba(114,132,232,0.32) 100%)',
      filterCss: 'saturate(1.10) contrast(1.06) hue-rotate(-6deg)',
      audioMod: Object.freeze({ windFreqMul: 1.18, airyMul: 1.16, warmthMul: 0.78 }),
      whisper: Object.freeze({
        kicker: '季节律动 · 暮色粉雪',
        text: '高寒山口与苔原进入冰晶暮色，低角度日光在漂浮雪尘中折出冷紫与玫瑰金余晖。'
      })
    })
  });

  var AUTO_BIOME_SEASON = Object.freeze({
    tundra: 'winter',
    alpine: 'winter',
    finland: 'autumn',
    wadden: 'autumn',
    adriatic: 'spring',
    levant: 'spring',
    egypt: 'summer',
    sahel: 'summer'
  });

  function resolveSeasonProfile(seasonKey, biomeSlug) {
    if (seasonKey && seasonKey !== 'auto' && SEASON_PROFILES[seasonKey]) {
      return SEASON_PROFILES[seasonKey];
    }
    var mapped = AUTO_BIOME_SEASON[biomeSlug] || 'autumn';
    return SEASON_PROFILES[mapped];
  }


  // Ordered North -> South Afro-Palearctic flyway stops (matches Track A biome indices 0..7)
  var FLYWAY_STOPS = Object.freeze([
    Object.freeze({ idx: 1, slug: 'tundra',   lat: 69.1, shortZh: '北极苔原' }),
    Object.freeze({ idx: 0, slug: 'finland',  lat: 62.3, shortZh: '芬兰湿地' }),
    Object.freeze({ idx: 5, slug: 'wadden',   lat: 53.4, shortZh: '瓦登滩涂' }),
    Object.freeze({ idx: 6, slug: 'alpine',   lat: 46.5, shortZh: '阿尔卑斯' }),
    Object.freeze({ idx: 2, slug: 'adriatic', lat: 43.0, shortZh: '亚得里亚' }),
    Object.freeze({ idx: 3, slug: 'levant',   lat: 33.1, shortZh: '黎凡特谷' }),
    Object.freeze({ idx: 4, slug: 'egypt',    lat: 31.0, shortZh: '埃及绿洲' }),
    Object.freeze({ idx: 7, slug: 'sahel',    lat: 15.2, shortZh: '萨赫勒' })
  ]);

  var TIME_OF_DAY_PRESETS = Object.freeze([
    Object.freeze({ id: 'dawn',     labelZh: '晨曦 · 06:00', phase: 0.14, night: false }),
    Object.freeze({ id: 'noon',     labelZh: '晴昼 · 12:00', phase: 0.50, night: false }),
    Object.freeze({ id: 'golden',   labelZh: '黄金 · 16:00', phase: 0.76, night: false }),
    Object.freeze({ id: 'alpenglow',labelZh: '暮光 · 18:15', phase: 0.89, night: false }),
    Object.freeze({ id: 'starlight',labelZh: '星夜 · 暗夜',  phase: 1.00, night: true  })
  ]);


  // Automatic Living World Director ("Just Play"): orchestrates biome-native season,
  // gentle cinematic daylight drift & mist automatically with zero manual switches required.
  function createWorldDirector(opts) {
    opts = opts || {};
    var cycleSeconds = (typeof opts.cycleSeconds === 'number' && opts.cycleSeconds > 10) ? opts.cycleSeconds : 420;
    var lastBiome = null;
    var baseSun = 0.76;
    var startMs = null;

    function update(ctx, nowMs) {
      ctx = ctx || {};
      if (ctx.replayActive) return null; // Never interfere with 3104 historical night replay
      var slug = ctx.biomeSlug || 'finland';
      var prof = resolveSeasonProfile('auto', slug);
      var biomeChanged = slug !== lastBiome;
      if (biomeChanged) {
        lastBiome = slug;
        baseSun = typeof prof.sunPhase === 'number' ? prof.sunPhase : 0.76;
        startMs = typeof nowMs === 'number' ? nowMs : 0;
      }
      if (startMs === null) startMs = typeof nowMs === 'number' ? nowMs : 0;
      var elapsedS = Math.max(0, ((typeof nowMs === 'number' ? nowMs : startMs) - startMs) / 1000);
      // Gentle +/-0.09 cinematic solar drift around the biome's signature light
      var drift = Math.sin((elapsedS / cycleSeconds) * Math.PI * 2) * 0.13;
      var sunPhase = Math.max(0.12, Math.min(0.96, baseSun + drift));
      return {
        biomeSlug: slug,
        biomeChanged: biomeChanged,
        season: prof,
        sunPhase: Number(sunPhase.toFixed(3)),
        mist: !!prof.mistHint
      };
    }

    return {
      update: update,
      reset: function () { lastBiome = null; startMs = null; }
    };
  }


  // Organic Expedition & Flight-Moment Discovery Tracker (zero UI clutter, triggers poetic whisper + harmonic chime)
  var EXPEDITION_MOMENTS = Object.freeze({
    cloud_pierce: Object.freeze({
      kicker: '航迹发现 · 冲破云海',
      text: '已跃出 720 m 积云顶，上方进入高空稀薄平流视野，阳光与远山余晖无遮挡展开。',
      freqHz: 587.33
    }),
    water_skim: Object.freeze({
      kicker: '航迹发现 · 贴水疾掠',
      text: '低空贴近湖面高速滑翔可借地面效应降低诱导阻力，是水鸟长途省力的经典姿态。',
      freqHz: 493.88
    }),
    ridge_soar: Object.freeze({
      kicker: '航迹发现 · 借风盘升',
      text: '成功切入山脊迎风坡动力气流：大型迁徙猛禽与雁群常借山坡上升流无振翅爬高。',
      freqHz: 523.25
    }),
    glacial_pass: Object.freeze({
      kicker: '地标抵达 · 冰川垭口',
      text: '穿越北境冰川垭口：山脉隘口天然汇聚风道，是跨洲候鸟越岭的关键通道。',
      freqHz: 659.25
    }),
    high_summit: Object.freeze({
      kicker: '航迹发现 · 千米云巅',
      text: '突破 1,100 m 高空巡航层：部分白额雁实测椭球高亦可达 1,600 m 以上。',
      freqHz: 698.46
    }),
    flyway_voyager: Object.freeze({
      kicker: '迁徙远征 · 跨越三境',
      text: '已连续踏足欧非迁徙带 3 个以上生态区，感受从高纬苔原到温暖湿地的气候梯度。',
      freqHz: 528.0
    }),
    meltwater_cascade: Object.freeze({
      kicker: '自然奇观 · 悬谷融瀑',
      text: '冰斗湖溢流沿陡崖跌落，背光谷底形成冷湿水雾微气候带，吸引高空越岭鸟类盘旋。',
      freqHz: 622.25
    }),
    cirque_tarn: Object.freeze({
      kicker: '自然奇观 · 高山冰斗湖',
      text: '冰川刨蚀洼地蓄积的翠蓝融水湖，是翻越高山屏障途中罕见的高海拔补水点。',
      freqHz: 554.37
    })
  });

  function createExpeditionTracker() {
    var unlocked = Object.create(null);
    var visitedBiomes = Object.create(null);

    function check(ctx) {
      ctx = ctx || {};
      if (ctx.replayActive) return null;
      if (ctx.biomeSlug) visitedBiomes[ctx.biomeSlug] = true;

      var hit = null;
      if (!unlocked.cloud_pierce && ctx.aboveClouds) {
        hit = 'cloud_pierce';
      } else if (!unlocked.high_summit && num(ctx.worldY) !== null && ctx.worldY >= 1100) {
        hit = 'high_summit';
      } else if (!unlocked.glacial_pass && num(ctx.camX) !== null && num(ctx.camZ) !== null && Math.hypot(ctx.camX - (-280), ctx.camZ - (-2480)) < 460) {
        hit = 'glacial_pass';
      } else if (!unlocked.water_skim && ctx.airborne && num(ctx.aglM) !== null && ctx.aglM > 1.8 && ctx.aglM < 22 && num(ctx.speedMps) !== null && ctx.speedMps >= 18) {
        hit = 'water_skim';
      } else if (!unlocked.ridge_soar && ctx.airborne && ctx.orographicLift > 0.5) {
        hit = 'ridge_soar';
      } else if (!unlocked.flyway_voyager && Object.keys(visitedBiomes).length >= 3) {
        hit = 'flyway_voyager';
      } else if (!unlocked.meltwater_cascade && num(ctx.cascadeDistM) !== null && ctx.cascadeDistM <= 260 && ctx.cascadeActive) {
        hit = 'meltwater_cascade';
      } else if (!unlocked.cirque_tarn && num(ctx.tarnDistM) !== null && ctx.tarnDistM <= 320 && ctx.cascadeActive) {
        hit = 'cirque_tarn';
      }

      if (hit) {
        unlocked[hit] = true;
        var m = EXPEDITION_MOMENTS[hit];
        return {
          id: hit,
          kicker: m.kicker,
          text: m.text,
          freqHz: m.freqHz,
          unlockedCount: Object.keys(unlocked).length,
          totalCount: Object.keys(EXPEDITION_MOMENTS).length
        };
      }
      return null;
    }

    return {
      check: check,
      get unlockedIds() { return Object.keys(unlocked); },
      get count() { return Object.keys(unlocked).length; }
    };
  }


  // Distinct wildlife guilds & flight styles across the 8 Afro-Palearctic biomes
  var BIOME_WILDLIFE_GUILDS = Object.freeze({
    finland:  Object.freeze({ primary: 'goose',  secondary: 'wader',  skyStyle: 'mixed_flock',      murmuration: true,  microFauna: 'dragonfly', tint: 'rgba(26,34,38,0.40)',  labelZh: '白颊黑雁 · 湿地涉禽' }),
    tundra:   Object.freeze({ primary: 'goose',  secondary: 'raptor', skyStyle: 'v_formation',      murmuration: false, microFauna: 'bunting',   tint: 'rgba(34,42,50,0.38)',  labelZh: '苔原雁群 · 雪鸮猛禽' }),
    wadden:   Object.freeze({ primary: 'wader',  secondary: 'goose',  skyStyle: 'darting',          murmuration: true,  microFauna: 'swallow',   tint: 'rgba(228,236,242,0.52)', labelZh: '蛎鹬涉禽群 · 滩涂雁群' }),
    alpine:   Object.freeze({ primary: 'raptor', secondary: 'goose',  skyStyle: 'thermal_circling', murmuration: false, microFauna: 'chough',    tint: 'rgba(28,24,20,0.44)',  labelZh: '高山金雕 · 越岭雁阵' }),
    adriatic: Object.freeze({ primary: 'wader',  secondary: 'raptor', skyStyle: 'darting',          murmuration: false, microFauna: 'swallow',   tint: 'rgba(236,242,248,0.54)', labelZh: '海鸥剪水鹱 · 崖壁猛禽' }),
    levant:   Object.freeze({ primary: 'crane',  secondary: 'raptor', skyStyle: 'thermal_circling', murmuration: false, microFauna: 'swift',     tint: 'rgba(42,36,28,0.42)',  labelZh: '白鹳灰鹤群 · 裂谷猛禽' }),
    egypt:    Object.freeze({ primary: 'crane',  secondary: 'wader',  skyStyle: 'thermal_circling', murmuration: false, microFauna: 'dragonfly', tint: 'rgba(232,226,214,0.48)', labelZh: '尼罗河鹭群 · 绿洲水鸟' }),
    sahel:    Object.freeze({ primary: 'crane',  secondary: 'wader',  skyStyle: 'mixed_flock',      murmuration: true,  microFauna: 'dragonfly', tint: 'rgba(46,38,26,0.42)',  labelZh: '冠鹤鸭群 · 泛滥平原水鸟' })
  });

  // V44/V45 alpine cirque tarns & hanging-valley meltwater cascades proximity (aligned with terrain_material.wgsl)
  var ARID_NO_CASCADE = Object.freeze({ levant: true, egypt: true, sahel: true });
  function computeCascadeProximity(camX, camZ, worldY, biomeSlug, season, replayActive, yawRad) {
    var empty = {
      cascadeDistM: null, cascadeIntensity: 0, sprayIntensity: 0, cascadePan: 0,
      tarnDistM: null, nearCascadeId: null, nearTarnId: null,
      cascadeActive: false, icefall: false
    };
    if (replayActive || num(camX) === null || num(camZ) === null) return empty;
    var slug = biomeSlug || 'finland';
    if (ARID_NO_CASCADE[slug]) return empty;
    var c1 = Math.hypot(camX - (-115), camZ - (-1920));
    var c2 = Math.hypot(camX - 1465, camZ - (-1900));
    var cDist = Math.min(c1, c2);
    var nearCascadeId = c1 <= c2 ? 'west-cascade' : 'east-cascade';
    var nearCx = c1 <= c2 ? -115 : 1465;
    var nearCz = c1 <= c2 ? -1920 : -1900;
    var cascadePan = 0;
    var cHead = headingDegFromYaw(yawRad);
    if (cHead !== null) {
      var cBrg = ((Math.atan2(nearCx - camX, -(nearCz - camZ)) * 180) / Math.PI + 360) % 360;
      var cDiff = ((cBrg - cHead + 540) % 360) - 180;
      cascadePan = Number(Math.max(-0.85, Math.min(0.85, Math.sin((cDiff * Math.PI) / 180) * 0.85)).toFixed(2));
    }
    var t1 = Math.hypot(camX - (-260), camZ - (-2380));
    var t2 = Math.hypot(camX - 1520, camZ - (-2320));
    var tDist = Math.min(t1, t2);
    var nearTarnId = t1 <= t2 ? 'nw-tarn' : 'east-tarn';
    var icefall = (season === 'winter' || slug === 'tundra');
    var cInt = cDist < 540 ? Math.max(0, 1 - cDist / 540) : 0;
    if (icefall) cInt *= 0.32;
    var y = num(worldY);
    var sprayY = (y === null || (y >= 115 && y <= 340)) ? 1 : Math.max(0, 1 - Math.abs(y - 220) / 180);
    var sprayInt = (!icefall && cDist < 260) ? Math.max(0, (1 - cDist / 260) * sprayY) : 0;
    return {
      cascadeDistM: Math.round(cDist),
      cascadeIntensity: Number(cInt.toFixed(3)),
      sprayIntensity: Number(sprayInt.toFixed(3)),
      cascadePan: cascadePan,
      tarnDistM: Math.round(tDist),
      nearCascadeId: nearCascadeId,
      nearTarnId: nearTarnId,
      cascadeActive: true,
      icefall: icefall
    };
  }

  // Natural documentary sunlit atmospheric glare / crepuscular lens sweep (strictly 0 in night & 3104 replay)
  function computeSunGlare(yawRad, sunPhase, pitchDeg, night, replayActive) {
    var zero = { intensity: 0, xNorm: 0, warm: false };
    if (replayActive || night) return zero;
    var heading = headingDegFromYaw(yawRad);
    var sp = num(sunPhase);
    if (heading === null || sp === null) return zero;
    // Sun sweeps East (95°) -> South (180°) -> West (265°) across sunPhase 0.08..0.92
    var sunAz = 95 + Math.max(0, Math.min(1, sp)) * 170;
    var diff = ((sunAz - heading + 540) % 360) - 180;
    if (Math.abs(diff) > 68) return zero;
    var align = Math.cos((diff / 68) * (Math.PI * 0.5));
    var golden = 1 - Math.min(1, Math.abs(sp - 0.5) * 1.15);
    var lowSunBoost = (sp < 0.28 || sp > 0.72) ? 1.0 : (0.45 + 0.35 * (1 - golden));
    var pitchGate = (typeof pitchDeg === 'number' && pitchDeg < -28) ? 0.25 : 1.0;
    var intensity = Number(clamp01(align * align * lowSunBoost * pitchGate * 0.65).toFixed(3));
    return {
      intensity: intensity,
      xNorm: Number(Math.max(-1, Math.min(1, diff / 68)).toFixed(3)),
      warm: (sp < 0.28 || sp > 0.72)
    };
  }

  // Real-time spatial proximity to live 3D flock & raptor + low-altitude micro-fauna gating
  function computeWildlifeProximity(radar, yawRad, airborne, aglM, replayActive) {
    var empty = {
      flockDistM: null, flockPan: 0, draftingFlock: false,
      raptorDistM: null, raptorPan: 0, raptorNear: false, raptorDiving: false,
      microFaunaActive: false
    };
    if (replayActive) return empty;
    var agl = num(aglM);
    var microActive = (agl !== null && agl < 55);
    if (!radar || !Array.isArray(radar.player) || radar.player.length < 2) {
      empty.microFaunaActive = microActive;
      return empty;
    }
    var px = radar.player[0], pz = radar.player[1];
    var heading = headingDegFromYaw(yawRad);
    function relPan(tx, tz) {
      if (heading === null) return 0;
      var brg = ((Math.atan2(tx - px, -(tz - pz)) * 180) / Math.PI + 360) % 360;
      var diff = ((brg - heading + 540) % 360) - 180;
      return Number(Math.max(-0.85, Math.min(0.85, Math.sin((diff * Math.PI) / 180) * 0.85)).toFixed(2));
    }
    var flockDistM = null, flockPan = 0;
    if (Array.isArray(radar.birds) && radar.birds.length > 0) {
      var minD = Infinity, nearX = px, nearZ = pz, airCount = 0;
      for (var i = 0; i < radar.birds.length; i++) {
        var b = radar.birds[i];
        if (!Array.isArray(b) || b.length < 2) continue;
        if (!b[2]) airCount++;
        var d = Math.hypot(b[0] - px, b[1] - pz);
        if (d < minD) { minD = d; nearX = b[0]; nearZ = b[1]; }
      }
      if (isFinite(minD)) {
        flockDistM = Math.round(minD);
        flockPan = relPan(nearX, nearZ);
      }
      var drafting = !!(airborne && airCount > 0 && flockDistM !== null && flockDistM <= 68);
      empty.flockDistM = flockDistM;
      empty.flockPan = flockPan;
      empty.draftingFlock = drafting;
    }
    if (Array.isArray(radar.raptor) && radar.raptor.length >= 2) {
      var rd = Math.round(Math.hypot(radar.raptor[0] - px, radar.raptor[1] - pz));
      empty.raptorDistM = rd;
      empty.raptorPan = relPan(radar.raptor[0], radar.raptor[1]);
      empty.raptorNear = rd <= 85;
      empty.raptorDiving = !!radar.raptor[2];
    }
    empty.microFaunaActive = microActive;
    return empty;
  }

  // Living multi-species ecological director: reacts immediately to flock panic & raptor dives,
  // and weaves natural biome-specific wildlife calls when flying below 420m AGL.
  function createWildlifeChorus(opts) {
    opts = opts || {};
    var minGapMs = (typeof opts.minGapMs === 'number' && opts.minGapMs > 500) ? opts.minGapMs : 6800;
    var prevPhase = null;
    var prevRaptorDive = false;
    var lastCallMs = -1e9;
    var lastDraftMs = -1e9;
    var draftWhispered = false;
    var lastMicroMs = -1e9;
    var callSeq = 0;

    function update(ctx, nowMs) {
      ctx = ctx || {};
      nowMs = typeof nowMs === 'number' ? nowMs : 0;
      if (ctx.replayActive) return [];
      var events = [];
      var phase = ctx.phase || null;
      var raptorDive = !!ctx.raptorDive;
      var aglM = num(ctx.aglM);
      var slug = ctx.biomeSlug || 'finland';
      var guildInfo = BIOME_WILDLIFE_GUILDS[slug] || BIOME_WILDLIFE_GUILDS.finland;

      // 1. Immediate high-energy flock panic cascade on transition into collective_takeoff
      if (phase === 'collective_takeoff' && prevPhase !== 'collective_takeoff') {
        events.push({
          kind: 'flock_takeoff_wave',
          payload: { count: Math.min(8, Math.max(5, ctx.birdCount || 6)) },
          whisper: {
            kicker: '生态动态 · 集体惊飞',
            text: '警戒哨兵发出信号后整群在 1 秒内同步振翅升空，以密集队形干扰捕食者锁定。'
          }
        });
      }
      // 2. Immediate raptor dive screech on transition into hawk dive
      if (raptorDive && !prevRaptorDive) {
        events.push({
          kind: 'raptor_dive',
          payload: { biomeSlug: slug },
          whisper: {
            kicker: '生态动态 · 猛禽俯冲',
            text: '毛脚鵟收拢双翼沿气流高速俯冲掠过草甸，瞬间拉高整片湿地的警戒张力。'
          }
        });
      }
      prevPhase = phase;
      prevRaptorDive = raptorDive;

      // 2b. Close-range flock slipstream drafting (airborne within 68m of airborne flock)
      if (ctx.draftingFlock && (nowMs - lastDraftMs >= 2600)) {
        lastDraftMs = nowMs;
        var draftEv = { kind: 'flock_slipstream', payload: { pan: typeof ctx.flockPan === 'number' ? ctx.flockPan : 0 } };
        if (!draftWhispered) {
          draftWhispered = true;
          draftEv.whisper = {
            kicker: '并翼伴飞 · 编队尾流',
            text: '贴近雁阵翼尖上升涡流，鸟群借由协同编队可显著降低长途迁徙能耗。'
          };
        }
        events.push(draftEv);
      }

      // 2c. Low-altitude wetland/meadow micro-fauna hum (< 55m AGL, non-winter/non-tundra)
      if (ctx.microFaunaActive && guildInfo.microFauna === 'dragonfly' && ctx.season !== 'winter' && (nowMs - lastMicroMs >= 5200)) {
        lastMicroMs = nowMs;
        events.push({
          kind: 'insect_buzz',
          payload: { pan: Number((Math.sin(nowMs * 0.003) * 0.65).toFixed(2)) }
        });
      }
      // 2d. Shoreline skimming waterbird splash & melodic curlew song near water edge
      if (ctx.shorelineSkim && ctx.season !== 'winter' && (nowMs - lastMicroMs >= 4800)) {
        lastMicroMs = nowMs;
        events.push({
          kind: (callSeq % 2 === 0) ? 'water_bird_splash' : 'curlew_song',
          payload: { pan: Number((Math.cos(nowMs * 0.0021) * 0.68).toFixed(2)) }
        });
      }

      // 3. Organic biome-specific multi-species calls (attenuates cleanly above 420m AGL)
      if ((aglM === null || aglM < 420) && (nowMs - lastCallMs >= minGapMs)) {
        lastCallMs = nowMs;
        callSeq++;
        var pickGuild = (callSeq % 3 === 0) ? guildInfo.secondary : guildInfo.primary;
        var altGain = aglM === null ? 0.65 : Math.max(0.18, 1 - aglM / 460);
        var pan = Math.sin(callSeq * 2.17) * 0.72;
        events.push({
          kind: 'wildlife_call',
          payload: { guild: pickGuild, gain: Number(altGain.toFixed(2)), pan: Number(pan.toFixed(2)) }
        });
      }
      return events;
    }

    return {
      update: update,
      reset: function () { prevPhase = null; prevRaptorDive = false; lastCallMs = -1e9; lastDraftMs = -1e9; draftWhispered = false; lastMicroMs = -1e9; }
    };
  }

  // Wingman Lock-On Auto-Follow steering: smoothly tracks live 3D flock or raptor
  function computeFollowGuidance(mode, camX, camZ, camY, yawRad, radar) {
    var off = { active: false, mode: 'off', targetLabel: '', distM: null, desiredYaw: yawRad || 0, desiredPitch: 0, forward: 0, vertical: 0, targetX: null, targetZ: null };
    if (!mode || mode === 'off' || !radar || num(camX) === null || num(camZ) === null) return off;
    var tx = null, tz = null, targetY = 128, label = '', followDist = 34;
    if (mode === 'flock' && Array.isArray(radar.birds) && radar.birds.length > 0) {
      var ax = 0, az = 0, ac = 0, bx = 0, bz = 0;
      for (var i = 0; i < radar.birds.length; i++) {
        var b = radar.birds[i];
        if (!Array.isArray(b) || b.length < 2) continue;
        bx += b[0]; bz += b[1];
        if (!b[2]) { ax += b[0]; az += b[1]; ac++; }
      }
      tx = ac > 0 ? (ax / ac) : (bx / radar.birds.length);
      tz = ac > 0 ? (az / ac) : (bz / radar.birds.length);
      targetY = ac > 0 ? 128 : 98;
      label = ac > 0 ? '白颊黑雁阵' : '草甸歇脚雁群';
      followDist = 32;
    } else if (mode === 'raptor' && Array.isArray(radar.raptor) && radar.raptor.length >= 2) {
      tx = radar.raptor[0];
      tz = radar.raptor[1];
      var diving = !!radar.raptor[2];
      targetY = diving ? 112 : 162;
      label = diving ? '俯冲毛脚鵟' : '巡航毛脚鵟';
      followDist = 38;
    } else {
      return off;
    }
    var dx = tx - camX, dz = tz - camZ;
    var dist = Math.hypot(dx, dz);
    // Convention: yaw=0 -> North (-Z), +yaw -> West (-X)
    var desiredYaw = Math.atan2(-dx, -dz);
    var curY = num(camY) !== null ? camY : targetY;
    var dy = targetY - curY;
    var desiredPitch = Math.max(-0.42, Math.min(0.38, Math.atan2(dy, Math.max(45, dist))));
    var forward = dist > followDist + 18 ? 1 : (dist > followDist ? 0.55 : 0.25);
    var vertical = dy > 10 ? 0.8 : (dy < -10 ? -0.7 : 0);
    return {
      active: true,
      mode: mode,
      targetLabel: label,
      distM: Math.round(dist),
      desiredYaw: Number(desiredYaw.toFixed(4)),
      desiredPitch: Number(desiredPitch.toFixed(4)),
      forward: forward,
      vertical: vertical,
      targetX: tx,
      targetZ: tz
    };
  }

  // National Geographic-style Wildlife Photo Field Guide (10 collectible moments/species)
  var PHOTO_SUBJECTS = Object.freeze([
    Object.freeze({ id: 'raptor_dive',        title: '毛脚鵟高速俯冲', subtitle: '猛禽收翼掠过草甸的瞬间' }),
    Object.freeze({ id: 'raptor_patrol',      title: '巡航毛脚鵟',     subtitle: '盘旋在湿地上空的空中猎手' }),
    Object.freeze({ id: 'flock_flight',       title: '白颊黑雁阵',     subtitle: '同步振翅的迁徙雁群' }),
    Object.freeze({ id: 'meltwater_cascade',  title: '悬谷冰壁融瀑',   subtitle: '高山冰斗湖溢流跌落陡崖' }),
    Object.freeze({ id: 'cirque_tarn',        title: '高山翠蓝冰斗湖', subtitle: '冰川洼地蓄积的高海拔融水湖' }),
    Object.freeze({ id: 'glacial_pass',       title: '北境冰川垭口',   subtitle: '跨洲候鸟越岭的天然风道' }),
    Object.freeze({ id: 'wetland_murmuration',title: '湿地协同鸟浪',   subtitle: '同步压坡反光的涉禽编队' }),
    Object.freeze({ id: 'water_skim_terns',   title: '湖岸掠水白鹭',   subtitle: '贴近湖面滑翔的浅水精灵' }),
    Object.freeze({ id: 'cloud_sea',          title: '云海之巅',       subtitle: '720 米积云顶之上的高空视野' }),
    Object.freeze({ id: 'flyway_biome',       title: '欧非迁徙风貌',   subtitle: '跨越纬度的自然生境画卷' })
  ]);

  function createPhotoJournal() {
    var collected = Object.create(null);

    function capture(ctx) {
      ctx = ctx || {};
      var id = 'flyway_biome';
      var stars = 2;
      if (ctx.raptorDiving && num(ctx.raptorDistM) !== null && ctx.raptorDistM <= 260) {
        id = 'raptor_dive'; stars = 3;
      } else if (ctx.draftingFlock || (num(ctx.flockDistM) !== null && ctx.flockDistM <= 180)) {
        id = 'flock_flight'; stars = ctx.draftingFlock ? 3 : 2;
      } else if (num(ctx.raptorDistM) !== null && ctx.raptorDistM <= 220) {
        id = 'raptor_patrol'; stars = ctx.raptorDistM <= 110 ? 3 : 2;
      } else if (ctx.cascadeActive && num(ctx.cascadeDistM) !== null && ctx.cascadeDistM <= 360) {
        id = 'meltwater_cascade'; stars = ctx.cascadeDistM <= 180 ? 3 : 2;
      } else if (ctx.cascadeActive && num(ctx.tarnDistM) !== null && ctx.tarnDistM <= 380) {
        id = 'cirque_tarn'; stars = 3;
      } else if (ctx.aboveClouds) {
        id = 'cloud_sea'; stars = 3;
      } else if (ctx.shorelineSkim) {
        id = 'water_skim_terns'; stars = 2;
      } else if (ctx.biomeSlug === 'wadden' || ctx.biomeSlug === 'finland' || ctx.biomeSlug === 'sahel') {
        id = 'wetland_murmuration'; stars = 2;
      } else if (num(ctx.passDistM) !== null && ctx.passDistM <= 520) {
        id = 'glacial_pass'; stars = 3;
      }
      var meta = PHOTO_SUBJECTS.find(function (s) { return s.id === id; }) || PHOTO_SUBJECTS[PHOTO_SUBJECTS.length - 1];
      var isNew = !collected[id];
      collected[id] = Math.max(collected[id] || 0, stars);
      return {
        id: meta.id,
        title: meta.title,
        subtitle: meta.subtitle,
        stars: stars,
        isNew: isNew,
        count: Object.keys(collected).length,
        total: PHOTO_SUBJECTS.length
      };
    }

    return {
      capture: capture,
      get count() { return Object.keys(collected).length; },
      get total() { return PHOTO_SUBJECTS.length; }
    };
  }

  var api = {
    MINIMAP_RECT: MINIMAP_RECT,
    BIOME_WHISPERS: BIOME_WHISPERS,
    EXPERIENCE_CATALOG: EXPERIENCE_CATALOG,
    SCIENCE_ARRIVAL_3104: SCIENCE_ARRIVAL_3104,
    headingDegFromYaw: headingDegFromYaw,
    MOONSET_3104_UTC_MS: MOONSET_3104_UTC_MS,
    BIOME_MAP_PALETTES: BIOME_MAP_PALETTES,
    V34_LANDMARKS: V34_LANDMARKS,
    computeCompassMarks: computeCompassMarks,
    computeCompassLandmarks: computeCompassLandmarks,
    formatTelemetryStamp: formatTelemetryStamp,
    createWhisperDirector: createWhisperDirector,
    FLYWAY_STOPS: FLYWAY_STOPS,
    TIME_OF_DAY_PRESETS: TIME_OF_DAY_PRESETS,
    SEASON_PROFILES: SEASON_PROFILES,
    resolveSeasonProfile: resolveSeasonProfile,
    createWorldDirector: createWorldDirector,
    EXPEDITION_MOMENTS: EXPEDITION_MOMENTS,
    createExpeditionTracker: createExpeditionTracker,
    BIOME_WILDLIFE_GUILDS: BIOME_WILDLIFE_GUILDS,
    computeSunGlare: computeSunGlare,
    computeCascadeProximity: computeCascadeProximity,
    computeFollowGuidance: computeFollowGuidance,
    PHOTO_SUBJECTS: PHOTO_SUBJECTS,
    createPhotoJournal: createPhotoJournal,
    computeWildlifeProximity: computeWildlifeProximity,
    createWildlifeChorus: createWildlifeChorus,
    computeFlightKinematics: computeFlightKinematics,
    computeChapterSegments: computeChapterSegments,
    formatChapterCaption: formatChapterCaption,
    drawRectMinimap: drawRectMinimap
  };
  global.TidalImmersionHud = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
