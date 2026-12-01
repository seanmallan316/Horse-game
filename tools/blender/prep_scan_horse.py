"""Prepares the photogrammetry horse ("1801005 - Ping Pong" by artylobster,
CC-BY 4.0, via Sketchfab/Objaverse) for the game:
  * joins the 7 chunks and welds their seams
  * orients it: up +Z, head toward +Y (Blender) == -Z in Godot, hooves on z=0
  * decimates to a game mesh (target triangle count)
  * bakes the full-resolution surface into a tangent-space normal map
  * exports a static glb with albedo + normal map
usage: python prep_scan_horse.py -- in.glb out.glb out_normal.png TRIS NORMAL_RES
"""
import bpy, bmesh, sys, math, mathutils
import numpy as np

src, out_glb, out_nrm = sys.argv[-5], sys.argv[-4], sys.argv[-3]
tris, nres = int(sys.argv[-2]), int(sys.argv[-1])
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=src)
meshes = [o for o in bpy.context.scene.objects if o.type == 'MESH']
bpy.ops.object.select_all(action='DESELECT')
for o in meshes:
    o.select_set(True)
bpy.context.view_layer.objects.active = meshes[0]
bpy.ops.object.join()
hi = bpy.context.view_layer.objects.active
bpy.ops.object.parent_clear(type='CLEAR_KEEP_TRANSFORM')
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
for o in list(bpy.context.scene.objects):
    if o != hi:
        bpy.data.objects.remove(o, do_unlink=True)

# weld the chunk seams
bm = bmesh.new(); bm.from_mesh(hi.data)
size0 = max(hi.dimensions)
bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=size0 * 1e-5)
bm.to_mesh(hi.data); bm.free()

# orientation: principal horizontal axis = body length; head = end with the
# highest points (ears); hooves on the ground
co = np.array([v.co[:] for v in hi.data.vertices])
xy = co[:, :2] - co[:, :2].mean(0)
w, v = np.linalg.eigh(np.cov(xy.T))
L = v[:, np.argmax(w)]
proj = xy @ L
top = co[:, 2] > np.percentile(co[:, 2], 97)
if proj[top].mean() < 0:
    L = -L
ang = math.atan2(L[0], L[1])       # rotate L onto +Y
R = mathutils.Matrix.Rotation(ang, 4, 'Z')
hi.data.transform(R)
co = np.array([v.co[:] for v in hi.data.vertices])
mn, mx = co.min(0), co.max(0)
# metres: scale so the top of the head is ~2.25 m (refined in Godot to the withers)
s = 2.25 / (mx[2] - mn[2])
T = mathutils.Matrix.Translation((-(mn[0] + mx[0]) / 2, -(mn[1] + mx[1]) / 2, -mn[2]))
hi.data.transform(mathutils.Matrix.Scale(s, 4) @ T)
hi.data.update()
print("PREP dims", [round(d, 3) for d in hi.dimensions], "verts", len(hi.data.vertices))

# game mesh: decimated copy keeping UVs
lo = hi.copy(); lo.data = hi.data.copy(); lo.name = "HorseHD"
bpy.context.scene.collection.objects.link(lo)
ntri = sum(len(p.vertices) - 2 for p in hi.data.polygons)
dec = lo.modifiers.new("dec", 'DECIMATE')
dec.ratio = min(1.0, tris / ntri)
dec.use_collapse_triangulate = True
bpy.ops.object.select_all(action='DESELECT')
lo.select_set(True); bpy.context.view_layer.objects.active = lo
bpy.ops.object.modifier_apply(modifier="dec")
bpy.ops.object.shade_smooth()
print("PREP lo tris", sum(len(p.vertices) - 2 for p in lo.data.polygons))

# bake high -> low normals (tangent space, OpenGL convention like Godot)
img = bpy.data.images.new("nrm", nres, nres, alpha=False, float_buffer=False)
img.colorspace_settings.name = 'Non-Color'
mat = lo.data.materials[0].copy()
lo.data.materials[0] = mat
nt = mat.node_tree
tn = nt.nodes.new('ShaderNodeTexImage'); tn.image = img
nt.nodes.active = tn
sc = bpy.context.scene
sc.render.engine = 'CYCLES'; sc.cycles.device = 'CPU'; sc.cycles.samples = 1
sc.render.bake.use_selected_to_active = True
sc.render.bake.cage_extrusion = 0.012
sc.render.bake.max_ray_distance = 0.03
sc.render.bake.margin = 6
sc.render.bake.normal_space = 'TANGENT'
bpy.ops.object.select_all(action='DESELECT')
hi.select_set(True); lo.select_set(True)
bpy.context.view_layer.objects.active = lo
bpy.ops.object.bake(type='NORMAL')
img.filepath_raw = out_nrm; img.file_format = 'PNG'; img.save()
print("PREP baked normal", out_nrm)

# export only the game mesh (albedo stays as in the source material)
nt.nodes.remove(tn)
bpy.data.objects.remove(hi, do_unlink=True)
bpy.ops.object.select_all(action='DESELECT')
lo.select_set(True)
bpy.ops.export_scene.gltf(filepath=out_glb, use_selection=True, export_format='GLB',
                          export_yup=True, export_apply=True, export_tangents=True,
                          export_image_format='JPEG', export_jpeg_quality=92)
print("PREP exported", out_glb)
