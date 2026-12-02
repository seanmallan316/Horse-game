"""Renders the title-screen illustration from the game's own models.

  python render_title.py -- MODELS_DIR OUT.jpg [W H SAMPLES]
"""
import bpy, sys, os, math, random
from mathutils import Vector, Euler

argv = sys.argv[sys.argv.index("--") + 1:]
MD, OUT = argv[0], argv[1]
W = int(argv[2]) if len(argv) > 2 else 1600
H = int(argv[3]) if len(argv) > 3 else 900
SAMPLES = int(argv[4]) if len(argv) > 4 else 64
rng = random.Random(5)

bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene


def place(name, loc, rot=0.0, scale=1.0, frame=None, action=None, hide=()):
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=os.path.join(MD, name + ".glb"))
    new = [o for o in bpy.data.objects if o not in before]
    roots = [o for o in new if o.parent is None or o.parent not in new]
    for o in new:
        if any(o.name.startswith(h) for h in hide):
            o.hide_render = True
    for r in roots:
        r.location = Vector(loc) + r.location
        r.rotation_mode = 'XYZ'
        r.rotation_euler.z += rot
        r.scale = r.scale * scale
    if action:
        arm = next((o for o in new if o.type == 'ARMATURE'), None)
        if arm and arm.animation_data:
            for tr in arm.animation_data.nla_tracks:
                tr.mute = tr.name != action
                for st in tr.strips:
                    st.frame_start_ui = 1 if tr.name == action else st.frame_start_ui
            arm["_frame"] = frame or 1
    return new


# ground: rolling meadow with a dirt path
bpy.ops.mesh.primitive_grid_add(x_subdivisions=120, y_subdivisions=120, size=160)
ground = bpy.context.active_object
for v in ground.data.vertices:
    x, y = v.co.x, v.co.y
    d = math.hypot(x, y)
    v.co.z = max(0.0, d - 26) * 0.06 * (1 + 0.5 * math.sin(x * 0.07) * math.cos(y * 0.05)) + 0.15 * math.sin(x * 0.2) * math.sin(y * 0.17) * min(1.0, max(0.0, (d - 26) / 10))
for p in ground.data.polygons:
    p.use_smooth = True
gm = bpy.data.materials.new("Meadow"); gm.use_nodes = True
nt = gm.node_tree; bsdf = nt.nodes["Principled BSDF"]
noise = nt.nodes.new("ShaderNodeTexNoise"); noise.inputs["Scale"].default_value = 0.08
ramp = nt.nodes.new("ShaderNodeValToRGB")
ramp.color_ramp.elements[0].color = (0.16, 0.36, 0.1, 1); ramp.color_ramp.elements[1].color = (0.3, 0.52, 0.15, 1)
nt.links.new(noise.outputs["Fac"], ramp.inputs["Fac"]); nt.links.new(ramp.outputs["Color"], bsdf.inputs["Base Color"])
bsdf.inputs["Roughness"].default_value = 0.9
ground.data.materials.append(gm)

pm = bpy.data.materials.new("Path"); pm.use_nodes = True
pm.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (0.5, 0.32, 0.18, 1)
for seg in (((0, -3.4), (0, -14)), ((0, -14), (9, -14)), ((-4, -3.6), (4, -3.6))):
    (x0, y0), (x1, y1) = seg
    bpy.ops.mesh.primitive_cube_add(size=1)
    o = bpy.context.active_object
    o.scale = (max(abs(x1 - x0), 1.8), max(abs(y1 - y0), 1.8), 0.04)
    o.location = ((x0 + x1) / 2, (y0 + y1) / 2, 0.02 + 0.003 * len(bpy.data.objects) % 0.01)
    o.data.materials.append(pm)

# the farm (Blender -Y = front; camera looks from the front-left)
place("stable", (0, 0, 0))
place("arena", (-17, -12, 0), rot=math.radians(12))
place("feedbarn", (11, 1, 0), rot=math.radians(-6))
place("welcome_sign", (4.5, -15.5, 0), rot=math.radians(-20))
place("bunting", (0, -5.2, 0))
place("pond", (13, -15, 0))
place("windmill", (-9, 9, 0), scale=0.62)
place("picnic_table", (9.5, -9.5, 0), rot=0.4)
place("hay_bale", (-5.5, -5, 0), rot=0.4)
place("hay_bale", (-6.6, -4.2, 0), rot=1.2)
place("wheelbarrow", (5, -5.5, 0), rot=2.2)
place("dog", (2.2, -9.8, 0), rot=math.radians(200))
place("cat", (-2.6, -4.6, 0.0), rot=math.radians(160))
place("lamp_post", (3.2, -4.2, 0))
place("mailbox", (6.0, -15.2, 0), rot=math.radians(-15))
for i in range(5):
    place("flowers", (rng.uniform(-8, 12), rng.uniform(-20, -6), 0), rot=rng.uniform(0, 6))
# horses: one trotting on the path, one grazing, one in the arena, a foal
place("horse", (0.4, -11, 0), rot=math.radians(205), action="trot", hide=("mark_sock_RH", "mark_sock_LH", "mark_star", "tack"))
place("horse", (4.6, -9.2, 0), rot=math.radians(160), action="graze", hide=("mark_", "tack"))
place("horse", (-15, -12, 0), rot=math.radians(110), action="canter", hide=("mark_blaze",))
place("horse", (3.2, -11.6, 0), rot=math.radians(175), scale=0.62, action="idle", hide=("mark_", "tack"))
place("person", (-1.4, -10.6, 0), rot=math.radians(220), action="walk", hide=("cap", "vet_coat", "ponytail", "prop_"))
place("person", (-14, -14.5, 0), rot=math.radians(60), action="idle", hide=("hat", "vet_coat", "ponytail", "prop_"))
# trees around the edge
for i in range(26):
    a = rng.uniform(0, math.tau)
    r = rng.uniform(22, 40)
    x, y = math.cos(a) * r, math.sin(a) * r + 6
    if y < -18:
        continue
    kind = rng.choice(["tree_oak", "tree_round", "tree_pine", "tree_oak"])
    place(kind, (x, y, max(0.0, math.hypot(x, y) - 26) * 0.06), rot=rng.uniform(0, 6), scale=rng.uniform(0.9, 1.5))
for (x, y) in ((-8, -1), (7, 5), (-4, 7), (15, -6), (-18, -4)):
    place(rng.choice(["tree_oak", "tree_round"]), (x, y, 0), rot=rng.uniform(0, 6), scale=rng.uniform(1.0, 1.3))
for i in range(10):
    place("bush", (rng.uniform(-20, 20), rng.uniform(-6, 10), 0), rot=rng.uniform(0, 6))
for x in range(-20, 22, 2):
    place("hedge", (x, 14, 0))

# pose the armatures at their chosen clip frame
sc.frame_set(8)

# light: warm late-afternoon sun + soft sky
sky = bpy.data.worlds.new("Sky"); sc.world = sky; sky.use_nodes = True
nt = sky.node_tree
bg = nt.nodes["Background"]
bg.inputs["Color"].default_value = (0.5, 0.7, 0.95, 1)
bg.inputs["Strength"].default_value = 0.75
sun = bpy.data.objects.new("Sun", bpy.data.lights.new("Sun", 'SUN'))
sun.data.energy = 2.2; sun.data.angle = math.radians(4); sun.data.color = (1.0, 0.92, 0.8)
sun.rotation_euler = Euler((math.radians(62), 0, math.radians(215 - 180)), 'XYZ')
sc.collection.objects.link(sun)

cam = bpy.data.objects.new("Cam", bpy.data.cameras.new("Cam")); sc.collection.objects.link(cam); sc.camera = cam
cam.location = (-7, -31, 8.5)
target = Vector((0, -7, 1.0))
cam.rotation_euler = (target - cam.location).to_track_quat('-Z', 'Y').to_euler()
cam.data.lens = 34
cam.data.dof.use_dof = True
cam.data.dof.focus_distance = (target - cam.location).length
cam.data.dof.aperture_fstop = 5.6

sc.render.engine = 'CYCLES'
sc.cycles.samples = SAMPLES
sc.cycles.use_denoising = True
sc.render.resolution_x, sc.render.resolution_y = W, H
sc.view_settings.view_transform = 'Standard'
sc.view_settings.exposure = -0.35
sc.render.image_settings.file_format = 'JPEG'
sc.render.image_settings.quality = 88
sc.render.filepath = OUT
bpy.ops.render.render(write_still=True)
print("TITLE", OUT)
