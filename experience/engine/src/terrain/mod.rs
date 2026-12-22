//! Deterministic, metre-scale terrain for the Finnish field-station prototype.
//!
//! This is an explicitly illustrative procedural tile, not surveyed terrain.
//! Coordinates use the engine convention: X east, Z south, Y up; the tile is
//! centred at the local origin and spans 100 m in X and Z.

mod martini;
pub mod relief;
pub use martini::{
    BoundarySteps, HeightGrid, HeightGridError, MartiniRtin, TinErrorStats, TinMesh,
};

const TILE_HALF_EXTENT_M: f32 = 50.0;
const DITCH_HALF_WIDTH_M: f32 = 1.15;
const DITCH_DEPTH_M: f32 = 0.42;

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct TileBounds {
    pub min_x: f32,
    pub max_x: f32,
    pub min_z: f32,
    pub max_z: f32,
}

impl TileBounds {
    pub const FINLAND_SAMPLE: Self = Self {
        min_x: -TILE_HALF_EXTENT_M,
        max_x: TILE_HALF_EXTENT_M,
        min_z: -TILE_HALF_EXTENT_M,
        max_z: TILE_HALF_EXTENT_M,
    };

    /// Split into west-north, east-north, west-south, east-south children.
    pub fn children(self) -> [Self; 4] {
        let mid_x = (self.min_x + self.max_x) * 0.5;
        let mid_z = (self.min_z + self.max_z) * 0.5;
        [
            Self {
                min_x: self.min_x,
                max_x: mid_x,
                min_z: self.min_z,
                max_z: mid_z,
            },
            Self {
                min_x: mid_x,
                max_x: self.max_x,
                min_z: self.min_z,
                max_z: mid_z,
            },
            Self {
                min_x: self.min_x,
                max_x: mid_x,
                min_z: mid_z,
                max_z: self.max_z,
            },
            Self {
                min_x: mid_x,
                max_x: self.max_x,
                min_z: mid_z,
                max_z: self.max_z,
            },
        ]
    }
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct GroundContact {
    /// Clamped local position, with Y set to the sampled ground surface.
    pub position: [f32; 3],
    /// True when the requested X/Z position crossed a tile edge.
    pub hit_boundary: bool,
}

/// A regular local-space grid suitable for uploading as a terrain tile.
///
/// Heights are sampled from the same absolute tile coordinates, so adjacent
/// tiles that share an edge produce matching boundary vertices.
#[derive(Clone, Debug, PartialEq)]
pub struct TerrainMesh {
    pub vertices: Vec<[f32; 3]>,
    pub indices: Vec<u32>,
    pub side_vertices: u32,
}

/// Small deterministic procedural field tile used for prototyping only.
#[derive(Clone, Debug)]
pub struct Terrain {
    seed: u32,
    bounds: TileBounds,
    rtin: Option<MartiniRtin>,
    surface: Vec<Vec<[[f32;3];3]>>,
    display_fx: [f32;4],
    regular_side:u32,
    regular: Vec<(f32,[f32;3])>,
}

impl Terrain {
    /// Construct a 100 × 100 m illustrative Finland field tile.
    pub const fn finland_sample(seed: u32) -> Self {
        Self {
            seed,
            bounds: TileBounds::FINLAND_SAMPLE,
            rtin: None,
            surface: Vec::new(), display_fx: [0.0;4], regular_side:0, regular:Vec::new(),
        }
    }

    /// Construct a real DEM-backed terrain from row-major little-endian f32
    /// heights. The bounds carry the caller's local CRS-to-world mapping.
    pub fn from_f32_le_bytes(
        bounds: TileBounds,
        grid_size: u32,
        bytes: &[u8],
    ) -> Result<Self, HeightGridError> {
        let grid = HeightGrid::from_le_bytes(grid_size, bytes)?;
        Self::from_height_grid(bounds, grid)
    }

    /// Construct a real DEM-backed terrain from validated source heights.
    pub fn from_height_grid(bounds: TileBounds, grid: HeightGrid) -> Result<Self, HeightGridError> {
        if ![bounds.min_x, bounds.max_x, bounds.min_z, bounds.max_z]
            .into_iter()
            .all(f32::is_finite)
            || bounds.max_x <= bounds.min_x
            || bounds.max_z <= bounds.min_z
        {
            return Err(HeightGridError::InvalidBounds);
        }
        Ok(Self {
            seed: 0,
            bounds,
            rtin: Some(MartiniRtin::new(grid)),
            surface: Vec::new(), display_fx: [0.0;4], regular_side:0, regular:Vec::new(),
        })
    }

    /// Generate a variable-error RTIN mesh for real DEM inputs.
    /// Procedural field-station terrain remains available through `mesh`.
    pub fn mesh_with_error(&self, max_error_m: f32) -> Option<TinMesh> {
        self.rtin
            .as_ref()
            .map(|rtin| rtin.generate(self.bounds, max_error_m))
    }

    /// Generate a variable-error mesh with explicit source-grid edge limits.
    /// Neighbouring tiles should use matching intervals on their shared side.
    pub fn mesh_with_error_and_edges(
        &self,
        max_error_m: f32,
        steps: BoundarySteps,
    ) -> Option<TinMesh> {
        self.rtin
            .as_ref()
            .map(|rtin| rtin.generate_with_edges(self.bounds, max_error_m, steps))
    }

    pub const fn tile_bounds(&self) -> TileBounds {
        self.bounds
    }

    /// Build a regular grid with `segments` quads along each side.
    ///
    /// The caller can upload this mesh directly to GPU vertex/index buffers.
    /// Skirts and geomorphing are left to the LOD renderer.
    pub fn mesh(&self, bounds: TileBounds, segments: u32) -> TerrainMesh {
        assert!(segments > 0, "a terrain mesh needs at least one segment");
        let side = segments + 1;
        let mut vertices = Vec::with_capacity((side * side) as usize);
        for z_index in 0..=segments {
            let z = if z_index == segments {
                bounds.max_z
            } else {
                bounds.min_z + (bounds.max_z - bounds.min_z) * z_index as f32 / segments as f32
            };
            for x_index in 0..=segments {
                let x = if x_index == segments {
                    bounds.max_x
                } else {
                    bounds.min_x + (bounds.max_x - bounds.min_x) * x_index as f32 / segments as f32
                };
                vertices.push([x, self.sample_height(x, z), z]);
            }
        }

        let mut indices = Vec::with_capacity((segments * segments * 6) as usize);
        for z in 0..segments {
            for x in 0..segments {
                let nw = z * side + x;
                let ne = nw + 1;
                let sw = nw + side;
                let se = sw + 1;
                indices.extend_from_slice(&[nw, sw, ne, ne, sw, se]);
            }
        }
        TerrainMesh {
            vertices,
            indices,
            side_vertices: side,
        }
    }

    /// Sample metres above the local prototype datum. Outside coordinates are
    /// clamped to the tile edge, ensuring callers never read beyond the tile.
    pub fn sample_height(&self, x: f32, z: f32) -> f32 {
        self.mesh_y(x,z).unwrap_or_else(|| self.source_height(x,z))
    }

    // 64×64 空间索引。只在场景显式绑定后启用，地形源数据保持原样。
    fn cell(&self, x: f32, z: f32) -> (usize,usize) {
        let bin = |v: f32, lo: f32, hi: f32| (((v-lo)*64.0/(hi-lo)) as usize).min(63);
        (bin(x,self.bounds.min_x,self.bounds.max_x),bin(z,self.bounds.min_z,self.bounds.max_z))
    }

    pub fn bind_surface(&mut self, tris: impl Iterator<Item=[[f32;3];3]>) {
        self.regular_side=0; self.regular.clear();
        self.surface = vec![Vec::new();4096];
        for tri in tris {
            let cells = tri.map(|v| self.cell(v[0],v[2]));
            let xs = cells.map(|c| c.0);
            let zs = cells.map(|c| c.1);
            for j in *zs.iter().min().unwrap()..=*zs.iter().max().unwrap() {
                for i in *xs.iter().min().unwrap()..=*xs.iter().max().unwrap() {
                    self.surface[j*64+i].push(tri);
                }
            }
        }
    }

    /// Vertices are row-major, with each quad split NW-SW-NE / NE-SW-SE
    /// exactly as in mesh(). Four floats per unique vertex; no per-frame table rewrite.
    fn regular_hit(&self, x: f32, z: f32) -> Option<([usize; 3], f32, f32)> {
        let side = self.regular_side as usize;
        if side < 2 || !(self.bounds.min_x..=self.bounds.max_x).contains(&x)
            || !(self.bounds.min_z..=self.bounds.max_z).contains(&z) { return None; }
        let pos = |p: f32, lo: f32, hi: f32| {
            let u = ((p - lo) / (hi - lo)) * (side - 1) as f32;
            let i = (u as usize).min(side - 2);
            // The uploaded grid is quantized to f32 at each coordinate in mesh().
            // Measure local distances between those exact endpoints rather than
            // treating its rounded coordinates as an ideal uniform lattice.
            let coord = |n: usize| if n == side - 1 { hi }
                else { lo + (hi - lo) * n as f32 / (side - 1) as f32 };
            let a = coord(i);
            (i, ((p - a) / (coord(i + 1) - a)).clamp(0.0, 1.0))
        };
        let (ix, fx) = pos(x, self.bounds.min_x, self.bounds.max_x);
        let (iz, fz) = pos(z, self.bounds.min_z, self.bounds.max_z);
        let nw = iz * side + ix;
        Some(if fx + fz <= 1.0 {
            ([nw, nw + 1, nw + side], fx, fz)
        } else {
            ([nw + side + 1, nw + side, nw + 1], 1.0 - fx, 1.0 - fz)
        })
    }
    pub fn bind_regular(&mut self, side: u32, vertices: Vec<(f32, [f32; 3])>) {
        assert!(side >= 2 && vertices.len() == side as usize * side as usize);
        self.regular_side = side;
        self.regular = vertices;
        self.surface.clear();
    }
    pub fn set_display_fx(&mut self, fx: [f32;4]) { self.display_fx = fx; }

    /// Barycentric material basis for the stationary canopy, so its shadow and
    /// colour follow the same surface throughout an ecology transition.
    pub fn presentation_anchor(&self, x:f32, z:f32) -> Option<(f32, [f32;3])> {
        let (tri,s,t) = self.regular_hit(x,z)?;
        let [(a,ra),(b,rb),(c,rc)] = tri.map(|i| self.regular[i]);
        let basis = std::array::from_fn(|k| ra[k] + s*(rb[k]-ra[k]) + t*(rc[k]-ra[k]));
        Some((a + s*(b-a) + t*(c-a),basis))
    }
    pub fn mesh_y(&self, x:f32,z:f32) -> Option<f32> {
        if let Some((tri,u,v))=self.regular_hit(x,z) {
            let [a,b,c]=tri.map(|i| { let (y,b)=self.regular[i]; y+relief::lift(b,self.display_fx) });
            return Some(a+u*(b-a)+v*(c-a));
        }
        let (i,j) = self.cell(x,z);
        for &[a,b,c] in self.surface.get(j*64+i)? {
            let ux=b[0]-a[0]; let uz=b[2]-a[2];
            let vx=c[0]-a[0]; let vz=c[2]-a[2];
            let det=ux*vz-uz*vx;
            if det.abs()<1e-7 {continue;}
            let s=((x-a[0])*vz-(z-a[2])*vx)/det;
            let t=((z-a[2])*ux-(x-a[0])*uz)/det;
            if s>=-1e-6 && t>=-1e-6 && s+t<=1.000001 {
                return Some(a[1]+s*(b[1]-a[1])+t*(c[1]-a[1]));
            }
        }
        None
    }

    pub fn source_height(&self, x: f32, z: f32) -> f32 {
        let x = x.clamp(self.bounds.min_x, self.bounds.max_x);
        let z = z.clamp(self.bounds.min_z, self.bounds.max_z);
        if let Some(rtin) = &self.rtin {
            let u = (x - self.bounds.min_x) / (self.bounds.max_x - self.bounds.min_x);
            let v = (z - self.bounds.min_z) / (self.bounds.max_z - self.bounds.min_z);
            return rtin.grid().sample_bilinear(u, v);
        }

        // Broad, low-amplitude rolling ground with a small seeded detail term.
        let rolling =
            0.24 * (x * 0.047).sin() * (z * 0.039).cos() + 0.13 * (x * 0.021 + z * 0.032).sin();
        let detail = self.value_noise(x * 0.13, z * 0.13) * 0.055;

        // A shallow drainage channel running diagonally across the grassland.
        let distance = (z - (0.42 * x - 2.5)).abs();
        let ditch = if distance < DITCH_HALF_WIDTH_M {
            let t = distance / DITCH_HALF_WIDTH_M;
            -DITCH_DEPTH_M * (1.0 - t * t)
        } else {
            0.0
        };
        rolling + detail + ditch
    }

    /// Clamp a requested horizontal move to the tile and place its Y coordinate
    /// on the ground. `position` and `displacement` are local metres.
    pub fn constrain_walk(&self, position: [f32; 3], displacement: [f32; 3]) -> GroundContact {
        let requested_x = position[0] + displacement[0];
        let requested_z = position[2] + displacement[2];
        let x = requested_x.clamp(self.bounds.min_x, self.bounds.max_x);
        let z = requested_z.clamp(self.bounds.min_z, self.bounds.max_z);
        GroundContact {
            position: [x, self.sample_height(x, z), z],
            hit_boundary: x != requested_x || z != requested_z,
        }
    }

    fn value_noise(&self, x: f32, z: f32) -> f32 {
        let ix = x.floor() as i32;
        let iz = z.floor() as i32;
        let fx = smooth(x - ix as f32);
        let fz = smooth(z - iz as f32);
        let a = self.lattice(ix, iz);
        let b = self.lattice(ix + 1, iz);
        let c = self.lattice(ix, iz + 1);
        let d = self.lattice(ix + 1, iz + 1);
        lerp(lerp(a, b, fx), lerp(c, d, fx), fz)
    }

    fn lattice(&self, x: i32, z: i32) -> f32 {
        // Integer hash: stable across platforms and independent of rand crates.
        let mut h =
            self.seed ^ (x as u32).wrapping_mul(0x9E37_79B9) ^ (z as u32).wrapping_mul(0x85EB_CA6B);
        h ^= h >> 16;
        h = h.wrapping_mul(0x7FEB_352D);
        h ^= h >> 15;
        h = h.wrapping_mul(0x846C_A68B);
        h ^= h >> 16;
        (h as f32 / u32::MAX as f32) * 2.0 - 1.0
    }
}

fn smooth(t: f32) -> f32 {
    t * t * (3.0 - 2.0 * t)
}

fn lerp(a: f32, b: f32, t: f32) -> f32 {
    a + (b - a) * t
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn regular_contacts_interpolate_both_triangle_planes_not_bilinear_source() {
        let mut t = Terrain::finland_sample(123);
        let raw = t.source_height(12.5,12.5);
        let pts = vec![(10.,[0.0;3]),(25.,[0.3,0.01,0.0]),(50.,[0.1,0.02,0.8]),(135.,[0.2,0.10,0.3])];
        t.bind_regular(2,pts.clone());
        for fx in [[0.0,0.0,0.0,0.0],[1.0,0.2,0.3,0.0],[0.4,0.7,0.65,0.0]] {
            t.set_display_fx(fx);
            let y: Vec<_> = pts.iter().map(|&(p,b)|p+relief::lift(b,fx)).collect();
            for (x,z,ids,w) in [(-25.,-25.,[0,1,2],[0.5,0.25,0.25]),(12.5,12.5,[3,2,1],[0.25,0.375,0.375]),(50.,50.,[3,2,1],[1.,0.,0.]),(-50.,50.,[0,1,2],[0.,0.,1.])] {
                let expected: f32=ids.into_iter().zip(w).map(|(i,w)|y[i]*w).sum();
                assert!((t.sample_height(x,z)-expected).abs()<0.0001);
                let (b,c)=t.presentation_anchor(x,z).unwrap();
                assert!((b+relief::lift(c,fx)-expected).abs()<0.011);
            }
        }
        assert_eq!(t.source_height(12.5,12.5),raw);
        assert_eq!(t.mesh_y(51.,51.),None);
    }
    #[test]
    fn mesh_height_interpolates_and_preserves_source() {
        let mut terrain = Terrain::finland_sample(23);
        let before = terrain.source_height(1.0, 2.0);
        terrain.bind_surface([
            [[0., 0., 0.]; 3],
            [[0., 3., 0.], [8., 11., 0.], [0., 19., 8.]],
            [[8., 27., 8.], [8., 11., 0.], [0., 19., 8.]],
        ].into_iter());
        for (x,z) in [(1.,2.),(4.,4.),(7.,6.),(0.,0.),(8.,8.)] {
            assert_eq!(terrain.mesh_y(x,z), Some(3. + x + 2.*z));
        }
        assert_eq!(terrain.source_height(1.,2.), before);
        assert_eq!(terrain.mesh_y(-1.,0.), None);
        assert_eq!(terrain.sample_height(-1.,0.), terrain.source_height(-1.,0.));
    }

    #[test]
    fn bounds_are_100_metres_and_samples_clamp() {
        let terrain = Terrain::finland_sample(42);
        let bounds = terrain.tile_bounds();
        assert_eq!(bounds.max_x - bounds.min_x, 100.0);
        assert_eq!(bounds.max_z - bounds.min_z, 100.0);
        assert_eq!(
            terrain.sample_height(-500.0, 0.0),
            terrain.sample_height(-50.0, 0.0)
        );
        assert_eq!(
            terrain.sample_height(0.0, 500.0),
            terrain.sample_height(0.0, 50.0)
        );
    }

    #[test]
    fn seeded_samples_are_repeatable_and_finite() {
        let a = Terrain::finland_sample(42);
        let b = Terrain::finland_sample(42);
        let c = Terrain::finland_sample(43);
        for (x, z) in [(-48.0, -23.0), (0.0, 0.0), (17.5, 12.0), (49.0, 42.0)] {
            assert_eq!(a.sample_height(x, z), b.sample_height(x, z));
            assert!(a.sample_height(x, z).is_finite());
        }
        assert_ne!(a.sample_height(17.5, 12.0), c.sample_height(17.5, 12.0));
    }

    #[test]
    fn drainage_channel_is_lower_than_its_banks() {
        let terrain = Terrain::finland_sample(42);
        let centre = terrain.sample_height(0.0, -2.5);
        let bank = terrain.sample_height(0.0, 1.5);
        assert!(centre < bank - 0.2, "centre={centre}, bank={bank}");
    }

    #[test]
    fn walk_hits_tile_boundary_and_tracks_ground() {
        let terrain = Terrain::finland_sample(42);
        let contact = terrain.constrain_walk([49.0, 1.62, 0.0], [3.0, 0.0, 1.0]);
        assert!(contact.hit_boundary);
        assert_eq!(contact.position[0], 50.0);
        assert_eq!(contact.position[1], terrain.sample_height(50.0, 1.0));

        let inside = terrain.constrain_walk([0.0, 1.62, 0.0], [1.0, 0.0, -1.0]);
        assert!(!inside.hit_boundary);
        assert_eq!(
            inside.position,
            [1.0, terrain.sample_height(1.0, -1.0), -1.0]
        );
    }

    #[test]
    fn quadtree_children_cover_parent_without_gaps_or_overlap() {
        let parent = TileBounds::FINLAND_SAMPLE;
        let children = parent.children();
        assert_eq!(children[0].max_x, children[1].min_x);
        assert_eq!(children[2].max_x, children[3].min_x);
        assert_eq!(children[0].max_z, children[2].min_z);
        assert_eq!(children[1].max_z, children[3].min_z);
        assert_eq!(children[0].min_x, parent.min_x);
        assert_eq!(children[1].max_x, parent.max_x);
        assert_eq!(children[0].min_z, parent.min_z);
        assert_eq!(children[2].max_z, parent.max_z);
    }

    #[test]
    fn generated_mesh_has_expected_topology_and_shared_edges() {
        let terrain = Terrain::finland_sample(42);
        let [west, east, _, _] = TileBounds::FINLAND_SAMPLE.children();
        let a = terrain.mesh(west, 8);
        let b = terrain.mesh(east, 8);
        assert_eq!(a.vertices.len(), 81);
        assert_eq!(a.indices.len(), 384);
        for row in 0..9 {
            let left_edge = a.vertices[row * 9 + 8];
            let right_edge = b.vertices[row * 9];
            assert_eq!(left_edge, right_edge);
        }
    }

    #[test]
    fn dem_backed_terrain_keeps_source_heights_and_builds_variable_mesh() {
        let bounds = TileBounds {
            min_x: -200.0,
            max_x: 200.0,
            min_z: -200.0,
            max_z: 200.0,
        };
        let grid = HeightGrid::new(5, vec![125.0; 25]).unwrap();
        let dem = Terrain::from_height_grid(bounds, grid).unwrap();
        assert_eq!(dem.sample_height(-200.0, -200.0), 125.0);
        assert_eq!(dem.sample_height(200.0, 200.0), 125.0);
        assert_eq!(dem.mesh_with_error(0.0).unwrap().triangle_count(), 2);
        assert!(Terrain::finland_sample(42).mesh_with_error(1.0).is_none());
        assert!(matches!(
            Terrain::from_f32_le_bytes(
                TileBounds {
                    min_x: 1.0,
                    max_x: 1.0,
                    min_z: 0.0,
                    max_z: 1.0
                },
                5,
                &[0; 100],
            ),
            Err(HeightGridError::InvalidBounds)
        ));
    }
}
