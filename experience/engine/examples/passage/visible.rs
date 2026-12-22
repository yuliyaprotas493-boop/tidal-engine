//! Conservative survey crop: omit source triangles only when an entire sector
//! lies outside one homogeneous clip plane. No lower-resolution substitute.
pub fn rect(a: &[f64], clip: &[f64], width: u32, height: u32) -> Option<[u32; 4]> {
    let mut out = [width, height, 0, 0];
    let interval = [15.8_f64 - 0.02, 15.8 + 255. * 0.047 + 0.02];
    for j in (0..height - 1).step_by(32) {
        let top = (j + 32).min(height - 1);
        for i in (0..width - 1).step_by(32) {
            let right = (i + 32).min(width - 1);
            let mut mask: u8 = 63;
            for row in [j, top] {
                for col in [i, right] {
                    for z in interval {
                        let east = ((col as f64 + 0.5) / width as f64) * a[4] - a[0];
                        let north = ((row as f64 + 0.5) / height as f64) * a[5] - a[2];
                        let eye = [
                            east * a[6] - north * a[3],
                            z - a[1],
                            -east * a[3] - north * a[6],
                            1.0,
                        ];
                        let coord = |r: usize| {
                            clip[r] * eye[0]
                                + clip[4 + r] * eye[1]
                                + clip[8 + r] * eye[2]
                                + clip[12 + r]
                        };
                        let x = coord(0);
                        let y = coord(1);
                        let d = coord(2);
                        let w = coord(3);
                        let eps = 0.002 + 0.00001 * w.abs();
                        let m = (x < -w - eps) as u8
                            | (((x > w + eps) as u8) << 1)
                            | (((y < -w - eps) as u8) << 2)
                            | (((y > w + eps) as u8) << 3)
                            | (((d < -w - eps) as u8) << 4)
                            | (((d > w + eps) as u8) << 5);
                        mask &= m;
                    }
                }
            }
            if mask == 0 {
                out[0] = out[0].min(i);
                out[1] = out[1].min(j);
                out[2] = out[2].max(right);
                out[3] = out[3].max(top);
            }
        }
    }
    (out[0] < out[2] && out[1] < out[3]).then_some(out)
}

/// Prove all viewport rays intersect this continuous, finite DTM inside the rendered grid,
/// between its known extrema and between the near/far clip planes. If uncertain, draw sky.
/// Intersecting either horizontal bound with the view frustum gives a convex quadrilateral;
/// its four corners bounding both planes therefore cover every intervening terrain height.
pub fn hides_sky(a: &[f64], clip: &[f64], w: u32, h: u32) -> bool {
    use glam::{DMat4, DVec4};
    let Ok(m): Result<&[f64; 16], _> = clip.try_into() else {
        return false;
    };
    if w < 3 || h < 3 || a.len() < 7 {
        return false;
    }
    let m = DMat4::from_cols_array(m);
    if !m.is_finite() || m.determinant().abs() < 1e-12 {
        return false;
    }
    let inv = m.inverse();
    let lo = 15.8 - 0.10;
    let hi = 15.8 + 255.0 * 0.047 + 0.10;
    let ex = a[4] / w as f64;
    let ey = a[5] / h as f64;
    for x in [-1.0001, 1.0001] {
        for y in [-1.0001, 1.0001] {
            let ray = |z| {
                let p = inv * DVec4::new(x, y, z, 1.);
                if !p.is_finite() || p.w <= 1e-12 {
                    return None;
                }
                Some(p.truncate() / p.w)
            };
            let (Some(n), Some(f)) = (ray(-1.), ray(1.)) else {
                return false;
            };
            if n.y + a[1] <= hi || f.y + a[1] >= lo {
                return false;
            }
            for elev in [lo, hi] {
                let t = (elev - a[1] - n.y) / (f.y - n.y);
                let p = n + (f - n) * t;
                let east = a[0] + a[6] * p.x - a[3] * p.z;
                let north = a[2] - a[3] * p.x - a[6] * p.z;
                if !(east > ex && north > ey && east < a[4] - ex && north < a[5] - ey) {
                    return false;
                }
            }
        }
    }
    true
}
