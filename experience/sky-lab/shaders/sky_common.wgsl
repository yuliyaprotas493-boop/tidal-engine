// sky_common.wgsl — Shared physical atmosphere math, constants, and LUT helpers.
//
// Coordinate frame (Tidal Ghosts Unified Convention):
//   +X = East, +Y = Up, +Z = South (right-handed).
// Lengths inside atmospheric integrals are in kilometres (km).
// Radiance / luminance is in linear RGB.

const PI: f32 = 3.14159265359;
const TWO_PI: f32 = 6.28318530718;
const HALF_PI: f32 = 1.57079632679;
const INV_FOUR_PI: f32 = 0.07957747154;

struct SkyAtmosphereUniform {
    inv_view_proj: mat4x4<f32>,
    sun_dir_illuminance: vec4<f32>,  // xyz: sun dir, w: sun illuminance
    moon_dir_illuminance: vec4<f32>, // xyz: moon dir, w: moon illuminance
    camera_pos_alt_km: vec4<f32>,    // xyz: local pos (m), w: camera alt MSL (km)
    planet_params: vec4<f32>,        // x: Rg, y: Ra, z: Hr, w: Hm (all km)
    rayleigh_mie_scat: vec4<f32>,    // xyz: rayleigh scat (/km), w: mie scat (/km)
    ozone_mie_abs: vec4<f32>,        // xyz: ozone abs (/km), w: mie abs (/km)
    ground_albedo_g: vec4<f32>,      // xyz: ground albedo, w: mie g
    cloud_params: vec4<f32>,         // x: base_km, y: top_km, z: coverage, w: density
    render_params: vec4<f32>,        // x: exposure_scale, y: time_s, z: aerial_max_km, w: show_horizon
    quality_params: vec4<u32>,       // x: tier, y: sky_steps, z: cloud_steps, w: cloud_light_steps
    lut_dims: vec4<u32>,             // x: ms_dirs, y: aerial_slices, z: width, w: height
};

struct FullscreenOut {
    @builtin(position) clip_pos: vec4<f32>,
    @location(0) uv: vec2<f32>,
};

@vertex
fn vs_fullscreen(@builtin(vertex_index) vi: u32) -> FullscreenOut {
    let x = f32(i32(vi & 1u) * 4 - 1);
    let y = f32(i32(vi & 2u) * 2 - 1);
    var out: FullscreenOut;
    out.clip_pos = vec4<f32>(x, y, 0.0, 1.0);
    // NDC (-1, +1) top-left -> UV (0, 0); NDC (+1, -1) bottom-right -> UV (1, 1).
    out.uv = vec2<f32>(x * 0.5 + 0.5, 0.5 - y * 0.5);
    return out;
}

// Ray-sphere intersection centered at origin. Returns (t_near, t_far); t_far < 0 if miss.
fn ray_sphere_intersect(ro: vec3<f32>, rd: vec3<f32>, radius: f32) -> vec2<f32> {
    let b = dot(ro, rd);
    let c = dot(ro, ro) - radius * radius;
    let disc = b * b - c;
    if (disc < 0.0) {
        return vec2<f32>(-1.0, -1.0);
    }
    let s = sqrt(disc);
    return vec2<f32>(-b - s, -b + s);
}

// Distance to nearest positive sphere intersection (or -1 if none).
fn ray_sphere_nearest(ro: vec3<f32>, rd: vec3<f32>, radius: f32) -> f32 {
    let hit = ray_sphere_intersect(ro, rd, radius);
    if (hit.y < 0.0) {
        return -1.0;
    }
    if (hit.x > 0.0) {
        return hit.x;
    }
    return hit.y;
}

struct MediumSample {
    scattering_rayleigh: vec3<f32>,
    scattering_mie: vec3<f32>,
    scattering: vec3<f32>,
    extinction: vec3<f32>,
};

fn sample_medium(altitude_km: f32, u: SkyAtmosphereUniform) -> MediumSample {
    let h = max(altitude_km, 0.0);
    let d_rayleigh = exp(-h / u.planet_params.z);
    let d_mie = exp(-h / u.planet_params.w);
    // Ozone tent distribution centered at 25 km, half-width 15 km (Hillaire 2020 Table 1).
    let d_ozone = max(0.0, 1.0 - abs(h - 25.0) / 15.0);

    let scat_r = u.rayleigh_mie_scat.xyz * d_rayleigh;
    let scat_m = vec3<f32>(u.rayleigh_mie_scat.w * d_mie);
    let abs_m = vec3<f32>(u.ozone_mie_abs.w * d_mie);
    let abs_o = u.ozone_mie_abs.xyz * d_ozone;

    var m: MediumSample;
    m.scattering_rayleigh = scat_r;
    m.scattering_mie = scat_m;
    m.scattering = scat_r + scat_m;
    m.extinction = scat_r + scat_m + abs_m + abs_o;
    return m;
}

fn phase_rayleigh(cos_theta: f32) -> f32 {
    return (3.0 / (16.0 * PI)) * (1.0 + cos_theta * cos_theta);
}

// Cornette-Shanks phase function (physically normalized, smooth Mie forward lobe).
fn phase_mie_cs(cos_theta: f32, g: f32) -> f32 {
    let g2 = g * g;
    let num = 3.0 * (1.0 - g2) * (1.0 + cos_theta * cos_theta);
    let denom = 8.0 * PI * (2.0 + g2) * pow(max(1.0 + g2 - 2.0 * g * cos_theta, 1e-4), 1.5);
    return num / denom;
}

// Dual-lobe Mie phase to prevent overly harsh artificial solar halo while retaining natural aureole.
fn phase_mie_dual(cos_theta: f32, g: f32) -> f32 {
    let forward = phase_mie_cs(cos_theta, g);
    let wide = phase_mie_cs(cos_theta, 0.32);
    return mix(forward, wide, 0.28);
}

// --- Transmittance LUT UV parameterization (Bruneton 2017 / Hillaire 2020) ---
fn transmittance_r_mu_to_uv(r: f32, mu: f32, rg: f32, ra: f32) -> vec2<f32> {
    let h_max = sqrt(max(ra * ra - rg * rg, 0.0));
    let rho = sqrt(max(r * r - rg * rg, 0.0));
    let disc = r * r * (mu * mu - 1.0) + ra * ra;
    let d = max(0.0, -r * mu + sqrt(max(disc, 0.0)));
    let d_min = ra - r;
    let d_max = rho + h_max;
    let x_mu = clamp((d - d_min) / max(d_max - d_min, 1e-5), 0.0, 1.0);
    let x_r = clamp(rho / max(h_max, 1e-5), 0.0, 1.0);
    return vec2<f32>(x_mu, x_r);
}

fn transmittance_uv_to_r_mu(uv: vec2<f32>, rg: f32, ra: f32) -> vec2<f32> {
    let h_max = sqrt(max(ra * ra - rg * rg, 0.0));
    let rho = h_max * uv.y;
    let r = sqrt(rho * rho + rg * rg);
    let d_min = ra - r;
    let d_max = rho + h_max;
    let d = d_min + uv.x * (d_max - d_min);
    var mu: f32 = 1.0;
    if (d > 1e-5) {
        mu = (h_max * h_max - rho * rho - d * d) / (2.0 * r * d);
    }
    return vec2<f32>(r, clamp(mu, -1.0, 1.0));
}

// --- Sky-View LUT non-linear horizon-focused UV parameterization ---
fn sky_view_dir_to_uv(dir: vec3<f32>) -> vec2<f32> {
    // World azimuth: 0 at -Z (North), +pi/2 at +X (East), +/-pi at +Z (South).
    let az = atan2(dir.x, -dir.z);
    let u = fract(az / TWO_PI + 0.5);
    let elev = asin(clamp(dir.y, -1.0, 1.0));
    let s = select(-1.0, 1.0, elev >= 0.0);
    let v = 0.5 + 0.5 * s * sqrt(clamp(abs(elev) / HALF_PI, 0.0, 1.0));
    return vec2<f32>(u, clamp(v, 0.001, 0.999));
}

fn sky_view_uv_to_dir(uv: vec2<f32>) -> vec3<f32> {
    let az = (uv.x - 0.5) * TWO_PI;
    var elev: f32;
    if (uv.y < 0.5) {
        let c = 1.0 - 2.0 * uv.y;
        elev = -c * c * HALF_PI;
    } else {
        let c = 2.0 * uv.y - 1.0;
        elev = c * c * HALF_PI;
    }
    let ce = cos(elev);
    return normalize(vec3<f32>(ce * sin(az), sin(elev), -ce * cos(az)));
}

// Interleaved Gradient Noise (Jorge Jimenez) for banding-free dithering & raymarch jitter.
fn ign(pixel: vec2<f32>) -> f32 {
    return fract(52.9829189 * fract(dot(pixel, vec2<f32>(0.06711056, 0.00583715))));
}
