//! 02号工位：四叉树屏幕空间误差（SSE）LOD 调度、轨迹前瞻预加载、LRU 内存缓存与祖先低精度回退。
//!
//! 严格与 01号工位（轨迹/相机）与 03号工位（光照）解耦：
//! - 只通过只读的 `FlightLookahead` 结构接收位置、速度与未来航点；
//! - 绝不直接依赖或修改 `experience/engine/src/replay/`。

use std::collections::{HashMap, HashSet};
use std::time::Instant;

use crate::geo::{ElevationDatum, FloatingOrigin, GeoCoord, TileId};
use crate::mesher::{
    build_gpu_vertices_with_skirts, MartiniTree, TerrainVertex,
};
use crate::pmtiles::{DemTileData, TileSource};

/// 供 01号工位传入的只读飞行状态与前瞻航点（用于 3104 长距离路线预加载）
#[derive(Clone, Debug)]
pub struct FlightLookahead {
    /// UTC 毫秒时间戳
    pub utc_ms: i64,
    /// 当前 WGS84 位置（显式区分椭球高/海拔/AGL）
    pub current: GeoCoord,
    /// 当前速度向量（米/秒，局部东/上/南）
    pub velocity_mps: [f64; 3],
    /// 未来沿航线的若干 WGS84 预测/实测航点（用于提前预加载瓦片）
    pub future_waypoints: Vec<GeoCoord>,
}

/// 地面高程查询结果（显式区分海拔高程基准与离地高度）
#[derive(Clone, Copy, Debug)]
pub struct GroundSample {
    pub asl_m: f64,
    pub datum: ElevationDatum,
    pub source_tile: TileId,
}

/// 流式地形配置
#[derive(Clone, Copy, Debug)]
pub struct StreamConfig {
    pub min_zoom: u8,
    pub max_zoom: u8,
    /// 缓存上限（字节），默认 16 MB，适配低配设备
    pub max_cache_bytes: usize,
    /// 每帧最多新加载瓦片数（防止单帧卡顿）
    pub max_loads_per_frame: usize,
    /// SSE 细分阈值（像素），配合滞回死区防止闪烁
    pub split_sse_px: f64,
    pub merge_sse_px: f64,
    pub viewport_height_px: f64,
    pub fov_y_deg: f64,
}

impl Default for StreamConfig {
    fn default() -> Self {
        Self {
            min_zoom: 8,
            max_zoom: 10,
            max_cache_bytes: 16 * 1024 * 1024,
            max_loads_per_frame: 2,
            split_sse_px: 14.0,
            merge_sse_px: 10.5,
            viewport_height_px: 720.0,
            fov_y_deg: 62.0,
        }
    }
}

/// 单帧渲染可见瓦片网格
pub struct RenderTile {
    pub id: TileId,
    pub requested_id: TileId,
    pub is_fallback: bool,
    pub rtin_error_m: f32,
    pub vertices: Vec<TerrainVertex>,
    pub surface_triangles: usize,
    pub skirt_triangles: usize,
}

/// 单帧流式调度统计
#[derive(Clone, Debug, Default)]
pub struct FrameStreamStats {
    pub active_tiles: usize,
    pub fallback_tiles: usize,
    pub total_triangles: usize,
    pub skirt_triangles: usize,
    pub cache_tiles: usize,
    pub cache_bytes: usize,
    pub loads_this_frame: usize,
    pub evictions_this_frame: usize,
    pub prefetch_queued: usize,
    pub load_ms: f64,
    pub reanchored: bool,
    pub min_zoom_rendered: u8,
    pub max_zoom_rendered: u8,
}

struct CachedTile {
    dem: DemTileData,
    tree: MartiniTree,
    mem_bytes: usize,
    last_used_frame: u64,
}

/// 全球四叉树流式地形管理器
pub struct TerrainStreamer {
    pub config: StreamConfig,
    pub origin: FloatingOrigin,
    cache: HashMap<TileId, CachedTile>,
    cache_bytes: usize,
    frame_index: u64,
    /// 滞回状态表：记录上一帧哪些瓦片处于细分状态，防止 LOD 抖动/闪烁
    split_state: HashSet<TileId>,
    pub total_hits: u64,
    pub total_misses: u64,
    pub total_evictions: u64,
    pub total_fallbacks: u64,
}

impl TerrainStreamer {
    pub fn new(start_lat: f64, start_lon: f64, config: StreamConfig) -> Self {
        Self {
            config,
            origin: FloatingOrigin::new(start_lat, start_lon, 0.0, 2000.0),
            cache: HashMap::new(),
            cache_bytes: 0,
            frame_index: 0,
            split_state: HashSet::new(),
            total_hits: 0,
            total_misses: 0,
            total_evictions: 0,
            total_fallbacks: 0,
        }
    }

    /// 按当前相机/飞行高度与未来航线更新四叉树 LOD、执行按需加载、预加载、LRU 回收与祖先回退
    pub fn update<S: TileSource>(
        &mut self,
        source: &S,
        lookahead: &FlightLookahead,
        camera_agl_m: f64,
        root_tiles: &[TileId],
    ) -> Result<(Vec<RenderTile>, FrameStreamStats), String> {
        self.frame_index += 1;
        let t0 = Instant::now();
        let reanchored = self
            .origin
            .maybe_reanchor(lookahead.current.lat_deg, lookahead.current.lon_deg);

        // 1. 基于屏幕空间误差（SSE）与滞回死区，递归选出当前帧理想四叉树叶子集合
        let mut desired: Vec<TileId> = Vec::new();
        for &root in root_tiles {
            self.select_quadtree(
                source,
                root,
                lookahead.current.lat_deg,
                lookahead.current.lon_deg,
                camera_agl_m.max(20.0),
                &mut desired,
            );
        }

        // 2. 沿未来飞行路线计算前瞻预加载瓦片队列
        let prefetch_list = self.compute_prefetch_tiles(source, lookahead, camera_agl_m);
        let desired_set: HashSet<TileId> = desired.iter().copied().collect();
        let prefetch_set: HashSet<TileId> = prefetch_list.iter().copied().collect();

        // 3. 受每帧加载预算约束：优先加载可见缺失瓦片，其次加载预加载队列
        let mut loads = 0usize;
        for &tid in &desired {
            if self.cache.contains_key(&tid) {
                self.total_hits += 1;
                if let Some(e) = self.cache.get_mut(&tid) {
                    e.last_used_frame = self.frame_index;
                }
            } else {
                self.total_misses += 1;
                if loads < self.config.max_loads_per_frame && self.load_into_cache(source, tid)? {
                    loads += 1;
                }
            }
        }
        // 确保根层级兜底瓦片优先驻留，彻底杜绝加载空洞
        for &root in root_tiles {
            if !self.cache.contains_key(&root) && loads < self.config.max_loads_per_frame {
                if self.load_into_cache(source, root)? {
                    loads += 1;
                }
            }
        }
        for &pid in &prefetch_list {
            if loads >= self.config.max_loads_per_frame {
                break;
            }
            if !self.cache.contains_key(&pid) && self.load_into_cache(source, pid)? {
                loads += 1;
            }
        }

        // 4. LRU 内存回收（保护当前可见瓦片与根瓦片，淘汰最久未使用的远端瓦片）
        let evictions = self.evict_lru(&desired_set, &prefetch_set, root_tiles);

        // 5. 生成渲染瓦片列表：缺失高精瓦片时自动回退到已驻留的祖先瓦片，绝不留空洞
        let mut render_tiles = Vec::new();
        let mut emitted_ids = HashSet::new();
        let mut fallback_count = 0usize;
        let mut total_tris = 0usize;
        let mut total_skirts = 0usize;
        let mut min_z = u8::MAX;
        let mut max_z = 0u8;

        for &req_id in &desired {
            let (actual_id, is_fb) = if self.cache.contains_key(&req_id) {
                (req_id, false)
            } else if let Some(anc) = self.find_resident_ancestor(req_id) {
                fallback_count += 1;
                self.total_fallbacks += 1;
                (anc, true)
            } else {
                continue;
            };
            if !emitted_ids.insert(actual_id) {
                continue;
            }
            if let Some(entry) = self.cache.get_mut(&actual_id) {
                entry.last_used_frame = self.frame_index;
                // 按高度动态调整 Martini RTIN 误差阈值（低空精细、高空轻量）
                let rtin_err_m = adaptive_rtin_error_m(camera_agl_m, actual_id.z);
                let tin = entry.tree.generate(rtin_err_m, None);
                let lod_color = lod_debug_color(actual_id.z, is_fb);
                let skirt_depth = (rtin_err_m * 5.0).max(36.0);
                let (vertices, skirt_tris) = build_gpu_vertices_with_skirts(
                    &entry.dem,
                    &tin,
                    &self.origin,
                    lod_color,
                    skirt_depth,
                );
                total_tris += tin.surface_triangles + skirt_tris;
                total_skirts += skirt_tris;
                min_z = min_z.min(actual_id.z);
                max_z = max_z.max(actual_id.z);
                render_tiles.push(RenderTile {
                    id: actual_id,
                    requested_id: req_id,
                    is_fallback: is_fb,
                    rtin_error_m: rtin_err_m,
                    vertices,
                    surface_triangles: tin.surface_triangles,
                    skirt_triangles: skirt_tris,
                });
            }
        }

        let stats = FrameStreamStats {
            active_tiles: render_tiles.len(),
            fallback_tiles: fallback_count,
            total_triangles: total_tris,
            skirt_triangles: total_skirts,
            cache_tiles: self.cache.len(),
            cache_bytes: self.cache_bytes,
            loads_this_frame: loads,
            evictions_this_frame: evictions,
            prefetch_queued: prefetch_list.len(),
            load_ms: t0.elapsed().as_secs_f64() * 1000.0,
            reanchored,
            min_zoom_rendered: if min_z == u8::MAX { 0 } else { min_z },
            max_zoom_rendered: max_z,
        };
        Ok((render_tiles, stats))
    }

    /// 供 01号工位查询当前地理坐标处的实测海拔高程（显式标注高程基准，缺瓦片返回 None）
    pub fn sample_ground_asl(&self, lat_deg: f64, lon_deg: f64) -> Option<GroundSample> {
        for z in (self.config.min_zoom..=self.config.max_zoom).rev() {
            let tid = TileId::from_lat_lon(lat_deg, lon_deg, z);
            if let Some(entry) = self.cache.get(&tid) {
                let b = tid.bounds_geo();
                let u = ((lon_deg - b.west_lon) / (b.east_lon - b.west_lon)) as f32;
                let v = ((lat_deg - b.north_lat) / (b.south_lat - b.north_lat)) as f32;
                let asl_m = entry.dem.sample_bilinear(u, v) as f64;
                return Some(GroundSample {
                    asl_m,
                    datum: entry.dem.datum,
                    source_tile: tid,
                });
            }
        }
        None
    }

    fn select_quadtree<S: TileSource>(
        &mut self,
        source: &S,
        tile: TileId,
        cam_lat: f64,
        cam_lon: f64,
        cam_agl_m: f64,
        out: &mut Vec<TileId>,
    ) {
        if tile.z >= self.config.max_zoom {
            out.push(tile);
            return;
        }
        let b = tile.bounds_geo();
        let near_lat = cam_lat.clamp(b.south_lat, b.north_lat);
        let near_lon = cam_lon.clamp(b.west_lon, b.east_lon);
        let d_local = self.origin.geo_to_local_f64(near_lat, near_lon, 0.0)
            - self.origin.geo_to_local_f64(cam_lat, cam_lon, 0.0);
        let horiz = d_local.x.hypot(d_local.z);
        let dist = (horiz * horiz + cam_agl_m * cam_agl_m).sqrt().max(50.0);

        // 几何误差随缩放层级指数下降（z8 ≈ 140m, z9 ≈ 70m, z10 ≈ 35m）
        let tile_extent = tile.approx_extent_m();
        let geom_err_m = tile_extent / 320.0;
        let k = self.config.viewport_height_px
            / (2.0 * (self.config.fov_y_deg.to_radians() * 0.5).tan());
        let sse_px = (geom_err_m / dist) * k;

        let was_split = self.split_state.contains(&tile);
        let should_split = if was_split {
            sse_px > self.config.merge_sse_px
        } else {
            sse_px > self.config.split_sse_px
        };

        if should_split {
            let children = tile.children();
            let all_children_exist = children.iter().all(|&c| source.has_tile(c));
            if all_children_exist {
                self.split_state.insert(tile);
                for c in children {
                    self.select_quadtree(source, c, cam_lat, cam_lon, cam_agl_m, out);
                }
                return;
            }
        }
        self.split_state.remove(&tile);
        out.push(tile);
    }

    fn compute_prefetch_tiles<S: TileSource>(
        &self,
        source: &S,
        lookahead: &FlightLookahead,
        cam_agl_m: f64,
    ) -> Vec<TileId> {
        let target_z = if cam_agl_m < 800.0 {
            self.config.max_zoom
        } else if cam_agl_m < 3500.0 {
            self.config.max_zoom.saturating_sub(1).max(self.config.min_zoom)
        } else {
            self.config.min_zoom
        };
        let mut out = Vec::new();
        let mut seen = HashSet::new();
        for wp in &lookahead.future_waypoints {
            let tid = TileId::from_lat_lon(wp.lat_deg, wp.lon_deg, target_z);
            if source.has_tile(tid) && seen.insert(tid) {
                out.push(tid);
            }
        }
        out
    }

    fn load_into_cache<S: TileSource>(&mut self, source: &S, tid: TileId) -> Result<bool, String> {
        let Some(dem) = source.fetch_tile(tid)? else {
            return Ok(false);
        };
        let tree = MartiniTree::new(dem.side, dem.heights_m.clone());
        let mem_bytes = dem.heights_m.len() * 4 + tree.errors.len() * 4 + dem.compressed_bytes;
        self.cache_bytes += mem_bytes;
        self.cache.insert(
            tid,
            CachedTile {
                dem,
                tree,
                mem_bytes,
                last_used_frame: self.frame_index,
            },
        );
        Ok(true)
    }

    fn evict_lru(
        &mut self,
        protected_active: &HashSet<TileId>,
        protected_prefetch: &HashSet<TileId>,
        roots: &[TileId],
    ) -> usize {
        let mut evicted = 0usize;
        while self.cache_bytes > self.config.max_cache_bytes {
            let victim = self
                .cache
                .iter()
                .filter(|(id, _)| {
                    !protected_active.contains(id)
                        && !protected_prefetch.contains(id)
                        && !roots.contains(id)
                })
                .min_by_key(|(_, v)| v.last_used_frame)
                .map(|(&id, _)| id);
            let Some(vid) = victim else {
                break;
            };
            if let Some(removed) = self.cache.remove(&vid) {
                self.cache_bytes = self.cache_bytes.saturating_sub(removed.mem_bytes);
                self.total_evictions += 1;
                evicted += 1;
            }
        }
        evicted
    }

    fn find_resident_ancestor(&self, mut id: TileId) -> Option<TileId> {
        while let Some(p) = id.parent() {
            if self.cache.contains_key(&p) {
                return Some(p);
            }
            id = p;
        }
        None
    }
}

fn adaptive_rtin_error_m(agl_m: f64, zoom: u8) -> f32 {
    let base = if agl_m < 350.0 {
        0.8
    } else if agl_m < 1800.0 {
        2.0
    } else {
        4.5
    };
    let z_factor = if zoom >= 10 { 1.0 } else if zoom == 9 { 1.4 } else { 2.0 };
    (base * z_factor) as f32
}

fn lod_debug_color(zoom: u8, is_fallback: bool) -> [f32; 3] {
    if is_fallback {
        return [0.95, 0.35, 0.20]; // 回退祖先高亮橙红
    }
    match zoom {
        10.. => [0.22, 0.78, 0.42], // z10 精细绿
        9 => [0.26, 0.62, 0.88],    // z9 中精蓝
        _ => [0.88, 0.74, 0.24],    // z8 远距黄
    }
}
