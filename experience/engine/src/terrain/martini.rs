//! Rust adaptation of the Martini right-triangulated irregular network method.
//!
//! This implementation is written independently from the upstream JavaScript.
//! Its error hierarchy follows the published RTIN split rule: split the
//! hypotenuse, compare its true midpoint with the endpoint average, and carry
//! the largest descendant error upward.

use std::collections::HashMap;

use super::TileBounds;

/// A validated square height grid with a `2^n + 1` side length.
#[derive(Clone, Debug, PartialEq)]
pub struct HeightGrid {
    size: u32,
    heights_m: Vec<f32>,
}

/// Required maximum source-grid spacing along north, east, south and west.
///
/// These limits let adjacent tiles use different interior error thresholds
/// while agreeing on a shared edge. A value of 1 requests every source sample.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct BoundarySteps {
    pub north: u16,
    pub east: u16,
    pub south: u16,
    pub west: u16,
}

/// An irregular TIN mesh whose vertices retain their source-grid indices.
#[derive(Clone, Debug, PartialEq)]
pub struct TinMesh {
    pub vertices: Vec<[f32; 3]>,
    pub indices: Vec<u32>,
    pub grid_xy: Vec<[u16; 2]>,
    pub requested_error_m: f32,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct TinErrorStats {
    pub sample_count: usize,
    pub p95_abs_m: f32,
    pub max_abs_m: f32,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum HeightGridError {
    InvalidSize,
    InvalidBounds,
    WrongSampleCount,
    WrongByteCount,
    NonFiniteHeight,
}

impl std::fmt::Display for HeightGridError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        let message = match self {
            Self::InvalidSize => "grid side must be 2^n + 1 and fit the RTIN index range",
            Self::InvalidBounds => {
                "terrain bounds must be finite and have positive width and depth"
            }
            Self::WrongSampleCount => "height count does not match grid dimensions",
            Self::WrongByteCount => "little-endian height byte count is not a multiple of four",
            Self::NonFiniteHeight => "height grid contains NaN or infinity",
        };
        f.write_str(message)
    }
}

impl std::error::Error for HeightGridError {}

impl HeightGrid {
    pub fn new(size: u32, heights_m: Vec<f32>) -> Result<Self, HeightGridError> {
        let segments = size.checked_sub(1).ok_or(HeightGridError::InvalidSize)?;
        if !segments.is_power_of_two() || segments > u16::MAX as u32 {
            return Err(HeightGridError::InvalidSize);
        }
        if heights_m.len() != (size as usize).saturating_mul(size as usize) {
            return Err(HeightGridError::WrongSampleCount);
        }
        if heights_m.iter().any(|height| !height.is_finite()) {
            return Err(HeightGridError::NonFiniteHeight);
        }
        Ok(Self { size, heights_m })
    }

    /// Read row-major IEEE-754 little-endian source heights without changing
    /// their values. Georeferencing and units are supplied by the caller.
    pub fn from_le_bytes(size: u32, bytes: &[u8]) -> Result<Self, HeightGridError> {
        if bytes.len() % 4 != 0 {
            return Err(HeightGridError::WrongByteCount);
        }
        let heights_m = bytes
            .chunks_exact(4)
            .map(|chunk| f32::from_le_bytes([chunk[0], chunk[1], chunk[2], chunk[3]]))
            .collect();
        Self::new(size, heights_m)
    }

    pub const fn size(&self) -> u32 {
        self.size
    }

    pub fn heights_m(&self) -> &[f32] {
        &self.heights_m
    }

    /// Sample the source grid using normalized coordinates in `[0, 1]`.
    pub fn sample_bilinear(&self, u: f32, v: f32) -> f32 {
        let last = (self.size - 1) as f32;
        let x = u.clamp(0.0, 1.0) * last;
        let y = v.clamp(0.0, 1.0) * last;
        let x0 = x.floor() as u16;
        let y0 = y.floor() as u16;
        let x1 = (x0 as u32 + 1).min(self.size - 1) as u16;
        let y1 = (y0 as u32 + 1).min(self.size - 1) as u16;
        let tx = x - x0 as f32;
        let ty = y - y0 as f32;
        let north = self.height(Point::new(x0, y0))
            + (self.height(Point::new(x1, y0)) - self.height(Point::new(x0, y0))) * tx;
        let south = self.height(Point::new(x0, y1))
            + (self.height(Point::new(x1, y1)) - self.height(Point::new(x0, y1))) * tx;
        north + (south - north) * ty
    }

    fn height(&self, point: Point) -> f32 {
        self.heights_m[point.y as usize * self.size as usize + point.x as usize]
    }
}

impl BoundarySteps {
    pub const fn all(step: u16) -> Self {
        Self {
            north: step,
            east: step,
            south: step,
            west: step,
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
struct Point {
    x: u16,
    y: u16,
}

impl Point {
    const fn new(x: u16, y: u16) -> Self {
        Self { x, y }
    }

    fn midpoint(self, other: Self) -> Self {
        Self::new(
            ((self.x as u32 + other.x as u32) / 2) as u16,
            ((self.y as u32 + other.y as u32) / 2) as u16,
        )
    }

    fn key(self, grid_size: u32) -> u32 {
        self.y as u32 * grid_size + self.x as u32
    }
}

/// Precomputed RTIN error tree for one square height grid.
#[derive(Clone, Debug)]
pub struct MartiniRtin {
    grid: HeightGrid,
    errors_m: Vec<f32>,
}

impl MartiniRtin {
    pub fn new(grid: HeightGrid) -> Self {
        let tile_size = grid.size - 1;
        let triangle_count = (2 * tile_size * tile_size - 2) as usize;
        let parent_triangle_count = (triangle_count as u32 - tile_size * tile_size) as usize;
        let mut tree = Self {
            errors_m: vec![0.0; (grid.size * grid.size) as usize],
            grid,
        };

        // RTIN triangle IDs are traversed from the smallest level upward.
        // Their midpoint errors are stored by grid location, matching the
        // shared-edge error map used by Martini rather than per-node values.
        for index in (0..triangle_count).rev() {
            let (a, b, c) = triangle_from_id(index as u32 + 2, tile_size as u16);
            let midpoint = a.midpoint(b);
            let own_error = (tree.grid.height(midpoint)
                - (tree.grid.height(a) + tree.grid.height(b)) * 0.5)
                .abs();
            let midpoint_index = midpoint.key(tree.grid.size) as usize;
            let mut error = tree.errors_m[midpoint_index].max(own_error);
            if index < parent_triangle_count {
                let left_midpoint = c.midpoint(a);
                let right_midpoint = b.midpoint(c);
                error = error
                    .max(tree.errors_m[left_midpoint.key(tree.grid.size) as usize])
                    .max(tree.errors_m[right_midpoint.key(tree.grid.size) as usize]);
            }
            tree.errors_m[midpoint_index] = error;
        }
        tree
    }

    pub fn grid(&self) -> &HeightGrid {
        &self.grid
    }

    /// Generate a TIN at the requested measured-height error threshold.
    pub fn generate(&self, bounds: TileBounds, error_m: f32) -> TinMesh {
        self.generate_internal(bounds, error_m, None)
    }

    /// Generate a TIN while enforcing source-grid intervals along all four
    /// tile edges. Adjacent tiles should pass equal edge intervals.
    pub fn generate_with_edges(
        &self,
        bounds: TileBounds,
        error_m: f32,
        steps: BoundarySteps,
    ) -> TinMesh {
        self.generate_internal(bounds, error_m, Some(steps))
    }

    fn generate_internal(
        &self,
        bounds: TileBounds,
        error_m: f32,
        steps: Option<BoundarySteps>,
    ) -> TinMesh {
        assert!(error_m.is_finite() && error_m >= 0.0);
        let max_step = (self.grid.size - 1) as u16;
        if let Some(steps) = steps {
            assert!(
                [steps.north, steps.east, steps.south, steps.west]
                    .into_iter()
                    .all(|step| step > 0 && step <= max_step),
                "boundary steps must be in 1..=grid segments"
            );
        }

        let mut output = TinMesh {
            vertices: Vec::new(),
            indices: Vec::new(),
            grid_xy: Vec::new(),
            requested_error_m: error_m,
        };
        let mut vertex_map = HashMap::new();
        let last = (self.grid.size - 1) as u16;
        self.emit_triangle(
            Point::new(0, 0),
            Point::new(last, last),
            Point::new(last, 0),
            bounds,
            error_m,
            steps,
            &mut output,
            &mut vertex_map,
        );
        self.emit_triangle(
            Point::new(last, last),
            Point::new(0, 0),
            Point::new(0, last),
            bounds,
            error_m,
            steps,
            &mut output,
            &mut vertex_map,
        );
        output
    }

    /// Compare the generated TIN with every original grid point using vertical
    /// interpolation inside output triangles. This reports empirical error;
    /// it does not claim the requested simplification threshold is a hard cap.
    pub fn measure_error(&self, mesh: &TinMesh) -> TinErrorStats {
        let size = self.grid.size as usize;
        let mut errors = vec![None::<f32>; size * size];
        for triangle in mesh.indices.chunks_exact(3) {
            let p0 = mesh.grid_xy[triangle[0] as usize];
            let p1 = mesh.grid_xy[triangle[1] as usize];
            let p2 = mesh.grid_xy[triangle[2] as usize];
            let min_x = p0[0].min(p1[0]).min(p2[0]) as usize;
            let max_x = p0[0].max(p1[0]).max(p2[0]) as usize;
            let min_y = p0[1].min(p1[1]).min(p2[1]) as usize;
            let max_y = p0[1].max(p1[1]).max(p2[1]) as usize;
            let denominator = orient(
                [p0[0] as f64, p0[1] as f64],
                [p1[0] as f64, p1[1] as f64],
                [p2[0] as f64, p2[1] as f64],
            );
            if denominator == 0.0 {
                continue;
            }
            let h0 = self.grid.height(Point::new(p0[0], p0[1])) as f64;
            let h1 = self.grid.height(Point::new(p1[0], p1[1])) as f64;
            let h2 = self.grid.height(Point::new(p2[0], p2[1])) as f64;
            for y in min_y..=max_y {
                for x in min_x..=max_x {
                    let p = [x as f64, y as f64];
                    let w0 = orient(
                        p,
                        [p1[0] as f64, p1[1] as f64],
                        [p2[0] as f64, p2[1] as f64],
                    ) / denominator;
                    let w1 = orient(
                        [p0[0] as f64, p0[1] as f64],
                        p,
                        [p2[0] as f64, p2[1] as f64],
                    ) / denominator;
                    let w2 = 1.0 - w0 - w1;
                    if w0 >= -1e-10 && w1 >= -1e-10 && w2 >= -1e-10 {
                        let expected = (w0 * h0 + w1 * h1 + w2 * h2) as f32;
                        let actual = self.grid.heights_m[y * size + x];
                        let error = (actual - expected).abs();
                        let slot = &mut errors[y * size + x];
                        *slot = Some(slot.map_or(error, |old| old.max(error)));
                    }
                }
            }
        }
        let mut measured: Vec<f32> = errors.into_iter().flatten().collect();
        measured.sort_by(f32::total_cmp);
        let sample_count = measured.len();
        if sample_count == 0 {
            return TinErrorStats {
                sample_count: 0,
                p95_abs_m: 0.0,
                max_abs_m: 0.0,
            };
        }
        let p95_index = ((sample_count as f64 * 0.95).ceil() as usize).saturating_sub(1);
        TinErrorStats {
            sample_count,
            p95_abs_m: measured[p95_index],
            max_abs_m: measured[sample_count - 1],
        }
    }

    #[allow(clippy::too_many_arguments)]
    fn emit_triangle(
        &self,
        a: Point,
        b: Point,
        c: Point,
        bounds: TileBounds,
        threshold_m: f32,
        steps: Option<BoundarySteps>,
        output: &mut TinMesh,
        vertex_map: &mut HashMap<u32, u32>,
    ) {
        let midpoint = a.midpoint(b);
        let splittable = a.x.abs_diff(c.x) as u32 + a.y.abs_diff(c.y) as u32 > 1;
        let node_error = self.errors_m[midpoint.key(self.grid.size) as usize];
        let boundary_refine = steps.is_some_and(|s| self.must_split_for_boundary(a, b, c, s));
        let error_refine = node_error > threshold_m
            && !steps.is_some_and(|s| self.base_is_at_boundary_limit(a, b, s));
        if splittable && (boundary_refine || error_refine) {
            self.emit_triangle(
                c,
                a,
                midpoint,
                bounds,
                threshold_m,
                steps,
                output,
                vertex_map,
            );
            self.emit_triangle(
                b,
                c,
                midpoint,
                bounds,
                threshold_m,
                steps,
                output,
                vertex_map,
            );
            return;
        }

        let vertices = [a, b, c].map(|point| self.output_vertex(point, bounds, output, vertex_map));
        output.indices.extend_from_slice(&vertices);
    }

    fn must_split_for_boundary(&self, a: Point, b: Point, c: Point, steps: BoundarySteps) -> bool {
        let last = (self.grid.size - 1) as u16;
        [(a, b), (b, c), (c, a)].into_iter().any(|(p, q)| {
            let step = Self::boundary_step(p, q, last, steps);
            step.is_some_and(|max_step| p.x.abs_diff(q.x).max(p.y.abs_diff(q.y)) > max_step)
        })
    }

    fn base_is_at_boundary_limit(&self, a: Point, b: Point, steps: BoundarySteps) -> bool {
        let last = (self.grid.size - 1) as u16;
        Self::boundary_step(a, b, last, steps)
            .is_some_and(|max_step| a.x.abs_diff(b.x).max(a.y.abs_diff(b.y)) <= max_step)
    }

    fn boundary_step(a: Point, b: Point, last: u16, steps: BoundarySteps) -> Option<u16> {
        if a.y == 0 && b.y == 0 {
            Some(steps.north)
        } else if a.x == last && b.x == last {
            Some(steps.east)
        } else if a.y == last && b.y == last {
            Some(steps.south)
        } else if a.x == 0 && b.x == 0 {
            Some(steps.west)
        } else {
            None
        }
    }

    fn output_vertex(
        &self,
        point: Point,
        bounds: TileBounds,
        output: &mut TinMesh,
        vertex_map: &mut HashMap<u32, u32>,
    ) -> u32 {
        let key = point.key(self.grid.size);
        if let Some(&index) = vertex_map.get(&key) {
            return index;
        }
        let last = (self.grid.size - 1) as f32;
        let x = bounds.min_x + (bounds.max_x - bounds.min_x) * point.x as f32 / last;
        let z = bounds.min_z + (bounds.max_z - bounds.min_z) * point.y as f32 / last;
        let index = output.vertices.len() as u32;
        output.vertices.push([x, self.grid.height(point), z]);
        output.grid_xy.push([point.x, point.y]);
        vertex_map.insert(key, index);
        index
    }
}

fn triangle_from_id(mut id: u32, tile_size: u16) -> (Point, Point, Point) {
    let mut a = Point::new(0, 0);
    let mut b = Point::new(0, 0);
    let mut c = Point::new(0, 0);
    if id & 1 == 1 {
        b = Point::new(tile_size, tile_size);
        c = Point::new(tile_size, 0);
    } else {
        a = Point::new(tile_size, tile_size);
        c = Point::new(0, tile_size);
    }
    loop {
        id >>= 1;
        if id <= 1 {
            break;
        }
        let midpoint = a.midpoint(b);
        if id & 1 == 1 {
            b = a;
            a = c;
        } else {
            a = b;
            b = c;
        }
        c = midpoint;
    }
    (a, b, c)
}

fn orient(a: [f64; 2], b: [f64; 2], c: [f64; 2]) -> f64 {
    (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
}

impl TinMesh {
    pub fn triangle_count(&self) -> usize {
        self.indices.len() / 3
    }

    /// XY source-grid coordinates (`u16 × 2`) plus `u32` triangle indices.
    /// Elevation, normals and material data are deliberately excluded so this
    /// matches the Martini benchmark's compressed mesh-byte accounting.
    pub fn vertex_and_index_bytes(&self) -> usize {
        self.vertices
            .len()
            .saturating_mul(std::mem::size_of::<[u16; 2]>())
            .saturating_add(
                self.indices
                    .len()
                    .saturating_mul(std::mem::size_of::<u32>()),
            )
    }

    /// Full uncompressed local-position buffer and index buffer byte count.
    pub fn position_and_index_bytes(&self) -> usize {
        self.vertices
            .len()
            .saturating_mul(std::mem::size_of::<[f32; 3]>())
            .saturating_add(
                self.indices
                    .len()
                    .saturating_mul(std::mem::size_of::<u32>()),
            )
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn test_grid(size: u32) -> HeightGrid {
        let heights = (0..size)
            .flat_map(|y| {
                (0..size).map(move |x| {
                    let x = x as f32;
                    let y = y as f32;
                    100.0 + 0.015 * x * x - 0.009 * y * y + 0.23 * (x * 0.17).sin()
                })
            })
            .collect();
        HeightGrid::new(size, heights).unwrap()
    }

    #[test]
    fn accepts_129_grid_and_rejects_invalid_shapes_or_values() {
        let values = vec![100.0; 129 * 129];
        assert!(HeightGrid::new(129, values.clone()).is_ok());
        assert_eq!(
            HeightGrid::new(128, vec![0.0; 128 * 128]),
            Err(HeightGridError::InvalidSize)
        );
        assert_eq!(
            HeightGrid::new(129, vec![0.0; 3]),
            Err(HeightGridError::WrongSampleCount)
        );
        let mut bad = values;
        bad[12] = f32::NAN;
        assert_eq!(
            HeightGrid::new(129, bad),
            Err(HeightGridError::NonFiniteHeight)
        );
        assert_eq!(
            HeightGrid::from_le_bytes(129, &[0, 0, 0]),
            Err(HeightGridError::WrongByteCount)
        );
    }

    #[test]
    fn planar_grid_has_two_exact_root_triangles() {
        let grid = HeightGrid::new(5, vec![125.0; 25]).unwrap();
        let tree = MartiniRtin::new(grid);
        let mesh = tree.generate(
            TileBounds {
                min_x: 0.0,
                max_x: 4.0,
                min_z: 0.0,
                max_z: 4.0,
            },
            0.0,
        );
        assert_eq!(mesh.triangle_count(), 2);
        let error = tree.measure_error(&mesh);
        assert_eq!(error.sample_count, 25);
        assert_eq!(error.p95_abs_m, 0.0);
        assert_eq!(error.max_abs_m, 0.0);
    }

    #[test]
    fn exact_threshold_keeps_a_valid_covering_tin_and_measures_error() {
        let tree = MartiniRtin::new(test_grid(129));
        for threshold in [0.0, 0.5, 2.0, 10.0] {
            let mesh = tree.generate(
                TileBounds {
                    min_x: 0.0,
                    max_x: 128.0,
                    min_z: 0.0,
                    max_z: 128.0,
                },
                threshold,
            );
            assert!(!mesh.indices.is_empty());
            assert_eq!(mesh.indices.len() % 3, 0);
            assert_eq!(mesh.grid_xy.len(), mesh.vertices.len());
            assert!(mesh
                .indices
                .iter()
                .all(|&i| (i as usize) < mesh.vertices.len()));
            let stats = tree.measure_error(&mesh);
            assert_eq!(stats.sample_count, 129 * 129);
            assert!(stats.max_abs_m.is_finite());
            assert!(stats.p95_abs_m <= stats.max_abs_m);
        }
    }

    #[test]
    fn equal_boundary_steps_match_even_with_different_interior_thresholds() {
        let west_tree = MartiniRtin::new(test_grid(129));
        let mut east_values = test_grid(129).heights_m().to_vec();
        for y in 0..129 {
            // East tile's west edge reuses the west tile's east edge exactly.
            east_values[y * 129] = west_tree.grid().heights_m()[y * 129 + 128];
            for x in 1..129 {
                east_values[y * 129 + x] += 7.0 * (x as f32 / 12.0).sin();
            }
        }
        let east_tree = MartiniRtin::new(HeightGrid::new(129, east_values).unwrap());
        let steps = BoundarySteps::all(8);
        let west = west_tree.generate_with_edges(
            TileBounds {
                min_x: 0.0,
                max_x: 128.0,
                min_z: 0.0,
                max_z: 128.0,
            },
            10.0,
            steps,
        );
        let east = east_tree.generate_with_edges(
            TileBounds {
                min_x: 128.0,
                max_x: 256.0,
                min_z: 0.0,
                max_z: 128.0,
            },
            0.5,
            steps,
        );
        let boundary = |mesh: &TinMesh| {
            let mut edge: Vec<_> = mesh
                .vertices
                .iter()
                .filter(|vertex| vertex[0] == 128.0)
                .map(|vertex| (vertex[1], vertex[2]))
                .collect();
            edge.sort_by(|a, b| a.1.total_cmp(&b.1));
            edge
        };
        assert_eq!(boundary(&west), boundary(&east));
    }
}
