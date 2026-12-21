//! 02号工位：PMTiles v3 兼容单文件按需范围读取器（零整球加载，零额外依赖）。
//!
//! - 解析 127 字节 PMTiles v3 头与根目录（Hilbert 曲线瓦片编号 + varint 游程编码）
//! - 每次请求瓦片严格按 `seek + read_exact` 执行字节区间读取（与浏览器 HTTP Range 请求等价）
//! - 支持自定义 `TileSource` trait，便于主工程在 WASM 端接入 HTTP `Range` fetch，
//!   或在本地端接入文件句柄，且严格禁止把私有科研数据混入公开瓦片包。

use std::collections::HashMap;
use std::fs::File;
use std::io::{Read, Seek, SeekFrom};
use std::path::Path;
use std::sync::atomic::{AtomicU64, Ordering};

use crate::geo::{ElevationDatum, TileId};

/// 瓦片载荷：2^n + 1 正方形高程网格（米，显式标注高程基准）
#[derive(Clone, Debug)]
pub struct DemTileData {
    pub id: TileId,
    pub side: u32,
    pub heights_m: Vec<f32>,
    pub datum: ElevationDatum,
    pub compressed_bytes: usize,
}

impl DemTileData {
    pub fn sample_bilinear(&self, u: f32, v: f32) -> f32 {
        let last = (self.side - 1) as f32;
        let x = u.clamp(0.0, 1.0) * last;
        let y = v.clamp(0.0, 1.0) * last;
        let x0 = x.floor() as usize;
        let y0 = y.floor() as usize;
        let x1 = (x0 + 1).min(self.side as usize - 1);
        let y1 = (y0 + 1).min(self.side as usize - 1);
        let tx = x - x0 as f32;
        let ty = y - y0 as f32;
        let s = self.side as usize;
        let h00 = self.heights_m[y0 * s + x0];
        let h10 = self.heights_m[y0 * s + x1];
        let h01 = self.heights_m[y1 * s + x0];
        let h11 = self.heights_m[y1 * s + x1];
        let top = h00 + (h10 - h00) * tx;
        let bot = h01 + (h11 - h01) * tx;
        top + (bot - top) * ty
    }
}

/// 供主工程接入的按需瓦片源接口（可由本地 PMTiles 或 WASM HTTP Range 实现）
pub trait TileSource {
    fn has_tile(&self, id: TileId) -> bool;
    fn fetch_tile(&self, id: TileId) -> Result<Option<DemTileData>, String>;
    fn total_range_reads(&self) -> u64;
    fn total_bytes_read(&self) -> u64;
}

#[derive(Clone, Copy, Debug)]
struct DirEntry {
    offset: u64,
    length: u32,
}

/// 本地 PMTiles v3 单文件按需读取器（仅在打开时读取头与目录，瓦片按字节区间按需加载）
pub struct PmTilesArchive {
    path: std::path::PathBuf,
    data_offset: u64,
    pub min_zoom: u8,
    pub max_zoom: u8,
    pub archive_bytes: u64,
    index: HashMap<u64, DirEntry>,
    range_reads: AtomicU64,
    bytes_read: AtomicU64,
}

impl PmTilesArchive {
    pub fn open(path: impl AsRef<Path>) -> Result<Self, String> {
        let path = path.as_ref().to_path_buf();
        let mut f = File::open(&path).map_err(|e| format!("open pmtiles: {e}"))?;
        let archive_bytes = f.metadata().map_err(|e| e.to_string())?.len();
        if archive_bytes < 127 {
            return Err("PMTiles archive smaller than 127-byte header".into());
        }
        let mut hdr = [0u8; 127];
        f.read_exact(&mut hdr).map_err(|e| e.to_string())?;
        if &hdr[0..7] != b"PMTiles" || hdr[7] != 3 {
            return Err("Not a PMTiles v3 archive".into());
        }
        let u64_at = |off: usize| -> u64 {
            u64::from_le_bytes(hdr[off..off + 8].try_into().unwrap())
        };
        let root_off = u64_at(8);
        let root_len = u64_at(16);
        let data_off = u64_at(56);
        let internal_comp = hdr[97];
        if internal_comp != 1 {
            return Err(format!("Unsupported internal compression {internal_comp} (expected 1=None)"));
        }
        let min_zoom = hdr[100];
        let max_zoom = hdr[101];

        let mut dir_buf = vec![0u8; root_len as usize];
        f.seek(SeekFrom::Start(root_off)).map_err(|e| e.to_string())?;
        f.read_exact(&mut dir_buf).map_err(|e| e.to_string())?;
        let index = parse_v3_directory(&dir_buf)?;

        Ok(Self {
            path,
            data_offset: data_off,
            min_zoom,
            max_zoom,
            archive_bytes,
            index,
            range_reads: AtomicU64::new(1), // 1 header+directory read
            bytes_read: AtomicU64::new(127 + root_len),
        })
    }

    pub fn tile_count(&self) -> usize {
        self.index.len()
    }

    pub fn max_tile_bytes(&self) -> u32 {
        self.index.values().map(|e| e.length).max().unwrap_or(0)
    }

    pub fn read_raw_tile(&self, id: TileId) -> Result<Option<Vec<u8>>, String> {
        let tid = zxy_to_tile_id(id.z, id.x, id.y);
        let Some(entry) = self.index.get(&tid) else {
            return Ok(None);
        };
        let mut f = File::open(&self.path).map_err(|e| e.to_string())?;
        f.seek(SeekFrom::Start(self.data_offset + entry.offset))
            .map_err(|e| e.to_string())?;
        let mut buf = vec![0u8; entry.length as usize];
        f.read_exact(&mut buf).map_err(|e| e.to_string())?;
        self.range_reads.fetch_add(1, Ordering::Relaxed);
        self.bytes_read
            .fetch_add(entry.length as u64, Ordering::Relaxed);
        Ok(Some(buf))
    }
}

impl TileSource for PmTilesArchive {
    fn has_tile(&self, id: TileId) -> bool {
        let tid = zxy_to_tile_id(id.z, id.x, id.y);
        self.index.contains_key(&tid)
    }

    fn fetch_tile(&self, id: TileId) -> Result<Option<DemTileData>, String> {
        let Some(raw) = self.read_raw_tile(id)? else {
            return Ok(None);
        };
        decode_q16_tile(id, &raw).map(Some)
    }

    fn total_range_reads(&self) -> u64 {
        self.range_reads.load(Ordering::Relaxed)
    }

    fn total_bytes_read(&self) -> u64 {
        self.bytes_read.load(Ordering::Relaxed)
    }
}

/// 解码量化 16 位真实高程瓦片载荷（`Q16D` 魔数 + 16 字节头 + side×side×u16，单瓦片 32.5 KB）
/// 相比 PNG 解码，零外部依赖、CPU 解码 < 0.05 ms、精度 < 0.003 m（芬兰 83 m 高差）。
pub fn decode_q16_tile(id: TileId, raw: &[u8]) -> Result<DemTileData, String> {
    if raw.len() < 16 || &raw[0..4] != b"Q16D" {
        return Err("Invalid Q16D tile payload".into());
    }
    let side = u16::from_le_bytes([raw[4], raw[5]]) as u32;
    let min_h = f32::from_le_bytes(raw[8..12].try_into().unwrap());
    let scale = f32::from_le_bytes(raw[12..16].try_into().unwrap());
    let expected = 16 + (side as usize) * (side as usize) * 2;
    if raw.len() != expected {
        return Err(format!("Q16D size mismatch: got {}, expected {expected}", raw.len()));
    }
    let mut heights_m = Vec::with_capacity((side * side) as usize);
    for chunk in raw[16..].chunks_exact(2) {
        let q = u16::from_le_bytes([chunk[0], chunk[1]]);
        heights_m.push(min_h + q as f32 * scale);
    }
    Ok(DemTileData {
        id,
        side,
        heights_m,
        datum: ElevationDatum::TerrariumMsl,
        compressed_bytes: raw.len(),
    })
}

/// PMTiles v3 标准 Hilbert 曲线编号 `(z, x, y) -> tile_id`
pub fn zxy_to_tile_id(z: u8, x: u32, y: u32) -> u64 {
    if z == 0 {
        return 0;
    }
    let base: u64 = ((1u64 << (2 * z as u32)) - 1) / 3;
    let n: u64 = 1u64 << z;
    let mut d: u64 = 0;
    let mut s: u64 = n >> 1;
    let (mut tx, mut ty) = (x as u64, y as u64);
    while s > 0 {
        let rx = u64::from((tx & s) > 0);
        let ry = u64::from((ty & s) > 0);
        d += s * s * ((3 * rx) ^ ry);
        if ry == 0 {
            if rx == 1 {
                tx = s - 1 - tx;
                ty = s - 1 - ty;
            }
            std::mem::swap(&mut tx, &mut ty);
        }
        s >>= 1;
    }
    base + d
}

fn read_varint(buf: &[u8], pos: &mut usize) -> Result<u64, String> {
    let mut val = 0u64;
    let mut shift = 0u32;
    loop {
        if *pos >= buf.len() {
            return Err("unexpected EOF in varint".into());
        }
        let b = buf[*pos];
        *pos += 1;
        val |= ((b & 0x7F) as u64) << shift;
        if (b & 0x80) == 0 {
            return Ok(val);
        }
        shift += 7;
        if shift >= 64 {
            return Err("varint overflow".into());
        }
    }
}

fn parse_v3_directory(buf: &[u8]) -> Result<HashMap<u64, DirEntry>, String> {
    let mut pos = 0usize;
    let n = read_varint(buf, &mut pos)? as usize;
    let mut ids = Vec::with_capacity(n);
    let mut last_id = 0u64;
    for _ in 0..n {
        last_id += read_varint(buf, &mut pos)?;
        ids.push(last_id);
    }
    let mut run_lengths = Vec::with_capacity(n);
    for _ in 0..n {
        run_lengths.push(read_varint(buf, &mut pos)?);
    }
    let mut lengths = Vec::with_capacity(n);
    for _ in 0..n {
        lengths.push(read_varint(buf, &mut pos)? as u32);
    }
    let mut offsets = Vec::with_capacity(n);
    for i in 0..n {
        let tmp = read_varint(buf, &mut pos)?;
        let off = if i > 0 && tmp == 0 {
            offsets[i - 1] + lengths[i - 1] as u64
        } else {
            tmp - 1
        };
        offsets.push(off);
    }
    let mut map = HashMap::with_capacity(n);
    for i in 0..n {
        if run_lengths[i] > 0 {
            map.insert(
                ids[i],
                DirEntry {
                    offset: offsets[i],
                    length: lengths[i],
                },
            );
        }
    }
    Ok(map)
}
