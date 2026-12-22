//! Batched CPU clip sampling and forward kinematics for the authored 62-joint web flock.
//! Geometry, skinning shaders, colour, and rendering remain entirely with the existing backend.
use glam::{DMat4, DQuat, DVec3};
const MAX: usize = 8 * 62;
#[repr(C, align(16))]
struct Shared {
    parent: [i32; MAX], // topological parent index, negative denotes scene root
    offset: [u32; MAX], // matrix output index in the actual glTF palette
    inv: [[f64; 16]; MAX],
    root: [[f64; 16]; MAX], // node-parent world transform for topmost bones
    globals: [DMat4; MAX],
    result: [[f32; 16]; MAX], // final GPU palette; cast once after the final multiply
}
static mut S: Shared = Shared {
    parent: [0; MAX],
    offset: [0; MAX],
    inv: [[0.; 16]; MAX],
    root: [[0.; 16]; MAX],
    globals: [DMat4::ZERO; MAX],
    result: [[0.; 16]; MAX],
};
#[no_mangle]
pub extern "C" fn ptr(which: u32) -> *const u8 {
    unsafe {
        match which {
            0 => std::ptr::addr_of!(S.parent).cast(),
            1 => std::ptr::addr_of!(S.offset).cast(),
            3 => std::ptr::addr_of!(S.inv).cast(),
            4 => std::ptr::addr_of!(S.root).cast(),
            5 => std::ptr::addr_of!(S.result).cast(),
            _ => std::ptr::null(),
        }
    }
}
#[no_mangle]
pub extern "C" fn capacity() -> usize {
    MAX
}
// Second experiment: transfer the EXISTING authored clips once. JS supplies 2 times
// and a blend/actor, not 620 numbers every frame. No alternate GLB or wire format.
const J: usize = 62;
const F: usize = 41;
const ACT: usize = 8;
static mut CLIPS: [[[[f32; 10]; J]; F]; 2] = [[[[0.; 10]; J]; F]; 2];
static mut TIMES: [[f32; F]; 2] = [[0.; F]; 2];
static mut PARAM: [[f64; 3]; ACT] = [[0.; 3]; ACT];
#[no_mangle]
pub extern "C" fn anim_ptr(i: u32) -> *const u8 {
    unsafe {
        match i {
            0 => std::ptr::addr_of!(CLIPS).cast(),
            1 => std::ptr::addr_of!(TIMES).cast(),
            2 => std::ptr::addr_of!(PARAM).cast(),
            _ => std::ptr::null(),
        }
    }
}
fn bracket(times: &[f32; F], sec: f64) -> (usize, usize, f64) {
    let k = times
        .partition_point(|v| (*v as f64) <= sec)
        .saturating_sub(1);
    let l = (k + 1).min(F - 1);
    if k == l {
        return (k, k, 0.);
    }
    (
        k,
        l,
        (sec - times[k] as f64) / (times[l] as f64 - times[k] as f64),
    )
}
type Pose = (DVec3, DQuat, DVec3);
fn decode(f: &[f32; 10]) -> Pose {
    (
        DVec3::new(f[0] as f64, f[1] as f64, f[2] as f64),
        DQuat::from_xyzw(f[3] as f64, f[4] as f64, f[5] as f64, f[6] as f64),
        DVec3::new(f[7] as f64, f[8] as f64, f[9] as f64),
    )
}
fn interp(a: Pose, b: Pose, t: f64) -> Pose {
    if t == 0. {
        return a;
    }
    if t == 1. {
        return b;
    }
    (
        a.0.lerp(b.0, t),
        if a.1 == b.1 { a.1 } else { a.1.slerp(b.1, t) },
        a.2.lerp(b.2, t),
    )
}
#[no_mangle]
pub extern "C" fn animate(actors: usize, mask: u32) -> usize {
    if actors > ACT {
        return 0;
    }
    let s = unsafe { &mut *std::ptr::addr_of_mut!(S) };
    let clips = unsafe { &*std::ptr::addr_of!(CLIPS) };
    let times = unsafe { &*std::ptr::addr_of!(TIMES) };
    for a in 0..actors {
        if mask & (1 << a) == 0 {
            continue;
        }
        let params = unsafe { PARAM[a] };
        let gl = params[2];
        if !params[0].is_finite() || !params[1].is_finite() || !(0.0..=1.0).contains(&gl) {
            return 0;
        }
        let k0 = bracket(&times[0], params[0]);
        let k1 = bracket(&times[1], params[1]);
        for j in 0..J {
            let i = a * J + j;
            let p = s.parent[i];
            let out = s.offset[i] as usize;
            if p >= i as i32 || (p >= 0 && (p as usize) < a * J) || out / J != a {
                return 0;
            }
            let sampled = |c: usize, (f, n, t): (usize, usize, f64)| {
                interp(decode(&clips[c][f][j]), decode(&clips[c][n][j]), t)
            };
            let (tr, qu, sc) = if gl == 0. {
                sampled(0, k0)
            } else if gl == 1. {
                sampled(1, k1)
            } else {
                interp(sampled(0, k0), sampled(1, k1), gl)
            };
            let par = if p < 0 {
                DMat4::from_cols_array(&s.root[i])
            } else {
                s.globals[p as usize]
            };
            s.globals[i] = par * DMat4::from_scale_rotation_translation(sc, qu, tr);
            s.result[out] = (s.globals[i] * DMat4::from_cols_array(&s.inv[i]))
                .to_cols_array()
                .map(|n| n as f32);
        }
    }
    actors * J
}
