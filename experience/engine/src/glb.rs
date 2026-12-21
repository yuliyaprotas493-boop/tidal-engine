//! Minimal glTF-Binary (GLB 2.0) reader for the Blender models (M01-M10 & lanes 7-12).
//! Zero-allocation inner vertex loop (stack-only VEC2/VEC3 reads, borrowed JSON slices,
//! pre-allocated vertex capacity) for fast WASM startup.
use crate::render::Vertex;
use glam::Vec3;
use serde_json::Value;

pub struct GlbPart {
    pub name: String,
    pub vertices: Vec<Vertex>,
}

const COMP_F32: u32 = 5126;
const COMP_U8: u32 = 5121;
const COMP_I8: u32 = 5120;
const COMP_U16: u32 = 5123;
const COMP_I16: u32 = 5122;
const COMP_U32: u32 = 5125;

#[inline]
fn comp_size(ct: u32) -> usize {
    match ct {
        COMP_U8 | COMP_I8 => 1,
        COMP_U16 | COMP_I16 => 2,
        COMP_U32 | COMP_F32 => 4,
        _ => 0,
    }
}

#[inline]
fn type_comps(t: &str) -> usize {
    match t {
        "SCALAR" => 1,
        "VEC2" => 2,
        "VEC3" => 3,
        "VEC4" => 4,
        "MAT4" => 16,
        _ => 0,
    }
}

struct View<'a> {
    bytes: &'a [u8],
    stride: usize,
    elem: usize,
    ct: u32,
    comps: usize,
    count: usize,
    normalized: bool,
}

impl<'a> View<'a> {
    #[inline]
    fn read_comp(&self, raw: &[u8], c: usize, cs: usize) -> f32 {
        let b = &raw[c * cs..(c + 1) * cs];
        match self.ct {
            COMP_F32 => f32::from_le_bytes([b[0], b[1], b[2], b[3]]),
            COMP_U8 => {
                let x = b[0] as f32;
                if self.normalized { x * (1.0 / 255.0) } else { x }
            }
            COMP_I8 => {
                let x = b[0] as i8 as f32;
                if self.normalized { (x * (1.0 / 127.0)).max(-1.0) } else { x }
            }
            COMP_U16 => {
                let x = u16::from_le_bytes([b[0], b[1]]) as f32;
                if self.normalized { x * (1.0 / 65535.0) } else { x }
            }
            COMP_I16 => {
                let x = i16::from_le_bytes([b[0], b[1]]) as f32;
                if self.normalized { (x * (1.0 / 32767.0)).max(-1.0) } else { x }
            }
            COMP_U32 => u32::from_le_bytes([b[0], b[1], b[2], b[3]]) as f32,
            _ => 0.0,
        }
    }

    #[inline]
    fn read_vec2(&self, i: usize) -> Option<[f32; 2]> {
        if self.comps < 2 { return None; }
        let start = i.checked_mul(self.stride)?;
        if start + self.elem > self.bytes.len() { return None; }
        let raw = &self.bytes[start..start + self.elem];
        if self.ct == COMP_F32 {
            return Some([
                f32::from_le_bytes([raw[0], raw[1], raw[2], raw[3]]),
                f32::from_le_bytes([raw[4], raw[5], raw[6], raw[7]]),
            ]);
        }
        let cs = comp_size(self.ct);
        Some([self.read_comp(raw, 0, cs), self.read_comp(raw, 1, cs)])
    }

    #[inline]
    fn read_vec3(&self, i: usize) -> Option<[f32; 3]> {
        if self.comps < 3 { return None; }
        let start = i.checked_mul(self.stride)?;
        if start + self.elem > self.bytes.len() { return None; }
        let raw = &self.bytes[start..start + self.elem];
        if self.ct == COMP_F32 {
            return Some([
                f32::from_le_bytes([raw[0], raw[1], raw[2], raw[3]]),
                f32::from_le_bytes([raw[4], raw[5], raw[6], raw[7]]),
                f32::from_le_bytes([raw[8], raw[9], raw[10], raw[11]]),
            ]);
        }
        if self.ct == COMP_U8 && self.normalized {
            const INV: f32 = 1.0 / 255.0;
            return Some([raw[0] as f32 * INV, raw[1] as f32 * INV, raw[2] as f32 * INV]);
        }
        let cs = comp_size(self.ct);
        Some([
            self.read_comp(raw, 0, cs),
            self.read_comp(raw, 1, cs),
            self.read_comp(raw, 2, cs),
        ])
    }

    #[inline]
    fn read(&self, i: usize) -> Option<Vec<f32>> {
        let start = i.checked_mul(self.stride)?;
        if start + self.elem > self.bytes.len() { return None; }
        let raw = &self.bytes[start..start + self.elem];
        let cs = comp_size(self.ct);
        let mut out = Vec::with_capacity(self.comps);
        for c in 0..self.comps {
            out.push(self.read_comp(raw, c, cs));
        }
        Some(out)
    }

    #[inline]
    fn read_u32(&self, i: usize) -> Option<u32> {
        let start = i.checked_mul(self.stride)?;
        if start + self.elem > self.bytes.len() {
            return None;
        }
        let raw = &self.bytes[start..start + self.elem];
        Some(match self.ct {
            COMP_U32 => u32::from_le_bytes([raw[0], raw[1], raw[2], raw[3]]),
            COMP_U16 => u16::from_le_bytes([raw[0], raw[1]]) as u32,
            COMP_U8 => raw[0] as u32,
            _ => 0,
        })
    }
}

fn accessor_view<'a>(json: &Value, bin: &'a [u8], acc_idx: usize) -> Result<View<'a>, String> {
    let acc = json["accessors"].get(acc_idx).ok_or_else(|| format!("missing accessor {acc_idx}"))?;
    let ct = acc["componentType"].as_u64().unwrap_or(0) as u32;
    let count = acc["count"].as_u64().unwrap_or(0) as usize;
    let comps = type_comps(acc["type"].as_str().unwrap_or(""));
    let normalized = acc["normalized"].as_bool().unwrap_or(false);
    let bv_idx = acc["bufferView"].as_u64().ok_or_else(|| format!("accessor {acc_idx} has no bufferView"))? as usize;
    let bv = json["bufferViews"].get(bv_idx).ok_or_else(|| format!("missing bufferView {bv_idx}"))?;
    let base = bv["byteOffset"].as_u64().unwrap_or(0) as usize;
    let len = bv["byteLength"].as_u64().unwrap_or(0) as usize;
    let bv_stride = bv["byteStride"].as_u64().map(|s| s as usize).unwrap_or(0);
    let acc_off = acc["byteOffset"].as_u64().unwrap_or(0) as usize;
    let elem = comp_size(ct) * comps;
    if elem == 0 || base + len > bin.len() || base + acc_off > bin.len() {
        return Err(format!("accessor {acc_idx}: view out of bounds (elem={elem}, base={base}, len={len}, bin={})", bin.len()));
    }
    let stride = if bv_stride == 0 { elem } else { bv_stride };
    Ok(View { bytes: &bin[base + acc_off..base + len], stride, elem, ct, comps, count, normalized })
}

mod bird_rig;
pub(crate) use bird_rig::BirdRig;

fn glb_chunks(bytes: &[u8]) -> Result<(&[u8], &[u8]), String> {
    if bytes.len() < 20 || &bytes[0..4] != b"glTF" {
        return Err("not a GLB file".into());
    }
    let version = u32::from_le_bytes([bytes[4], bytes[5], bytes[6], bytes[7]]);
    if version != 2 {
        return Err(format!("unsupported glTF version {version}"));
    }
    let mut json_bytes: Option<&[u8]> = None;
    let mut bin: &[u8] = &[];
    let mut off = 12usize;
    while off + 8 <= bytes.len() {
        let clen = u32::from_le_bytes([bytes[off], bytes[off + 1], bytes[off + 2], bytes[off + 3]]) as usize;
        let ctype = &bytes[off + 4..off + 8];
        let start = off + 8;
        let end = (start + clen).min(bytes.len());
        if ctype == b"JSON" { json_bytes = Some(&bytes[start..end]); }
        else if ctype == b"BIN\0" { bin = &bytes[start..end]; }
        off = end + ((4 - (clen % 4)) % 4);
    }
    Ok((json_bytes.ok_or("GLB has no JSON chunk")?, bin))
}

/// Parse a GLB into named parts (one per mesh-bearing node; local mesh space).
pub fn parse_glb(bytes: &[u8]) -> Result<Vec<GlbPart>, String> {
    let (json_bytes, bin) = glb_chunks(bytes)?;
    let json: Value = serde_json::from_slice(json_bytes).map_err(|e| format!("bad glTF JSON: {e}"))?;
    let empty: &[Value] = &[];
    let nodes = json["nodes"].as_array().map(|v| v.as_slice()).unwrap_or(empty);
    let meshes = json["meshes"].as_array().map(|v| v.as_slice()).unwrap_or(empty);
    let materials = json["materials"].as_array().map(|v| v.as_slice()).unwrap_or(empty);
    let mut parts = Vec::with_capacity(nodes.len());
    for node in nodes {
        let mesh_idx = match node.get("mesh").and_then(|m| m.as_u64()) { Some(m) => m as usize, None => continue };
        let mesh = match meshes.get(mesh_idx) { Some(m) => m, None => continue };
        let name = node["name"].as_str().unwrap_or("part").to_string();
        let prims = mesh["primitives"].as_array().map(|v| v.as_slice()).unwrap_or(empty);
        let mut verts: Vec<Vertex> = Vec::new();
        for prim in prims {
            let mode = prim["mode"].as_u64().unwrap_or(4);
            if mode != 4 { continue; }
            let attrs = &prim["attributes"];
            let pos_idx = match attrs["POSITION"].as_u64() { Some(i) => i as usize, None => continue };
            let pos_view = accessor_view(&json, bin, pos_idx)?;
            let nrm_view = attrs["NORMAL"].as_u64().map(|i| accessor_view(&json, bin, i as usize)).transpose()?;
            let col_view = attrs["COLOR_0"].as_u64().map(|i| accessor_view(&json, bin, i as usize)).transpose()?;
            let uv_view = attrs["TEXCOORD_0"].as_u64().map(|i| accessor_view(&json, bin, i as usize)).transpose()?;
            let idx_view = prim["indices"].as_u64().map(|i| accessor_view(&json, bin, i as usize)).transpose()?;
            let mat_name = prim["material"].as_u64()
                .and_then(|i| materials.get(i as usize))
                .and_then(|m| m["name"].as_str())
                .unwrap_or("");
            let use_pbr = mat_name.starts_with("pbr_");
            let is_foliage = mat_name == "pbr_atlas_foliage";
            // 只标记白颊黑雁覆羽，局部坐标随个体旋转和缩放。
            let wing = name.starts_with("BarnacleGoose_") && mat_name.starts_with("goose_grey_dark_");
            let base_col: [f32; 3] = prim["material"].as_u64()
                .and_then(|mi| materials.get(mi as usize))
                .and_then(|m| m["pbrMetallicRoughness"]["baseColorFactor"].as_array().map(|a| {
                    [a.first().and_then(|v| v.as_f64()).unwrap_or(1.0) as f32,
                     a.get(1).and_then(|v| v.as_f64()).unwrap_or(1.0) as f32,
                     a.get(2).and_then(|v| v.as_f64()).unwrap_or(1.0) as f32]
                }))
                .unwrap_or([1.0, 1.0, 1.0]);
            let count = idx_view.as_ref().map(|v| v.count).unwrap_or(pos_view.count);
            verts.reserve(count);
            for k in 0..count {
                let idx = match &idx_view {
                    Some(v) => match v.read_u32(k) { Some(i) => i as usize, None => continue },
                    None => k,
                };
                let p = match pos_view.read_vec3(idx) { Some(p) => p, None => continue };
                let n = nrm_view.as_ref()
                    .and_then(|v| v.read_vec3(idx))
                    .map(|n| Vec3::new(n[0], n[1], n[2]).normalize_or_zero())
                    .filter(|n| n.length_squared() > 0.01)
                    .unwrap_or(Vec3::Y);
                let c = if wing {
                    [-1.0, p[2], p[1]]
                } else if let Some(cv) = col_view.as_ref().and_then(|v| v.read_vec3(idx)) {
                    [cv[0] * base_col[0], cv[1] * base_col[1], cv[2] * base_col[2]]
                } else {
                    base_col
                };
                let uv = if use_pbr {
                    uv_view.as_ref().and_then(|v| v.read_vec2(idx)).unwrap_or([-1.0, -1.0])
                } else {
                    [-1.0, -1.0]
                };
                let mut vtx = Vertex::new_linear(p, n.to_array(), c).with_uv(uv);
                if is_foliage { vtx = vtx.with_aux(-1.0); }
                verts.push(vtx);
            }
        }
        parts.push(GlbPart { name, vertices: verts });
    }
    Ok(parts)
}
