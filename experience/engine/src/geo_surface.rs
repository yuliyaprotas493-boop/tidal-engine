//! Fixed public raster windows for an existing renderer. No network, inferred
//! altitude, private route access, second GPU device, or per-frame uploads.
use wgpu::{
    Device, Extent3d, Queue, TexelCopyBufferLayout, Texture, TextureDescriptor, TextureDimension,
    TextureFormat, TextureUsages, TextureView,
};

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum Rows {
    NorthFirst,
    SouthFirst,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Samples {
    /// An integer scientific class ID. Never linearly interpolate category IDs.
    Class,
    /// Explicit linear scale and named vertical reference. The producer supplies
    /// the datum; this is not a conversion to ellipsoid height or AGL.
    Elevation {
        metres_per_code: f64,
        zero_m: f64,
        datum: &'static str,
    },
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Grid {
    /// WGS84 outer edges [west, south, east, north], not pixel centres.
    /// Antimeridian-crossing grids are split by the dataset, never silently clamped.
    pub bounds: [f64; 4],
    pub width: u32,
    pub height: u32,
    pub rows: Rows,
    pub samples: Samples,
    pub nodata: Option<u8>,
}

impl Grid {
    pub fn valid(&self) -> bool {
        let [w, s, e, n] = self.bounds;
        self.width > 0
            && self.height > 0
            && self.bounds.iter().all(|v| v.is_finite())
            && w >= -180.
            && e <= 180.
            && s >= -90.
            && n <= 90.
            && w < e
            && s < n
            && match self.samples {
                Samples::Class => true,
                Samples::Elevation {
                    metres_per_code,
                    zero_m,
                    datum,
                } => {
                    metres_per_code.is_finite()
                        && metres_per_code > 0.
                        && zero_m.is_finite()
                        && !datum.is_empty()
                }
            }
    }
    fn len(&self) -> Option<usize> {
        (self.width as usize).checked_mul(self.height as usize)
    }
    fn fraction(&self, lon: f64, lat: f64) -> Option<[f64; 2]> {
        let [west, south, east, north] = self.bounds;
        if !self.valid() || !(lon >= west && lon < east && lat <= north && lat > south) {
            return None;
        }
        Some([
            (lon - west) / (east - west),
            (north - lat) / (north - south),
        ])
    }
    fn index(&self, x: u32, y_from_north: u32) -> Option<usize> {
        let row = match self.rows {
            Rows::NorthFirst => y_from_north,
            Rows::SouthFirst => self.height - 1 - y_from_north,
        };
        (row as usize)
            .checked_mul(self.width as usize)?
            .checked_add(x as usize)
    }
    fn code(&self, raw: &[u8], x: u32, y: u32) -> Option<u8> {
        let value = *raw.get(self.index(x, y)?)?;
        (Some(value) != self.nodata).then_some(value)
    }
    /// The class, never a guessed colour or code for unavailable areas.
    pub fn class_at(&self, raw: &[u8], lon: f64, lat: f64) -> Option<u8> {
        if self.samples != Samples::Class || Some(raw.len()) != self.len() {
            return None;
        }
        let [u, v] = self.fraction(lon, lat)?;
        self.code(
            raw,
            ((u * self.width as f64).floor() as u32).min(self.width - 1),
            ((v * self.height as f64).floor() as u32).min(self.height - 1),
        )
    }
    /// Same pixel-centred bilinear, clamp-to-edge convention as R8Unorm.
    /// A missing contributor of nonzero weight invalidates the sample.
    pub fn elevation_at(&self, raw: &[u8], lon: f64, lat: f64) -> Option<f64> {
        let Samples::Elevation {
            metres_per_code,
            zero_m,
            ..
        } = self.samples
        else {
            return None;
        };
        if Some(raw.len()) != self.len() {
            return None;
        }
        let [u, v] = self.fraction(lon, lat)?;
        let x = (u * self.width as f64 - 0.5).clamp(0., (self.width - 1) as f64);
        let y = (v * self.height as f64 - 0.5).clamp(0., (self.height - 1) as f64);
        let (i, j) = (x as u32, y as u32);
        let (a, b) = (x - i as f64, y - j as f64);
        let mut z = 0.0;
        for (y, wy) in [(j, 1. - b), ((j + 1).min(self.height - 1), b)] {
            for (x, wx) in [(i, 1. - a), ((i + 1).min(self.width - 1), a)] {
                let weight = wx * wy;
                if weight > 0. {
                    z += weight * self.code(raw, x, y)? as f64;
                }
            }
        }
        Some(z * metres_per_code + zero_m)
    }
}

/// Owns one immutable-sized, single-mip R8 tile in the caller's device. Drop
/// after removal from the render set. A shared renderer keeps one device and queue.
pub struct GpuRaster {
    pub texture: Texture,
    pub view: TextureView,
    pub grid: Grid,
}
impl GpuRaster {
    pub fn upload(
        device: &Device,
        queue: &Queue,
        grid: Grid,
        raw: &[u8],
    ) -> Result<Self, &'static str> {
        if !grid.valid() || Some(raw.len()) != grid.len() {
            return Err("invalid raster contract or length");
        }
        let cap = device.limits().max_texture_dimension_2d;
        if grid.width > cap || grid.height > cap {
            return Err("window exceeds this device texture limit");
        }
        let format = match grid.samples {
            Samples::Class => TextureFormat::R8Uint,
            Samples::Elevation { .. } => TextureFormat::R8Unorm,
        };
        let size = Extent3d {
            width: grid.width,
            height: grid.height,
            depth_or_array_layers: 1,
        };
        let texture = device.create_texture(&TextureDescriptor {
            label: Some("GeoSurface R8"),
            size,
            mip_level_count: 1,
            sample_count: 1,
            dimension: TextureDimension::D2,
            format,
            usage: TextureUsages::TEXTURE_BINDING | TextureUsages::COPY_DST,
            texture_binding_view_dimension: None,
            view_formats: &[],
        });
        queue.write_texture(
            texture.as_image_copy(),
            raw,
            TexelCopyBufferLayout {
                offset: 0,
                bytes_per_row: Some(grid.width),
                rows_per_image: None,
            },
            size,
        );
        let view = texture.create_view(&Default::default());
        Ok(Self {
            texture,
            view,
            grid,
        })
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    fn grid() -> Grid {
        Grid {
            bounds: [10., 40., 12., 42.],
            width: 2,
            height: 2,
            rows: Rows::NorthFirst,
            samples: Samples::Class,
            nodata: Some(0),
        }
    }
    #[test]
    fn scientific_classes_and_edges() {
        let a = grid();
        let mut b = a;
        b.rows = Rows::SouthFirst;
        for (lon, lat, k) in [
            (10., 42., Some(10)),
            (11.5, 41.5, Some(80)),
            (10.5, 40.5, None),
            (11.5, 40.5, Some(90)),
            (12., 41., None),
            (11., 40., None),
            (f64::NAN, 41., None),
        ] {
            assert_eq!(a.class_at(&[10, 80, 0, 90], lon, lat), k);
            assert_eq!(b.class_at(&[0, 90, 10, 80], lon, lat), k);
        }
        assert_eq!(a.class_at(&[10], 11., 41.), None);
    }
    #[test]
    fn measured_height_interpolates_only_real_samples() {
        let mut a = grid();
        a.samples = Samples::Elevation {
            metres_per_code: 2.,
            zero_m: -4.,
            datum: "EH2000",
        };
        assert_eq!(a.elevation_at(&[2, 4, 6, 8], 11., 41.), Some(6.));
        assert_eq!(a.elevation_at(&[2, 0, 0, 0], 10.5, 41.5), Some(0.));
        assert_eq!(a.elevation_at(&[2, 4, 0, 8], 11., 41.), None);
        a.rows = Rows::SouthFirst;
        assert_eq!(a.elevation_at(&[6, 8, 2, 4], 11., 41.), Some(6.));
        a.bounds = [179., 40., -179., 42.];
        assert!(!a.valid());
    }
}
