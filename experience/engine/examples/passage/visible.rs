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
