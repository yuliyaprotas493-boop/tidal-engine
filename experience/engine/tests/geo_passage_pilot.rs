//! Native validation for the optional renderer; it needs no GPU or private track.
#[path = "../examples/passage/visible.rs"]
mod visible;

#[test]
fn measured_surface_shader_validates() {
    for source in [
        include_str!("../examples/passage/terrain.wgsl"),
        include_str!("../examples/passage/glb_mips.wgsl"),
    ] {
        let module = naga::front::wgsl::parse_str(source).expect("pilot shader parses");
        naga::valid::Validator::new(
            naga::valid::ValidationFlags::all(),
            naga::valid::Capabilities::all(),
        )
        .validate(&module)
        .expect("pilot shader validates");
    }
}

#[test]
fn conservative_crop_covers_all_inside_vertices_and_no_sector_when_camera_faces_away() {
    let grid = [160, 160];
    // Identity clip, scaled in real metres. The reference raster is a fixed positive-height strip.
    let mut clip = [0.; 16];
    clip[0] = 0.024;
    clip[5] = 0.10;
    clip[10] = 0.018;
    clip[15] = 1.;
    for yaw in [0.0_f64, 0.7, 1.8, 3.14, 5.1] {
        let mut p = [0.; 20];
        p[..7].copy_from_slice(&[51., 20., 81., yaw.sin(), 160., 160., yaw.cos()]);
        let bounds = visible::rect(&p, &clip, grid[0], grid[1]).expect("some grid overlaps clip");
        for y in 0..grid[1] {
            for x in 0..grid[0] {
                let east = x as f64 + 0.5 - p[0];
                let north = y as f64 + 0.5 - p[2];
                let side = east * p[6] - north * p[3];
                let depth = -east * p[3] - north * p[6];
                if (clip[0] * side).abs() <= 1. && (clip[10] * depth).abs() <= 1. {
                    assert!(x >= bounds[0] && x <= bounds[2] && y >= bounds[1] && y <= bounds[3]);
                }
            }
        }
        p[0] += 400.;
        assert_eq!(visible::rect(&p, &clip, grid[0], grid[1]), None);
    }
}

#[test]
fn skip_background_only_when_all_four_frustum_edges_are_inside_the_native_terrain() {
    let poses: serde_json::Value =
        serde_json::from_str(include_str!("../../web/geo-pilot-poses.json")).unwrap();
    let mut gated = Vec::new();
    for pose in poses.as_array().unwrap() {
        let p: Vec<f64> = pose["camera"]
            .as_array()
            .unwrap()
            .iter()
            .map(|i| i.as_f64().unwrap())
            .collect();
        let mx = 111195. * p[6].to_radians().cos();
        let mut a = [
            (p[0] - 24.947) * mx,
            p[2],
            (p[1] - 58.459) * 111195.,
            p[3].sin(),
            0.078 * mx,
            0.040 * 111195.,
            p[3].cos(),
        ];
        gated.push(visible::hides_sky(&a, &p[9..], 896, 896));
        a[0] = -5000.;
        assert!(!visible::hides_sky(&a, &p[9..], 896, 896));
    }
    assert_eq!(gated, [false, true, true]);
}
