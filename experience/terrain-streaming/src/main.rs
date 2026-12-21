//! 02号工位：《潮汐重影》全球真实地形与动态加载独立验证入口
//!
//! 实测输出：
//! 1. 芬兰真实 DEM (`finland-129x129.f32`) 简化算法误差对比（Martini RTIN vs Delatin-Greedy vs Regular Grid）
//! 2. PMTiles v3 单文件按需读取验证（<= 256 KB/瓦片预算、实际字节范围读取量）
//! 3. 不同飞行高度（低空 180m / 中空 1200m / 高空 6500m + LOD 热力视图）真实 wgpu 1280×720 渲染截图
//! 4. 连续跨瓦片 120 帧飞行测试（前瞻预加载、LRU 内存回收、祖先低精度回退、帧时间分布）
//! 5. 860 km 长距离双精度 WGS84 + 局部浮动原点精度测试（为 3104 号路线预留接口验证）

use std::path::{Path, PathBuf};

use glam::Vec3;
use serde_json::json;

use tidal_terrain_streaming::geo::{haversine_m, FloatingOrigin, GeoCoord, TileId};
use tidal_terrain_streaming::mesher::{benchmark_algorithms, TerrainVertex};
use tidal_terrain_streaming::pmtiles::{PmTilesArchive, TileSource};
use tidal_terrain_streaming::renderer::OffscreenTerrainRenderer;
use tidal_terrain_streaming::streamer::{FlightLookahead, StreamConfig, TerrainStreamer};

fn main() -> Result<(), String> {
    let args: Vec<String> = std::env::args().collect();
    let data_dir = PathBuf::from(
        args.get(1)
            .map(String::as_str)
            .unwrap_or("../data/terrain"),
    );
    let out_dir = PathBuf::from(
        args.get(2)
            .map(String::as_str)
            .unwrap_or("out_verify"),
    );
    std::fs::create_dir_all(&out_dir).map_err(|e| e.to_string())?;

    // -----------------------------------------------------------------------
    // 1. 真实芬兰 DEM 简化算法误差基准（Martini vs Delatin vs Regular Grid）
    // -----------------------------------------------------------------------
    let f32_path = data_dir.join("finland-129x129.f32");
    let raw_bytes = std::fs::read(&f32_path)
        .map_err(|e| format!("read {}: {e}", f32_path.display()))?;
    let finland_heights: Vec<f32> = raw_bytes
        .chunks_exact(4)
        .map(|c| f32::from_le_bytes([c[0], c[1], c[2], c[3]]))
        .collect();
    let algo_bench = benchmark_algorithms(129, &finland_heights);
    println!("=== 1. ALGORITHM BENCHMARK (Finland 129x129 real DEM) ===");
    for r in &algo_bench {
        println!(
            "  {:<15} {:<24} | verts={:5} tris={:5} | gpu={:6} B | build={:6.2} ms | RMSE={:.3}m p95={:.3}m max={:.3}m",
            r.algorithm, r.param_label, r.vertices, r.triangles, r.gpu_bytes, r.build_ms, r.rmse_m, r.p95_abs_m, r.max_abs_m
        );
    }

    // -----------------------------------------------------------------------
    // 2. 打开 PMTiles v3 单文件按需瓦片档案（芬兰 z8/z9/z10 真实金字塔）
    // -----------------------------------------------------------------------
    let pm_path = data_dir.join("finland_q16.pmtiles");
    let archive = PmTilesArchive::open(&pm_path)?;
    println!(
        "\n=== 2. PMTILES V3 ARCHIVE ===\n  path={} | archive_bytes={} | tiles={} | zoom={}..={} | max_tile_bytes={} ({:.1} KB <= 256 KB)",
        pm_path.display(),
        archive.archive_bytes,
        archive.tile_count(),
        archive.min_zoom,
        archive.max_zoom,
        archive.max_tile_bytes(),
        archive.max_tile_bytes() as f64 / 1024.0
    );

    // -----------------------------------------------------------------------
    // 3. 初始化真实 wgpu 1280x720 离屏渲染器
    // -----------------------------------------------------------------------
    let renderer = OffscreenTerrainRenderer::new(1280, 720)?;
    println!("\n=== 3. WGPU RENDERER ===\n  adapter={}", renderer.adapter_info);

    let root_tiles = [TileId::new(8, 149, 71)];
    let center_lat = 62.28;
    let center_lon = 30.28;

    let mut cfg = StreamConfig::default();
    cfg.max_loads_per_frame = 8; // 截图阶段允许快速收齐当前视域瓦片
    let mut streamer = TerrainStreamer::new(center_lat, center_lon, cfg);

    // 多高度截图规格：(名称, AGL 米, 相机俯角偏移, 调试LOD着色)
    let shots = [
        ("alt_low_180m",   180.0f64,  2800.0f32, -0.06f32, false),
        ("alt_mid_1200m",  1200.0f64, 5200.0f32, -0.22f32, false),
        ("alt_high_6500m", 6500.0f64, 14000.0f32,-0.45f32, false),
        ("alt_mid_lod_debug", 1200.0f64, 5200.0f32, -0.22f32, true),
    ];

    let mut shot_metrics = Vec::new();
    println!("\n=== 4. MULTI-ALTITUDE WGPU SCREENSHOTS ===");
    for (name, agl_m, look_dist, pitch_ratio, debug_lod) in shots {
        let lookahead = FlightLookahead {
            utc_ms: 1_412_096_406_000,
            current: GeoCoord::new_agl(center_lat, center_lon, agl_m),
            velocity_mps: [22.0, 0.0, 12.0],
            future_waypoints: vec![
                GeoCoord::new_agl(center_lat - 0.05, center_lon + 0.08, agl_m),
                GeoCoord::new_agl(center_lat - 0.12, center_lon + 0.16, agl_m),
            ],
        };
        // 运行 3 帧让流式瓦片完全稳定
        let mut tiles = Vec::new();
        let mut stats = Default::default();
        for _ in 0..3 {
            let (t, s) = streamer.update(&archive, &lookahead, agl_m, &root_tiles)?;
            tiles = t;
            stats = s;
        }
        let ground_asl = streamer
            .sample_ground_asl(center_lat, center_lon)
            .map(|g| g.asl_m)
            .unwrap_or(100.0);
        let cam_pos = streamer
            .origin
            .geo_to_local_planar_f32(center_lat, center_lon, ground_asl + agl_m);
        let cam_target = cam_pos
            + Vec3::new(look_dist * 0.65, look_dist * pitch_ratio, look_dist * 0.75);

        let all_verts: Vec<TerrainVertex> = tiles
            .iter()
            .flat_map(|t| t.vertices.iter().copied())
            .collect();
        let ppm_path = out_dir.join(format!("{name}.ppm"));
        let frame_ms = renderer.render_frame(
            &all_verts,
            cam_pos,
            cam_target,
            62.0,
            debug_lod,
            Some(Path::new(&ppm_path)),
        )?;
        println!(
            "  {:<18} | AGL={:6.0}m | ground_ASL={:.1}m | tiles={} (z{}..z{}, fb={}) | tris={} (skirts={}) | frame={:.2}ms",
            name, agl_m, ground_asl, stats.active_tiles, stats.min_zoom_rendered, stats.max_zoom_rendered,
            stats.fallback_tiles, stats.total_triangles, stats.skirt_triangles, frame_ms
        );
        shot_metrics.push(json!({
            "name": name,
            "agl_m": agl_m,
            "ground_asl_m": ground_asl,
            "active_tiles": stats.active_tiles,
            "min_zoom": stats.min_zoom_rendered,
            "max_zoom": stats.max_zoom_rendered,
            "fallback_tiles": stats.fallback_tiles,
            "total_triangles": stats.total_triangles,
            "skirt_triangles": stats.skirt_triangles,
            "frame_ms": frame_ms,
        }));
    }

    // -----------------------------------------------------------------------
    // 5. 连续跨瓦片移动测试（120 帧，严格 1.5 MB 紧张缓存验证 LRU 回收与祖先回退）
    // -----------------------------------------------------------------------
    println!("\n=== 5. CONTINUOUS CROSS-TILE FLIGHT TEST (120 frames, tight LRU budget) ===");
    let tight_cfg = StreamConfig {
        min_zoom: 8,
        max_zoom: 10,
        max_cache_bytes: 1_000_000, // 故意压低到 1.4 MB，实测触发真实 LRU 回收与祖先低精度回退
        max_loads_per_frame: 1,
        ..StreamConfig::default()
    };
    let mut flight_streamer = TerrainStreamer::new(62.55, 29.85, tight_cfg);
    let mut frame_times_ms = Vec::with_capacity(120);
    let mut load_times_ms = Vec::with_capacity(120);
    let mut max_tris = 0usize;
    let mut min_active_tiles = usize::MAX;
    let mut max_cache_bytes = 0usize;
    let mut total_hole_frames = 0usize;
    let mut total_reanchors = 0usize;
    let mut prev_pos = (62.55f64, 29.85f64);
    let mut flight_dist_m = 0.0f64;

    for step in 0..120 {
        let u = step as f64 / 119.0;
        let lat = 62.55 + (61.85 - 62.55) * u;
        let lon = 29.85 + (30.90 - 29.85) * u;
        flight_dist_m += haversine_m(prev_pos.0, prev_pos.1, lat, lon);
        prev_pos = (lat, lon);
        // 动态高度起伏（400m -> 2200m -> 350m）检验高度变化下 LOD 平滑切换
        let agl = 400.0 + 1800.0 * (u * std::f64::consts::PI).sin();

        let future: Vec<GeoCoord> = (1..=3)
            .map(|k| {
                let uf = (u + k as f64 * 0.04).min(1.0);
                GeoCoord::new_agl(
                    62.55 + (61.85 - 62.55) * uf,
                    29.85 + (30.90 - 29.85) * uf,
                    agl,
                )
            })
            .collect();

        let la = FlightLookahead {
            utc_ms: 1_412_096_406_000 + (step as i64) * 30_000,
            current: GeoCoord::new_agl(lat, lon, agl),
            velocity_mps: [20.0, 0.0, 20.0],
            future_waypoints: future,
        };
        let (tiles, st) = flight_streamer.update(&archive, &la, agl, &root_tiles)?;
        if st.reanchored {
            total_reanchors += 1;
        }
        if st.active_tiles == 0 {
            total_hole_frames += 1;
        }
        min_active_tiles = min_active_tiles.min(st.active_tiles);
        max_tris = max_tris.max(st.total_triangles);
        max_cache_bytes = max_cache_bytes.max(st.cache_bytes);
        load_times_ms.push(st.load_ms);

        // 每 10 帧实际执行一次 wgpu 渲染测帧时间（共 12 帧实测，避免软件渲染耗时过长）
        if step % 10 == 0 {
            let ground_asl = flight_streamer
                .sample_ground_asl(lat, lon)
                .map(|g| g.asl_m)
                .unwrap_or(100.0);
            let cam_pos = flight_streamer
                .origin
                .geo_to_local_planar_f32(lat, lon, ground_asl + agl);
            let cam_target = cam_pos + Vec3::new(3000.0, -700.0, 3000.0);
            let verts: Vec<TerrainVertex> = tiles
                .iter()
                .flat_map(|t| t.vertices.iter().copied())
                .collect();
            let fms = renderer.render_frame(&verts, cam_pos, cam_target, 62.0, false, None)?;
            frame_times_ms.push(fms);
        }
    }

    frame_times_ms.sort_by(f64::total_cmp);
    load_times_ms.sort_by(f64::total_cmp);
    let p50_frame = frame_times_ms[frame_times_ms.len() / 2];
    let p95_frame = frame_times_ms[(frame_times_ms.len() as f64 * 0.95).ceil() as usize - 1];
    let p95_load = load_times_ms[(load_times_ms.len() as f64 * 0.95).ceil() as usize - 1];
    println!(
        "  flight_dist={:.2} km | reanchors={} | hole_frames={} | fallbacks={} | evictions={} | max_cache={:.2} MB | max_tris={} | p95_load={:.2}ms | p50_frame={:.2}ms p95_frame={:.2}ms",
        flight_dist_m / 1000.0,
        total_reanchors,
        total_hole_frames,
        flight_streamer.total_fallbacks,
        flight_streamer.total_evictions,
        max_cache_bytes as f64 / (1024.0 * 1024.0),
        max_tris,
        p95_load,
        p50_frame,
        p95_frame
    );

    // -----------------------------------------------------------------------
    // 6. 860 km 长距离双精度坐标 + 局部浮动原点压力测试（公开走廊基准，非私有科研轨迹）
    // -----------------------------------------------------------------------
    let mut long_origin = FloatingOrigin::new(62.28, 30.28, 0.0, 2000.0);
    let mut total_860_m = 0.0f64;
    let mut max_local_r_m = 0.0f64;
    let mut max_f32_err_mm = 0.0f64;
    let mut prev_860 = (62.28, 30.28);
    for i in 1..=860 {
        let u = i as f64 / 860.0;
        let lat = 62.28 + (56.85 - 62.28) * u;
        let lon = 30.28 + (18.25 - 30.28) * u;
        total_860_m += haversine_m(prev_860.0, prev_860.1, lat, lon);
        prev_860 = (lat, lon);
        long_origin.maybe_reanchor(lat, lon);
        let p64 = long_origin.geo_to_local_f64(lat, lon, 650.0);
        let p32 = long_origin.geo_to_local_f32(lat, lon, 650.0);
        max_local_r_m = max_local_r_m.max(p64.x.hypot(p64.z));
        let err_mm = ((p64.x - p32.x as f64).powi(2)
            + (p64.y - p32.y as f64).powi(2)
            + (p64.z - p32.z as f64).powi(2))
        .sqrt()
            * 1000.0;
        max_f32_err_mm = max_f32_err_mm.max(err_mm);
    }
    println!(
        "\n=== 6. 860 KM FLOATING-ORIGIN STRESS TEST ===\n  distance={:.2} km | reanchors={} | max_local_radius={:.1} m | max_f32_precision_err={:.4} mm",
        total_860_m / 1000.0,
        long_origin.reanchor_count,
        max_local_r_m,
        max_f32_err_mm
    );

    // 写出结构化实测 JSON
    let summary = json!({
        "adapter": renderer.adapter_info,
        "pmtiles": {
            "archive_bytes": archive.archive_bytes,
            "tile_count": archive.tile_count(),
            "max_tile_bytes": archive.max_tile_bytes(),
            "total_range_reads": archive.total_range_reads(),
            "total_bytes_read": archive.total_bytes_read(),
        },
        "algorithm_benchmark": algo_bench.iter().map(|r| json!({
            "algorithm": r.algorithm,
            "param": r.param_label,
            "vertices": r.vertices,
            "triangles": r.triangles,
            "gpu_bytes": r.gpu_bytes,
            "build_ms": r.build_ms,
            "rmse_m": r.rmse_m,
            "p95_abs_m": r.p95_abs_m,
            "max_abs_m": r.max_abs_m,
        })).collect::<Vec<_>>(),
        "multi_altitude_shots": shot_metrics,
        "continuous_flight_120f": {
            "flight_distance_km": flight_dist_m / 1000.0,
            "reanchors": total_reanchors,
            "hole_frames": total_hole_frames,
            "fallbacks": flight_streamer.total_fallbacks,
            "evictions": flight_streamer.total_evictions,
            "cache_hits": flight_streamer.total_hits,
            "cache_misses": flight_streamer.total_misses,
            "max_cache_bytes": max_cache_bytes,
            "max_triangles": max_tris,
            "p95_load_ms": p95_load,
            "p50_frame_ms": p50_frame,
            "p95_frame_ms": p95_frame,
        },
        "long_distance_floating_origin": {
            "distance_km": total_860_m / 1000.0,
            "reanchors": long_origin.reanchor_count,
            "max_local_radius_m": max_local_r_m,
            "max_f32_err_mm": max_f32_err_mm,
        }
    });
    let json_path = out_dir.join("metrics.json");
    std::fs::write(&json_path, serde_json::to_string_pretty(&summary).unwrap())
        .map_err(|e| e.to_string())?;
    println!("\nSaved metrics to {}", json_path.display());
    Ok(())
}
