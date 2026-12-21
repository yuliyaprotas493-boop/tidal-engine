import bpy
import math
import os
import sys
import json
import random
import struct
from mathutils import Vector, Matrix, Euler

ROOT = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", ".."))
OUT_DIR = os.path.join(ROOT, "experience", "assets", "models")
PREVIEW_DIR = os.path.join(OUT_DIR, "previews")
RAW_DIR = os.path.join(__import__("tempfile").gettempdir(), "m18_model_renders")
os.makedirs(OUT_DIR, exist_ok=True)
os.makedirs(PREVIEW_DIR, exist_ok=True)
os.makedirs(RAW_DIR, exist_ok=True)

ITEMS = [a for a in sys.argv[sys.argv.index("--") + 1:]] if "--" in sys.argv else []
if not ITEMS:
    ITEMS = ["M01", "M02", "M03", "M04", "M05", "M06", "M07", "M08", "M09", "M10"]

PALETTE = {
    # wood / buildings
    "wood_dark": ("#3a2a1f", 0.0, 0.88),
    "wood_mid": ("#66503b", 0.0, 0.86),
    "wood_grey": ("#7d7466", 0.0, 0.9),
    "wood_weathered": ("#979084", 0.0, 0.92),
    "wood_light": ("#aa9273", 0.0, 0.86),
    "barn_red": ("#8a2b21", 0.0, 0.88),
    "barn_red_dark": ("#682018", 0.0, 0.9),
    "barn_red_light": ("#a23a2a", 0.0, 0.86),
    "barn_red_faded": ("#9b5c4e", 0.0, 0.93),
    "roof_grey": ("#7e8688", 0.0, 0.8),
    "roof_dark": ("#4a5052", 0.0, 0.86),
    "roof_patch": ("#8f9493", 0.0, 0.85),
    "trim_white": ("#d9d6ca", 0.0, 0.8),
    "door_dark": ("#2c2119", 0.0, 0.9),
    "glass_dark": ("#18232a", 0.0, 0.3),
    "stone_grey": ("#8c8a83", 0.0, 0.92),
    "metal_dark": ("#1d2122", 0.4, 0.48),
    "metal_grey": ("#596063", 0.5, 0.45),
    "scope_olive": ("#404c36", 0.1, 0.62),
    "scope_lens": ("#131c20", 0.1, 0.18),
    "thermos": ("#a5a7a4", 0.7, 0.35),
    "book_green": ("#3f5338", 0.0, 0.85),
    # birds
    "goose_black": ("#161819", 0.0, 0.8),
    "goose_white": ("#e4e2d9", 0.0, 0.82),
    "goose_grey": ("#8e9597", 0.0, 0.82),
    "goose_grey_dark": ("#5d6467", 0.0, 0.84),
    "goose_grey_light": ("#a9afb0", 0.0, 0.82),
    "goose_grey_a": ("#7c8486", 0.0, 0.84),
    "goose_grey_dark_a": ("#4e5558", 0.0, 0.86),
    "goose_grey_b": ("#8f9799", 0.0, 0.82),
    "goose_grey_dark_b": ("#5e6568", 0.0, 0.84),
    "goose_grey_c": ("#a2a9ab", 0.0, 0.8),
    "goose_grey_dark_c": ("#6f777a", 0.0, 0.82),
    "goose_brown": ("#7e7663", 0.0, 0.84),
    "goose_brown_dark": ("#5b5445", 0.0, 0.86),
    "goose_brown_light": ("#9a9079", 0.0, 0.82),
    "goose_bill_orange": ("#cf8230", 0.0, 0.65),
    "goose_bill_dark": ("#222324", 0.0, 0.6),
    "goose_leg_dark": ("#2a2b28", 0.0, 0.75),
    # trees
    "birch_bark_white": ("#d8d5c9", 0.0, 0.86),
    "birch_bark_dark": ("#2f302c", 0.0, 0.9),
    "birch_leaf_bright": ("#a9b845", 0.0, 0.86),
    "birch_leaf_mid": ("#899f3b", 0.0, 0.86),
    "birch_leaf_gold": ("#c4b34b", 0.0, 0.86),
    "birch_leaf_light": ("#c3ce67", 0.0, 0.86),
    "birch_twig": ("#6d5a49", 0.0, 0.88),
    "pine_bark_upper": ("#a26b3f", 0.0, 0.86),
    "pine_bark_lower": ("#685a4b", 0.0, 0.9),
    "pine_needle": ("#365439", 0.0, 0.86),
    "pine_needle_dark": ("#243e2b", 0.0, 0.88),
    "pine_needle_light": ("#4b6b46", 0.0, 0.86),
    "spruce_needle": ("#20392a", 0.0, 0.88),
    "spruce_needle_dark": ("#162b20", 0.0, 0.9),
    "spruce_needle_light": ("#2e5038", 0.0, 0.86),
    "spruce_bark": ("#54453a", 0.0, 0.9),
    "alder_bark": ("#625b52", 0.0, 0.9),
    "alder_leaf": ("#7c8c6e", 0.0, 0.86),
    "alder_leaf_light": ("#96a682", 0.0, 0.86),
    "alder_leaf_dark": ("#64745a", 0.0, 0.88),
    "preview_ground": ("#777b6d", 0.0, 0.95),
}


def srgb_hex(h):
    h = h.lstrip("#")
    return tuple(int(h[i:i + 2], 16) / 255.0 for i in (0, 2, 4))


def to_linear(c):
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def get_mat(key):
    m = bpy.data.materials.get(key)
    if m:
        return m
    hexc, metal, rough = PALETTE.get(key, ("#808080", 0.0, 0.85))
    r, g, b = srgb_hex(hexc)
    m = bpy.data.materials.new(key)
    m.use_nodes = True
    bsdf = m.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (to_linear(r), to_linear(g), to_linear(b), 1.0)
    bsdf.inputs["Roughness"].default_value = rough
    bsdf.inputs["Metallic"].default_value = metal
    m.diffuse_color = (to_linear(r), to_linear(g), to_linear(b), 1.0)
    return m


class MB:
    def __init__(self):
        self.v = []
        self.f = []
        self.m = []
        self.sm = []
        self.vg = []
        self.current_group = None

    def add_verts(self, pts):
        base = len(self.v)
        for p in pts:
            self.v.append((float(p[0]), float(p[1]), float(p[2])))
            self.vg.append(self.current_group)
        return list(range(base, base + len(pts)))

    def face(self, idx, mat, smooth=False):
        self.f.append(tuple(idx))
        self.m.append(mat)
        self.sm.append(smooth)

    def face_pts(self, pts, mat, smooth=False):
        idx = self.add_verts(pts)
        self.face(idx, mat, smooth)

    def box(self, center, size, mat, euler=None, rot_matrix=None):
        sx, sy, sz = size[0] / 2.0, size[1] / 2.0, size[2] / 2.0
        local = [
            (-sx, -sy, -sz), (sx, -sy, -sz), (sx, sy, -sz), (-sx, sy, -sz),
            (-sx, -sy, sz), (sx, -sy, sz), (sx, sy, sz), (-sx, sy, sz),
        ]
        if rot_matrix is not None:
            R = rot_matrix
        elif euler is not None:
            R = Euler(euler, "XYZ").to_matrix()
        else:
            R = None
        pts = []
        c = Vector(center)
        for p in local:
            v = Vector(p)
            if R is not None:
                v = R @ v
            pts.append(v + c)
        idx = self.add_verts(pts)
        faces = [(0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (2, 3, 7, 6), (0, 4, 7, 3), (1, 2, 6, 5)]
        for f in faces:
            self.face([idx[i] for i in f], mat, False)

    def beam(self, p0, p1, width, depth, mat):
        p0 = Vector(p0); p1 = Vector(p1)
        d = p1 - p0
        if d.length < 1e-6:
            return
        R = d.normalized().to_track_quat("Z", "Y").to_matrix()
        self.box((p0 + p1) / 2.0, (width, depth, d.length), mat, rot_matrix=R)

    def cylinder(self, p0, p1, r0, r1, segs, mat, cap0=True, cap1=True, smooth=True):
        p0 = Vector(p0); p1 = Vector(p1)
        axis = p1 - p0
        if axis.length < 1e-6:
            return
        axis.normalize()
        if abs(axis.z) < 0.95:
            u = axis.cross(Vector((0, 0, 1))).normalized()
        else:
            u = axis.cross(Vector((1, 0, 0))).normalized()
        v = axis.cross(u).normalized()
        rings = []
        for p, r in ((p0, r0), (p1, r1)):
            ring = []
            for i in range(segs):
                a = 2 * math.pi * i / segs
                ring.append(p + (u * math.cos(a) + v * math.sin(a)) * r)
            rings.append(ring)
        i0 = self.add_verts(rings[0])
        i1 = self.add_verts(rings[1])
        for i in range(segs):
            j = (i + 1) % segs
            self.face([i0[i], i0[j], i1[j], i1[i]], mat, smooth)
        if cap0:
            c0 = self.add_verts([p0])[0]
            for i in range(segs):
                j = (i + 1) % segs
                self.face([c0, i0[j], i0[i]], mat, False)
        if cap1:
            c1 = self.add_verts([p1])[0]
            for i in range(segs):
                j = (i + 1) % segs
                self.face([c1, i1[i], i1[j]], mat, False)

    def cone(self, base, r, segs, mat, tip_offset=(0, 0, 1.0)):
        b = Vector(base)
        tip = b + Vector(tip_offset)
        self.cylinder(b, tip, r, max(0.001, r * 0.02), segs, mat, cap0=True, cap1=False, smooth=True)

    def ellipsoid(self, center, radii, segs, rings, mat, smooth=True):
        c = Vector(center)
        rx, ry, rz = radii
        top = c + Vector((0, 0, rz))
        bot = c + Vector((0, 0, -rz))
        ring_idx = []
        for j in range(1, rings + 1):
            phi = math.pi / 2.0 - math.pi * j / (rings + 1.0)
            cp = math.cos(phi); sp = math.sin(phi)
            pts = []
            for i in range(segs):
                th = 2 * math.pi * i / segs
                pts.append(c + Vector((rx * cp * math.cos(th), ry * cp * math.sin(th), rz * sp)))
            ring_idx.append(self.add_verts(pts))
        it = self.add_verts([top])[0]
        ib = self.add_verts([bot])[0]
        for i in range(segs):
            j = (i + 1) % segs
            self.face([it, ring_idx[0][i], ring_idx[0][j]], mat, smooth)
            self.face([ib, ring_idx[-1][j], ring_idx[-1][i]], mat, smooth)
        for r in range(len(ring_idx) - 1):
            a = ring_idx[r]; b = ring_idx[r + 1]
            for i in range(segs):
                j = (i + 1) % segs
                self.face([a[i], b[i], b[j], a[j]], mat, smooth)


def make_object(name, mb, loc=(0, 0, 0)):
    mesh = bpy.data.meshes.new(name + "_mesh")
    mesh.from_pydata(mb.v, [], mb.f)
    mesh.update()
    mat_keys = []
    for k in mb.m:
        if k not in mat_keys:
            mat_keys.append(k)
    for k in mat_keys:
        mesh.materials.append(get_mat(k))
    mat_index = {k: i for i, k in enumerate(mat_keys)}
    for i, poly in enumerate(mesh.polygons):
        poly.material_index = mat_index[mb.m[i]]
        poly.use_smooth = mb.sm[i]
    mesh.update()
    mesh.calc_loop_triangles()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    obj.location = loc
    # vertex groups
    groups = {}
    for vi, g in enumerate(mb.vg):
        if g:
            groups.setdefault(g, []).append(vi)
    for g, inds in groups.items():
        vg = obj.vertex_groups.new(name=g)
        vg.add(inds, 1.0, "REPLACE")
    return obj


def make_root(name, children):
    root = bpy.data.objects.new(name, None)
    root.empty_display_type = "PLAIN_AXES"
    bpy.context.collection.objects.link(root)
    for c in children:
        c.parent = root
    return root


def purge_objects():
    for o in list(bpy.data.objects):
        bpy.data.objects.remove(o, do_unlink=True)
    for m in list(bpy.data.meshes):
        if m.users == 0:
            bpy.data.meshes.remove(m)
    for a in list(bpy.data.armatures):
        if a.users == 0:
            bpy.data.armatures.remove(a)


def export_glb(filepath, objects, animated=False, shared=True):
    bpy.ops.object.select_all(action="DESELECT")
    for o in objects:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objects[0]
    kwargs = dict(
        filepath=filepath,
        export_format="GLB",
        use_selection=True,
        export_yup=True,
        export_apply=not shared,
        export_materials="EXPORT",
        export_cameras=False,
        export_lights=False,
        export_animations=animated,
    )
    if animated:
        kwargs.update(
            export_animation_mode="NLA_TRACKS",
            export_nla_strips=True,
            export_optimize_animation_size=True,
            export_apply=False,
        )
    bpy.ops.export_scene.gltf(**kwargs)


def mesh_stats(obj):
    mesh = obj.data
    mesh.calc_loop_triangles()
    tris = len(mesh.loop_triangles)
    xs = [v.co.x for v in mesh.vertices]; ys = [v.co.y for v in mesh.vertices]; zs = [v.co.z for v in mesh.vertices]
    dims = (max(xs) - min(xs), max(ys) - min(ys), max(zs) - min(zs))
    return tris, tuple(round(d, 3) for d in dims)


def glb_json(path):
    with open(path, "rb") as f:
        data = f.read()
    if len(data) < 20:
        return {}
    clen, ctype = struct.unpack("<II", data[12:20])
    return json.loads(data[20:20 + clen].decode("utf-8"))


# ---------------- PREVIEW RENDER ----------------
def compute_world_bbox(objects):
    bpy.context.view_layer.update()
    mn = Vector((1e9, 1e9, 1e9)); mx = Vector((-1e9, -1e9, -1e9))
    for o in objects:
        if o.type != "MESH":
            continue
        for v in o.data.vertices:
            p = o.matrix_world @ v.co
            for i in range(3):
                mn[i] = min(mn[i], p[i]); mx[i] = max(mx[i], p[i])
    return mn, mx


def setup_preview_world():
    scene = bpy.context.scene
    scene.world = bpy.data.worlds.get("PreviewWorld") or bpy.data.worlds.new("PreviewWorld")
    scene.world.use_nodes = True
    bg = scene.world.node_tree.nodes.get("Background")
    bg.inputs[0].default_value = (0.62, 0.69, 0.78, 1.0)
    bg.inputs[1].default_value = 0.9
    scene.view_settings.view_transform = "Standard"
    scene.view_settings.look = "None"
    scene.view_settings.exposure = 0.0
    scene.view_settings.gamma = 1.0
    scene.render.engine = "BLENDER_EEVEE"
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "PNG"
    scene.render.film_transparent = False
    if hasattr(scene, "eevee") and hasattr(scene.eevee, "taa_render_samples"):
        scene.eevee.taa_render_samples = 16


def add_preview_stage(bbox_min, bbox_max, ground_z=0.0):
    mn, mx = bbox_min, bbox_max
    span = max(mx.x - mn.x, mx.y - mn.y, mx.z - mn.z, 1.0)
    # ground (large so orthographic backdrop is seamless)
    gm = MB()
    s = 400.0
    gm.face_pts([(-s, -s, ground_z), (s, -s, ground_z), (s, s, ground_z), (-s, s, ground_z)], "preview_ground", False)
    gobj = make_object("_preview_ground", gm)
    # sun key
    sun_data = bpy.data.lights.new("_preview_sun", "SUN")
    sun_data.energy = 3.0
    sun_data.angle = math.radians(12)
    sun = bpy.data.objects.new("_preview_sun", sun_data)
    bpy.context.collection.objects.link(sun)
    sun.rotation_euler = (math.radians(52), 0.0, math.radians(-38))
    # fill sun
    fill_data = bpy.data.lights.new("_preview_fill", "SUN")
    fill_data.energy = 1.1
    fill = bpy.data.objects.new("_preview_fill", fill_data)
    bpy.context.collection.objects.link(fill)
    fill.rotation_euler = (math.radians(65), 0.0, math.radians(140))
    # camera
    cam_data = bpy.data.cameras.new("_preview_cam")
    cam_data.type = "ORTHO"
    cam_data.sensor_fit = "HORIZONTAL"
    cam = bpy.data.objects.new("_preview_cam", cam_data)
    bpy.context.collection.objects.link(cam)
    bpy.context.scene.camera = cam
    return [gobj, sun, fill, cam], cam, span


def render_three_views(item_key, vkey, bbox_min, bbox_max, ground_z, panel_w=480, panel_h=480):
    stage, cam, span = add_preview_stage(bbox_min, bbox_max, ground_z)
    center = Vector(((bbox_min.x + bbox_max.x) / 2.0, (bbox_min.y + bbox_max.y) / 2.0, (bbox_min.z + bbox_max.z) / 2.0))
    wx = bbox_max.x - bbox_min.x; wy = bbox_max.y - bbox_min.y; wz = bbox_max.z - bbox_min.z
    scene = bpy.context.scene
    scene.render.resolution_x = panel_w
    scene.render.resolution_y = panel_h
    D = max(wx, wy, wz, 1.0) * 3.0 + 12.0
    elev = math.radians(9.0)
    front_loc = center + Vector((0.0, -D * math.cos(elev), D * math.sin(elev)))
    side_loc = center + Vector((D * math.cos(elev), 0.0, D * math.sin(elev)))
    top_loc = center + Vector((0.0, 0.0, D))
    def look(loc):
        return (center - loc).to_track_quat("-Z", "Y").to_euler()
    aspect = panel_w / float(panel_h)
    def fit_scale(proj_w, proj_h):
        return max(proj_w, proj_h * aspect) * 1.12
    views = [
        ("front", front_loc, look(front_loc), fit_scale(wx, wz)),
        ("side", side_loc, look(side_loc), fit_scale(wy, wz)),
        ("top", top_loc, (0.0, 0.0, 0.0), fit_scale(wx, wy)),
    ]
    paths = []
    for name, loc, rot, oscale in views:
        cam.location = loc
        cam.rotation_euler = rot
        cam.data.ortho_scale = max(oscale, 0.4)
        out = os.path.join(RAW_DIR, f"{item_key}_{vkey}_{name}.png")
        scene.render.filepath = out
        bpy.ops.render.render(write_still=True)
        paths.append(out)
    for o in stage:
        bpy.data.objects.remove(o, do_unlink=True)
    return paths


# ---------------- M01 BARNACLE GOOSE ----------------
def build_goose_mb(lod, pose, tint_key):
    mb = MB()
    seg = 12 if lod == 0 else 6
    rings = 8 if lod == 0 else 4
    grey = {"a": "goose_grey_a", "b": "goose_grey_b", "c": "goose_grey_c"}[tint_key]
    grey_d = {"a": "goose_grey_dark_a", "b": "goose_grey_dark_b", "c": "goose_grey_dark_c"}[tint_key]
    # body, belly, chest
    mb.ellipsoid((0, 0.02, 0.02), (0.125, 0.30, 0.14), seg, rings, grey)
    mb.ellipsoid((0, 0.00, -0.035), (0.116, 0.27, 0.115), seg, rings, "goose_white")
    mb.ellipsoid((0, -0.235, 0.02), (0.105, 0.09, 0.13), seg, rings, "goose_black")
    # folded wings
    for s in (-1, 1):
        mb.ellipsoid((s * 0.106, 0.06, 0.03), (0.045, 0.24, 0.105), seg, rings, grey_d)
    # tail
    mb.ellipsoid((0, 0.335, 0.005), (0.07, 0.095, 0.038), seg if lod == 0 else 5, rings if lod == 0 else 3, "goose_black")
    if lod == 0:
        mb.box((0, 0.385, 0.005), (0.12, 0.075, 0.022), "goose_black")
    # neck + head
    if pose == "Standing":
        pts = [(0, -0.27, 0.06), (0, -0.30, 0.16), (0, -0.28, 0.26), (0, -0.30, 0.34)]
    elif pose == "Foraging":
        pts = [(0, -0.27, 0.04), (0, -0.36, -0.08), (0, -0.405, -0.21), (0, -0.41, -0.315)]
    else:  # Alert
        pts = [(0, -0.26, 0.08), (0, -0.27, 0.21), (0, -0.25, 0.35), (0, -0.27, 0.47)]
    radii = [0.068, 0.058, 0.050, 0.044]
    nseg = 9 if lod == 0 else 5
    for i in range(3):
        mb.cylinder(pts[i], pts[i + 1], radii[i], radii[i + 1], nseg, "goose_black")
    hx, hy, hz = pts[-1][0], pts[-1][1], pts[-1][2]
    # head: white face base with black crown/nape
    mb.ellipsoid((hx, hy - 0.015, hz + 0.005), (0.056, 0.070, 0.058), seg if lod == 0 else 6, rings if lod == 0 else 4, "goose_white")
    mb.ellipsoid((hx, hy + 0.012, hz + 0.030), (0.059, 0.062, 0.045), seg if lod == 0 else 6, rings if lod == 0 else 4, "goose_black")
    # bill
    mb.cylinder((hx, hy - 0.070, hz + 0.0), (hx, hy - 0.160, hz - 0.015), 0.026, 0.006, 6, "goose_bill_dark", cap0=False, cap1=True)
    if lod == 0:
        for s in (-1, 1):
            mb.ellipsoid((s * 0.049, hy - 0.032, hz + 0.016), (0.009, 0.009, 0.009), 6, 4, "goose_black")
    # legs and feet (origin = body centre, feet at z=-0.36)
    for s in (-1, 1):
        mb.cylinder((s * 0.060, -0.015, -0.075), (s * 0.062, 0.0, -0.355), 0.016, 0.012, 6 if lod == 0 else 4, "goose_leg_dark")
        if lod == 0:
            mb.box((s * 0.062, -0.035, -0.352), (0.05, 0.095, 0.015), "goose_leg_dark")
        else:
            mb.face_pts([(s * 0.062 - 0.025, -0.08, -0.36), (s * 0.062 + 0.025, -0.08, -0.36), (s * 0.062, 0.0, -0.36)], "goose_leg_dark")
    scale_mb(mb, 0.76)  # standing overall length ~0.68 m, foraging ~0.76 m (list: 0.65 m)
    return mb


def build_m01(lod):
    variants = [("Standing", -1.3, "b"), ("Foraging", 0.0, "a"), ("Alert", 1.3, "c")]
    objs = []
    stats = {}
    for pose, x, tint in variants:
        mb = build_goose_mb(lod, pose, tint)
        name = f"BarnacleGoose_{pose}"
        obj = make_object(name, mb, (x, 0, 0))
        objs.append(obj)
        tris, dims = mesh_stats(obj)
        stats[pose] = {"tris": tris, "size_m": dims}
    root = make_root(f"M01_BarnacleGoose_LOD{lod}", objs)
    return [root] + objs, stats, objs


# ---------------- M02 WHITE-FRONTED GOOSE (RIGGED) ----------------
def build_wfg_mb(lod):
    mb = MB()
    seg = 12 if lod == 0 else 6
    rings = 8 if lod == 0 else 4
    nseg = 10 if lod == 0 else 6
    # body (overall length 0.75 m incl. bill & tail; wingspan 1.60 m)
    mb.current_group = "body"
    mb.ellipsoid((0, 0.03, 0.0), (0.118, 0.220, 0.122), seg, rings, "goose_brown")
    # white tail band + dark tail
    mb.ellipsoid((0, 0.205, 0.005), (0.066, 0.048, 0.038), seg if lod == 0 else 6, rings if lod == 0 else 3, "goose_white")
    mb.current_group = "tail"
    mb.ellipsoid((0, 0.278, 0.005), (0.048, 0.080, 0.026), seg if lod == 0 else 5, rings if lod == 0 else 3, "goose_brown_dark")
    # black belly bars
    mb.current_group = "body"
    if lod == 0:
        for yy in (-0.085, 0.005, 0.095):
            mb.box((0, yy, -0.100), (0.15, 0.026, 0.016), "goose_black")
    else:
        mb.box((0, 0.005, -0.100), (0.15, 0.070, 0.016), "goose_black")
    # neck + head
    mb.current_group = "neck"
    mb.cylinder((0, -0.150, 0.032), (0, -0.262, 0.064), 0.049, 0.040, nseg, "goose_brown")
    mb.ellipsoid((0, -0.288, 0.070), (0.049, 0.060, 0.051), seg if lod == 0 else 6, rings if lod == 0 else 4, "goose_brown")
    # white forehead patch
    mb.ellipsoid((0, -0.332, 0.094), (0.034, 0.026, 0.023), seg if lod == 0 else 6, 4, "goose_white")
    # orange bill
    mb.cylinder((0, -0.338, 0.067), (0, -0.402, 0.057), 0.020, 0.006, 6, "goose_bill_orange", cap0=False, cap1=True)
    if lod == 0:
        for s in (-1, 1):
            mb.ellipsoid((s * 0.042, -0.307, 0.086), (0.0075, 0.0075, 0.0075), 6, 3, "goose_black")
    # orange trailing legs
    mb.current_group = "body"
    for s in (-1, 1):
        mb.cylinder((s * 0.050, 0.085, -0.052), (s * 0.055, 0.270, -0.074), 0.011, 0.008, 6 if lod == 0 else 4, "goose_bill_orange")
        if lod == 0:
            mb.box((s * 0.055, 0.292, -0.074), (0.042, 0.065, 0.010), "goose_bill_orange")
    # wings (spread along X, facing -Y)
    for s, gname in ((-1, "wing.L"), (1, "wing.R")):
        mb.current_group = gname
        ts = [0.0, 0.28, 0.56, 0.82, 1.0] if lod == 0 else [0.0, 0.50, 1.0]
        stations = []
        for t in ts:
            x = s * (0.075 + 0.725 * t)
            yle = -0.115 + 0.130 * t
            yte = 0.130 - 0.055 * t
            z = 0.022 + 0.014 * t
            stations.append((x, yle, yte, z))
        top_idx = []
        bot_idx = []
        th = 0.012
        for (x, yle, yte, z) in stations:
            top = mb.add_verts([(x, yle, z + th), (x, yte, z + th)])
            bot = mb.add_verts([(x, yle, z - th), (x, yte, z - th)])
            top_idx.append(top); bot_idx.append(bot)
        for k in range(len(stations) - 1):
            mat = "goose_brown" if k < len(stations) - 2 else "goose_brown_dark"
            if lod == 0 and k >= 2:
                mat = "goose_brown_dark"
            a_t, b_t = top_idx[k], top_idx[k + 1]
            a_b, b_b = bot_idx[k], bot_idx[k + 1]
            # top face outward +Z or -Z depending on s; ensure using order and check both
            if s > 0:
                mb.face([a_t[0], a_t[1], b_t[1], b_t[0]], mat, False)
                mb.face([a_b[0], b_b[0], b_b[1], a_b[1]], mat, False)
                mb.face([a_t[0], b_t[0], b_b[0], a_b[0]], "goose_brown_dark", False)
                mb.face([a_t[1], a_b[1], b_b[1], b_t[1]], "goose_white" if k >= len(stations) - 2 else "goose_brown_dark", False)
            else:
                mb.face([a_t[1], a_t[0], b_t[0], b_t[1]], mat, False)
                mb.face([a_b[1], b_b[1], b_b[0], a_b[0]], mat, False)
                mb.face([a_t[1], b_t[1], b_b[1], a_b[1]], "goose_brown_dark", False)
                mb.face([a_t[0], a_b[0], b_b[0], b_t[0]], "goose_white" if k >= len(stations) - 2 else "goose_brown_dark", False)
        # tip cap
        mb.face([top_idx[-1][0], top_idx[-1][1], bot_idx[-1][1], bot_idx[-1][0]], "goose_brown_dark", False)
        mb.face([top_idx[0][0], bot_idx[0][0], bot_idx[0][1], top_idx[0][1]], "goose_brown", False)
    return mb


def make_armature(name, loc=(0, 0, 0)):
    arm_data = bpy.data.armatures.new(name + "_arm")
    arm = bpy.data.objects.new(name, arm_data)
    bpy.context.collection.objects.link(arm)
    arm.location = loc
    bpy.context.view_layer.objects.active = arm
    bpy.ops.object.mode_set(mode="EDIT")
    eb = arm_data.edit_bones
    def bone(n, head, tail, parent=None):
        b = eb.new(n)
        b.head = head; b.tail = tail
        if parent:
            b.parent = eb[parent]
        return b
    bone("root", (0, 0.04, 0.0), (0, 0.04, 0.12))
    bone("body", (0, 0.16, 0.0), (0, -0.08, 0.0), "root")
    bone("neck", (0, -0.15, 0.03), (0, -0.28, 0.065), "body")
    bone("tail", (0, 0.17, 0.0), (0, 0.33, 0.01), "body")
    bone("wing.L", (-0.07, 0.0, 0.025), (-0.80, 0.03, 0.035), "body")
    bone("wing.R", (0.07, 0.0, 0.025), (0.80, 0.03, 0.035), "body")
    bpy.ops.object.mode_set(mode="OBJECT")
    for pb in arm.pose.bones:
        pb.rotation_mode = "XYZ"
    return arm


def ensure_m02_actions(arm):
    names = ["Flap", "Glide", "Turn"]
    existing = {n: bpy.data.actions.get(n) for n in names}
    if all(existing.values()):
        # attach existing actions to NLA tracks
        if not arm.animation_data:
            arm.animation_data_create()
        for n in names:
            act = existing[n]
            tr = arm.animation_data.nla_tracks.new()
            tr.name = n
            tr.strips.new(n, int(act.frame_range[0]), act)
        arm.animation_data.action = None
        return
    arm.animation_data_create()
    def create(name, keys_fn):
        act = bpy.data.actions.new(name)
        act.use_fake_user = True
        arm.animation_data.action = act
        keys_fn()
        arm.animation_data.action = None
        tr = arm.animation_data.nla_tracks.new()
        tr.name = name
        tr.strips.new(name, int(act.frame_range[0]), act)
        return act
    def key(pb, frame, rot=None, loc=None):
        if rot is not None:
            pb.rotation_euler = rot
            pb.keyframe_insert(data_path="rotation_euler", frame=frame)
        if loc is not None:
            pb.location = loc
            pb.keyframe_insert(data_path="location", frame=frame)
    pb = arm.pose.bones
    def flap():
        frames = [(1, 0.50), (7, -0.42), (13, 0.50), (19, -0.42), (25, 0.50)]
        for f, ang in frames:
            key(pb["wing.L"], f, (ang, 0.0, 0.0))
            key(pb["wing.R"], f, (ang, 0.0, 0.0))
            key(pb["neck"], f, (0.05 if ang > 0 else 0.10, 0.0, 0.0))
            key(pb["body"], f, (0.0, 0.0, 0.0))
    def glide():
        for f, ang in [(1, 0.10), (13, 0.16), (25, 0.10)]:
            key(pb["wing.L"], f, (ang, 0.0, 0.0))
            key(pb["wing.R"], f, (ang, 0.0, 0.0))
            key(pb["body"], f, (0.0, 0.03 if f == 13 else 0.0, 0.0))
            key(pb["neck"], f, (0.03, 0.0, 0.0))
    def turn():
        for f, wl, wr, roll, yaw in [(1, 0.10, 0.42, 0.22, -0.25), (13, -0.10, 0.55, -0.22, 0.25), (25, 0.10, 0.42, 0.22, -0.25)]:
            key(pb["wing.L"], f, (wl, 0.0, 0.0))
            key(pb["wing.R"], f, (wr, 0.0, 0.0))
            key(pb["body"], f, (0.0, roll, 0.0))
            key(pb["root"], f, (0.0, yaw, 0.0))
    create("Flap", flap)
    create("Glide", glide)
    create("Turn", turn)


def build_m02(lod):
    mb = build_wfg_mb(lod)
    mesh_obj = make_object(f"WhiteFrontedGoose_LOD{lod}", mb, (0, 0, 0))
    arm = make_armature(f"WhiteFrontedGoose_Rig_LOD{lod}", (0, 0, 0))
    mesh_obj.parent = arm
    mod = mesh_obj.modifiers.new("Armature", "ARMATURE")
    mod.object = arm
    ensure_m02_actions(arm)
    root = make_root(f"M02_WhiteFrontedGoose_LOD{lod}", [arm, mesh_obj])
    tris, dims = mesh_stats(mesh_obj)
    stats = {"WhiteFrontedGoose": {"tris": tris, "size_m": dims, "animations": ["Flap", "Glide", "Turn"]}}
    return [root, arm, mesh_obj], stats, [root, arm, mesh_obj]


# ---------------- M03 40-GOOSE FLOCK ----------------
def build_flock_bird_mb(lod, phase):
    mb = MB()
    seg = 8 if lod == 0 else 4
    rings = 5 if lod == 0 else 2
    ang = {0: 0.42, 1: 0.0, 2: -0.34}[phase]
    # body, black neck/chest, white cheek, grey back
    mb.ellipsoid((0, 0.02, 0.0), (0.11, 0.25, 0.10), seg, rings, "goose_grey")
    mb.ellipsoid((0, -0.18, 0.02), (0.085, 0.10, 0.09), seg, rings, "goose_black")
    mb.cylinder((0, -0.20, 0.03), (0, -0.36, 0.05), 0.045, 0.036, 6 if lod == 0 else 4, "goose_black")
    mb.ellipsoid((0, -0.385, 0.052), (0.045, 0.06, 0.045), seg if lod == 0 else 4, rings if lod == 0 else 2, "goose_white")
    mb.ellipsoid((0, -0.368, 0.078), (0.048, 0.052, 0.038), seg if lod == 0 else 4, rings if lod == 0 else 2, "goose_black")
    mb.cylinder((0, -0.43, 0.05), (0, -0.49, 0.045), 0.018, 0.005, 5, "goose_bill_dark", cap0=False)
    # tail
    mb.cone((0, 0.24, 0.0), 0.05, 5, "goose_black", tip_offset=(0, 0.16, 0.005))
    # wings, swept & raised/lowered by phase
    for s in (-1, 1):
        ts = [0.0, 0.5, 1.0] if lod == 0 else [0.0, 1.0]
        stations = []
        for t in ts:
            x = s * (0.07 + 0.70 * t)
            yle = -0.11 + 0.15 * t
            yte = 0.13 - 0.06 * t
            z = 0.015 + abs(x) * math.sin(ang) * 0.85
            stations.append((x, yle, yte, z))
        top_idx = []; bot_idx = []
        for (x, yle, yte, z) in stations:
            top_idx.append(mb.add_verts([(x, yle, z + 0.008), (x, yte, z + 0.008)]))
            bot_idx.append(mb.add_verts([(x, yle, z - 0.008), (x, yte, z - 0.008)]))
        for k in range(len(stations) - 1):
            mat = "goose_grey_dark" if k == len(stations) - 2 else "goose_grey"
            a_t, b_t = top_idx[k], top_idx[k + 1]
            a_b, b_b = bot_idx[k], bot_idx[k + 1]
            if s > 0:
                mb.face([a_t[0], a_t[1], b_t[1], b_t[0]], mat)
                mb.face([a_b[0], b_b[0], b_b[1], a_b[1]], mat)
                mb.face([a_t[0], b_t[0], b_b[0], a_b[0]], "goose_grey_dark")
                mb.face([a_t[1], a_b[1], b_b[1], b_t[1]], "goose_grey_dark")
            else:
                mb.face([a_t[1], a_t[0], b_t[0], b_t[1]], mat)
                mb.face([a_b[1], b_b[1], b_b[0], a_b[0]], mat)
                mb.face([a_t[1], b_t[1], b_b[1], a_b[1]], "goose_grey_dark")
                mb.face([a_t[0], a_b[0], b_b[0], b_t[0]], "goose_grey_dark")
    return mb


def build_m03(lod):
    # three shared wing-phase meshes, 40 linked objects in a 60m-wide V/loose formation at 9-18m height
    rng = random.Random(3104)
    meshes = []
    for phase in range(3):
        mb = build_flock_bird_mb(lod, phase)
        mesh = bpy.data.meshes.new(f"FlockBirdPhase{phase}_LOD{lod}_mesh")
        mesh.from_pydata(mb.v, [], mb.f)
        mesh.update()
        mat_keys = []
        for k in mb.m:
            if k not in mat_keys:
                mat_keys.append(k)
        for k in mat_keys:
            mesh.materials.append(get_mat(k))
        midx = {k: i for i, k in enumerate(mat_keys)}
        for i, poly in enumerate(mesh.polygons):
            poly.material_index = midx[mb.m[i]]
            poly.use_smooth = mb.sm[i]
        meshes.append(mesh)
    objs = []
    # V formation: leader + 19 pairs => 39; add one center follower => 40
    positions = [(0.0, 10.0, 13.5)]
    for i in range(1, 20):
        x = 1.55 * i
        y = 10.0 + 1.55 * i
        z = 13.5 + 0.25 * i
        positions.append((-x + rng.uniform(-0.45, 0.45), y + rng.uniform(-0.8, 0.8), z + rng.uniform(-0.45, 0.45)))
        positions.append((x + rng.uniform(-0.45, 0.45), y + rng.uniform(-0.8, 0.8), z + rng.uniform(-0.45, 0.45)))
    # keep exactly 40 (39 above + one trailing center)
    positions = positions[:39]
    positions.append((0.5, 44.0, 18.2))
    assert len(positions) == 40
    for i, (x, y, z) in enumerate(positions):
        phase = (i * 2 + (i // 3)) % 3
        mesh = meshes[phase]
        obj = bpy.data.objects.new(f"Goose_{i + 1:02d}", mesh)
        bpy.context.collection.objects.link(obj)
        # slight heading jitter, flying towards -Y (Blender default of our mesh)
        obj.location = (x, y - 24.0, z)  # centre formation around origin
        obj.rotation_euler = (rng.uniform(-0.08, 0.08), rng.uniform(-0.10, 0.10), rng.uniform(-0.16, 0.16))
        sc = rng.uniform(0.88, 1.10)
        obj.scale = (sc, sc, sc)
        objs.append(obj)
    root = make_root(f"M03_GooseFlock_LOD{lod}", objs)
    # stats: unique mesh tris & instanced total
    unique_tris = 0
    for mesh in meshes:
        mesh.calc_loop_triangles()
        unique_tris += len(mesh.loop_triangles)
    mesh0 = meshes[0]; mesh0.calc_loop_triangles()
    stats = {"Flock40": {"unique_mesh_count": 3, "unique_tris": unique_tris, "tris_per_bird": len(mesh0.loop_triangles),
                         "instanced_total_tris": sum(len(o.data.loop_triangles) for o in objs[:1]) * 40,
                         "span_m": [round(max(o.location.x for o in objs) - min(o.location.x for o in objs), 2),
                                    round(max(o.location.y for o in objs) - min(o.location.y for o in objs), 2),
                                    round(max(o.location.z for o in objs) - min(o.location.z for o in objs), 2)]}}
    return [root] + objs, stats, [root] + objs


# ---------------- M04 RED BARN ----------------
def build_barn_mb(lod, variant):
    mb = MB()
    W, D, wallH, ridgeH = 12.0, 7.0, 4.3, 7.1
    # foundation
    mb.box((0, 0, 0.14), (W + 0.25, D + 0.25, 0.28), "stone_grey")
    # interior dark backing (so missing planks read as dark interior)
    mb.box((0, 0, 0.28 + (wallH - 0.28) / 2), (W - 0.12, D - 0.12, wallH - 0.28), "door_dark")
    rng = random.Random(404 + variant * 37)
    if lod == 0:
        # vertical plank cladding on 4 walls
        plank_w = 0.33
        for face, length, y_or_x in (("front", W, ("y", -D / 2 - 0.045)), ("back", W, ("y", D / 2 + 0.045)),
                                      ("left", D, ("x", -W / 2 - 0.045)), ("right", D, ("x", W / 2 + 0.045))):
            n = int(length / plank_w)
            for i in range(n):
                cx = -length / 2 + (i + 0.5) * length / n
                missing = False
                mat = "barn_red" if (i + variant) % 5 else "barn_red_light"
                if variant == 1:
                    r = rng.random()
                    if r < 0.10: mat = "barn_red_faded"
                    elif r < 0.16: mat = "wood_weathered"
                    elif r < 0.20: missing = True
                elif variant == 2:
                    r = rng.random()
                    if r < 0.08: mat = "barn_red_dark"
                    elif r < 0.32: missing = True
                    elif r < 0.42: mat = "wood_weathered"
                    # collapse larger area on front-left
                    if face == "front" and -5.0 < cx < -2.0 and i % 3 != 0:
                        missing = True
                    if face == "left" and cx < -1.0 and i % 2 == 0:
                        missing = True
                if missing:
                    continue
                z0 = 0.28
                hplank = wallH - 0.28
                if face in ("front", "back"):
                    yy = y_or_x[1]
                    mb.box((cx, yy, z0 + hplank / 2), (length / n * 0.94, 0.075, hplank), mat)
                else:
                    xx = y_or_x[1]
                    mb.box((xx, cx, z0 + hplank / 2), (0.075, length / n * 0.94, hplank), mat)
        # gables (front/back triangles) as stacked planks or triangles
        for sx in (-1, 1):
            xg = sx * (W / 2 - 0.02)
            ntri = 10
            for i in range(ntri):
                # vertical strips under roof
                t0 = i / ntri; t1 = (i + 1) / ntri
                y0 = -D / 2 + t0 * D; y1 = -D / 2 + t1 * D
                h0 = wallH + (ridgeH - wallH) * (1 - abs(y0) / (D / 2))
                h1 = wallH + (ridgeH - wallH) * (1 - abs(y1) / (D / 2))
                if variant == 2 and abs(y0) < D * 0.22 and i % 2 == 0:
                    continue
                mat = "barn_red" if i % 3 else "barn_red_light"
                mb.face_pts([(xg, y0, wallH), (xg, y1, wallH), (xg, y1, h1 + 0.05), (xg, y0, h0 + 0.05)], mat, False)
    else:
        mb.box((0, 0, 0.28 + (wallH - 0.28) / 2), (W, D, wallH - 0.28), "barn_red")
        for sx in (-1, 1):
            xg = sx * (W / 2 + 0.01)
            pts = [(xg, -D / 2, wallH), (xg, D / 2, wallH), (xg, 0, ridgeH)]
            mb.face_pts(pts, "barn_red")
    # corner trim & eave trim
    for sx in (-1, 1):
        for sy in (-1, 1):
            if variant == 2 and sx == -1 and sy == -1:
                mb.box((sx * W / 2, sy * D / 2, 1.4), (0.16, 0.16, 2.2), "trim_white")
            else:
                mb.box((sx * W / 2, sy * D / 2, wallH / 2 + 0.12), (0.16, 0.16, wallH - 0.15), "trim_white")
    # front door (double, dark wood) and white frame, facing -Y
    door_z = 1.45
    mb.box((-1.2, -D / 2 - 0.10, door_z), (2.2, 0.08, 2.5), "trim_white")
    mb.box((-1.2, -D / 2 - 0.15, door_z), (1.9, 0.06, 2.25), "door_dark")
    mb.box((-1.2, -D / 2 - 0.19, door_z), (0.06, 0.03, 2.25), "wood_grey")
    if variant == 2:
        # hanging door panel askew
        mb.box((-2.35, -D / 2 - 0.28, 1.35), (0.1, 0.05, 2.1), "door_dark", euler=(0.0, 0.45, 0.15))
    # front gable window
    if variant != 2:
        mb.box((1.8, -D / 2 - 0.10, wallH + 1.05), (1.05, 0.07, 0.95), "trim_white")
        mb.box((1.8, -D / 2 - 0.15, wallH + 1.05), (0.78, 0.05, 0.68), "glass_dark")
        mb.box((1.8, -D / 2 - 0.19, wallH + 1.05), (0.05, 0.04, 0.68), "trim_white")
        mb.box((1.8, -D / 2 - 0.19, wallH + 1.05), (0.78, 0.04, 0.05), "trim_white")
    else:
        mb.box((1.8, -D / 2 - 0.10, wallH + 1.05), (1.05, 0.07, 0.95), "wood_grey", euler=(0.0, 0.25, 0.0))
    # side door/window
    mb.box((W / 2 + 0.09, -1.2, 1.8), (0.06, 1.35, 1.1), "trim_white")
    mb.box((W / 2 + 0.13, -1.2, 1.8), (0.05, 1.05, 0.82), "glass_dark")
    # roof: two slopes, split into 3 segments along X for damage variant
    # slope y goes from ridge (0, ridgeH) to eave (sy*3.9, wallH-0.05)
    slope_len = math.hypot(D / 2 + 0.45, ridgeH - wallH + 0.15)
    slope_ang = math.atan2(ridgeH - wallH + 0.15, D / 2 + 0.45)
    segs_x = [(-W / 2 - 0.35, -W / 6), (-W / 6, W / 6), (W / 6, W / 2 + 0.35)]
    for sy in (-1, 1):
        for si, (x0, x1) in enumerate(segs_x):
            if variant == 2 and sy == -1 and si == 1:
                # missing roof panel, expose rafters
                for rr in range(4):
                    xx = x0 + (rr + 0.5) * (x1 - x0) / 4
                    p_ridge = Vector((xx, sy * 0.0, ridgeH + 0.04))
                    p_eave = Vector((xx, sy * (D / 2 + 0.42), wallH - 0.02))
                    mb.beam(p_ridge, p_eave, 0.08, 0.10, "wood_mid")
                continue
            cxm = (x0 + x1) / 2.0
            cym = sy * (D / 2 + 0.45) / 2.0
            czm = (ridgeH + wallH - 0.05) / 2.0 + 0.05
            rot_x = -sy * slope_ang
            mat = "roof_grey" if not (variant == 1 and si == 2 and sy == 1) else "roof_patch"
            mb.box((cxm, cym, czm), (x1 - x0, slope_len, 0.12), mat, euler=(rot_x, 0.0, 0.0))
            # roof ribs / corrugation
            nrib = 3 if lod == 0 else 2
            for rr in range(nrib):
                xr = x0 + (rr + 0.5) * (x1 - x0) / nrib
                mb.box((xr, cym, czm + 0.08), (0.07, slope_len * 0.98, 0.045), "roof_dark", euler=(rot_x, 0.0, 0.0))
    # ridge cap
    if variant != 2:
        mb.box((0, 0, ridgeH + 0.08), (W + 0.6, 0.30, 0.16), "roof_dark")
    else:
        mb.box((-3.3, 0, ridgeH + 0.08), (W / 2, 0.30, 0.16), "roof_dark")
        mb.box((3.8, 0.2, ridgeH + 0.02), (W / 3, 0.28, 0.16), "roof_dark", euler=(0.0, 0.08, 0.05))
    return mb


def build_m04(lod):
    variants = [("V1_Intact", -17.0), ("V2_Weathered", 0.0), ("V3_Dilapidated", 17.0)]
    objs = []; stats = {}
    for vname, x in variants:
        variant = int(vname[1]) - 1
        mb = build_barn_mb(lod, variant)
        obj = make_object(f"RedBarn_{vname}", mb, (x, 0, 0))
        objs.append(obj)
        tris, dims = mesh_stats(obj)
        stats[vname] = {"tris": tris, "size_m": dims}
    root = make_root(f"M04_RedBarn_LOD{lod}", objs)
    return [root] + objs, stats, objs


# ---------------- M05 OBSERVATION SHED + SCOPE ----------------
def build_shed_mb(lod):
    mb = MB()
    W, D, H = 4.0, 3.0, 2.65
    # floor deck
    mb.box((0, 0, 0.09), (W, D, 0.18), "wood_dark")
    if lod == 0:
        for i in range(7):
            mb.box((-W / 2 + (i + 0.5) * W / 7, 0, 0.19), (W / 7 * 0.93, D * 0.98, 0.03), "wood_mid")
    # corner posts
    for sx in (-1, 1):
        for sy in (-1, 1):
            mb.box((sx * (W / 2 - 0.08), sy * (D / 2 - 0.08), H / 2), (0.16, 0.16, H), "wood_dark")
    # front sill and header
    mb.box((0, -D / 2 + 0.06, 0.42), (W, 0.12, 0.30), "wood_dark")
    mb.box((0, -D / 2 + 0.06, H - 0.12), (W + 0.1, 0.12, 0.20), "wood_dark")
    # side walls with planks
    for sx in (-1, 1):
        x = sx * (W / 2 - 0.04)
        if lod == 0:
            n = 7
            for i in range(n):
                yy = -D / 2 + (i + 0.5) * D / n
                mb.box((x, yy, 1.35), (0.09, D / n * 0.9, 2.02), "wood_grey" if (i + (0 if sx < 0 else 2)) % 4 else "wood_mid")
        else:
            mb.box((x, 0, 1.35), (0.10, D, 2.02), "wood_grey")
    # back wall with viewing slot (opening z 1.15..1.98)
    yb = D / 2 - 0.05
    mb.box((0, yb, 0.67), (W - 0.24, 0.10, 1.0), "wood_grey")
    mb.box((0, yb, 2.31), (W - 0.24, 0.10, 0.62), "wood_grey")
    for sx in (-1, 1):
        mb.box((sx * (W / 2 - 0.32), yb, 1.55), (0.5, 0.10, 0.9), "wood_grey")
    if lod == 0:
        for i in range(10):
            xx = -W / 2 + 0.35 + i * (W - 0.7) / 9
            mb.box((xx, yb + 0.06, 0.67), (0.07, 0.04, 0.98), "wood_dark")
        for i in range(10):
            xx = -W / 2 + 0.35 + i * (W - 0.7) / 9
            mb.box((xx, yb + 0.06, 2.31), (0.07, 0.04, 0.60), "wood_dark")
    # shelf under window
    mb.box((0, yb - 0.22, 1.08), (W - 0.5, 0.42, 0.06), "wood_mid")
    # roof: low two-slope roof
    roof_z = H + 0.04
    ridge_z = H + 0.48
    slope_len = math.hypot(D / 2 + 0.35, ridge_z - roof_z)
    ang = math.atan2(ridge_z - roof_z, D / 2 + 0.35)
    for sy in (-1, 1):
        mb.box((0, sy * (D / 2 + 0.35) / 2, (ridge_z + roof_z) / 2), (W + 0.55, slope_len, 0.10), "roof_dark", euler=(-sy * ang, 0.0, 0.0))
        if lod == 0:
            for xx in (-1.5, 0.0, 1.5):
                mb.beam((xx, 0.0, ridge_z - 0.08), (xx, sy * (D / 2 + 0.3), roof_z - 0.06), 0.07, 0.10, "wood_mid")
    mb.box((0, 0, ridge_z + 0.04), (W + 0.6, 0.16, 0.10), "roof_grey")
    # scope on tripod inside, left of centre, angled front-left
    tx, ty = -0.95, -0.55
    hub_z = 1.27
    yaw = math.radians(-34.0)
    cyaw, syaw = math.cos(yaw), math.sin(yaw)
    def rotp(v):
        dx = v[0] - tx; dy = v[1] - ty
        return Vector((tx + dx * cyaw - dy * syaw, ty + dx * syaw + dy * cyaw, v[2]))
    # tripod legs
    for k in range(3):
        a = 2 * math.pi * k / 3 + math.pi / 6
        foot = rotp((tx + 0.38 * math.cos(a), ty + 0.38 * math.sin(a), 0.21))
        mb.cylinder(foot, (tx, ty, hub_z), 0.020, 0.024, 6 if lod == 0 else 4, "metal_dark")
    mb.cylinder((tx, ty, hub_z - 0.04), (tx, ty, hub_z + 0.13), 0.035, 0.030, 6 if lod == 0 else 4, "metal_dark")
    # tripod head
    mb.box((tx, ty, hub_z + 0.15), (0.14, 0.12, 0.08), "metal_dark")
    # scope tube pointing front-left, slightly down
    p0 = rotp((tx, ty + 0.29, hub_z + 0.24))
    p1 = rotp((tx, ty - 0.45, hub_z + 0.15))
    mb.cylinder(p0, p1, 0.062, 0.086, 12 if lod == 0 else 7, "scope_olive")
    # objective hood + glass
    p1b = rotp((tx, ty - 0.53, hub_z + 0.14))
    mb.cylinder(p1, p1b, 0.093, 0.096, 12 if lod == 0 else 7, "metal_dark", cap0=False, cap1=False)
    mb.cylinder(p1b, rotp((tx, ty - 0.545, hub_z + 0.137)), 0.088, 0.088, 12 if lod == 0 else 7, "scope_lens", cap0=False, cap1=True)
    # eyepiece angled up/back
    pe = p0 + Vector((0.03, 0.10, 0.075))
    mb.cylinder(p0, pe, 0.036, 0.043, 8 if lod == 0 else 5, "metal_dark")
    mb.cylinder(pe, pe + Vector((0.02, 0.055, 0.045)), 0.042, 0.046, 8 if lod == 0 else 5, "metal_dark")
    if lod == 0:
        # focus wheel + mount
        mb.cylinder(rotp((tx + 0.05, ty, hub_z + 0.27)), rotp((tx + 0.13, ty, hub_z + 0.27)), 0.06, 0.06, 10, "metal_grey")
        mb.box((tx, ty, hub_z + 0.22), (0.06, 0.10, 0.14), "metal_dark")
    # thermos + notebook on shelf (ref detail, LOD0 only)
    if lod == 0:
        mb.cylinder((1.38, 1.05, 1.11), (1.38, 1.05, 1.40), 0.075, 0.075, 10, "thermos")
        mb.cylinder((1.38, 1.05, 1.40), (1.38, 1.05, 1.47), 0.055, 0.050, 10, "metal_grey")
        mb.box((0.75, 0.98, 1.125), (0.36, 0.26, 0.025), "book_green", euler=(0.0, 0.0, 0.12))
    return mb


def build_m05(lod):
    mb = build_shed_mb(lod)
    obj = make_object(f"ObservationShedScope_LOD{lod}", mb, (0, 0, 0))
    root = make_root(f"M05_ObservationShedScope_LOD{lod}", [obj])
    tris, dims = mesh_stats(obj)
    stats = {"ObservationShedScope": {"tris": tris, "size_m": dims}}
    return [root, obj], stats, [root, obj]


# ---------------- M06 BIRDWATCHING TOWER ----------------
def build_tower_mb(lod):
    mb = MB()
    # legs slightly splayed
    for sx in (-1, 1):
        for sy in (-1, 1):
            mb.cylinder((sx * 1.85, sy * 1.85, 0.0), (sx * 1.45, sy * 1.45, 5.0), 0.15, 0.12, 8 if lod == 0 else 4, "wood_grey")
    # horizontal braces (+ X braces on LOD0)
    if lod == 0:
        for z in (1.5, 3.2):
            for sy in (-1, 1):
                mb.beam((-1.8, sy * 1.78, z), (1.8, sy * 1.78, z), 0.10, 0.12, "wood_mid")
            for sx in (-1, 1):
                mb.beam((sx * 1.78, -1.8, z), (sx * 1.78, 1.8, z), 0.10, 0.12, "wood_mid")
        for sy in (-1, 1):
            mb.beam((-1.75, sy * 1.75, 0.3), (1.55, sy * 1.55, 3.1), 0.08, 0.08, "wood_grey")
            mb.beam((1.75, sy * 1.75, 0.3), (-1.55, sy * 1.55, 3.1), 0.08, 0.08, "wood_grey")
        for sx in (-1, 1):
            mb.beam((sx * 1.75, -1.75, 0.3), (sx * 1.55, 1.55, 3.1), 0.08, 0.08, "wood_grey")
            mb.beam((sx * 1.75, 1.75, 0.3), (sx * 1.55, -1.55, 3.1), 0.08, 0.08, "wood_grey")
    else:
        for sy in (-1, 1):
            mb.beam((-1.8, sy * 1.78, 2.3), (1.8, sy * 1.78, 2.3), 0.10, 0.12, "wood_mid")
        for sx in (-1, 1):
            mb.beam((sx * 1.78, -1.8, 2.3), (sx * 1.78, 1.8, 2.3), 0.10, 0.12, "wood_mid")
    # platform at z=5.0
    mb.box((0, 0, 5.05), (3.7, 3.7, 0.18), "wood_dark")
    if lod == 0:
        for i in range(8):
            yy = -1.5 + (i + 0.5) * 3.0 / 8
            mb.box((0, yy, 5.155), (3.6, 3.0 / 8 * 0.92, 0.035), "wood_mid")
        # joists and knee braces under platform
        for xx in (-1.15, 0.0, 1.15):
            mb.box((xx, 0, 4.92), (0.12, 3.7, 0.14), "wood_mid")
        for sx in (-1, 1):
            for sy in (-1, 1):
                mb.beam((sx * 1.55, sy * 1.55, 4.25), (sx * 1.55, sy * 1.55, 5.0), 0.09, 0.09, "wood_mid")
                mb.beam((sx * 1.55, sy * 1.55, 4.25), (sx * 1.85, sy * 1.85, 5.0), 0.09, 0.09, "wood_mid")
    # platform railing
    for sx in (-1, 1):
        for sy in (-1, 1):
            mb.box((sx * 1.72, sy * 1.72, 5.65), (0.09, 0.09, 1.1), "wood_grey")
    for sy in (-1, 1):
        mb.box((0, sy * 1.72, 6.18), (3.5, 0.08, 0.08), "wood_grey")
        if lod == 0:
            mb.box((0, sy * 1.72, 5.68), (3.5, 0.06, 0.06), "wood_grey")
    mb.box((-1.72, 0, 6.18), (0.08, 3.5, 0.08), "wood_grey")
    if lod == 0:
        mb.box((-1.72, 0, 5.68), (0.06, 3.5, 0.06), "wood_grey")
    for y0, y1 in [(-1.7, 0.05), (1.20, 1.7)]:
        mb.box((1.72, (y0 + y1) / 2, 6.18), (0.08, y1 - y0, 0.08), "wood_grey")
        if lod == 0:
            mb.box((1.72, (y0 + y1) / 2, 5.68), (0.06, y1 - y0, 0.06), "wood_grey")
    if lod == 0:
        # balusters
        for xx in (-1.15, -0.4, 0.4, 1.15):
            for sy in (-1, 1):
                mb.box((xx, sy * 1.72, 5.93), (0.045, 0.045, 0.46), "wood_grey")
        for yy in (-1.15, -0.4, 0.4, 1.15):
            mb.box((-1.72, yy, 5.93), (0.045, 0.045, 0.46), "wood_grey")
        for yy in (-0.8, -0.35, 1.45):
            mb.box((1.72, yy, 5.93), (0.045, 0.045, 0.46), "wood_grey")
    # stairs along +X side
    steps = 16 if lod == 0 else 6
    x0, x1 = 4.10, 1.86
    y0, y1 = 0.65, 0.65
    for i in range(steps):
        t = (i + 0.5) / steps
        x = x0 + (x1 - x0) * t
        z = 0.22 + (5.0 - 0.22) * t
        mb.box((x, y0 + 0.15, z), ((x0 - x1) / steps * 1.05, 0.95, 0.06), "wood_weathered")
    for yy in (y0 - 0.45, y0 + 0.55):
        mb.beam((x0, yy, 0.15), (x1, yy, 5.0), 0.10, 0.22, "wood_mid")
    if lod == 0:
        for yy in (y0 - 0.52, y0 + 0.62):
            for i in range(0, steps + 1, 4):
                t = i / steps
                x = x0 + (x1 - x0) * t
                z = 0.22 + (5.0 - 0.22) * t
                mb.box((x, yy, z + 0.48), (0.06, 0.06, 1.0), "wood_grey")
            mb.beam((x0, yy, 1.1), (x1, yy, 5.95), 0.06, 0.06, "wood_grey")
    # roof posts
    for sx in (-1, 1):
        for sy in (-1, 1):
            mb.box((sx * 1.35, sy * 1.35, 6.75), (0.12, 0.12, 2.1), "wood_grey")
    # eave slab + pyramid roof
    mb.box((0, 0, 7.85), (4.3, 4.3, 0.10), "roof_dark")
    base = 2.15
    apex = (0, 0, 9.2)
    corners = [(-base, -base, 7.9), (base, -base, 7.9), (base, base, 7.9), (-base, base, 7.9)]
    for i in range(4):
        a = corners[i]; b = corners[(i + 1) % 4]
        mb.face_pts([a, b, apex], "roof_dark")
        mb.face_pts([b, a, apex], "roof_dark")
    return mb


def build_m06(lod):
    mb = build_tower_mb(lod)
    obj = make_object(f"BirdwatchingTower_LOD{lod}", mb, (0, 0, 0))
    root = make_root(f"M06_BirdwatchingTower_LOD{lod}", [obj])
    tris, dims = mesh_stats(obj)
    stats = {"BirdwatchingTower": {"tris": tris, "size_m": dims}}
    return [root, obj], stats, [root, obj]


def scale_mb(mb, factor):
    mb.v = [(x * factor, y * factor, z * factor) for (x, y, z) in mb.v]


def fit_mb_height(mb, target_h):
    zmax = max(v[2] for v in mb.v)
    zmin = min(v[2] for v in mb.v)
    h = max(1e-6, zmax - zmin)
    f = target_h / h
    mb.v = [(x * f, y * f, (z - zmin) * f) for (x, y, z) in mb.v]


# ---------------- M07 BIRCH (5) ----------------
def build_birch_mb(lod, v):
    specs = [
        dict(h=12.4, R=0.155, lean=0.12, bend=0.16, twin=False, nbr=4, spread=1.0, cw=1.02, ch=1.30, leaf="birch_leaf_bright"),
        dict(h=13.9, R=0.175, lean=-0.10, bend=-0.25, twin=True, nbr=4, spread=1.10, cw=1.08, ch=1.35, leaf="birch_leaf_mid"),
        dict(h=15.3, R=0.195, lean=0.85, bend=0.36, twin=False, nbr=5, spread=1.22, cw=1.18, ch=1.42, leaf="birch_leaf_bright"),
        dict(h=16.8, R=0.215, lean=0.0, bend=-0.20, twin=False, nbr=6, spread=1.48, cw=1.28, ch=1.52, leaf="birch_leaf_gold"),
        dict(h=17.9, R=0.180, lean=-0.32, bend=0.50, twin=False, nbr=4, spread=0.92, cw=0.94, ch=1.28, leaf="birch_leaf_light"),
    ][v]
    mb = MB()
    R = specs["R"]
    seg = 8 if lod == 0 else 5
    nsec = 6 if lod == 0 else 3
    cseg = 8 if lod == 0 else 5
    cring = 5 if lod == 0 else 3

    def path_point(path, t):
        ft = t * (len(path) - 1)
        i = min(int(ft), len(path) - 2)
        f = ft - i
        return path[i].lerp(path[i + 1], f)

    def make_path(height, lean0, bend, bx=0.0, by=0.0):
        pts = []
        for i in range(nsec + 1):
            t = i / nsec
            z = height * t
            x = bx + lean0 * (t ** 1.5) + bend * math.sin(t * math.pi) * 0.5
            y = by + bend * 0.30 * math.sin(t * math.pi * 1.2)
            pts.append(Vector((x, y, z)))
        return pts

    def add_stem(path, base_r, nbr, seed, branch_scale=1.0, trunk_top=1.0):
        # trunk sections (white with occasional dark section near the base)
        top_n = max(1, int(round(nsec * trunk_top)))
        for i in range(top_n):
            t0 = i / nsec; t1 = (i + 1) / nsec
            p0 = path_point(path, t0); p1 = path_point(path, t1)
            r0 = base_r * (1 - 0.76 * t0); r1 = base_r * (1 - 0.76 * t1)
            mb.cylinder(p0, p1, r0, r1, seg, "birch_bark_white", cap0=(i == 0), cap1=False)
        # dark birch bands (short dark collar cylinders)
        band_ts = [0.10, 0.24, 0.37, 0.50, 0.63] if lod == 0 else [0.22, 0.55]
        for bi, bt in enumerate(band_ts):
            if bt > trunk_top * 0.95:
                continue
            p = path_point(path, bt)
            p2 = path_point(path, min(1.0, bt + 0.018))
            rloc = base_r * (1 - 0.76 * bt) * 1.04
            mb.cylinder(p - (p2 - p).normalized() * 0.05, p + (p2 - p).normalized() * 0.05, rloc, rloc, seg, "birch_bark_dark", cap0=False, cap1=False)
        # branches + canopy clusters
        bcount = nbr if lod == 0 else max(1, nbr - 2)
        clusters = []
        for bi in range(bcount):
            t = (0.60 + 0.36 * (bi / max(1, bcount - 1)) if bcount > 1 else 0.82) * trunk_top
            t = min(t, 0.98 * trunk_top)
            p0 = path_point(path, t)
            ang = seed * 1.7 + bi * 2.38
            ln = (1.45 + 0.55 * ((bi + seed) % 3) / 2.0) * branch_scale * specs["spread"]
            rise = 0.85 + 0.35 * ((bi + 1) % 2)
            p1 = p0 + Vector((math.cos(ang) * ln, math.sin(ang) * ln, rise))
            mb.cylinder(p0, p1, max(0.032, base_r * 0.22), 0.014, 6 if lod == 0 else 4, "birch_bark_white" if bi % 3 else "birch_twig", cap0=False, cap1=False)
            if lod == 0 and bi % 2 == 0:
                a2 = ang + 0.7
                p2 = p0 + Vector((math.cos(a2) * ln * 0.7, math.sin(a2) * ln * 0.7, rise * 0.8))
                mb.cylinder(p0, p2, 0.026, 0.010, 5, "birch_twig", cap0=False, cap1=False)
            clusters.append((p1 + Vector((0, 0, 0.28)), (bi + seed) % 3))
        # top cluster
        top_pt = path_point(path, min(1.0, trunk_top)) + Vector((0, 0, 0.55))
        clusters.append((top_pt, (seed + 1) % 3))
        for ci, (center, cm) in enumerate(clusters):
            cw = specs["cw"] * branch_scale * (0.86 + 0.22 * ((ci + seed) % 3) / 2.0)
            ch = specs["ch"] * branch_scale * (0.84 + 0.26 * ((ci + 2 + seed) % 3) / 2.0)
            leaf = specs["leaf"]
            if cm == 1:
                leaf = "birch_leaf_mid" if leaf != "birch_leaf_mid" else "birch_leaf_bright"
            elif cm == 2:
                leaf = "birch_leaf_gold" if leaf not in ("birch_leaf_gold", "birch_leaf_light") else "birch_leaf_bright"
            mb.ellipsoid(center, (cw, cw * (0.86 + 0.08 * (ci % 2)), ch), cseg, cring, leaf)
            # secondary leaf lobe to break the smooth ellipsoid silhouette (LOD0, every other cluster)
            if lod == 0 and ci % 2 == 0:
                a2 = ci * 2.3 + seed * 0.9
                c2 = center + Vector((math.cos(a2) * cw * 0.62, math.sin(a2) * cw * 0.55, 0.16 * ch))
                leaf2 = "birch_leaf_light" if leaf in ("birch_leaf_bright", "birch_leaf_mid") else "birch_leaf_bright"
                mb.ellipsoid(c2, (cw * 0.64, cw * 0.58, ch * 0.64), cseg, cring, leaf2)

    H0 = specs["h"] * 0.99
    main = make_path(H0, specs["lean"], specs["bend"])
    add_stem(main, R, specs["nbr"], v, 1.0, 1.0)
    if specs["twin"]:
        second = make_path(H0 * 0.80, -0.42, -0.18, bx=0.30, by=0.16)
        add_stem(second, R * 0.62, max(2, specs["nbr"] - 1), v + 3, 0.85, 0.95)
    fit_mb_height(mb, specs["h"])
    return mb


def build_m07(lod):
    variants = ["V1_TallSlim", "V2_TwinStem", "V3_Leaning", "V4_BroadCrown", "V5_CurvedSparse"]
    spacing = 6.2
    objs = []; stats = {}
    for i, vname in enumerate(variants):
        mb = build_birch_mb(lod, i)
        x = (i - 2) * spacing
        obj = make_object(f"Birch_{vname}", mb, (x, 0, 0))
        objs.append(obj)
        tris, dims = mesh_stats(obj)
        stats[vname] = {"tris": tris, "size_m": dims}
    root = make_root(f"M07_Birch_LOD{lod}", objs)
    return [root] + objs, stats, objs


# ---------------- M08 SCOTS PINE (5) ----------------
def build_pine_mb(lod, v):
    specs = [
        dict(h=15.0, R=0.19, lean=0.08, bend=0.10, npads=7, spread=0.92, pad_r=1.65, pad_h=0.60, bare=0.45, mat="pine_needle"),
        dict(h=16.8, R=0.21, lean=-0.45, bend=0.35, npads=8, spread=1.05, pad_r=1.85, pad_h=0.62, bare=0.42, mat="pine_needle_dark"),
        dict(h=18.8, R=0.235, lean=0.12, bend=0.30, npads=8, spread=1.00, pad_r=1.95, pad_h=0.68, bare=0.50, mat="pine_needle"),
        dict(h=20.5, R=0.265, lean=0.40, bend=0.15, npads=9, spread=1.14, pad_r=2.15, pad_h=0.72, bare=0.46, mat="pine_needle_light"),
        dict(h=22.0, R=0.285, lean=-0.20, bend=0.22, npads=10, spread=1.22, pad_r=2.25, pad_h=0.75, bare=0.52, mat="pine_needle_dark"),
    ][v]
    mb = MB()
    H = specs["h"] * 0.86; R = specs["R"]
    seg = 8 if lod == 0 else 5
    nsec = 6 if lod == 0 else 3
    pts = [Vector((specs["lean"] * (i / nsec) ** 1.5 + specs["bend"] * math.sin(i / nsec * math.pi) * 0.45,
                   0.12 * math.sin(i / nsec * math.pi), H * i / nsec)) for i in range(nsec + 1)]
    def path_point(t):
        ft = max(0.0, min(0.9999, t)) * nsec
        i = int(ft); f = ft - i
        return pts[i].lerp(pts[i + 1], f)
    # trunk: grey-brown lower, orange-red upper
    for i in range(nsec):
        r0 = R * (1 - 0.70 * i / nsec); r1 = R * (1 - 0.70 * (i + 1) / nsec)
        mat = "pine_bark_lower" if i < int(nsec * 0.42) else "pine_bark_upper"
        mb.cylinder(pts[i], pts[i + 1], r0, r1, seg, mat, cap0=(i == 0), cap1=False)
    # dead lower branch stubs
    if lod == 0:
        for bi in range(4):
            p0 = path_point(0.22 + 0.075 * bi)
            ang = bi * 2.25 + v * 0.8
            ln = 1.0 + 0.35 * (bi % 2)
            p1 = p0 + Vector((math.cos(ang) * ln, math.sin(ang) * ln, 0.22 + 0.1 * (bi % 2)))
            mb.cylinder(p0, p1, 0.05, 0.014, 5, "pine_bark_lower", cap0=False, cap1=False)
    # crown umbrella pads
    npads = specs["npads"] if lod == 0 else max(4, specs["npads"] // 2)
    cseg = 9 if lod == 0 else 6
    cring = 5 if lod == 0 else 3
    pads = []
    start_t = 1.0 - specs["bare"]
    for pi in range(npads):
        fr = pi / max(1, npads - 1)
        t = start_t + (0.96 - start_t) * fr
        base = path_point(t)
        ang = pi * 2.42 + v * 0.65
        # outer pads lower, upper pads closer to axis
        radf = (0.45 + 0.70 * (1 - 0.45 * fr)) * (0.82 + 0.28 * ((pi + v) % 3) / 2.0)
        off = Vector((math.cos(ang), math.sin(ang), 0)) * (specs["pad_r"] * radf * specs["spread"])
        center = base + off + Vector((0, 0, 0.30 + 0.35 * ((pi + 1) % 2)))
        pads.append((base, center, pi, fr, ang))
    for (base, center, pi, fr, ang) in pads:
        pr = specs["pad_r"] * (0.78 + 0.26 * ((pi + 2 * v) % 3) / 2.0) * (1.04 - 0.16 * fr)
        ph = specs["pad_h"] * (0.90 + 0.22 * ((pi + 1) % 3) / 2.0)
        mat = specs["mat"]
        if pi % 3 == 1:
            mat = "pine_needle_dark" if specs["mat"] != "pine_needle_dark" else "pine_needle"
        elif pi % 3 == 2:
            mat = "pine_needle_light" if specs["mat"] == "pine_needle" else "pine_needle_light"
        if lod == 0 and pi % 2 == 0:
            mb.cylinder(base, center - Vector((0, 0, 0.12)), 0.060, 0.022, 5, "pine_bark_upper", cap0=False, cap1=False)
        mb.ellipsoid(center, (pr, pr * (0.84 + 0.10 * (pi % 2)), ph), cseg, cring, mat)
        # secondary lobe for irregular umbrella silhouette
        if lod == 0 and pi % 2 == 0:
            a2 = ang + 0.55
            c2 = center + Vector((math.cos(a2) * pr * 0.62, math.sin(a2) * pr * 0.62, 0.10))
            mb.ellipsoid(c2, (pr * 0.58, pr * 0.52, ph * 0.72), cseg, cring, "pine_needle_light" if specs["mat"] != "pine_needle_light" else specs["mat"])
    # top leader shoot + crown pad
    top = pts[-1]
    tip = top + Vector((0.12 * math.sin(v * 2.1), 0.04, 1.55))
    mb.cylinder(top, tip, 0.055, 0.010, 6 if lod == 0 else 4, "pine_bark_upper", cap0=False, cap1=True)
    mb.ellipsoid(tip + Vector((0, 0, 0.18)), (0.72, 0.68, 0.62), cseg, cring, specs["mat"])
    fit_mb_height(mb, specs["h"])
    return mb


def build_m08(lod):
    variants = ["V1_YoungStraight", "V2_LeaningWindswept", "V3_ForkedCrown", "V4_OldBroad", "V5_TallFlatTop"]
    spacing = 7.4
    objs = []; stats = {}
    for i, vname in enumerate(variants):
        mb = build_pine_mb(lod, i)
        x = (i - 2) * spacing
        obj = make_object(f"ScotsPine_{vname}", mb, (x, 0, 0))
        objs.append(obj)
        tris, dims = mesh_stats(obj)
        stats[vname] = {"tris": tris, "size_m": dims}
    root = make_root(f"M08_ScotsPine_LOD{lod}", objs)
    return [root] + objs, stats, objs


# ---------------- M09 NORWAY SPRUCE (5) ----------------
def build_spruce_mb(lod, v):
    specs = [
        dict(h=18.0, R=3.1, lean=0.0, tiers=9, droop=0.36, fullness=0.95, mat="spruce_needle"),
        dict(h=19.5, R=3.7, lean=0.12, tiers=10, droop=0.42, fullness=1.06, mat="spruce_needle_dark"),
        dict(h=21.0, R=3.3, lean=-0.15, tiers=10, droop=0.30, fullness=0.86, mat="spruce_needle_light"),
        dict(h=23.0, R=4.0, lean=0.08, tiers=11, droop=0.45, fullness=1.10, mat="spruce_needle"),
        dict(h=25.0, R=3.7, lean=-0.10, tiers=12, droop=0.38, fullness=0.98, mat="spruce_needle_dark"),
    ][v]
    mb = MB()
    H = specs["h"] * 0.92; R = specs["R"]
    lean_x = specs["lean"]
    seg_trunk = 8 if lod == 0 else 5
    tiers = specs["tiers"] if lod == 0 else max(5, specs["tiers"] // 2)
    sides = 11 if lod == 0 else 6
    start_z = 1.25
    top_base = H * 0.86
    spacing = (top_base - start_z) / max(1, tiers - 1)
    tier_h = spacing * 1.75
    # trunk
    mb.cylinder((0, 0, 0), (lean_x * 0.45, 0, H * 0.45), H * 0.030, H * 0.024, seg_trunk, "spruce_bark", cap0=True, cap1=False)
    mb.cylinder((lean_x * 0.45, 0, H * 0.45), (lean_x, 0, H * 0.94), H * 0.024, H * 0.008, seg_trunk, "spruce_bark", cap0=False, cap1=False)
    def tier_mat(ti):
        if specs["mat"] == "spruce_needle_dark":
            return "spruce_needle" if ti % 2 == 0 else "spruce_needle_dark"
        if specs["mat"] == "spruce_needle_light":
            return "spruce_needle_light" if ti % 2 == 0 else "spruce_needle"
        return ["spruce_needle", "spruce_needle_dark", "spruce_needle_light"][ti % 3]
    for ti in range(tiers):
        t = ti / max(1, tiers - 1)
        z = start_z + (top_base - start_z) * t
        xoff = lean_x * (z / H)
        tier_r = (R * ((1.0 - t) ** 0.82) + 0.30) * specs["fullness"] * (0.96 + 0.07 * ((ti + v) % 2))
        mat = tier_mat(ti)
        h_this = tier_h * (0.92 + 0.16 * ((ti + v) % 3) / 2.0)
        # main conical skirt
        mb.cylinder((xoff, 0, z), (xoff, 0, z + h_this), tier_r, 0.055, sides, mat, cap0=True, cap1=False, smooth=False)
        # drooping bough fringe around the skirt
        nb = 7 if lod == 0 else 4
        for bi in range(nb):
            ang = 2 * math.pi * bi / nb + ti * 0.55 + v * 0.32
            rr = tier_r * (0.88 + 0.13 * ((bi + ti) % 3) / 2.0)
            rootp = Vector((xoff + math.cos(ang) * rr * 0.52, math.sin(ang) * rr * 0.52, z + h_this * 0.26))
            droop_drop = 0.25 + tier_r * 0.14 * specs["droop"] / 0.38
            tip = Vector((xoff + math.cos(ang) * rr * 1.10, math.sin(ang) * rr * 1.10, z - 0.18 - 0.35 * ((bi + ti) % 2) * specs["droop"]))
            mb.cylinder(rootp, tip, 0.34 + tier_r * 0.045, 0.018, 5 if lod == 0 else 3, tier_mat(ti + 1), cap0=False, cap1=False, smooth=False)
    # top spire
    top_z = top_base + tier_h * 0.72
    mb.cylinder((lean_x, 0, top_base + tier_h * 0.2), (lean_x, 0, max(H * 1.0, top_z + 0.25)), 0.34, 0.01, 8 if lod == 0 else 5, specs["mat"], cap0=False, cap1=True)
    fit_mb_height(mb, specs["h"])
    return mb


def build_m09(lod):
    variants = ["V1_ClassicCone", "V2_TallDense", "V3_NarrowSparse", "V4_OldWide", "V5_GiantSpire"]
    spacing = 8.0
    objs = []; stats = {}
    for i, vname in enumerate(variants):
        mb = build_spruce_mb(lod, i)
        x = (i - 2) * spacing
        obj = make_object(f"NorwaySpruce_{vname}", mb, (x, 0, 0))
        objs.append(obj)
        tris, dims = mesh_stats(obj)
        stats[vname] = {"tris": tris, "size_m": dims}
    root = make_root(f"M09_NorwaySpruce_LOD{lod}", objs)
    return [root] + objs, stats, objs


# ---------------- M10 ALDER / WILLOW SHRUB (3) ----------------
def build_shrub_mb(lod, v):
    specs = [
        dict(h=5.7, stems=5, spread=1.7, leaf="alder_leaf", bark="alder_bark", leaf_r=0.75, dense=1.0),   # grey alder
        dict(h=4.8, stems=4, spread=1.2, leaf="alder_leaf_light", bark="alder_bark", leaf_r=0.60, dense=0.9), # willow
        dict(h=3.5, stems=6, spread=1.5, leaf="alder_leaf_dark", bark="alder_bark", leaf_r=0.55, dense=1.1),  # low shrub
    ][v]
    mb = MB()
    H = specs["h"]; stems = specs["stems"]
    seg = 7 if lod == 0 else 4
    if lod == 0:
        cseg = 6 if v == 2 else 7
        cring = 3 if v == 2 else 4
    else:
        cseg = 4
        cring = 2
    for si in range(stems):
        ang = 2 * math.pi * si / stems + v * 0.55
        lean = specs["spread"] * (0.55 + 0.3 * ((si + v) % 3) / 2.0)
        h = H * (0.72 + 0.28 * ((si * 2 + v) % 3) / 2.0)
        pts = []
        nseg = 3 if lod == 0 else 2
        for k in range(nseg + 1):
            t = k / nseg
            r = lean * (t ** 1.25)
            pts.append(Vector((math.cos(ang) * r, math.sin(ang) * r, h * t)))
        for k in range(nseg):
            r0 = 0.07 * (1 - 0.55 * k / nseg) * (0.8 + 0.1 * v)
            r1 = 0.07 * (1 - 0.55 * (k + 1) / nseg) * (0.8 + 0.1 * v)
            mb.cylinder(pts[k], pts[k + 1], r0, r1, seg, specs["bark"], cap0=(k == 0), cap1=False)
        # secondary twigs
        if lod == 0:
            ntw = 2 if v in (0, 2) else 3
        else:
            ntw = 1
        for ti in range(ntw):
            tt = 0.50 + 0.2 * ti
            idx = min(int(round(tt * nseg)), nseg)
            base = pts[idx]
            a2 = ang + 1.25 * (ti - (ntw - 1) / 2.0) + 0.4 * si
            ln = (1.0 + 0.3 * ((ti + si) % 2)) * (0.75 if v == 2 else 1.0)
            tip = base + Vector((math.cos(a2) * ln, math.sin(a2) * ln, 0.9 * ln))
            mb.cylinder(base, tip, 0.030, 0.010, 5 if lod == 0 else 3, specs["bark"], cap0=False, cap1=False)
            if lod == 0 or ti == 0:
                rr = specs["leaf_r"] * specs["dense"] * (0.80 + 0.22 * ((ti + si) % 3))
                mb.ellipsoid(tip + Vector((0, 0, 0.25)), (rr, rr * 0.82, rr * 0.70), cseg, cring, specs["leaf"] if (ti + si) % 3 else "alder_leaf_light")
        # top leaf mass
        rr = specs["leaf_r"] * specs["dense"] * (0.9 + 0.15 * (si % 2))
        mb.ellipsoid(pts[-1] + Vector((0, 0, 0.25)), (rr, rr * 0.85, rr * 0.78), cseg, cring, specs["leaf"])
    fit_mb_height(mb, specs["h"])
    return mb


def build_m10(lod):
    variants = ["V1_GreyAlderClump", "V2_UprightWillow", "V3_LowDenseShrub"]
    spacing = 4.2
    objs = []; stats = {}
    for i, vname in enumerate(variants):
        mb = build_shrub_mb(lod, i)
        x = (i - 1) * spacing
        obj = make_object(f"AlderWillowShrub_{vname}", mb, (x, 0, 0))
        objs.append(obj)
        tris, dims = mesh_stats(obj)
        stats[vname] = {"tris": tris, "size_m": dims}
    root = make_root(f"M10_AlderWillowShrub_LOD{lod}", objs)
    return [root] + objs, stats, objs


BUILDERS = {
    "M01": ("BarnacleGoose", build_m01, dict(panel=(500, 420), ground=-0.274)),
    "M02": ("WhiteFrontedGoose", build_m02, dict(panel=(520, 420), ground=-0.60)),
    "M03": ("GooseFlock", build_m03, dict(panel=(640, 420), ground=0.0)),
    "M04": ("RedBarn", build_m04, dict(panel=(640, 400), ground=0.0)),
    "M05": ("ObservationShedScope", build_m05, dict(panel=(520, 420), ground=0.0)),
    "M06": ("BirdwatchingTower", build_m06, dict(panel=(420, 560), ground=0.0)),
    "M07": ("Birch", build_m07, dict(panel=(560, 520), ground=0.0)),
    "M08": ("ScotsPine", build_m08, dict(panel=(560, 520), ground=0.0)),
    "M09": ("NorwaySpruce", build_m09, dict(panel=(560, 520), ground=0.0)),
    "M10": ("AlderWillowShrub", build_m10, dict(panel=(460, 440), ground=0.0)),
}


def main():
    # basic scene setup
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.object.delete(use_global=False)
    scene = bpy.context.scene
    scene.unit_settings.system = "METRIC"
    scene.unit_settings.scale_length = 1.0
    setup_preview_world()
    manifest_path = os.path.join(OUT_DIR, "manifest_M01-M10.json")
    manifest = {}
    if os.path.exists(manifest_path):
        try:
            manifest = json.load(open(manifest_path, "r", encoding="utf-8"))
        except Exception:
            manifest = {}
    for item in ITEMS:
        if item not in BUILDERS:
            continue
        en, builder, pv = BUILDERS[item]
        entry = {"item": item, "english": en, "files": {}, "variants": {}, "preview_rows": []}
        previous_preview_rows = []
        for lod in (0, 1):
            purge_objects()
            objects, stats, visual_objs = builder(lod)
            fname = f"粗模_{item}_{en}_LOD{lod}.glb"
            fpath = os.path.join(OUT_DIR, fname)
            animated = (item == "M02")
            export_glb(fpath, objects, animated=animated, shared=not animated)
            entry["files"][f"LOD{lod}"] = {"file": fname, "bytes": os.path.getsize(fpath)}
            entry["variants"][f"LOD{lod}"] = stats
            gj = glb_json(fpath)
            entry[f"glb_LOD{lod}"] = {
                "nodes": len(gj.get("nodes", [])),
                "meshes": len(gj.get("meshes", [])),
                "materials": len(gj.get("materials", [])),
                "animations": [a.get("name") for a in gj.get("animations", [])],
                "skins": len(gj.get("skins", [])),
            }
            print(f"BUILT {item} LOD{lod}: {os.path.getsize(fpath)} bytes; stats={json.dumps(stats)}; glb={entry[f'glb_LOD{lod}']}")
            if lod == 0:
                mesh_objs = [o for o in visual_objs if o.type == "MESH"]
                if item in ("M01", "M04", "M07", "M08", "M09", "M10"):
                    groups = [(f"v{i + 1}", o.name, [o]) for i, o in enumerate(mesh_objs)]
                else:
                    groups = [("all", f"{en}_{item}", mesh_objs)]
                for vkey, label, grp in groups:
                    for o in mesh_objs:
                        o.hide_render = o not in grp
                    bmin, bmax = compute_world_bbox(grp)
                    paths = render_three_views(item, vkey, bmin, bmax, pv["ground"], pv["panel"][0], pv["panel"][1])
                    previous_preview_rows.append({"key": vkey, "label": label, "panels": paths,
                                                  "bbox_m": [round(bmin.x, 3), round(bmin.y, 3), round(bmin.z, 3), round(bmax.x, 3), round(bmax.y, 3), round(bmax.z, 3)]})
                for o in mesh_objs:
                    o.hide_render = False
                if item == "M03":
                    # close-up previews of the three shared wing-phase bird meshes, one row each (not exported)
                    for o in mesh_objs:
                        o.hide_render = True
                    labels = {0: "WingPhase_Up", 1: "WingPhase_Level", 2: "WingPhase_Down"}
                    for k in range(3):
                        po = bpy.data.objects.new(f"_pv_flock_{k}", mesh_objs[k].data)
                        bpy.context.collection.objects.link(po)
                        po.location = (0.0, 0.0, 1.2)
                        bmin, bmax = compute_world_bbox([po])
                        paths = render_three_views(item, f"phase{k}", bmin, bmax, 0.0, pv["panel"][0], pv["panel"][1])
                        dname = mesh_objs[k].data.name
                        ph = 0 if "Phase0" in dname else (1 if "Phase1" in dname else 2)
                        previous_preview_rows.append({"key": f"phase{k}", "label": labels[ph], "panels": paths,
                                                      "bbox_m": [round(bmin.x, 3), round(bmin.y, 3), round(bmin.z, 3), round(bmax.x, 3), round(bmax.y, 3), round(bmax.z, 3)]})
                        bpy.data.objects.remove(po, do_unlink=True)
                    for o in mesh_objs:
                        o.hide_render = False
        entry["preview_rows"] = previous_preview_rows
        manifest[item] = entry
        with open(manifest_path, "w", encoding="utf-8") as f:
            json.dump(manifest, f, ensure_ascii=False, indent=2)
    print("DONE", ITEMS)


main()