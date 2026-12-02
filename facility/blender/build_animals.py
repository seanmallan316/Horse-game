"""Meadowbrook Equestrian: farm friends (chicken, goat, bunny, duck), rigged and
animated in Blender in the same toy style as build_characters.py.

  python build_animals.py -- OUT_DIR [PREVIEW_DIR]

Each GLB faces glTF +Z (Blender -Y), metres, feet on y=0.
  chicken.glb : clips idle, walk, peck     materials Feather, Feather2, Comb, Beak, Eye, EyeShine
  goat.glb    : clips idle, walk, hop      materials GoatCoat, GoatDark, Horn, Hoof, Eye, EyeShine, Pink
  bunny.glb   : clips idle, hop            materials Bunny, BunnyBelly, Pink, Eye, EyeShine
  duck.glb    : clips idle, walk, swim     materials DuckYellow, Beak, Eye, EyeShine
Merges entries {"file", "clipSeconds", "strideMetres", "height", "animal": true}
into OUT_DIR/manifest.json.
"""
import os, sys, math, json

# Reuse the mesh/rig/animation helpers from the character builder (everything
# above its HORSE section): Part, M, COL, primitives, build_mesh, make_armature,
# bake_clip, argv parsing (OUT, PREVIEW), scene reset.
_here = os.path.dirname(os.path.abspath(__file__))
_src = open(os.path.join(_here, "build_characters.py")).read()
exec(_src[:_src.index("# ================================================================== HORSE")])

import bpy, bmesh  # noqa: E402  (already imported by the helper block)
from mathutils import Vector  # noqa: E402

COL.update({
    "Feather": (0.97, 0.95, 0.9), "Feather2": (0.88, 0.82, 0.72), "Comb": (0.9, 0.16, 0.16), "Beak": (0.98, 0.62, 0.15),
    "GoatCoat": (0.94, 0.9, 0.82), "GoatDark": (0.42, 0.28, 0.18), "Horn": (0.78, 0.72, 0.6), "Pink": (0.98, 0.62, 0.66),
    "Bunny": (0.74, 0.6, 0.48), "BunnyBelly": (0.98, 0.96, 0.93), "DuckYellow": (1.0, 0.85, 0.32),
})

manifest_path = os.path.join(OUT, "manifest.json")
try:
    manifest = json.load(open(manifest_path))
except Exception:
    manifest = {"version": 1, "models": {}}


def cone_between(a, b, r1, r2, seg=12):
    a, b = Vector(a), Vector(b)
    d = b - a
    bm = _bm_cyl(r1, r2, d.length, seg)
    q = Vector((0, 0, 1)).rotation_difference(d.normalized())
    return _xf(bm, rot=q.to_matrix(), loc=(a + b) / 2)


def ell(scale, loc, seg=20, ring=12):
    return _xf(_bm_uvsphere(1.0, seg, ring), scale=scale, loc=loc)


def eyes(parts, bone, x, y, z, r):
    for sx in (-1, 1):
        parts.append(Part(_xf(_bm_uvsphere(r, 12, 8), loc=(sx * x, y, z)), "Eye", rigid(bone)))
        parts.append(Part(_xf(_bm_uvsphere(r * 0.32, 6, 4), loc=(sx * x * 1.04, y - r * 0.7, z + r * 0.35)), "EyeShine", rigid(bone)))


def export_rig(arm_ob, fname, meta):
    bpy.ops.object.select_all(action='DESELECT')
    arm_ob.select_set(True)
    for ch in arm_ob.children:
        ch.select_set(True)
    path = os.path.join(OUT, fname)
    kw = dict(filepath=path, use_selection=True, export_format='GLB', export_yup=True, export_apply=False,
              export_animations=True, export_skins=True, export_def_bones=False, export_frame_range=False)
    try:
        bpy.ops.export_scene.gltf(**kw, export_animation_mode='NLA_TRACKS', export_force_sampling=True)
    except TypeError:
        bpy.ops.export_scene.gltf(**kw)
    print("ANIMAL", fname, "kB", os.path.getsize(path) // 1024)
    manifest["models"][fname[:-4]] = {"file": fname, "animal": True, **meta}


def hide(arm_ob):
    for ob in [arm_ob] + list(arm_ob.children):
        ob.hide_render = True
        ob.hide_set(True)


# ---------------- preview helpers (Cycles, small)
_cam = None


def preview_setup():
    global _cam
    sc.render.engine = 'CYCLES'
    sc.cycles.samples = 24
    sc.cycles.use_denoising = True
    sc.render.resolution_x, sc.render.resolution_y = 360, 300
    sc.view_settings.view_transform = 'Standard'
    w = bpy.data.worlds.new("W"); sc.world = w; w.use_nodes = True
    bg = w.node_tree.nodes["Background"]
    bg.inputs[0].default_value = (0.62, 0.78, 0.95, 1); bg.inputs[1].default_value = 0.8
    sun = bpy.data.objects.new("Sun", bpy.data.lights.new("Sun", 'SUN'))
    sun.data.energy = 4.0; sun.data.angle = math.radians(6); sun.data.color = (1.0, 0.92, 0.8)
    sun.rotation_euler = (math.radians(50), math.radians(-15), math.radians(-35))
    sc.collection.objects.link(sun)
    gm = bpy.data.materials.new("PrevGround"); gm.use_nodes = True
    gm.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (0.3, 0.52, 0.2, 1)
    me = bpy.data.meshes.new("pg"); bm = bmesh.new(); bmesh.ops.create_grid(bm, x_segments=1, y_segments=1, size=10); bm.to_mesh(me); bm.free()
    g = bpy.data.objects.new("PrevGround", me); sc.collection.objects.link(g); me.materials.append(gm)
    _cam = bpy.data.objects.new("Cam", bpy.data.cameras.new("Cam")); sc.collection.objects.link(_cam); sc.camera = _cam


def preview(arm_ob, prefix, items, target, dist):
    for clip, frac in items:
        act = bpy.data.actions[arm_ob.name + "_" + clip]
        arm_ob.animation_data.action = act
        for tr in arm_ob.animation_data.nla_tracks:
            tr.mute = True
        fr = act.frame_range
        sc.frame_set(int(fr[0] + (fr[1] - fr[0]) * frac))
        d = Vector((1.0, -0.8, 0.45)).normalized()
        _cam.location = Vector(target) + d * dist
        _cam.rotation_euler = (Vector(target) - _cam.location).to_track_quat('-Z', 'Y').to_euler()
        _cam.data.lens = 45
        sc.render.filepath = os.path.join(PREVIEW, "%s_%s_%02d.png" % (prefix, clip, int(frac * 100)))
        bpy.ops.render.render(write_still=True)
    arm_ob.animation_data.action = None
    for tr in arm_ob.animation_data.nla_tracks:
        tr.mute = False


def sm(x):
    x = max(0.0, min(1.0, x))
    return x * x * (3 - 2 * x)


if PREVIEW:
    os.makedirs(PREVIEW, exist_ok=True)
    preview_setup()

# Bone conventions (roll 0): a downward bone swings its tip forward (-Y) with
# negative X; an upward bone tilts forward with positive X; Y spins about the
# bone's own axis (a head-turn for an upward neck).

# ================================================================== CHICKEN
cb = [("root", (0, 0, 0), (0, 0, 0.06), None),
      ("body", (0, 0.03, 0.16), (0, 0.03, 0.3), "root"),
      ("neck", (0, -0.07, 0.29), (0, -0.08, 0.4), "body"),
      ("legL", (0.045, 0.02, 0.17), (0.045, 0.02, 0.02), "root"),
      ("legR", (-0.045, 0.02, 0.17), (-0.045, 0.02, 0.02), "root")]
carm = make_armature("ChickenRig", cb)
cp = []
cp.append(Part(ell((0.1, 0.14, 0.105), (0, 0.03, 0.25)), "Feather", rigid("body")))
cp.append(Part(ell((0.085, 0.09, 0.08), (0, -0.04, 0.24)), "Feather", rigid("body")))      # breast
for sx in (-1, 1):
    cp.append(Part(ell((0.025, 0.085, 0.055), (sx * 0.093, 0.05, 0.255)), "Feather2", rigid("body")))   # wings
for k, (dy, dz, r) in enumerate(((0.15, 0.34, 0.045), (0.13, 0.37, 0.04), (0.17, 0.31, 0.04))):
    cp.append(Part(cone_between((0, 0.1, 0.27), (0, dy, dz), 0.05, 0.012), "Feather2" if k == 1 else "Feather", rigid("body")))
for bm in capsule_between((0, -0.055, 0.29), (0, -0.075, 0.38), 0.048, 0.045, 14):
    cp.append(Part(bm, "Feather", rigid("neck")))
cp.append(Part(_xf(_bm_uvsphere(0.056, 18, 12), loc=(0, -0.085, 0.405)), "Feather", rigid("neck")))
for k in range(3):
    cp.append(Part(_xf(_bm_uvsphere(0.02 - 0.003 * abs(k - 1), 10, 6), loc=(0, -0.105 + 0.025 * k, 0.465 - 0.006 * abs(k - 1))), "Comb", rigid("neck")))
cp.append(Part(ell((0.014, 0.012, 0.022), (0, -0.13, 0.36)), "Comb", rigid("neck")))       # wattle
cp.append(Part(cone_between((0, -0.13, 0.4), (0, -0.175, 0.393), 0.016, 0.002, 10), "Beak", rigid("neck")))
eyes(cp, "neck", 0.042, -0.115, 0.418, 0.011)
for sx, s in ((1, "L"), (-1, "R")):
    cp.append(Part(_xf(_bm_uvsphere(0.04, 12, 8), loc=(sx * 0.045, 0.03, 0.17)), "Feather", rigid("leg" + s)))
    for bm in capsule_between((sx * 0.045, 0.02, 0.15), (sx * 0.045, 0.02, 0.025), 0.011, 0.009, 8):
        cp.append(Part(bm, "Beak", rigid("leg" + s)))
    for a in (-0.5, 0.0, 0.5):
        cp.append(Part(cone_between((sx * 0.045, 0.02, 0.012), (sx * 0.045 + math.sin(a) * 0.045, 0.02 - math.cos(a) * 0.045, 0.008), 0.007, 0.004, 6), "Beak", rigid("leg" + s)))
build_mesh("Chicken", cp, carm)


def chicken_idle(t):
    # quick, jerky head turns (chickens look in steps), slow breathing
    steps = [0.0, 0.5, 0.5, -0.4, -0.4, 0.0, 0.2, 0.2]
    i = int(t * len(steps)); f = (t * len(steps)) % 1.0
    yaw = steps[i] + (steps[(i + 1) % len(steps)] - steps[i]) * sm(f * 4)
    return {"neck": (0.05, yaw, 0), "body": (0.02 * math.sin(2 * math.pi * t * 2), 0, 0)}, {}


def chicken_walk(t):
    w = 2 * math.pi * t
    r = {"legL": (-0.5 * math.sin(w), 0, 0), "legR": (0.5 * math.sin(w), 0, 0),
         "neck": (0.25 * math.sin(2 * w + 0.6), 0, 0), "body": (0.06, 0, 0)}
    return r, {"root": (0, 0.012 * abs(math.cos(w)), 0)}


def chicken_peck(t):
    # lean in, two quick pecks, back up
    lean = sm(t / 0.2) * (1 - sm((t - 0.75) / 0.2))
    peck = 0.0
    for c in (0.35, 0.55):
        peck += max(0.0, 1 - abs(t - c) / 0.07)
    return {"body": (0.75 * lean, 0, 0), "neck": (0.55 * lean + 0.4 * peck, 0, 0),
            "legL": (-0.75 * lean, 0, 0), "legR": (-0.75 * lean, 0, 0)}, {}


bake_clip(carm, "idle", 2.4, chicken_idle, 2)
bake_clip(carm, "walk", 0.5, chicken_walk, 1)
bake_clip(carm, "peck", 1.2, chicken_peck, 1)
export_rig(carm, "chicken.glb", {"clipSeconds": {"idle": 2.4, "walk": 0.5, "peck": 1.2}, "strideMetres": {"walk": 0.22}, "height": 0.47})
if PREVIEW:
    preview(carm, "chicken", [("idle", 0.2), ("walk", 0.25), ("peck", 0.36)], (0, 0, 0.22), 1.3)
hide(carm)

# ================================================================== GOAT
gb = [("root", (0, 0, 0), (0, 0, 0.15), None),
      ("spine", (0, 0.24, 0.56), (0, -0.22, 0.56), "root"),
      ("neck", (0, -0.24, 0.6), (0, -0.34, 0.82), "spine"),
      ("head", (0, -0.34, 0.84), (0, -0.52, 0.82), "neck"),
      ("tail", (0, 0.3, 0.64), (0, 0.33, 0.76), "spine")]
GLEGS = {"LF": (0.11, -0.18), "RF": (-0.11, -0.18), "LH": (0.11, 0.2), "RH": (-0.11, 0.2)}
for n, (x, y) in GLEGS.items():
    gb.append(("leg" + n, (x, y, 0.5), (x, y, 0.04), "spine"))
garm = make_armature("GoatRig", gb)
gp = []
gp.append(Part(ell((0.19, 0.32, 0.2), (0, 0.0, 0.57), 24, 14), "GoatCoat", rigid("spine")))
gp.append(Part(ell((0.13, 0.12, 0.13), (0, -0.2, 0.6)), "GoatCoat", blend_along("spine", "neck", (0, -0.16, 0.6), (0, -0.3, 0.72))))
for bm in capsule_between((0, -0.25, 0.64), (0, -0.33, 0.8), 0.075, 0.065, 14):
    gp.append(Part(bm, "GoatCoat", rigid("neck")))
gp.append(Part(ell((0.075, 0.11, 0.08), (0, -0.42, 0.85)), "GoatCoat", rigid("head")))
gp.append(Part(ell((0.06, 0.07, 0.06), (0, -0.51, 0.81)), "GoatCoat", rigid("head")))
gp.append(Part(ell((0.035, 0.02, 0.025), (0, -0.565, 0.8)), "Pink", rigid("head")))              # nose
gp.append(Part(cone_between((0, -0.5, 0.76), (0, -0.52, 0.68), 0.025, 0.006, 10), "GoatDark", rigid("head")))  # beard
for sx in (-1, 1):
    gp.append(Part(ell((0.07, 0.022, 0.035), (sx * 0.1, -0.37, 0.86)), "GoatDark", rigid("head")))  # floppy ears
    gp.append(Part(cone_between((sx * 0.035, -0.39, 0.91), (sx * 0.05, -0.32, 1.0), 0.02, 0.006, 10), "Horn", rigid("head")))
eyes(gp, "head", 0.06, -0.47, 0.88, 0.016)
gp.append(Part(cone_between((0, 0.29, 0.64), (0, 0.33, 0.77), 0.035, 0.012, 10), "GoatDark", rigid("tail")))
for n, (x, y) in GLEGS.items():
    for bm in capsule_between((x, y, 0.5), (x, y, 0.07), 0.055, 0.042, 12):
        gp.append(Part(bm, "GoatCoat", rigid("leg" + n)))
    gp.append(Part(_xf(_bm_cyl(0.042, 0.046, 0.07, 12), loc=(x, y, 0.035)), "GoatDark", rigid("leg" + n)))
build_mesh("Goat", gp, garm)

GPH = {"LH": 0.0, "LF": 0.25, "RH": 0.5, "RF": 0.75}


def goat_idle(t):
    w = 2 * math.pi * t
    wag = max(0.0, math.sin(w * 3)) * 0.5 if t > 0.6 else 0.0
    r = {"neck": (0.08 * math.sin(w), 0.25 * math.sin(w * 0.5), 0), "head": (0.05 * math.sin(w * 2 + 1), 0, 0),
         "tail": (0, 0, 0), "spine": (0, 0, 0)}
    r["tail"] = (-wag, 0, 0)
    return r, {}


def goat_walk(t):
    r = {}
    for n, ph in GPH.items():
        a = math.sin(2 * math.pi * (t - ph))
        r["leg" + n] = (-0.4 * a, 0, 0)
    r["neck"] = (0.06 * math.sin(4 * math.pi * t), 0, 0)
    return r, {"root": (0, 0.01 * abs(math.cos(4 * math.pi * t)), 0)}


def goat_hop(t):
    # a happy pronk: crouch, spring straight up with legs tucked, land
    crouch = sm(t / 0.2) * (1 - sm((t - 0.2) / 0.08))
    air = math.sin(math.pi * sm((t - 0.25) / 0.45)) if 0.25 <= t <= 0.7 else 0.0
    land = max(0.0, 1 - abs(t - 0.75) / 0.1)
    r = {}
    for n in GLEGS:
        front = n.endswith("F")
        r["leg" + n] = ((-0.3 if front else 0.3) * air, 0, 0)
    r["neck"] = (-0.25 * air + 0.2 * crouch, 0, 0)
    r["tail"] = (-0.6 * air, 0, 0)
    z = 0.32 * air - 0.06 * crouch - 0.04 * land
    return r, {"root": (0, z, 0)}


bake_clip(garm, "idle", 3.0, goat_idle, 2)
bake_clip(garm, "walk", 0.9, goat_walk, 1)
bake_clip(garm, "hop", 0.9, goat_hop, 1, cyclic=False)
export_rig(garm, "goat.glb", {"clipSeconds": {"idle": 3.0, "walk": 0.9, "hop": 0.9}, "strideMetres": {"walk": 0.62}, "height": 1.0})
if PREVIEW:
    preview(garm, "goat", [("idle", 0.2), ("walk", 0.25), ("hop", 0.45)], (0, -0.1, 0.55), 2.6)
hide(garm)

# ================================================================== BUNNY
bb = [("root", (0, 0, 0), (0, 0, 0.04), None),
      ("body", (0, 0.04, 0.06), (0, 0.0, 0.16), "root"),
      ("head", (0, -0.05, 0.15), (0, -0.06, 0.22), "body"),
      ("earL", (0.025, -0.05, 0.22), (0.03, -0.04, 0.33), "head"),
      ("earR", (-0.025, -0.05, 0.22), (-0.03, -0.04, 0.33), "head"),
      ("hindL", (0.05, 0.05, 0.08), (0.05, 0.0, 0.01), "root"),
      ("hindR", (-0.05, 0.05, 0.08), (-0.05, 0.0, 0.01), "root")]
barm = make_armature("BunnyRig", bb)
bp = []
bp.append(Part(ell((0.075, 0.1, 0.08), (0, 0.03, 0.09)), "Bunny", rigid("body")))
bp.append(Part(ell((0.055, 0.05, 0.06), (0, -0.02, 0.08)), "BunnyBelly", rigid("body")))
bp.append(Part(_xf(_bm_uvsphere(0.03, 12, 8), loc=(0, 0.125, 0.1)), "BunnyBelly", rigid("body")))   # cotton tail
bp.append(Part(ell((0.058, 0.055, 0.052), (0, -0.065, 0.185)), "Bunny", rigid("head")))
bp.append(Part(ell((0.022, 0.012, 0.015), (0, -0.118, 0.18)), "Pink", rigid("head")))
for sx in (-1, 1):
    bp.append(Part(ell((0.022, 0.018, 0.017), (sx * 0.018, -0.112, 0.165)), "BunnyBelly", rigid("head")))   # cheeks
eyes(bp, "head", 0.035, -0.1, 0.2, 0.011)
for sx, s in ((1, "L"), (-1, "R")):
    bp.append(Part(ell((0.018, 0.012, 0.065), (sx * 0.028, -0.045, 0.28)), "Bunny", rigid("ear" + s)))
    bp.append(Part(ell((0.011, 0.006, 0.05), (sx * 0.028, -0.054, 0.28)), "Pink", rigid("ear" + s)))
    bp.append(Part(ell((0.028, 0.06, 0.03), (sx * 0.05, 0.03, 0.03)), "Bunny", rigid("hind" + s)))       # big hind feet
    bp.append(Part(ell((0.016, 0.022, 0.03), (sx * 0.032, -0.06, 0.03)), "BunnyBelly", rigid("body")))   # front paws
build_mesh("Bunny", bp, barm)


def bunny_idle(t):
    w = 2 * math.pi * t
    twitch = 0.06 * math.sin(w * 12) if (t % 0.5) < 0.15 else 0.0
    flick = max(0.0, 1 - abs(t - 0.7) / 0.06)
    return {"head": (twitch, 0.15 * math.sin(w), 0), "earL": (-0.15 - 0.4 * flick, 0, 0), "earR": (-0.15, 0, 0),
            "body": (0.03 * math.sin(w * 2), 0, 0)}, {}


def bunny_hop(t):
    air = math.sin(math.pi * sm((t - 0.15) / 0.6)) if 0.15 <= t <= 0.75 else 0.0
    push = max(0.0, 1 - abs(t - 0.2) / 0.12)
    return {"body": (0.35 * push - 0.2 * air, 0, 0), "hindL": (0.9 * air, 0, 0), "hindR": (0.9 * air, 0, 0),
            "earL": (-0.5 * air, 0, 0), "earR": (-0.5 * air, 0, 0), "head": (-0.15 * push, 0, 0)}, {"root": (0, 0.11 * air, 0)}


bake_clip(barm, "idle", 2.0, bunny_idle, 1)
bake_clip(barm, "hop", 0.55, bunny_hop, 1)
export_rig(barm, "bunny.glb", {"clipSeconds": {"idle": 2.0, "hop": 0.55}, "strideMetres": {"hop": 0.35}, "height": 0.34})
if PREVIEW:
    preview(barm, "bunny", [("idle", 0.7), ("hop", 0.45)], (0, 0, 0.14), 1.0)
hide(barm)

# ================================================================== DUCK
db = [("root", (0, 0, 0), (0, 0, 0.05), None),
      ("body", (0, 0.03, 0.1), (0, 0.03, 0.22), "root"),
      ("neck", (0, -0.08, 0.2), (0, -0.09, 0.32), "body"),
      ("legL", (0.04, 0.03, 0.1), (0.04, 0.03, 0.015), "root"),
      ("legR", (-0.04, 0.03, 0.1), (-0.04, 0.03, 0.015), "root")]
darm = make_armature("DuckRig", db)
dp = []
dp.append(Part(ell((0.095, 0.15, 0.08), (0, 0.02, 0.15)), "DuckYellow", rigid("body")))
dp.append(Part(cone_between((0, 0.12, 0.16), (0, 0.2, 0.22), 0.05, 0.01, 12), "DuckYellow", rigid("body")))   # perky tail
for sx in (-1, 1):
    dp.append(Part(ell((0.022, 0.09, 0.045), (sx * 0.085, 0.04, 0.165)), "DuckYellow", rigid("body")))
for bm in capsule_between((0, -0.08, 0.18), (0, -0.09, 0.29), 0.042, 0.04, 14):
    dp.append(Part(bm, "DuckYellow", rigid("neck")))
dp.append(Part(_xf(_bm_uvsphere(0.058, 18, 12), loc=(0, -0.1, 0.32)), "DuckYellow", rigid("neck")))
dp.append(Part(ell((0.032, 0.045, 0.012), (0, -0.165, 0.305)), "Beak", rigid("neck")))
eyes(dp, "neck", 0.04, -0.135, 0.335, 0.01)
for sx, s in ((1, "L"), (-1, "R")):
    for bm in capsule_between((sx * 0.04, 0.03, 0.1), (sx * 0.04, 0.03, 0.02), 0.01, 0.009, 8):
        dp.append(Part(bm, "Beak", rigid("leg" + s)))
    dp.append(Part(ell((0.03, 0.04, 0.006), (sx * 0.04, -0.0, 0.008)), "Beak", rigid("leg" + s)))
build_mesh("Duck", dp, darm)


def duck_idle(t):
    w = 2 * math.pi * t
    preen = max(0.0, 1 - abs(t - 0.6) / 0.12)
    return {"neck": (0.05 * math.sin(w), 0.3 * math.sin(w * 0.5) + 1.4 * preen, 0), "body": (0, 0, 0.04 * math.sin(w))}, {}


def duck_walk(t):
    w = 2 * math.pi * t
    return {"legL": (-0.45 * math.sin(w), 0, 0), "legR": (0.45 * math.sin(w), 0, 0),
            "body": (0, 0.0, 0.14 * math.sin(w)), "neck": (0.08 * math.sin(2 * w), 0, -0.1 * math.sin(w))}, \
        {"root": (0, 0.008 * abs(math.cos(w)), 0)}


def duck_swim(t):
    # floating: legs tucked under, gentle bob and drift, head dips once
    w = 2 * math.pi * t
    dip = max(0.0, 1 - abs(t - 0.5) / 0.1)
    return {"legL": (0.6 + 0.4 * math.sin(w * 2), 0, 0), "legR": (0.6 - 0.4 * math.sin(w * 2), 0, 0),
            "body": (0.04 * math.sin(w), 0, 0.03 * math.sin(w + 1)), "neck": (0.9 * dip, 0.15 * math.sin(w), 0)}, \
        {"root": (0, 0.008 * math.sin(w), 0)}


bake_clip(darm, "idle", 3.0, duck_idle, 2)
bake_clip(darm, "walk", 0.55, duck_walk, 1)
bake_clip(darm, "swim", 3.0, duck_swim, 2)
export_rig(darm, "duck.glb", {"clipSeconds": {"idle": 3.0, "walk": 0.55, "swim": 3.0}, "strideMetres": {"walk": 0.18, "swim": 0.3},
                              "height": 0.38, "waterline": 0.09, "note": "swim: place the root about 0.09 m below the water surface"})
if PREVIEW:
    preview(darm, "duck", [("idle", 0.6), ("walk", 0.25), ("swim", 0.5)], (0, 0, 0.16), 1.1)
hide(darm)

json.dump(manifest, open(manifest_path, "w"), indent=2)
print("ANIMALS manifest", len(manifest["models"]))
