extends SceneTree
## Rigs the photogrammetry horse onto the game's horse skeleton.
##
##   godot --headless --path . -s tools/bake_hd_horse.gd
##
## 1. Poses the original rig into the game's neutral standing stance (same maths
##    as HorseRig) and works in its metric frame (metres, -Z forward, hooves y=0).
## 2. Scales/places the scan to the same withers height and hoof centre.
## 3. Refits every bone to the scan by mean-shift: each bone keeps its offset to
##    the local centre of mass of the old body around it, re-measured on the scan.
## 4. Poses the old meshes onto the refitted bones and copies their skin weights
##    to the scan (inverse-distance blend of the nearest old vertices), plus a
##    mane/tail and eye mask in COLOR.
## 5. Inverse-skins the scan into the new rest pose and saves a scene with the
##    refitted skeleton: res://assets/models/horse/horse_hd.scn

const OLD := "res://assets/models/horse/horse.glb"
const SCAN := "res://assets/models/horse/horse_scan.glb"
const OUT := "res://assets/models/horse/horse_hd.scn"
const WITHERS_HEIGHT := 1.62
const FEET := ["F_Foot.L", "F_Foot.R", "B_Foot.L", "B_Foot.R"]
const STANCE := [
	["F_Thigh_02", "F_Shin", -4.0], ["F_Shin", "F_Ankle", 0.0], ["F_Ankle", "F_Foot", 38.0], ["F_Foot", "F_Foot_end", 50.0],
	["B_Tigh_02", "B_Shin", -14.0], ["B_Shin", "B_Ankle", -3.0], ["B_Ankle", "B_Foot", 38.0], ["B_Foot", "B_Foot_end", 50.0],
]
const NEUTRAL := {"Neck_01": 0.32, "Head": -0.1}

var skel: Skeleton3D
var bone := {}
var names := {}
var rest_local: Array[Transform3D] = []
var base_local: Array[Quaternion] = []     # neutral stance rotations
var base_pos: Array[Vector3] = []
var axis_fwd := Vector3.FORWARD
var axis_up := Vector3.UP
var axis_lat := Vector3.RIGHT
var to_m := Transform3D()                  # skeleton space -> metric frame
var place := Vector3(1, 0, 0)              # scan placement: (scale, scan_mid, old_mid)
const PARTS := "res://assets/models/horse/prismara_parts.glb"
const ARMOR_OUT := "res://assets/models/horse/prismara_armor.res"
const ARMOR_SKIN_OUT := "res://assets/models/horse/prismara_armor_skin.res"


func _initialize() -> void:
	var t0 := Time.get_ticks_msec()
	var root: Node3D = (load(OLD) as PackedScene).instantiate()
	get_root().add_child(root)
	skel = root.find_children("*", "Skeleton3D", true, false)[0]
	for ap in root.find_children("*", "AnimationPlayer", true, false):
		(ap as AnimationPlayer).stop()
	skel.reset_bone_poses()
	var n := skel.get_bone_count()
	for i in n:
		var nm := skel.get_bone_name(i)
		var clean := nm
		var us := nm.rfind("_")
		if us > 0 and nm.substr(us + 1).is_valid_int():
			clean = nm.substr(0, us)
		bone[clean] = i
		names[i] = clean
		rest_local.append(skel.get_bone_rest(i))
		base_local.append(skel.get_bone_rest(i).basis.get_rotation_quaternion())
		base_pos.append(skel.get_bone_rest(i).origin)
	_compute_axes()
	_neutralize()
	_compute_metric()
	var N := _globals(base_local, base_pos)        # neutral stance, skeleton space
	var G := []                                      # rest, skeleton space
	for i in n:
		G.append(skel.get_bone_global_rest(i))

	# --- old meshes: posed into the neutral stance, in metric coordinates
	var old := _old_meshes(root, N)
	print("BAKE old verts ", old.pos.size(), " in ", Time.get_ticks_msec() - t0, " ms")
	var ab := AABB((old.pos as PackedVector3Array)[0], Vector3.ZERO)
	for q in (old.pos as PackedVector3Array):
		ab = ab.expand(q)
	print("BAKE old aabb ", ab)
	for k in [0, 1, 2]:
		var abk := AABB()
		var first := true
		for vi in (old.pos as PackedVector3Array).size():
			if old.kind[vi] == k:
				if first:
					abk = AABB(old.pos[vi], Vector3.ZERO)
					first = false
				else:
					abk = abk.expand(old.pos[vi])
		print("BAKE kind ", k, " ", abk)

	# --- scan: metric, scaled to the old horse's withers
	var scan := _load_scan()
	_place_scan(scan, old)
	print("BAKE scan verts ", scan.pos.size())

	# --- refit bones (metric, neutral stance)
	var P := []        # neutral global origins, metric
	for i in n:
		P.append(to_m * N[i].origin)
	var old_s := _samples(old.pos, old.idx, 60000, old.kind, 0)
	var scan_s := _samples(scan.pos, scan.idx, 80000, PackedInt32Array(), -1)
	var newP := _refit(P, old_s, scan_s)
	var legs := _fit_lower_legs(newP, scan, scan_s)
	if OS.has_environment("BAKE_LEGS"):
		_leg_report(newP, scan)

	# new neutral globals: same rotations, new origins -> new local positions
	var inv_m := to_m.affine_inverse()
	var new_pos: Array[Vector3] = []
	new_pos.resize(n)
	for i in _order():
		var p := skel.get_bone_parent(i)
		var gp_skel: Vector3 = inv_m * newP[i]
		if p < 0:
			new_pos[i] = gp_skel
		else:
			var pp: Vector3 = inv_m * newP[p]
			new_pos[i] = N[p].basis.inverse() * (gp_skel - pp)
	var N2 := _globals(base_local, new_pos)
	# new rest: original rest rotations, new positions
	var rest_rot: Array[Quaternion] = []
	for i in n:
		rest_rot.append(rest_local[i].basis.get_rotation_quaternion())
	# the HD rest pose IS the scan's standing pose: rest rotations = neutral
	# rotations, so the skin binds exactly and nothing re-bends the legs later
	rest_rot = []
	for i in n:
		rest_rot.append(base_local[i])
	var G2 := _globals(rest_rot, new_pos)

	# --- transfer weights from the old meshes posed on the refitted bones
	var old2 := _old_meshes(root, N2)
	var w := _transfer(scan, old2, old.kind)
	_geometric_weights(scan, w, newP)
	_fix_hair(scan, w, newP)
	_smooth_weights(scan, w, 3)
	_weld_weights(scan, w)
	_rigid_hooves(scan, w, legs)
	_weld_weights(scan, w)
	print("BAKE weights done ", Time.get_ticks_msec() - t0, " ms")

	# --- build the skinned mesh in rest space
	var mesh := _build_mesh(scan, w, N2, G2)
	_bake_armor(scan, w, N2, G2)
	# --- write the scene
	for mi in skel.find_children("*", "MeshInstance3D", true, false):
		mi.get_parent().remove_child(mi)
		mi.queue_free()
	for i in n:
		var t := Transform3D(Basis(rest_rot[i]).scaled(rest_local[i].basis.get_scale()), new_pos[i])
		skel.set_bone_rest(i, t)
	skel.reset_bone_poses()
	var mi2 := MeshInstance3D.new()
	mi2.name = "HorseHD"
	mi2.mesh = mesh.mesh
	mi2.skin = mesh.skin
	skel.add_child(mi2)
	mi2.skeleton = mi2.get_path_to(skel)
	mi2.owner = root
	var ps := PackedScene.new()
	var err := ps.pack(root)
	var err2 := ResourceSaver.save(ps, OUT)
	print("BAKE saved ", OUT, " pack=", err, " save=", err2, " total ", Time.get_ticks_msec() - t0, " ms")
	quit()


# --- stance / frame (mirrors HorseRig) --------------------------------------------------

func _order() -> Array:
	var depth := {}
	var o := []
	for i in skel.get_bone_count():
		var d := 0
		var p := skel.get_bone_parent(i)
		while p >= 0:
			d += 1
			p = skel.get_bone_parent(p)
		depth[i] = d
		o.append(i)
	o.sort_custom(func(a, b): return depth[a] < depth[b])
	return o


func _globals(rots: Array, poss: Array) -> Array:
	var g := []
	g.resize(skel.get_bone_count())
	for i in _order():
		var t := Transform3D(Basis(rots[i]), poss[i])
		var p := skel.get_bone_parent(i)
		g[i] = (g[p] * t) if p >= 0 else t
	return g


func _bg(i: int) -> Transform3D:
	var t := Transform3D(Basis(base_local[i]), base_pos[i])
	var p := skel.get_bone_parent(i)
	while p >= 0:
		t = Transform3D(Basis(base_local[p]), base_pos[p]) * t
		p = skel.get_bone_parent(p)
	return t


func _compute_axes() -> void:
	var neck := _bg(bone["Neck_01"]).origin
	var croup := _bg(bone["Root"]).origin
	var left := (_bg(bone["F_Thigh_02.L"]).origin - _bg(bone["F_Thigh_02.R"]).origin).normalized()
	var fwd := neck - croup
	fwd = (fwd - left * fwd.dot(left)).normalized()
	axis_fwd = fwd
	axis_up = fwd.cross(left).normalized()
	axis_lat = (-axis_up).cross(fwd).normalized()


func _neutralize() -> void:
	for side in [".L", ".R"]:
		for st in STANCE:
			var bn: String = st[0] + side
			var cn: String = st[1] + side
			if not bone.has(bn) or not bone.has(cn):
				continue
			var i: int = bone[bn]
			var gb := _bg(i)
			var d := _bg(bone[cn]).origin - gb.origin
			d -= axis_lat * d.dot(axis_lat)
			var cur := atan2(d.dot(axis_fwd), d.dot(-axis_up))
			_turn(i, deg_to_rad(st[2]) - cur)
	for nm in NEUTRAL.keys():
		if bone.has(nm):
			_turn(bone[nm], NEUTRAL[nm])


func _turn(i: int, angle: float) -> void:
	var p := skel.get_bone_parent(i)
	var pg := _bg(p).basis.get_rotation_quaternion() if p >= 0 else Quaternion()
	var g := pg * base_local[i]
	g = Quaternion(axis_lat, angle) * g
	base_local[i] = (pg.inverse() * g).normalized()


func _compute_metric() -> void:
	var withers := _bg(bone["Spine_03"]).origin
	var lowest := INF
	var zsum := 0.0
	for fb in FEET:
		var tipn: String = fb + "_end" if bone.has(fb + "_end") else fb
		var fp := _bg(bone[tipn]).origin
		lowest = minf(lowest, fp.dot(axis_up))
		zsum += fp.dot(axis_fwd)
	var s := WITHERS_HEIGHT / (withers.dot(axis_up) - lowest)
	var rot := Basis.looking_at(axis_fwd, axis_up).inverse()
	var b := rot.scaled(Vector3.ONE * s)
	var off := -(b * (axis_fwd * (zsum / 4.0) + axis_up * lowest))
	to_m = Transform3D(b, off)


# --- mesh data -------------------------------------------------------------------------

## All old meshes skinned with `pose` (array of skeleton-space globals), in metric.
## Returns pos, nrm, idx (triangles), bone/weight lists per vertex, kind per vertex
## (0 body, 1 hair, 2 eye).
func _old_meshes(root: Node, pose: Array) -> Dictionary:
	var pos := PackedVector3Array()
	var idx := PackedInt32Array()
	var vb := []      # per vertex: {bone_index: weight}
	var kind := PackedInt32Array()
	for mi in skel.find_children("*", "MeshInstance3D", true, false):
		var m := mi as MeshInstance3D
		var mat := m.get_active_material(0)
		var k := 0
		if mat and mat.resource_name == "Eyes":
			k = 2
		elif mat and mat.resource_name != "Skin":
			k = 1
		var skin := m.skin
		var mesh := m.mesh as ArrayMesh
		for s in mesh.get_surface_count():
			var arr := mesh.surface_get_arrays(s)
			var verts: PackedVector3Array = arr[Mesh.ARRAY_VERTEX]
			var bones_a = arr[Mesh.ARRAY_BONES]
			var wa = arr[Mesh.ARRAY_WEIGHTS]
			var per := 8 if (mesh.surface_get_format(s) & Mesh.ARRAY_FLAG_USE_8_BONE_WEIGHTS) else 4
			var base := pos.size()
			for v in verts.size():
				var p := Vector3.ZERO
				var ws := 0.0
				var d := {}
				for j in per:
					var wt: float = wa[v * per + j]
					if wt <= 0.0:
						continue
					var bi: int = bones_a[v * per + j]
					var sb := skin.get_bind_bone(bi)
					if sb < 0:
						sb = skel.find_bone(skin.get_bind_name(bi))
					p += (pose[sb] * skin.get_bind_pose(bi) * verts[v]) * wt
					ws += wt
					d[sb] = d.get(sb, 0.0) + wt
				pos.append(to_m * (p / maxf(ws, 1e-6)))
				vb.append(d)
				kind.append(k)
			var ix = arr[Mesh.ARRAY_INDEX]
			if ix:
				for t in (ix as PackedInt32Array):
					idx.append(base + t)
			else:
				for t in verts.size():
					idx.append(base + t)
	return {"pos": pos, "idx": idx, "vb": vb, "kind": kind}


func _load_scan() -> Dictionary:
	var sc: Node = (load(SCAN) as PackedScene).instantiate()
	var mi: MeshInstance3D = sc.find_children("*", "MeshInstance3D", true, false)[0]
	var mesh := mi.mesh as ArrayMesh
	var arr := mesh.surface_get_arrays(0)
	var xf := Transform3D()
	var nd: Node = mi
	while nd and nd is Node3D:
		xf = (nd as Node3D).transform * xf
		nd = nd.get_parent()
	var pos: PackedVector3Array = arr[Mesh.ARRAY_VERTEX]
	var nrm: PackedVector3Array = arr[Mesh.ARRAY_NORMAL]
	for i in pos.size():
		pos[i] = xf * pos[i]
		nrm[i] = (xf.basis * nrm[i]).normalized()
	var mat := mesh.surface_get_material(0)
	var tex: Texture2D = null
	if mat is StandardMaterial3D:
		tex = (mat as StandardMaterial3D).albedo_texture
	return {"pos": pos, "nrm": nrm, "uv": arr[Mesh.ARRAY_TEX_UV], "tan": arr[Mesh.ARRAY_TANGENT],
		"idx": arr[Mesh.ARRAY_INDEX], "tex": tex}


## Uniform scale from hoof spread and back height at the saddle; centre between
## the hooves.
func _place_scan(scan: Dictionary, old: Dictionary) -> void:
	# old: hoof tips from the bones (exact)
	var fz := 0.0
	var hz := 0.0
	for fb in FEET:
		var tipn: String = fb + "_end" if bone.has(fb + "_end") else fb
		var z := (to_m * _bg(bone[tipn]).origin).z
		if fb.begins_with("F"):
			fz += z * 0.5
		else:
			hz += z * 0.5
	var old_mid := (fz + hz) * 0.5
	var old_spread := hz - fz
	# scan: hoof clusters = lowest 4 cm, split front/hind by the middle
	var sp: PackedVector3Array = scan.pos
	var cz := 0.0
	var cnt := 0
	for p in sp:
		if p.y < 0.04:
			cz += p.z
			cnt += 1
	cz /= maxi(cnt, 1)
	var sf := 0.0
	var nf := 0
	var sh := 0.0
	var nh := 0
	for p in sp:
		if p.y < 0.04:
			if p.z < cz:
				sf += p.z
				nf += 1
			else:
				sh += p.z
				nh += 1
	var scan_f := sf / maxi(nf, 1)
	var scan_h := sh / maxi(nh, 1)
	var scan_mid := (scan_f + scan_h) * 0.5
	var s_len := old_spread / maxf(scan_h - scan_f, 0.01)
	# back height over the saddle (body only on the old horse; no mane there)
	var body := PackedVector3Array()
	for vi in (old.pos as PackedVector3Array).size():
		if old.kind[vi] == 0:
			body.append(old.pos[vi])
	var top_old := _top_at(body, old_mid, 0.08)
	var top_scan := _top_at(sp, scan_mid, 0.08)
	var s_h := top_old / maxf(top_scan, 0.01)
	var s := s_h * 0.6 + s_len * 0.4
	print("BAKE spread old=", old_spread, " scan=", scan_h - scan_f, " top old=", top_old, " scan=", top_scan, " -> s_len=", s_len, " s_h=", s_h, " s=", s)
	place = Vector3(s, scan_mid, old_mid)
	for i in sp.size():
		var p := sp[i]
		sp[i] = Vector3(p.x * s, p.y * s, (p.z - scan_mid) * s + old_mid)
	scan.pos = sp


func _top_at(pos: PackedVector3Array, z: float, half: float) -> float:
	var top := -INF
	for p in pos:
		if absf(p.z - z) < half and absf(p.x) < 0.12:
			top = maxf(top, p.y)
	return top


## Area-weighted surface samples: {p: PackedVector3Array, k: PackedInt32Array}
func _samples(pos: PackedVector3Array, idx: PackedInt32Array, count: int, kind: PackedInt32Array, _x: int) -> Dictionary:
	var tri := idx.size() / 3
	var cum := PackedFloat32Array()
	cum.resize(tri)
	var acc := 0.0
	for t in tri:
		var a := pos[idx[t * 3]]
		var b := pos[idx[t * 3 + 1]]
		var c := pos[idx[t * 3 + 2]]
		acc += (b - a).cross(c - a).length() * 0.5
		cum[t] = acc
	var rng := RandomNumberGenerator.new()
	rng.seed = 7
	var out := PackedVector3Array()
	var ks := PackedInt32Array()
	for i in count:
		var r := rng.randf() * acc
		var t := cum.bsearch(r)
		t = mini(t, tri - 1)
		var u := rng.randf()
		var v := rng.randf()
		if u + v > 1.0:
			u = 1.0 - u
			v = 1.0 - v
		var a2 := pos[idx[t * 3]]
		out.append(a2 + (pos[idx[t * 3 + 1]] - a2) * u + (pos[idx[t * 3 + 2]] - a2) * v)
		ks.append(kind[idx[t * 3]] if kind.size() > 0 else 0)
	return {"p": out, "k": ks, "grid": _grid(out, 0.1)}


func _grid(pts: PackedVector3Array, cell: float) -> Dictionary:
	var g := {}
	for i in pts.size():
		var key := Vector3i((pts[i] / cell).floor())
		if not g.has(key):
			g[key] = PackedInt32Array()
		var arr: PackedInt32Array = g[key]
		arr.append(i)
		g[key] = arr
	return {"cell": cell, "cells": g}


func _near(s: Dictionary, p: Vector3, r: float, kind_filter := -1) -> PackedInt32Array:
	var gr: Dictionary = s.grid
	var cell: float = gr.cell
	var cells: Dictionary = gr.cells
	var lo := Vector3i(((p - Vector3.ONE * r) / cell).floor())
	var hi := Vector3i(((p + Vector3.ONE * r) / cell).floor())
	var out := PackedInt32Array()
	var pts: PackedVector3Array = s.p
	var ks: PackedInt32Array = s.k
	for x in range(lo.x, hi.x + 1):
		for y in range(lo.y, hi.y + 1):
			for z in range(lo.z, hi.z + 1):
				var key := Vector3i(x, y, z)
				if cells.has(key):
					for i in (cells[key] as PackedInt32Array):
						if pts[i].distance_squared_to(p) < r * r and (kind_filter < 0 or ks[i] == kind_filter):
							out.append(i)
	return out


func _centroid(s: Dictionary, p: Vector3, r: float, kind_filter := -1) -> Vector3:
	var ids := _near(s, p, r, kind_filter)
	if ids.size() < 8:
		return Vector3.INF
	var c := Vector3.ZERO
	var pts: PackedVector3Array = s.p
	for i in ids:
		c += pts[i]
	return c / ids.size()


func _radius(nm: String) -> float:
	if nm.begins_with("Ear"):
		return 0.0
	if nm.contains("Foot") or nm.contains("Ankle"):
		return 0.07
	if nm.contains("Shin"):
		return 0.08
	if nm.contains("Thigh_02") or nm.contains("Tigh_02"):
		return 0.12
	if nm.begins_with("Tail"):
		return 0.1
	if nm.begins_with("Neck") or nm == "Head" or nm == "Head_end":
		return 0.16
	if nm.begins_with("Spine") or nm in ["Bone", "Bone.001", "Root"]:
		return 0.28
	return 0.0


func _slice_c(s: Dictionary, test: Callable) -> Vector3:
	var c := Vector3.ZERO
	var nn := 0
	var pts: PackedVector3Array = s.p
	var ks: PackedInt32Array = s.k
	for q in pts.size():
		if ks[q] == 0 and test.call(pts[q]):
			c += pts[q]
			nn += 1
	return c / nn if nn >= 6 else Vector3.INF


func _shift_c(s: Dictionary, start: Vector3, radii: Array) -> Vector3:
	var p := start
	for r in radii:
		for it in 4:
			var ids := _near(s, p, r)
			if ids.size() < 6:
				break
			var c := Vector3.ZERO
			var pts: PackedVector3Array = s.p
			for q in ids:
				c += pts[q]
			p = c / ids.size()
	return p


func _refit(P: Array, old_s: Dictionary, scan_s: Dictionary) -> Array:
	var n := P.size()
	var newP := P.duplicate()
	var fitted := {}
	var mid_z := 0.0
	for fb in FEET:
		mid_z += (P[bone[fb]] as Vector3).z * 0.25
	# --- legs: horizontal slices at each joint, in that leg's quadrant
	for side in [".L", ".R"]:
		for front in [true, false]:
			var chain: Array = (["F_Thigh_02", "F_Shin", "F_Ankle", "F_Foot", "F_Foot_end"] if front else ["B_Tigh_02", "B_Shin", "B_Ankle", "B_Foot", "B_Foot_end"])
			var hip: Vector3 = P[bone[("F_Thigh_02" if front else "B_Tigh_02") + side]]
			var sx := signf(hip.x)
			var last_d := Vector3.ZERO
			for k in range(chain.size() - 1, -1, -1):
				var nm: String = chain[k] + side
				if not bone.has(nm):
					continue
				var bi: int = bone[nm]
				var pj: Vector3 = P[bi]
				var y := maxf(pj.y, 0.02)
				var quad := func(q: Vector3) -> bool:
					return absf(q.y - y) < 0.035 and signf(q.x) == sx and absf(q.x) > 0.02 and ((q.z < mid_z) == front)
				var co := _slice_c(old_s, quad)
				var cs := _slice_c(scan_s, quad)
				var d := last_d
				# above the belly the slice catches the body: keep the shift from below
				if co != Vector3.INF and cs != Vector3.INF and y < 1.05:
					d = Vector3(cs.x - co.x, 0.0, cs.z - co.z)
				newP[bi] = pj + d
				last_d = d
				fitted[bi] = true
			# shoulder / hip top follows the upper joint
			var top: String = ("F_Thigh_01" if front else "B_Thigh_01") + side
			if bone.has(top):
				newP[bone[top]] = P[bone[top]] + last_d * 0.5
				fitted[bone[top]] = true
	# --- spine: vertical slices through the torso (above the belly)
	for nm in ["Body_Control", "Bone", "Bone.001", "Spine_01", "Spine_02", "Spine_03", "Spine_04", "Spine_03.001", "Root"]:
		if not bone.has(nm):
			continue
		var bi: int = bone[nm]
		var pj: Vector3 = P[bi]
		var slab := func(q: Vector3) -> bool:
			return absf(q.z - pj.z) < 0.05 and q.y > 1.15
		var co := _slice_c(old_s, slab)
		var cs := _slice_c(scan_s, slab)
		if co != Vector3.INF and cs != Vector3.INF:
			newP[bi] = Vector3(0.0, pj.y + (cs.y - co.y), pj.z)
			fitted[bi] = true
	# --- head: one rigid shift for head, nose and ears
	if bone.has("Head") and bone.has("Head_end"):
		var hc: Vector3 = ((P[bone["Head"]] as Vector3) + (P[bone["Head_end"]] as Vector3)) * 0.5
		var co := _shift_c(old_s, hc, [0.5, 0.35, 0.25])
		var cs := _shift_c(scan_s, hc, [0.5, 0.35, 0.25])
		var d := cs - co
		d.x = 0.0
		for nm in ["Head", "Head_end", "Ear_01.L", "Ear_02.L", "Ear_02.L_end", "Ear_01.R", "Ear_02.R", "Ear_02.R_end"]:
			if bone.has(nm):
				newP[bone[nm]] = (P[bone[nm]] as Vector3) + d
				fitted[bone[nm]] = true
		print("BAKE head shift ", d.snapped(Vector3.ONE * 0.01))
	# --- neck: centre of the neck section, blended toward the head shift
	for nm in ["Neck_01", "Neck_02"]:
		if not bone.has(nm):
			continue
		var bi: int = bone[nm]
		var co := _shift_c(old_s, P[bi], [0.45, 0.3])
		var cs := _shift_c(scan_s, P[bi], [0.45, 0.3])
		var d := cs - co
		d.x = 0.0
		newP[bi] = (P[bi] as Vector3) + d
		fitted[bi] = true
	# --- tail: shift of the tail root region
	if bone.has("Tail_01"):
		var tp: Vector3 = P[bone["Tail_01"]]
		var co := _shift_c(old_s, tp, [0.35, 0.22])
		var cs := _shift_c(scan_s, tp, [0.35, 0.22])
		var d := cs - co
		d.x = 0.0
		for nm in ["Tail_01", "Tail_02", "Tail_03", "Tail_04", "Tail_04_end"]:
			if bone.has(nm):
				newP[bone[nm]] = (P[bone[nm]] as Vector3) + d
				fitted[bone[nm]] = true
	# everything else follows its parent's shift
	for i in _order():
		if fitted.has(i):
			continue
		var pa := skel.get_bone_parent(i)
		if pa >= 0:
			newP[i] = P[i] + (newP[pa] - P[pa])
	for nm in ["Spine_03", "Neck_01", "Head", "Head_end", "F_Thigh_02.L", "F_Shin.L", "F_Foot_end.L", "B_Tigh_02.L", "B_Shin.L", "B_Foot_end.L", "Tail_01"]:
		if bone.has(nm):
			var bi: int = bone[nm]
			print("BAKE fit ", nm, " ", (P[bi] as Vector3).snapped(Vector3.ONE * 0.01), " -> ", (newP[bi] as Vector3).snapped(Vector3.ONE * 0.01))
	return newP


## Finds each leg's real fetlock and coronet on the scan by following the leg
## up from its hoof and reading its front-to-back depth, then moves the
## Ankle (fetlock), Foot (coronet) and Foot_end (toe) joints there.
## Returns per-leg data used for rigid hoof weights.
func _fit_lower_legs(P: Array, scan: Dictionary, dense: Dictionary) -> Array:
	var sp: PackedVector3Array = dense.p   # area samples: even density on thin legs
	var found := {}   # "F_.L" -> {path, cor, fet, ok}
	for side in [".L", ".R"]:
		for front in [true, false]:
			var pre: String = "F_" if front else "B_"
			var foot_n: String = pre + "Foot" + side
			if not bone.has(foot_n):
				continue
			var guess: Vector3 = P[bone[foot_n]]
			var c := Vector2(guess.x, guess.z)
			var acc := Vector2.ZERO
			var cnt := 0
			for q in sp:
				if q.y < 0.03 and Vector2(q.x, q.z).distance_to(c) < 0.22 and signf(q.x) == signf(guess.x):
					acc += Vector2(q.x, q.z)
					cnt += 1
			if cnt < 5:
				continue
			c = acc / cnt
			var path := []
			for k in 46:
				var y := 0.015 + k * 0.01
				var pts := []
				for q in sp:
					if absf(q.y - y) < 0.01 and Vector2(q.x, q.z).distance_to(c) < 0.09:
						pts.append(q)
				if pts.size() < 4:
					continue
				var cc := Vector2.ZERO
				var zs := PackedFloat32Array()
				for q in pts:
					cc += Vector2(q.x, q.z)
					zs.append(q.z)
				zs.sort()
				# robust depth: 5th..95th percentile, ignores stray samples
				var dpt := zs[int(zs.size() * 0.95) - 1] - zs[int(zs.size() * 0.05)]
				c = c.lerp(cc / pts.size(), 0.6)
				path.append([y, c, dpt])
			if path.size() < 20:
				continue
			var base_d := 0.0
			for e in path.slice(0, 3):
				base_d += e[2] / 3.0
			var cor := -1.0
			for e in path:
				if e[0] > 0.06 and e[2] < base_d * 0.8:
					cor = e[0]
					break
			var fet := -1.0
			var best := -1.0
			for e in path:
				if cor > 0.0 and e[0] > cor + 0.07 and e[0] < cor + 0.22 and e[2] > best:
					best = e[2]
					fet = e[0]
			var ok := cor > 0.06 and cor < 0.15 and fet > 0.15 and fet < 0.34
			found[pre + side] = {"path": path, "cor": cor, "fet": fet, "ok": ok}
			print("BAKE lower leg %s%s coronet=%.3f fetlock=%.3f ok=%s" % [pre, side, cor, fet, ok])
	# symmetric anatomy: each pair takes the heights of its cleanly measured side,
	# a missing leg mirrors its partner's path
	var defaults := {"F_": [0.095, 0.21], "B_": [0.1, 0.25]}
	var out := []
	for pre in ["F_", "B_"]:
		var hts: Array = defaults[pre]
		for side in [".L", ".R"]:
			if found.has(pre + side) and found[pre + side].ok:
				hts = [found[pre + side].cor, found[pre + side].fet]
				break
		for side in [".L", ".R"]:
			var other := ".R" if side == ".L" else ".L"
			var path: Array
			if found.has(pre + side):
				path = found[pre + side].path
			elif found.has(pre + other):
				path = []
				for e in found[pre + other].path:
					path.append([e[0], Vector2(-(e[1] as Vector2).x, (e[1] as Vector2).y), e[2]])
			else:
				continue
			var foot_n: String = pre + "Foot" + side
			var ankle_n: String = pre + "Ankle" + side
			var shin_n: String = pre + "Shin" + side
			var end_n: String = pre + "Foot" + side + "_end"
			if not bone.has(end_n):
				end_n = pre + "Foot_end" + side
			var at := func(y: float) -> Vector2:
				var r: Vector2 = path[0][1]
				for e in path:
					if e[0] <= y:
						r = e[1]
				return r
			var cor: float = hts[0]
			var fet: float = hts[1]
			var cf: Vector2 = at.call(cor)
			var fa: Vector2 = at.call(fet)
			P[bone[foot_n]] = Vector3(cf.x, cor, cf.y)
			P[bone[ankle_n]] = Vector3(fa.x, fet, fa.y)
			if bone.has(end_n):
				var base: Vector2 = path[0][1]
				var toe := Vector3(base.x, 0.01, base.y)
				for q in sp:
					if q.y < 0.03 and Vector2(q.x, q.z).distance_to(base) < 0.12 and q.z < toe.z:
						toe = Vector3(base.x, 0.01, q.z)
				P[bone[end_n]] = toe
			print("BAKE   set %s%s coronet=%.3f fetlock=%.3f" % [pre, side, cor, fet])
			out.append({"foot": bone[foot_n], "ankle": bone[ankle_n], "shin": bone[shin_n], "cor": cor, "fet": fet, "path": path})
	return out


## Hooves are rigid horn: every hoof vertex follows only its hoof bone; the
## pastern follows the pastern bone; short soft blends at coronet and fetlock.
func _rigid_hooves(scan: Dictionary, w: Dictionary, legs: Array) -> void:
	var sp: PackedVector3Array = scan.pos
	var n_set := 0
	var hoof := PackedFloat32Array()
	hoof.resize(sp.size())
	for i in sp.size():
		var q := sp[i]
		if q.y > 0.62:
			continue
		var best := -1
		var bd := 0.11
		for li in legs.size():
			var L: Dictionary = legs[li]
			if q.y > float(L.fet) + 0.09:
				continue
			var cxz: Vector2 = L.path[0][1]
			for e in L.path:
				if e[0] <= q.y:
					cxz = e[1]
			var d := Vector2(q.x, q.z).distance_to(cxz)
			if d < bd:
				bd = d
				best = li
		if best < 0:
			continue
		var L2: Dictionary = legs[best]
		var cor: float = L2.cor
		var fet: float = L2.fet
		var y := q.y
		var d2 := {}
		hoof[i] = 1.0 - smoothstep(cor - 0.008, cor + 0.004, y)
		if y <= cor - 0.005:
			d2[L2.foot] = 1.0
		elif y < cor + 0.025:
			var t := smoothstep(cor - 0.005, cor + 0.025, y)
			d2[L2.foot] = 1.0 - t
			d2[L2.ankle] = t
		elif y < fet - 0.03:
			d2[L2.ankle] = 1.0
		elif y < fet + 0.03:
			var t2 := smoothstep(fet - 0.03, fet + 0.03, y)
			d2[L2.ankle] = 1.0 - t2
			d2[L2.shin] = t2
		else:
			# just above the fetlock: fold into the cannon, keep a little of the old
			var old: Dictionary = w.w[i]
			var k := smoothstep(fet + 0.03, fet + 0.09, y)
			d2[L2.shin] = 1.0 - k
			for b in old.keys():
				d2[b] = d2.get(b, 0.0) + float(old[b]) * k
		w.w[i] = d2
		n_set += 1
	w.hoof = hoof
	print("BAKE rigid hooves: ", n_set, " lower-leg verts")


## Debug: joint heights of each leg vs the scan's leg width profile.
func _leg_report(P: Array, scan: Dictionary) -> void:
	for side in [".L"]:
		for front in [true, false]:
			var ch: Array = (["F_Shin", "F_Ankle", "F_Foot", "F_Foot_end"] if front else ["B_Shin", "B_Ankle", "B_Foot", "B_Foot_end"])
			var line := "BAKE leg %s%s joints:" % ["F" if front else "B", side]
			for nm in ch:
				if bone.has(nm + side):
					line += " %s=%.3f" % [nm, (P[bone[nm + side]] as Vector3).y]
			print(line)
			var foot: Vector3 = P[bone[ch[2] + side]]
			var prof := "BAKE   width:"
			for k in 16:
				var y := 0.02 + k * 0.03
				var xs := []
				for q in (scan.pos as PackedVector3Array):
					if absf(q.y - y) < 0.012 and Vector2(q.x - foot.x, q.z - foot.z).length() < 0.16:
						xs.append(q.z)
				var w := 0.0
				if xs.size() > 3:
					w = (xs.max() - xs.min())
				prof += " %.2f:%.3f" % [y, w]
			print(prof)


## For each scan vertex: bone weights from the nearest old vertices (posed on the
## refitted skeleton), and a kind mask (mane/tail hair, eye).
func _transfer(scan: Dictionary, old: Dictionary, kinds: PackedInt32Array) -> Dictionary:
	var op: PackedVector3Array = old.pos
	var grid := _grid(op, 0.08)
	var src := {"p": op, "k": kinds, "grid": grid}
	var sp: PackedVector3Array = scan.pos
	var weights := []
	var kind := PackedFloat32Array()
	kind.resize(sp.size() * 2)
	var img: Image = scan.tex.get_image() if scan.tex else null
	if img and img.is_compressed():
		img.decompress()
	var uvs: PackedVector2Array = scan.uv
	for i in sp.size():
		var p := sp[i]
		var r := 0.06
		var ids := _near(src, p, r)
		while ids.size() < 4 and r < 1.0:
			r *= 1.6
			ids = _near(src, p, r)
		# 6 nearest
		var best := []
		for j in ids:
			best.append([op[j].distance_squared_to(p), j])
		best.sort_custom(func(a, b): return a[0] < b[0])
		var acc := {}
		var hair := 0.0
		var eye := 0.0
		var tot := 0.0
		for e in best.slice(0, 6):
			var wd := 1.0 / (sqrt(e[0]) + 0.01)
			wd = wd * wd
			var d: Dictionary = old.vb[e[1]]
			for b in d.keys():
				acc[b] = acc.get(b, 0.0) + d[b] * wd
			tot += wd
			var kk: int = kinds[e[1]]
			if kk == 1:
				hair += wd
			elif kk == 2:
				eye += wd
		# keep the strongest 4
		var arr := []
		for b in acc.keys():
			arr.append([acc[b], b])
		arr.sort_custom(func(a, b): return a[0] > b[0])
		arr = arr.slice(0, 4)
		var s := 0.0
		for e in arr:
			s += e[0]
		var out := {}
		for e in arr:
			out[e[1]] = e[0] / s
		weights.append(out)
		# hair: near the old mane/tail AND dark in the scan's albedo
		var dark := 1.0
		if img:
			var c := img.get_pixelv(Vector2i(clampi(int(uvs[i].x * img.get_width()), 0, img.get_width() - 1), clampi(int(uvs[i].y * img.get_height()), 0, img.get_height() - 1)))
			dark = 1.0 - smoothstep(0.08, 0.2, c.get_luminance())
		kind[i * 2] = clampf(hair / tot * 1.6, 0.0, 1.0) * dark
		kind[i * 2 + 1] = clampf(eye / tot * 2.0, 0.0, 1.0)
	return {"w": weights, "kind": kind}


## Re-weights every vertex by its distance to the bone segments (heat-like
## falloff), choosing only among bones the transfer found plausible plus their
## parents and children. Keeps legs moving as a whole with their skin.
func _geometric_weights(scan: Dictionary, w: Dictionary, P: Array) -> void:
	var deform := {}
	for d in w.w:
		for b in (d as Dictionary).keys():
			deform[b] = true
	var child_of := {}
	for b in deform.keys():
		for c in skel.get_bone_children(b):
			if deform.has(c) or names[c].ends_with("_end"):
				child_of[b] = c
				break
	var sp: PackedVector3Array = scan.pos
	for i in sp.size():
		var q := sp[i]
		var d: Dictionary = w.w[i]
		var cand := {}
		for b in d.keys():
			cand[b] = true
			var pa := skel.get_bone_parent(b)
			if deform.has(pa):
				cand[pa] = true
			for c in skel.get_bone_children(b):
				if deform.has(c):
					cand[c] = true
		var arr := []
		for b in cand.keys():
			var a: Vector3 = P[b]
			var e: Vector3 = P[child_of[b]] if child_of.has(b) else a
			var ab := e - a
			var t := clampf((q - a).dot(ab) / maxf(ab.length_squared(), 1e-6), 0.0, 1.0)
			var dist := q.distance_to(a + ab * t)
			# keep a little of the transferred weight as a prior
			var wt: float = 1.0 / pow(dist + 0.03, 4.0) * (0.35 + float(d.get(b, 0.0)))
			arr.append([wt, b])
		arr.sort_custom(func(x, y): return x[0] > y[0])
		arr = arr.slice(0, 4)
		var tot := 0.0
		for e2 in arr:
			tot += e2[0]
		var out := {}
		for e2 in arr:
			out[e2[1]] = e2[0] / tot
		w.w[i] = out


## Averages weights with mesh neighbours (keeps folds soft).
func _smooth_weights(scan: Dictionary, w: Dictionary, iters: int) -> void:
	var idx: PackedInt32Array = scan.idx
	var n: int = (scan.pos as PackedVector3Array).size()
	var nb := []
	nb.resize(n)
	for i in n:
		nb[i] = {}
	for t in idx.size() / 3:
		var a := idx[t * 3]
		var b := idx[t * 3 + 1]
		var c := idx[t * 3 + 2]
		nb[a][b] = true; nb[a][c] = true
		nb[b][a] = true; nb[b][c] = true
		nb[c][a] = true; nb[c][b] = true
	for it in iters:
		var nw := []
		nw.resize(n)
		for i in n:
			var acc := {}
			var own: Dictionary = w.w[i]
			for b in own.keys():
				acc[b] = own[b] * 2.0
			var cnt := 2.0
			for j in (nb[i] as Dictionary).keys():
				var dj: Dictionary = w.w[j]
				for b in dj.keys():
					acc[b] = acc.get(b, 0.0) + dj[b]
				cnt += 1.0
			var arr := []
			for b in acc.keys():
				arr.append([acc[b] / cnt, b])
			arr.sort_custom(func(x, y): return x[0] > y[0])
			arr = arr.slice(0, 4)
			var tot := 0.0
			for e in arr:
				tot += e[0]
			var out := {}
			for e in arr:
				out[e[1]] = e[0] / tot
			nw[i] = out
		w.w = nw


## Vertices split along UV seams share one position: give them identical
## weights so the skin never cracks open along a seam.
func _weld_weights(scan: Dictionary, w: Dictionary) -> void:
	var sp: PackedVector3Array = scan.pos
	var groups := {}
	for i in sp.size():
		var key := Vector3i((sp[i] * 2000.0).round())
		if not groups.has(key):
			groups[key] = []
		groups[key].append(i)
	var welded := 0
	for key in groups.keys():
		var g: Array = groups[key]
		if g.size() < 2:
			continue
		var acc := {}
		for i in g:
			var d: Dictionary = w.w[i]
			for b in d.keys():
				acc[b] = acc.get(b, 0.0) + d[b]
		var arr := []
		for b in acc.keys():
			arr.append([acc[b], b])
		arr.sort_custom(func(x, y): return x[0] > y[0])
		arr = arr.slice(0, 4)
		var tot := 0.0
		for e in arr:
			tot += e[0]
		var out := {}
		for e in arr:
			out[e[1]] = e[0] / tot
		for i in g:
			w.w[i] = out
		welded += g.size()
	print("BAKE welded seam verts ", welded)


## Anatomy rules on top of the transfer: the long tail hangs from the tail
## bones (not the thighs), mane = dark hair along the crest, eyes = small dark
## spots beside the head.
func _fix_hair(scan: Dictionary, w: Dictionary, P: Array) -> void:
	var sp: PackedVector3Array = scan.pos
	var uvs: PackedVector2Array = scan.uv
	var img: Image = scan.tex.get_image() if scan.tex else null
	if img and img.is_compressed():
		img.decompress()
	var kind: PackedFloat32Array = w.kind
	var t1: Vector3 = P[bone["Tail_01"]]
	var tails := ["Tail_01", "Tail_02", "Tail_03", "Tail_04"]
	var head: Vector3 = P[bone["Head"]]
	var nose: Vector3 = P[bone["Head_end"]]
	var neck: Vector3 = P[bone["Neck_01"]]
	var croup_z := t1.z - 0.06
	# buttock: furthest-back body point at mid height
	var back_z := -INF
	for q in sp:
		if q.y > 1.0 and q.y < 1.5 and absf(q.x) < 0.1:
			back_z = maxf(back_z, q.z)
	var lowest_tail := INF
	var tail_ids := []
	var n_tail := 0
	var n_mane := 0
	for i in sp.size():
		var q := sp[i]
		var luma := 0.5
		var sat := 0.5
		if img:
			var px := img.get_pixelv(Vector2i(clampi(int(uvs[i].x * img.get_width()), 0, img.get_width() - 1), clampi(int(uvs[i].y * img.get_height()), 0, img.get_height() - 1)))
			luma = px.get_luminance()
			sat = px.s
		# the scan's mane and tail are grey-black; the coat is a saturated bay
		var dark := (1.0 - smoothstep(0.22, 0.38, sat)) * (1.0 - smoothstep(0.3, 0.45, luma))
		# tail: behind the buttocks, near the midline, below the croup
		var is_tail := dark > 0.5 and q.z > back_z - 0.06 and absf(q.x) < 0.12 and q.y < t1.y + 0.1 and q.y > 0.3 and q.z > croup_z
		if is_tail:
			tail_ids.append(i)
			lowest_tail = minf(lowest_tail, q.y)
			kind[i * 2] = maxf(dark, 0.9)
			n_tail += 1
			continue
		# mane: dark, high on the neck, above the line from withers to poll
		var along := clampf((q.z - neck.z) / (head.z - neck.z), -0.6, 1.1)
		var crest_y := lerpf(neck.y, head.y, along) - 0.08
		var on_neck := q.z < neck.z + 0.45 and q.z > head.z + 0.05 and q.y > crest_y and absf(q.x) < 0.25
		if on_neck and dark > 0.3:
			kind[i * 2] = dark
			n_mane += 1
		else:
			kind[i * 2] = 0.0
		# eye: tight dark spots on the side of the head only
		var dh := (q - head)
		var hn := (nose - head)
		var th := dh.dot(hn) / hn.length_squared()
		kind[i * 2 + 1] = 1.0 if (th > 0.08 and th < 0.32 and absf(q.x) > 0.07 and luma < 0.12 and sat < 0.35 and q.y > nose.y + (head.y - nose.y) * 0.45) else 0.0
	# tail weights: top -> bottom along the hanging tail
	for i in tail_ids:
		var q := sp[i]
		var f := clampf((t1.y - q.y) / maxf(t1.y - lowest_tail, 0.1), 0.0, 1.0) * 3.0
		var a := mini(int(f), 2)
		var frac := f - a
		var d := {}
		# the dock carries the hair; lower down the hair hangs from the pelvis
		# more than it follows the (horizontal) tail bones
		var follow := lerpf(1.0, 0.45, clampf(f / 3.0, 0.0, 1.0))
		d[bone[tails[a]]] = (1.0 - frac) * follow
		d[bone[tails[a + 1]]] = frac * follow
		d[bone["Root"]] = d.get(bone["Root"], 0.0) + (1.0 - follow)
		# the very top blends into the croup so it stays attached
		if f < 0.4:
			var bl := 1.0 - f / 0.4
			d = {bone["Tail_01"]: 1.0 - bl * 0.6, bone["Root"]: bl * 0.6}
		w.w[i] = d
	w.kind = kind
	print("BAKE hair tail=", n_tail, " mane=", n_mane)


## Inverse linear-blend skinning into the new rest pose; builds mesh + skin.
func _build_mesh(scan: Dictionary, w: Dictionary, N2: Array, G2: Array) -> Dictionary:
	var inv_m := to_m.affine_inverse()
	var sp: PackedVector3Array = scan.pos
	var sn: PackedVector3Array = scan.nrm
	var st = scan.tan
	var used := {}
	for d in w.w:
		for b in (d as Dictionary).keys():
			used[b] = true
	var bind_of := {}
	var skin := Skin.new()
	for b in used.keys():
		bind_of[b] = skin.get_bind_count()
		skin.add_bind(b, (G2[b] as Transform3D).affine_inverse())
		skin.set_bind_name(skin.get_bind_count() - 1, skel.get_bone_name(b))
	var verts := PackedVector3Array()
	var nrms := PackedVector3Array()
	var tans := PackedFloat32Array()
	var bones_a := PackedInt32Array()
	var weights_a := PackedFloat32Array()
	var cols := PackedColorArray()
	var kind: PackedFloat32Array = w.kind
	for i in sp.size():
		var d: Dictionary = w.w[i]
		# blended skinning matrix (rest -> neutral), in skeleton space
		var M := Transform3D(Basis(Vector3.ZERO, Vector3.ZERO, Vector3.ZERO), Vector3.ZERO)
		for b in d.keys():
			var T: Transform3D = N2[b] * (G2[b] as Transform3D).affine_inverse()
			var wt: float = d[b]
			M.basis.x += T.basis.x * wt
			M.basis.y += T.basis.y * wt
			M.basis.z += T.basis.z * wt
			M.origin += T.origin * wt
		var Mi := M.affine_inverse()
		var p_skel := inv_m * sp[i]
		verts.append(Mi * p_skel)
		var nb := Mi.basis
		nrms.append((nb * (inv_m.basis * sn[i])).normalized())
		if st:
			var tv := Vector3(st[i * 4], st[i * 4 + 1], st[i * 4 + 2])
			tv = (nb * (inv_m.basis * tv)).normalized()
			tans.append_array([tv.x, tv.y, tv.z, st[i * 4 + 3]])
		var ks := d.keys()
		for j in 4:
			if j < ks.size():
				bones_a.append(bind_of[ks[j]])
				weights_a.append(d[ks[j]])
			else:
				bones_a.append(0)
				weights_a.append(0.0)
		cols.append(Color(kind[i * 2], kind[i * 2 + 1], (w.hoof as PackedFloat32Array)[i] if w.has("hoof") else 0.0, 1.0))
	var arr := []
	arr.resize(Mesh.ARRAY_MAX)
	arr[Mesh.ARRAY_VERTEX] = verts
	arr[Mesh.ARRAY_NORMAL] = nrms
	if st:
		arr[Mesh.ARRAY_TANGENT] = tans
	arr[Mesh.ARRAY_TEX_UV] = scan.uv
	arr[Mesh.ARRAY_COLOR] = cols
	arr[Mesh.ARRAY_BONES] = bones_a
	arr[Mesh.ARRAY_WEIGHTS] = weights_a
	arr[Mesh.ARRAY_INDEX] = scan.idx
	var mesh := ArrayMesh.new()
	mesh.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, arr)
	var mat := StandardMaterial3D.new()
	mat.resource_name = "Skin"
	mat.albedo_texture = scan.tex
	mat.normal_enabled = true
	mat.normal_texture = load("res://assets/models/horse/horse_scan_normal.png")
	mesh.surface_set_material(0, mat)
	return {"mesh": mesh, "skin": skin}


## Prismara's crystal armor (modelled in Blender on the same scan): placed like
## the scan, then each plate / crystal / gem rides rigidly on the weights of
## the scan vertex nearest its centre, so it never shears or sinks in.
func _bake_armor(scan: Dictionary, w: Dictionary, N2: Array, G2: Array) -> void:
	if not ResourceLoader.exists(PARTS):
		return
	var root: Node = (load(PARTS) as PackedScene).instantiate()
	var mi: MeshInstance3D = null
	for m in root.find_children("*", "MeshInstance3D", true, false):
		if String(m.name).begins_with("Armor"):
			mi = m
	if mi == null:
		print("BAKE armor: no Armor mesh")
		return
	var arr := (mi.mesh as ArrayMesh).surface_get_arrays(0)
	var pos: PackedVector3Array = arr[Mesh.ARRAY_VERTEX]
	var nrm: PackedVector3Array = arr[Mesh.ARRAY_NORMAL]
	var uv2: PackedVector2Array = arr[Mesh.ARRAY_TEX_UV2]
	var sc := place.x
	for i in pos.size():
		var p := pos[i]
		pos[i] = Vector3(p.x * sc, p.y * sc, (p.z - place.y) * sc + place.z)
	# group vertices by piece (UV2 = random id, kind) -> centroid
	var groups := {}
	for i in pos.size():
		var key := Vector2i(int(uv2[i].x * 1e6), int(uv2[i].y))
		if not groups.has(key):
			groups[key] = PackedInt32Array()
		var g: PackedInt32Array = groups[key]
		g.append(i)
		groups[key] = g
	var sp: PackedVector3Array = scan.pos
	var kinds: PackedFloat32Array = w.kind
	var body_s := {"p": PackedVector3Array(), "k": PackedInt32Array(), "idx": PackedInt32Array()}
	for i in sp.size():
		if kinds[i * 2] < 0.3:          # skin only, not mane/tail hair
			(body_s.p as PackedVector3Array).append(sp[i])
			(body_s.k as PackedInt32Array).append(0)
			(body_s.idx as PackedInt32Array).append(i)
	body_s["grid"] = _grid(body_s.p, 0.1)
	var vert_w := []
	vert_w.resize(pos.size())
	for key in groups.keys():
		var ids: PackedInt32Array = groups[key]
		var c := Vector3.ZERO
		for i in ids:
			c += pos[i]
		c /= ids.size()
		var best := -1
		var r := 0.06
		while best < 0 and r < 1.0:
			var near := _near(body_s, c, r)
			var bd := 1e9
			for j in near:
				var d: float = (body_s.p as PackedVector3Array)[j].distance_squared_to(c)
				if d < bd:
					bd = d
					best = (body_s.idx as PackedInt32Array)[j]
			r *= 2.0
		var d: Dictionary = w.w[best] if best >= 0 else {bone["Spine_02"]: 1.0}
		for i in ids:
			vert_w[i] = d
	var fake := {"pos": pos, "nrm": nrm, "uv": arr[Mesh.ARRAY_TEX_UV], "tan": null, "idx": arr[Mesh.ARRAY_INDEX], "tex": null}
	var kind := PackedFloat32Array()
	kind.resize(pos.size() * 2)
	var built := _build_mesh(fake, {"w": vert_w, "kind": kind}, N2, G2)
	var am: ArrayMesh = built.mesh
	# keep UV2 (piece id / kind) for the crystal shader
	var a2 := am.surface_get_arrays(0)
	a2[Mesh.ARRAY_TEX_UV2] = uv2
	a2[Mesh.ARRAY_COLOR] = null
	var out := ArrayMesh.new()
	out.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, a2)
	var e1 := ResourceSaver.save(out, ARMOR_OUT)
	var e2 := ResourceSaver.save(built.skin, ARMOR_SKIN_OUT)
	print("BAKE armor pieces=", groups.size(), " verts=", pos.size(), " save=", e1, ",", e2)
