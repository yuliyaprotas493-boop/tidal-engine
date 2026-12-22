//! Every engine shader must parse and validate. A single unresolved identifier
//! makes the browser reject the whole module and silently drops that pipeline
//! (e.g. the entire terrain), so catch it here instead of on screen.

#[path = "../src/render/shader_sources.rs"]
mod shader_sources;

use std::fs;
use std::path::Path;

#[test]
fn all_engine_wgsl_shaders_validate() {
    let dir = Path::new(env!("CARGO_MANIFEST_DIR")).join("src/shaders");
    let mut checked = 0;
    let mut failures = Vec::new();
    for path in fs::read_dir(&dir).expect("shader dir").map(|entry| entry.expect("dir entry").path())
        .chain(["land.wgsl", "post.wgsl"].map(|name| dir.join("../../../atlas/src").join(name)))
    {
        if path.extension().and_then(|e| e.to_str()) != Some("wgsl") {
            continue;
        }
        let name = path.file_name().unwrap().to_string_lossy().to_string();
        // Test the bound pipeline source, not an incomplete fragment without its prelude.
        use shader_sources::*;
        let src = match name.as_str() {
            "sky.wgsl" => SKY_WGSL.into(), "terrain_material.wgsl" => TERRAIN_WGSL.into(),
            "water.wgsl" => WATER_WGSL.into(), "grass.wgsl" => GRASS_WGSL.into(),
            "atmosphere.wgsl" => ATMOSPHERE_WGSL.into(), "shadow.wgsl" => SHADOW_WGSL.into(),
            "night_lanes.wgsl" => NIGHT_LANES_WGSL.into(),
            _ => fs::read_to_string(&path).expect("read shader"),
        };
        match naga::front::wgsl::parse_str(&src) {
            Err(e) => failures.push(format!("{name}: parse: {}", e.emit_to_string(&src))),
            Ok(module) => {
                let mut v = naga::valid::Validator::new(
                    naga::valid::ValidationFlags::all(),
                    naga::valid::Capabilities::all(),
                );
                if let Err(e) = v.validate(&module) {
                    failures.push(format!("{name}: validate: {}", e.emit_to_string(&src)));
                }
            }
        }
        checked += 1;
    }
    assert!(checked >= 5, "expected engine shaders, found {checked}");
    assert!(failures.is_empty(), "invalid WGSL:\n{}", failures.join("\n"));
}
