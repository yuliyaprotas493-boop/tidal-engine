//! Every engine shader must parse and validate. A single unresolved identifier
//! makes the browser reject the whole module and silently drops that pipeline
//! (e.g. the entire terrain), so catch it here instead of on screen.

use std::fs;
use std::path::Path;

#[test]
fn all_engine_wgsl_shaders_validate() {
    let dir = Path::new(env!("CARGO_MANIFEST_DIR")).join("src/shaders");
    let mut checked = 0;
    let mut failures = Vec::new();
    for entry in fs::read_dir(&dir).expect("shader dir") {
        let path = entry.expect("dir entry").path();
        if path.extension().and_then(|e| e.to_str()) != Some("wgsl") {
            continue;
        }
        let src = fs::read_to_string(&path).expect("read shader");
        let name = path.file_name().unwrap().to_string_lossy().to_string();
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
