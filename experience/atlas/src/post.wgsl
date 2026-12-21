struct PostParams {
 inv_vp: mat4x4f,
 prev_vp: mat4x4f,
 eye_delta: vec4f, // xyz = eye_curr - eye_prev, w = taa_reset (1.0 on reset)
 screen: vec4f,    // xy = width,height, zw = 1/width, 1/height
 optics: vec4f,    // x = sun_y, y = exposure, z = bloom_strength, w = is_srgb (1.0 if swapchain is sRGB)
}

@group(0) @binding(0) var<uniform> p: PostParams;
@group(0) @binding(1) var src_a: texture_2d<f32>;
@group(0) @binding(2) var src_b: texture_2d<f32>;
@group(0) @binding(3) var depth_tex: texture_depth_2d;
@group(0) @binding(4) var lin_samp: sampler;

struct FullOut {
 @builtin(position) pos: vec4f,
 @location(0) uv: vec2f,
}

@vertex fn vs_full(@builtin(vertex_index) id: u32) -> FullOut {
 let q = array<vec2f, 3>(vec2f(-1., -1.), vec2f(3., -1.), vec2f(-1., 3.));
 var o: FullOut;
 o.pos = vec4f(q[id], 0., 1.);
 o.uv = vec2f(q[id].x * .5 + .5, .5 - q[id].y * .5);
 return o;
}

fn rgb_to_ycocg(c: vec3f) -> vec3f {
 return vec3f(
   .25 * c.r + .5 * c.g + .25 * c.b,
   .5  * c.r - .5 * c.b,
  -.25 * c.r + .5 * c.g - .25 * c.b
 );
}

fn ycocg_to_rgb(y: vec3f) -> vec3f {
 let tmp = y.x - y.z;
 return max(vec3f(0.), vec3f(tmp + y.y, y.x + y.z, tmp - y.y));
}

// Pass 2: Temporal Anti-Aliasing with 3x3 YCoCg Neighborhood Clamping
@fragment fn fs_taa(i: FullOut) -> @location(0) vec4f {
 let dims = vec2i(i32(p.screen.x), i32(p.screen.y));
 let pix = clamp(vec2i(i.pos.xy), vec2i(0), dims - vec2i(1));
 let curr = textureLoad(src_a, pix, 0).rgb;
 if (p.eye_delta.w > .5) {
  return vec4f(curr, 1.);
 }
 let d = textureLoad(depth_tex, pix, 0);
 let ndc_xy = vec2f(i.uv.x * 2. - 1., 1. - i.uv.y * 2.);
 var prev_clip: vec4f;
 if (d >= .99999) {
  let rel = (p.inv_vp * vec4f(ndc_xy, 1., 1.)).xyz;
  prev_clip = p.prev_vp * vec4f(rel, 0.);
 } else {
  let rel_h = p.inv_vp * vec4f(ndc_xy, d, 1.);
  let rel = rel_h.xyz / max(abs(rel_h.w), 1e-6);
  let prev_rel = rel + p.eye_delta.xyz;
  prev_clip = p.prev_vp * vec4f(prev_rel, 1.);
 }
 if (prev_clip.w <= 1e-5) {
  return vec4f(curr, 1.);
 }
 let prev_ndc = prev_clip.xy / prev_clip.w;
 let prev_uv = vec2f(prev_ndc.x * .5 + .5, .5 - prev_ndc.y * .5);
 if (any(prev_uv < vec2f(0.)) || any(prev_uv > vec2f(1.))) {
  return vec4f(curr, 1.);
 }

 // 3x3 YCoCg neighborhood min/max clamp to prevent ghosting on moving camera/clouds
 var n_min = vec3f(1e9);
 var n_max = vec3f(-1e9);
 for (var oy = -1; oy <= 1; oy++) {
  for (var ox = -1; ox <= 1; ox++) {
   let sp = clamp(pix + vec2i(ox, oy), vec2i(0), dims - vec2i(1));
   let yc = rgb_to_ycocg(textureLoad(src_a, sp, 0).rgb);
   n_min = min(n_min, yc);
   n_max = max(n_max, yc);
  }
 }
 let hist = textureSampleLevel(src_b, lin_samp, prev_uv, 0.).rgb;
 let hist_clamped = ycocg_to_rgb(clamp(rgb_to_ycocg(hist), n_min, n_max));
 let vel = length((prev_uv - i.uv) * p.screen.xy);
 let alpha = clamp(.14 + smoothstep(0., 8., vel) * .32, .14, .46);
 return vec4f(mix(hist_clamped, curr, alpha), 1.);
}

// Pass 3a: Half-resolution Karis-weighted bright-pass extraction
fn luma(c: vec3f) -> f32 {
 return dot(c, vec3f(.2126, .7152, .0722));
}

@fragment fn fs_bloom_extract(i: FullOut) -> @location(0) vec4f {
 let dx = p.screen.zw * .75;
 let c0 = textureSampleLevel(src_a, lin_samp, i.uv + vec2f(-dx.x, -dx.y), 0.).rgb;
 let c1 = textureSampleLevel(src_a, lin_samp, i.uv + vec2f( dx.x, -dx.y), 0.).rgb;
 let c2 = textureSampleLevel(src_a, lin_samp, i.uv + vec2f(-dx.x,  dx.y), 0.).rgb;
 let c3 = textureSampleLevel(src_a, lin_samp, i.uv + vec2f( dx.x,  dx.y), 0.).rgb;
 let w0 = 1. / (1. + luma(c0));
 let w1 = 1. / (1. + luma(c1));
 let w2 = 1. / (1. + luma(c2));
 let w3 = 1. / (1. + luma(c3));
 let avg = (c0 * w0 + c1 * w1 + c2 * w2 + c3 * w3) / (w0 + w1 + w2 + w3);
 let br = max(avg.r, max(avg.g, avg.b));
 let thresh = 1.05;
 let knee = .55;
 let soft = clamp(br - thresh + knee, 0., 2. * knee);
 let contrib = max(br - thresh, (soft * soft) / (4. * knee + 1e-5)) / max(br, 1e-5);
 return vec4f(min(avg * contrib, vec3f(6.)), 1.);
}

// Pass 3b & 3c: Separable 9-tap Gaussian blur (half-resolution)
fn blur_1d(uv: vec2f, dir: vec2f) -> vec4f {
 let w = array<f32, 5>(.227027, .1945946, .1216216, .054054, .016216);
 var acc = textureSampleLevel(src_a, lin_samp, uv, 0.).rgb * w[0];
 for (var k = 1; k < 5; k++) {
  let off = dir * f32(k) * 1.45;
  acc += textureSampleLevel(src_a, lin_samp, uv + off, 0.).rgb * w[k];
  acc += textureSampleLevel(src_a, lin_samp, uv - off, 0.).rgb * w[k];
 }
 return vec4f(acc, 1.);
}

@fragment fn fs_bloom_blur_h(i: FullOut) -> @location(0) vec4f {
 return blur_1d(i.uv, vec2f(p.screen.z * 2., 0.));
}

@fragment fn fs_bloom_blur_v(i: FullOut) -> @location(0) vec4f {
 return blur_1d(i.uv, vec2f(0., p.screen.w * 2.));
}

// Troy Sobotka AgX Documentary Tone Mapping (smooth highlight desaturation, zero neon clip)
fn agx_default_contrast_approx(x: vec3f) -> vec3f {
 let x2 = x * x;
 let x4 = x2 * x2;
 return 15.5 * x4 * x2
      - 40.14 * x4 * x
      + 31.96 * x4
      - 6.868 * x2 * x
      + 0.4298 * x2
      + 0.1191 * x
      - 0.00232;
}

fn agx_tonemap(val: vec3f) -> vec3f {
 let agx_mat = mat3x3f(
  vec3f(0.842479062253094, 0.0423282422610123, 0.0423756549057051),
  vec3f(0.0784335999999992, 0.878468636469772, 0.0784336),
  vec3f(0.0792237451477643, 0.0791661274605434, 0.879142973793104)
 );
 let agx_mat_inv = mat3x3f(
  vec3f( 1.19687900512017,  -0.0528968517574562, -0.0529716355144438),
  vec3f(-0.0980208811401368, 1.15190312990417,   -0.0980434501171241),
  vec3f(-0.0990297440797205,-0.0989611768448433,  1.15107367264116)
 );
 var c = agx_mat * max(val, vec3f(1e-6));
 let min_ev = -12.47393;
 let max_ev = 4.026069;
 c = clamp(log2(c), vec3f(min_ev), vec3f(max_ev));
 c = (c - min_ev) / (max_ev - min_ev);
 c = agx_default_contrast_approx(c);
 c = agx_mat_inv * c;
 // Subtle documentary punch (clean shadows, restrained saturation)
 let l = luma(c);
 c = mix(vec3f(l), c, 1.08);
 return clamp(c, vec3f(0.), vec3f(1.));
}

fn linear_to_srgb(c: vec3f) -> vec3f {
 let lo = c * 12.92;
 let hi = 1.055 * pow(max(c, vec3f(0.)), vec3f(1. / 2.4)) - .055;
 return select(hi, lo, c <= vec3f(.0031308));
}

// Pass 4: Cinema Optical Composite (Exposure + Bloom + AgX + Subtle Vignette + 1/255 Dither)
@fragment fn fs_composite(i: FullOut) -> @location(0) vec4f {
 let hdr = textureSampleLevel(src_a, lin_samp, i.uv, 0.).rgb;
 let bloom = textureSampleLevel(src_b, lin_samp, i.uv, 0.).rgb;
 var col = (hdr + bloom * p.optics.z) * p.optics.y;
 col = agx_tonemap(col);
 // Subtle cinema lens vignette
 let centered = i.uv - vec2f(.5);
 let vig = 1. - dot(centered, centered) * .26;
 col *= vig;
 // Micro blue-noise-like dither to eliminate 8-bit sky banding on PC monitors
 let ign = fract(52.9829189 * fract(dot(i.pos.xy, vec2f(.06711056, .00583715))));
 col = clamp(col + (ign - .5) / 255., vec3f(0.), vec3f(1.));
 // Output linear if swapchain is sRGB (hardware encodes), else encode sRGB manually
 if (p.optics.w < .5) {
  col = linear_to_srgb(col);
 }
 return vec4f(col, 1.);
}
