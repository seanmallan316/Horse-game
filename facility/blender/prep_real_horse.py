"""Turns the Equinox Realms horse (HD scan on the rigged mid-poly skeleton, gaits baked by
scripts/horse/horse_gait.gd and exported by tools/export_meadow_horse.gd) into Meadowbrook's horse.glb.

  godot --headless --path . -s tools/export_meadow_horse.gd -- /tmp/x/horse_godot.gltf
  python prep_real_horse.py -- /tmp/x/horse_godot.gltf OUT_DIR [TRIS]

* keeps only the skinned body and its armature, faces the horse +Z in glTF (Blender -Y)
* decimates the 46k-tri scan to TRIS (default 9000) keeping skin weights
* splits faces into materials by the bake's COLOR mask: Coat / Hair (mane, tail) / Eye / Hoof
* Coat texture = the scan's coat detail as neutral grey (markings and points flattened) so the
  game can tint any coat colour; Hair/Eye/Hoof are plain colours
* gait clips are retimed to their real stride length (Godot plays them with a TimeScale)
"""
import bpy, bmesh, sys, os, json, math
import numpy as np

argv = sys.argv[sys.argv.index("--") + 1:]
SRC, OUT = argv[0], argv[1]
TRIS = int(argv[2]) if len(argv) > 2 else 9000
os.makedirs(OUT, exist_ok=True)

# gait cadence (Hz) and speed (m/s) from scripts/horse/horse_gait.gd
GAITS = {"walk": (0.95, 1.7), "trot": (1.35, 4.2), "canter": (1.6, 7.5), "gallop": (2.1, 14.0)}
KEEP = ["idle", "walk", "trot", "canter", "gallop", "graze", "jump", "rear", "back"]

bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene
bpy.ops.import_scene.gltf(filepath=SRC)
fps = sc.render.fps / sc.render.fps_base

body = bpy.data.objects["HorseHD"]
arm = next(o for o in bpy.data.objects if o.type == 'ARMATURE')

# ---- detach from the Sketchfab empty chain, keep world transforms
for o in (arm, body):
    mw = o.matrix_world.copy()
    o.parent = None
    o.matrix_world = mw
body.parent = arm
body.matrix_parent_inverse = arm.matrix_world.inverted()
for o in list(bpy.data.objects):
    if o not in (arm, body):
        bpy.data.objects.remove(o, do_unlink=True)

# ---- face +Z in glTF: the Godot horse faces -Z (Blender +Y); turn it round
from mathutils import Matrix
arm.matrix_world = Matrix.Rotation(math.pi, 4, 'Z') @ arm.matrix_world

# ---- tidy bone names: Godot exported "Head_016" etc; strip the numeric suffixes
for b in arm.data.bones:
    parts = b.name.rsplit("_", 1)
    if len(parts) == 2 and parts[1].isdigit():
        new = parts[0]
        vg = body.vertex_groups.get(b.name)
        b.name = new
        if vg:
            vg.name = new

# ---- material split by the COLOR mask (R hair, G eye, B hoof)
me = body.data
col = me.color_attributes.get("Color")
mask = np.zeros((len(me.vertices), 4), np.float32)
if col.domain == 'POINT':
    col.data.foreach_get("color", mask.ravel())
    poly_val = lambda p: mask[list(p.vertices)].mean(0)
else:
    corner = np.zeros((len(me.loops), 4), np.float32); col.data.foreach_get("color", corner.ravel())
    poly_val = lambda p: corner[list(p.loop_indices)].mean(0)


def mat(name, rgb, rough, tex=None):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    bs = m.node_tree.nodes["Principled BSDF"]
    bs.inputs["Base Color"].default_value = (*rgb, 1)
    bs.inputs["Roughness"].default_value = rough
    if tex is not None:
        t = m.node_tree.nodes.new("ShaderNodeTexImage"); t.image = tex
        m.node_tree.links.new(t.outputs["Color"], bs.inputs["Base Color"])
    return m


# coat texture: neutral grey detail of the scanned coat
src_img = next(i for i in bpy.data.images if "Image_0" in i.name)
W, H = src_img.size
px = np.array(src_img.pixels[:], np.float32).reshape(H, W, 4)[..., :3]
mx, mn = px.max(-1), px.min(-1)
val = mx
sat = np.where(mx > 1e-4, (mx - mn) / np.maximum(mx, 1e-4), 0)
coat = (sat > 0.28) & (val > 0.12)
med = np.median(val[coat]) if coat.any() else 0.4
detail = np.clip(val / med, 0.72, 1.22)
out = np.full((H, W), 0.86, np.float32)
out[coat] = 0.86 * detail[coat]
dark = (~coat) & (val < 0.2) & (val > 0.02)
out[dark] = 0.62                                     # soft darker points (lower legs), not black
# blur a little so the seams between coat and flattened areas don't show
k = np.array([1, 4, 6, 4, 1], np.float32); k /= k.sum()
for ax in (0, 1):
    out = np.apply_along_axis(lambda r: np.convolve(r, k, mode="same"), ax, out)
img = bpy.data.images.new("CoatDetail", W, H)
rgba = np.dstack([out, out, out, np.ones_like(out)])
img.pixels = rgba.ravel().tolist()
img.filepath_raw = os.path.join(OUT, "_coat_detail.png"); img.file_format = 'PNG'; img.save()
img.pack()

me.materials.clear()
mats = [mat("Coat", (1, 1, 1), 0.62, img), mat("Hair", (0.12, 0.07, 0.05), 0.55),
        mat("Eye", (0.02, 0.015, 0.012), 0.08), mat("Hoof", (0.16, 0.14, 0.12), 0.7)]
for m in mats:
    me.materials.append(m)
# per-vertex mask, smoothed over the mesh so the mane/tail boundary is clean (no speckles)
if col.domain == 'POINT':
    vm = mask.copy()
else:
    vm = np.zeros((len(me.vertices), 4), np.float32); cnt = np.zeros(len(me.vertices), np.float32)
    li = np.zeros(len(me.loops), np.int64); me.loops.foreach_get("vertex_index", li)
    np.add.at(vm, li, corner); np.add.at(cnt, li, 1); vm /= np.maximum(cnt, 1)[:, None]
ev_ = np.zeros(len(me.edges) * 2, np.int64); me.edges.foreach_get("vertices", ev_); ev_ = ev_.reshape(-1, 2)
hair = vm[:, 0].copy()
for _ in range(6):
    acc = hair.copy(); n = np.ones(len(hair), np.float32)
    np.add.at(acc, ev_[:, 0], hair[ev_[:, 1]]); np.add.at(acc, ev_[:, 1], hair[ev_[:, 0]])
    np.add.at(n, ev_[:, 0], 1); np.add.at(n, ev_[:, 1], 1)
    hair = acc / n
# the tail is hair wherever it is skinned to the tail bones (the scan's mask misses its top)
tail_w = np.zeros(len(me.vertices), np.float32)
tail_groups = {vg.index for vg in body.vertex_groups if vg.name.startswith("Tail_0")}
for v in me.vertices:
    tail_w[v.index] = sum(g.weight for g in v.groups if g.group in tail_groups)
hair = np.maximum(hair, np.clip((tail_w - 0.35) * 3, 0, 1))
for p in me.polygons:
    vs = list(p.vertices)
    g = vm[vs, 1].mean(); b = vm[vs, 2].mean(); r = hair[vs].mean()
    p.material_index = 2 if g > 0.5 else 3 if b > 0.6 else 1 if r > 0.3 else 0
print("MATS", np.bincount([p.material_index for p in me.polygons], minlength=4))

# keep one UV map, drop the mask
while len(me.uv_layers) > 1:
    me.uv_layers.remove(me.uv_layers[-1])
me.color_attributes.remove(col)

# ---- decimate (skin weights are interpolated by the modifier)
tris0 = sum(len(p.vertices) - 2 for p in me.polygons)
bpy.context.view_layer.objects.active = body
for o in bpy.context.selected_objects: o.select_set(False)
body.select_set(True)
arm_mod = next((m for m in body.modifiers if m.type == 'ARMATURE'), None)
dec = body.modifiers.new("dec", 'DECIMATE'); dec.ratio = min(1.0, TRIS / tris0); dec.use_collapse_triangulate = True
bpy.ops.object.modifier_move_to_index(modifier="dec", index=0)
bpy.ops.object.modifier_apply(modifier="dec")
for p in me.polygons: p.use_smooth = True
print("TRIS", tris0, "->", sum(len(p.vertices) - 2 for p in me.polygons))

# ---- clips: keep the useful ones, retime the gaits to one real stride, push to NLA
ad = arm.animation_data
clip_seconds, stride = {}, {}
for tr in list(ad.nla_tracks): ad.nla_tracks.remove(tr)
for a in list(bpy.data.actions):
    name = a.name.split("_", 1)[1] if a.name.startswith("gen_") else None
    if name not in KEEP:
        bpy.data.actions.remove(a); continue
    factor = 1.0
    if name in GAITS:
        factor = 1.0 / GAITS[name][0]
    elif name == "back":
        factor = 1.0 / GAITS["walk"][0]
    fcs = []
    if hasattr(a, "layers") and a.layers:
        for layer in a.layers:
            for strip in layer.strips:
                for cb in strip.channelbags:
                    fcs.extend(cb.fcurves)
    else:
        fcs = list(a.fcurves)
    for fc in fcs:
        for kp in fc.keyframe_points:
            kp.co.x *= factor; kp.handle_left.x *= factor; kp.handle_right.x *= factor
    a.name = "Horse_" + name
    a.use_frame_range = False
    lo, hi = a.frame_range          # derived from the (retimed) keys
    clip_seconds[name] = round((hi - lo) / fps, 3)
    if name in GAITS:
        stride[name] = round(GAITS[name][1] / GAITS[name][0], 2)
    tr = ad.nla_tracks.new(); tr.name = name
    st = tr.strips.new(name, int(lo), a)
    st.action_frame_end = hi
    if hasattr(st, "action_slot") and a.slots: st.action_slot = a.slots[0]
ad.action = None
print("CLIPS", clip_seconds, stride)

# ---- ground the hooves at the rest/idle pose and measure
sc.frame_set(0)
dg = bpy.context.evaluated_depsgraph_get()
ev = body.evaluated_get(dg); m2 = ev.to_mesh()
zs = np.array([(body.matrix_world @ v.co).z for v in m2.vertices]); ys = np.array([(body.matrix_world @ v.co).y for v in m2.vertices])
ev.to_mesh_clear()
print("BOUNDS z", zs.min(), zs.max(), "y", ys.min(), ys.max())
arm.location.z -= zs.min()

# ---- export
bpy.ops.object.select_all(action='DESELECT')
arm.select_set(True); body.select_set(True)
path = os.path.join(OUT, "horse.glb")
bpy.ops.export_scene.gltf(filepath=path, use_selection=True, export_format='GLB', export_yup=True,
                          export_animations=True, export_skins=True, export_def_bones=False,
                          export_animation_mode='NLA_TRACKS', export_force_sampling=True, export_frame_range=False,
                          export_image_format='JPEG', export_jpeg_quality=82)
print("WROTE", path, os.path.getsize(path) // 1024, "kB")
json.dump({"clipSeconds": clip_seconds, "strideMetres": stride, "height": float(zs.max() - zs.min())},
          open(os.path.join(OUT, "horse_meta.json"), "w"), indent=2)
