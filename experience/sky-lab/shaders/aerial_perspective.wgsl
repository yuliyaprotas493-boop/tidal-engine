// aerial_perspective.wgsl — 3D Frustum-Aligned Aerial Perspective Volume LUT (Compute Shader).
// Output texel: rgb = in-scattered luminance along [0, slice_dist], a = mean transmittance.
// Consumed by terrain (Workstation 02), trajectory/birds (Workstation 01), and cloud/horizon blending.

@group(0) @binding(0) var<uniform> u: SkyAtmosphereUniform;
@group(0) @binding(1) var transmittance_tex: texture_2d<f32>;
@group(0) @binding(2) var multiscatter_tex: texture_2d<f32>;
@group(0) @binding(3) var lut_sampler: sampler;
@group(0) @binding(4) var aerial_out: texture_storage_3d<rgba16float, write>;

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

@compute @workgroup_size(4, 4, 2)
fn cs_aerial_perspective(@builtin(global_invocation_id) gid: vec3<u32>) {
    let dims = textureDimensions(aerial_out);
    if (gid.x >= dims.x || gid.y >= dims.y || gid.z >= dims.z) {
        return;
    }

    let uv = (vec2<f32>(gid.xy) + 0.5) / vec2<f32>(dims.xy);
    let ndc = vec2<f32>(uv.x * 2.0 - 1.0, 1.0 - uv.y * 2.0);
    let far_h = u.inv_view_proj * vec4<f32>(ndc, 1.0, 1.0);
    let near_h = u.inv_view_proj * vec4<f32>(ndc, 0.0, 1.0);
    let rd = normalize(far_h.xyz / far_h.w - near_h.xyz / near_h.w);

    let rg = u.planet_params.x;
    let cam_alt_km = max(u.camera_pos_alt_km.w, 0.0005);
    let ro = vec3<f32>(0.0, rg + cam_alt_km, 0.0);

    // Quadratic slice distance from 0 to aerial_max_dist_km.
    let slice_f = (f32(gid.z) + 0.5) / f32(dims.z);
    let t_max = u.render_params.z * slice_f * slice_f;

    let sun_dir = normalize(u.sun_dir_illuminance.xyz);
    let sun_illum = u.sun_dir_illuminance.w;
    let moon_dir = normalize(u.moon_dir_illuminance.xyz);
    let moon_illum = u.moon_dir_illuminance.w;

    let cos_sun = dot(rd, sun_dir);
    let p_r_sun = phase_rayleigh(cos_sun);
    let p_m_sun = phase_mie_dual(cos_sun, u.ground_albedo_g.w);

    let cos_moon = dot(rd, moon_dir);
    let p_r_moon = phase_rayleigh(cos_moon);

    const SUBSTEPS: u32 = 8u;
    let dt = max(t_max / f32(SUBSTEPS), 1e-5);

    var lum = vec3<f32>(0.0);
    var throughput = vec3<f32>(1.0);

    for (var i: u32 = 0u; i < SUBSTEPS; i++) {
        let t = (f32(i) + 0.5) * dt;
        let p = ro + rd * t;
        let p_r = max(length(p), rg + 0.0005);
        let p_up = p / p_r;
        let med = sample_medium(p_r - rg, u);

        let sample_t = exp(-med.extinction * dt);
        let safe_ext = max(med.extinction, vec3<f32>(1e-6));

        let mu_s = dot(p_up, sun_dir);
        let sun_trans = sample_transmittance(p_r, mu_s);
        let sun_shadow = ray_sphere_nearest(p + p_up * 0.002, sun_dir, rg);
        let sun_vis = select(1.0, 0.0, sun_shadow > 0.0);
        let psi_ms = sample_multiscatter(p_r, mu_s);

        let s_sun = (sun_trans * sun_vis * (med.scattering_rayleigh * p_r_sun + med.scattering_mie * p_m_sun)
            + psi_ms * med.scattering) * sun_illum;

        let mu_m = dot(p_up, moon_dir);
        let moon_trans = sample_transmittance(p_r, mu_m);
        let s_moon = moon_trans * med.scattering_rayleigh * p_r_moon * moon_illum * vec3<f32>(0.82, 0.90, 1.05);

        let s_total = s_sun + s_moon;
        let s_int = (s_total - s_total * sample_t) / safe_ext;
        lum += throughput * s_int;
        throughput *= sample_t;
    }

    let avg_trans = dot(throughput, vec3<f32>(0.2126, 0.7152, 0.0722));
    textureStore(aerial_out, vec3<i32>(gid), vec4<f32>(lum, clamp(avg_trans, 0.0, 1.0)));
}
