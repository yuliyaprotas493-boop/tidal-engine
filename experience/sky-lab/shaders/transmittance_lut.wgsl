// transmittance_lut.wgsl — Precomputes 2D optical transmittance T(r, mu) to atmosphere top.
// Computed once on startup or when atmosphere medium parameters change (0 ms/frame steady state).

@group(0) @binding(0) var<uniform> u: SkyAtmosphereUniform;

@fragment
fn fs_transmittance(in: FullscreenOut) -> @location(0) vec4<f32> {
    let rg = u.planet_params.x;
    let ra = u.planet_params.y;
    let r_mu = transmittance_uv_to_r_mu(in.uv, rg, ra);
    let r = r_mu.x;
    let mu = r_mu.y;

    let ro = vec3<f32>(0.0, r, 0.0);
    let sin_t = sqrt(max(1.0 - mu * mu, 0.0));
    let rd = vec3<f32>(sin_t, mu, 0.0);

    let t_atmo = ray_sphere_nearest(ro, rd, ra);
    if (t_atmo <= 0.0) {
        return vec4<f32>(1.0, 1.0, 1.0, 1.0);
    }

    const STEPS: u32 = 40u;
    let dt = t_atmo / f32(STEPS);
    var optical_depth = vec3<f32>(0.0);

    for (var i: u32 = 0u; i < STEPS; i++) {
        let t = (f32(i) + 0.5) * dt;
        let p = ro + rd * t;
        let alt_km = length(p) - rg;
        let med = sample_medium(alt_km, u);
        optical_depth += med.extinction * dt;
    }

    let transmittance = exp(-optical_depth);
    return vec4<f32>(transmittance, 1.0);
}
