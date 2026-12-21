import bpy, sys, math, os
from mathutils import Vector
p = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "粗模_M02_WhiteFrontedGoose_LOD0.glb")
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=p)
print("OBJS", [(o.name, o.type, len(o.data.vertices) if o.type=='MESH' else 0, [g.name for g in o.vertex_groups] if o.type=='MESH' else []) for o in bpy.data.objects])
arm = [o for o in bpy.data.objects if o.type=="ARMATURE"][0]
mesh = max([o for o in bpy.data.objects if o.type=="MESH"], key=lambda o: len(o.data.vertices))
print("USE MESH", mesh.name, len(mesh.data.vertices), "mods", [(m.name, m.type, getattr(m,'object',None).name if getattr(m,'object',None) else None) for m in mesh.modifiers])
def bbox_at(act_name, frame):
    for t in arm.animation_data.nla_tracks:
        t.mute = True
    act = bpy.data.actions.get(act_name)
    arm.animation_data.action = act
    if hasattr(arm.animation_data, "action_slot") and act and len(act.slots):
        arm.animation_data.action_slot = act.slots[0]
    bpy.context.scene.frame_set(frame)
    dg = bpy.context.evaluated_depsgraph_get()
    ev = mesh.evaluated_get(dg)
    me = ev.to_mesh()
    zs = [ (ev.matrix_world @ v.co).z for v in me.vertices ]
    xs = [ (ev.matrix_world @ v.co).x for v in me.vertices ]
    ys = [ (ev.matrix_world @ v.co).y for v in me.vertices ]
    ev.to_mesh_clear()
    return round(min(zs),3), round(max(zs),3), round(min(xs),3), round(max(xs),3), round(min(ys),3), round(max(ys),3)
for an in ["Flap","Glide","Turn"]:
    for f in [1,7,13,19,25]:
        print(an, f, bbox_at(an, f))
