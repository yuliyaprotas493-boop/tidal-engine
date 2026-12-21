import bpy, pathlib, sys

assert bpy.app.background
assert len(list(pathlib.Path("models").glob("*.glb"))) == 9

for f in sorted(pathlib.Path("models").glob("*.glb")):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(f.absolute()))
    rigs = [a for a in bpy.data.objects if a.type == "ARMATURE"]
    print(
        "AUDIT",
        f.name,
        len(rigs),
        len(rigs[0].data.bones),
        len(bpy.data.actions),
        flush=True,
    )
    assert len(rigs) == 1 and len(bpy.data.actions) >= 3

    if "--save-editable" in sys.argv:
        dst = pathlib.Path("editable") / (f.stem + ".blend")
        dst.parent.mkdir(exist_ok=True)
        if not dst.exists():
            bpy.ops.wm.save_as_mainfile(filepath=str(dst.absolute()), compress=True)
