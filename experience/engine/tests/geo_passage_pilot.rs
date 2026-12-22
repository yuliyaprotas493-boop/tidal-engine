//! Native validation for the optional renderer; it needs no GPU or private track.
#[path = "../examples/passage/visible.rs"]
mod visible;

#[test]
fn measured_surface_shader_validates() {
    let source = include_str!("../examples/passage/terrain.wgsl");
    let module = naga::front::wgsl::parse_str(source).expect("pilot shader parses");
    naga::valid::Validator::new(
        naga::valid::ValidationFlags::all(),
        naga::valid::Capabilities::all(),
    )
    .validate(&module)
    .expect("pilot shader validates");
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
