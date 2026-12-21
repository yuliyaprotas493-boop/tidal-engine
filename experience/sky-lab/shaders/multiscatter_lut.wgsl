// multiscatter_lut.wgsl — Hillaire (EGSR 2020) 2D isotropic multiple-scattering LUT Psi_ms(r, mu_s).
// Computed once on startup or when atmosphere parameters change (0 ms/frame steady state).

@group(0) @binding(0) var<uniform> u: SkyAtmosphereUniform;
@group(0) @binding(1) var transmittance_tex: texture_2d<f32>;
@group(0) @binding(2) var lut_sampler: sampler;

fn sample_transmittance(r: f32, mu: f32) -> vec3<f32> {
    let uv = transmittance_r_mu_to_uv(r, mu, u.planet_params.x, u.planet_params.y);
    return textureSampleLevel(transmittance_tex, lut_sampler, uv, 0.0).rgb;
}

@fragment
fn fs_multiscatter(in: FullscreenOut) -> @location(0) vec4<f32> {
    let rg = u.planet_params.x;
    let ra = u.planet_params.y;

    let cos_sun = clamp(in.uv.x * 2.0 - 1.0, -1.0, 1.0);
    let alt_km = clamp(in.uv.y, 0.0, 1.0) * (ra - rg);
    let r = rg + max(alt_km, 0.01);

    let ro = vec3<f32>(0.0, r, 0.0);
    let sun_dir = vec3<f32>(sqrt(max(1.0 - cos_sun * cos_sun, 0.0)), cos_sun, 0.0);

    let num_dirs = max(u.lut_dims.x, 16u);
    let golden_angle = 2.399963229728653;

    var lum_total = vec3<f32>(0.0);
    var f_ms_total = vec3<f32>(0.0);

    const STEPS: u32 = 20u;

    for (var d: u32 = 0u; d < num_dirs; d++) {
        // Fibonacci sphere uniform direction sampling.
        let z = 1.0 - (2.0 * (f32(d) + 0.5)) / f32(num_dirs);
        let rad = sqrt(max(1.0 - z * z, 0.0));
        let phi = golden_angle * f32(d);
        let rd = vec3<f32>(rad * cos(phi), z, rad * sin(phi));

        let t_atmo = ray_sphere_nearest(ro, rd, ra);
        let t_ground = ray_sphere_nearest(ro, rd, rg);
        let hit_ground = t_ground > 0.0;
        let t_max = select(t_atmo, min(t_atmo, t_ground), hit_ground);
        if (t_max <= 0.0) {
            continue;
        }

        let dt = t_max / f32(STEPS);
        var throughput = vec3<f32>(1.0);
        var lum_dir = vec3<f32>(0.0);
        var f_ms_dir = vec3<f32>(0.0);

        for (var i: u32 = 0u; i < STEPS; i++) {
            let t = (f32(i) + 0.35) * dt;
            let p = ro + rd * t;
            let p_r = length(p);
            let p_up = p / p_r;
            let med = sample_medium(p_r - rg, u);

            let sample_t = exp(-med.extinction * dt);
            let mu_s = dot(p_up, sun_dir);
            let sun_trans = sample_transmittance(p_r, mu_s);

            // Check planet shadow for the sun ray at p.
            let shadow_hit = ray_sphere_nearest(p + p_up * 0.002, sun_dir, rg);
            let sun_vis = select(1.0, 0.0, shadow_hit > 0.0);

            let s_in = med.scattering * sun_trans * sun_vis * INV_FOUR_PI;
            let safe_ext = max(med.extinction, vec3<f32>(1e-6));
            let s_int = (s_in - s_in * sample_t) / safe_ext;
            lum_dir += throughput * s_int;

            let f_step = (med.scattering - med.scattering * sample_t) / safe_ext;
            f_ms_dir += throughput * f_step;

            throughput *= sample_t;
        }

        // Ground bounce contribution (Hillaire 2020 §5.3).
        if (hit_ground) {
            let p_g = ro + rd * t_ground;
            let up_g = normalize(p_g);
            let ndotl = max(dot(up_g, sun_dir), 0.0);
            let t_sun_g = sample_transmittance(rg + 0.001, dot(up_g, sun_dir));
            lum_dir += throughput * (u.ground_albedo_g.xyz / PI) * t_sun_g * ndotl;
        }

        lum_total += lum_dir;
        f_ms_total += f_ms_dir;
    }

    let inv_n = 1.0 / f32(num_dirs);
    let l_2nd = lum_total * inv_n;
    let f_ms = f_ms_total * inv_n;
    let psi_ms = l_2nd / max(vec3<f32>(1.0) - f_ms, vec3<f32>(0.05));

    return vec4<f32>(psi_ms, 1.0);
}
