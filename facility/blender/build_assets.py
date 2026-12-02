"""Meadowbrook Equestrian: Blender-built assets in a charming toy-diorama style.

Run with Blender's Python (bpy):
  python build_assets.py -- OUT_DIR [PREVIEW_DIR]

Writes OUT_DIR/<name>.glb and OUT_DIR/manifest.json (merged with whatever is
already listed there, e.g. the horse / person from build_characters.py).
Contract (see ARCHITECTURE.md): metres, glTF Y-up, structures centred on their
footprint with the entrance facing +Z (Blender -Y), nodes "roof*" fade in the
cutaway, nodes "lamp*" glow at night.
"""
import bpy, bmesh, sys, os, math, json, random
from mathutils import Vector, Matrix, Euler

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
OUT = argv[0] if argv else "out"
PREVIEW = argv[1] if len(argv) > 1 else ""
ONLY = set(argv[2].split(",")) if len(argv) > 2 and argv[2] else None
os.makedirs(OUT, exist_ok=True)
TILE = 2.0

# Blender is Z-up with -Y as the glTF +Z ("front"). Everything below is
# authored in Blender space: X right, -Y front, Z up.

# ---------------------------------------------------------------- palette
PAL = {
    "barn_red": (0.62, 0.11, 0.08), "trim": (0.93, 0.9, 0.84), "roof_green": (0.16, 0.36, 0.2),
    "roof_blue": (0.16, 0.32, 0.55), "roof_red": (0.55, 0.12, 0.1), "roof_grey": (0.36, 0.38, 0.42),
    "wood": (0.52, 0.32, 0.16), "wood_dark": (0.32, 0.19, 0.1), "wood_light": (0.72, 0.52, 0.3),
    "cream": (0.92, 0.84, 0.66), "butter": (0.95, 0.78, 0.36), "sky": (0.45, 0.68, 0.88),
    "sand": (0.86, 0.72, 0.5), "grass": (0.36, 0.6, 0.22), "grass_dark": (0.24, 0.45, 0.15),
    "leaf": (0.3, 0.55, 0.18), "leaf2": (0.42, 0.66, 0.2), "leaf3": (0.2, 0.42, 0.18), "pine": (0.13, 0.36, 0.2),
    "bark": (0.36, 0.23, 0.13), "metal": (0.55, 0.57, 0.6), "brass": (0.78, 0.6, 0.25),
    "white": (0.95, 0.95, 0.93), "hay": (0.86, 0.7, 0.3), "hay_dark": (0.7, 0.54, 0.22),
    "stone": (0.6, 0.58, 0.55), "tile": (0.78, 0.84, 0.86), "water": (0.35, 0.6, 0.8),
    "pink": (0.95, 0.5, 0.62), "yellow": (0.98, 0.82, 0.2), "purple": (0.6, 0.42, 0.85),
    "orange": (0.96, 0.52, 0.18), "blue": (0.25, 0.5, 0.9), "lav": (0.72, 0.66, 0.9),
    "pot": (0.72, 0.36, 0.22), "glass": (0.75, 0.88, 0.95), "black": (0.06, 0.06, 0.07),
    "lamp": (1.0, 0.85, 0.5), "dirt": (0.5, 0.37, 0.24),
}
_mats = {}


def M(name):
    if name in _mats:
        return _mats[name]
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = (*PAL[name], 1)
    rough = {"metal": 0.35, "brass": 0.3, "glass": 0.05, "water": 0.08, "tile": 0.3}.get(name, 0.72)
    b.inputs["Roughness"].default_value = rough
    if name in ("metal", "brass"):
        b.inputs["Metallic"].default_value = 0.9
    if name == "lamp":
        b.inputs["Emission Color"].default_value = (1.0, 0.8, 0.45, 1)
        b.inputs["Emission Strength"].default_value = 3.0
    _mats[name] = m
    return m


rng = random.Random(3)

# ---------------------------------------------------------------- primitives
_parts = []   # objects of the asset being built


def _finish(ob, mat, bevel, seg=2):
    ob.data.materials.append(M(mat))
    if bevel > 0:
        bv = ob.modifiers.new("bevel", 'BEVEL')
        bv.width = bevel
        bv.segments = seg
        bv.limit_method = 'ANGLE'
        bv.harden_normals = False
    for p in ob.data.polygons:
        p.use_smooth = True
    wn = ob.modifiers.new("wn", 'WEIGHTED_NORMAL')
    wn.keep_sharp = True
    _parts.append(ob)
    return ob


def _link(me, name):
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    return ob


def box(size, loc, mat, bevel=0.03, rot=(0, 0, 0), name="box"):
    me = bpy.data.meshes.new(name)
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=Vector(size), verts=bm.verts)
    bm.to_mesh(me); bm.free()
    ob = _link(me, name)
    ob.location = loc
    ob.rotation_euler = rot
    return _finish(ob, mat, min(bevel, min(size) * 0.45))


def cyl(r, h, loc, mat, seg=16, bevel=0.02, rot=(0, 0, 0), r2=None, name="cyl"):
    me = bpy.data.meshes.new(name)
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, segments=seg, radius1=r, radius2=r if r2 is None else r2, depth=h)
    bm.to_mesh(me); bm.free()
    ob = _link(me, name)
    ob.location = loc
    ob.rotation_euler = rot
    return _finish(ob, mat, min(bevel, r * 0.4, h * 0.3))


def ball(r, loc, mat, sub=2, scale=(1, 1, 1), name="ball", jitter=0.0):
    me = bpy.data.meshes.new(name)
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=sub, radius=r)
    if jitter:
        for v in bm.verts:
            v.co *= 1.0 + rng.uniform(-jitter, jitter)
    bm.to_mesh(me); bm.free()
    ob = _link(me, name)
    ob.location = loc
    ob.scale = scale
    return _finish(ob, mat, 0)


def prism(w, d, h, loc, mat, overhang=0.0, name="roof", thick=0.12, rotz=False):
    """Gable roof along X: ridge at height h above loc.z, eaves overhang."""
    W, D = w / 2 + overhang, d / 2 + overhang
    me = bpy.data.meshes.new(name)
    bm = bmesh.new()
    # two slabs (thick), ridge along X
    for sgn in (-1, 1):
        a = [Vector((-W, 0, h)), Vector((W, 0, h)), Vector((W, sgn * D, 0)), Vector((-W, sgn * D, 0))]
        n = Vector((0, sgn * h, D)).normalized() * thick
        top = [bm.verts.new(p + n) for p in a]
        bot = [bm.verts.new(p) for p in a]
        bm.faces.new(top if sgn > 0 else list(reversed(top)))
        bm.faces.new(list(reversed(bot)) if sgn > 0 else bot)
        for i in range(4):
            j = (i + 1) % 4
            f = [top[i], top[j], bot[j], bot[i]]
            bm.faces.new(f if sgn > 0 else list(reversed(f)))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(me); bm.free()
    ob = _link(me, name)
    ob.location = loc
    if rotz:
        ob.rotation_euler = (0, 0, math.pi / 2)
    return _finish(ob, mat, 0.03)


def gable(w, d, h, loc, mat, name="gable", rotz=False):
    """Triangular wall filling a gable end (in the XZ plane, thickness d along Y)."""
    me = bpy.data.meshes.new(name)
    bm = bmesh.new()
    pts = [(-w / 2, 0), (w / 2, 0), (0, h)]
    f = [bm.verts.new((x, -d / 2, z)) for x, z in pts]
    b = [bm.verts.new((x, d / 2, z)) for x, z in pts]
    bm.faces.new(f); bm.faces.new(list(reversed(b)))
    for i in range(3):
        j = (i + 1) % 3
        bm.faces.new([f[j], f[i], b[i], b[j]])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(me); bm.free()
    ob = _link(me, name)
    ob.location = loc
    if rotz:
        ob.rotation_euler = (0, 0, math.pi / 2)
    return _finish(ob, mat, 0.02)


def text(s, size, loc, mat, rot=(math.radians(90), 0, 0), depth=0.02):
    cu = bpy.data.curves.new("txt", 'FONT')
    cu.body = s
    cu.size = size
    cu.extrude = depth
    cu.align_x = 'CENTER'
    cu.align_y = 'CENTER'
    ob = bpy.data.objects.new("txt", cu)
    bpy.context.scene.collection.objects.link(ob)
    ob.location = loc
    ob.rotation_euler = rot
    bpy.context.view_layer.objects.active = ob
    bpy.ops.object.select_all(action='DESELECT')
    ob.select_set(True)
    bpy.ops.object.convert(target='MESH')
    ob = bpy.context.view_layer.objects.active
    ob.data.materials.clear()
    return _finish(ob, mat, 0)


# ---------------------------------------------------------------- reusable bits
def plank_wall(x0, x1, y, z0, z1, mat, thick=0.14, boards=True, axis='x', name="wall"):
    """A wall from x0..x1 (or y0..y1 when axis='y') with board battens."""
    if axis == 'x':
        box((x1 - x0, thick, z1 - z0), ((x0 + x1) / 2, y, (z0 + z1) / 2), mat, 0.03, name=name)
        if boards:
            n = int((x1 - x0) / 0.5)
            for i in range(1, n):
                x = x0 + (x1 - x0) * i / n
                box((0.05, thick + 0.03, z1 - z0 - 0.1), (x, y, (z0 + z1) / 2), mat + "", 0.012, name="batten")
    else:
        box((thick, x1 - x0, z1 - z0), (y, (x0 + x1) / 2, (z0 + z1) / 2), mat, 0.03, name=name)
        if boards:
            n = int((x1 - x0) / 0.5)
            for i in range(1, n):
                yy = x0 + (x1 - x0) * i / n
                box((thick + 0.03, 0.05, z1 - z0 - 0.1), (y, yy, (z0 + z1) / 2), mat, 0.012, name="batten")


def dutch_door(x, y, w=1.3, h=2.1, mat="trim", panel="barn_red"):
    """Stall door: lower half with a white X brace, open top for heads."""
    box((w, 0.08, h * 0.52), (x, y, h * 0.26 + 0.02), panel, 0.025)
    box((w + 0.12, 0.1, 0.1), (x, y - 0.01, h * 0.52 + 0.02), mat, 0.03)
    box((w + 0.12, 0.1, 0.1), (x, y - 0.01, 0.07), mat, 0.03)
    for sgn in (-1, 1):
        box((0.1, 0.1, h + 0.1), (x + sgn * (w / 2 + 0.05), y - 0.01, h / 2 + 0.03), mat, 0.03)
    L = math.hypot(w, h * 0.45)
    ang = math.atan2(h * 0.45, w)
    box((L, 0.06, 0.09), (x, y - 0.05, h * 0.27), mat, 0.02, rot=(0, -ang, 0))
    box((L, 0.06, 0.09), (x, y - 0.05, h * 0.27), mat, 0.02, rot=(0, ang, 0))
    box((w + 0.2, 0.12, 0.12), (x, y - 0.01, h + 0.07), mat, 0.03)       # header
    ball(0.035, (x + w * 0.35, y - 0.1, h * 0.42), "brass", 1)           # latch knob
    box((0.16, 0.04, 0.03), (x + w * 0.3, y - 0.08, h * 0.42), "metal", 0.01)


def window(x, y, z, w=0.9, h=0.8, frame="trim", box_flowers=True, face=-1):
    box((w, 0.06, h), (x, y, z), "glass", 0.01)
    for sgn in (-1, 1):
        box((w + 0.16, 0.1, 0.09), (x, y + face * 0.02, z + sgn * h / 2), frame, 0.03)
        box((0.09, 0.1, h + 0.16), (x + sgn * w / 2, y + face * 0.02, z), frame, 0.03)
    box((0.05, 0.08, h), (x, y + face * 0.03, z), frame, 0.01)
    box((w, 0.08, 0.05), (x, y + face * 0.03, z), frame, 0.01)
    if box_flowers:
        flower_box(x, y + face * 0.16, z - h / 2 - 0.12, w + 0.1)


def flower_box(x, y, z, w):
    box((w, 0.22, 0.2), (x, y, z), "wood", 0.03)
    cols = ["pink", "yellow", "purple", "white", "orange"]
    n = max(3, int(w / 0.14))
    for i in range(n):
        fx = x - w / 2 + 0.08 + (w - 0.16) * i / (n - 1)
        ball(0.06, (fx, y + rng.uniform(-0.04, 0.04), z + 0.13), "leaf", 1)
        ball(0.045, (fx + rng.uniform(-0.02, 0.02), y + rng.uniform(-0.05, 0.05), z + 0.2), cols[i % len(cols)], 1)


def lantern(x, y, z, name):
    box((0.06, 0.25, 0.04), (x, y - 0.12, z + 0.32), "black", 0.01)
    box((0.18, 0.18, 0.04), (x, y - 0.25, z + 0.18), "black", 0.015)
    lamp = ball(0.075, (x, y - 0.25, z + 0.06), "lamp", 2, name=name)
    box((0.2, 0.2, 0.03), (x, y - 0.25, z - 0.06), "black", 0.012)
    return lamp


def weathervane(x, y, z, kind="horse"):
    cyl(0.03, 0.9, (x, y, z + 0.45), "black", 8)
    ball(0.07, (x, y, z + 0.9), "brass", 1)
    for a in (0, math.pi / 2):
        box((0.5, 0.02, 0.02), (x, y, z + 0.6), "black", 0.005, rot=(0, 0, a))
    if kind == "heart":
        for sgn in (-1, 1):
            ball(0.09, (x + sgn * 0.06, y, z + 1.12), "pink", 1, scale=(1, 0.3, 1))
        box((0.13, 0.04, 0.13), (x, y, z + 1.04), "pink", 0.02, rot=(0, math.radians(45), 0))
    else:
        # little horse silhouette
        box((0.36, 0.03, 0.12), (x, y, z + 1.1), "black", 0.02)
        box((0.08, 0.03, 0.22), (x + 0.18, y, z + 1.2), "black", 0.02, rot=(0, math.radians(-25), 0))
        box((0.14, 0.03, 0.07), (x + 0.25, y, z + 1.3), "black", 0.02)
        for lx in (-0.14, 0.12):
            box((0.04, 0.03, 0.18), (x + lx, y, z + 0.98), "black", 0.01)


def cupola(x, y, z, roofmat):
    box((0.8, 0.8, 0.7), (x, y, z + 0.35), "trim", 0.04, name="roof_cupola")
    for sgn in (-1, 1):
        box((0.5, 0.06, 0.4), (x, y + sgn * 0.4, z + 0.38), "black", 0.02, name="roof_louver")
    r = prism(0.8, 0.8, 0.45, (x, y, z + 0.7), roofmat, 0.12, name="roof_cupola_top")
    return r


def hay_bale_round(x, y, z, r=0.55, rot=0.0):
    cyl(r, r * 1.3, (x, y, z + r), "hay", 20, 0.08, rot=(0, math.radians(90), rot))
    cyl(r * 0.72, r * 1.33, (x, y, z + r), "hay_dark", 20, 0.04, rot=(0, math.radians(90), rot))


def hay_bale_square(x, y, z, rot=0.0):
    box((0.9, 0.45, 0.4), (x, y, z + 0.2), "hay", 0.06, rot=(0, 0, rot))
    for s in (-0.25, 0.25):
        box((0.04, 0.47, 0.42), (x + s * math.cos(rot), y + s * math.sin(rot), z + 0.2), "hay_dark", 0.01, rot=(0, 0, rot))


def bucket(x, y, z, mat="blue"):
    cyl(0.16, 0.3, (x, y, z + 0.15), mat, 14, 0.02, r2=0.19)
    cyl(0.17, 0.02, (x, y, z + 0.29), "metal", 14, 0.005)


def rail_fence(pts, mat_post="white", mat_rail="white", h=1.3, rails=3, post_every=2.0, gaps=()):
    """Post-and-rail fence along a polyline (Blender XY), skipping gap segments."""
    placed = []   # skip duplicate posts where segments meet (overlapping boxes render black)
    for a, b in zip(pts[:-1], pts[1:]):
        a, b = Vector(a), Vector(b)
        L = (b - a).length
        n = max(1, round(L / post_every))
        d = (b - a) / n
        ang = math.atan2(d.y, d.x)
        for i in range(n + 1):
            p = a + d * i
            if any((p - q).length < 0.05 for q in placed):
                continue
            placed.append(p.copy())
            box((0.16, 0.16, h + 0.1), (p.x, p.y, (h + 0.1) / 2), mat_post, 0.04)
            ball(0.1, (p.x, p.y, h + 0.12), mat_post, 1)
        for i in range(n):
            m = a + d * (i + 0.5)
            if any((m - Vector(g)).length < 0.6 for g in gaps):
                continue
            for k in range(rails):
                z = h * (0.35 + 0.6 * k / max(rails - 1, 1))
                box((d.length, 0.08, 0.13), (m.x, m.y, z), mat_rail, 0.03, rot=(0, 0, ang))


def ground_pad(w, d, mat, h=0.06, inset=0.0):
    box((w - inset, d - inset, h), (0, 0, h / 2), mat, 0.03, name="ground")


# ---------------------------------------------------------------- export
manifest_path = os.path.join(OUT, "manifest.json")
try:
    manifest = json.load(open(manifest_path))
except Exception:
    manifest = {"version": 1, "models": {}}


def export(name, meta=None):
    """Joins the parts by role (roof*/lamp*/rest), exports <name>.glb."""
    roofs = [o for o in _parts if o.name.startswith("roof")]
    lamps = [o for o in _parts if o.name.startswith("lamp")]
    spins = [o for o in _parts if o.name.startswith("spin")]
    rest = [o for o in _parts if o not in roofs and o not in lamps and o not in spins]
    out_objs = []

    def join(objs, nm):
        if not objs:
            return None
        bpy.ops.object.select_all(action='DESELECT')
        for o in objs:
            o.select_set(True)
        bpy.context.view_layer.objects.active = objs[0]
        # apply modifiers first (bevel + weighted normals)
        for o in objs:
            bpy.context.view_layer.objects.active = o
            for md in list(o.modifiers):
                try:
                    bpy.ops.object.modifier_apply(modifier=md.name)
                except Exception:
                    o.modifiers.remove(md)
        bpy.ops.object.select_all(action='DESELECT')
        for o in objs:
            o.select_set(True)
        bpy.context.view_layer.objects.active = objs[0]
        if len(objs) > 1:
            bpy.ops.object.join()
        ob = bpy.context.view_layer.objects.active
        ob.name = nm
        ob.data.name = nm
        return ob

    body = join(rest, "body")
    if body:
        out_objs.append(body)
    r = join(roofs, "roof")
    if r:
        out_objs.append(r)
    for i, l in enumerate(lamps):
        lo = join([l], "lamp_%d" % i)
        out_objs.append(lo)
    sp = join(spins, "spin")
    if sp:
        # pivot the spinner at its hub so the game can rotate it in place
        hub = sum((Vector(c) for c in sp.bound_box), Vector()) / 8
        sp.data.transform(Matrix.Translation(-hub))
        sp.location = hub
        out_objs.append(sp)
    bpy.ops.object.select_all(action='DESELECT')
    for o in out_objs:
        o.select_set(True)
    path = os.path.join(OUT, name + ".glb")
    bpy.ops.export_scene.gltf(filepath=path, use_selection=True, export_format='GLB', export_yup=True,
                              export_apply=True, export_lights=False, export_cameras=False)
    tris = sum(sum(len(p.vertices) - 2 for p in o.data.polygons) for o in out_objs)
    print("ASSET", name, "tris", tris, "kB", os.path.getsize(path) // 1024)
    entry = {"file": name + ".glb", "tris": tris}
    if meta:
        entry.update(meta)
    manifest["models"][name] = entry
    if PREVIEW:
        preview(name, out_objs)
    for o in out_objs:
        bpy.data.objects.remove(o, do_unlink=True)
    _parts.clear()


# ---------------------------------------------------------------- preview
def preview_setup():
    sc = bpy.context.scene
    sc.render.engine = 'CYCLES'
    sc.cycles.samples = 24
    sc.cycles.use_denoising = True
    sc.render.resolution_x, sc.render.resolution_y = 640, 480
    sc.view_settings.view_transform = 'Standard'
    w = bpy.data.worlds.new("W"); sc.world = w; w.use_nodes = True
    bg = w.node_tree.nodes["Background"]
    bg.inputs[0].default_value = (0.62, 0.78, 0.95, 1); bg.inputs[1].default_value = 0.8
    sun = bpy.data.objects.new("Sun", bpy.data.lights.new("Sun", 'SUN'))
    sun.data.energy = 4.0; sun.data.angle = math.radians(6)
    sun.data.color = (1.0, 0.9, 0.75)
    sun.rotation_euler = (math.radians(50), math.radians(-15), math.radians(-35))
    sc.collection.objects.link(sun)
    gm = bpy.data.materials.new("PrevGround"); gm.use_nodes = True
    gm.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (0.3, 0.52, 0.2, 1)
    me = bpy.data.meshes.new("pg"); bm = bmesh.new(); bmesh.ops.create_grid(bm, x_segments=1, y_segments=1, size=60); bm.to_mesh(me); bm.free()
    g = bpy.data.objects.new("PrevGround", me); sc.collection.objects.link(g); me.materials.append(gm)
    g.location.z = -0.005
    cam = bpy.data.objects.new("Cam", bpy.data.cameras.new("Cam")); sc.collection.objects.link(cam); sc.camera = cam


def preview(name, objs):
    sc = bpy.context.scene
    lo = Vector((1e9,) * 3); hi = Vector((-1e9,) * 3)
    for o in objs:
        for c in o.bound_box:
            p = o.matrix_world @ Vector(c)
            lo = Vector(map(min, lo, p)); hi = Vector(map(max, hi, p))
    ctr = (lo + hi) / 2
    size = max((hi - lo).length, 1.0)
    cam = sc.camera
    d = Vector((0.75, -1.0, 0.72)).normalized()
    cam.location = ctr + d * size * 1.25
    cam.rotation_euler = (ctr - cam.location).to_track_quat('-Z', 'Y').to_euler()
    cam.data.lens = 40
    sc.render.filepath = os.path.join(PREVIEW, name + ".png")
    bpy.ops.render.render(write_still=True)


bpy.ops.wm.read_factory_settings(use_empty=True)
if PREVIEW:
    os.makedirs(PREVIEW, exist_ok=True)
    preview_setup()


def want(n):
    return ONLY is None or n in ONLY


# =================================================================== STRUCTURES
# Footprints (X width, Y depth in Blender; front = -Y)

def stable():
    W, D = 8.0, 6.0
    hw, hd = W / 2 - 0.3, D / 2 - 0.5        # walls inset; front porch roof overhangs
    ground_pad(W, D, "stone", 0.08, 0.1)
    box((W - 0.6, D - 1.2, 0.04), (0, 0.2, 0.1), "sand", 0.02)          # bedding floor
    wall_h = 2.9
    fy = -hd + 0.4                                                      # front wall line
    # back and side walls
    plank_wall(-hw, hw, hd, 0.08, wall_h, "barn_red")
    plank_wall(fy, hd, -hw, 0.08, wall_h, "barn_red", axis='y')
    plank_wall(fy, hd, hw, 0.08, wall_h, "barn_red", axis='y')
    # front: four stall bays, posts and a header
    bays = [-3.0, -1.0, 1.0, 3.0]
    for x in bays:
        dutch_door(x, fy)
    for x in (-hw, -2.0, 0.0, 2.0, hw):
        box((0.22, 0.22, wall_h), (x, fy, wall_h / 2 + 0.08), "trim", 0.04)
    box((W - 0.5, 0.2, 0.5), (0, fy, wall_h - 0.1), "barn_red", 0.03)   # header band above doors
    box((W - 0.4, 0.24, 0.12), (0, fy - 0.02, wall_h + 0.15), "trim", 0.03)
    # corner trim
    for x in (-hw, hw):
        for y in (fy, hd):
            box((0.24, 0.24, wall_h + 0.1), (x, y, wall_h / 2 + 0.1), "trim", 0.05)
    # stall partitions inside (low, so heads are visible in the cutaway)
    for x in (-2.0, 0.0, 2.0):
        box((0.1, hd - fy - 0.2, 1.4), (x, (fy + hd) / 2, 0.8), "wood", 0.02)
        box((0.08, hd - fy - 0.2, 0.06), (x, (fy + hd) / 2, 1.55), "black", 0.01)
    for x in bays:
        box((0.6, 0.3, 0.25), (x + 0.45, hd - 0.3, 1.0), "wood_dark", 0.03)   # feed manger
        ball(0.18, (x - 0.5, hd - 0.4, 0.3), "hay", 1, scale=(1.4, 1, 0.6))   # hay pile
        bucket(x - 0.2, hd - 0.25, 0.08, ["blue", "orange", "pink", "yellow"][bays.index(x)])
    # gable end walls and back windows
    for x in (-hw, hw):
        gable(hd - fy, 0.14, 1.72 * (hd - fy) / (D - 0.2 + 0.7), (x, (fy + hd) / 2, wall_h + 0.08), "barn_red", name="roof_gable", rotz=True)
    for x in (-hw, hw):
        window(x - 0.0 * x, 0.6 + 0.0, 1.9, 0.8, 0.7, face=1 if x > 0 else -1) if False else None
    # name plates and lanterns between doors
    for i, x in enumerate((-2.0, 0.0, 2.0)):
        lantern(x, fy - 0.12, 2.25, "lamp_%d" % i)
    # roof: big friendly green gable with a porch overhang to the front
    prism(W + 0.2, D - 0.2, 1.75, (0, 0.2, wall_h + 0.08), "roof_green", 0.35, name="roof_main")
    box((W + 0.9, 0.3, 0.16), (0, 0.2, wall_h + 1.88), "trim", 0.05, name="roof_ridge")
    cupola(0, 0.2, wall_h + 1.6, "roof_green")
    weathervane(0, 0.2, wall_h + 2.75)
    # props: flower boxes on the side walls, hay bale, wheelbarrow-ish bucket
    for x in (-hw - 0.08, hw + 0.08):
        box((0.06, 0.9, 0.7), (x, 0.7, 1.7), "glass", 0.01)
        box((0.1, 1.05, 0.09), (x, 0.7, 2.08), "trim", 0.03)
        box((0.1, 1.05, 0.09), (x, 0.7, 1.32), "trim", 0.03)
        fb_x = x + (0.14 if x > 0 else -0.14)
        box((0.22, 1.0, 0.2), (fb_x, 0.7, 1.15), "wood", 0.03)
        for k in range(6):
            yy = 0.3 + k * 0.16
            ball(0.06, (fb_x, yy, 1.28), "leaf", 1)
            ball(0.045, (fb_x, yy, 1.35), ["pink", "yellow", "purple", "white", "orange", "pink"][k], 1)
    hay_bale_square(hw - 0.2, -D / 2 + 0.35, 0.08, 0.2)
    hay_bale_square(hw - 0.3, -D / 2 + 0.35, 0.48, -0.1)
    bucket(-hw + 0.3, -D / 2 + 0.4, 0.08, "blue")


def arena():
    W, D = 20.0, 12.0
    ground_pad(W, D, "sand", 0.08, 0.2)
    # raked rings in the footing
    for r in (3.2, 3.5):
        me = bpy.data.meshes.new("rake"); bm = bmesh.new()
        bmesh.ops.create_circle(bm, segments=48, radius=r)
        bm.to_mesh(me); bm.free()
    x0, x1, y0, y1 = -W / 2 + 0.3, W / 2 - 0.3, -D / 2 + 0.3, D / 2 - 0.3
    gate = (-1.0, y0)
    rail_fence([(x0, y0), (x1, y0), (x1, y1), (x0, y1), (x0, y0)], "white", "white", 1.25, 2, 2.0, gaps=[gate])
    # the gate (swung open), with a heart sign
    box((0.08, 1.9, 0.12), (-2.0, y0 - 0.95, 1.0), "white", 0.03)
    box((0.08, 1.9, 0.12), (-2.0, y0 - 0.95, 0.5), "white", 0.03)
    box((0.08, 0.12, 1.0), (-2.0, y0 - 1.85, 0.7), "white", 0.03)
    # dressage letters on little white boards
    for s, (x, y) in {"A": (0, y0 - 0.2), "C": (0, y1 + 0.2), "B": (x1 + 0.2, 0), "E": (x0 - 0.2, 0),
                     "K": (x1 - 3, y0 - 0.2), "F": (x0 + 3, y0 - 0.2), "M": (x1 - 3, y1 + 0.2), "H": (x0 + 3, y1 + 0.2)}.items():
        if s == "A":
            x = 2.0
        box((0.5, 0.5, 0.5), (x, y, 0.45), "white", 0.08)
        face = -1 if y < 0 else 1
        if abs(x) > W / 2 - 1:
            text(s, 0.36, (x + (0.26 if x > 0 else -0.26), y, 0.47), "roof_green", rot=(math.radians(90), 0, math.radians(90 if x > 0 else -90)))
        else:
            text(s, 0.36, (x, y + face * 0.26, 0.47), "roof_green", rot=(math.radians(90), 0, 0 if face < 0 else math.pi))
    # cavaletti and colourful cones
    for (x, y, rot, c) in ((-5, 2, 0.2, "barn_red"), (5, -2, -0.3, "blue")):
        for sgn in (-1, 1):
            box((0.5, 0.12, 0.12), (x + sgn * math.cos(rot) * 1.3, y + sgn * math.sin(rot) * 1.3, 0.18), "wood", 0.03, rot=(0, 0, rot + math.pi / 2))
            box((0.5, 0.12, 0.12), (x + sgn * math.cos(rot) * 1.3, y + sgn * math.sin(rot) * 1.3, 0.18), "wood", 0.03, rot=(0, 0, rot))
        cyl(0.07, 2.6, (x, y, 0.32), c, 12, 0.02, rot=(0, math.radians(90), rot))
        for k in (-2, 0, 2):
            cyl(0.072, 0.3, (x + math.cos(rot) * k * 0.4, y + math.sin(rot) * k * 0.4, 0.32), "white", 12, 0.01, rot=(0, math.radians(90), rot))
    for (x, y) in ((x0 + 1.0, y1 - 1.0), (x1 - 1.0, y1 - 1.0)):
        cyl(0.3, 0.5, (x, y, 0.33), "pot", 16, 0.04, r2=0.38)
        for k in range(7):
            a = k / 7 * math.tau
            ball(0.12, (x + math.cos(a) * 0.18, y + math.sin(a) * 0.18, 0.66), "leaf", 1)
            ball(0.08, (x + math.cos(a) * 0.2, y + math.sin(a) * 0.2, 0.76), ["pink", "yellow", "purple"][k % 3], 1)
    # mounting block and a water trough
    box((0.8, 0.6, 0.35), (x0 + 1.2, y0 + 0.9, 0.25), "wood_light", 0.05)
    box((0.8, 0.4, 0.2), (x0 + 1.2, y0 + 1.1, 0.5), "wood_light", 0.05)
    box((1.6, 0.6, 0.5), (x1 - 1.4, y0 + 0.8, 0.33), "metal", 0.06)
    box((1.45, 0.45, 0.05), (x1 - 1.4, y0 + 0.8, 0.57), "water", 0.02)


def feedbarn():
    W, D = 8.0, 6.0
    ground_pad(W, D, "stone", 0.08, 0.1)
    hw, hd = 3.3, 2.3
    wall_h = 3.2
    plank_wall(-hw, hw, hd, 0.08, wall_h, "butter")
    plank_wall(-hd, hd, -hw, 0.08, wall_h, "butter", axis='y')
    plank_wall(-hd, hd, hw, 0.08, wall_h, "butter", axis='y')
    # front with a big opening at x=-1 and a sliding door (open)
    plank_wall(-hw, -2.4, -hd, 0.08, wall_h, "butter")
    plank_wall(0.4, hw, -hd, 0.08, wall_h, "butter")
    box((2.9, 0.2, 0.5), (-1.0, -hd, wall_h - 0.17), "butter", 0.03)
    box((2.2, 0.1, 2.6), (1.4, -hd - 0.15, 1.4), "barn_red", 0.03)      # slid-open door
    for (a, b) in ((0.3, 2.5),):
        L = math.hypot(2.2, 2.6)
        ang = math.atan2(2.6, 2.2)
        box((L, 0.06, 0.12), (1.4, -hd - 0.22, 1.4), "trim", 0.02, rot=(0, -ang, 0))
        box((L, 0.06, 0.12), (1.4, -hd - 0.22, 1.4), "trim", 0.02, rot=(0, ang, 0))
    box((2.4, 0.1, 0.12), (1.4, -hd - 0.22, 2.68), "trim", 0.02)
    box((2.4, 0.1, 0.12), (1.4, -hd - 0.22, 0.12), "trim", 0.02)
    box((4.6, 0.12, 0.12), (0.0, -hd - 0.15, 2.85), "black", 0.02)          # door track
    for x in (-hw, hw):
        for y in (-hd, hd):
            box((0.24, 0.24, wall_h + 0.1), (x, y, wall_h / 2 + 0.1), "trim", 0.05)
    # hayloft door in the front gable
    gable(2 * hw, 0.14, 1.95 * (2 * hw) / (2 * hw + 0.8), (0, -hd, wall_h + 0.08), "butter", name="roof_gable_f")
    gable(2 * hw, 0.14, 1.95 * (2 * hw) / (2 * hw + 0.8), (0, hd, wall_h + 0.08), "butter", name="roof_gable_b")
    box((0.9, 0.1, 0.9), (0, -hd - 0.08, wall_h + 0.7), "barn_red", 0.03, name="roof_loftdoor")
    box((1.1, 0.12, 0.1), (0, -hd - 0.1, wall_h + 1.2), "trim", 0.03, name="roof_loft_trim")
    cyl(0.04, 0.9, (0, -hd - 0.5, wall_h + 1.55), "black", 8, rot=(math.radians(90), 0, 0), name="roof_hoist")
    prism(2 * hd + 0.1, 2 * hw + 0.1, 1.95, (0, 0, wall_h + 0.08), "roof_red", 0.35, name="roof_main", rotz=True)
    box((0.28, 2 * hd + 0.9, 0.16), (0, 0, wall_h + 2.12), "trim", 0.05, name="roof_ridge")
    weathervane(0, 0, wall_h + 2.12)
    lantern(-2.55, -hd - 0.12, 2.3, "lamp_0")
    # inside: stacked hay, feed sacks and bins
    for i in range(3):
        for j in range(2):
            hay_bale_square(-2.3 + i * 0.95, 1.7 - j * 0.5, 0.08 + 0, 0)
            hay_bale_square(-2.3 + i * 0.95, 1.7 - j * 0.5, 0.48, 0)
    for i in range(3):
        box((0.7, 0.5, 0.8), (1.0 + i * 0.8, 1.8, 0.5), ["blue", "barn_red", "roof_green"][i], 0.05)
        box((0.74, 0.54, 0.06), (1.0 + i * 0.8, 1.8, 0.93), "metal", 0.02)
    for i in range(4):
        ball(0.28, (2.2 + (i % 2) * 0.4, -0.4 + (i // 2) * 0.5, 0.32), "cream", 2, scale=(1, 0.8, 1.3))
    # saddle rack on the side wall
    for i in range(3):
        box((0.5, 0.25, 0.05), (-hw + 0.3, -1.2 + i * 0.7, 1.2), "wood_dark", 0.02)
        ball(0.22, (-hw + 0.35, -1.2 + i * 0.7, 1.35), ["wood_dark", "barn_red", "black"][i], 1, scale=(1.2, 0.8, 0.55))
    # outside: round bales and a little silo at the back corner
    hay_bale_round(-hw + 0.1, -D / 2 + 0.55, 0.08, 0.5, 0.3)
    cyl(0.7, 4.2, (hw - 0.45, hd + 0.0, 2.2), "metal", 20, 0.05, name="roof_silo")
    me_top = cyl(0.75, 0.6, (hw - 0.45, hd, 4.6), "roof_red", 20, 0.05, r2=0.05, name="roof_silo_top")


def washbay():
    W, D = 6.0, 6.0
    ground_pad(W, D, "tile", 0.1, 0.1)
    box((W - 0.8, D - 0.8, 0.02), (0, 0, 0.11), "tile", 0.01)
    # grout lines
    for i in range(-5, 6):
        box((W - 0.8, 0.03, 0.022), (0, i * 0.5, 0.115), "stone", 0.0)
        box((0.03, D - 0.8, 0.022), (i * 0.5, 0, 0.115), "stone", 0.0)
    # open pavilion: posts and a cheerful blue roof
    for x in (-2.6, 2.6):
        for y in (-2.6, 2.6):
            box((0.24, 0.24, 2.8), (x, y, 1.5), "trim", 0.05)
    box((5.6, 0.2, 0.3), (0, 2.6, 2.75), "trim", 0.03)
    box((5.6, 0.2, 0.3), (0, -2.6, 2.75), "trim", 0.03)
    box((0.2, 5.6, 0.3), (-2.6, 0, 2.75), "trim", 0.03)
    box((0.2, 5.6, 0.3), (2.6, 0, 2.75), "trim", 0.03)
    prism(6.0, 6.0, 1.4, (0, 0, 2.9), "roof_blue", 0.3, name="roof_main", rotz=True)
    gable(5.4, 0.12, 1.4 * 5.4 / 6.6, (0, 2.6, 2.9), "trim", name="roof_gable_b")
    gable(5.4, 0.12, 1.4 * 5.4 / 6.6, (0, -2.6, 2.9), "trim", name="roof_gable_f")
    # back wall with hose reel, shelves of shampoo bottles, mirror
    plank_wall(-2.5, 2.5, 2.6, 0.1, 2.0, "sky")
    cyl(0.35, 0.18, (1.6, 2.4, 1.2), "roof_green", 20, 0.03, rot=(math.radians(90), 0, 0))
    cyl(0.12, 0.25, (1.6, 2.38, 1.2), "metal", 12, rot=(math.radians(90), 0, 0))
    box((1.5, 0.3, 0.06), (-1.3, 2.4, 1.3), "wood", 0.02)
    for k, c in enumerate(["pink", "yellow", "purple", "blue", "orange"]):
        cyl(0.07, 0.22, (-1.9 + k * 0.3, 2.4, 1.45), c, 10, 0.02)
    # wash rack: two posts with ties, a drain, buckets, sponge, bubbles
    for x in (-0.9, 0.9):
        box((0.16, 0.16, 1.4), (x, 0.4, 0.8), "metal", 0.04)
        ball(0.07, (x, 0.4, 1.52), "brass", 1)
    cyl(0.25, 0.02, (0, 0, 0.13), "metal", 16)
    bucket(-1.8, -1.6, 0.1, "pink")
    bucket(-1.4, -1.8, 0.1, "yellow")
    box((0.22, 0.14, 0.09), (-1.6, -1.2, 0.17), "yellow", 0.04)
    for k in range(10):
        ball(rng.uniform(0.05, 0.12), (rng.uniform(-1.2, 1.2), rng.uniform(-0.6, 1.0), rng.uniform(0.2, 1.4)), "glass", 2)
    # hanging hose and towels on a rail
    box((1.4, 0.05, 0.05), (-2.55, -0.5, 1.6), "metal", 0.01, rot=(0, 0, math.pi / 2))
    for k, c in enumerate(["pink", "sky", "butter"]):
        box((0.04, 0.35, 0.6), (-2.5, -1.0 + k * 0.45, 1.3), c, 0.02)
    lantern(0, -2.62, 2.25, "lamp_0")


def jump_pole(x0, y0, x1, y1, z, colors):
    a, b = Vector((x0, y0, z)), Vector((x1, y1, z))
    d = b - a
    L = d.length
    ang = math.atan2(d.y, d.x)
    n = 8
    for i in range(n):
        m = a + d * ((i + 0.5) / n)
        cyl(0.065, L / n + 0.002, (m.x, m.y, m.z), colors[i % 2], 12, 0.0, rot=(0, math.radians(90), ang))


def wing(x, y, ang, colour):
    """Jump wing (upright stand) with a little flower box."""
    box((0.12, 0.12, 1.6), (x, y, 0.8), "white", 0.03, rot=(0, 0, ang))
    ox, oy = math.cos(ang + math.pi / 2) * 0.45, math.sin(ang + math.pi / 2) * 0.45
    box((0.12, 0.12, 1.3), (x + ox, y + oy, 0.65), "white", 0.03, rot=(0, 0, ang))
    for z in (0.4, 0.9, 1.25):
        box((0.06, 0.45, 0.08), (x + ox / 2, y + oy / 2, z), colour, 0.02, rot=(0, 0, ang))
    ball(0.08, (x, y, 1.63), colour, 1)


def jump_vertical(cx=0.0, cy=0.0, ang=0.0, col=("barn_red", "white"), wings=True, poles=3):
    """Vertical fence, centred on (cx, cy), crossing the line of travel."""
    ux, uy = math.cos(ang), math.sin(ang)
    half = 1.6
    for sgn in (-1, 1):
        if wings:
            wing(cx + ux * half * sgn, cy + uy * half * sgn, ang, col[0])
    for k in range(poles):
        z = 0.45 + k * 0.38
        jump_pole(cx - ux * half, cy - uy * half, cx + ux * half, cy + uy * half, z, col)
    # flower trough in front of it
    nx, ny = -uy, ux
    box((2.6, 0.35, 0.22), (cx + nx * 0.35, cy + ny * 0.35, 0.11), "wood", 0.04, rot=(0, 0, ang))
    for k in range(9):
        t = (k - 4) / 4 * 1.15
        px, py = cx + ux * t + nx * 0.35, cy + uy * t + ny * 0.35
        ball(0.11, (px, py, 0.28), "leaf", 1)
        ball(0.07, (px, py, 0.37), ["pink", "yellow", "white"][k % 3], 1)


def jump_oxer(cx=0.0, cy=0.0, ang=0.0, col=("blue", "white")):
    ux, uy = math.cos(ang), math.sin(ang)
    nx, ny = -uy, ux
    for off in (-0.45, 0.45):
        jump_vertical(cx + nx * off, cy + ny * off, ang, col, wings=(off < 0), poles=2 if off < 0 else 3)
    # wings span both rails
    for sgn in (-1, 1):
        wing(cx + ux * 1.6 * sgn + nx * 0.45, cy + uy * 1.6 * sgn + ny * 0.45, ang, col[0])


def jumping():
    W, D = 24.0, 16.0
    box((W - 0.2, D - 0.2, 0.04), (0, 0, 0.02), "grass_dark", 0.02, name="ground")
    # white rope boundary on little posts, entrance gap at x=-1 front
    x0, x1, y0, y1 = -W / 2 + 0.4, W / 2 - 0.4, -D / 2 + 0.4, D / 2 - 0.4
    pts = [(x0, y0), (x1, y0), (x1, y1), (x0, y1), (x0, y0)]
    for a, b in zip(pts[:-1], pts[1:]):
        a, b = Vector(a), Vector(b)
        n = round((b - a).length / 2.0)
        for i in range(n + 1):
            p = a + (b - a) * (i / n)
            if abs(p.x + 1.0) < 1.2 and abs(p.y - y0) < 0.1:
                continue
            cyl(0.05, 0.7, (p.x, p.y, 0.35), "white", 8)
            ball(0.07, (p.x, p.y, 0.72), "barn_red" if i % 2 else "white", 1)
        d = b - a
        for i in range(n):
            m = a + d * ((i + 0.5) / n)
            if abs(m.x + 1.0) < 1.0 and abs(m.y - y0) < 0.1:
                continue
            cyl(0.02, d.length / n, (m.x, m.y, 0.6), "white", 6, rot=(0, math.radians(90), math.atan2(d.y, d.x)))
    # a judges' hut with a striped awning and a scoreboard
    box((2.0, 1.4, 1.8), (x1 - 1.6, y1 - 1.2, 0.95), "trim", 0.05)
    box((1.3, 0.06, 0.6), (x1 - 1.6, y1 - 1.93, 1.3), "glass", 0.01)
    for k in range(6):
        box((0.36, 0.9, 0.05), (x1 - 2.5 + k * 0.36, y1 - 2.1, 1.95), ["barn_red", "white"][k % 2], 0.01, rot=(math.radians(-20), 0, 0))
    prism(2.2, 1.6, 0.6, (x1 - 1.6, y1 - 1.2, 1.85), "roof_red", 0.1, name="roof_hut")
    box((1.6, 0.1, 0.9), (x0 + 1.6, y1 - 0.3, 1.6), "roof_green", 0.04)
    for x in (x0 + 0.95, x0 + 2.25):
        cyl(0.05, 1.2, (x, y1 - 0.3, 0.6), "white", 8)
    text("1 2 3", 0.32, (x0 + 1.6, y1 - 0.36, 1.6), "white", rot=(math.radians(90), 0, 0))
    # flags at the corners
    for (x, y) in ((x0, y0), (x1, y0), (x0, y1), (x1, y1)):
        cyl(0.03, 2.4, (x, y, 1.2), "white", 8)
        box((0.02, 0.5, 0.32), (x, y + 0.26, 2.2), "yellow", 0.01)


def dressage():
    W, D = 24.0, 14.0
    ground_pad(W, D, "stone", 0.06, 0.1)
    box((W - 1.4, D - 1.4, 0.06), (0, 0, 0.09), "sand", 0.02)
    hx, hy = W / 2 - 0.5, D / 2 - 0.5
    # kick boards with letters
    ix, iy = W / 2 - 0.9, D / 2 - 0.9
    for y in (-iy, iy):
        for x0, x1 in ((-ix, -1.9), (-0.1, ix)) if y < 0 else ((-ix, ix),):
            box((x1 - x0, 0.1, 0.55), ((x0 + x1) / 2, y, 0.35), "white", 0.03)
    for x in (-ix, ix):
        box((0.1, 2 * iy, 0.55), (x, 0, 0.35), "white", 0.03)
    for s, (x, y) in {"C": (0, iy + 0.35), "B": (ix + 0.35, 0), "E": (-ix - 0.35, 0), "M": (ix - 4, iy + 0.35),
                     "H": (-ix + 4, iy + 0.35), "K": (ix - 4, -iy - 0.35), "F": (-ix + 4, -iy - 0.35)}.items():
        box((0.5, 0.5, 0.5), (x, y, 0.4), "white", 0.08)
        if abs(x) > ix:
            text(s, 0.34, (x + (0.26 if x > 0 else -0.26), y, 0.42), "roof_blue", rot=(math.radians(90), 0, math.radians(90 if x > 0 else -90)))
        else:
            text(s, 0.34, (x, y + (0.26 if y > 0 else -0.26), 0.42), "roof_blue", rot=(math.radians(90), 0, math.pi if y > 0 else 0))
    # timber frame: posts and trusses; open sides; back wall with a viewing gallery window strip
    posts_x = [-hx + i * (2 * hx / 6) for i in range(7)]
    wall_h = 4.0
    for x in posts_x:
        for y in (-hy, hy):
            box((0.3, 0.3, wall_h), (x, y, wall_h / 2 + 0.06), "wood", 0.05)
        # truss
        box((0.2, 2 * hy + 0.4, 0.3), (x, 0, wall_h + 0.1), "wood_dark", 0.04, name="roof_truss")
        for sgn in (-1, 1):
            L = math.hypot(hy + 0.2, 2.3)
            ang = math.atan2(2.3, hy + 0.2)
            box((0.18, L, 0.25), (x, sgn * (hy + 0.2) / 2, wall_h + 1.2), "wood_dark", 0.03, rot=(-sgn * ang, 0, 0), name="roof_rafter")
        box((0.16, 0.16, 2.2), (x, 0, wall_h + 1.2), "wood_dark", 0.03, name="roof_kingpost")
    for y in (-hy, hy):
        box((2 * hx + 0.3, 0.3, 0.35), (0, y, wall_h - 0.1), "wood", 0.04)
    # low half walls on the long sides (open above for light), gap at the entrance
    for y in (hy,):
        plank_wall(-hx, hx, y, 0.06, 1.3, "barn_red")
    plank_wall(-hy, hy, -hx, 0.06, 1.3, "barn_red", axis='y')
    plank_wall(-hy, hy, hx, 0.06, 1.3, "barn_red", axis='y')
    plank_wall(-hx, -2.3, -hy, 0.06, 1.3, "barn_red")
    plank_wall(0.3, hx, -hy, 0.06, 1.3, "barn_red")
    prism(W, D - 0.6, 2.5, (0, 0, wall_h + 0.05), "roof_grey", 0.4, name="roof_main")
    # skylight strips along the roof (light in the cutaway too)
    for sgn in (-1, 1):
        box((W - 2, 0.9, 0.05), (0, sgn * 2.8, wall_h + 0.05 + 2.5 * (1 - 2.8 / (D / 2 - 0.3 + 0.4)) + 0.16),
            "glass", 0.01, rot=(sgn * math.atan2(2.5, D / 2 - 0.3 + 0.4), 0, 0), name="roof_sky")
    for i, x in enumerate((-hx + 2.5, hx - 2.5)):
        lantern(x, -hy - 0.15, 3.2, "lamp_%d" % i)
    # hanging baskets on posts
    for x in posts_x[1:-1:2]:
        ball(0.22, (x, -hy - 0.35, 2.6), "leaf", 1)
        for k in range(5):
            ball(0.07, (x + math.cos(k) * 0.16, -hy - 0.35 + math.sin(k) * 0.16, 2.72), ["pink", "purple", "yellow"][k % 3], 1)
    # mirrors on the back wall
    for x in (-6, 0, 6):
        box((1.6, 0.05, 1.0), (x, iy + 0.05, 1.05), "glass", 0.01)
        box((1.75, 0.08, 1.15), (x, iy + 0.09, 1.05), "wood_light", 0.02)


def breeding():
    W, D = 10.0, 8.0
    ground_pad(W, D, "grass", 0.04, 0.1)
    # barn at the back, a small paddock in front
    hw, by0, by1 = 3.8, 0.2, 3.6
    wall_h = 2.8
    plank_wall(-hw, hw, by1, 0.04, wall_h, "lav")
    plank_wall(by0, by1, -hw, 0.04, wall_h, "lav", axis='y')
    plank_wall(by0, by1, hw, 0.04, wall_h, "lav", axis='y')
    plank_wall(-hw, -1.0, by0, 0.04, wall_h, "lav")
    plank_wall(1.0, hw, by0, 0.04, wall_h, "lav")
    box((2.0, 0.2, 0.5), (0, by0, wall_h - 0.2), "lav", 0.03)
    for x in (-hw, hw):
        for y in (by0, by1):
            box((0.24, 0.24, wall_h + 0.1), (x, y, wall_h / 2 + 0.06), "trim", 0.05)
    # arched-top doorway trim and a heart above it
    box((2.2, 0.16, 0.14), (0, by0 - 0.05, wall_h - 0.47), "trim", 0.04)
    for sgn in (-1, 1):
        box((0.14, 0.16, wall_h - 0.5), (sgn * 1.07, by0 - 0.05, (wall_h - 0.5) / 2 + 0.04), "trim", 0.04)
    for sgn in (-1, 1):
        ball(0.17, (sgn * 0.11, by0 - 0.1, wall_h + 0.55), "pink", 1, scale=(1, 0.35, 1))
    box((0.24, 0.08, 0.24), (0, by0 - 0.1, wall_h + 0.44), "pink", 0.04, rot=(0, math.radians(45), 0))
    for x in (-2.4, 2.4):
        window(x, by0 - 0.02, 1.6, 1.0, 0.8, face=-1)
    gable(2 * hw, 0.14, 1.9 * (2 * hw) / (2 * hw + 0.8), (0, by0, wall_h + 0.04), "lav", name="roof_gable_f")
    gable(2 * hw, 0.14, 1.9 * (2 * hw) / (2 * hw + 0.8), (0, by1, wall_h + 0.04), "lav", name="roof_gable_b")
    prism(by1 - by0 + 0.1, 2 * hw, 1.9, (0, (by0 + by1) / 2, wall_h + 0.04), "roof_blue", 0.4, name="roof_main", rotz=True)
    box((0.28, by1 - by0 + 0.9, 0.16), (0, (by0 + by1) / 2, wall_h + 2.02), "trim", 0.05, name="roof_ridge")
    weathervane(0, (by0 + by1) / 2, wall_h + 1.95, "heart")
    # inside: two roomy foaling stalls with straw
    box((0.1, by1 - by0 - 0.3, 1.3), (0, (by0 + by1) / 2 + 0.15, 0.7), "wood", 0.02)
    for x in (-1.9, 1.9):
        ball(0.9, (x, 2.0, 0.05), "hay", 1, scale=(1.6, 1.2, 0.2))
    # front paddock with a little shelter and a toy ball
    py0 = -D / 2 + 0.4
    rail_fence([(-hw - 0.6, by0 - 0.1), (-hw - 0.6, py0), (-0.9, py0)], "trim", "wood_light", 1.2, 2, 2.0)
    rail_fence([(0.9, py0), (hw + 0.6, py0), (hw + 0.6, by0 - 0.1)], "trim", "wood_light", 1.2, 2, 2.0)
    ball(0.3, (-2.6, -2.0, 0.34), "pink", 2)
    box((1.2, 0.5, 0.4), (2.6, -2.6, 0.24), "wood_light", 0.05)
    box((1.05, 0.38, 0.05), (2.6, -2.6, 0.44), "water", 0.02)
    for k in range(10):
        ball(0.07, (rng.uniform(-4.4, 4.4), rng.uniform(-3.4, -0.4), 0.06), ["white", "yellow", "pink"][k % 3], 1)
    lantern(-1.2, by0 - 0.12, 2.0, "lamp_0")
    lantern(1.2, by0 - 0.12, 2.0, "lamp_1")


# =================================================================== NATURE / PROPS
def tree_oak():
    cyl(0.22, 2.2, (0, 0, 1.1), "bark", 10, 0.04, r2=0.16)
    for a in (0.6, 2.7, 4.6):
        box((0.12, 0.12, 1.0), (math.cos(a) * 0.25, math.sin(a) * 0.25, 1.9), "bark", 0.03, rot=(math.cos(a) * 0.6, math.sin(a) * -0.6, 0))
    for (x, y, z, r, m) in ((0, 0, 3.1, 1.25, "leaf"), (0.8, 0.3, 2.7, 0.85, "leaf2"), (-0.7, 0.4, 2.8, 0.9, "leaf"),
                            (0.1, -0.8, 2.75, 0.85, "leaf3"), (0.2, 0.7, 3.6, 0.8, "leaf2"), (-0.4, -0.3, 3.7, 0.75, "leaf")):
        ball(r, (x, y, z), m, 3, jitter=0.05)
    for k in range(5):
        a = k * 1.3
        ball(0.09, (math.cos(a) * 1.1, math.sin(a) * 1.1, 2.9 + 0.3 * math.sin(k)), "barn_red", 1)   # apples


def tree_round():
    cyl(0.14, 1.8, (0, 0, 0.9), "bark", 8, 0.03, r2=0.1)
    ball(1.0, (0, 0, 2.5), "leaf2", 2, jitter=0.05)
    ball(0.6, (0.45, 0.2, 2.9), "leaf", 2, jitter=0.05)


def tree_pine():
    cyl(0.16, 1.2, (0, 0, 0.6), "bark", 8, 0.03)
    for i, (z, r) in enumerate(((1.1, 1.3), (2.0, 1.05), (2.8, 0.8), (3.5, 0.55))):
        cyl(r, 1.2, (0, 0, z + 0.6), "pine", 10, 0.06, r2=0.08)
    ball(0.12, (0, 0, 4.75), "yellow", 1)


def bush():
    for (x, y, z, r) in ((0, 0, 0.45, 0.55), (0.45, 0.1, 0.35, 0.4), (-0.4, 0.15, 0.35, 0.42), (0.1, -0.35, 0.3, 0.38)):
        ball(r, (x, y, z), "leaf", 2, jitter=0.07)
    for k in range(7):
        a = k * 0.9
        ball(0.07, (math.cos(a) * 0.5, math.sin(a) * 0.45, 0.55 + 0.15 * math.sin(k * 2)), ["pink", "white", "yellow"][k % 3], 1)


def hedge():
    box((2.0, 0.8, 1.1), (0, 0, 0.6), "leaf3", 0.3, name="hedge")
    for k in range(5):
        ball(0.34, (-0.8 + k * 0.4, 0, 1.1), "leaf3", 1, jitter=0.08)
    for k in range(6):
        ball(0.05, (-0.85 + k * 0.34, -0.42, 0.4 + 0.4 * (k % 2)), "white", 1)


def flowers():
    cols = ["pink", "yellow", "purple", "white", "orange", "blue"]
    for k in range(14):
        a, r = rng.uniform(0, math.tau), rng.uniform(0, 0.45)
        x, y = math.cos(a) * r, math.sin(a) * r
        h = rng.uniform(0.2, 0.38)
        cyl(0.012, h, (x, y, h / 2), "leaf", 5, 0)
        c = cols[k % len(cols)]
        for p in range(5):
            pa = p / 5 * math.tau
            ball(0.035, (x + math.cos(pa) * 0.04, y + math.sin(pa) * 0.04, h), c, 1, scale=(1, 1, 0.5))
        ball(0.025, (x, y, h + 0.01), "yellow" if c != "yellow" else "orange", 1)
    for k in range(5):
        a = rng.uniform(0, math.tau)
        ball(0.12, (math.cos(a) * 0.3, math.sin(a) * 0.3, 0.06), "leaf2", 1, scale=(1, 1, 0.5))


def hay_bale():
    hay_bale_round(0, 0, 0, 0.6, 0)


def fence_post_rail():
    rail_fence([(-1.0, 0), (1.0, 0)], "wood_light", "wood_light", 1.2, 2, 2.0)



# =================================================================== DECOR
def welcome_sign():
    for x in (-1.1, 1.1):
        box((0.16, 0.16, 1.9), (x, 0, 0.95), "wood", 0.04)
        ball(0.11, (x, 0, 1.93), "wood_light", 1)
    box((2.6, 0.12, 0.75), (0, 0, 1.45), "cream", 0.06)
    box((2.75, 0.14, 0.1), (0, 0, 1.85), "roof_green", 0.04)
    box((2.75, 0.14, 0.1), (0, 0, 1.05), "roof_green", 0.04)
    text("Meadowbrook", 0.34, (0, -0.08, 1.48), "roof_green", depth=0.03)
    for x in (-0.95, 0.95):                         # horseshoes either side
        for a in range(7):
            ang = math.pi * (0.15 + 0.7 * a / 6) + math.pi
            box((0.05, 0.04, 0.05), (x + math.cos(ang) * 0.1, -0.08, 1.45 - math.sin(ang) * 0.1), "brass", 0.01)
    for k in range(10):
        a = k / 10 * math.tau
        ball(0.14, (math.cos(a) * 0.5, -0.4 + math.sin(a) * 0.25, 0.12), "leaf", 1)
        ball(0.08, (math.cos(a) * 0.5, -0.4 + math.sin(a) * 0.25, 0.24), ["pink", "yellow", "purple", "white"][k % 4], 1)


def trophy():
    box((0.36, 0.36, 0.12), (0, 0, 0.06), "wood_dark", 0.03)
    box((0.26, 0.26, 0.1), (0, 0, 0.17), "wood_dark", 0.03)
    cyl(0.04, 0.2, (0, 0, 0.32), "brass", 12)
    cyl(0.18, 0.32, (0, 0, 0.6), "brass", 20, 0.02, r2=0.08) if False else None
    cyl(0.08, 0.3, (0, 0, 0.58), "brass", 20, 0.02, r2=0.2)
    ball(0.2, (0, 0, 0.74), "brass", 2, scale=(1, 1, 0.35))
    for sx in (-1, 1):
        cyl(0.025, 0.22, (sx * 0.24, 0, 0.62), "brass", 8, rot=(0, 0, 0))
        ball(0.04, (sx * 0.24, 0, 0.74), "brass", 1)
        ball(0.04, (sx * 0.24, 0, 0.5), "brass", 1)
    ball(0.05, (0, -0.12, 0.6), "barn_red", 1)


def rosette():
    for k in range(16):
        a = k / 16 * math.tau
        ball(0.07, (math.cos(a) * 0.16, 0, 0.5 + math.sin(a) * 0.16), "blue", 1, scale=(1, 0.3, 1))
    cyl(0.12, 0.04, (0, -0.02, 0.5), "white", 20, 0.01, rot=(math.radians(90), 0, 0))
    cyl(0.07, 0.05, (0, -0.04, 0.5), "brass", 16, 0.01, rot=(math.radians(90), 0, 0))
    for sx in (-1, 1):
        box((0.1, 0.02, 0.36), (sx * 0.06, 0.01, 0.2), "blue", 0.01, rot=(0, sx * 0.25, 0))


def bench():
    for x in (-0.7, 0.7):
        box((0.1, 0.45, 0.45), (x, 0, 0.22), "black", 0.03)
        box((0.1, 0.06, 0.5), (x, 0.22, 0.65), "black", 0.02)
    for k in range(3):
        box((1.7, 0.13, 0.05), (0, -0.15 + k * 0.15, 0.47), "wood_light", 0.02)
    for k in range(2):
        box((1.7, 0.05, 0.12), (0, 0.24, 0.62 + k * 0.17), "wood_light", 0.02)


def picnic_table():
    box((1.8, 0.8, 0.07), (0, 0, 0.75), "wood_light", 0.02)
    for sy in (-1, 1):
        box((1.8, 0.28, 0.06), (0, sy * 0.65, 0.45), "wood_light", 0.02)
        for x in (-0.7, 0.7):
            box((0.08, 0.08, 1.0), (x, sy * 0.3, 0.42), "wood", 0.02, rot=(sy * 0.55, 0, 0))
    for k in range(6):
        box((0.29, 0.81, 0.08), (-0.75 + k * 0.3, 0, 0.8), ["barn_red", "white"][k % 2], 0.005)
    ball(0.08, (0.3, 0.1, 0.86), "barn_red", 1)
    ball(0.07, (0.45, 0.05, 0.85), "leaf2", 1)


def wheelbarrow():
    cyl(0.18, 0.08, (0, -0.55, 0.18), "black", 16, 0.02, rot=(0, math.radians(90), 0))
    box((0.6, 0.8, 0.28), (0, 0, 0.45), "roof_green", 0.08)
    box((0.5, 0.7, 0.05), (0, 0, 0.6), "hay", 0.02)
    ball(0.22, (0, 0, 0.6), "hay", 1, scale=(1.1, 1.4, 0.5))
    for sx in (-1, 1):
        box((0.05, 1.3, 0.05), (sx * 0.25, 0.1, 0.38), "wood", 0.01, rot=(0.15, 0, 0))
        box((0.05, 0.05, 0.3), (sx * 0.22, 0.25, 0.15), "wood", 0.01)


def water_trough():
    box((1.6, 0.6, 0.5), (0, 0, 0.3), "metal", 0.08)
    box((1.45, 0.45, 0.05), (0, 0, 0.53), "water", 0.02)
    for x in (-0.65, 0.65):
        box((0.08, 0.55, 0.08), (x, 0, 0.05), "black", 0.02)


def mailbox():
    box((0.1, 0.1, 1.1), (0, 0, 0.55), "wood", 0.02)
    box((0.3, 0.5, 0.25), (0, 0, 1.2), "barn_red", 0.08)
    cyl(0.15, 0.5, (0, 0, 1.33), "barn_red", 16, 0.02, rot=(math.radians(90), 0, 0))
    box((0.03, 0.15, 0.2), (0.17, 0.12, 1.4), "yellow", 0.01)


def pond():
    me = bpy.data.meshes.new("pond"); bm = bmesh.new()
    bmesh.ops.create_circle(bm, cap_ends=True, segments=40, radius=1.0)
    for v in bm.verts:
        a = math.atan2(v.co.y, v.co.x)
        v.co.x *= 2.0 + 0.25 * math.sin(a * 3)
        v.co.y *= 1.4 + 0.2 * math.cos(a * 2)
    bm.to_mesh(me); bm.free()
    ob = _link(me, "water"); ob.location = (0, 0, 0.03); _finish(ob, "water", 0)
    for k in range(18):
        a = k / 18 * math.tau
        r = 2.2 + 0.25 * math.sin(a * 3)
        ball(rng.uniform(0.16, 0.26), (math.cos(a) * r, math.sin(a) * (1.55 + 0.2 * math.cos(a * 2)), 0.05), "stone", 1, scale=(1, 1, 0.55), jitter=0.12)
    for k in range(5):
        x, y = rng.uniform(-1.3, 1.3), rng.uniform(-0.8, 0.8)
        cyl(0.18, 0.02, (x, y, 0.05), "leaf2", 14, 0)
        if k % 2 == 0:
            ball(0.05, (x + 0.05, y, 0.09), "pink", 1)
    for k in range(6):
        a = rng.uniform(0, math.tau)
        x, y = math.cos(a) * 2.1, math.sin(a) * 1.5
        for j in range(3):
            cyl(0.015, 0.7, (x + j * 0.05, y, 0.35), "leaf3", 5, 0, rot=(0.1 * j, 0, 0))
        cyl(0.03, 0.15, (x, y, 0.68), "wood_dark", 6, 0)
    duck(0.4, 0.2, 0.06, 0.5)
    duck(-0.5, -0.3, 0.06, 2.4, small=True)
    duck(-0.2, -0.5, 0.06, 2.0, small=True)


def duck(x, y, z, rot, small=False):
    s = 0.55 if small else 1.0
    c = "yellow" if small else "white"
    ux, uy = math.cos(rot), math.sin(rot)
    ball(0.13 * s, (x, y, z + 0.08 * s), c, 2, scale=(1.4, 1, 0.8))
    ball(0.08 * s, (x + ux * 0.13 * s, y + uy * 0.13 * s, z + 0.2 * s), c, 2)
    ball(0.035 * s, (x + ux * 0.21 * s, y + uy * 0.21 * s, z + 0.19 * s), "orange", 1, scale=(1.4, 1, 0.5))
    for sx in (-1, 1):
        ball(0.013 * s, (x + ux * 0.16 * s - uy * sx * 0.05 * s, y + uy * 0.16 * s + ux * sx * 0.05 * s, z + 0.23 * s), "black", 1)


def windmill():
    cyl(0.12, 6.0, (0, 0, 3.0), "metal", 10, 0.02, r2=0.06)
    for k in range(4):
        a = k / 4 * math.tau + math.pi / 4
        box((0.06, 0.06, 6.2), (math.cos(a) * 0.55, math.sin(a) * 0.55, 3.0), "metal", 0.01, rot=(math.sin(a) * -0.09, math.cos(a) * 0.09, 0))
    box((0.4, 0.6, 0.3), (0, 0.1, 6.1), "barn_red", 0.06, name="body_head")
    box((0.05, 1.0, 0.6), (0, 0.85, 6.15), "white", 0.02)
    # blades on their own node so the game can spin them about Y (glTF Z)
    for k in range(12):
        a = k / 12 * math.tau
        box((0.2, 0.03, 1.1), (math.sin(a) * 0.65, -0.25, 6.1 + math.cos(a) * 0.65), "white" if k % 2 else "barn_red", 0.02,
            rot=(0, -a, 0), name="spin_blade")
    cyl(0.12, 0.1, (0, -0.25, 6.1), "barn_red", 12, rot=(math.radians(90), 0, 0), name="spin_hub")


def rocks():
    for k in range(4):
        ball(rng.uniform(0.2, 0.45), (rng.uniform(-0.5, 0.5), rng.uniform(-0.4, 0.4), 0.08), "stone", 1, scale=(1.2, 1, 0.65), jitter=0.15)
    ball(0.1, (0.4, -0.3, 0.05), "leaf2", 1)


def mushrooms():
    for k in range(5):
        x, y = rng.uniform(-0.25, 0.25), rng.uniform(-0.25, 0.25)
        h = rng.uniform(0.08, 0.18)
        cyl(0.025, h, (x, y, h / 2), "cream", 8, 0.005)
        ball(0.06 + h * 0.3, (x, y, h), "barn_red", 2, scale=(1, 1, 0.55))
        for j in range(3):
            a = j * 2.1
            ball(0.012, (x + math.cos(a) * 0.04, y + math.sin(a) * 0.04, h + 0.03), "white", 1)


def lamp_post():
    cyl(0.12, 0.25, (0, 0, 0.12), "black", 12, 0.02)
    cyl(0.05, 2.6, (0, 0, 1.45), "black", 10, 0.01)
    box((0.3, 0.3, 0.05), (0, 0, 2.75), "black", 0.02)
    ball(0.14, (0, 0, 2.92), "lamp", 2, name="lamp_0")
    cyl(0.2, 0.15, (0, 0, 3.12), "black", 4, 0.02, r2=0.02)
    ball(0.15, (0, 0.15, 1.8), "leaf", 1)
    for k in range(4):
        ball(0.06, (math.cos(k) * 0.1, 0.18 + math.sin(k) * 0.08, 1.85), ["pink", "purple"][k % 2], 1)


def bunting():
    for x in (-3, 3):
        cyl(0.06, 3.0, (x, 0, 1.5), "white", 8)
        ball(0.08, (x, 0, 3.02), "barn_red", 1)
    cols = ["barn_red", "yellow", "blue", "roof_green", "pink", "orange"]
    n = 14
    for k in range(n):
        t = (k + 0.5) / n
        x = -3 + 6 * t
        z = 2.8 - 0.5 * math.sin(math.pi * t)
        me = bpy.data.meshes.new("flag"); bm = bmesh.new()
        a = bm.verts.new((-0.16, 0, 0)); b = bm.verts.new((0.16, 0, 0)); c = bm.verts.new((0, 0, -0.34))
        bm.faces.new([a, b, c]); bm.to_mesh(me); bm.free()
        ob = _link(me, "flag"); ob.location = (x, 0, z)
        sol = ob.modifiers.new("sol", 'SOLIDIFY'); sol.thickness = 0.015
        _finish(ob, cols[k % len(cols)], 0)


def dog():
    # a friendly farm dog sitting
    ball(0.22, (0, 0.05, 0.3), "wood_light", 2, scale=(0.85, 1.1, 1.0))
    ball(0.16, (0, -0.12, 0.55), "wood_light", 2)
    ball(0.08, (0, -0.27, 0.52), "cream", 2, scale=(1, 1.2, 0.8))
    ball(0.03, (0, -0.35, 0.54), "black", 1)
    for sx in (-1, 1):
        ball(0.025, (sx * 0.07, -0.24, 0.6), "black", 1)
        ball(0.08, (sx * 0.13, -0.08, 0.6), "wood", 1, scale=(0.5, 0.6, 1.2))
        box((0.07, 0.07, 0.25), (sx * 0.08, -0.12, 0.12), "wood_light", 0.03)
        ball(0.09, (sx * 0.12, 0.12, 0.1), "wood_light", 1, scale=(0.8, 1.4, 0.6))
    box((0.04, 0.25, 0.04), (0, 0.3, 0.12), "wood_light", 0.02, rot=(0.6, 0, 0.4), name="body_tail")
    cyl(0.12, 0.04, (0, -0.1, 0.45), "barn_red", 16, 0.01)


def cat():
    ball(0.13, (0, 0.04, 0.13), "orange", 2, scale=(0.8, 1.2, 0.9))
    ball(0.1, (0, -0.1, 0.27), "orange", 2)
    for sx in (-1, 1):
        cyl(0.04, 0.07, (sx * 0.055, -0.1, 0.38), "orange", 4, 0, r2=0.005)
        ball(0.018, (sx * 0.04, -0.19, 0.29), "roof_green", 1)
    ball(0.015, (0, -0.2, 0.26), "pink", 1)
    for k in range(4):
        ball(0.04, (0.09 + k * 0.03, 0.1 + k * 0.04, 0.05 + k * 0.05), "orange", 1)


def butterfly():
    cols = ("orange", "blue")
    for sx in (-1, 1):
        ball(0.06, (sx * 0.055, 0.02, 0.0), cols[0], 1, scale=(1, 0.8, 0.12), name="body_wing_up")
        ball(0.04, (sx * 0.045, -0.04, -0.01), cols[1], 1, scale=(1, 0.8, 0.12), name="body_wing_lo")
    ball(0.015, (0, 0, 0), "black", 1, scale=(1, 3.5, 1))


def bird():
    ball(0.07, (0, 0, 0.07), "blue", 2, scale=(0.9, 1.3, 0.9))
    ball(0.05, (0, -0.07, 0.13), "blue", 2)
    ball(0.02, (0, -0.12, 0.13), "orange", 1, scale=(1, 1.5, 0.6))
    ball(0.04, (0, -0.02, 0.06), "orange", 1, scale=(0.9, 1, 0.7))
    for sx in (-1, 1):
        ball(0.012, (sx * 0.03, -0.1, 0.15), "black", 1)
        ball(0.05, (sx * 0.06, 0.02, 0.09), "blue", 1, scale=(0.3, 1.2, 0.6))


def pumpkin_patch():
    for k in range(4):
        x, y = rng.uniform(-0.6, 0.6), rng.uniform(-0.4, 0.4)
        r = rng.uniform(0.15, 0.25)
        for j in range(6):
            a = j / 6 * math.tau
            ball(r * 0.6, (x + math.cos(a) * r * 0.45, y + math.sin(a) * r * 0.45, r * 0.6), "orange", 2, scale=(1, 1, 0.9))
        cyl(0.03, 0.1, (x, y, r * 1.15), "leaf3", 6, 0)
        ball(0.1, (x + 0.15, y + 0.1, 0.03), "leaf", 1, scale=(1, 1, 0.3))


DECOR = [("welcome_sign", welcome_sign), ("trophy", trophy), ("rosette", rosette), ("bench", bench),
         ("picnic_table", picnic_table), ("wheelbarrow", wheelbarrow), ("water_trough", water_trough),
         ("mailbox", mailbox), ("pond", pond), ("windmill", windmill), ("rocks", rocks), ("mushrooms", mushrooms),
         ("lamp_post", lamp_post), ("bunting", bunting), ("dog", dog), ("cat", cat), ("butterfly", butterfly),
         ("bird", bird), ("pumpkin_patch", pumpkin_patch)]


def horse_trailer():
    # cute pickup truck (front at -Y) towing a round-topped horse trailer
    tx = 0.0
    # truck
    box((1.9, 2.6, 0.7), (tx, -2.6, 0.75), "blue", 0.15)                     # body
    box((1.8, 1.4, 0.85), (tx, -2.3, 1.45), "blue", 0.2)                     # cab
    box((1.7, 0.08, 0.6), (tx, -3.0, 1.5), "glass", 0.04, rot=(math.radians(-15), 0, 0))
    for sx in (-1, 1):
        box((0.06, 1.0, 0.5), (tx + sx * 0.91, -2.25, 1.5), "glass", 0.02)
        ball(0.09, (tx + sx * 0.6, -3.93, 0.85), "yellow", 1)                 # headlights
        for y in (-3.3, -1.75):
            cyl(0.38, 0.3, (tx + sx * 0.92, y, 0.38), "black", 20, 0.08, rot=(0, math.radians(90), 0))
            cyl(0.2, 0.32, (tx + sx * 0.92, y, 0.38), "metal", 16, 0.04, rot=(0, math.radians(90), 0))
    box((1.95, 0.2, 0.25), (tx, -3.92, 0.5), "metal", 0.06)                   # bumper
    box((0.9, 0.06, 0.25), (tx, -3.92, 0.78), "metal", 0.03)                  # grille
    cyl(0.05, 1.0, (tx, -0.9, 0.5), "metal", 8, rot=(math.radians(90), 0, 0))  # hitch
    # trailer
    box((2.0, 3.4, 1.5), (tx, 1.3, 1.25), "white", 0.12)
    cyl(0.98, 3.34, (tx, 1.3, 2.0), "white", 24, 0.05, rot=(math.radians(90), 0, 0))
    box((2.04, 3.44, 0.18), (tx, 1.3, 0.62), "barn_red", 0.05)
    box((2.04, 3.44, 0.12), (tx, 1.3, 1.55), "barn_red", 0.04)
    for sx in (-1, 1):
        box((0.05, 0.7, 0.4), (tx + sx * 1.0, 0.6, 1.85), "glass", 0.02)
        box((0.05, 0.7, 0.4), (tx + sx * 1.0, 1.9, 1.85), "glass", 0.02)
        cyl(0.36, 0.3, (tx + sx * 1.0, 1.3, 0.36), "black", 20, 0.08, rot=(0, math.radians(90), 0))
        cyl(0.18, 0.32, (tx + sx * 1.0, 1.3, 0.36), "metal", 16, 0.04, rot=(0, math.radians(90), 0))
        ball(0.08, (tx + sx * 0.8, 3.02, 0.9), "barn_red", 1)
    # a horseshoe logo and a heart on the side
    for sx in (-1, 1):
        for a in range(9):
            ang = math.pi * (0.1 + 0.8 * a / 8) + math.pi
            box((0.03, 0.08, 0.08), (tx + sx * 1.03, 1.3 + math.cos(ang) * 0.28, 1.15 - math.sin(ang) * 0.28), "brass", 0.01)
    box((1.6, 0.06, 1.2), (tx, 3.0, 1.3), "white", 0.04, name="body_ramp")


def grandstand():
    for r in range(4):
        box((6.0, 0.7, 0.35 + r * 0.45), (0, r * 0.7, (0.35 + r * 0.45) / 2), "wood_light", 0.04)
        box((6.0, 0.4, 0.08), (0, r * 0.7 - 0.12, 0.35 + r * 0.45 + 0.04), ["barn_red", "blue", "yellow", "roof_green"][r], 0.03)
    for x in (-2.9, 2.9):
        box((0.12, 0.12, 3.6), (x, 2.4, 1.8), "white", 0.03)
        box((0.12, 0.12, 3.0), (x, -0.4, 1.5), "white", 0.03)
    for k in range(10):
        box((0.62, 3.2, 0.06), (-2.8 + k * 0.62, 1.0, 3.3), ["barn_red", "white"][k % 2], 0.02, rot=(math.radians(-10), 0, 0), name="roof_awning")
    for x in (-2.9, 0, 2.9):
        cyl(0.03, 1.0, (x, -0.5, 3.6), "white", 6)
        box((0.02, 0.5, 0.3), (x, -0.25, 3.95), ["yellow", "pink", "blue"][int(x + 3) % 3], 0.01)


def podium():
    for x, h, c, n in ((0, 0.9, "yellow", "1"), (-1.1, 0.6, "metal", "2"), (1.1, 0.4, "pot", "3")):
        box((1.0, 1.0, h), (x, 0, h / 2), "white", 0.08)
        box((1.04, 1.04, 0.12), (x, 0, h - 0.03), c, 0.04)
        text(n, 0.42, (x, -0.52, h * 0.5), c, depth=0.04)


def carrot():
    cyl(0.07, 0.4, (0, 0, 0.2), "orange", 12, 0.02, r2=0.012, rot=(0, math.radians(180), 0))
    for k in range(3):
        a = k * 2.1
        box((0.03, 0.03, 0.16), (math.cos(a) * 0.02, math.sin(a) * 0.02, 0.47), "leaf", 0.01, rot=(math.cos(a) * 0.3, math.sin(a) * 0.3, 0))


def apple():
    ball(0.12, (0, 0, 0.12), "barn_red", 3, scale=(1, 1, 0.9))
    cyl(0.01, 0.07, (0, 0, 0.25), "bark", 6, 0)
    ball(0.04, (0.04, 0, 0.27), "leaf", 1, scale=(1.4, 0.4, 0.7))


def brush():
    box((0.32, 0.14, 0.08), (0, 0, 0.12), "wood_light", 0.04)
    box((0.22, 0.06, 0.03), (0, 0, 0.17), "barn_red", 0.01)
    for k in range(18):
        x = -0.12 + (k % 6) * 0.048
        y = -0.045 + (k // 6) * 0.045
        cyl(0.012, 0.07, (x, y, 0.045), "hay_dark", 5, 0)


def horseshoe():
    for a in range(15):
        ang = math.pi * (-0.15 + 1.3 * a / 14)
        box((0.07, 0.04, 0.05), (math.cos(ang) * 0.14, 0, math.sin(ang) * 0.14 + 0.16), "brass", 0.012, rot=(0, -ang, 0))
    for a in (2, 5, 9, 12):
        ang = math.pi * (-0.15 + 1.3 * a / 14)
        ball(0.012, (math.cos(ang) * 0.14, -0.03, math.sin(ang) * 0.14 + 0.16), "black", 1)


# =================================================================== FARM FRIENDS
# Homes for the farm animals. Wall materials (barn_red/butter/sky) and roof_*
# materials are what the game's "Paint your barn" recolours.

def sunflower(x, y, h=1.1, lean=0.0):
    cyl(0.025, h, (x, y, h / 2), "leaf3", 6, 0)
    for s in (-1, 1):
        ball(0.07, (x + s * 0.06, y, h * 0.5), "leaf", 1, scale=(1.4, 0.4, 0.7))
    cyl(0.17, 0.05, (x, y - 0.03, h + 0.05), "yellow", 16, 0.01, rot=(math.radians(70 + lean), 0, 0))
    cyl(0.08, 0.06, (x, y - 0.05, h + 0.05), "wood_dark", 12, 0.01, rot=(math.radians(70 + lean), 0, 0))


def ramp(x, y0, y1, z_top, w=0.4, mat="wood_light"):
    """Plank ramp from ground at y0 up to height z_top at y1 (y1 > y0 means it rises toward the back)."""
    L = math.hypot(y1 - y0, z_top)
    ang = math.atan2(z_top, y1 - y0)
    box((w, L, 0.05), (x, (y0 + y1) / 2, z_top / 2 + 0.03), mat, 0.01, rot=(ang, 0, 0))
    n = int(L / 0.18)
    for i in range(1, n):
        t = i / n
        box((w, 0.04, 0.03), (x, y0 + (y1 - y0) * t, z_top * t + 0.07), "wood_dark", 0.005, rot=(ang, 0, 0))


def heart(x, y, z, s=1.0, mat="pink"):
    for sgn in (-1, 1):
        ball(0.09 * s, (x + sgn * 0.06 * s, y, z + 0.08 * s), mat, 1, scale=(1, 0.3, 1))
    box((0.13 * s, 0.04 * s, 0.13 * s), (x, y, z), mat, 0.02, rot=(0, math.radians(45), 0))


def chicken_coop():
    ground_pad(3.9, 3.9, "dirt", 0.04)
    e = 1.85
    rail_fence([(-e, -e), (e, -e), (e, e), (-e, e), (-e, -e)], "white", "white", h=0.7, rails=2, post_every=0.95, gaps=[(0, -e)])
    hx, hy, base = 0.3, 0.95, 0.45
    for x in (hx - 0.85, hx + 0.85):
        for y in (hy - 0.5, hy + 0.5):
            box((0.12, 0.12, base), (x, y, base / 2), "wood_dark", 0.02)
    box((1.95, 1.25, 0.08), (hx, hy, base + 0.04), "wood", 0.02)
    box((1.9, 1.2, 1.0), (hx, hy, base + 0.58), "barn_red", 0.04, name="wall")
    for x in (hx - 0.95, hx + 0.95):
        for y in (hy - 0.6, hy + 0.6):
            box((0.1, 0.1, 1.04), (x, y, base + 0.58), "trim", 0.02)
    box((0.42, 0.05, 0.52), (hx - 0.45, hy - 0.61, base + 0.36), "black", 0.01)                 # pop hole
    box((0.54, 0.07, 0.07), (hx - 0.45, hy - 0.63, base + 0.65), "trim", 0.01)
    cyl(0.19, 0.04, (hx + 0.4, hy - 0.61, base + 0.68), "trim", 20, 0.01, rot=(math.radians(90), 0, 0))
    cyl(0.15, 0.05, (hx + 0.4, hy - 0.62, base + 0.68), "glass", 20, 0.01, rot=(math.radians(90), 0, 0))
    ramp(hx - 0.45, hy - 1.65, hy - 0.6, base + 0.08)
    prism(1.9, 1.2, 0.55, (hx, hy, base + 1.08), "roof_green", 0.16, name="roof_main")
    for s in (-1, 1):
        gable(1.2, 0.1, 0.55, (hx + s * 0.95, hy, base + 1.08), "barn_red", name="roof_gable", rotz=True)
    # nesting box on the side with its own little roof
    box((0.5, 0.85, 0.45), (hx + 1.2, hy, base + 0.33), "barn_red", 0.03, name="wall")
    box((0.62, 0.95, 0.06), (hx + 1.22, hy, base + 0.6), "roof_green", 0.02, rot=(0, math.radians(-18), 0), name="roof_nest")
    # feeder, water dish, straw
    cyl(0.12, 0.4, (-1.25, -0.55, 0.24), "metal", 14, 0.02)
    cyl(0.26, 0.05, (-1.25, -0.55, 0.07), "metal", 18, 0.01)
    cyl(0.12, 0.06, (-1.25, -0.55, 0.47), "roof_red", 14, 0.02, r2=0.05)
    cyl(0.22, 0.08, (-1.2, 0.45, 0.08), "blue", 18, 0.02)
    cyl(0.18, 0.02, (-1.2, 0.45, 0.12), "water", 18, 0)
    for k in range(14):
        ball(rng.uniform(0.08, 0.16), (rng.uniform(-1.6, 1.6), rng.uniform(-1.6, 0.2), 0.04), "hay", 1, scale=(1.6, 1.0, 0.18), jitter=0.2)
    sunflower(1.55, -1.55, 1.1, 5)
    sunflower(1.6, -1.15, 0.95, -8)
    sunflower(-1.6, 1.6, 1.05, 0)


def goat_pen():
    ground_pad(5.9, 5.9, "dirt", 0.04)
    e = 2.85
    rail_fence([(-e, -e), (e, -e), (e, e), (-e, e), (-e, -e)], "wood", "wood_light", h=1.1, rails=3, post_every=1.43, gaps=[(0, -e)])
    sx, sy = -1.45, 1.75
    box((2.2, 1.4, 1.6), (sx, sy, 0.84), "butter", 0.04, name="wall")
    box((0.85, 0.05, 1.15), (sx + 0.2, sy - 0.71, 0.62), "black", 0.01)
    box((1.0, 0.08, 0.1), (sx + 0.2, sy - 0.73, 1.24), "trim", 0.02)
    for x in (sx - 1.1, sx + 1.1):
        for y in (sy - 0.7, sy + 0.7):
            box((0.12, 0.12, 1.64), (x, y, 0.84), "trim", 0.02)
    prism(2.2, 1.4, 0.6, (sx, sy, 1.64), "roof_red", 0.22, name="roof_main")
    for s in (-1, 1):
        gable(1.4, 0.1, 0.6, (sx + s * 1.1, sy, 1.64), "butter", name="roof_gable", rotz=True)
    # hay rack on the shed's side
    box((0.12, 1.0, 0.9), (sx + 1.22, sy, 0.95), "wood_dark", 0.02)
    for k in range(5):
        box((0.04, 0.04, 0.8), (sx + 1.32, sy - 0.4 + k * 0.2, 0.95), "wood_dark", 0.005)
    ball(0.4, (sx + 1.3, sy, 1.15), "hay", 1, scale=(0.4, 1.1, 0.6), jitter=0.15)
    # goat playground: stacked hay bales, a cable-spool table with a ramp, a big rock
    hay_bale_square(1.25, 1.8, 0.04)
    hay_bale_square(1.25, 1.33, 0.04)
    hay_bale_square(1.25, 1.56, 0.44)
    cyl(0.55, 0.08, (1.4, -0.9, 0.6), "wood_light", 24, 0.02)
    cyl(0.25, 0.52, (1.4, -0.9, 0.3), "wood_dark", 16, 0.02)
    cyl(0.55, 0.06, (1.4, -0.9, 0.07), "wood_light", 24, 0.02)
    ramp(1.4, -2.5, -1.42, 0.62, 0.32)
    ball(0.55, (-1.55, -1.3, 0.12), "stone", 2, scale=(1.3, 1.0, 0.6), jitter=0.08)
    ball(0.3, (-1.0, -1.65, 0.08), "stone", 1, scale=(1.2, 1.0, 0.6), jitter=0.1)
    # trough and bucket
    box((1.2, 0.4, 0.3), (0.0, 2.45, 0.2), "wood", 0.03)
    box((1.1, 0.3, 0.05), (0.0, 2.45, 0.33), "hay", 0.01)
    bucket(0.9, 2.5, 0.04, "blue")
    for k in range(10):
        ball(rng.uniform(0.08, 0.14), (rng.uniform(-2.4, 2.4), rng.uniform(-2.4, 2.4), 0.04), "hay", 1, scale=(1.6, 1.0, 0.18), jitter=0.2)


def bunny_hutch():
    ground_pad(3.9, 3.9, "grass_dark", 0.03)
    e = 1.85
    rail_fence([(-e, -e), (e, -e), (e, e), (-e, e), (-e, -e)], "white", "white", h=0.45, rails=2, post_every=0.93, gaps=[(0, -e)])
    hy, base = 1.05, 0.45
    for x in (-1.15, 1.15):
        for y in (hy - 0.45, hy + 0.45):
            box((0.1, 0.1, base), (x, y, base / 2), "wood_dark", 0.02)
    box((2.45, 1.05, 0.08), (0, hy, base + 0.04), "wood", 0.02)
    # sleeping room (left, closed) with a round door
    box((1.2, 1.0, 0.85), (-0.6, hy, base + 0.5), "sky", 0.04, name="wall")
    cyl(0.17, 0.05, (-0.55, hy - 0.5, base + 0.33), "black", 20, 0, rot=(math.radians(90), 0, 0))
    cyl(0.21, 0.04, (-0.55, hy - 0.49, base + 0.33), "trim", 20, 0.01, rot=(math.radians(90), 0, 0))
    heart(-0.55, hy - 0.52, base + 0.7, 0.8)
    # run (right) with wire-mesh front and side
    box((1.15, 0.06, 0.85), (0.6, hy + 0.47, base + 0.5), "wood_light", 0.02)
    for x in (0.02, 1.18):
        box((0.07, 0.07, 0.87), (x, hy - 0.48, base + 0.5), "wood_light", 0.01)
    box((1.2, 0.08, 0.08), (0.6, hy - 0.48, base + 0.9), "wood_light", 0.01)
    for k in range(11):
        cyl(0.008, 0.82, (0.08 + k * 0.1, hy - 0.48, base + 0.5), "metal", 4, 0)
    for k in range(9):
        cyl(0.008, 0.82, (1.18, hy - 0.4 + k * 0.1, base + 0.5), "metal", 4, 0)
    box((1.1, 0.9, 0.04), (0.6, hy, base + 0.1), "hay", 0.01)
    cyl(0.04, 0.22, (1.12, hy - 0.2, base + 0.45), "glass", 10, 0.01)
    box((2.7, 1.3, 0.08), (0, hy, base + 1.0), "roof_blue", 0.02, rot=(math.radians(-10), 0, 0), name="roof_main")
    ramp(-0.55, hy - 1.35, hy - 0.5, base + 0.08, 0.34)
    # carrot patch and a log tunnel
    box((1.1, 0.7, 0.12), (1.05, -1.05, 0.08), "wood_dark", 0.02)
    for i in range(4):
        for j in range(2):
            x, y = 0.68 + i * 0.25, -1.22 + j * 0.34
            cyl(0.035, 0.05, (x, y, 0.16), "orange", 8, 0, r2=0.025)
            for a in (-0.4, 0.0, 0.4):
                box((0.02, 0.02, 0.14), (x + a * 0.05, y, 0.24), "leaf", 0.004, rot=(0, a, 0))
    cyl(0.24, 0.95, (-1.0, -0.95, 0.25), "wood", 18, 0.03, rot=(0, math.radians(90), 0))
    cyl(0.17, 0.97, (-1.0, -0.95, 0.25), "black", 18, 0, rot=(0, math.radians(90), 0))
    for x, y in ((-1.5, 0.0), (1.55, 0.1), (0.2, -1.55)):
        ball(0.12, (x, y, 0.08), "leaf", 1)
        ball(0.06, (x, y, 0.2), rng.choice(["pink", "yellow", "purple"]), 1)


def duck_pond():
    rx, ry = 2.4, 2.0

    def ellipse(sx, sy, z, mat, name, wob=0.06):
        me = bpy.data.meshes.new(name); bm = bmesh.new()
        bmesh.ops.create_circle(bm, cap_ends=True, segments=48, radius=1.0)
        for v in bm.verts:
            a = math.atan2(v.co.y, v.co.x)
            k = 1 + wob * math.sin(a * 3 + 0.7)
            v.co.x *= sx * k
            v.co.y *= sy * k
        bm.to_mesh(me); bm.free()
        ob = _link(me, name); ob.location = (0, 0, z); _finish(ob, mat, 0)
    ellipse(rx + 0.35, ry + 0.3, 0.03, "dirt", "bank")
    ellipse(rx, ry, 0.06, "water", "water")
    for k in range(24):
        a = k / 24 * math.tau
        kk = 1 + 0.06 * math.sin(a * 3 + 0.7)
        ball(rng.uniform(0.16, 0.26), (math.cos(a) * (rx + 0.2) * kk, math.sin(a) * (ry + 0.18) * kk, 0.06), "stone", 1, scale=(1, 1, 0.55), jitter=0.12)
    for k in range(6):
        a = rng.uniform(0, math.tau)
        x, y = math.cos(a) * rx * 0.6, math.sin(a) * ry * 0.6
        if x > 0.4 and y > 0.3:
            continue
        cyl(0.2, 0.02, (x, y, 0.075), "leaf2", 14, 0)
        if k % 2 == 0:
            ball(0.055, (x + 0.05, y, 0.11), "pink", 1)
    for k in range(7):
        a = rng.uniform(math.pi * 0.9, math.pi * 1.6)
        x, y = math.cos(a) * (rx + 0.1), math.sin(a) * (ry + 0.1)
        for j in range(3):
            cyl(0.015, 0.75, (x + j * 0.05, y, 0.38), "leaf3", 5, 0, rot=(0.1 * j, 0, 0))
        cyl(0.03, 0.16, (x, y, 0.72), "wood_dark", 6, 0)
    # a floating duck house with a ramp into the water
    dx, dy = 1.15, 0.85
    for x in (dx - 0.35, dx + 0.35):
        for y in (dy - 0.3, dy + 0.3):
            cyl(0.04, 0.4, (x, y, 0.2), "wood_dark", 8, 0)
    box((0.95, 0.8, 0.06), (dx, dy, 0.42), "wood", 0.02)
    box((0.7, 0.55, 0.45), (dx, dy + 0.05, 0.68), "butter", 0.03, name="wall")
    cyl(0.12, 0.04, (dx, dy - 0.23, 0.62), "black", 16, 0, rot=(math.radians(90), 0, 0))
    prism(0.7, 0.55, 0.3, (dx, dy + 0.05, 0.9), "roof_red", 0.1, name="roof_main")
    for s in (-1, 1):
        gable(0.55, 0.06, 0.3, (dx + s * 0.35, dy + 0.05, 0.9), "butter", name="roof_gable", rotz=True)
    ramp(dx, dy - 1.0, dy - 0.38, 0.4, 0.3)
    # a little jetty from the front bank
    for k in range(6):
        box((0.7, 0.16, 0.05), (-0.9, -ry - 0.3 + k * 0.2, 0.16), "wood_light", 0.01)
    for x in (-1.2, -0.6):
        for y in (-ry - 0.25, -ry + 0.7):
            cyl(0.04, 0.3, (x, y, 0.08), "wood_dark", 8, 0)



DECOR += [("horse_trailer", horse_trailer), ("grandstand", grandstand), ("podium", podium), ("carrot", carrot),
          ("apple", apple), ("brush", brush), ("horseshoe", horseshoe)]

BUILDERS = [
    ("stable", stable, {"w": 4, "d": 3}), ("arena", arena, {"w": 10, "d": 6}), ("feedbarn", feedbarn, {"w": 4, "d": 3}),
    ("washbay", washbay, {"w": 3, "d": 3}), ("jumping", jumping, {"w": 12, "d": 8}), ("dressage", dressage, {"w": 12, "d": 7}),
    ("breeding", breeding, {"w": 5, "d": 4}),
    ("coop", chicken_coop, {"w": 2, "d": 2, "friend": True, "doorway": [-0.15, 0.7],
                            "note": "henhouse at x 0.3 z -0.95 (game coords), raised 0.45; doorway = foot of the ramp"}),
    ("goatpen", goat_pen, {"w": 3, "d": 3, "friend": True,
                           "perches": [[1.25, -1.56, 0.84], [1.25, -1.8, 0.44], [1.25, -1.33, 0.44], [1.4, 0.9, 0.64], [-1.55, 1.3, 0.45]],
                           "note": "perches are [x, z, top y] in game coords for goats to climb; shed door at x -1.25 z -1.0"}),
    ("hutch", bunny_hutch, {"w": 2, "d": 2, "friend": True, "doorway": [-0.55, 0.3],
                            "note": "hutch raised 0.45 at z -1.05; doorway = foot of the ramp; log tunnel at x -1.0 z 0.95"}),
    ("duckpond", duck_pond, {"w": 3, "d": 3, "friend": True, "water": {"y": 0.06, "rx": 2.4, "rz": 2.0, "cx": 0, "cz": 0},
                             "duckHouse": [1.15, -0.85], "note": "keep ducks out of the duck house square (x 0.7..1.6, z -1.25..-0.45) when swimming"}),
    ("jump_vertical", lambda: jump_vertical(), {"prop": True}), ("jump_oxer", lambda: jump_oxer(), {"prop": True}),
    ("tree_oak", tree_oak, {"prop": True}), ("tree_round", tree_round, {"prop": True}), ("tree_pine", tree_pine, {"prop": True}),
    ("bush", bush, {"prop": True}), ("hedge", hedge, {"prop": True}), ("flowers", flowers, {"prop": True}),
    ("hay_bale", hay_bale, {"prop": True}), ("fence_post_rail", fence_post_rail, {"prop": True}),
] + [(n, f, {"prop": True, "decor": True}) for n, f in DECOR]

for name, fn, meta in BUILDERS:
    if not want(name):
        continue
    fn()
    export(name, meta)

json.dump(manifest, open(manifest_path, "w"), indent=2)
print("ASSET manifest", manifest_path, len(manifest["models"]))
