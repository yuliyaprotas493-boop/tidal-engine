//! Standalone headless test scene & benchmark runner for Workstation 03 (`sky-lab`).
//!
//! NOTE: All geographic coordinates, timestamps, and the simplified coastal horizon
//! used in this standalone test harness are SYNTHETIC TEST DATA for visual and
//! performance verification only — NOT scientific research data.
//!
//! Renders:
//! 1. Same-camera 4 altitudes (2 m, 100 m, 1000 m, 3000 m MSL) × 4 times
//!    (Dawn, Noon, Sunset, Night) = 16 real wgpu+WGSL screenshots (1280×720).
//! 2. Low / Medium / High tier side-by-side renders at a representative scene
//!    (1000 m Sunset) for direct visual quality comparison.
//! 3. Timed performance & resource-footprint benchmarks across Low, Medium, High tiers.

use glam::{Mat4, Vec3};
use std::fs::{self, File};
use std::io::{BufWriter, Write};
use std::path::Path;
use std::time::Instant;
use tidal_sky::{
    compute_solar_state, ev100_to_exposure_scale, utc_to_timestamp_ms, AtmosphereParams,
    HeightSample, QualityTier, SkyAtmosphereRenderer, SkyAtmosphereUniform,
};

struct TimeScenario {
    id: &'static str,
    label_zh: &'static str,
    hour: u32,
    minute: u32,
}

/// Synthetic test coordinates (Nordic coastal wetland latitude, for sky-lab testing only).
const TEST_LAT_DEG: f64 = 64.90;
const TEST_LON_DEG: f64 = 25.40;
const TEST_GEOID_UNDULATION_M: f64 = 20.0;
const TEST_GROUND_MSL_M: f64 = 0.0;

/// Fixed same-camera horizontal heading & vertical pitch across all 16 shots.
/// Facing South-Southwest (yaw = 198 deg clockwise from North), pitch = +3.5 deg, vFOV = 54 deg.
/// This framing keeps the horizon slightly below center so 2m–1000m show sky+clouds+horizon
/// and 3000m shows deep high-altitude sky + sunlit cloud tops below + curved horizon dip.
const CAMERA_YAW_DEG: f32 = 212.0;
const CAMERA_PITCH_DEG: f32 = 3.5;
const CAMERA_VFOV_DEG: f32 = 54.0;

const ALTITUDES_M: [f64; 4] = [2.0, 100.0, 1000.0, 3000.0];

const TIME_SCENARIOS: [TimeScenario; 4] = [
    TimeScenario { id: "dawn", label_zh: "清晨", hour: 4, minute: 36 },
    TimeScenario { id: "noon", label_zh: "正午", hour: 10, minute: 10 },
    TimeScenario { id: "sunset", label_zh: "日落", hour: 15, minute: 16 },
    TimeScenario { id: "night", label_zh: "夜晚", hour: 22, minute: 0 },
];

fn build_camera_inv_view_proj(width: u32, height: u32) -> Mat4 {
    let yaw = CAMERA_YAW_DEG.to_radians();
    let pitch = CAMERA_PITCH_DEG.to_radians();
    // Unified engine axes: +X East, +Y Up, +Z South (-Z North).
    // Azimuth clockwise from North: East = sin(yaw), South = -cos(yaw).
    let forward = Vec3::new(
        pitch.cos() * yaw.sin(),
        pitch.sin(),
        -pitch.cos() * yaw.cos(),
    )
    .normalize();
    let view = Mat4::look_to_rh(Vec3::ZERO, forward, Vec3::Y);
    let aspect = width as f32 / height as f32;
    let proj = Mat4::perspective_rh(CAMERA_VFOV_DEG.to_radians(), aspect, 0.1, 100_000.0);
    (proj * view).inverse()
}

fn render_to_rgba(
    device: &wgpu::Device,
    queue: &wgpu::Queue,
    renderer: &mut SkyAtmosphereRenderer,
    target_tex: &wgpu::Texture,
    target_view: &wgpu::TextureView,
    readback_buf: &wgpu::Buffer,
    width: u32,
    height: u32,
    uniform: &SkyAtmosphereUniform,
) -> Vec<u8> {
    let mut encoder = device.create_command_encoder(&wgpu::CommandEncoderDescriptor {
        label: Some("sky-lab-frame-encoder"),
    });
    renderer.encode_full_frame(&mut encoder, queue, uniform, target_view);

    let unpadded_bpr = width * 4;
    let align = wgpu::COPY_BYTES_PER_ROW_ALIGNMENT;
    let padded_bpr = unpadded_bpr.div_ceil(align) * align;

    encoder.copy_texture_to_buffer(
        wgpu::TexelCopyTextureInfo {
            texture: target_tex,
            mip_level: 0,
            origin: wgpu::Origin3d::ZERO,
            aspect: wgpu::TextureAspect::All,
        },
        wgpu::TexelCopyBufferInfo {
            buffer: readback_buf,
            layout: wgpu::TexelCopyBufferLayout {
                offset: 0,
                bytes_per_row: Some(padded_bpr),
                rows_per_image: Some(height),
            },
        },
        wgpu::Extent3d {
            width,
            height,
            depth_or_array_layers: 1,
        },
    );
    queue.submit(Some(encoder.finish()));

    let slice = readback_buf.slice(..);
    let (tx, rx) = std::sync::mpsc::channel();
    slice.map_async(wgpu::MapMode::Read, move |res| {
        let _ = tx.send(res);
    });
    let _ = device.poll(wgpu::PollType::wait_indefinitely());
    rx.recv().unwrap().unwrap();

    let mapped = slice.get_mapped_range().unwrap();
    let mut rgba = Vec::with_capacity((width * height * 4) as usize);
    for row in 0..height as usize {
        let start = row * padded_bpr as usize;
        let end = start + unpadded_bpr as usize;
        rgba.extend_from_slice(&mapped[start..end]);
    }
    drop(mapped);
    readback_buf.unmap();
    rgba
}

fn write_ppm(path: &Path, width: u32, height: u32, rgba: &[u8]) {
    let file = File::create(path).expect("create ppm");
    let mut w = BufWriter::new(file);
    writeln!(w, "P6\n{width} {height}\n255").unwrap();
    let mut rgb = Vec::with_capacity((width * height * 3) as usize);
    for px in rgba.chunks_exact(4) {
        rgb.push(px[0]);
        rgb.push(px[1]);
        rgb.push(px[2]);
    }
    w.write_all(&rgb).unwrap();
}

fn create_target_and_readback(
    device: &wgpu::Device,
    width: u32,
    height: u32,
) -> (wgpu::Texture, wgpu::TextureView, wgpu::Buffer) {
    let tex = device.create_texture(&wgpu::TextureDescriptor {
        label: Some("sky-lab-color-target"),
        size: wgpu::Extent3d {
            width,
            height,
            depth_or_array_layers: 1,
        },
        mip_level_count: 1,
        sample_count: 1,
        dimension: wgpu::TextureDimension::D2,
        format: wgpu::TextureFormat::Rgba8Unorm,
        usage: wgpu::TextureUsages::RENDER_ATTACHMENT | wgpu::TextureUsages::COPY_SRC,
        view_formats: &[],
            texture_binding_view_dimension: None,
    });
    let view = tex.create_view(&wgpu::TextureViewDescriptor::default());
    let align = wgpu::COPY_BYTES_PER_ROW_ALIGNMENT;
    let padded_bpr = (width * 4).div_ceil(align) * align;
    let buf = device.create_buffer(&wgpu::BufferDescriptor {
        label: Some("sky-lab-readback"),
        size: (padded_bpr * height) as u64,
        usage: wgpu::BufferUsages::COPY_DST | wgpu::BufferUsages::MAP_READ,
        mapped_at_creation: false,
    });
    (tex, view, buf)
}

fn main() {
    pollster::block_on(run());
}

async fn run() {
    let out_dir = Path::new("output");
    let shots_dir = out_dir.join("ppm");
    fs::create_dir_all(&shots_dir).expect("create output/ppm");

    let instance = wgpu::Instance::default();
    let adapter = instance
        .request_adapter(&wgpu::RequestAdapterOptions {
            power_preference: wgpu::PowerPreference::HighPerformance,
            compatible_surface: None,
            force_fallback_adapter: false,
            ..Default::default()
        })
        .await
        .expect("No wgpu adapter available");

    let info = adapter.get_info();
    println!(
        "[sky-lab] Adapter: {} | Backend: {:?} | Type: {:?} | Driver: {}",
        info.name, info.backend, info.device_type, info.driver_info
    );

    let (device, queue) = adapter
        .request_device(&wgpu::DeviceDescriptor {
            label: Some("sky-lab-device"),
            required_features: wgpu::Features::empty(),
            required_limits: wgpu::Limits::default(),
            experimental_features: wgpu::ExperimentalFeatures::disabled(),
            memory_hints: wgpu::MemoryHints::Performance,
            trace: wgpu::Trace::Off,
            ..Default::default()
        })
        .await
        .expect("request_device failed");

    let width: u32 = 1280;
    let height: u32 = 720;
    let inv_vp = build_camera_inv_view_proj(width, height);
    let params = AtmosphereParams::default();
    let (target_tex, target_view, readback_buf) = create_target_and_readback(&device, width, height);

    // --- Part 1: Render 4 altitudes x 4 times (16 shots, High tier) ---
    let mut high_renderer = SkyAtmosphereRenderer::new(
        &device,
        wgpu::TextureFormat::Rgba8Unorm,
        QualityTier::High,
        params,
    );

    let mut shot_records = Vec::new();
    println!("\n[sky-lab] Rendering 4 altitudes x 4 times (16 same-camera views, 1280x720, High tier)...");
    for &alt_m in &ALTITUDES_M {
        let h_sample = HeightSample::from_msl(alt_m, TEST_GROUND_MSL_M, TEST_GEOID_UNDULATION_M);
        for ts in &TIME_SCENARIOS {
            let utc_ms = utc_to_timestamp_ms(2014, 9, 30, ts.hour, ts.minute, 0, 0);
            let solar = compute_solar_state(TEST_LAT_DEG, TEST_LON_DEG, utc_ms);
            let exp_scale = ev100_to_exposure_scale(solar.auto_ev100);
            let uniform = SkyAtmosphereUniform::build(
                inv_vp,
                solar.sun_dir,
                solar.moon_dir,
                solar.moon_elevation_deg,
                Vec3::new(0.0, alt_m as f32, 0.0),
                h_sample.atmosphere_altitude_km(),
                exp_scale,
                0.0,
                true,
                width,
                height,
                &params,
                QualityTier::High,
            );

            let t0 = Instant::now();
            let rgba = render_to_rgba(
                &device,
                &queue,
                &mut high_renderer,
                &target_tex,
                &target_view,
                &readback_buf,
                width,
                height,
                &uniform,
            );
            let elapsed_ms = t0.elapsed().as_secs_f64() * 1000.0;

            let fname = format!("sky_{:04}m_{}.ppm", alt_m as u32, ts.id);
            write_ppm(&shots_dir.join(&fname), width, height, &rgba);

            println!(
                "  {:<22} | alt={:4.0}m MSL (ellip={:4.0}m) | {} ({:02}:{:02} UTC) | sun_el={:+6.2} deg az={:6.2} deg | EV100={:5.2} | {:.1} ms",
                fname,
                h_sample.altitude_msl_m,
                h_sample.ellipsoidal_height_m,
                ts.label_zh,
                ts.hour,
                ts.minute,
                solar.sun_elevation_deg,
                solar.sun_azimuth_deg,
                solar.auto_ev100,
                elapsed_ms
            );

            shot_records.push(serde_json::json!({
                "file": fname,
                "altitude_msl_m": h_sample.altitude_msl_m,
                "ellipsoidal_height_m": h_sample.ellipsoidal_height_m,
                "altitude_agl_m": h_sample.altitude_agl_m,
                "time_id": ts.id,
                "time_label_zh": ts.label_zh,
                "utc_timestamp_ms": utc_ms,
                "sun_elevation_deg": (solar.sun_elevation_deg * 100.0).round() / 100.0,
                "sun_azimuth_deg": (solar.sun_azimuth_deg * 100.0).round() / 100.0,
                "auto_ev100": (solar.auto_ev100 * 100.0).round() / 100.0,
                "render_ms": (elapsed_ms * 10.0).round() / 10.0,
            }));
        }
    }

    // --- Part 2: Benchmark Low / Medium / High tiers + save tier comparison images ---
    println!("\n[sky-lab] Benchmarking Low / Medium / High tiers at 1280x720 (1000m Sunset)...");
    let bench_utc = utc_to_timestamp_ms(2014, 9, 30, 15, 16, 0, 0);
    let bench_solar = compute_solar_state(TEST_LAT_DEG, TEST_LON_DEG, bench_utc);
    let bench_exp = ev100_to_exposure_scale(bench_solar.auto_ev100);
    let bench_h = HeightSample::from_msl(1000.0, TEST_GROUND_MSL_M, TEST_GEOID_UNDULATION_M);

    let mut tier_reports = Vec::new();
    for tier in QualityTier::ALL {
        let mut r = SkyAtmosphereRenderer::new(
            &device,
            wgpu::TextureFormat::Rgba8Unorm,
            tier,
            params,
        );
        let mem = r.memory_report();
        let uniform = SkyAtmosphereUniform::build(
            inv_vp,
            bench_solar.sun_dir,
            bench_solar.moon_dir,
            bench_solar.moon_elevation_deg,
            Vec3::new(0.0, 1000.0, 0.0),
            bench_h.atmosphere_altitude_km(),
            bench_exp,
            0.0,
            true,
            width,
            height,
            &params,
            tier,
        );

        // Measure one-time static LUT precomputation.
        let t_static0 = Instant::now();
        {
            let mut enc = device.create_command_encoder(&wgpu::CommandEncoderDescriptor {
                label: Some("bench-static"),
            });
            r.encode_static_luts(&mut enc, &queue, &uniform);
            queue.submit(Some(enc.finish()));
            let _ = device.poll(wgpu::PollType::wait_indefinitely());
        }
        let static_lut_ms = t_static0.elapsed().as_secs_f64() * 1000.0;

        // Measure dynamic LUT update (Sky-View + Aerial Perspective) across 5 runs.
        let mut dyn_times = Vec::new();
        for _ in 0..5 {
            let t0 = Instant::now();
            let mut enc = device.create_command_encoder(&wgpu::CommandEncoderDescriptor {
                label: Some("bench-dyn"),
            });
            r.encode_dynamic_luts(&mut enc, &queue, &uniform);
            queue.submit(Some(enc.finish()));
            let _ = device.poll(wgpu::PollType::wait_indefinitely());
            dyn_times.push(t0.elapsed().as_secs_f64() * 1000.0);
        }
        dyn_times.sort_by(|a, b| a.partial_cmp(b).unwrap());
        let dyn_p50_ms = dyn_times[dyn_times.len() / 2];

        // Measure Sky+Cloud render pass alone (with LUTs cached) across 5 runs.
        let mut sky_times = Vec::new();
        for _ in 0..5 {
            let t0 = Instant::now();
            let mut enc = device.create_command_encoder(&wgpu::CommandEncoderDescriptor {
                label: Some("bench-sky"),
            });
            r.encode_sky_render(&mut enc, &target_view);
            queue.submit(Some(enc.finish()));
            let _ = device.poll(wgpu::PollType::wait_indefinitely());
            sky_times.push(t0.elapsed().as_secs_f64() * 1000.0);
        }
        sky_times.sort_by(|a, b| a.partial_cmp(b).unwrap());
        let sky_p50_ms = sky_times[sky_times.len() / 2];

        // Measure full frame (dynamic LUT + sky render) across 5 runs.
        let mut full_times = Vec::new();
        for _ in 0..5 {
            let t0 = Instant::now();
            let mut enc = device.create_command_encoder(&wgpu::CommandEncoderDescriptor {
                label: Some("bench-full"),
            });
            r.encode_full_frame(&mut enc, &queue, &uniform, &target_view);
            queue.submit(Some(enc.finish()));
            let _ = device.poll(wgpu::PollType::wait_indefinitely());
            full_times.push(t0.elapsed().as_secs_f64() * 1000.0);
        }
        full_times.sort_by(|a, b| a.partial_cmp(b).unwrap());
        let full_p50_ms = full_times[full_times.len() / 2];
        let full_p95_ms = full_times[full_times.len() - 1];

        // Save comparison image for this tier.
        let rgba = render_to_rgba(
            &device,
            &queue,
            &mut r,
            &target_tex,
            &target_view,
            &readback_buf,
            width,
            height,
            &uniform,
        );
        let tier_fname = format!("tier_{}_1000m_sunset.ppm", tier.name());
        write_ppm(&shots_dir.join(&tier_fname), width, height, &rgba);

        println!(
            "  {:<16} | VRAM={:6.1} KB | static_lut={:6.1}ms | dyn_lut_p50={:6.1}ms | sky_pass_p50={:6.1}ms | full_p50={:6.1}ms",
            tier.label_zh(),
            mem.total_vram_bytes as f64 / 1024.0,
            static_lut_ms,
            dyn_p50_ms,
            sky_p50_ms,
            full_p50_ms
        );

        tier_reports.push(serde_json::json!({
            "tier": tier.name(),
            "label_zh": tier.label_zh(),
            "transmittance_size": tier.transmittance_size(),
            "multiscatter_size": tier.multiscatter_size(),
            "sky_view_size": tier.sky_view_size(),
            "aerial_perspective_size": tier.aerial_perspective_size(),
            "sky_view_steps": tier.sky_view_steps(),
            "cloud_steps": tier.cloud_steps(),
            "cloud_light_steps": tier.cloud_light_steps(),
            "multiscatter_dirs": tier.multiscatter_dirs(),
            "transmittance_bytes": mem.transmittance_bytes,
            "multiscatter_bytes": mem.multiscatter_bytes,
            "sky_view_bytes": mem.sky_view_bytes,
            "aerial_perspective_bytes": mem.aerial_perspective_bytes,
            "uniform_buffer_bytes": mem.uniform_buffer_bytes,
            "shader_source_bytes": mem.shader_source_bytes,
            "total_vram_bytes": mem.total_vram_bytes,
            "static_lut_ms": (static_lut_ms * 100.0).round() / 100.0,
            "dynamic_lut_p50_ms": (dyn_p50_ms * 100.0).round() / 100.0,
            "sky_pass_p50_ms": (sky_p50_ms * 100.0).round() / 100.0,
            "full_frame_p50_ms": (full_p50_ms * 100.0).round() / 100.0,
            "full_frame_p95_ms": (full_p95_ms * 100.0).round() / 100.0,
            "comparison_file": tier_fname,
        }));
    }

    let report = serde_json::json!({
        "synthetic_test_disclaimer": "All coordinates (64.9N, 25.4E), timestamps (2014-09-30), and coastal horizon are synthetic test harness inputs, not scientific research data.",
        "adapter": {
            "name": info.name,
            "backend": format!("{:?}", info.backend),
            "device_type": format!("{:?}", info.device_type),
            "driver": info.driver,
            "driver_info": info.driver_info,
        },
        "resolution": [width, height],
        "camera": {
            "lat_deg": TEST_LAT_DEG,
            "lon_deg": TEST_LON_DEG,
            "yaw_deg": CAMERA_YAW_DEG,
            "pitch_deg": CAMERA_PITCH_DEG,
            "vfov_deg": CAMERA_VFOV_DEG,
        },
        "shots": shot_records,
        "tiers": tier_reports,
    });

    fs::write(
        out_dir.join("benchmark_metrics.json"),
        serde_json::to_string_pretty(&report).unwrap(),
    )
    .expect("write benchmark_metrics.json");
    println!("\n[sky-lab] Done! Output written to output/ppm/ and output/benchmark_metrics.json");
}
