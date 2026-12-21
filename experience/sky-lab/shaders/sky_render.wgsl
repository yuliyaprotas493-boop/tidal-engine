// sky_render.wgsl — Final Physical Sky, Low-Cost Cloud Layer, Night Sky,
// Aerial Perspective Reference Horizon, Documentary Exposure & PBR Neutral Tone Mapping.

@group(0) @binding(0) var<uniform> u: SkyAtmosphereUniform;
@group(0) @binding(1) var transmittance_tex: texture_2d<f32>;
@group(0) @binding(2) var multiscatter_tex: texture_2d<f32>;
@group(0) @binding(3) var sky_view_tex: texture_2d<f32>;
@group(0) @binding(4) var aerial_tex: texture_3d<f32>;
@group(0) @binding(5) var lut_sampler: sampler;

fn sample_transmittance(r: f32, mu: f32) -> vec3<f32> {
    let uv = transmittance_r_mu_to_uv(r, mu, u.planet_params.x, u.planet_params.y);
    return textureSampleLevel(transmittance_tex, lut_sampler, uv, 0.0).rgb;
}

fn sample_sky_view(dir: vec3<f32>) -> vec3<f32> {
    let uv = sky_view_dir_to_uv(dir);
    return textureSampleLevel(sky_view_tex, lut_sampler, uv, 0.0).rgb;
}

fn sample_aerial(screen_uv: vec2<f32>, dist_km: f32) -> vec4<f32> {
    let max_d = max(u.render_params.z, 1.0);
    let w = sqrt(clamp(dist_km / max_d, 0.0, 1.0));
    return textureSampleLevel(aerial_tex, lut_sampler, vec3<f32>(screen_uv, w), 0.0);
}

// --- Procedural 3D value noise & FBM for zero-asset volumetric clouds ---
fn hash31(p: vec3<f32>) -> f32 {
    var q = fract(p * vec3<f32>(0.1031, 0.1030, 0.0973));
    q += dot(q, q.yxz + 33.33);
    return fract((q.x + q.y) * q.z);
}

fn noise3(p: vec3<f32>) -> f32 {
    let i = floor(p);
    let f = fract(p);
    let s = f * f * (3.0 - 2.0 * f);

    let n000 = hash31(i + vec3<f32>(0.0, 0.0, 0.0));
    let n100 = hash31(i + vec3<f32>(1.0, 0.0, 0.0));
    let n010 = hash31(i + vec3<f32>(0.0, 1.0, 0.0));
    let n110 = hash31(i + vec3<f32>(1.0, 1.0, 0.0));
    let n001 = hash31(i + vec3<f32>(0.0, 0.0, 1.0));
    let n101 = hash31(i + vec3<f32>(1.0, 0.0, 1.0));
    let n011 = hash31(i + vec3<f32>(0.0, 1.0, 1.0));
    let n111 = hash31(i + vec3<f32>(1.0, 1.0, 1.0));

    let nx00 = mix(n000, n100, s.x);
    let nx10 = mix(n010, n110, s.x);
    let nx01 = mix(n001, n101, s.x);
    let nx11 = mix(n011, n111, s.x);
    let nxy0 = mix(nx00, nx10, s.y);
    let nxy1 = mix(nx01, nx11, s.y);
    return mix(nxy0, nxy1, s.z);
}

fn fbm_cloud_base(p: vec3<f32>) -> f32 {
    var acc = 0.0;
    var amp = 0.52;
    var q = p;
    for (var i: u32 = 0u; i < 4u; i++) {
        acc += amp * noise3(q);
        q = q * 2.06 + vec3<f32>(13.7, 5.3, 9.1);
        amp *= 0.48;
    }
    return acc;
}

fn fbm_cloud_detail(p: vec3<f32>) -> f32 {
    var acc = 0.0;
    var amp = 0.55;
    var q = p;
    for (var i: u32 = 0u; i < 3u; i++) {
        acc += amp * noise3(q);
        q = q * 2.15 + vec3<f32>(7.1, 11.9, 3.7);
        amp *= 0.45;
    }
    return acc;
}

// Cloud density at planet-centered position `p` (km).
// Zero-mean detail modulation guarantees identical cloud coverage across Low / Medium / High tiers.
fn sample_cloud_density(p: vec3<f32>, high_detail: bool) -> f32 {
    let rg = u.planet_params.x;
    let base_km = u.cloud_params.x;
    let top_km = u.cloud_params.y;
    let alt = length(p) - rg;
    let h_norm = (alt - base_km) / max(top_km - base_km, 0.05);
    if (h_norm <= 0.0 || h_norm >= 1.0) {
        return 0.0;
    }

    // Cumulus / stratocumulus vertical profile: flat base, billowy rounded top.
    let height_grad = smoothstep(0.0, 0.14, h_norm) * smoothstep(1.0, 0.48, h_norm);

    let wind_offset = vec3<f32>(u.render_params.y * 0.015, 0.0, u.render_params.y * 0.006);
    // Horizontal scale ~2.6 km per cloud cluster for realistic documentary cloud structure.
    let coord = vec3<f32>(p.x * 0.36, (alt - base_km) * 1.55, p.z * 0.36) + wind_offset;

    // Large-scale weather field leaves natural clear blue sky openings between cloud banks.
    let weather = noise3(vec3<f32>(p.x * 0.075 + 4.2, 0.5, p.z * 0.075 - 2.7));
    let base = fbm_cloud_base(coord);
    let cov = clamp(u.cloud_params.z * (0.55 + 0.85 * weather), 0.0, 1.0);
    let threshold = mix(0.68, 0.44, cov);
    var dens = smoothstep(threshold, threshold + 0.28, base) * height_grad;

    if (high_detail && dens > 0.004) {
        let detail = fbm_cloud_detail(coord * 3.4 + vec3<f32>(2.3, 1.1, 4.7));
        // Zero-mean wispy billow modulation: adds crisp silhouette detail without changing overall cover.
        let billow = (detail - 0.48) * 0.42 * (1.0 - dens * 0.45);
        dens = clamp(dens + billow, 0.0, 1.0);
    }

    return dens * u.cloud_params.w;
}

// Dual-lobe Henyey-Greenstein for clouds (natural silver lining + soft back-scatter).
fn cloud_phase(cos_theta: f32) -> f32 {
    let g1 = 0.74;
    let g2 = -0.24;
    let p1 = (1.0 - g1 * g1) / (4.0 * PI * pow(max(1.0 + g1 * g1 - 2.0 * g1 * cos_theta, 1e-4), 1.5));
    let p2 = (1.0 - g2 * g2) / (4.0 * PI * pow(max(1.0 + g2 * g2 - 2.0 * g2 * cos_theta, 1e-4), 1.5));
    return mix(p1, p2, 0.34);
}

// Multi-scattering approximation for clouds (preserves crisp highlight detail + cool shadowed bellies).
fn cloud_light_energy(od: f32, cos_theta: f32) -> f32 {
    let beer = max(exp(-od * 1.35), exp(-od * 0.28) * 0.42);
    let powder = 1.0 - 0.45 * exp(-od * 2.4);
    let forward_boost = mix(powder, 1.0, smoothstep(-0.2, 0.75, cos_theta));
    return beer * forward_boost;
}

// Subtle physical night airglow (kept restrained so midnight stays genuinely dark indigo).
fn night_airglow(rd_y: f32, sun_elev: f32) -> vec3<f32> {
    let night_w = smoothstep(-0.03, -0.22, sun_elev);
    if (night_w <= 0.001) {
        return vec3<f32>(0.0);
    }
    let horiz = exp(-abs(max(rd_y, 0.0) - 0.02) * 10.0);
    let zenith_col = vec3<f32>(0.000010, 0.000022, 0.000048);
    let horiz_col = vec3<f32>(0.000026, 0.000046, 0.000068);
    return mix(zenith_col, horiz_col, horiz) * night_w;
}

// Compute cloud layer contribution (rgb = scattered luminance, a = cloud transmittance).
fn render_clouds(
    ro: vec3<f32>,
    rd: vec3<f32>,
    t_limit: f32,
    pixel_pos: vec2<f32>,
    sun_dir: vec3<f32>,
    moon_dir: vec3<f32>,
    sky_ambient_top: vec3<f32>,
    sky_ambient_bot: vec3<f32>,
) -> vec4<f32> {
    let rg = u.planet_params.x;
    let r_base = rg + u.cloud_params.x;
    let r_top = rg + u.cloud_params.y;
    let cam_r = length(ro);

    let hit_base = ray_sphere_intersect(ro, rd, r_base);
    let hit_top = ray_sphere_intersect(ro, rd, r_top);

    var t_start: f32 = -1.0;
    var t_end: f32 = -1.0;

    if (cam_r < r_base) {
        if (hit_base.y <= 0.0 || rd.y < -0.02) {
            return vec4<f32>(0.0, 0.0, 0.0, 1.0);
        }
        t_start = max(hit_base.y, 0.0);
        t_end = hit_top.y;
    } else if (cam_r > r_top) {
        if (hit_top.x <= 0.0) {
            return vec4<f32>(0.0, 0.0, 0.0, 1.0);
        }
        t_start = hit_top.x;
        t_end = select(hit_top.y, hit_base.x, hit_base.x > 0.0);
    } else {
        t_start = 0.0;
        t_end = select(hit_top.y, min(hit_top.y, hit_base.x), hit_base.x > 0.0);
    }

    t_end = min(t_end, min(t_limit, 65.0));
    if (t_end <= t_start + 0.01 || t_start > 55.0) {
        return vec4<f32>(0.0, 0.0, 0.0, 1.0);
    }

    let sun_illum = u.sun_dir_illuminance.w;
    let moon_illum = u.moon_dir_illuminance.w;
    let cos_sun = dot(rd, sun_dir);
    let phase_s = cloud_phase(cos_sun);
    let cloud_steps = u.quality_params.z;

    // --- LOW TIER: Analytical 2-layer projected cloud deck ---
    if (cloud_steps == 0u) {
        let t1 = mix(t_start, t_end, 0.28);
        let t2 = mix(t_start, t_end, 0.65);
        let p1 = ro + rd * t1;
        let p2 = ro + rd * t2;
        let d1 = sample_cloud_density(p1, false);
        let d2 = sample_cloud_density(p2, false);
        let d_avg = 0.55 * d1 + 0.45 * d2;
        if (d_avg <= 0.004) {
            return vec4<f32>(0.0, 0.0, 0.0, 1.0);
        }
        let p = mix(p1, p2, 0.45);
        let d_sun = sample_cloud_density(p + sun_dir * 0.26, false);
        let od_sun = (d_avg * 0.7 + d_sun * 1.8) * 3.0;
        let p_r = length(p);
        let mu_s = dot(p / p_r, sun_dir);
        let sun_vis = select(1.0, 0.0, ray_sphere_nearest(p, sun_dir, rg) > 0.0);
        let sun_t = sample_transmittance(p_r, mu_s) * sun_vis;

        let direct = sun_t * sun_illum * cloud_light_energy(od_sun, cos_sun) * (0.38 + 1.25 * phase_s);
        let night_fill = sample_transmittance(p_r, dot(p / p_r, moon_dir)) * moon_illum * 0.25;
        let h_norm = clamp((p_r - r_base) / max(r_top - r_base, 0.05), 0.0, 1.0);
        let ambient = mix(sky_ambient_bot * 0.55, sky_ambient_top * 0.95, 0.25 + 0.75 * h_norm);

        let alpha = clamp(1.0 - exp(-d_avg * min(t_end - t_start, 3.2) * 1.85), 0.0, 1.0);
        let dist_fade = smoothstep(54.0, 14.0, t1);
        let final_a = alpha * dist_fade;
        return vec4<f32>((direct + ambient + night_fill) * final_a, 1.0 - final_a);
    }

    // --- MEDIUM / HIGH TIER: Volumetric raymarch through spherical cloud shell ---
    let steps = min(cloud_steps, 40u);
    let light_steps = clamp(u.quality_params.w, 2u, 6u);
    let high_detail = u.quality_params.x >= 2u;

    let ray_len = min(t_end - t_start, 18.0);
    let dt = ray_len / f32(steps);
    let jitter = ign(pixel_pos);

    var trans: f32 = 1.0;
    var accum_lum = vec3<f32>(0.0);
    var weighted_dist: f32 = 0.0;
    var weight_sum: f32 = 0.0;

    let r_mid_cloud = 0.5 * (r_base + r_top);
    let mu_s_mid = dot(normalize(ro + rd * (t_start + 0.5 * ray_len)), sun_dir);
    let sun_vis_mid = select(1.0, 0.0, ray_sphere_nearest(ro + rd * t_start, sun_dir, rg) > 0.0);
    let sun_trans_cloud = sample_transmittance(r_mid_cloud, mu_s_mid) * sun_vis_mid;
    let moon_trans_cloud = sample_transmittance(r_mid_cloud, dot(vec3<f32>(0.0, 1.0, 0.0), moon_dir));

    for (var i: u32 = 0u; i < steps; i++) {
        if (trans < 0.02) {
            break;
        }
        let t = t_start + (f32(i) + jitter) * dt;
        let p = ro + rd * t;
        let dens = sample_cloud_density(p, high_detail);
        if (dens <= 0.003) {
            continue;
        }

        // Light march toward sun inside cloud shell for realistic self-shadowing & bright crests.
        var od_sun: f32 = 0.0;
        let l_step = 0.14;
        for (var j: u32 = 0u; j < light_steps; j++) {
            let lp = p + sun_dir * (l_step * (f32(j) + 0.5));
            od_sun += sample_cloud_density(lp, false) * l_step * 5.6;
        }

        let h_norm = clamp((length(p) - r_base) / max(r_top - r_base, 0.05), 0.0, 1.0);
        let energy = cloud_light_energy(od_sun, cos_sun);
        let direct = sun_trans_cloud * sun_illum * energy * (0.36 + 1.40 * phase_s);
        let moon_direct = moon_trans_cloud * moon_illum * 0.35 * exp(-od_sun * 0.6);
        // Stronger vertical ambient gradient: cool shadowed cloud base vs bright sunlit top.
        let ambient = mix(sky_ambient_bot * 0.45, sky_ambient_top * 1.05, smoothstep(0.08, 0.88, h_norm));

        let step_ext = dens * 2.45;
        let step_trans = exp(-step_ext * dt);
        let s_in = (direct + moon_direct + ambient) * step_ext;
        let s_int = (s_in - s_in * step_trans) / max(step_ext, 1e-5);

        accum_lum += trans * s_int;
        let step_w = trans * (1.0 - step_trans);
        weighted_dist += t * step_w;
        weight_sum += step_w;
        trans *= step_trans;
    }

    if (weight_sum <= 1e-4) {
        return vec4<f32>(0.0, 0.0, 0.0, 1.0);
    }

    let avg_dist = weighted_dist / weight_sum;
    let horizon_fade = smoothstep(54.0, 14.0, avg_dist);
    let final_opacity = (1.0 - trans) * horizon_fade;
    return vec4<f32>(accum_lum * horizon_fade, 1.0 - final_opacity);
}

// --- Physically-attenuated procedural starfield for night sky ---
fn render_stars(rd: vec3<f32>, sun_elev: f32, r_cam: f32) -> vec3<f32> {
    let night_vis = smoothstep(-0.05, -0.22, sun_elev);
    if (night_vis <= 0.001 || rd.y <= 0.0) {
        return vec3<f32>(0.0);
    }
    var stars = vec3<f32>(0.0);
    // Layer 1: bright landmark stars; Layer 2: fainter dense starfield.
    for (var layer: u32 = 0u; layer < 2u; layer++) {
        let scale = select(280.0, 460.0, layer == 1u);
        let thresh = select(0.9955, 0.9935, layer == 1u);
        let grid = floor(rd * scale);
        let cell = fract(rd * scale) - 0.5;
        let h = hash31(grid + f32(layer) * 91.3);
        if (h > thresh) {
            let offset = vec3<f32>(
                hash31(grid + 17.3) - 0.5,
                hash31(grid + 41.1) - 0.5,
                hash31(grid + 73.9) - 0.5
            ) * 0.42;
            let d = length(cell - offset);
            let core = smoothstep(0.22, 0.03, d);
            let mag = pow((h - thresh) / (1.0 - thresh), 2.4);
            let tint_h = hash31(grid + 109.7);
            let star_col = mix(vec3<f32>(1.0, 0.85, 0.68), vec3<f32>(0.76, 0.88, 1.0), tint_h);
            let mult = select(0.0028, 0.0011, layer == 1u);
            stars += star_col * core * (0.00015 + mult * mag);
        }
    }
    let atmo_t = sample_transmittance(r_cam, rd.y);
    return stars * night_vis * atmo_t;
}

// --- Khronos PBR Neutral tone mapper (natural documentary highlight rolloff) ---
fn tone_map_pbr_neutral(color_in: vec3<f32>) -> vec3<f32> {
    let start_compression: f32 = 0.78;
    let desaturation: f32 = 0.16;

    var color = max(color_in, vec3<f32>(0.0));
    let x = min(color.r, min(color.g, color.b));
    let offset = select(0.04, x - 6.25 * x * x, x < 0.08);
    color -= offset;

    let peak = max(color.r, max(color.g, color.b));
    if (peak < start_compression) {
        return max(color, vec3<f32>(0.0));
    }

    let d = 1.0 - start_compression;
    let new_peak = 1.0 - d * d / (peak + d - start_compression);
    color *= new_peak / max(peak, 1e-6);

    let g = 1.0 - 1.0 / (desaturation * (peak - new_peak) + 1.0);
    return mix(color, vec3<f32>(new_peak), g);
}

fn linear_to_srgb(c: vec3<f32>) -> vec3<f32> {
    let lo = c * 12.92;
    let hi = 1.055 * pow(max(c, vec3<f32>(0.0)), vec3<f32>(1.0 / 2.4)) - 0.055;
    return select(hi, lo, c <= vec3<f32>(0.0031308));
}

@fragment
fn fs_sky_render(in: FullscreenOut) -> @location(0) vec4<f32> {
    let ndc = vec2<f32>(in.uv.x * 2.0 - 1.0, 1.0 - in.uv.y * 2.0);
    let far_h = u.inv_view_proj * vec4<f32>(ndc, 1.0, 1.0);
    let near_h = u.inv_view_proj * vec4<f32>(ndc, 0.0, 1.0);
    let rd = normalize(far_h.xyz / far_h.w - near_h.xyz / near_h.w);

    let rg = u.planet_params.x;
    let cam_alt_km = max(u.camera_pos_alt_km.w, 0.0005);
    let ro = vec3<f32>(0.0, rg + cam_alt_km, 0.0);
    let r_cam = rg + cam_alt_km;

    let sun_dir = normalize(u.sun_dir_illuminance.xyz);
    let moon_dir = normalize(u.moon_dir_illuminance.xyz);

    // 1. Base physical sky scattering from dynamic Sky-View LUT + restrained night airglow.
    var color = sample_sky_view(rd) + night_airglow(rd.y, sun_dir.y);

    // 2. Stars (attenuated by atmospheric transmittance).
    color += render_stars(rd, sun_dir.y, r_cam);

    // 3. Physical limb-darkened solar disk + natural Mie aureole (occluded by planet).
    let t_ground = ray_sphere_nearest(ro, rd, rg);
    let hit_ground = t_ground > 0.0;
    if (!hit_ground) {
        let cos_sun = dot(rd, sun_dir);
        let sun_t = sample_transmittance(r_cam, max(rd.y, 0.0));
        // Soft physical solar aureole (tight corona, no artificial ring).
        let aureole = pow(max(cos_sun, 0.0), 512.0) * 0.85 + pow(max(cos_sun, 0.0), 96.0) * 0.09;
        color += sun_t * u.sun_dir_illuminance.w * aureole;

        // True solar angular radius ~0.2666 deg = 0.00465 rad.
        let sun_cos_r = cos(0.00465);
        if (cos_sun > sun_cos_r - 0.00018) {
            let disk_edge = smoothstep(sun_cos_r - 0.00015, sun_cos_r + 0.00006, cos_sun);
            let mu_limb = sqrt(clamp((cos_sun - sun_cos_r) / max(1.0 - sun_cos_r, 1e-6), 0.0, 1.0));
            let limb = 0.42 + 0.58 * pow(mu_limb, 0.45);
            color += sun_t * u.sun_dir_illuminance.w * 28.0 * disk_edge * limb;
        }
    }

    // 4. Sky hemisphere ambient samples for cloud & reference horizon lighting.
    let sky_zenith = sample_sky_view(vec3<f32>(0.0, 0.96, -0.28)) + night_airglow(0.96, sun_dir.y);
    let sky_horiz = sample_sky_view(normalize(vec3<f32>(rd.x, 0.06, rd.z))) + night_airglow(0.06, sun_dir.y);
    let sky_ambient_top = mix(sky_zenith, sky_horiz, 0.40) * 1.10;
    let sky_ambient_bot = mix(sky_zenith * 0.65, sky_horiz * 0.55, 0.50)
        + u.ground_albedo_g.xyz * max(sun_dir.y, 0.0) * 0.16;

    // 5. Optional synthetic reference wetland/archipelago horizon (test harness only).
    let t_surface_limit = select(1e5, t_ground, hit_ground);
    if (u.render_params.w > 0.5 && hit_ground) {
        let dist_km = t_ground;
        let p_surf = ro + rd * dist_km;
        let surf_up = normalize(p_surf);

        // Multi-octave archipelago mask for realistic altitude & aerial perspective cues.
        let p2 = vec3<f32>(p_surf.x * 0.18 + 1.5, 0.0, p_surf.z * 0.18 - 3.2);
        let land_n = 0.55 * noise3(p2) + 0.30 * noise3(p2 * 2.3 + 4.1) + 0.15 * noise3(p2 * 5.1 - 2.7);
        let is_land = smoothstep(0.56, 0.63, land_n) * smoothstep(1.5, 6.0, dist_km);
        let water_albedo = vec3<f32>(0.014, 0.028, 0.040);
        let land_albedo = vec3<f32>(0.048, 0.062, 0.044);
        let base_albedo = mix(water_albedo, land_albedo, is_land);

        let sun_vis = select(1.0, 0.0, ray_sphere_nearest(p_surf + surf_up * 0.002, sun_dir, rg) > 0.0);
        let sun_t_g = sample_transmittance(rg + 0.001, dot(surf_up, sun_dir)) * sun_vis;
        let ndotl = max(dot(surf_up, sun_dir), 0.0);

        let diffuse = base_albedo * (sun_t_g * u.sun_dir_illuminance.w * ndotl / PI + sky_ambient_top * 0.32);

        // Schlick Fresnel reflection of sky + night airglow on calm water.
        let cos_v = max(dot(surf_up, -rd), 0.0);
        let fresnel = 0.02 + 0.98 * pow(1.0 - cos_v, 5.0);
        let refl_dir = reflect(rd, surf_up);
        let refl_y = max(refl_dir.y, 0.004);
        let refl_sky = sample_sky_view(normalize(vec3<f32>(refl_dir.x, refl_y, refl_dir.z)))
            + night_airglow(refl_y, sun_dir.y);
        // Subtle solar specular glint on water.
        let half_v = normalize(sun_dir - rd);
        let glint = pow(max(dot(surf_up, half_v), 0.0), 180.0) * sun_t_g * u.sun_dir_illuminance.w * 0.35;
        let water_lit = mix(diffuse, refl_sky * 0.72, fresnel) + glint * (1.0 - is_land);
        let surf_lit = mix(water_lit, diffuse, is_land);

        // Apply 3D Aerial Perspective LUT!
        let ap = sample_aerial(in.uv, dist_km);
        let night_ap = night_airglow(0.02, sun_dir.y) * (1.0 - ap.a);
        color = surf_lit * ap.a + ap.rgb + night_ap;
    }

    // 6. Low-cost cloud layer.
    let cloud = render_clouds(
        ro,
        rd,
        t_surface_limit,
        in.clip_pos.xy,
        sun_dir,
        moon_dir,
        sky_ambient_top,
        sky_ambient_bot,
    );
    let cloud_alpha = 1.0 - cloud.a;
    if (cloud_alpha > 0.001) {
        let r_mid = rg + 0.5 * (u.cloud_params.x + u.cloud_params.y);
        let hit_mid = ray_sphere_nearest(ro, rd, r_mid);
        let ap_c = sample_aerial(in.uv, clamp(hit_mid, 0.2, u.render_params.z));
        let cloud_with_ap = cloud.rgb * ap_c.a + ap_c.rgb * cloud_alpha * 0.62;
        color = color * cloud.a + cloud_with_ap;
    }

    // 7. Physical exposure -> Khronos PBR Neutral tone mapping -> sRGB -> IGN dithering.
    let exposed = color * u.render_params.x;
    let mapped = tone_map_pbr_neutral(exposed);
    var srgb = linear_to_srgb(clamp(mapped, vec3<f32>(0.0), vec3<f32>(1.0)));

    // Triangular-PDF Interleaved Gradient Noise dithering (±0.5 LSB in 8-bit) eliminates banding.
    let d1 = ign(in.clip_pos.xy);
    let d2 = ign(in.clip_pos.xy + vec2<f32>(17.0, 31.0));
    let dither = (d1 + d2 - 1.0) / 255.0;
    srgb = clamp(srgb + vec3<f32>(dither), vec3<f32>(0.0), vec3<f32>(1.0));

    return vec4<f32>(srgb, 1.0);
}
