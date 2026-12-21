# -*- coding: utf-8 -*-
"""
R2-W6 (m23) rough-model generator: M14–M20 (Blender 5.3 headless).

Items M11–M13 already exist in the repo and are NOT regenerated here; this
script only writes/updates manifest entries for M14–M20, preserving every other
key in manifest_M11-M20.json.

Usage:
    blender -b --python build_m11_m20.py -- M14 M15 M16 M17 M18 M19 M20

All colours, sizes, densities and noise seeds below are VISUAL PARAMETERS
(geometry + vertex colour + baked AO), never measured survey data.
"""
import bpy
import math
import os
import sys
import json
import random
import struct
from mathutils import Vector, Euler

ROOT = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", ".."))
OUT_DIR = os.path.join(ROOT, "experience", "assets", "models")
RAW_DIR = os.path.join(OUT_DIR, "previews", "raw")
MANIFEST_PATH = os.path.join(OUT_DIR, "manifest_M11-M20.json")
os.makedirs(OUT_DIR, exist_ok=True)
os.makedirs(RAW_DIR, exist_ok=True)

ITEMS = [a for a in sys.argv[sys.argv.index("--") + 1:]] if "--" in sys.argv else [
    "M14", "M15", "M16", "M17", "M18", "M19", "M20"]

# ---------------------------------------------------------------------------
# Palette (hex sRGB, metallic, roughness) — visual parameters.
# ---------------------------------------------------------------------------
PALETTE = {
    # M14 peat bog tile
    "moss_green":   ("#55683a", 0.0, 0.95),
    "bog_dark":     ("#3a3326", 0.0, 0.95),
    "moss_red":     ("#6b4a3a", 0.0, 0.95),
    "moss_bright":  ("#7a8a45", 0.0, 0.95),
    "peat_dark":    ("#2c241c", 0.0, 0.98),
    "moss_gold":    ("#9a8a4a", 0.0, 0.95),
    "water_bog":    ("#4a5a52", 0.1, 0.35),
    # M15 cotton grass tuft
    "reed_green":   ("#5a7038", 0.0, 0.9),
    "cotton_white": ("#e8e6dc", 0.0, 0.95),
    "grass_olive":  ("#6a7440", 0.0, 0.92),
    "grass_dry":    ("#a89458", 0.0, 0.92),
    # M16 meadow microrelief
    "grass_yellow": ("#9aa44a", 0.0, 0.92),
    "grass_bright": ("#86a448", 0.0, 0.92),
    "grass_mid":    ("#66843a", 0.0, 0.92),
    "grass_green":  ("#557834", 0.0, 0.92),
    "grass_dark":   ("#4e6a30", 0.0, 0.94),
    "mud_wet":      ("#463826", 0.0, 0.9),
    "water_ditch":  ("#33423e", 0.1, 0.3),
    # M17 foreground ditch
    "mud_dark":     ("#2e2418", 0.0, 0.95),
    "mud_light":    ("#5c4c34", 0.0, 0.9),
    "puddle":       ("#5a6a64", 0.1, 0.25),
    "grass_mid":    ("#66843a", 0.0, 0.92),
    "straw":        ("#a08a52", 0.0, 0.92),
    "stone_dark":   ("#5a5852", 0.0, 0.95),
    "reed_dry":     ("#9a8a4e", 0.0, 0.9),
    # M18 muddy rut road
    "mud_mid":      ("#54422c", 0.0, 0.9),
    "stone_grey":   ("#8a8880", 0.0, 0.95),
    # M19 gravel road ditch
    "gravel_light": ("#9a9890", 0.0, 0.95),
    "gravel":       ("#807e76", 0.0, 0.95),
    "gravel_dark":  ("#66645e", 0.0, 0.95),
    "stone_light":  ("#a8a69e", 0.0, 0.95),
    # M20 duckboard trail
    "deck_grey":    ("#7a7468", 0.0, 0.9),
    "deck_worn":    ("#9a9284", 0.0, 0.9),
    "timber_wet":   ("#565048", 0.0, 0.92),
    "wood_grey":    ("#6a6458", 0.0, 0.9),
    "wood_dark":    ("#3e382e", 0.0, 0.94),
    # shared
    "preview_ground": ("#777b6d", 0.0, 0.95),
}


def srgb_hex(h):
    h = h.lstrip("#")
    return tuple(int(h[i:i + 2], 16) / 255.0 for i in (0, 2, 4))


def to_linear(c):
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def mat_linear(key):
    hexc, _, _ = PALETTE.get(key, ("#808080", 0.0, 0.85))
    r, g, b = srgb_hex(hexc)
    return (to_linear(r), to_linear(g), to_linear(b))


def get_mat(key):
    m = bpy.data.materials.get(key)
    if m:
        return m
    hexc, metal, rough = PALETTE.get(key, ("#808080", 0.0, 0.85))
    r, g, b = srgb_hex(hexc)
    m = bpy.data.materials.new(key)
    m.use_nodes = True
    bsdf = m.node_tree.nodes.get("Principled BSDF")
    if bsdf is not None:
        bsdf.inputs["Base Color"].default_value = (to_linear(r), to_linear(g), to_linear(b), 1.0)
        bsdf.inputs["Roughness"].default_value = rough
        bsdf.inputs["Metallic"].default_value = metal
    m.diffuse_color = (to_linear(r), to_linear(g), to_linear(b), 1.0)
    return m


# ---------------------------------------------------------------------------
# Mesh builder (per-face material + per-vertex linear colour).
# ---------------------------------------------------------------------------
class MB:
    def __init__(self):
        self.v = []
        self.f = []
        self.m = []
        self.vcol = []
        self.sm = []

    def add_verts(self, pts, col):
        base = len(self.v)
        for p in pts:
            self.v.append((float(p[0]), float(p[1]), float(p[2])))
            self.vcol.append(col)
        return list(range(base, base + len(pts)))

    def face(self, idx, mat, smooth=False, col=None):
        self.f.append(tuple(idx))
        self.m.append(mat)
        self.sm.append(smooth)
        if col is None:
            col = mat_linear(mat)
        for vi in idx:
            self.vcol[vi] = col

    def face_pts(self, pts, mat, smooth=False, col=None):
        col = col or mat_linear(mat)
        idx = self.add_verts(pts, col)
        self.face(idx, mat, smooth, col)

    def box(self, center, size, mat, col=None, euler=None):
        sx, sy, sz = size[0] / 2.0, size[1] / 2.0, size[2] / 2.0
        local = [(-sx, -sy, -sz), (sx, -sy, -sz), (sx, sy, -sz), (-sx, sy, -sz),
                 (-sx, -sy, sz), (sx, -sy, sz), (sx, sy, sz), (-sx, sy, sz)]
        R = Euler(euler, "XYZ").to_matrix() if euler is not None else None
        c = Vector(center)
        pts = []
        for p in local:
            v = Vector(p)
            if R is not None:
                v = R @ v
            pts.append(v + c)
        idx = self.add_verts(pts, col or mat_linear(mat))
        faces = [(0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4),
                 (2, 3, 7, 6), (0, 4, 7, 3), (1, 2, 6, 5)]
        for f in faces:
            self.face([idx[i] for i in f], mat, False, col)

    def cylinder(self, p0, p1, r0, r1, segs, mat, col=None, cap0=True, cap1=True, smooth=True):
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
        col = col or mat_linear(mat)
        rings = []
        for p, r in ((p0, r0), (p1, r1)):
            ring = [p + (u * math.cos(2 * math.pi * i / segs) +
                         v * math.sin(2 * math.pi * i / segs)) * r for i in range(segs)]
            rings.append(ring)
        i0 = self.add_verts(rings[0], col)
        i1 = self.add_verts(rings[1], col)
        for i in range(segs):
            j = (i + 1) % segs
            self.face([i0[i], i0[j], i1[j], i1[i]], mat, smooth, col)
        if cap0:
            c0 = self.add_verts([p0], col)[0]
            for i in range(segs):
                j = (i + 1) % segs
                self.face([c0, i0[j], i0[i]], mat, False, col)
        if cap1:
            c1 = self.add_verts([p1], col)[0]
            for i in range(segs):
                j = (i + 1) % segs
                self.face([c1, i1[i], i1[j]], mat, False, col)

    def ellipsoid(self, center, radii, segs, rings, mat, col=None, smooth=True):
        c = Vector(center)
        rx, ry, rz = radii
        col = col or mat_linear(mat)
        top = c + Vector((0, 0, rz))
        bot = c + Vector((0, 0, -rz))
        ring_idx = []
        for j in range(1, rings + 1):
            phi = math.pi / 2.0 - math.pi * j / (rings + 1.0)
            cp, sp = math.cos(phi), math.sin(phi)
            pts = [c + Vector((rx * cp * math.cos(2 * math.pi * i / segs),
                               ry * cp * math.sin(2 * math.pi * i / segs),
                               rz * sp)) for i in range(segs)]
            ring_idx.append(self.add_verts(pts, col))
        it = self.add_verts([top], col)[0]
        ib = self.add_verts([bot], col)[0]
        for i in range(segs):
            j = (i + 1) % segs
            self.face([it, ring_idx[0][i], ring_idx[0][j]], mat, smooth, col)
            self.face([ib, ring_idx[-1][j], ring_idx[-1][i]], mat, smooth, col)
        for r in range(len(ring_idx) - 1):
            a, b = ring_idx[r], ring_idx[r + 1]
            for i in range(segs):
                j = (i + 1) % segs
                self.face([a[i], b[i], b[j], a[j]], mat, smooth, col)

    def quad(self, p0, p1, p2, p3, mat, col=None):
        col = col or mat_linear(mat)
        idx = self.add_verts([p0, p1, p2, p3], col)
        self.face(idx, mat, False, col)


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
    mi = {k: i for i, k in enumerate(mat_keys)}
    for i, poly in enumerate(mesh.polygons):
        poly.material_index = mi[mb.m[i]]
        poly.use_smooth = mb.sm[i]
    # vertex colour layer (COLOR_0 after glTF export)
    layer = mesh.color_attributes.new(name="Color", type="FLOAT_COLOR", domain="POINT")
    for vi, c in enumerate(mb.vcol):
        layer.data[vi].color = (c[0], c[1], c[2], 1.0)
    # simple planar UV (TEXCOORD_0 after glTF export)
    uv = mesh.uv_layers.new(name="UVMap")
    for loop in mesh.loops:
        co = mesh.vertices[loop.vertex_index].co
        uv.data[loop.index].uv = ((co.x + 50.0) / 100.0, (co.y + 50.0) / 100.0)
    mesh.update()
    try:
        mesh.calc_loop_triangles()
    except Exception:
        pass
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    obj.location = loc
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


# ---------------------------------------------------------------------------
# Export / stats / manifest helpers
# ---------------------------------------------------------------------------
def export_glb(filepath, objects):
    bpy.ops.object.select_all(action="DESELECT")
    for o in objects:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objects[0]
    bpy.ops.export_scene.gltf(
        filepath=filepath, export_format="GLB", use_selection=True,
        export_yup=True, export_apply=False, export_materials="EXPORT",
        export_cameras=False, export_lights=False,
        export_vertex_color="ACTIVE", export_texcoords=True, export_normals=True)


def mesh_stats(obj):
    mesh = obj.data
    try:
        mesh.calc_loop_triangles()
        tris = len(mesh.loop_triangles)
    except Exception:
        tris = sum(len(p.vertices) - 2 for p in mesh.polygons)
    xs = [v.co.x for v in mesh.vertices]
    ys = [v.co.y for v in mesh.vertices]
    zs = [v.co.z for v in mesh.vertices]
    dims = (max(xs) - min(xs), max(ys) - min(ys), max(zs) - min(zs))
    return tris, tuple(round(d, 3) for d in dims)


def glb_json(path):
    with open(path, "rb") as f:
        data = f.read()
    if len(data) < 20:
        return {}
    clen, _ = struct.unpack("<II", data[12:20])
    return json.loads(data[20:20 + clen].decode("utf-8"))


def glb_summary(path):
    j = glb_json(path)
    meshes = j.get("meshes", [])
    prims = [p for m in meshes for p in m.get("primitives", [])]
    factors = []
    for m in j.get("materials", []):
        factors.append(m.get("pbrMetallicRoughness", {}).get("baseColorFactor"))
    return {
        "nodes": len(j.get("nodes", [])),
        "meshes": len(meshes),
        "materials": len(j.get("materials", [])),
        "primitives": len(prims),
        "COLOR_0": any("COLOR_0" in p.get("attributes", {}) for p in prims),
        "TEXCOORD_0": any("TEXCOORD_0" in p.get("attributes", {}) for p in prims),
        "baseColorFactors": factors,
    }


# ---------------- deterministic pseudo noise (visual parameter) -------------
def n2(x, y, seed=0):
    return (math.sin(x * 12.9898 + y * 78.233 + seed * 37.719) * 43758.5453) % 1.0


# ---------------------------------------------------------------------------
# Preview rendering (Workbench headless fallback; EEVEE if available)
# ---------------------------------------------------------------------------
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
    for eng in ("BLENDER_EEVEE", "BLENDER_WORKBENCH"):
        try:
            scene.render.engine = eng
            break
        except Exception:
            continue
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "PNG"
    scene.render.film_transparent = False


def add_preview_stage(bbox_min, bbox_max, ground_z=0.0):
    gm = MB()
    s = 400.0
    gm.face_pts([(-s, -s, ground_z), (s, -s, ground_z), (s, s, ground_z), (-s, s, ground_z)],
                "preview_ground", False)
    gobj = make_object("_preview_ground", gm)
    sun_data = bpy.data.lights.new("_preview_sun", "SUN")
    sun_data.energy = 3.0
    sun_data.angle = math.radians(12)
    sun = bpy.data.objects.new("_preview_sun", sun_data)
    bpy.context.collection.objects.link(sun)
    sun.rotation_euler = (math.radians(52), 0.0, math.radians(-38))
    fill_data = bpy.data.lights.new("_preview_fill", "SUN")
    fill_data.energy = 1.1
    fill = bpy.data.objects.new("_preview_fill", fill_data)
    bpy.context.collection.objects.link(fill)
    fill.rotation_euler = (math.radians(65), 0.0, math.radians(140))
    cam_data = bpy.data.cameras.new("_preview_cam")
    cam_data.type = "ORTHO"
    cam_data.sensor_fit = "HORIZONTAL"
    cam = bpy.data.objects.new("_preview_cam", cam_data)
    bpy.context.collection.objects.link(cam)
    bpy.context.scene.camera = cam
    return [gobj, sun, fill, cam], cam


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


def render_three_views(item_key, vkey, bmin, bmax, ground_z, panel_w=480, panel_h=480):
    stage, cam = add_preview_stage(bmin, bmax, ground_z)
    center = Vector(((bmin.x + bmax.x) / 2, (bmin.y + bmax.y) / 2, (bmin.z + bmax.z) / 2))
    wx, wy, wz = bmax.x - bmin.x, bmax.y - bmin.y, bmax.z - bmin.z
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
    panels = []
    for name, loc, rot, oscale in views:
        cam.location = loc
        cam.rotation_euler = rot
        cam.data.ortho_scale = max(oscale, 0.4)
        fname = f"{item_key}_{vkey}_{name}.png"
        scene.render.filepath = os.path.join(RAW_DIR, fname)
        bpy.ops.render.render(write_still=True)
        panels.append(fname)
    for o in stage:
        bpy.data.objects.remove(o, do_unlink=True)
    return panels


# ===========================================================================
# M14 PeatBogTile — 20 × 20 m mottled peat / moss tile (heightfield).
# ===========================================================================
def build_m14(lod):
    rng = random.Random(1400 + lod)
    size = 20.0
    n = 26 if lod == 0 else 13
    mb = MB()
    mats = ["moss_green", "bog_dark", "moss_red", "moss_bright", "peat_dark",
            "moss_gold", "water_bog"]
    heights = [[0.0] * (n + 1) for _ in range(n + 1)]
    for i in range(n + 1):
        for j in range(n + 1):
            x = -size / 2 + size * i / n
            z = -size / 2 + size * j / n
            h = 0.18 + 0.55 * n2(x * 0.21, z * 0.21, 1) + 0.20 * n2(x * 0.6, z * 0.6, 2)
            heights[i][j] = h
    for i in range(n):
        for j in range(n):
            x0 = -size / 2 + size * i / n
            x1 = -size / 2 + size * (i + 1) / n
            z0 = -size / 2 + size * j / n
            z1 = -size / 2 + size * (j + 1) / n
            h00, h10, h11, h01 = heights[i][j], heights[i + 1][j], heights[i + 1][j + 1], heights[i][j + 1]
            t = n2(x0 * 0.35, z0 * 0.35, 3)
            if t < 0.10:
                mat = "water_bog"
                h00 = h10 = h11 = h01 = 0.03
            elif t < 0.26:
                mat = "peat_dark"
            elif t < 0.40:
                mat = "bog_dark"
            elif t < 0.58:
                mat = "moss_green"
            elif t < 0.74:
                mat = "moss_bright"
            elif t < 0.88:
                mat = "moss_gold"
            else:
                mat = "moss_red"
            mb.quad((x0, z0, h00), (x1, z0, h10), (x1, z1, h11), (x0, z1, h01), mat)
            # underside / skirt edge not needed for a flat tile
    obj = make_object("M14_PeatBog_Mottled", mb)
    root = make_root(f"M14_PeatBogTile_LOD{lod}", [obj])
    stats = {"PeatBog_Mottled": None}
    return [root, obj], stats, [obj]


# ===========================================================================
# M15 CottonGrassTuft — 3 low tuft variants (stems + cotton heads).
# ===========================================================================
def build_m15(lod):
    variants = [("DenseTall", 0, 0.62, 6), ("SlenderWind", 1, 0.54, 5), ("LowClump", 2, 0.54, 7)]
    objs = []
    stats = {}
    seg = 6 if lod == 0 else 4
    for vkey, idx, hgt, blades in variants:
        rng = random.Random(1500 + lod * 10 + idx)
        mb = MB()
        x_off = (idx - 1) * 2.2
        nb = blades if lod == 0 else 3
        for b in range(nb):
            a = rng.random() * math.tau
            rad = rng.uniform(0.02, 0.09)
            bx, by = x_off + math.cos(a) * rad, math.sin(a) * rad
            h = hgt * rng.uniform(0.75, 1.1)
            lean = rng.uniform(0.02, 0.10)
            dx, dy = math.cos(a), math.sin(a)
            mat = "reed_green" if b % 3 else "grass_olive"
            mb.cylinder((bx, by, 0.0), (bx + dx * lean, by + dy * lean, h),
                        0.008, 0.004, 4, mat, cap0=True, cap1=False, smooth=True)
            # cotton head
            if lod == 0:
                mb.ellipsoid((bx + dx * lean, by + dy * lean, h + 0.02),
                             (0.045, 0.045, 0.06), seg, 3, "cotton_white")
            else:
                cone_colored_local(mb, (bx + dx * lean, by + dy * lean, h),
                                   0.04, 0.07, "cotton_white", segs=5)
        # dry ground skirt
        mb.ellipsoid((x_off, 0.02, 0.0), (0.11, 0.09, 0.05), seg, 2 if lod == 1 else 3,
                     "grass_dry" if idx == 2 else "grass_olive")
        obj = make_object(f"M15_{vkey}", mb)
        objs.append(obj)
        tris, dims = mesh_stats(obj)
        stats[vkey] = {"tris": tris, "size_m": dims}
    root = make_root(f"M15_CottonGrassTuft_LOD{lod}", objs)
    return [root] + objs, stats, objs


def cone_colored_local(mb, base, r, h, mat, segs=6):
    b = Vector(base)
    mb.cylinder(b, b + Vector((0, 0, h)), r, 0.005, segs, mat, cap0=True, cap1=False, smooth=True)


# ===========================================================================
# M16 MeadowTerrain — 100 × 100 m meadow micro-relief heightfield.
# ===========================================================================
def build_m16(lod):
    size = 100.0
    n = 32 if lod == 0 else 16
    mb = MB()
    mats = ["grass_yellow", "grass_bright", "grass_mid", "grass_green", "grass_olive",
            "grass_dark", "moss_green", "mud_wet", "water_ditch"]
    rng = random.Random(1600 + lod)
    heights = [[0.0] * (n + 1) for _ in range(n + 1)]
    for i in range(n + 1):
        for j in range(n + 1):
            x = -size / 2 + size * i / n
            z = -size / 2 + size * j / n
            h = 0.18 + 0.22 * n2(x * 0.08, z * 0.08, 5) + 0.08 * n2(x * 0.3, z * 0.3, 6)
            heights[i][j] = h
    for i in range(n):
        for j in range(n):
            x0 = -size / 2 + size * i / n
            x1 = -size / 2 + size * (i + 1) / n
            z0 = -size / 2 + size * j / n
            z1 = -size / 2 + size * (j + 1) / n
            h00, h10, h11, h01 = heights[i][j], heights[i + 1][j], heights[i + 1][j + 1], heights[i][j + 1]
            t = n2(x0 * 0.07, z0 * 0.07, 7)
            mat = mats[min(7, int(t * 8.99))]
            if t > 0.93:
                mat = "mud_wet"
            mb.quad((x0, z0, h00), (x1, z0, h10), (x1, z1, h11), (x0, z1, h01), mat)
    obj = make_object("M16_MeadowMicrorelief_100m", mb)
    root = make_root(f"M16_MeadowTerrain_LOD{lod}", [obj])
    return [root, obj], {"MeadowMicrorelief_100m": None}, [obj]


# ===========================================================================
# Shared ribbon builder: stations along X, profile entries (y, h, mat).
# ===========================================================================
def build_ribbon(mb, half_len, profile, seg, lod, mat_jitter=None):
    rng = random.Random(2000 + lod)
    for i in range(seg):
        x0 = -half_len + 2 * half_len * i / seg
        x1 = -half_len + 2 * half_len * (i + 1) / seg
        for k in range(len(profile) - 1):
            (y0, h0, m0), (y1, h1, m1) = profile[k], profile[k + 1]
            mat = m0 if rng.random() < 0.5 else m1
            if mat_jitter:
                mat = mat_jitter(mat, rng)
            mb.quad((x0, y0, h0), (x1, y0, h0), (x1, y1, h1), (x0, y1, h1), mat)


# ===========================================================================
# M17 ForegroundDitch — 80 m ditch: banks, wet mud, water ribbon, reeds.
# ===========================================================================
def build_m17(lod):
    half_len = 40.0
    seg = 44 if lod == 0 else 18
    mb = MB()
    profile = [
        (-2.40, 0.00, "grass_olive"),
        (-1.50, -0.22, "grass_mid"),
        (-0.70, -0.85, "mud_wet"),
        (0.70, -0.85, "mud_wet"),
        (1.50, -0.22, "grass_mid"),
        (2.40, 0.00, "grass_olive"),
    ]
    build_ribbon(mb, half_len, profile, seg, lod)
    # water ribbon along the channel
    mb.quad((-half_len, -0.55, -0.52), (half_len, -0.55, -0.52),
            (half_len, 0.55, -0.52), (-half_len, 0.55, -0.52), "water_ditch")
    # puddles on mud
    rng = random.Random(1700 + lod)
    for _ in range(10 if lod == 0 else 4):
        px = rng.uniform(-half_len, half_len)
        py = rng.choice([-1.0, 1.0]) * rng.uniform(0.55, 1.25)
        pr = rng.uniform(0.25, 0.6)
        mb.ellipsoid((px, py, -0.80), (pr, pr * 0.6, 0.03), 8, 3, "puddle")
    # bank reeds / straw tufts
    n_reeds = 26 if lod == 0 else 10
    for i in range(n_reeds):
        px = -half_len + 2 * half_len * i / max(1, n_reeds - 1)
        side = -1.0 if i % 2 == 0 else 1.0
        py = side * rng.uniform(1.2, 2.2)
        h = rng.uniform(0.35, 0.8)
        mat = "reed_dry" if rng.random() < 0.5 else "straw"
        mb.cylinder((px, py, 0.0), (px + rng.uniform(-0.08, 0.08), py, h),
                    0.012, 0.005, 4, mat, cap0=True, cap1=False, smooth=True)
    # scattered dark stones
    for _ in range(8 if lod == 0 else 3):
        px = rng.uniform(-half_len, half_len)
        py = rng.choice([-1.0, 1.0]) * rng.uniform(0.7, 2.0)
        r = rng.uniform(0.08, 0.2)
        mb.ellipsoid((px, py, 0.02), (r, r * 0.8, r * 0.55), 7, 3, "stone_dark")
    obj = make_object("M17_ForegroundDitch_80m", mb)
    root = make_root(f"M17_ForegroundDitch_LOD{lod}", [obj])
    return [root, obj], {"ForegroundDitch_80m": None}, [obj]


# ===========================================================================
# M18 MuddyRutRoad — 100 m twin-rut muddy track.
# ===========================================================================
def build_m18(lod):
    half_len = 50.0
    seg = 44 if lod == 0 else 18
    mb = MB()
    profile = [
        (-2.40, 0.02, "grass_mid"),
        (-1.10, -0.08, "mud_dark"),
        (-0.50, 0.00, "grass_olive"),
        (0.50, 0.00, "grass_olive"),
        (1.10, -0.08, "mud_dark"),
        (2.40, 0.02, "grass_mid"),
    ]

    def jitter(mat, r):
        if mat == "mud_dark":
            return r.choice(["mud_mid", "mud_dark", "mud_wet", "mud_light"])
        if mat == "grass_olive":
            return r.choice(["grass_olive", "grass_mid", "grass_dry", "straw"])
        return mat

    build_ribbon(mb, half_len, profile, seg, lod, jitter)
    rng = random.Random(1800 + lod)
    for _ in range(12 if lod == 0 else 5):
        px = rng.uniform(-half_len, half_len)
        py = rng.choice([-0.8, 0.8]) * rng.uniform(0.35, 0.55)
        pr = rng.uniform(0.2, 0.5)
        mb.ellipsoid((px, py, -0.06), (pr, pr * 0.5, 0.02), 8, 3, "puddle")
    for _ in range(10 if lod == 0 else 4):
        px = rng.uniform(-half_len, half_len)
        py = rng.uniform(-2.2, 2.2)
        r = rng.uniform(0.06, 0.16)
        mb.ellipsoid((px, py, 0.02), (r, r, r * 0.6), 7, 3, "stone_grey")
    obj = make_object("M18_MuddyTwinRutRoad_100m", mb)
    root = make_root(f"M18_MuddyRutRoad_LOD{lod}", [obj])
    return [root, obj], {"MuddyTwinRutRoad_100m": None}, [obj]


# ===========================================================================
# M19 GravelRoadDitch — 100 m gravel track with side ditch.
# ===========================================================================
def build_m19(lod):
    half_len = 50.0
    seg = 44 if lod == 0 else 18
    mb = MB()
    profile = [
        (-4.40, -0.10, "mud_dark"),
        (-2.60, 0.00, "gravel_dark"),
        (0.00, 0.02, "gravel"),
        (2.60, 0.00, "gravel_light"),
        (4.40, -0.10, "mud_dark"),
    ]

    def jitter(mat, r):
        if mat.startswith("gravel"):
            return r.choice(["gravel", "gravel_light", "gravel_dark", "stone_grey", "stone_light"])
        return r.choice(["mud_dark", "mud_wet"])

    build_ribbon(mb, half_len, profile, seg, lod, jitter)
    rng = random.Random(1900 + lod)
    for _ in range(10 if lod == 0 else 4):
        px = rng.uniform(-half_len, half_len)
        py = rng.choice([-3.6, 3.6])
        pr = rng.uniform(0.3, 0.7)
        mb.ellipsoid((px, py, -0.12), (pr, pr * 0.5, 0.02), 8, 3, "water_ditch")
    obj = make_object("M19_GravelRoadDitch_100m", mb)
    root = make_root(f"M19_GravelRoadDitch_LOD{lod}", [obj])
    return [root, obj], {"GravelRoadDitch_100m": None}, [obj]


# ===========================================================================
# M20 DuckboardTrail — 10 m plank walkway, three variants.
# ===========================================================================
def build_m20(lod):
    variants = ["Straight", "Winding", "Weathered"]
    objs = []
    stats = {}
    plank_len = 10.0
    n_planks = 16
    for vi, vkey in enumerate(variants):
        rng = random.Random(2000 + lod * 10 + vi)
        mb = MB()
        for k in range(n_planks):
            t = k / (n_planks - 1)
            x = -plank_len / 2 + plank_len * t
            if vkey == "Winding":
                cy = math.sin(x * 0.6) * 0.55
                rot = math.atan2(math.cos(x * 0.6) * 0.55 * 0.6, 1.0)
            else:
                cy = 0.0
                rot = 0.0
            h_off = rng.uniform(-0.02, 0.02) if vkey == "Weathered" else 0.0
            z = 0.16 + h_off
            if vkey == "Weathered" and k in (3, 11):
                continue  # missing / broken plank
            mat = rng.choice(["deck_grey", "deck_worn", "timber_wet"]) if vkey != "Weathered" \
                else rng.choice(["deck_worn", "wood_grey", "wood_dark"])
            if lod == 0:
                mb.box((x, cy, z), (0.55, 1.02, 0.07), mat, euler=(0.0, 0.0, rot))
            else:
                # low LOD: top quad + two side skirts (4 tris / plank)
                z0 = z - 0.07
                mb.quad((x - 0.275, cy - 0.51, z), (x + 0.275, cy - 0.51, z),
                        (x + 0.275, cy + 0.51, z), (x - 0.275, cy + 0.51, z), mat)
                mb.quad((x - 0.275, cy - 0.51, z0), (x + 0.275, cy - 0.51, z0),
                        (x + 0.275, cy - 0.51, z), (x - 0.275, cy - 0.51, z), mat)
                mb.quad((x - 0.275, cy + 0.51, z), (x + 0.275, cy + 0.51, z),
                        (x + 0.275, cy + 0.51, z0), (x - 0.275, cy + 0.51, z0), mat)
        # two longitudinal runners
        for ry in (-0.36, 0.36):
            if lod == 0:
                mb.box((0.0, ry, 0.07), (plank_len, 0.12, 0.10), "timber_wet")
            else:
                mb.quad((-plank_len / 2, ry - 0.06, 0.07), (plank_len / 2, ry - 0.06, 0.07),
                        (plank_len / 2, ry + 0.06, 0.07), (-plank_len / 2, ry + 0.06, 0.07),
                        "timber_wet")
        obj = make_object(f"M20_{vkey}", mb)
        objs.append(obj)
        tris, dims = mesh_stats(obj)
        stats[vkey] = {"tris": tris, "size_m": dims}
    root = make_root(f"M20_DuckboardTrail_LOD{lod}", objs)
    return [root] + objs, stats, objs


BUILDERS = {
    "M14": ("PeatBogTile", build_m14),
    "M15": ("CottonGrassTuft", build_m15),
    "M16": ("MeadowTerrain", build_m16),
    "M17": ("ForegroundDitch", build_m17),
    "M18": ("MuddyRutRoad", build_m18),
    "M19": ("GravelRoadDitch", build_m19),
    "M20": ("DuckboardTrail", build_m20),
}


def main():
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.object.delete(use_global=False)
    scene = bpy.context.scene
    scene.unit_settings.system = "METRIC"
    scene.unit_settings.scale_length = 1.0
    setup_preview_world()

    manifest = {}
    if os.path.exists(MANIFEST_PATH):
        try:
            with open(MANIFEST_PATH, "r", encoding="utf-8") as f:
                manifest = json.load(f)
        except Exception:
            manifest = {}

    for item in ITEMS:
        if item not in BUILDERS:
            continue
        en, builder = BUILDERS[item]
        entry = {"item": item, "english": en, "files": {}, "variants": {}, "preview_rows": []}
        preview_rows = []
        for lod in (0, 1):
            purge_objects()
            objects, stats, visual_objs = builder(lod)
            mesh_objs = [o for o in visual_objs if o.type == "MESH"]
            if len(mesh_objs) == 1:
                tris, dims = mesh_stats(mesh_objs[0])
                vkey = next(iter(stats.keys()))
                stats[vkey] = {"tris": tris, "size_m": dims}
            else:
                for o in mesh_objs:
                    vkey = o.name.split("_", 1)[1]
                    tris, dims = mesh_stats(o)
                    stats[vkey] = {"tris": tris, "size_m": dims}
            fname = f"粗模_{item}_{en}_LOD{lod}.glb"
            fpath = os.path.join(OUT_DIR, fname)
            export_glb(fpath, objects)
            entry["files"][f"LOD{lod}"] = {"file": fname, "bytes": os.path.getsize(fpath)}
            entry["variants"][f"LOD{lod}"] = stats
            entry[f"glb_LOD{lod}"] = glb_summary(fpath)
            print(f"BUILT {item} LOD{lod}: {os.path.getsize(fpath)} B; "
                  f"stats={json.dumps(stats)}; glb={entry[f'glb_LOD{lod}']}")

            if lod == 0:
                mesh_objs = [o for o in visual_objs if o.type == "MESH"]
                # per-variant preview row
                if len(mesh_objs) == 1:
                    groups = [(next(iter(stats.keys())), mesh_objs)]
                else:
                    groups = [(o.name.split("_", 1)[1], [o]) for o in mesh_objs]
                for vkey, grp in groups:
                    for o in mesh_objs:
                        o.hide_render = o not in grp
                    bmin, bmax = compute_world_bbox(grp)
                    panels = render_three_views(item, vkey, bmin, bmax, 0.0)
                    preview_rows.append({
                        "key": vkey,
                        "label": vkey,
                        "panels": panels,
                        "bbox_m": [round(bmin.x, 3), round(bmin.y, 3), round(bmin.z, 3),
                                   round(bmax.x, 3), round(bmax.y, 3), round(bmax.z, 3)],
                    })
                for o in mesh_objs:
                    o.hide_render = False
        entry["preview_rows"] = preview_rows
        manifest[item] = entry
        with open(MANIFEST_PATH, "w", encoding="utf-8") as f:
            json.dump(manifest, f, ensure_ascii=False, indent=2)
    print("DONE", ITEMS)


main()
