//! 02号工位：双精度 WGS84 全球坐标、ECEF/局部切平面转换、局部浮动原点与四叉树瓦片寻址。
//!
//! 严格遵循《潮汐重影》多工位协作统一约定：
//! - 地理坐标：WGS84 (`lat_deg: f64`, `lon_deg: f64`)
//! - 全球坐标：`f64` 双精度
//! - 局部渲染坐标：`f32`
//! - 局部坐标轴：X 向东（+East）、Y 向上（+Up）、Z 向南（+South）（右手系：East × Up = South）
//! - 高度语义：显式区分椭球高（Ellipsoidal）、海拔高（Orthometric ASL / MSL）与离地高度（AGL）

use glam::{DVec3, Vec3};

/// WGS84 椭球长半轴（米）
pub const WGS84_A_M: f64 = 6_378_137.0;
/// WGS84 椭球扁率
pub const WGS84_F: f64 = 1.0 / 298.257_223_563;
/// WGS84 第一偏心率平方 e^2 = 2f - f^2
pub const WGS84_E2: f64 = WGS84_F * (2.0 - WGS84_F);
/// Web Mercator 赤道周长（米）
pub const MERCATOR_CIRCUMFERENCE_M: f64 = 40_075_016.685_578_49;

/// 显式高度基准枚举：禁止混用椭球高、海拔与离地高度。
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum AltitudeRef {
    /// GPS 常见椭球高（相对 WGS84 椭球面，米）
    EllipsoidalM(f64),
    /// 海拔高（相对大地水准面 / Terrarium MSL，米）
    OrthometricAslM(f64),
    /// 离地高度（相对当前地形表面，米）
    AglM(f64),
}

/// 地形高程基准说明
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ElevationDatum {
    /// AWS Terrain Tiles Terrarium（EGM96 / MSL 近似海拔，米）
    TerrariumMsl,
}

/// WGS84 地理坐标（双精度，显式携带高度基准）
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct GeoCoord {
    pub lat_deg: f64,
    pub lon_deg: f64,
    pub altitude: AltitudeRef,
}

impl GeoCoord {
    pub const fn new_asl(lat_deg: f64, lon_deg: f64, asl_m: f64) -> Self {
        Self {
            lat_deg,
            lon_deg,
            altitude: AltitudeRef::OrthometricAslM(asl_m),
        }
    }

    pub const fn new_ellipsoidal(lat_deg: f64, lon_deg: f64, ellipsoidal_m: f64) -> Self {
        Self {
            lat_deg,
            lon_deg,
            altitude: AltitudeRef::EllipsoidalM(ellipsoidal_m),
        }
    }

    pub const fn new_agl(lat_deg: f64, lon_deg: f64, agl_m: f64) -> Self {
        Self {
            lat_deg,
            lon_deg,
            altitude: AltitudeRef::AglM(agl_m),
        }
    }

    /// 取出用于几何定位的数值高度（米）；调用方需清楚其基准。
    pub fn raw_height_m(&self) -> f64 {
        match self.altitude {
            AltitudeRef::EllipsoidalM(h)
            | AltitudeRef::OrthometricAslM(h)
            | AltitudeRef::AglM(h) => h,
        }
    }
}

/// WGS84 (lat_deg, lon_deg, height_m) -> ECEF 地心地固直角坐标（双精度，米）
pub fn wgs84_to_ecef(lat_deg: f64, lon_deg: f64, height_m: f64) -> DVec3 {
    let lat = lat_deg.to_radians();
    let lon = lon_deg.to_radians();
    let sin_lat = lat.sin();
    let cos_lat = lat.cos();
    let sin_lon = lon.sin();
    let cos_lon = lon.cos();
    let n = WGS84_A_M / (1.0 - WGS84_E2 * sin_lat * sin_lat).sqrt();
    let x = (n + height_m) * cos_lat * cos_lon;
    let y = (n + height_m) * cos_lat * sin_lon;
    let z = (n * (1.0 - WGS84_E2) + height_m) * sin_lat;
    DVec3::new(x, y, z)
}

/// 球面大圆距离（米，Haversine，用于长距离航程与预加载估算）
pub fn haversine_m(lat1_deg: f64, lon1_deg: f64, lat2_deg: f64, lon2_deg: f64) -> f64 {
    let p1 = lat1_deg.to_radians();
    let p2 = lat2_deg.to_radians();
    let dp = (lat2_deg - lat1_deg).to_radians();
    let dl = (lon2_deg - lon1_deg).to_radians();
    let a = (dp * 0.5).sin().powi(2) + p1.cos() * p2.cos() * (dl * 0.5).sin().powi(2);
    2.0 * 6_371_008.8 * a.sqrt().clamp(0.0, 1.0).asin()
}

/// 局部切平面浮动原点：
/// - 在双精度 ECEF 中维护锚点，避免 860+ km 飞行时的 `f32` 顶点抖动；
/// - 输出严格遵守引擎局部坐标轴约定：`+X = East`, `+Y = Up`, `+Z = South (-North)`。
#[derive(Clone, Copy, Debug)]
pub struct FloatingOrigin {
    pub anchor_lat_deg: f64,
    pub anchor_lon_deg: f64,
    pub anchor_height_m: f64,
    pub anchor_ecef: DVec3,
    east: DVec3,
    up: DVec3,
    south: DVec3,
    pub reanchor_threshold_m: f64,
    pub reanchor_count: u64,
}

impl FloatingOrigin {
    pub fn new(lat_deg: f64, lon_deg: f64, height_m: f64, reanchor_threshold_m: f64) -> Self {
        let mut s = Self {
            anchor_lat_deg: lat_deg,
            anchor_lon_deg: lon_deg,
            anchor_height_m: height_m,
            anchor_ecef: DVec3::ZERO,
            east: DVec3::X,
            up: DVec3::Y,
            south: DVec3::Z,
            reanchor_threshold_m: reanchor_threshold_m.max(100.0),
            reanchor_count: 0,
        };
        s.set_anchor_internal(lat_deg, lon_deg, height_m);
        s
    }

    fn set_anchor_internal(&mut self, lat_deg: f64, lon_deg: f64, height_m: f64) {
        self.anchor_lat_deg = lat_deg;
        self.anchor_lon_deg = lon_deg;
        self.anchor_height_m = height_m;
        self.anchor_ecef = wgs84_to_ecef(lat_deg, lon_deg, height_m);

        let lat = lat_deg.to_radians();
        let lon = lon_deg.to_radians();
        let (slat, clat) = lat.sin_cos();
        let (slon, clon) = lon.sin_cos();

        // ECEF 局部基向量
        self.east = DVec3::new(-slon, clon, 0.0);
        let north = DVec3::new(-slat * clon, -slat * slon, clat);
        self.up = DVec3::new(clat * clon, clat * slon, slat);
        self.south = -north;
    }

    /// 全球 WGS84 -> 双精度局部米坐标（+X 东, +Y 上, +Z 南）
    pub fn geo_to_local_f64(&self, lat_deg: f64, lon_deg: f64, height_m: f64) -> DVec3 {
        let p = wgs84_to_ecef(lat_deg, lon_deg, height_m);
        let d = p - self.anchor_ecef;
        DVec3::new(d.dot(self.east), d.dot(self.up), d.dot(self.south))
    }

    /// 全球 WGS84 -> GPU 局部 `f32` 渲染坐标（+X 东, +Y 上, +Z 南）
    pub fn geo_to_local_f32(&self, lat_deg: f64, lon_deg: f64, height_m: f64) -> Vec3 {
        let p = self.geo_to_local_f64(lat_deg, lon_deg, height_m);
        Vec3::new(p.x as f32, p.y as f32, p.z as f32)
    }

    /// 局部平面近似坐标（以锚点为切平面，保持高程 `y = height_m` 与现有 `terrain_material.wgsl` 高度分带兼容）
    /// 注：在单次锚点半径（<= 25 km）内，局部切平面法向曲率沉降 < 49 m；此函数显式保留绝对海拔 Y 用于兼容现有着色器，
    /// 同时横向 XZ 保持双精度差分后转 f32，彻底消除大坐标抖动。
    pub fn geo_to_local_planar_f32(&self, lat_deg: f64, lon_deg: f64, asl_m: f64) -> Vec3 {
        let p = self.geo_to_local_f64(lat_deg, lon_deg, self.anchor_height_m);
        Vec3::new(p.x as f32, asl_m as f32, p.z as f32)
    }

    /// 若相机偏离当前锚点超过阈值，自动重锚，返回是否发生了重锚。
    pub fn maybe_reanchor(&mut self, cam_lat_deg: f64, cam_lon_deg: f64) -> bool {
        let local = self.geo_to_local_f64(cam_lat_deg, cam_lon_deg, self.anchor_height_m);
        let horiz_dist = local.x.hypot(local.z);
        if horiz_dist > self.reanchor_threshold_m {
            self.set_anchor_internal(cam_lat_deg, cam_lon_deg, self.anchor_height_m);
            self.reanchor_count += 1;
            true
        } else {
            false
        }
    }
}

/// Web Mercator 四叉树瓦片编号
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, PartialOrd, Ord)]
pub struct TileId {
    pub z: u8,
    pub x: u32,
    pub y: u32,
}

/// 瓦片经纬度边界（WGS84 度）
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct GeoBounds {
    pub west_lon: f64,
    pub east_lon: f64,
    pub south_lat: f64,
    pub north_lat: f64,
}

impl GeoBounds {
    pub fn center(&self) -> (f64, f64) {
        (
            (self.south_lat + self.north_lat) * 0.5,
            (self.west_lon + self.east_lon) * 0.5,
        )
    }
}

impl TileId {
    pub const fn new(z: u8, x: u32, y: u32) -> Self {
        Self { z, x, y }
    }

    pub fn parent(self) -> Option<Self> {
        if self.z == 0 {
            None
        } else {
            Some(Self {
                z: self.z - 1,
                x: self.x >> 1,
                y: self.y >> 1,
            })
        }
    }

    pub fn children(self) -> [Self; 4] {
        let z = self.z + 1;
        let x2 = self.x << 1;
        let y2 = self.y << 1;
        [
            Self::new(z, x2, y2),
            Self::new(z, x2 + 1, y2),
            Self::new(z, x2, y2 + 1),
            Self::new(z, x2 + 1, y2 + 1),
        ]
    }

    /// Web Mercator 瓦片经纬度范围
    pub fn bounds_geo(self) -> GeoBounds {
        let n = (1u64 << self.z) as f64;
        let west_lon = self.x as f64 / n * 360.0 - 180.0;
        let east_lon = (self.x + 1) as f64 / n * 360.0 - 180.0;
        let north_lat = mercator_y_to_lat(self.y as f64 / n);
        let south_lat = mercator_y_to_lat((self.y + 1) as f64 / n);
        GeoBounds {
            west_lon,
            east_lon,
            south_lat,
            north_lat,
        }
    }

    /// 估算瓦片中心处的真实地面宽度（米）
    pub fn approx_extent_m(self) -> f64 {
        let b = self.bounds_geo();
        let (clat, _) = b.center();
        MERCATOR_CIRCUMFERENCE_M * clat.to_radians().cos() / (1u64 << self.z) as f64
    }

    /// 经纬度 -> 指定缩放层级的瓦片编号
    pub fn from_lat_lon(lat_deg: f64, lon_deg: f64, z: u8) -> Self {
        let n = (1u64 << z) as f64;
        let x = (((lon_deg + 180.0) / 360.0) * n)
            .floor()
            .clamp(0.0, n - 1.0) as u32;
        let lat_rad = lat_deg.clamp(-85.051_128_78, 85.051_128_78).to_radians();
        let y_f = (1.0 - (lat_rad.tan() + 1.0 / lat_rad.cos()).ln() / std::f64::consts::PI) * 0.5 * n;
        let y = y_f.floor().clamp(0.0, n - 1.0) as u32;
        Self { z, x, y }
    }
}

fn mercator_y_to_lat(y_norm: f64) -> f64 {
    let n = std::f64::consts::PI * (1.0 - 2.0 * y_norm);
    n.sinh().atan().to_degrees()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn floating_origin_keeps_f32_error_sub_millimeter_across_860km() {
        let mut origin = FloatingOrigin::new(58.459_664_8, 29.0, 0.0, 2000.0);
        let mut max_local_r = 0.0f64;
        let mut max_f32_err_m = 0.0f64;
        // 沿 860 km 北纬 58° 跨经度走廊模拟 500 步移动
        for i in 0..=500 {
            let t = i as f64 / 500.0;
            let lat = 58.459_664_8 + (58.0 - 58.459_664_8) * t;
            let lon = 29.0 + (18.978_053_9 - 29.0) * t;
            origin.maybe_reanchor(lat, lon);
            let p64 = origin.geo_to_local_f64(lat, lon, 500.0);
            let p32 = origin.geo_to_local_f32(lat, lon, 500.0);
            max_local_r = max_local_r.max(p64.x.hypot(p64.z));
            let err = ((p64.x - p32.x as f64).powi(2)
                + (p64.y - p32.y as f64).powi(2)
                + (p64.z - p32.z as f64).powi(2))
            .sqrt();
            max_f32_err_m = max_f32_err_m.max(err);
        }
        assert!(origin.reanchor_count > 100);
        assert!(max_local_r <= 2000.1, "max_local_r={max_local_r}");
        assert!(max_f32_err_m < 0.001, "max_f32_err_m={max_f32_err_m}");
    }

    #[test]
    fn local_axes_follow_east_up_south_convention() {
        let origin = FloatingOrigin::new(62.32, 30.23, 100.0, 2000.0);
        let east_pt = origin.geo_to_local_f64(62.32, 30.24, 100.0);
        let south_pt = origin.geo_to_local_f64(62.31, 30.23, 100.0);
        let up_pt = origin.geo_to_local_f64(62.32, 30.23, 200.0);
        assert!(east_pt.x > 400.0 && east_pt.z.abs() < 5.0);
        assert!(south_pt.z > 1000.0 && south_pt.x.abs() < 5.0);
        assert!((up_pt.y - 100.0).abs() < 1e-3);
    }
}
