"""Builds Prismara's crystal parts in Blender, fitted to the scanned horse.

  * Armor: faceted crystal scale plates conformed to the body (barrel, back,
    shoulders, quarters), crystal crowns around each coronet, diamonds on the
    cannons and knees, and a gem on the forehead. One mesh in the scan's space;
    tools/bake_hd_horse.gd skins it plate-by-plate onto the HD skeleton.
    UV  = (radial 0 core .. 1 rim, along 0 base .. 1 tip)
    UV2 = (random id 0..1, kind: 0 plate, 1 hoof crystal, 2 gem, 3 feather)
  * Wings: crystal-blade feathers (diamond cross-section, curved, layered as
    coverts / secondaries / tertials / primaries) on three jointed segments
    per side, exported with their origin at the joint:
    WingArm_R, WingFore_R, WingHand_R (+ _L). Wing space (Godot): the arm runs
    along +X (right wing; -X left), feathers trail to +Z, up is +Y.
  * Optionally renders a Cycles preview of the whole character.

usage: python build_prismara.py -- scan.glb out.glb [preview.png]
"""
import bpy, bmesh, sys, math, random
import numpy as np
from mathutils import Vector, Matrix, Quaternion
from mathutils.bvhtree import BVHTree
from mathutils.kdtree import KDTree

argv = sys.argv[sys.argv.index("--") + 1:]
SCAN, OUT = argv[0], argv[1]
PREVIEW = argv[2] if len(argv) > 2 else ""
rng = random.Random(7)

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=SCAN)
horse = [o for o in bpy.context.scene.objects if o.type == 'MESH'][0]
bpy.ops.object.select_all(action='DESELECT')
horse.select_set(True)
bpy.context.view_layer.objects.active = horse
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
hm = horse.data
bm_h = bmesh.new(); bm_h.from_mesh(hm); bm_h.faces.ensure_lookup_table()
bmesh.ops.triangulate(bm_h, faces=bm_h.faces)
bm_h.faces.ensure_lookup_table()
bvh = BVHTree.FromBMesh(bm_h)
CO = np.array([v.co[:] for v in hm.vertices])


def smooth(a, b, x):
    t = min(max((x - a) / (b - a), 0.0), 1.0)
    return t * t * (3 - 2 * t)


def vnoise(p, f):
    # cheap smooth value noise from sines (deterministic, organic edges)
    x, y, z = p.x * f, p.y * f, p.z * f
    return (math.sin(x * 1.7 + math.sin(y * 2.3)) + math.sin(y * 1.3 + math.sin(z * 2.9) * 1.4)
            + math.sin(z * 1.9 + math.sin(x * 2.1) * 1.2)) / 3.0


# ---------------------------------------------------------------- armor region
def region(p, n):
    """0..1: how much crystal armor covers this body point."""
    e = 0.06 * vnoise(p, 9.0) + 0.03 * vnoise(p, 23.0)
    y, z = p.y + e, p.z + e
    r = smooth(-1.12, -1.0, y)                       # rump end (tail stays hair)
    # front: over the shoulder, stopping where the neck rises
    r *= 1.0 - smooth(0.28, 0.42, y + (z - 1.3) * 0.25)
    # bottom: above the belly line, higher over the legs (forearm / stifle)
    zb = 0.98
    if y > -0.05:
        zb = 0.98 + 0.16 * smooth(-0.05, 0.12, y)
    if y < -0.5:
        zb = 0.98 + 0.12 * smooth(-0.5, -0.66, y)
    r *= smooth(zb, zb + 0.12, z)
    r *= smooth(-0.6, -0.35, n.z)                    # never on the underside
    # leave the mane alone along the crest
    if y > 0.15 and abs(p.x) < 0.07:
        r *= 1.0 - smooth(1.66, 1.74, z)
    return r


# area-weighted samples on the body
faces = []
for f in bm_h.faces:
    c = f.calc_center_median()
    if c.z < 0.85 or c.y < -1.2 or c.y > 0.55:
        continue
    w = region(c, f.normal)
    if w > 0.02:
        faces.append((f, f.calc_area()))
areas = np.array([a for _, a in faces])
cum = np.cumsum(areas) / areas.sum()
cand = []
for _ in range(60000):
    f = faces[int(np.searchsorted(cum, rng.random()))][0]
    a, b = rng.random(), rng.random()
    if a + b > 1:
        a, b = 1 - a, 1 - b
    v = f.verts
    p = v[0].co + (v[1].co - v[0].co) * a + (v[2].co - v[0].co) * b
    w = region(p, f.normal)
    if w > 0.15 and rng.random() < w ** 0.5:
        cand.append((p, f.normal.copy(), w))
rng.shuffle(cand)
# dart throwing: plates a little smaller toward the edge of the armor
SP = 0.1
kept = []
cells = {}
CELL = SP * 1.05
for p, n, w in cand:
    sp = SP * (0.62 + 0.38 * w)
    key = (int(p.x // CELL), int(p.y // CELL), int(p.z // CELL))
    ok = True
    for dx in (-1, 0, 1):
        for dy in (-1, 0, 1):
            for dz in (-1, 0, 1):
                for i in cells.get((key[0] + dx, key[1] + dy, key[2] + dz), ()):
                    if (kept[i][0] - p).length < (sp + kept[i][3]) * 0.5:
                        ok = False
                        break
                if not ok: break
            if not ok: break
        if not ok: break
    if ok:
        cells.setdefault(key, []).append(len(kept))
        kept.append((p, n, w, sp))
print("PRISMARA plates", len(kept))

verts, faces_out, uv0, uv1 = [], [], [], []


def add_poly(ids, uvs, uv2):
    faces_out.append((ids, uvs, uv2))


def V(p):
    verts.append(Vector(p))
    return len(verts) - 1


def clip(poly, nrm, off):
    """Keeps the part of a 2D polygon with dot(x, nrm) <= off."""
    out = []
    for i in range(len(poly)):
        a, b = poly[i], poly[(i + 1) % len(poly)]
        da, db = a[0] * nrm[0] + a[1] * nrm[1] - off, b[0] * nrm[0] + b[1] * nrm[1] - off
        if da <= 0:
            out.append(a)
        if (da <= 0) != (db <= 0):
            t = da / (da - db)
            out.append((a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t))
    return out


def plate(p, n, w, sp, pid):
    """A Voronoi cell of the plate centres, cut like a gem: a thin groove
    around it, a bevelled crown and a flat table, standing a little proud at
    its trailing edge like a scale."""
    back = Vector((0, -1, -0.35))
    u = (back - n * back.dot(n)).normalized()
    v = n.cross(u).normalized()
    R = sp * 0.78
    poly = [(math.cos(a) * R, math.sin(a) * R * 0.92) for a in [math.tau * i / 14 for i in range(14)]]
    key = (int(p.x // CELL), int(p.y // CELL), int(p.z // CELL))
    for dx in (-2, -1, 0, 1, 2):
        for dy in (-2, -1, 0, 1, 2):
            for dz in (-2, -1, 0, 1, 2):
                for j in cells.get((key[0] + dx, key[1] + dy, key[2] + dz), ()):
                    if j == pid:
                        continue
                    d = kept[j][0] - p
                    if d.length > sp * 2.4:
                        continue
                    du, dv = d.dot(u), d.dot(v)
                    L = math.hypot(du, dv)
                    if L < 1e-4:
                        continue
                    # weighted bisector (bigger plates claim more), minus the groove
                    share = sp / (sp + kept[j][3])
                    poly = clip(poly, (du / L, dv / L), L * share - 0.0045)
                    if len(poly) < 3:
                        return
    if len(poly) < 3:
        return
    cu = sum(q[0] for q in poly) / len(poly)
    cv = sum(q[1] for q in poly) / len(poly)
    h = 0.009 + 0.006 * w
    lift = 0.006 * w
    ext = max(math.hypot(q[0] - cu, q[1] - cv) for q in poly)

    def onbody(du, dv, height):
        q = p + u * du + v * dv
        loc, nn, _, _ = bvh.find_nearest(q)
        if loc is None:
            loc, nn = q, n
        nb = (nn * 0.6 + n * 0.4).normalized()
        return loc + nb * height

    def rise(du):
        return lift * max(0.0, (du - cu) / ext) if ext > 0 else 0.0

    def ring(f, height):
        return [V(onbody(cu + (q[0] - cu) * f, cv + (q[1] - cv) * f, height + rise(cu + (q[0] - cu) * f))) for q in poly]

    skirt = ring(1.0, -0.008)
    edge = ring(1.0, 0.002)
    crown = ring(0.72, h * 0.7)
    table = ring(0.42, h)
    idv = (rng.random(), 0.0)
    k = len(poly)
    for i in range(k):
        j = (i + 1) % k
        add_poly([skirt[i], skirt[j], edge[j], edge[i]], [(1, 0)] * 4, idv)
        add_poly([edge[i], edge[j], crown[j], crown[i]], [(1, 0), (1, 0), (0.6, 0.5), (0.6, 0.5)], idv)
        add_poly([crown[i], crown[j], table[j], table[i]], [(0.6, 0.5), (0.6, 0.5), (0.2, 1), (0.2, 1)], idv)
    add_poly(list(table), [(0, 1)] * k, idv)


for i, (p, n, w, sp) in enumerate(kept):
    plate(p, n, w, sp, i)


def shard(base, d, length, width, side_vec, flat, kind, sink=0.02):
    """Hexagonal crystal with a faceted point; base sunk into the surface."""
    d = d.normalized()
    x = (side_vec - d * side_vec.dot(d)).normalized()
    z = x.cross(d).normalized()
    base = base - d * sink
    k = 6
    r0, r1 = [], []
    for i in range(k):
        ang = math.tau * i / k
        rr = 0.5 * (0.86 + 0.14 * math.sin(i * 2.3 + length * 40))
        c, s = math.cos(ang) * rr, math.sin(ang) * rr * flat
        r0.append(V(base + x * c * width * 0.8 + z * s * width * 0.8))
        r1.append(V(base + d * (length + sink) * 0.7 + x * c * width + z * s * width))
    tip = V(base + d * (length + sink) + x * width * 0.06)
    idv = (rng.random(), kind)
    for i in range(k):
        j = (i + 1) % k
        add_poly([r0[i], r0[j], r1[j], r1[i]], [(1, 0), (1, 0), (1, 0.7), (1, 0.7)], idv)
        add_poly([r1[i], r1[j], tip], [(1, 0.7), (1, 0.7), (0, 1)], idv)


def gem(c, n, up, length, width, depth, kind=2.0):
    """A flat cut diamond (elongated octahedron with a table) on a surface."""
    up = (up - n * up.dot(n)).normalized()
    x = n.cross(up).normalized()
    c = c + n * 0.002
    pts = [c + up * length * 0.5, c + x * width * 0.5, c - up * length * 0.5, c - x * width * 0.5]
    rim = [V(q) for q in pts]
    sunk = [V(q - n * 0.012) for q in pts]
    table = [V(c + n * depth + (q - c) * 0.38) for q in pts]
    idv = (rng.random(), kind)
    for i in range(4):
        j = (i + 1) % 4
        add_poly([sunk[i], sunk[j], rim[j], rim[i]], [(1, 0)] * 4, idv)
        add_poly([rim[i], rim[j], table[j], table[i]], [(1, 0), (1, 0), (0.3, 0.6), (0.3, 0.6)], idv)
    add_poly([table[3], table[2], table[1], table[0]], [(0, 1)] * 4, idv)


# ---------------------------------------------------------------- hooves, legs
low = CO[CO[:, 2] < 0.03]
legs = []
for sx in (-1, 1):
    for front in (True, False):
        m = (np.sign(low[:, 0]) == sx) & ((low[:, 1] > -0.4) == front)
        c = low[m].mean(0)
        legs.append((c, front, sx))
for c, front, sx in legs:
    near = CO[(np.hypot(CO[:, 0] - c[0], CO[:, 1] - c[1]) < 0.14)]
    ring = near[(near[:, 2] > 0.075) & (near[:, 2] < 0.105)]
    ctr = ring[:, :2].mean(0)
    rad = np.hypot(ring[:, 0] - ctr[0], ring[:, 1] - ctr[1]).mean()
    print("PRISMARA hoof", front, sx, "centre", ctr, "radius", rad)
    nn = 13
    for i in range(nn):
        ang = math.tau * i / nn + rng.uniform(-0.15, 0.15)
        out = Vector((math.cos(ang), math.sin(ang), 0))
        hz = rng.uniform(0.07, 0.11)
        base = Vector((ctr[0], ctr[1], hz)) + out * rad * 0.9
        d = out * rng.uniform(0.25, 0.55) + Vector((0, 0, 1))
        big = 1.0 if i % 3 == 0 else 0.65
        shard(base, d, rng.uniform(0.07, 0.12) * big + 0.025, rng.uniform(0.032, 0.045) * (0.8 + 0.3 * big),
              out.cross(Vector((0, 0, 1))), 0.75, 1.0, sink=0.03)
    # a cannon diamond and (front) a knee diamond on the front of the leg
    for z, L, W in ((0.36, 0.085, 0.04), (0.62, 0.07, 0.045)) if front else ((0.36, 0.085, 0.04),):
        o = Vector((ctr[0], ctr[1] + 0.6, z))
        hit = bvh.ray_cast(o, Vector((0, -1, 0)), 0.9)
        if hit[0] is not None:
            gem(hit[0], hit[1], Vector((0, 0, 1)), L, W, 0.014)

# forehead gem and two small brow gems over the eyes
hit = bvh.ray_cast(Vector((0, 1.1, 3.0)), Vector((0, 0, -1)), 3.0)
if hit[0] is not None:
    face_down = Vector((0, 1, -0.75)).normalized()
    gem(hit[0], hit[1], face_down, 0.085, 0.05, 0.018)
    print("PRISMARA forehead", hit[0])

# ---------------------------------------------------------------- build armor
def make_obj(name, vs, fs):
    me = bpy.data.meshes.new(name)
    me.from_pydata([tuple(v) for v in vs], [], [f[0] for f in fs])
    l0 = me.uv_layers.new(name="UVMap")
    l1 = me.uv_layers.new(name="UV2")
    li = 0
    for pi, poly in enumerate(me.polygons):
        ids, uvs, uv2 = fs[pi]
        for k, loop in enumerate(poly.loop_indices):
            l0.data[loop].uv = uvs[k]
            l1.data[loop].uv = uv2
        poly.use_smooth = False
    me.validate()
    me.update()
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    return ob


armor = make_obj("Armor", verts, faces_out)
print("PRISMARA armor tris ~", sum(len(f[0]) - 2 for f in faces_out))

# ---------------------------------------------------------------- wings
# Wing space here is Blender: arm along +X*side, trailing -Y, up +Z. glTF
# export turns it into Godot's (+X*side, trailing +Z, up +Y).
SEG = [0.32, 0.42, 0.46]


def feather(vs, fs, root, d, up, L, W, bend, fid, curl=0.0):
    """Crystal-blade feather: diamond cross-section, narrow leading vane."""
    d = d.normalized()
    side = d.cross(up).normalized()          # trailing side
    upn = side.cross(d).normalized()
    n = 9
    loops = []
    for s in range(n):
        t = s / (n - 1) * 0.94
        w = W * 0.5 * max(math.sin(math.pi * min(t * 1.12, 1.0)) ** 0.65, 0.14)
        c = root + d * (t * L) - upn * (bend * L * t * t) + side * (curl * L * t * t)
        lead = c - side * w * 0.55
        trail = c + side * w
        top = c + upn * (w * 0.16 + 0.003)
        bot = c - upn * (w * 0.1 + 0.002)
        loops.append([len(vs) + i for i in range(4)])
        vs.extend([lead, top, trail, bot])
        uvt = t
    tipp = root + d * L - upn * (bend * L) + side * (curl * L)
    tip = len(vs); vs.append(tipp)
    idv = (fid, 3.0)
    for s in range(n - 1):
        a, b = loops[s], loops[s + 1]
        ta, tb = s / (n - 1), (s + 1) / (n - 1)
        for i in range(4):
            j = (i + 1) % 4
            ra = 0.0 if i in (1, 3) else 1.0
            rb = 0.0 if j in (1, 3) else 1.0
            fs.append(([a[i], a[j], b[j], b[i]], [(ra, ta), (rb, ta), (rb, tb), (ra, tb)], idv))
    a = loops[-1]
    for i in range(4):
        j = (i + 1) % 4
        fs.append(([a[i], a[j], tip], [(1, 0.94), (1, 0.94), (0, 1)], idv))
    # quill end cap
    a = loops[0]
    fs.append(([a[3], a[2], a[1], a[0]], [(1, 0)] * 4, idv))


def wing_segment(si, side, seed):
    r = random.Random(seed * 10 + si)
    vs, fs = [], []
    L = SEG[si]
    up = Vector((0, 0, 1))
    X = Vector((side, 0, 0))
    B = Vector((0, -1, 0))

    def F(at, d, length, width, bend, layer, curl=0.0):
        feather(vs, fs, at + up * (0.012 * layer), d, up, length, width, bend, r.random(), curl * side)

    # the leading edge: a slim crystal spar
    feather(vs, fs, Vector((0, 0, 0.01)), X, up, L * 1.04, 0.06, 0.0, r.random())
    if si == 0:
        # tertials close the gap to the body; scapular coverts over them
        for k in range(6):
            t = (k + 0.5) / 6
            d = (B + X * (0.08 + 0.1 * t) + Vector((0, 0, -0.12))).normalized()
            F(X * L * t, d, (0.42 + 0.14 * t) * r.uniform(0.95, 1.05), 0.17, 0.05, 0)
        for k in range(7):
            t = (k + 0.5) / 7
            d = (B + X * 0.25 + Vector((0, 0, -0.08))).normalized()
            F(X * L * t + B * 0.01, d, (0.2 + 0.08 * t) * r.uniform(0.9, 1.1), 0.1, 0.04, 1)
        for k in range(8):
            t = (k + 0.5) / 8
            F(X * L * t + B * 0.005, (B + X * 0.4).normalized(), 0.1 * r.uniform(0.9, 1.1), 0.075, 0.02, 2)
    elif si == 1:
        # secondaries, greater and median coverts
        for k in range(12):
            t = (k + 0.5) / 12
            d = (B + X * (0.04 + 0.28 * t) + Vector((0, 0, -0.14))).normalized()
            F(X * L * t, d, (0.62 + 0.2 * t) * r.uniform(0.96, 1.04), 0.19, 0.06, 0, 0.04)
        for k in range(11):
            t = (k + 0.5) / 11
            d = (B + X * (0.15 + 0.25 * t) + Vector((0, 0, -0.08))).normalized()
            F(X * L * t + B * 0.01, d, (0.3 + 0.06 * t) * r.uniform(0.95, 1.05), 0.12, 0.04, 1)
        for k in range(10):
            t = (k + 0.5) / 10
            F(X * L * t + B * 0.005, (B + X * 0.45).normalized(), 0.13 * r.uniform(0.9, 1.1), 0.085, 0.02, 2)
    else:
        # primaries fanning from back to out past the tip; primary coverts
        for k in range(10):
            t = (k + 0.5) / 10
            fan = 0.3 + 1.2 * t ** 1.1
            d = (B * math.cos(fan) + X * math.sin(fan) + Vector((0, 0, -0.1 + 0.12 * t))).normalized()
            Lf = (0.85 + 0.62 * t ** 0.8) * r.uniform(0.97, 1.03)
            F(X * L * min(t * 1.05, 1.0), d, Lf, 0.21, 0.05, 0, 0.05)
        for k in range(9):
            t = (k + 0.5) / 9
            fan = 0.4 + 1.0 * t
            d = (B * math.cos(fan) + X * math.sin(fan)).normalized()
            F(X * L * t + B * 0.008, d, (0.34 + 0.1 * t) * r.uniform(0.95, 1.05), 0.12, 0.03, 1)
    if side < 0:
        for i, f in enumerate(fs):        # mirrored: keep faces outward
            fs[i] = (list(reversed(f[0])), list(reversed(f[1])), f[2])
    return vs, fs


wings = {}
for side, tag in ((1.0, "R"), (-1.0, "L")):
    for si, nm in enumerate(("Arm", "Fore", "Hand")):
        vs, fs = wing_segment(si, side, 11 if side > 0 else 11)
        wings[(tag, si)] = make_obj("Wing%s_%s" % (nm, tag), vs, fs)

# ---------------------------------------------------------------- export
bpy.ops.object.select_all(action='DESELECT')
armor.select_set(True)
for ob in wings.values():
    ob.select_set(True)
bpy.ops.export_scene.gltf(filepath=OUT, use_selection=True, export_format='GLB',
                          export_yup=True, export_apply=False, export_materials='NONE')
print("PRISMARA exported", OUT)

if not PREVIEW:
    sys.exit(0)

# ---------------------------------------------------------------- preview render
def mat(name, base, rough, metal=0.0, film=0.0, emit=None, es=0.0, trans=0.0, coat=0.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = (*base, 1)
    b.inputs["Roughness"].default_value = rough
    b.inputs["Metallic"].default_value = metal
    for k, v in (("Thin Film Thickness", film), ("Coat Weight", coat), ("Transmission Weight", trans)):
        if k in b.inputs:
            b.inputs[k].default_value = v
    if "Thin Film IOR" in b.inputs:
        b.inputs["Thin Film IOR"].default_value = 1.6
    if emit:
        b.inputs["Emission Color"].default_value = (*emit, 1)
        b.inputs["Emission Strength"].default_value = es
    return m


horse.data.materials.clear()
horse.data.materials.append(mat("Coat", (0.42, 0.38, 0.52), 0.45, coat=0.3))
crys = mat("Crystal", (0.32, 0.3, 0.85), 0.08, metal=0.3, film=520, emit=(0.25, 0.35, 0.9), es=0.6, coat=1.0)
wingm = mat("Wing", (0.3, 0.62, 0.8), 0.06, metal=0.2, film=430, emit=(0.25, 0.75, 0.85), es=0.8, coat=1.0)
armor.data.materials.append(crys)


def gq(axis, ang):
    # Godot axis -> Blender axis (x, y, z) -> (x, -z, y)
    a = Vector((axis[0], -axis[2], axis[1]))
    return Quaternion(a, ang)


wroot = {}
for tag, side in (("R", 1.0), ("L", -1.0)):
    root = bpy.data.objects.new("root_" + tag, None)
    bpy.context.scene.collection.objects.link(root)
    root.location = (side * 0.16, 0.12, 1.62)
    arm, fore, hand = wings[(tag, 0)], wings[(tag, 1)], wings[(tag, 2)]
    for ob in (arm, fore, hand):
        ob.data.materials.append(wingm)
        ob.rotation_mode = 'QUATERNION'
    arm.parent = root
    fore.parent = arm; fore.location = (side * SEG[0], 0, 0)
    hand.parent = fore; hand.location = (side * SEG[1], 0, 0)
    arm.rotation_quaternion = gq((0, 0, 1), side * 0.72) @ gq((0, 1, 0), -side * 0.18) @ gq((1, 0, 0), 0.2)
    fore.rotation_quaternion = gq((0, 1, 0), -side * 0.1)
    hand.rotation_quaternion = gq((0, 0, 1), side * 0.12)

sc = bpy.context.scene
sc.render.engine = 'CYCLES'
sc.cycles.samples = 48
sc.cycles.use_denoising = True
try:
    sc.cycles.denoiser = 'OPENIMAGEDENOISE'
except Exception:
    pass
sc.render.resolution_x, sc.render.resolution_y = 1200, 900
world = bpy.data.worlds.new("W"); sc.world = world
world.use_nodes = True
bg = world.node_tree.nodes["Background"]
bg.inputs[0].default_value = (0.55, 0.62, 0.78, 1); bg.inputs[1].default_value = 0.9
sun = bpy.data.objects.new("Sun", bpy.data.lights.new("Sun", 'SUN'))
sun.data.energy = 3.5; sun.rotation_euler = (math.radians(50), math.radians(10), math.radians(140))
sc.collection.objects.link(sun)
bpy.ops.mesh.primitive_plane_add(size=30)
bpy.context.active_object.data.materials.append(mat("Ground", (0.18, 0.22, 0.16), 0.9))
cam = bpy.data.objects.new("Cam", bpy.data.cameras.new("Cam"))
sc.collection.objects.link(cam); sc.camera = cam
cam.data.lens = 40
for nm, loc in (("a", (4.2, 3.4, 2.2)), ("b", (-5.2, -0.3, 1.8)), ("c", (1.2, 1.9, 1.3))):
    cam.location = loc
    tgt = Vector((0, 0.05, 1.35)) if nm != "c" else Vector((0.18, 0.2, 0.35))
    cam.rotation_euler = (tgt - cam.location).to_track_quat('-Z', 'Y').to_euler()
    cam.data.lens = 40 if nm != "c" else 55
    sc.render.filepath = PREVIEW.replace(".png", "_%s.png" % nm)
    bpy.ops.render.render(write_still=True)
    print("PRISMARA preview", sc.render.filepath)
