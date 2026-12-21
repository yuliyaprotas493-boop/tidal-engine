// sky_view_lut.wgsl — Dynamic 2D Sky-View LUT parameterized by world azimuth & horizon-focused elevation.
// Captures camera-altitude-dependent Rayleigh + Mie + Ozone + Multi-Scattering for both Sun and Moon.

@group(0) @binding(0) var<uniform> u: SkyAtmosphereUniform;
@group(0) @binding(1) var transmittance_tex: texture_2d<f32>;
@group(0) @binding(2) var multiscatter_tex: texture_2d<f32>;
@group(0) @binding(3) var lut_sampler: sampler;

fn sample_transmittance(r: f32, mu: f32) -> vec3<f32> {
    let uv = transmittance_r_mu_to_uv(r, mu, u.planet_params.x, u.planet_params.y);
    return textureSampleLevel(transmittance_tex, lut_sampler, uv, 0.0).rgb;
}

fn sample_multiscatter(r: f32, mu_s: f32) -> vec3<f32> {
    let rg = u.planet_params.x;
    let ra = u.planet_params.y;
    let uv = vec2<f32>(
        clamp(mu_s * 0.5 + 0.5, 0.0, 1.0),
        clamp((r - rg) / max(ra - rg, 1e-4), 0.0, 1.0)
    );
    return textureSampleLevel(multiscatter_tex, lut_sampler, uv, 0.0).rgb;
}

@fragment
fn fs_sky_view(in: FullscreenOut) -> @location(0) vec4<f32> {
    let rg = u.planet_params.x;
    let ra = u.planet_params.y;
    let cam_alt_km = max(u.camera_pos_alt_km.w, 0.0005);
    let ro = vec3<f32>(0.0, rg + cam_alt_km, 0.0);
    let rd = sky_view_uv_to_dir(in.uv);

    let t_atmo = ray_sphere_nearest(ro, rd, ra);
    if (t_atmo <= 0.0) {
        return vec4<f32>(0.0, 0.0, 0.0, 1.0);
    }
    let t_ground = ray_sphere_nearest(ro, rd, rg);
    let hit_ground = t_ground > 0.0;
    let t_max = select(t_atmo, min(t_atmo, t_ground), hit_ground);

    let sun_dir = normalize(u.sun_dir_illuminance.xyz);
    let sun_illum = u.sun_dir_illuminance.w;
    let moon_dir = normalize(u.moon_dir_illuminance.xyz);
    let moon_illum = u.moon_dir_illuminance.w;

    let cos_sun = dot(rd, sun_dir);
    let p_r_sun = phase_rayleigh(cos_sun);
    let p_m_sun = phase_mie_dual(cos_sun, u.ground_albedo_g.w);

    let cos_moon = dot(rd, moon_dir);
    let p_r_moon = phase_rayleigh(cos_moon);
    let p_m_moon = phase_mie_cs(cos_moon, 0.65);

    let steps = clamp(u.quality_params.y, 12u, 48u);
    var lum = vec3<f32>(0.0);
    var throughput = vec3<f32>(1.0);

    var t_prev: f32 = 0.0;
    for (var i: u32 = 1u; i <= steps; i++) {
        // Quadratic step distribution concentrates accuracy near the camera & horizon.
        let f_curr = f32(i) / f32(steps);
        let t_curr = t_max * f_curr * f_curr;
        let dt = max(t_curr - t_prev, 1e-5);
        let t_mid = 0.5 * (t_prev + t_curr);
        t_prev = t_curr;

        let p = ro + rd * t_mid;
        let p_r = length(p);
        let p_up = p / p_r;
        let med = sample_medium(p_r - rg, u);

        let sample_t = exp(-med.extinction * dt);
        let safe_ext = max(med.extinction, vec3<f32>(1e-6));

        // --- Solar single + multiple scattering ---
        let mu_s = dot(p_up, sun_dir);
        let sun_trans = sample_transmittance(p_r, mu_s);
        let sun_shadow = ray_sphere_nearest(p + p_up * 0.002, sun_dir, rg);
        let sun_vis = select(1.0, 0.0, sun_shadow > 0.0);
        let psi_ms = sample_multiscatter(p_r, mu_s);

        let phase_scat_sun = med.scattering_rayleigh * p_r_sun + med.scattering_mie * p_m_sun;
        let s_sun = (sun_trans * sun_vis * phase_scat_sun + psi_ms * med.scattering) * sun_illum;

        // --- Lunar subtle night Rayleigh/Mie scattering ---
        let mu_m = dot(p_up, moon_dir);
        let moon_trans = sample_transmittance(p_r, mu_m);
        let moon_shadow = ray_sphere_nearest(p + p_up * 0.002, moon_dir, rg);
        let moon_vis = select(1.0, 0.0, moon_shadow > 0.0);
        let psi_ms_moon = sample_multiscatter(p_r, mu_m);
        let phase_scat_moon = med.scattering_rayleigh * p_r_moon + med.scattering_mie * p_m_moon;
        // Slightly cooler lunar scatter tint for authentic night sky balance.
        let s_moon = (moon_trans * moon_vis * phase_scat_moon + psi_ms_moon * med.scattering)
            * moon_illum * vec3<f32>(0.82, 0.90, 1.05);

        let s_total = s_sun + s_moon;
        let s_int = (s_total - s_total * sample_t) / safe_ext;
        lum += throughput * s_int;
        throughput *= sample_t;
    }

    return vec4<f32>(lum, 1.0);
}
