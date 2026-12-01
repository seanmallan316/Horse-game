class_name MeshFactory
## Procedural meshes for the meadow: boulders, shrubs, trees and tack.


static func _icosphere(subdiv: int) -> Array:
	var t := (1.0 + sqrt(5.0)) / 2.0
	var verts: Array[Vector3] = [
		Vector3(-1, t, 0), Vector3(1, t, 0), Vector3(-1, -t, 0), Vector3(1, -t, 0),
		Vector3(0, -1, t), Vector3(0, 1, t), Vector3(0, -1, -t), Vector3(0, 1, -t),
		Vector3(t, 0, -1), Vector3(t, 0, 1), Vector3(-t, 0, -1), Vector3(-t, 0, 1)]
	for i in verts.size():
		verts[i] = verts[i].normalized()
	var faces: Array = [
		[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11],
		[1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8],
		[3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9],
		[4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]]
	for s in subdiv:
		var cache := {}
		var nf: Array = []
		for f in faces:
			var m: Array[int] = []
			for e in 3:
				var a: int = f[e]
				var b: int = f[(e + 1) % 3]
				var key := Vector2i(mini(a, b), maxi(a, b))
				if not cache.has(key):
					verts.append(((verts[a] + verts[b]) * 0.5).normalized())
					cache[key] = verts.size() - 1
				m.append(cache[key])
			nf.append([f[0], m[0], m[2]])
			nf.append([f[1], m[1], m[0]])
			nf.append([f[2], m[2], m[1]])
			nf.append([m[0], m[1], m[2]])
		faces = nf
	return [verts, faces]


static func _blob(st: SurfaceTool, center: Vector3, scale: Vector3, subdiv: int, noise: FastNoiseLite,
		amp: float, color_fn: Callable, flat_bottom := -INF) -> void:
	var ico := _icosphere(subdiv)
	var verts: Array[Vector3] = ico[0]
	var pos: Array[Vector3] = []
	for v in verts:
		var n := noise.get_noise_3dv(v * 1.7 + center) * amp + noise.get_noise_3dv(v * 4.3 + center) * amp * 0.35
		var p := v * (1.0 + n)
		p = p * scale
		if p.y < flat_bottom:
			p.y = flat_bottom + (p.y - flat_bottom) * 0.15
		pos.append(p + center)
	for f in ico[1]:
		var a := pos[f[0]]
		var b := pos[f[1]]
		var c := pos[f[2]]
		for idx in [f[0], f[2], f[1]]:
			var p := pos[idx]
			st.set_color(color_fn.call(p, verts[idx]))
			st.set_normal((p - center).normalized())
			st.add_vertex(p)


static func rock(variant: int) -> ArrayMesh:
	var noise := FastNoiseLite.new()
	noise.seed = 100 + variant
	noise.frequency = 0.9
	noise.fractal_octaves = 3
	var st := SurfaceTool.new()
	st.begin(Mesh.PRIMITIVE_TRIANGLES)
	var rng := RandomNumberGenerator.new()
	rng.seed = variant * 31 + 5
	var sc := Vector3(rng.randf_range(1.0, 1.5), rng.randf_range(0.55, 0.9), rng.randf_range(0.8, 1.2))
	var tone := rng.randf_range(0.85, 1.1)
	var col_fn := func(p: Vector3, v: Vector3) -> Color:
		var c := Color(0.30, 0.29, 0.27) * tone
		return Color(c.r, c.g, c.b, 1.0)
	_blob(st, Vector3.ZERO, sc, 3, noise, 0.32, col_fn, -0.25)
	st.generate_normals()
	return st.commit()


static func shrub(variant: int) -> ArrayMesh:
	var noise := FastNoiseLite.new()
	noise.seed = 300 + variant
	noise.frequency = 1.4
	var rng := RandomNumberGenerator.new()
	rng.seed = variant * 17 + 3
	var st := SurfaceTool.new()
	st.begin(Mesh.PRIMITIVE_TRIANGLES)
	var base_col := Color(0.055, 0.10, 0.025).lerp(Color(0.10, 0.13, 0.035), rng.randf())
	var blobs := rng.randi_range(5, 9)
	for i in blobs:
		var a := rng.randf() * TAU
		var r := rng.randf_range(0.0, 0.7)
		var c := Vector3(cos(a) * r, rng.randf_range(0.35, 0.95), sin(a) * r)
		var s := rng.randf_range(0.35, 0.6)
		var col_fn := func(p: Vector3, v: Vector3) -> Color:
			var shade := clampf(0.55 + p.y * 0.45 + v.y * 0.2, 0.3, 1.25)
			return Color(base_col.r * shade, base_col.g * shade, base_col.b * shade, clampf(p.y, 0.0, 1.0))
		_blob(st, c, Vector3(s * 1.2, s, s * 1.2), 1, noise, 0.35, col_fn)
	return st.commit()


static func tree(variant: int) -> Array:
	## returns [trunk_mesh, crown_mesh]
	var rng := RandomNumberGenerator.new()
	rng.seed = variant * 13 + 11
	var height := rng.randf_range(4.5, 7.5)
	var trunk := SurfaceTool.new()
	trunk.begin(Mesh.PRIMITIVE_TRIANGLES)
	var sides := 7
	var segs := 4
	var bend := Vector3(rng.randf_range(-0.4, 0.4), 0, rng.randf_range(-0.4, 0.4))
	for s in segs:
		var t0 := float(s) / segs
		var t1 := float(s + 1) / segs
		var r0 := lerpf(0.22, 0.08, t0)
		var r1 := lerpf(0.22, 0.08, t1)
		var c0 := Vector3(0, t0 * height * 0.7, 0) + bend * t0 * t0
		var c1 := Vector3(0, t1 * height * 0.7, 0) + bend * t1 * t1
		for i in sides:
			var a0 := TAU * i / sides
			var a1 := TAU * (i + 1) / sides
			var d0 := Vector3(cos(a0), 0, sin(a0))
			var d1 := Vector3(cos(a1), 0, sin(a1))
			var quad := [[c0 + d0 * r0, d0], [c1 + d0 * r1, d0], [c0 + d1 * r0, d1],
				[c1 + d0 * r1, d0], [c1 + d1 * r1, d1], [c0 + d1 * r0, d1]]
			for q in quad:
				trunk.set_color(Color(0.12, 0.085, 0.06, 0.0))
				trunk.set_normal(q[1])
				trunk.add_vertex(q[0])
	var crown := SurfaceTool.new()
	crown.begin(Mesh.PRIMITIVE_TRIANGLES)
	var noise := FastNoiseLite.new()
	noise.seed = 500 + variant
	noise.frequency = 1.2
	var base_col := Color(0.045, 0.085, 0.022).lerp(Color(0.07, 0.11, 0.03), rng.randf())
	var blobs := rng.randi_range(6, 10)
	var top := Vector3(0, height * 0.72, 0) + bend
	for i in blobs:
		var a := rng.randf() * TAU
		var r := rng.randf_range(0.2, 1.6)
		var c := top + Vector3(cos(a) * r, rng.randf_range(-0.6, 1.4), sin(a) * r)
		var s := rng.randf_range(0.9, 1.5)
		var col_fn := func(p: Vector3, v: Vector3) -> Color:
			var shade := clampf(0.6 + (p.y - top.y) * 0.18 + v.y * 0.25, 0.3, 1.3)
			return Color(base_col.r * shade, base_col.g * shade, base_col.b * shade, 0.5)
		_blob(crown, c, Vector3(s * 1.15, s * 0.85, s * 1.15), 1, noise, 0.32, col_fn)
	return [trunk.commit(), crown.commit(), height]


## Western saddle with blanket, in horse-local metres (x lateral, y up, z back).
static func saddle() -> ArrayMesh:
	var st := SurfaceTool.new()
	st.begin(Mesh.PRIMITIVE_TRIANGLES)
	var noise := FastNoiseLite.new()
	noise.frequency = 0.01
	var leather := func(p: Vector3, v: Vector3) -> Color: return Color(0.16, 0.075, 0.03, 1.0)
	var blanket := func(p: Vector3, v: Vector3) -> Color:
		var stripe := 1.0 if fmod(absf(p.z) * 9.0, 2.0) < 1.0 else 0.75
		return Color(0.32 * stripe, 0.07 * stripe, 0.05 * stripe, 1.0)
	# blanket draped over the back
	_blob(st, Vector3(0, -0.02, 0.0), Vector3(0.36, 0.1, 0.42), 2, noise, 0.0, blanket)
	# seat
	_blob(st, Vector3(0, 0.07, 0.03), Vector3(0.2, 0.06, 0.3), 2, noise, 0.0, leather)
	# cantle (back) and pommel/horn (front)
	_blob(st, Vector3(0, 0.13, 0.25), Vector3(0.17, 0.08, 0.05), 1, noise, 0.0, leather)
	_blob(st, Vector3(0, 0.15, -0.22), Vector3(0.09, 0.09, 0.06), 1, noise, 0.0, leather)
	_blob(st, Vector3(0, 0.26, -0.24), Vector3(0.04, 0.05, 0.04), 1, noise, 0.0, leather)
	# fenders hanging each side
	for sx in [-1.0, 1.0]:
		_blob(st, Vector3(0.27 * sx, -0.18, -0.02), Vector3(0.03, 0.22, 0.12), 1, noise, 0.0, leather)
	st.generate_normals()
	return st.commit()


## Conifer: tall trunk with stacked, jagged cones. Returns [trunk, crown, height].
static func pine(variant: int) -> Array:
	var rng := RandomNumberGenerator.new()
	rng.seed = variant * 23 + 7
	var height := rng.randf_range(9.0, 16.0)
	var trunk := SurfaceTool.new()
	trunk.begin(Mesh.PRIMITIVE_TRIANGLES)
	var sides := 6
	for i in sides:
		var a0 := TAU * i / sides
		var a1 := TAU * (i + 1) / sides
		var d0 := Vector3(cos(a0), 0, sin(a0))
		var d1 := Vector3(cos(a1), 0, sin(a1))
		var top := Vector3(0, height * 0.9, 0)
		for q in [[d0 * 0.28, d0], [top + d0 * 0.04, d0], [d1 * 0.28, d1], [top + d0 * 0.04, d0], [top + d1 * 0.04, d1], [d1 * 0.28, d1]]:
			trunk.set_color(Color(0.10, 0.07, 0.05, 0.0))
			trunk.set_normal(q[1])
			trunk.add_vertex(q[0])
	var crown := SurfaceTool.new()
	crown.begin(Mesh.PRIMITIVE_TRIANGLES)
	var col := Color(0.025, 0.06, 0.03).lerp(Color(0.04, 0.08, 0.035), rng.randf())
	var tiers := rng.randi_range(6, 9)
	var csides := 9
	for t in tiers:
		var f := float(t) / tiers
		var y0 := lerpf(height * 0.2, height * 0.88, f)
		var r := lerpf(2.6, 0.5, f) * rng.randf_range(0.85, 1.1)
		var h := lerpf(3.2, 1.6, f)
		var apex := Vector3(0, y0 + h, 0)
		for i in csides:
			var a0 := TAU * i / csides + t * 0.4
			var a1 := TAU * (i + 1) / csides + t * 0.4
			var j0 := rng.randf_range(0.8, 1.15)
			var j1 := rng.randf_range(0.8, 1.15)
			var p0 := Vector3(cos(a0) * r * j0, y0 - rng.randf_range(0.0, 0.5), sin(a0) * r * j0)
			var p1 := Vector3(cos(a1) * r * j1, y0 - rng.randf_range(0.0, 0.5), sin(a1) * r * j1)
			var n := (p1 - apex).cross(p0 - apex).normalized()
			if n.y < 0: n = -n
			for p in [apex, p1, p0]:
				var shade := clampf(0.55 + (p.y / height) * 0.5, 0.4, 1.2) * (1.15 if p == apex else 1.0)
				crown.set_color(Color(col.r * shade, col.g * shade, col.b * shade, clampf(p.y / height, 0.0, 1.0) * 0.5))
				crown.set_normal(n.lerp(Vector3.UP, 0.35).normalized())
				crown.add_vertex(p)
	return [trunk.commit(), crown.commit(), height]


## Weathered standing stone / ruin block. size = Vector3 extents.
static func stone_block(size: Vector3, seed_v: int, tint := Color(0.33, 0.32, 0.30)) -> ArrayMesh:
	var noise := FastNoiseLite.new()
	noise.seed = seed_v
	noise.frequency = 0.8
	var st := SurfaceTool.new()
	st.begin(Mesh.PRIMITIVE_TRIANGLES)
	var bm := BoxMesh.new()
	bm.size = size
	bm.subdivide_width = 4
	bm.subdivide_height = 6
	bm.subdivide_depth = 4
	var arr := bm.get_mesh_arrays()
	var verts: PackedVector3Array = arr[Mesh.ARRAY_VERTEX]
	var idx: PackedInt32Array = arr[Mesh.ARRAY_INDEX]
	for i in idx.size():
		var v: Vector3 = verts[idx[i]]
		var d := noise.get_noise_3dv(v * 2.0) * 0.06 * size.length()
		var p := v + v.normalized() * d
		st.set_color(tint)
		st.add_vertex(p)
	st.generate_normals()
	return st.commit()
