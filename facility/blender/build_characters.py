"""Meadowbrook Equestrian: a cute rigged horse and a rigged stable-hand,
modelled and animated in Blender (toy style, matching build_assets.py).

  python build_characters.py -- OUT_DIR [PREVIEW_DIR]

horse.glb  : faces glTF +Z (Blender -Y), withers ~1.55 m. Materials Coat, Mane,
             Hoof, Eye, Muzzle; marking meshes mark_blaze, mark_star,
             mark_sock_LF/RF/LH/RH; saddle pad node "tack".
             Clips: idle, walk, trot, canter, jump, graze.
person.glb : faces +Z, ~1.7 m. Materials Shirt, Pants, Skin, Hair, Shoes, Hat;
             node "hat". Clips: idle, walk, carry, brush.
Merges entries (with strideMetres per locomotion clip) into manifest.json.
"""
import bpy, bmesh, sys, os, math, json
from mathutils import Vector, Matrix, Quaternion

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
OUT = argv[0] if argv else "out"
PREVIEW = argv[1] if len(argv) > 1 else ""
os.makedirs(OUT, exist_ok=True)
FPS = 30

bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene
sc.render.fps = FPS

COL = {
    "Coat": (0.55, 0.3, 0.14), "Mane": (0.12, 0.07, 0.04), "Hoof": (0.18, 0.14, 0.12), "Eye": (0.03, 0.03, 0.04),
    "EyeShine": (1, 1, 1), "Muzzle": (0.3, 0.2, 0.17), "Marking": (0.96, 0.95, 0.92), "Tack": (0.2, 0.45, 0.85),
    "TackTrim": (0.98, 0.85, 0.3), "Shirt": (0.85, 0.3, 0.3), "Pants": (0.25, 0.35, 0.6), "Skin": (0.92, 0.72, 0.58),
    "Hair": (0.35, 0.2, 0.1), "Shoes": (0.3, 0.2, 0.12), "Hat": (0.85, 0.75, 0.45), "Cheek": (0.95, 0.55, 0.55),
}
_mats = {}


def M(name):
    if name in _mats:
        return _mats[name]
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = (*COL[name], 1)
    b.inputs["Roughness"].default_value = {"Eye": 0.1, "EyeShine": 0.2, "Hoof": 0.45}.get(name, 0.65)
    if name == "EyeShine":
        b.inputs["Emission Color"].default_value = (1, 1, 1, 1)
        b.inputs["Emission Strength"].default_value = 0.6
    _mats[name] = m
    return m


# ---------------------------------------------------------------- mesh parts with weights
class Part:
    def __init__(self, bm, mat, weights):
        self.bm, self.mat, self.weights = bm, mat, weights   # weights: fn(co) -> {bone: w}


def _bm_sphere(r, sub=3):
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=sub, radius=r)
    return bm


def _bm_uvsphere(r, seg=24, ring=14):
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=seg, v_segments=ring, radius=r)
    return bm


def _bm_cyl(r1, r2, h, seg=16):
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, segments=seg, radius1=r1, radius2=r2, depth=h)
    return bm


def _xf(bm, scale=(1, 1, 1), rot=None, loc=(0, 0, 0)):
    bmesh.ops.scale(bm, vec=Vector(scale), verts=bm.verts)
    if rot is not None:
        bmesh.ops.rotate(bm, cent=(0, 0, 0), matrix=rot, verts=bm.verts)
    bmesh.ops.translate(bm, vec=Vector(loc), verts=bm.verts)
    return bm


def capsule_between(a, b, r1, r2, seg=16):
    """A tapered tube from a to b with rounded ends (cylinder + two spheres)."""
    a, b = Vector(a), Vector(b)
    d = b - a
    bm = _bm_cyl(r1, r2, d.length, seg)
    # cone is along Z centred at origin: rotate Z onto d
    q = Vector((0, 0, 1)).rotation_difference(d.normalized())
    _xf(bm, rot=q.to_matrix(), loc=(a + b) / 2)
    s1 = _xf(_bm_uvsphere(r1, seg, 10), loc=a)
    s2 = _xf(_bm_uvsphere(r2, seg, 10), loc=b)
    return [bm, s1, s2]


def rigid(bone):
    return lambda co: {bone: 1.0}


def blend_along(b0, b1, p0, p1):
    p0, p1 = Vector(p0), Vector(p1)
    d = p1 - p0

    def f(co):
        t = max(0.0, min(1.0, (Vector(co) - p0).dot(d) / d.length_squared))
        t = t * t * (3 - 2 * t)
        return {b0: 1 - t, b1: t}
    return f


def build_mesh(name, parts, arm_ob, smooth=True):
    me = bpy.data.meshes.new(name)
    bm = bmesh.new()
    mat_index = {}
    vg_data = []   # per vertex dict
    for p in parts:
        if p.mat not in mat_index:
            mat_index[p.mat] = len(mat_index)
        tmp = bpy.data.meshes.new("tmp")
        p.bm.to_mesh(tmp)
        p.bm.free()
        off = len(bm.verts)
        vmap = []
        for v in tmp.vertices:
            nv = bm.verts.new(v.co)
            vmap.append(nv)
            vg_data.append(p.weights(v.co))
        bm.verts.ensure_lookup_table()
        for poly in tmp.polygons:
            try:
                f = bm.faces.new([vmap[i] for i in poly.vertices])
                f.material_index = mat_index[p.mat]
                f.smooth = smooth
            except ValueError:
                pass
        bpy.data.meshes.remove(tmp)
    bm.to_mesh(me)
    bm.free()
    ob = bpy.data.objects.new(name, me)
    sc.collection.objects.link(ob)
    for m in sorted(mat_index, key=mat_index.get):
        me.materials.append(M(m))
    groups = {}
    for i, d in enumerate(vg_data):
        for bn, w in d.items():
            if w <= 1e-4:
                continue
            if bn not in groups:
                groups[bn] = ob.vertex_groups.new(name=bn)
            groups[bn].add([i], w, 'REPLACE')
    ob.parent = arm_ob
    mod = ob.modifiers.new("arm", 'ARMATURE')
    mod.object = arm_ob
    return ob


def make_armature(name, bones):
    """bones: list of (name, head, tail, parent)."""
    arm = bpy.data.armatures.new(name)
    ob = bpy.data.objects.new(name, arm)
    sc.collection.objects.link(ob)
    bpy.context.view_layer.objects.active = ob
    bpy.ops.object.mode_set(mode='EDIT')
    eb = {}
    for n, h, t, par in bones:
        b = arm.edit_bones.new(n)
        b.head, b.tail = Vector(h), Vector(t)
        b.roll = 0.0
        if par:
            b.parent = eb[par]
        eb[n] = b
    bpy.ops.object.mode_set(mode='OBJECT')
    for pb in ob.pose.bones:
        pb.rotation_mode = 'XYZ'
    return ob


# ---------------------------------------------------------------- animation helpers
def new_action(arm_ob, name):
    act = bpy.data.actions.new(arm_ob.name + "_" + name)
    act.use_fake_user = True
    if arm_ob.animation_data is None:
        arm_ob.animation_data_create()
    arm_ob.animation_data.action = act
    return act


def key(arm_ob, frame, rots=None, locs=None):
    """rots: {bone: (x,y,z) radians}, locs: {bone: (x,y,z)}; unlisted bones keep rest."""
    for pb in arm_ob.pose.bones:
        pb.rotation_euler = rots.get(pb.name, (0, 0, 0)) if rots else (0, 0, 0)
        pb.location = locs.get(pb.name, (0, 0, 0)) if locs else (0, 0, 0)
        pb.keyframe_insert("rotation_euler", frame=frame)
        pb.keyframe_insert("location", frame=frame)


def finish_action(arm_ob, act, frames, cyclic=True, clip=None):
    for fc in _fcurves(act):
        for kp in fc.keyframe_points:
            kp.interpolation = 'BEZIER'
        if cyclic:
            fc.modifiers.new('CYCLES')
    tr = arm_ob.animation_data.nla_tracks.new()
    tr.name = clip or act.name
    st = tr.strips.new(clip or act.name, 1, act)
    arm_ob.animation_data.action = None


def _fcurves(act):
    try:
        return list(act.fcurves)
    except AttributeError:
        out = []
        for layer in act.layers:
            for strip in layer.strips:
                for cb in strip.channelbags:
                    out.extend(cb.fcurves)
        return out


def bake_clip(arm_ob, name, seconds, pose_fn, step=2, cyclic=True):
    """Keys pose_fn(t in [0,1)) every `step` frames."""
    act = new_action(arm_ob, name)
    n = max(2, round(seconds * FPS))
    frames = list(range(0, n + 1, step))
    if frames[-1] != n:
        frames.append(n)
    for f in frames:
        rots, locs = pose_fn((f / n) % 1.0 if cyclic else f / n)
        key(arm_ob, f + 1, rots, locs)
    finish_action(arm_ob, act, n, cyclic, name)
    return act


# ================================================================== HORSE
# Blender space: front = -Y, up = +Z, left = -X? (horse's left is +X when it faces -Y)
WZ = 1.55            # withers height
BODY_Z = 1.13
LEGS = {  # name: (x, y)
    "LF": (0.2, -0.52), "RF": (-0.2, -0.52), "LH": (0.2, 0.5), "RH": (-0.2, 0.5),
}
HIP_Z, KNEE_Z, FOOT_Z = 1.0, 0.52, 0.06

hbones = [("root", (0, 0, 0), (0, 0, 0.4), None),
          ("body", (0, 0.55, BODY_Z), (0, -0.55, BODY_Z), "root"),
          ("neck", (0, -0.55, 1.3), (0, -0.82, 1.82), "body"),
          ("head", (0, -0.82, 1.82), (0, -1.22, 1.66), "neck"),
          ("tail1", (0, 0.72, 1.32), (0, 0.9, 1.05), "body"),
          ("tail2", (0, 0.9, 1.05), (0, 0.96, 0.7), "tail1")]
for k, (x, y) in LEGS.items():
    hbones.append(("u_" + k, (x, y, HIP_Z), (x, y, KNEE_Z), "body"))
    hbones.append(("l_" + k, (x, y, KNEE_Z), (x, y, FOOT_Z), "u_" + k))
harm = make_armature("HorseRig", hbones)

parts = []
# body: a plump bean
b = _xf(_bm_uvsphere(1.0, 32, 18), scale=(0.36, 0.78, 0.38), loc=(0, 0, BODY_Z))
parts.append(Part(b, "Coat", rigid("body")))
for y, s in ((-0.42, 0.37), (0.42, 0.38)):     # chest and rump bulges
    parts.append(Part(_xf(_bm_uvsphere(s, 24, 14), scale=(1, 1, 1.02), loc=(0, y, BODY_Z + 0.02)), "Coat", rigid("body")))
# neck: thick tapered tube
neck_w = blend_along("body", "neck", (0, -0.55, 1.3), (0, -0.8, 1.75))
for bm in capsule_between((0, -0.5, 1.25), (0, -0.8, 1.8), 0.24, 0.17, 20):
    parts.append(Part(bm, "Coat", neck_w))
# head: big rounded head + muzzle (cute proportions)
head_w = rigid("head")
parts.append(Part(_xf(_bm_uvsphere(1.0, 28, 16), scale=(0.2, 0.25, 0.21), loc=(0, -0.92, 1.86)), "Coat", head_w))
parts.append(Part(_xf(_bm_uvsphere(1.0, 24, 14), scale=(0.15, 0.17, 0.13), loc=(0, -1.12, 1.72)), "Muzzle", head_w))
for sx in (-1, 1):
    parts.append(Part(_xf(_bm_uvsphere(0.025, 10, 6), loc=(sx * 0.06, -1.27, 1.73)), "Eye", head_w))  # nostrils
    # eyes: big glossy with a shine dot
    parts.append(Part(_xf(_bm_uvsphere(0.055, 16, 10), loc=(sx * 0.165, -0.99, 1.92)), "Eye", head_w))
    parts.append(Part(_xf(_bm_uvsphere(0.018, 8, 6), loc=(sx * 0.2, -1.03, 1.95)), "EyeShine", head_w))
    # ears
    ear = _xf(_bm_cyl(0.06, 0.005, 0.2, 10), scale=(1, 0.55, 1), rot=Matrix.Rotation(sx * -0.25, 3, 'Y'), loc=(sx * 0.11, -0.83, 2.12))
    parts.append(Part(ear, "Coat", head_w))
# legs: chunky tubes with a knee ball and a hoof
for k, (x, y) in LEGS.items():
    u, l = "u_" + k, "l_" + k
    fat = 0.13 if k.endswith("H") else 0.12
    for bm in capsule_between((x, y, HIP_Z - 0.05), (x, y, KNEE_Z), fat, 0.085, 16):
        parts.append(Part(bm, "Coat", rigid(u)))
    parts.append(Part(_xf(_bm_uvsphere(0.09, 16, 10), loc=(x, y, KNEE_Z)), "Coat", lambda co, u=u, l=l: {u: 0.5, l: 0.5}))
    for bm in capsule_between((x, y, KNEE_Z), (x, y, 0.17), 0.075, 0.07, 14):
        parts.append(Part(bm, "Coat", rigid(l)))
    parts.append(Part(_xf(_bm_cyl(0.095, 0.08, 0.13, 16), loc=(x, y - 0.01, 0.065)), "Hoof", rigid(l)))
# mane: a row of soft tufts along the neck + forelock
for i in range(7):
    t = i / 6
    p = Vector((0, -0.5, 1.4)).lerp(Vector((0, -0.8, 1.95)), t) + Vector((0, 0.11, 0.06))
    tuft = _xf(_bm_uvsphere(1.0, 14, 8), scale=(0.06, 0.1, 0.11), loc=p)
    parts.append(Part(tuft, "Mane", neck_w))
parts.append(Part(_xf(_bm_uvsphere(1.0, 14, 8), scale=(0.08, 0.08, 0.07), loc=(0, -1.02, 2.06)), "Mane", head_w))
# tail: three tapering tufts
tail_w1 = blend_along("tail1", "tail2", (0, 0.8, 1.2), (0, 0.95, 0.85))
for i, (p, r) in enumerate((((0, 0.8, 1.25), 0.09), ((0, 0.9, 1.0), 0.1), ((0, 0.95, 0.75), 0.085))):
    parts.append(Part(_xf(_bm_uvsphere(1.0, 14, 8), scale=(r, r * 0.9, r * 1.7), loc=p), "Mane", tail_w1))
horse = build_mesh("Horse", parts, harm)

# markings (separate meshes, hidden/shown by genetics), white, skinned
def marking(name, parts_):
    ob = build_mesh(name, parts_, harm)
    return ob

marking("mark_blaze", [Part(_xf(_bm_uvsphere(1.0, 16, 10), scale=(0.05, 0.03, 0.17), rot=Matrix.Rotation(-0.75, 3, 'X'), loc=(0, -1.1, 1.84)), "Marking", head_w)])
marking("mark_star", [Part(_xf(_bm_uvsphere(1.0, 12, 8), scale=(0.055, 0.025, 0.055), loc=(0, -1.075, 1.96)), "Marking", head_w)])
for k, (x, y) in LEGS.items():
    marking("mark_sock_" + k, [Part(_xf(_bm_cyl(0.081, 0.081, 0.2, 16), loc=(x, y, 0.24)), "Marking", rigid("l_" + k))])
# tack: saddle pad + girth
tack_parts = [Part(_xf(_bm_uvsphere(1.0, 24, 12), scale=(0.39, 0.32, 0.12), loc=(0, -0.08, BODY_Z + 0.31)), "Tack", rigid("body")),
              Part(_xf(_bm_cyl(0.405, 0.405, 0.1, 24), scale=(1, 1, 1), rot=Matrix.Rotation(math.pi / 2, 3, 'X'), loc=(0, -0.2, BODY_Z)), "TackTrim", rigid("body"))]
marking("tack", tack_parts)

# ---- dress-up accessories (all hidden by default; toggled from the wardrobe)
COL.update({"Pearl": (0.97, 0.92, 0.98), "Gold": (0.95, 0.75, 0.3), "Bow": (0.95, 0.35, 0.55), "Petal": (0.98, 0.6, 0.75),
            "Petal2": (0.98, 0.9, 0.4), "Leaf": (0.35, 0.65, 0.3), "Rug": (0.45, 0.3, 0.85), "Star": (0.98, 0.85, 0.3),
            "Party": (0.3, 0.75, 0.95), "Pom": (0.98, 0.95, 0.95)})
horn = []
for k in range(7):
    t = k / 7
    r = 0.045 * (1 - t) + 0.008
    horn.append(Part(_xf(_bm_uvsphere(r, 10, 6), loc=(0, -1.06 - 0.04 * t, 2.04 + 0.33 * t)), "Pearl" if k % 2 == 0 else "Gold", head_w))
horn.append(Part(_xf(_bm_cyl(0.05, 0.004, 0.36, 12), rot=Matrix.Rotation(-0.12, 3, 'X'), loc=(0, -1.08, 2.2)), "Pearl", head_w))
marking("acc_horn", horn)
crown = []
for k in range(11):
    a2 = -0.9 + 1.8 * k / 10
    p = Vector((math.sin(a2) * 0.2, -0.86 - math.cos(a2) * 0.12, 2.06 - abs(a2) * 0.06))
    crown.append(Part(_xf(_bm_uvsphere(0.045, 10, 6), loc=p), ["Petal", "Petal2", "Pearl"][k % 3], head_w))
    crown.append(Part(_xf(_bm_uvsphere(0.03, 8, 5), scale=(1.4, 0.6, 0.5), loc=p + Vector((0.03, 0.03, -0.02))), "Leaf", head_w))
marking("acc_flower_crown", crown)
bow = [Part(_xf(_bm_uvsphere(1.0, 12, 8), scale=(0.08, 0.04, 0.06), loc=(sx * 0.07, -0.62, 1.68)), "Bow", neck_w) for sx in (-1, 1)]
bow.append(Part(_xf(_bm_uvsphere(0.035, 10, 6), loc=(0, -0.62, 1.68)), "Bow", neck_w))
marking("acc_bow", bow)
rug = [Part(_xf(_bm_uvsphere(1.0, 32, 16), scale=(0.385, 0.62, 0.3), loc=(0, 0.1, BODY_Z + 0.1)), "Rug", rigid("body"))]
for k in range(9):
    a2 = k * 0.7
    rug.append(Part(_xf(_bm_uvsphere(0.035, 8, 5), loc=(math.cos(a2) * 0.38, 0.1 + math.sin(a2 * 1.3) * 0.4, BODY_Z + 0.12 + 0.12 * math.sin(a2))), "Star", rigid("body")))
marking("acc_blanket", rug)
hat = [Part(_xf(_bm_cyl(0.09, 0.005, 0.26, 14), loc=(0.07, -0.88, 2.2)), "Party", head_w),
       Part(_xf(_bm_uvsphere(0.04, 10, 6), loc=(0.07, -0.88, 2.34)), "Pom", head_w)]
marking("acc_party_hat", hat)


# ---------------- horse animation
def leg_angles(t, phase, duty, amp_u, lift):
    """(upper, lower) X rotations for a leg at cycle time t. Positive = forward."""
    c = (t - phase) % 1.0
    if c < duty:                       # stance: sweep from forward to back
        s = c / duty
        up = amp_u * (1 - 2 * s)
        lo = 0.0
    else:                              # swing: bring forward with a folded lower leg
        s = (c - duty) / (1 - duty)
        up = amp_u * (-1 + 2 * (0.5 - 0.5 * math.cos(math.pi * s)))
        lo = lift * math.sin(math.pi * s)
    return up, lo


# leg rotation sign: bones point down; rotating +X about local X swings the
# hoof toward -Y (forward) when SIGN = 1. Checked in the preview renders.
SIGN = -1.0
HIND_FOLD = 1.0    # hind lower legs fold backwards (hock) vs front (knee): same direction for a toy look


def gait_pose(t, phases, duty, amp, lift, bob, pitch, neck_amp, neck_phase=0.0, rock=0.0):
    rots, locs = {}, {}
    for k, ph in phases.items():
        up, lo = leg_angles(t, ph, duty, amp, lift)
        fold = -lo if k.endswith("F") else lo
        rots["u_" + k] = (SIGN * up, 0, 0)
        rots["l_" + k] = (SIGN * fold * 1.0, 0, 0)
    w = 2 * math.pi * t
    locs["root"] = (0, bob * (0.5 + 0.5 * math.cos(2 * w)), 0)
    rots["body"] = (pitch * math.sin(w) + rock * math.sin(w + 0.6), 0, 0)
    rots["neck"] = (neck_amp * math.sin(2 * w + neck_phase), 0, 0)
    rots["head"] = (-neck_amp * 0.6 * math.sin(2 * w + neck_phase), 0, 0)
    rots["tail1"] = (0.25, 0, 0.12 * math.sin(w))
    rots["tail2"] = (0.15, 0, 0.18 * math.sin(w - 0.8))
    return rots, locs


clips = {}
clips["walk"] = (1.15, lambda t: gait_pose(t, {"LH": 0.0, "LF": 0.25, "RH": 0.5, "RF": 0.75}, 0.62, 0.32, 0.9, 0.025, 0.0, 0.07))
clips["trot"] = (0.72, lambda t: gait_pose(t, {"LF": 0.0, "RH": 0.0, "RF": 0.5, "LH": 0.5}, 0.45, 0.42, 1.25, 0.07, 0.02, 0.04))
clips["canter"] = (0.62, lambda t: gait_pose(t, {"LH": 0.0, "RH": 0.22, "LF": 0.22, "RF": 0.45}, 0.4, 0.55, 1.35, 0.1, 0.0, 0.1, 1.2, rock=0.1))


def idle_pose(t):
    w = 2 * math.pi * t
    rots = {"neck": (0.05 * math.sin(w), 0, 0.04 * math.sin(w * 0.5)), "head": (0.04 * math.sin(w + 1), 0, 0),
            "tail1": (0.2, 0, 0.25 * math.sin(w * 2)), "tail2": (0.12, 0, 0.3 * math.sin(w * 2 - 1))}
    locs = {"root": (0, 0.008 * math.sin(w * 2), 0)}
    return rots, locs


def graze_pose(t):
    w = 2 * math.pi * t
    rots = {"neck": (SIGN * -1.05 + 0.03 * math.sin(w * 4), 0, 0.06 * math.sin(w)), "head": (SIGN * -0.35, 0, 0),
            "u_LF": (SIGN * 0.12, 0, 0), "u_RF": (SIGN * -0.05, 0, 0),
            "tail1": (0.2, 0, 0.3 * math.sin(w * 2)), "tail2": (0.1, 0, 0.35 * math.sin(w * 2 - 1))}
    return rots, {}


def jump_pose(t):
    # 0-0.25 approach stride, 0.25-0.4 take-off (rear up, hind push), 0.4-0.7 flight (tuck), 0.7-1 landing
    rots, locs = gait_pose((t * 2) % 1.0, {"LH": 0.0, "RH": 0.22, "LF": 0.22, "RF": 0.45}, 0.4, 0.5, 1.3, 0.08, 0.0, 0.08, 1.2, rock=0.1)

    def sm(a, b, x):
        u = max(0.0, min(1.0, (x - a) / (b - a)))
        return u * u * (3 - 2 * u)
    up = sm(0.22, 0.4, t) * (1 - sm(0.62, 0.8, t))
    flight = sm(0.36, 0.5, t) * (1 - sm(0.66, 0.8, t))
    height = 0.75 * math.sin(math.pi * max(0.0, min(1.0, (t - 0.3) / 0.45)))
    pitch = -0.45 * sm(0.25, 0.38, t) * (1 - sm(0.42, 0.56, t)) + 0.35 * sm(0.55, 0.68, t) * (1 - sm(0.72, 0.85, t))
    for k in LEGS:
        u0, l0 = rots["u_" + k][0], rots["l_" + k][0]
        if k.endswith("F"):
            tu, tl = SIGN * 0.7, SIGN * -1.9       # front legs tucked up
        else:
            tu, tl = SIGN * -0.55, SIGN * 0.9      # hind legs trailing then tucked
        rots["u_" + k] = (u0 * (1 - flight) + tu * flight, 0, 0)
        rots["l_" + k] = (l0 * (1 - flight) + tl * flight, 0, 0)
    rots["body"] = (rots["body"][0] * (1 - up) + pitch, 0, 0)
    rots["neck"] = (rots["neck"][0] * (1 - up) + SIGN * -0.25 * flight, 0, 0)
    rots["head"] = (rots["head"][0] * (1 - up) + SIGN * 0.2 * flight, 0, 0)
    locs["root"] = (0, locs["root"][1] * (1 - up) + height, 0)
    return rots, locs


def _sm(a, b, x):
    u = max(0.0, min(1.0, (x - a) / (b - a)))
    return u * u * (3 - 2 * u)


def nuzzle_pose(t):
    # neck curled round to one side (horse's left), muzzle nudging gently: pairs of friends face each other
    w = 2 * math.pi * t
    nudge = 0.5 + 0.5 * math.sin(2 * w)
    rots = {"neck": (0.55 + 0.06 * nudge, 0, 0.32 + 0.03 * math.sin(w)), "head": (0.28 + 0.14 * nudge, 0, 0.12),
            "body": (0.02, 0, 0),
            "tail1": (0.22, 0, 0.18 * math.sin(w)), "tail2": (0.12, 0, 0.22 * math.sin(w - 0.8))}
    return rots, {"root": (0, -0.01 * nudge, 0)}


def shake_pose(t):
    # wet-dog shake after a wash or rain: fast decaying roll from the head back to the tail
    env = math.sin(math.pi * min(1.0, t / 0.12)) if t < 0.06 else max(0.0, 1 - (t - 0.06) / 0.8) ** 1.5
    f = 2 * math.pi * 5.5 * t
    rots = {"body": (0, 0.16 * env * math.sin(f - 0.9), 0),
            "neck": (0.15 * env, 0.42 * env * math.sin(f), 0.12 * env * math.sin(f + 0.5)),
            "head": (-0.1 * env, 0.3 * env * math.sin(f + 0.4), 0),
            "tail1": (0.3, 0, 0.5 * env * math.sin(f - 1.6)), "tail2": (0.2, 0, 0.6 * env * math.sin(f - 2.2))}
    for k, (x, y) in LEGS.items():   # brace the legs a touch wider
        sx = 1 if x > 0 else -1
        rots["u_" + k] = (0, 0, -sx * 0.06 * env)
    return rots, {"root": (0, -0.03 * env, 0)}


def play_pose(t):
    # a happy little buck: front hooves stay planted, rump and hind legs kick up, then a head toss.
    # Body X rotates about the rump (bone head), positive = nose up, so pitch nose-down and lift the root
    # by the same amount the shoulders would drop; front legs counter-rotate to stay vertical.
    dip = _sm(0.05, 0.3, t) * (1 - _sm(0.55, 0.8, t))
    kick = _sm(0.2, 0.4, t) * (1 - _sm(0.5, 0.72, t))
    toss = _sm(0.66, 0.8, t) * (1 - _sm(0.86, 1.0, t))
    a = 0.3 * kick
    rots = {"body": (-a + 0.05 * toss, 0, 0),
            "neck": (0.45 * dip - 0.35 * toss, 0, 0.12 * math.sin(math.pi * t * 3)),
            "head": (0.2 * dip - 0.25 * toss, 0, 0),
            "u_LF": (a, 0, 0), "u_RF": (a, 0, 0),
            "tail1": (0.2 + 0.9 * kick, 0, 0.2 * math.sin(2 * math.pi * t * 2)), "tail2": (0.1 + 0.4 * kick, 0, 0.3 * math.sin(2 * math.pi * t * 2 - 1))}
    for k in ("LH", "RH"):
        rots["u_" + k] = (a + SIGN * -0.7 * kick, 0, 0)
        rots["l_" + k] = (SIGN * -0.55 * kick, 0, 0)
    return rots, {"root": (0, 1.1 * math.sin(a) - 0.02 * dip, 0)}


def sleep_pose(t):
    # lying down (sternal), legs folded under, head low, slow breathing. Crossfade in slowly (~1.2 s).
    w = 2 * math.pi * t
    br = math.sin(w)
    rots = {"body": (0.03, 0, 0.0),
            "neck": (0.62 + 0.03 * br, 0, 0.1), "head": (0.42, 0, 0.05),
            "tail1": (0.75, 0, 0.12), "tail2": (0.25, 0, 0.05)}
    for k, (x, y) in LEGS.items():
        sx = 1 if x > 0 else -1
        if k.endswith("F"):
            rots["u_" + k] = (SIGN * 1.45, 0, -sx * 0.12)
            rots["l_" + k] = (SIGN * -2.7, 0, 0)
        else:
            rots["u_" + k] = (SIGN * 1.25, 0, -sx * 0.4)
            rots["l_" + k] = (SIGN * -2.5, 0, 0)
    return rots, {"root": (0, -0.66 + 0.012 * br, 0)}


bake_clip(harm, "idle", 3.0, idle_pose, 3)
bake_clip(harm, "nuzzle", 2.0, nuzzle_pose, 2)
bake_clip(harm, "shake", 1.1, shake_pose, 1, cyclic=False)
bake_clip(harm, "play", 1.3, play_pose, 1, cyclic=False)
bake_clip(harm, "sleep", 4.0, sleep_pose, 4)
bake_clip(harm, "walk", clips["walk"][0], clips["walk"][1], 2)
bake_clip(harm, "trot", clips["trot"][0], clips["trot"][1], 1)
bake_clip(harm, "canter", clips["canter"][0], clips["canter"][1], 1)
bake_clip(harm, "jump", 1.4, jump_pose, 1, cyclic=False)
bake_clip(harm, "graze", 2.4, graze_pose, 3)

manifest_path = os.path.join(OUT, "manifest.json")
try:
    manifest = json.load(open(manifest_path))
except Exception:
    manifest = {"version": 1, "models": {}}


def export_rig(arm_ob, fname, meta, extra=()):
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
    print("CHAR", fname, "kB", os.path.getsize(path) // 1024)
    manifest["models"][fname[:-4]] = {"file": fname, **meta}


export_rig(harm, "horse.glb", {"strideMetres": {"walk": 1.7, "trot": 2.5, "canter": 3.3, "jump": 4.5},
                               "clipSeconds": {"idle": 3.0, "walk": 1.15, "trot": 0.72, "canter": 0.62, "jump": 1.4, "graze": 2.4, "nuzzle": 2.0, "shake": 1.1, "play": 1.3, "sleep": 4.0},
                               "withers": WZ,
                               "note": "hide mark_*, tack and acc_* by default; show per horse. Accessories: acc_horn, acc_flower_crown, acc_bow, acc_blanket, acc_party_hat"})


# ---------------- preview of the horse in a few poses
def preview_setup():
    sc.render.engine = 'CYCLES'
    sc.cycles.samples = 24
    sc.cycles.use_denoising = True
    sc.render.resolution_x, sc.render.resolution_y = 480, 400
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
    me = bpy.data.meshes.new("pg"); bm = bmesh.new(); bmesh.ops.create_grid(bm, x_segments=1, y_segments=1, size=30); bm.to_mesh(me); bm.free()
    g = bpy.data.objects.new("PrevGround", me); sc.collection.objects.link(g); me.materials.append(gm)
    cam = bpy.data.objects.new("Cam", bpy.data.cameras.new("Cam")); sc.collection.objects.link(cam); sc.camera = cam
    return g


def preview_poses(arm_ob, prefix, items, target, dist):
    cam = sc.camera
    for clip, frac in items:
        act = bpy.data.actions[arm_ob.name + "_" + clip]
        arm_ob.animation_data.action = act
        for tr in arm_ob.animation_data.nla_tracks:
            tr.mute = True
        fr = act.frame_range
        sc.frame_set(int(fr[0] + (fr[1] - fr[0]) * frac))
        d = Vector((1.0, -0.55, 0.35)).normalized()
        cam.location = Vector(target) + d * dist
        cam.rotation_euler = (Vector(target) - cam.location).to_track_quat('-Z', 'Y').to_euler()
        cam.data.lens = 45
        sc.render.filepath = os.path.join(PREVIEW, "%s_%s_%02d.png" % (prefix, clip, int(frac * 100)))
        bpy.ops.render.render(write_still=True)
    arm_ob.animation_data.action = None
    for tr in arm_ob.animation_data.nla_tracks:
        tr.mute = False


if PREVIEW:
    os.makedirs(PREVIEW, exist_ok=True)
    ground = preview_setup()
    preview_poses(harm, "horse", [("idle", 0.0), ("walk", 0.25), ("trot", 0.25), ("canter", 0.3), ("jump", 0.5), ("graze", 0.2)], (0, -0.2, 1.0), 5.0)

# hide the horse for the person build
for ob in [harm] + list(harm.children):
    ob.hide_render = True
    ob.hide_set(True)

# ================================================================== PERSON
H = 1.7
pbones = [("root", (0, 0, 0), (0, 0, 0.3), None),
          ("hips", (0, 0, 0.92), (0, 0, 1.15), "root"),
          ("spine", (0, 0, 1.15), (0, 0, 1.42), "hips"),
          ("head", (0, 0, 1.42), (0, 0, 1.75), "spine")]
for sx, s in ((1, "L"), (-1, "R")):
    pbones += [("uarm_" + s, (sx * 0.2, 0, 1.38), (sx * 0.24, 0, 1.12), "spine"),
               ("larm_" + s, (sx * 0.24, 0, 1.12), (sx * 0.26, 0, 0.88), "uarm_" + s),
               ("uleg_" + s, (sx * 0.1, 0, 0.9), (sx * 0.1, 0, 0.5), "hips"),
               ("lleg_" + s, (sx * 0.1, 0, 0.5), (sx * 0.1, 0, 0.08), "uleg_" + s)]
parm = make_armature("PersonRig", pbones)
pp = []
pp.append(Part(_xf(_bm_uvsphere(1.0, 24, 14), scale=(0.2, 0.14, 0.26), loc=(0, 0, 1.2)), "Shirt", blend_along("hips", "spine", (0, 0, 1.0), (0, 0, 1.35))))
pp.append(Part(_xf(_bm_uvsphere(1.0, 20, 12), scale=(0.19, 0.13, 0.12), loc=(0, 0, 0.97)), "Pants", rigid("hips")))
# big friendly head with rosy cheeks and a smile
pp.append(Part(_xf(_bm_uvsphere(0.17, 24, 16), scale=(1, 0.95, 1.05), loc=(0, 0, 1.58)), "Skin", rigid("head")))
for sx in (-1, 1):
    pp.append(Part(_xf(_bm_uvsphere(0.03, 12, 8), scale=(1, 0.6, 1.25), loc=(sx * 0.065, -0.155, 1.61)), "Eye", rigid("head")))
    pp.append(Part(_xf(_bm_uvsphere(0.009, 6, 4), loc=(sx * 0.072, -0.172, 1.625)), "EyeShine", rigid("head")))
    pp.append(Part(_xf(_bm_uvsphere(1.0, 10, 6), scale=(0.035, 0.01, 0.022), loc=(sx * 0.1, -0.15, 1.55)), "Cheek", rigid("head")))
    pp.append(Part(_xf(_bm_uvsphere(0.035, 10, 6), loc=(sx * 0.17, 0, 1.58)), "Skin", rigid("head")))
for k in range(5):
    a = math.pi * (0.2 + 0.6 * k / 4)
    pp.append(Part(_xf(_bm_uvsphere(0.008, 6, 4), loc=(math.cos(a) * 0.04, -0.162, 1.545 - math.sin(a) * 0.018)), "Eye", rigid("head")))
pp.append(Part(_xf(_bm_uvsphere(1.0, 20, 12), scale=(0.18, 0.18, 0.11), loc=(0, 0.02, 1.7)), "Hair", rigid("head")))
pp.append(Part(_xf(_bm_uvsphere(1.0, 16, 10), scale=(0.16, 0.08, 0.12), loc=(0, 0.1, 1.6)), "Hair", rigid("head")))
pp.append(Part(_xf(_bm_cyl(0.07, 0.065, 0.1, 12), loc=(0, 0, 1.4)), "Skin", blend_along("spine", "head", (0, 0, 1.36), (0, 0, 1.46))))
for sx, s in ((1, "L"), (-1, "R")):
    for bm in capsule_between((sx * 0.2, 0, 1.36), (sx * 0.24, 0, 1.12), 0.065, 0.055, 12):
        pp.append(Part(bm, "Shirt", rigid("uarm_" + s)))
    for bm in capsule_between((sx * 0.24, 0, 1.12), (sx * 0.26, 0, 0.92), 0.05, 0.045, 12):
        pp.append(Part(bm, "Skin", rigid("larm_" + s)))
    pp.append(Part(_xf(_bm_uvsphere(0.058, 12, 8), loc=(sx * 0.26, 0, 0.87)), "Skin", rigid("larm_" + s)))
    for bm in capsule_between((sx * 0.1, 0, 0.9), (sx * 0.1, 0, 0.5), 0.085, 0.07, 12):
        pp.append(Part(bm, "Pants", rigid("uleg_" + s)))
    for bm in capsule_between((sx * 0.1, 0, 0.5), (sx * 0.1, 0, 0.12), 0.07, 0.06, 12):
        pp.append(Part(bm, "Pants", rigid("lleg_" + s)))
    pp.append(Part(_xf(_bm_uvsphere(1.0, 14, 8), scale=(0.07, 0.13, 0.06), loc=(sx * 0.1, -0.04, 0.06)), "Shoes", rigid("lleg_" + s)))
person = build_mesh("Person", pp, parm)
hat = build_mesh("hat", [Part(_xf(_bm_cyl(0.27, 0.27, 0.025, 24), loc=(0, 0, 1.72)), "Hat", rigid("head")),
                         Part(_xf(_bm_uvsphere(1.0, 20, 10), scale=(0.15, 0.15, 0.1), loc=(0, 0, 1.76)), "Hat", rigid("head"))], parm)
COL.update({"Cap": (0.2, 0.45, 0.85), "Coat": (0.97, 0.97, 0.97), "Badge": (0.9, 0.2, 0.25), "Clip": (0.95, 0.4, 0.6),
            "Helmet": (0.15, 0.15, 0.2), "Brush": (0.55, 0.35, 0.2)})
# outfit variants (toggle per staff role): trainer cap + whistle, vet coat with a heart badge, ponytail hair
cap = build_mesh("cap", [Part(_xf(_bm_uvsphere(1.0, 20, 10), scale=(0.18, 0.18, 0.1), loc=(0, 0.01, 1.71)), "Cap", rigid("head")),
                         Part(_xf(_bm_cyl(0.11, 0.11, 0.015, 16), scale=(1, 1.1, 1), loc=(0, -0.15, 1.69)), "Cap", rigid("head")),
                         Part(_xf(_bm_uvsphere(0.03, 8, 6), loc=(0.02, -0.14, 1.28)), "Hat", rigid("spine"))], parm)
coat = build_mesh("vet_coat", [Part(_xf(_bm_uvsphere(1.0, 24, 14), scale=(0.215, 0.155, 0.36), loc=(0, 0, 1.08)), "Coat",
                                    blend_along("hips", "spine", (0, 0, 0.95), (0, 0, 1.35))),
                               Part(_xf(_bm_uvsphere(1.0, 10, 6), scale=(0.035, 0.01, 0.035), loc=(-0.09, -0.155, 1.25)), "Badge", rigid("spine"))]
                   + [Part(bm, "Coat", rigid("uarm_" + s_)) for sx_, s_ in ((1, "L"), (-1, "R"))
                      for bm in capsule_between((sx_ * 0.2, 0, 1.36), (sx_ * 0.24, 0, 1.12), 0.07, 0.06, 12)], parm)
pony = build_mesh("ponytail", [Part(_xf(_bm_uvsphere(1.0, 14, 8), scale=(0.07, 0.08, 0.16), loc=(0, 0.2, 1.52)), "Hair", rigid("head")),
                               Part(_xf(_bm_uvsphere(0.04, 10, 6), loc=(0, 0.18, 1.64)), "Clip", rigid("head"))], parm)
brush_prop = build_mesh("prop_brush", [Part(_xf(_bm_uvsphere(1.0, 12, 8), scale=(0.05, 0.1, 0.04), loc=(-0.26, -0.04, 0.84)), "Brush", rigid("larm_R"))], parm)
bucket = build_mesh("prop_bucket", [Part(_xf(_bm_cyl(0.1, 0.12, 0.2, 14), loc=(0.26, -0.15, 0.75)), "Shirt", rigid("larm_L"))], parm)
bucket.data.materials.clear(); bucket.data.materials.append(M("Tack"))


def walk_pose(t, carry=False, amp=0.45):
    w = 2 * math.pi * t
    rots = {}
    for s, ph in (("L", 0.0), ("R", math.pi)):
        a = math.sin(w + ph)
        rots["uleg_" + s] = (-a * amp, 0, 0)
        rots["lleg_" + s] = (max(0.0, math.sin(w + ph + 1.6)) * 0.8, 0, 0)
        if carry:
            rots["uarm_" + s] = (-0.9, 0, 0)
            rots["larm_" + s] = (-0.6, 0, 0)
        else:
            rots["uarm_" + s] = (a * amp * 0.8, 0, 0)
            rots["larm_" + s] = (-0.25, 0, 0)
    rots["spine"] = (0.03, 0, 0.06 * math.sin(w))
    rots["head"] = (0, 0, -0.04 * math.sin(w))
    return rots, {"root": (0, 0.03 * abs(math.cos(w)), 0)}


def person_idle(t):
    w = 2 * math.pi * t
    rots = {"spine": (0.02 * math.sin(w), 0, 0), "head": (0.04 * math.sin(w + 1), 0.08 * math.sin(w * 0.5), 0),
            "uarm_L": (0.05, 0, 0.08), "uarm_R": (0.05, 0, -0.08), "larm_L": (-0.15, 0, 0), "larm_R": (-0.15, 0, 0)}
    return rots, {"root": (0, 0.006 * math.sin(w * 2), 0)}


def person_brush(t):
    w = 2 * math.pi * t
    rots = {"uarm_R": (-1.2 + 0.25 * math.sin(w), 0, -0.2 + 0.25 * math.cos(w)), "larm_R": (-0.5, 0, 0),
            "uarm_L": (0.1, 0, 0.1), "larm_L": (-0.3, 0, 0), "spine": (0.08, 0, 0.05 * math.sin(w)),
            "head": (0.1, 0, 0)}
    return rots, {}


def person_ride(t):
    # seated astride: thighs forward and spread around the barrel, shins hanging, hands on the reins
    w = 2 * math.pi * t
    rots = {"spine": (0.12 + 0.03 * math.sin(w * 2), 0, 0), "head": (-0.08 - 0.03 * math.sin(w * 2), 0, 0)}
    for sx, s in ((1, "L"), (-1, "R")):
        rots["uleg_" + s] = (-1.35, 0, -sx * 0.42)
        rots["lleg_" + s] = (1.45, 0, 0)
        rots["uarm_" + s] = (-0.55, 0, sx * 0.1)
        rots["larm_" + s] = (-0.75, 0, 0)
    return rots, {"root": (0, 0.0, 0.0)}


def person_wave(t):
    w = 2 * math.pi * t
    rots = {"uarm_R": (-0.2, 0, 2.6), "larm_R": (0, 0, 0.35 + 0.45 * math.sin(w * 2)),
            "uarm_L": (0.05, 0, 0.08), "larm_L": (-0.15, 0, 0), "head": (0, 0, -0.1), "spine": (0, 0, 0.04 * math.sin(w * 2))}
    return rots, {"root": (0, 0.006 * math.sin(w * 2), 0)}


def person_cheer(t):
    w = 2 * math.pi * t
    up = 0.5 + 0.5 * math.sin(w * 2)
    rots = {"uarm_L": (-0.15, 0, -2.5 - 0.2 * up), "uarm_R": (-0.15, 0, 2.5 + 0.2 * up),
            "larm_L": (0, 0, -0.3), "larm_R": (0, 0, 0.3), "head": (-0.15, 0, 0)}
    for s in ("L", "R"):
        rots["uleg_" + s] = (-0.25 * up, 0, 0)
        rots["lleg_" + s] = (0.5 * up, 0, 0)
    return rots, {"root": (0, 0.12 * up, 0)}


bake_clip(parm, "idle", 2.5, person_idle, 3)
bake_clip(parm, "ride", 1.0, person_ride, 3)
bake_clip(parm, "wave", 1.0, person_wave, 2)
bake_clip(parm, "cheer", 0.8, person_cheer, 2)
bake_clip(parm, "walk", 1.0, lambda t: walk_pose(t), 2)
bake_clip(parm, "carry", 1.0, lambda t: walk_pose(t, True, 0.35), 2)
bake_clip(parm, "brush", 1.2, person_brush, 2)
export_rig(parm, "person.glb", {"strideMetres": {"walk": 1.3, "carry": 1.0}, "clipSeconds": {"idle": 2.5, "walk": 1.0, "carry": 1.0, "brush": 1.2, "ride": 1.0, "wave": 1.0, "cheer": 0.8}})

if PREVIEW:
    preview_poses(parm, "person", [("idle", 0.0), ("walk", 0.25), ("carry", 0.25), ("brush", 0.3), ("ride", 0.0), ("wave", 0.2), ("cheer", 0.2)], (0, 0, 0.95), 3.4)

json.dump(manifest, open(manifest_path, "w"), indent=2)
print("CHAR manifest", len(manifest["models"]))
