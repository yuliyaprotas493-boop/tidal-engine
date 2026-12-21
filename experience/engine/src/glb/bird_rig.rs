//! Bounded glTF skin/clip reader for the existing M02 LOD1 asset only.
//! Reuses the engine's GLB container + accessor parser and glam for TRS/slerp.
//! Runs once for a 6-joint asset; no general scene/animation framework.
use super::{accessor_view, glb_chunks};
use glam::{Mat4, Quat, Vec3, Vec4};
use serde_json::Value;

const N: usize = 32;
const J: usize = 6;
const TARGET: &str = "WhiteFrontedGoose_LOD1";

#[derive(Clone, Copy)]
struct Trs { t: Vec3, r: Quat, s: Vec3 }
impl Trs {
    const ID: Self = Self { t: Vec3::ZERO, r: Quat::IDENTITY, s: Vec3::ONE };
    fn matrix(self) -> Mat4 { Mat4::from_scale_rotation_translation(self.s, self.r, self.t) }
    fn mix(self, other: Self, f: f32) -> Self {
        Self { t: self.t.lerp(other.t,f), r: self.r.slerp(other.r,f), s: self.s.lerp(other.s,f) }
    }
}

#[derive(Clone, Copy)]
struct Weights { joints: [usize;4], weights: Vec4 }

#[derive(Clone, Copy)]
enum Kind { Translation, Rotation, Scale }

struct Channel {
    node: usize, kind: Kind, step: bool, times: Vec<f32>, values: Vec<Vec4>,
}
impl Channel {
    fn apply(&self, t: f32, targets: &mut [Trs;N]) {
        let i = self.times.partition_point(|&v| v <= t).saturating_sub(1);
        let j = (i+1).min(self.times.len()-1);
        let k = if self.step || i==j { 0.0 }
            else { ((t-self.times[i])/(self.times[j]-self.times[i])).clamp(0.0,1.0) };
        let (a,b)=(self.values[i],self.values[j]);
        let pose=&mut targets[self.node];
        match self.kind {
            Kind::Translation => pose.t=a.truncate().lerp(b.truncate(),k),
            Kind::Scale => pose.s=a.truncate().lerp(b.truncate(),k),
            Kind::Rotation => pose.r=quat(a).slerp(quat(b),k),
        }
    }
}
struct Clip { start: f32, duration: f32, channels: Vec<Channel> }
impl Clip {
    fn sample(&self, base: [Trs;N], phase: f32) -> [Trs;N] {
        let mut targets=base;
        let t=self.start + phase.clamp(0.0,1.0)*self.duration;
        for c in &self.channels { c.apply(t,&mut targets); }
        targets
    }
}

pub(crate) struct BirdRig {
    base: [Trs;N],
    parents: [Option<usize>;N],
    joints: [usize;J],
    inverse_bind: [Mat4;J],
    mesh_inverse: Mat4,
    expanded: Vec<Weights>,
    clips: [Clip;3],
}

fn index(v: &Value) -> Result<usize,String> {
    v.as_u64().and_then(|n|usize::try_from(n).ok()).ok_or_else(||"invalid glTF index".into())
}
fn quat(v: Vec4) -> Quat { Quat::from_xyzw(v.x,v.y,v.z,v.w).normalize() }
fn gltf_value(v: &Value, count: usize, default: Vec4) -> Result<Vec4,String> {
    if v.is_null() { return Ok(default); }
    let a=v.as_array().filter(|a|a.len()==count).ok_or("invalid bird node TRS shape")?;
    to_vec4(a.iter().map(|v| v.as_f64().unwrap_or(f64::NAN) as f32))
}
fn to_vec4(values: impl Iterator<Item=f32>) -> Result<Vec4,String> {
    let mut out=[0.0;4];
    for (i,v) in values.enumerate() {
        if i>=4 || !v.is_finite() { return Err("invalid bird accessor element".into()); }
        out[i]=v;
    }
    Ok(Vec4::from_array(out))
}
fn global(nodes: &[Trs;N], parents: &[Option<usize>;N], i: usize) -> Option<Mat4> {
    let mut m=nodes[i].matrix();
    let mut p=parents[i];
    for _ in 0..N {
        let Some(i)=p else { return Some(m); };
        m=nodes[i].matrix()*m;
        p=parents[i];
    }
    None // cycle (not valid glTF)
}

impl BirdRig {
    pub(crate) fn read(bytes: &[u8], expected: usize) -> Result<Self,String> {
        if bytes.len()>512*1024 || expected==0 || expected>6000 {
            return Err("bird asset exceeds runtime scope".into());
        }
        let (data,bin)=glb_chunks(bytes)?;
        let doc: Value=serde_json::from_slice(data).map_err(|e|e.to_string())?;
        let nodes=doc["nodes"].as_array().filter(|a|a.len()<=N).ok_or("unsupported M02 node count")?;
        let mesh_node=nodes.iter().position(|n| n["name"].as_str()==Some(TARGET))
            .ok_or("missing M02 mesh node")?;
        let mesh=&doc["meshes"][index(&nodes[mesh_node]["mesh"])?];
        let skin=&doc["skins"][index(&nodes[mesh_node]["skin"])?];
        let raw_joints=skin["joints"].as_array().filter(|a|a.len()==J).ok_or("expected six M02 joints")?;

        let mut base=[Trs::ID;N];
        let mut parents=[None;N];
        for (i,node) in nodes.iter().enumerate() {
            if !node["matrix"].is_null() {return Err("M02 expects node TRS".into());}
            let r=gltf_value(&node["rotation"],4,Vec4::W)?;
            if r.length_squared()<1e-8 {return Err("zero bird rotation".into());}
            base[i]=Trs {
                t:gltf_value(&node["translation"],3,Vec4::ZERO)?.truncate(),
                r:quat(r), s:gltf_value(&node["scale"],3,Vec4::ONE)?.truncate(),
            };
            // Normals use the linear part of each blended joint transform.
            // This asset-specific skin path admits exporter rounding, not
            // nonuniform scale animation (which needs normal palettes).
            if !base[i].s.abs_diff_eq(Vec3::ONE,0.001) {
                return Err("M02 skin requires rigid-scale node transforms".into());
            }
            if let Some(children)=node["children"].as_array() {
                for child in children {
                    let c=index(child)?;
                    if c>=nodes.len() || parents[c].replace(i).is_some() {
                        return Err("invalid M02 node hierarchy".into());
                    }
                }
            }
        }
        let mesh_world=global(&base,&parents,mesh_node).ok_or("cyclic M02 mesh")?;
        // parse_glb yields raw mesh-local vertices; the shipped M02 node
        // and its ancestors are also identity. Fail closed on a replacement
        // which changes that authored origin.
        if !mesh_world.abs_diff_eq(Mat4::IDENTITY,0.001) {
            return Err("M02 mesh-local origin changed".into());
        }
        let mesh_inverse=mesh_world.inverse();
        let inverses=accessor_view(&doc,bin,index(&skin["inverseBindMatrices"])?)?;
        if inverses.ct!=5126 || inverses.comps!=16 || inverses.count!=J {return Err("M02 requires six inverse bind MAT4s".into());}
        let mut inverse_bind=[Mat4::IDENTITY;J];
        let mut joints=[0;J];
        for i in 0..J {
            joints[i]=index(&raw_joints[i])?;
            if joints[i]>=nodes.len() || joints[..i].contains(&joints[i]) {return Err("invalid M02 joints".into());}
            let raw: [f32;16]=inverses.read(i).ok_or("truncated inverse bind")?
                .try_into().map_err(|_|"invalid inverse bind MAT4")?;
            inverse_bind[i]=Mat4::from_cols_array(&raw);
            let rest=mesh_inverse*global(&base,&parents,joints[i]).ok_or("cyclic M02 joints")?*inverse_bind[i];
            if !rest.abs_diff_eq(Mat4::IDENTITY,0.002) {return Err("M02 bind matrices do not reproduce its mesh".into());}
        }
        let mut expanded=Vec::with_capacity(expected);
        for p in mesh["primitives"].as_array().ok_or("missing M02 primitives")? {
            if p["mode"].as_u64().unwrap_or(4)!=4 {return Err("M02 must be triangles".into());}
            let attr=&p["attributes"];
            let jv=accessor_view(&doc,bin,index(&attr["JOINTS_0"])?)?;
            let wv=accessor_view(&doc,bin,index(&attr["WEIGHTS_0"])?)?;
            let iv=accessor_view(&doc,bin,index(&p["indices"])?)?;
            if jv.comps!=4 || wv.comps!=4 || iv.comps!=1 || jv.count!=wv.count ||
                !matches!(jv.ct,5121|5123) || jv.normalized || !matches!(iv.ct,5121|5123|5125) ||
                iv.count>expected.saturating_sub(expanded.len()) {
                return Err("invalid M02 skin accessor shape".into());
            }
            for i in 0..iv.count {
                let v=iv.read_u32(i).ok_or("missing M02 index")? as usize;
                if v>=jv.count {return Err("M02 influence index exceeds accessor".into());}
                let j=jv.read(v).ok_or("missing M02 influence joints")?;
                let j=[j[0] as usize,j[1] as usize,j[2] as usize,j[3] as usize];
                if j.iter().any(|&j|j>=J) {return Err("M02 joint outside skin".into());}
                let w=to_vec4(wv.read(v).ok_or("missing M02 weights")?.into_iter())?;
                let sum=w.element_sum();
                if w.min_element()<0.0 || !sum.is_finite() || sum<=1e-6 {return Err("invalid M02 weights".into());}
                expanded.push(Weights {joints:j,weights:w/sum});
            }
        }
        if expanded.len()!=expected {return Err("M02 skin and renderer vertex order mismatch".into());}

        let clip = |name: &str| -> Result<Clip,String> {
            let a=doc["animations"].as_array().and_then(|s|s.iter().find(|a|a["name"].as_str()==Some(name)))
                .ok_or("missing M02 animation")?;
            let mut channels=Vec::new();
            let (mut start,mut end)=(f32::INFINITY,f32::NEG_INFINITY);
            for c in a["channels"].as_array().filter(|a|a.len()<=J*3).ok_or("invalid M02 channels")? {
                let node=index(&c["target"]["node"])?;
                if !joints.contains(&node) {return Err("M02 channel must address a skin joint".into());}
                let (kind,components)=match c["target"]["path"].as_str() {
                    Some("translation")=>(Kind::Translation,3),
                    Some("scale")=>(Kind::Scale,3),
                    Some("rotation")=>(Kind::Rotation,4),
                    _=>return Err("unsupported M02 animation target".into()),
                };
                let s=&a["samplers"][index(&c["sampler"])?];
                let step=match s["interpolation"].as_str().unwrap_or("LINEAR") {
                    "LINEAR"=>false, "STEP"=>true, _=>return Err("unsupported M02 interpolation".into()),
                };
                let tv=accessor_view(&doc,bin,index(&s["input"])?)?;
                let ov=accessor_view(&doc,bin,index(&s["output"])?)?;
                if tv.ct!=5126 || ov.ct!=5126 || tv.comps!=1 || ov.comps!=components ||
                    tv.count!=ov.count || !(2..=128).contains(&tv.count) {return Err("invalid M02 clip shape".into());}
                let mut times=Vec::with_capacity(tv.count);
                let mut values=Vec::with_capacity(ov.count);
                for i in 0..tv.count {
                    let t=tv.read(i).ok_or("missing M02 key time")?[0];
                    let v=to_vec4(ov.read(i).ok_or("missing M02 key value")?.into_iter())?;
                    if !t.is_finite() || times.last().is_some_and(|&prev|t<=prev) ||
                        (matches!(kind,Kind::Rotation) && v.length_squared()<1e-8) ||
                        (matches!(kind,Kind::Scale) && !v.truncate().abs_diff_eq(Vec3::ONE,0.001)) {
                        return Err("invalid M02 keyframe".into());
                    }
                    times.push(t); values.push(v);
                }
                start=start.min(times[0]); end=end.max(*times.last().unwrap());
                channels.push(Channel{node,kind,step,times,values});
            }
            if !(0.05..=8.0).contains(&(end-start)) {return Err("unsupported M02 clip duration".into());}
            Ok(Clip{start,duration:end-start,channels})
        };
        Ok(Self {base,parents,joints,inverse_bind,mesh_inverse,expanded,
            clips:[clip("Flap")?,clip("Glide")?,clip("Turn")?]})
    }

    pub(crate) fn matrices(&self, phase: f32, steering: f32) -> [Mat4;J] {
        let flap=self.clips[0].sample(self.base,phase);
        let glide=self.clips[1].sample(self.base,phase);
        let (turn_phase,weight)=if steering<0.0 {(0.50,-steering)} else {(0.0,steering)};
        let turn=self.clips[2].sample(self.base,turn_phase);
        let mut local=self.base;
        for (i,&j) in self.joints.iter().enumerate() {
            // Low-amplitude sustained cruise: let Flap supply wingbeats and
            // Glide supply the center pose. Use Turn only as a steering accent.
            local[j]=glide[j].mix(flap[j],0.57);
            // Turn's root track contains authored yaw unrelated to the GPS.
            // Keep route bearing authoritative, but retain its body/wing pose.
            if i!=0 { local[j].r=local[j].r.slerp(turn[j].r,weight*0.28); }
        }
        std::array::from_fn(|i| self.mesh_inverse *
            global(&local,&self.parents,self.joints[i]).expect("validated M02 hierarchy") * self.inverse_bind[i])
    }

    pub(crate) fn deform(&self, skin: &[Mat4;J], i: usize, p: Vec3, n: Vec3) -> (Vec3,Vec3) {
        let influences=self.expanded[i];
        let (mut pos,mut norm)=(Vec3::ZERO,Vec3::ZERO);
        for (j,w) in influences.joints.iter().zip(influences.weights.to_array()) {
            if w>0.0 {
                pos += skin[*j].transform_point3(p)*w;
                norm += skin[*j].transform_vector3(n)*w;
            }
        }
        (pos,norm.normalize_or_zero())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    const ASSET:&[u8]=include_bytes!("../../../assets/models/粗模_M02_WhiteFrontedGoose_LOD1.glb");
    #[test]
    fn public_m02_deforms_and_loops_on_gltf_keys() {
        let parts=super::super::parse_glb(ASSET).unwrap();
        let v=&parts.iter().find(|p|p.name==TARGET).unwrap().vertices;
        let rig=BirdRig::read(ASSET,v.len()).unwrap();
        let sample=|phase,steering| {
            let skin=rig.matrices(phase,steering);
            v.iter().enumerate().map(|(i,v)|rig.deform(&skin,i,
                Vec3::from_array(v.position),Vec3::from_array(v.normal)).0).collect::<Vec<_>>()
        };
        let delta=|a:&[Vec3],b:&[Vec3]| a.iter().zip(b).map(|(x,y)|x.distance(*y)).fold(0.0,f32::max);
        assert_eq!(v.len()/3,336);
        let up=sample(0.0,0.0); let down=sample(0.25,0.0);
        assert!(delta(&up,&down)>0.10);
        let left=v.iter().enumerate().min_by(|a,b|a.1.position[0].total_cmp(&b.1.position[0])).unwrap().0;
        let right=v.iter().enumerate().max_by(|a,b|a.1.position[0].total_cmp(&b.1.position[0])).unwrap().0;
        let left_dy=up[left].y-down[left].y;
        let right_dy=up[right].y-down[right].y;
        eprintln!("M02 left/right wing tip dy in local m: {left_dy:.6}/{right_dy:.6}");
        assert!(left_dy>0.16 && right_dy>0.16,"M02 wings must rise and fall together");
        assert!(delta(&sample(0.0,0.0),&sample(1.0,0.0))<0.003);
        assert!(delta(&sample(0.15,-0.8),&sample(0.15,0.8))>0.04);
        assert!(BirdRig::read(ASSET,1).is_err());
    }
}
