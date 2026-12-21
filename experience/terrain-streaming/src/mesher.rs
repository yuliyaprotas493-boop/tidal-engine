//! 02号工位：地形简化算法（Martini RTIN + 边缘裙边防裂缝 + Delatin 风格误差驱动简化 + 规则网格基线）
//! 与真实地形误差评测（RMSE、p95、max error、三角面、内存字节与构网耗时）。

use std::collections::HashMap;
use std::time::Instant;

use bytemuck::{Pod, Zeroable};
use glam::Vec3;

use crate::geo::FloatingOrigin;
use crate::pmtiles::DemTileData;

/// 与 `tidal-engine` `terrain_material.wgsl` 完全一致的顶点布局（36 字节）
#[repr(C)]
#[derive(Clone, Copy, Debug, Pod, Zeroable)]
pub struct TerrainVertex {
    pub position: [f32; 3],
    pub normal: [f32; 3],
    pub color: [f32; 3],
}

/// 边界步长约束（用于相邻瓦片边缘对齐）
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct BoundarySteps {
    pub north: u16,
    pub east: u16,
    pub south: u16,
    pub west: u16,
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

/// 生成的 TIN 网格（保留源格点索引用于误差精确评测与裙边生成）
#[derive(Clone, Debug)]
pub struct TinMesh {
    pub grid_xy: Vec<[u16; 2]>,
    pub indices: Vec<u32>,
    pub surface_triangles: usize,
    pub skirt_triangles: usize,
}

/// 地形简化算法实测误差与开销报告
#[derive(Clone, Debug)]
pub struct MeshBenchResult {
    pub algorithm: String,
    pub param_label: String,
    pub vertices: usize,
    pub triangles: usize,
    pub skirt_triangles: usize,
    pub gpu_bytes: usize,
    pub build_ms: f64,
    pub rmse_m: f32,
    pub p95_abs_m: f32,
    pub max_abs_m: f32,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
struct Pt {
    x: u16,
    y: u16,
}

impl Pt {
    const fn new(x: u16, y: u16) -> Self {
        Self { x, y }
    }
    fn mid(self, other: Self) -> Self {
        Self::new(
            ((self.x as u32 + other.x as u32) / 2) as u16,
            ((self.y as u32 + other.y as u32) / 2) as u16,
        )
    }
    fn key(self, side: u32) -> u32 {
        self.y as u32 * side + self.x as u32
    }
}

/// Martini RTIN 预计算误差树
pub struct MartiniTree {
    pub side: u32,
    pub heights: Vec<f32>,
    pub errors: Vec<f32>,
}

impl MartiniTree {
    pub fn new(side: u32, heights: Vec<f32>) -> Self {
        let seg = side - 1;
        assert!(seg.is_power_of_two(), "Martini requires 2^n + 1 grid");
        let tri_count = (2 * seg * seg - 2) as usize;
        let parent_count = (tri_count as u32 - seg * seg) as usize;
        let mut errors = vec![0.0f32; (side * side) as usize];

        let h = |p: Pt| heights[p.y as usize * side as usize + p.x as usize];

        for idx in (0..tri_count).rev() {
            let (a, b, c) = tri_from_id(idx as u32 + 2, seg as u16);
            let m = a.mid(b);
            let own = (h(m) - 0.5 * (h(a) + h(b))).abs();
            let mi = m.key(side) as usize;
            let mut err = errors[mi].max(own);
            if idx < parent_count {
                let lm = c.mid(a).key(side) as usize;
                let rm = b.mid(c).key(side) as usize;
                err = err.max(errors[lm]).max(errors[rm]);
            }
            errors[mi] = err;
        }
        Self {
            side,
            heights,
            errors,
        }
    }

    pub fn generate(&self, error_m: f32, steps: Option<BoundarySteps>) -> TinMesh {
        let last = (self.side - 1) as u16;
        let mut grid_xy = Vec::new();
        let mut indices = Vec::new();
        let mut vmap = HashMap::new();
        self.emit(
            Pt::new(0, 0),
            Pt::new(last, last),
            Pt::new(last, 0),
            error_m,
            steps,
            &mut grid_xy,
            &mut indices,
            &mut vmap,
        );
        self.emit(
            Pt::new(last, last),
            Pt::new(0, 0),
            Pt::new(0, last),
            error_m,
            steps,
            &mut grid_xy,
            &mut indices,
            &mut vmap,
        );
        let surface_triangles = indices.len() / 3;
        TinMesh {
            grid_xy,
            indices,
            surface_triangles,
            skirt_triangles: 0,
        }
    }

    #[allow(clippy::too_many_arguments)]
    fn emit(
        &self,
        a: Pt,
        b: Pt,
        c: Pt,
        thresh: f32,
        steps: Option<BoundarySteps>,
        grid_xy: &mut Vec<[u16; 2]>,
        indices: &mut Vec<u32>,
        vmap: &mut HashMap<u32, u32>,
    ) {
        let m = a.mid(b);
        let splittable = a.x.abs_diff(c.x) as u32 + a.y.abs_diff(c.y) as u32 > 1;
        let err = self.errors[m.key(self.side) as usize];
        let last = (self.side - 1) as u16;
        let b_refine = steps.is_some_and(|s| {
            [(a, b), (b, c), (c, a)].into_iter().any(|(p, q)| {
                edge_step(p, q, last, s)
                    .is_some_and(|st| p.x.abs_diff(q.x).max(p.y.abs_diff(q.y)) > st)
            })
        });
        let at_limit = steps.is_some_and(|s| {
            edge_step(a, b, last, s)
                .is_some_and(|st| a.x.abs_diff(b.x).max(a.y.abs_diff(b.y)) <= st)
        });
        if splittable && (b_refine || (err > thresh && !at_limit)) {
            self.emit(c, a, m, thresh, steps, grid_xy, indices, vmap);
            self.emit(b, c, m, thresh, steps, grid_xy, indices, vmap);
            return;
        }
        for p in [a, b, c] {
            let k = p.key(self.side);
            let idx = *vmap.entry(k).or_insert_with(|| {
                let id = grid_xy.len() as u32;
                grid_xy.push([p.x, p.y]);
                id
            });
            indices.push(idx);
        }
    }
}

/// 规则网格基线生成器（用于与 Martini / Delatin 对比）
pub fn generate_regular_grid(side: u32, stride: u16) -> TinMesh {
    let last = (side - 1) as u16;
    let steps = (last / stride) as usize;
    let mut grid_xy = Vec::with_capacity((steps + 1) * (steps + 1));
    for iy in 0..=steps {
        for ix in 0..=steps {
            grid_xy.push([
                (ix as u16 * stride).min(last),
                (iy as u16 * stride).min(last),
            ]);
        }
    }
    let row = (steps + 1) as u32;
    let mut indices = Vec::with_capacity(steps * steps * 6);
    for iy in 0..steps as u32 {
        for ix in 0..steps as u32 {
            let a = iy * row + ix;
            let b = a + 1;
            let c = a + row;
            let d = c + 1;
            indices.extend_from_slice(&[a, c, b, b, c, d]);
        }
    }
    let surface_triangles = indices.len() / 3;
    TinMesh {
        grid_xy,
        indices,
        surface_triangles,
        skirt_triangles: 0,
    }
}

/// Delatin 风格贪心最大误差插入式三角剖分（非正交自由顶点的简化对照实验）
/// 每次在当前最大垂直误差格点处剖分包含三角形（带局部最大误差优先队列语义），
/// 用真实芬兰高程对比其“同误差下面数更少 vs 构网耗时更高”的工程权衡。
pub fn generate_delatin_greedy(side: u32, heights: &[f32], max_error_m: f32, max_iters: usize) -> TinMesh {
    let last = (side - 1) as u16;
    let mut pts: Vec<[u16; 2]> = vec![[0, 0], [last, 0], [last, last], [0, last]];
    // 初始两个大三角形
    let mut tris: Vec<[u32; 3]> = vec![[0, 2, 1], [0, 3, 2]];
    let s = side as usize;
    let h = |x: u16, y: u16| heights[y as usize * s + x as usize] as f64;

    // 计算单个三角形内部最大误差点
    let tri_max_err = |t: [u32; 3], pts: &[[u16; 2]]| -> (f32, [u16; 2]) {
        let p0 = pts[t[0] as usize];
        let p1 = pts[t[1] as usize];
        let p2 = pts[t[2] as usize];
        let min_x = p0[0].min(p1[0]).min(p2[0]);
        let max_x = p0[0].max(p1[0]).max(p2[0]);
        let min_y = p0[1].min(p1[1]).min(p2[1]);
        let max_y = p0[1].max(p1[1]).max(p2[1]);
        let den = orient2d(p0, p1, p2);
        if den.abs() < 1e-9 {
            return (0.0, p0);
        }
        let h0 = h(p0[0], p0[1]);
        let h1 = h(p1[0], p1[1]);
        let h2 = h(p2[0], p2[1]);
        let mut best_e = 0.0f32;
        let mut best_p = p0;
        for y in min_y..=max_y {
            for x in min_x..=max_x {
                let p = [x, y];
                if p == p0 || p == p1 || p == p2 {
                    continue;
                }
                let w0 = orient2d(p, p1, p2) / den;
                let w1 = orient2d(p0, p, p2) / den;
                let w2 = 1.0 - w0 - w1;
                if w0 >= -1e-9 && w1 >= -1e-9 && w2 >= -1e-9 {
                    let interp = w0 * h0 + w1 * h1 + w2 * h2;
                    let e = (h(x, y) - interp).abs() as f32;
                    if e > best_e {
                        best_e = e;
                        best_p = p;
                    }
                }
            }
        }
        (best_e, best_p)
    };

    let mut tri_errs: Vec<(f32, [u16; 2])> = tris.iter().map(|&t| tri_max_err(t, &pts)).collect();

    for _ in 0..max_iters {
        let Some((best_ti, &(err, best_p))) = tri_errs
            .iter()
            .enumerate()
            .max_by(|a, b| a.1 .0.total_cmp(&b.1 .0))
        else {
            break;
        };
        if err <= max_error_m {
            break;
        }
        let t = tris[best_ti];
        let new_vi = pts.len() as u32;
        pts.push(best_p);

        // 若新点落在三角形某条边上，按边二分避免退化；否则一分为三
        let mut new_tris = Vec::with_capacity(3);
        for &(a, b) in &[(t[0], t[1]), (t[1], t[2]), (t[2], t[0])] {
            if orient2d(pts[a as usize], pts[b as usize], best_p).abs() > 1e-6 {
                new_tris.push([a, b, new_vi]);
            }
        }
        if new_tris.is_empty() {
            tri_errs[best_ti].0 = 0.0;
            continue;
        }
        tris[best_ti] = new_tris[0];
        tri_errs[best_ti] = tri_max_err(new_tris[0], &pts);
        for nt in new_tris.into_iter().skip(1) {
            let te = tri_max_err(nt, &pts);
            tris.push(nt);
            tri_errs.push(te);
        }
    }

    let mut indices = Vec::with_capacity(tris.len() * 3);
    for t in &tris {
        indices.extend_from_slice(t);
    }
    let surface_triangles = tris.len();
    TinMesh {
        grid_xy: pts,
        indices,
        surface_triangles,
        skirt_triangles: 0,
    }
}

/// 将 TIN 网格映射为基于局部浮动原点的 `wgpu` 顶点列表，并自动生成四边防裂缝裙边（Skirts）
pub fn build_gpu_vertices_with_skirts(
    tile: &DemTileData,
    tin: &TinMesh,
    origin: &FloatingOrigin,
    lod_color: [f32; 3],
    skirt_depth_m: f32,
) -> (Vec<TerrainVertex>, usize) {
    let b = tile.id.bounds_geo();
    let last = (tile.side - 1) as f64;
    let s = tile.side as usize;

    // 1. 计算每个 TIN 顶点的局部坐标（+X 东, +Y 海拔上, +Z 南）
    let mut positions = Vec::with_capacity(tin.grid_xy.len());
    for &[gx, gy] in &tin.grid_xy {
        let u = gx as f64 / last;
        let v = gy as f64 / last;
        let lon = b.west_lon + (b.east_lon - b.west_lon) * u;
        let lat = b.north_lat + (b.south_lat - b.north_lat) * v;
        let asl_m = tile.heights_m[gy as usize * s + gx as usize] as f64;
        positions.push(origin.geo_to_local_planar_f32(lat, lon, asl_m));
    }

    // 2. 面积加权平滑法线
    let mut normals = vec![Vec3::ZERO; positions.len()];
    for tri in tin.indices.chunks_exact(3) {
        let a = positions[tri[0] as usize];
        let b = positions[tri[1] as usize];
        let c = positions[tri[2] as usize];
        let n = (b - a).cross(c - a);
        for &i in tri {
            normals[i as usize] += n;
        }
    }
    for n in &mut normals {
        let mut v = n.normalize_or_zero();
        if v.y < 0.0 {
            v = -v;
        }
        if v.length_squared() < 1e-6 {
            v = Vec3::Y;
        }
        *n = v;
    }

    // 3. 展开表面三角形
    let mut out = Vec::with_capacity(tin.indices.len() + 256);
    for tri in tin.indices.chunks_exact(3) {
        for &i in tri {
            let p = positions[i as usize];
            let n = normals[i as usize];
            out.push(TerrainVertex {
                position: p.to_array(),
                normal: n.to_array(),
                color: lod_color,
            });
        }
    }

    // 4. 生成四条边界的向下几何裙边（彻底遮蔽跨 LOD 的 T-junction 裂缝）
    let mut skirt_tris = 0usize;
    let last_u16 = (tile.side - 1) as u16;
    if skirt_depth_m > 0.0 {
        // 收集四边有序顶点索引
        let mut north: Vec<(u16, usize)> = Vec::new();
        let mut south: Vec<(u16, usize)> = Vec::new();
        let mut west: Vec<(u16, usize)> = Vec::new();
        let mut east: Vec<(u16, usize)> = Vec::new();
        for (vi, &[gx, gy]) in tin.grid_xy.iter().enumerate() {
            if gy == 0 {
                north.push((gx, vi));
            }
            if gy == last_u16 {
                south.push((gx, vi));
            }
            if gx == 0 {
                west.push((gy, vi));
            }
            if gx == last_u16 {
                east.push((gy, vi));
            }
        }
        north.sort_by_key(|e| e.0);
        south.sort_by_key(|e| e.0);
        west.sort_by_key(|e| e.0);
        east.sort_by_key(|e| e.0);

        let mut emit_skirt = |edge: &[(u16, usize)]| {
            for w in edge.windows(2) {
                let i0 = w[0].1;
                let i1 = w[1].1;
                let p0 = positions[i0];
                let p1 = positions[i1];
                let q0 = Vec3::new(p0.x, p0.y - skirt_depth_m, p0.z);
                let q1 = Vec3::new(p1.x, p1.y - skirt_depth_m, p1.z);
                let n0 = normals[i0].to_array();
                let n1 = normals[i1].to_array();
                out.push(TerrainVertex { position: p0.to_array(), normal: n0, color: lod_color });
                out.push(TerrainVertex { position: q0.to_array(), normal: n0, color: lod_color });
                out.push(TerrainVertex { position: p1.to_array(), normal: n1, color: lod_color });
                out.push(TerrainVertex { position: p1.to_array(), normal: n1, color: lod_color });
                out.push(TerrainVertex { position: q0.to_array(), normal: n0, color: lod_color });
                out.push(TerrainVertex { position: q1.to_array(), normal: n1, color: lod_color });
                skirt_tris += 2;
            }
        };
        emit_skirt(&north);
        emit_skirt(&south);
        emit_skirt(&west);
        emit_skirt(&east);
    }

    (out, skirt_tris)
}

/// 实测 TIN 对全网格所有原始高程点的垂直插值误差（RMSE / p95 / max）
pub fn measure_tin_error(side: u32, heights: &[f32], tin: &TinMesh) -> (f32, f32, f32) {
    let s = side as usize;
    let mut errs = vec![None::<f32>; s * s];
    for tri in tin.indices.chunks_exact(3) {
        let p0 = tin.grid_xy[tri[0] as usize];
        let p1 = tin.grid_xy[tri[1] as usize];
        let p2 = tin.grid_xy[tri[2] as usize];
        let min_x = p0[0].min(p1[0]).min(p2[0]) as usize;
        let max_x = p0[0].max(p1[0]).max(p2[0]) as usize;
        let min_y = p0[1].min(p1[1]).min(p2[1]) as usize;
        let max_y = p0[1].max(p1[1]).max(p2[1]) as usize;
        let den = orient2d(p0, p1, p2);
        if den.abs() < 1e-12 {
            continue;
        }
        let h0 = heights[p0[1] as usize * s + p0[0] as usize] as f64;
        let h1 = heights[p1[1] as usize * s + p1[0] as usize] as f64;
        let h2 = heights[p2[1] as usize * s + p2[0] as usize] as f64;
        for y in min_y..=max_y {
            for x in min_x..=max_x {
                let p = [x as u16, y as u16];
                let w0 = orient2d(p, p1, p2) / den;
                let w1 = orient2d(p0, p, p2) / den;
                let w2 = 1.0 - w0 - w1;
                if w0 >= -1e-9 && w1 >= -1e-9 && w2 >= -1e-9 {
                    let interp = (w0 * h0 + w1 * h1 + w2 * h2) as f32;
                    let e = (heights[y * s + x] - interp).abs();
                    let slot = &mut errs[y * s + x];
                    *slot = Some(slot.map_or(e, |old| old.max(e)));
                }
            }
        }
    }
    let mut vals: Vec<f32> = errs.into_iter().flatten().collect();
    if vals.is_empty() {
        return (0.0, 0.0, 0.0);
    }
    let mse = vals.iter().map(|&e| (e as f64) * (e as f64)).sum::<f64>() / vals.len() as f64;
    vals.sort_by(f32::total_cmp);
    let p95_idx = ((vals.len() as f64 * 0.95).ceil() as usize).saturating_sub(1);
    (mse.sqrt() as f32, vals[p95_idx], vals[vals.len() - 1])
}

/// 在真实芬兰高程网格上运行 Martini / Delatin / 规则网格 全套基准对比
pub fn benchmark_algorithms(side: u32, heights: &[f32]) -> Vec<MeshBenchResult> {
    let mut results = Vec::new();

    // 1. Martini RTIN（6 档误差阈值）
    let t_tree = Instant::now();
    let tree = MartiniTree::new(side, heights.to_vec());
    let tree_ms = t_tree.elapsed().as_secs_f64() * 1000.0;
    for &err_m in &[0.25f32, 0.5, 1.0, 2.0, 4.0, 8.0] {
        let t0 = Instant::now();
        let tin = tree.generate(err_m, None);
        let gen_ms = t0.elapsed().as_secs_f64() * 1000.0;
        let (rmse, p95, max_e) = measure_tin_error(side, heights, &tin);
        let gpu_bytes = tin.indices.len() * std::mem::size_of::<TerrainVertex>();
        results.push(MeshBenchResult {
            algorithm: "Martini RTIN".into(),
            param_label: format!("err={err_m:.2}m (tree={tree_ms:.2}ms)"),
            vertices: tin.grid_xy.len(),
            triangles: tin.surface_triangles,
            skirt_triangles: 0,
            gpu_bytes,
            build_ms: gen_ms,
            rmse_m: rmse,
            p95_abs_m: p95,
            max_abs_m: max_e,
        });
    }

    // 2. Delatin 风格贪心最大误差剖分（对比 2.0m 与 4.0m 阈值）
    for &err_m in &[2.0f32, 4.0] {
        let t0 = Instant::now();
        let tin = generate_delatin_greedy(side, heights, err_m, 1200);
        let ms = t0.elapsed().as_secs_f64() * 1000.0;
        let (rmse, p95, max_e) = measure_tin_error(side, heights, &tin);
        let gpu_bytes = tin.indices.len() * std::mem::size_of::<TerrainVertex>();
        results.push(MeshBenchResult {
            algorithm: "Delatin-Greedy".into(),
            param_label: format!("err={err_m:.2}m"),
            vertices: tin.grid_xy.len(),
            triangles: tin.surface_triangles,
            skirt_triangles: 0,
            gpu_bytes,
            build_ms: ms,
            rmse_m: rmse,
            p95_abs_m: p95,
            max_abs_m: max_e,
        });
    }

    // 3. 规则网格基线（stride=2 与 stride=4）
    for &stride in &[2u16, 4u16] {
        let t0 = Instant::now();
        let tin = generate_regular_grid(side, stride);
        let ms = t0.elapsed().as_secs_f64() * 1000.0;
        let (rmse, p95, max_e) = measure_tin_error(side, heights, &tin);
        let gpu_bytes = tin.indices.len() * std::mem::size_of::<TerrainVertex>();
        results.push(MeshBenchResult {
            algorithm: "Regular Grid".into(),
            param_label: format!("stride={stride}"),
            vertices: tin.grid_xy.len(),
            triangles: tin.surface_triangles,
            skirt_triangles: 0,
            gpu_bytes,
            build_ms: ms,
            rmse_m: rmse,
            p95_abs_m: p95,
            max_abs_m: max_e,
        });
    }

    results
}

fn edge_step(a: Pt, b: Pt, last: u16, s: BoundarySteps) -> Option<u16> {
    if a.y == 0 && b.y == 0 {
        Some(s.north)
    } else if a.x == last && b.x == last {
        Some(s.east)
    } else if a.y == last && b.y == last {
        Some(s.south)
    } else if a.x == 0 && b.x == 0 {
        Some(s.west)
    } else {
        None
    }
}

fn tri_from_id(id: u32, seg: u16) -> (Pt, Pt, Pt) {
    let level = 31 - id.leading_zeros();
    let bit = 1u32 << (level - 1);
    let (mut a, mut b, mut c) = if (id & bit) == 0 {
        (Pt::new(0, 0), Pt::new(seg, seg), Pt::new(seg, 0))
    } else {
        (Pt::new(seg, seg), Pt::new(0, 0), Pt::new(0, seg))
    };
    for shift in (0..level - 1).rev() {
        let m = a.mid(b);
        if ((id >> shift) & 1) == 0 {
            (a, b, c) = (c, a, m);
        } else {
            (a, b, c) = (b, c, m);
        }
    }
    (a, b, c)
}

fn orient2d(a: [u16; 2], b: [u16; 2], c: [u16; 2]) -> f64 {
    (b[0] as f64 - a[0] as f64) * (c[1] as f64 - a[1] as f64)
        - (b[1] as f64 - a[1] as f64) * (c[0] as f64 - a[0] as f64)
}
