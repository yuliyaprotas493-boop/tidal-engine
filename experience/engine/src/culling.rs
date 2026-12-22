//! Fast Gribb-Hartmann 6-plane view-frustum extraction & bounding-sphere culling.
//! Zero-allocation per frame, pure glam math (auto-vectorized with WASM simd128).

use glam::{Mat4, Vec3, Vec4};

#[derive(Clone, Copy, Debug)]
pub struct Frustum {
    planes: [Vec4; 6],
}

impl Frustum {
    /// Extracts the 6 normalized clip planes (left, right, bottom, top, near, far)
    /// from a WebGPU / wgpu (0..1 Z) column-major view-projection matrix.
    #[inline]
    pub fn from_view_proj(vp: Mat4) -> Self {
        let r0 = vp.row(0);
        let r1 = vp.row(1);
        let r2 = vp.row(2);
        let r3 = vp.row(3);
        let raw = [
            r3 + r0, // left
            r3 - r0, // right
            r3 + r1, // bottom
            r3 - r1, // top
            r2,      // near (wgpu Z >= 0)
            r3 - r2, // far  (wgpu Z <= W)
        ];
        let mut planes = [Vec4::ZERO; 6];
        for i in 0..6 {
            let p = raw[i];
            let len = p.truncate().length();
            planes[i] = if len > 1e-8 { p / len } else { p };
        }
        Self { planes }
    }

    /// Returns true if a world-space sphere `(center, radius)` intersects or lies
    /// inside the view frustum.
    #[inline]
    pub fn intersects_sphere(&self, center: Vec3, radius: f32) -> bool {
        let r = -radius.max(0.0);
        for p in &self.planes {
            let dist = p.x * center.x + p.y * center.y + p.z * center.z + p.w;
            if dist < r {
                return false;
            }
        }
        true
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn test_frustum() -> Frustum {
        let view = Mat4::look_at_rh(Vec3::new(0.0, 2.0, 0.0), Vec3::new(0.0, 2.0, -10.0), Vec3::Y);
        let proj = Mat4::perspective_rh(60f32.to_radians(), 16.0 / 9.0, 0.1, 200.0);
        Frustum::from_view_proj(proj * view)
    }

    #[test]
    fn center_in_front_is_visible() {
        let f = test_frustum();
        assert!(f.intersects_sphere(Vec3::new(0.0, 2.0, -20.0), 1.5));
    }

    #[test]
    fn behind_camera_is_culled() {
        let f = test_frustum();
        assert!(!f.intersects_sphere(Vec3::new(0.0, 2.0, 15.0), 1.5));
    }

    #[test]
    fn far_outside_side_planes_is_culled() {
        let f = test_frustum();
        assert!(!f.intersects_sphere(Vec3::new(80.0, 2.0, -20.0), 2.0));
        assert!(!f.intersects_sphere(Vec3::new(-80.0, 2.0, -20.0), 2.0));
    }

    #[test]
    fn beyond_far_plane_is_culled() {
        let f = test_frustum();
        assert!(!f.intersects_sphere(Vec3::new(0.0, 2.0, -250.0), 5.0));
    }
}
