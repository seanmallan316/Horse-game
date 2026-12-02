class_name CrystalKit
## Geometry for Prismara, the Crystal Featherwing: faceted shards, jointed
## wings of crystal feathers, and shard clusters for hooves and knees.

const SHARD_SHADER := preload("res://shaders/crystal_shard.gdshader")
const ARMOR_SHADER := preload("res://shaders/crystal_armor.gdshader")
const PARTS := "res://assets/models/horse/prismara_parts.glb"

static var _shard: ArrayMesh
static var _mats := {}
static var _parts := {}


## Meshes modelled in Blender (tools/blender/build_prismara.py), by name.
static func part(name: String) -> Mesh:
	if _parts.is_empty() and ResourceLoader.exists(PARTS):
		var root: Node = (load(PARTS) as PackedScene).instantiate()
		for m in root.find_children("*", "MeshInstance3D", true, false):
			_parts[String(m.name)] = (m as MeshInstance3D).mesh
		root.free()
	return _parts.get(name)


static func armor_material(kind: String) -> ShaderMaterial:
	var key := "armor_" + kind
	if _mats.has(key):
		return _mats[key]
	var m := ShaderMaterial.new()
	m.shader = ARMOR_SHADER
	if kind == "wing":
		m.set_shader_parameter("glow", 1.15)
	_mats[key] = m
	return m


## A hexagonal crystal: prism body with a faceted point. Base at y=0, height 1,
## radius 0.5 (scale per use).
static func shard_mesh() -> ArrayMesh:
	if _shard:
		return _shard
	var st := SurfaceTool.new()
	st.begin(Mesh.PRIMITIVE_TRIANGLES)
	var n := 6
	var body := 0.72
	var ring0 := []
	var ring1 := []
	for i in n:
		var a := TAU * i / n
		var r := 0.5 * (0.86 + 0.14 * sin(i * 2.3))   # slightly irregular facets
		ring0.append(Vector3(cos(a) * r * 0.8, 0.0, sin(a) * r * 0.8))
		ring1.append(Vector3(cos(a) * r, body, sin(a) * r))
	var tip := Vector3(0.04, 1.0, -0.03)
	var tri := func(a: Vector3, b: Vector3, c: Vector3) -> void:
		var nn := (b - a).cross(c - a).normalized()
		for v in [a, b, c]:
			st.set_normal(nn)
			st.set_uv(Vector2(v.x + 0.5, v.y))
			st.add_vertex(v)
	for i in n:
		var j := (i + 1) % n
		tri.call(ring0[i], ring1[i], ring1[j])
		tri.call(ring0[i], ring1[j], ring0[j])
		tri.call(ring1[i], tip, ring1[j])
	_shard = st.commit()
	return _shard


static func material(kind: String) -> ShaderMaterial:
	if _mats.has(kind):
		return _mats[kind]
	var m := ShaderMaterial.new()
	m.shader = SHARD_SHADER
	match kind:
		"wing":
			m.set_shader_parameter("opacity", 0.7)
			m.set_shader_parameter("glow", 0.5)
			m.set_shader_parameter("teal", Color(0.22, 0.78, 0.84))
			m.set_shader_parameter("violet", Color(0.6, 0.3, 0.95))
			m.set_shader_parameter("deep", Color(0.3, 0.28, 0.85))
		"hoof":
			m.set_shader_parameter("opacity", 0.85)
			m.set_shader_parameter("glow", 0.55)
		"ground":
			m.set_shader_parameter("opacity", 0.8)
			m.set_shader_parameter("glow", 0.9)
			m.set_shader_parameter("grow_mode", 1.0)
	_mats[kind] = m
	return m


## Appends a shard (base at `at`, pointing along `dir`, given length/width,
## flattened by `flat` across `side`) to a SurfaceTool.
static func add_shard(st: SurfaceTool, at: Vector3, dir: Vector3, length: float, width: float, side := Vector3.RIGHT, flat := 1.0) -> void:
	var m := shard_mesh()
	var y := dir.normalized()
	var x := (side - y * side.dot(y)).normalized()
	if x.length() < 0.01:
		x = y.cross(Vector3.FORWARD).normalized()
	var z := x.cross(y).normalized()
	var b := Basis(x * width, y * length, z * width * flat)
	var arr := m.surface_get_arrays(0)
	var vs: PackedVector3Array = arr[Mesh.ARRAY_VERTEX]
	var ns: PackedVector3Array = arr[Mesh.ARRAY_NORMAL]
	var uvs: PackedVector2Array = arr[Mesh.ARRAY_TEX_UV]
	var nb := b.inverse().transposed()
	for i in vs.size():
		st.set_normal((nb * ns[i]).normalized())
		st.set_uv(uvs[i])
		st.add_vertex(at + b * vs[i])


## A ring of shards around a hoof (bone-local: hoof bone points down the leg).
static func hoof_cluster(radius: float, seed: int) -> ArrayMesh:
	var rng := RandomNumberGenerator.new()
	rng.seed = seed
	var st := SurfaceTool.new()
	st.begin(Mesh.PRIMITIVE_TRIANGLES)
	for i in 9:
		var a := TAU * i / 9.0 + rng.randf() * 0.4
		var out := Vector3(cos(a), 0.0, sin(a))
		var dir := (out * 0.35 + Vector3(0, 1.0, 0)).normalized()
		add_shard(st, out * radius * 0.8 + Vector3(0, rng.randf_range(0.0, 0.04), 0), dir, rng.randf_range(0.06, 0.12), rng.randf_range(0.035, 0.05), out.cross(Vector3.UP), 0.7)
	return st.commit()


## A plume of shards on a knee / hock (a few long diamonds pointing up).
static func knee_cluster(seed: int) -> ArrayMesh:
	var rng := RandomNumberGenerator.new()
	rng.seed = seed
	var st := SurfaceTool.new()
	st.begin(Mesh.PRIMITIVE_TRIANGLES)
	for i in 4:
		var dir := Vector3(rng.randf_range(-0.25, 0.25), 1.0, rng.randf_range(-0.5, -0.1)).normalized()
		add_shard(st, Vector3(rng.randf_range(-0.02, 0.02), 0, -0.02), dir, rng.randf_range(0.09, 0.17), 0.035, Vector3.RIGHT, 0.45)
	return st.commit()


## One wing as three jointed segments (arm, forearm, hand), each a merged mesh
## of crystal feathers. Wing local space: the arm runs along +X, feathers trail
## toward +Z (backward) and slightly down; `side` mirrors it to the left.
## Returns {root, arm, fore, hand} Node3Ds; animate the three joints.
static func build_wing(side: float, scale: float, seed: int) -> Dictionary:
	var tag := "R" if side > 0 else "L"
	if part("WingArm_" + tag):
		var r0 := Node3D.new()
		var segs := [0.32, 0.42, 0.46]
		var ns := []
		var par: Node3D = r0
		for si in 3:
			var j := Node3D.new()
			if si > 0:
				j.position = Vector3(segs[si - 1] * side * scale, 0, 0)
			par.add_child(j)
			var mi := MeshInstance3D.new()
			mi.mesh = part(["WingArm_", "WingFore_", "WingHand_"][si] + tag)
			mi.material_override = armor_material("wing")
			mi.scale = Vector3.ONE * scale
			j.add_child(mi)
			ns.append(j)
			par = j
		return {"root": r0, "arm": ns[0], "fore": ns[1], "hand": ns[2]}
	var rng := RandomNumberGenerator.new()
	rng.seed = seed
	var mat := material("wing")
	var root := Node3D.new()
	var seg_len := [0.32 * scale, 0.42 * scale, 0.46 * scale]
	var nodes := []
	var parent: Node3D = root
	for si in 3:
		var joint := Node3D.new()
		if si > 0:
			joint.position = Vector3(seg_len[si - 1] * side, 0, 0)
		parent.add_child(joint)
		var st := SurfaceTool.new()
		st.begin(Mesh.PRIMITIVE_TRIANGLES)
		var L: float = seg_len[si]
		# the bone itself: a slim crystal spar along the segment
		add_shard(st, Vector3.ZERO, Vector3(side, 0, 0), L * 1.05, 0.05 * scale, Vector3.UP, 0.6)
		if si == 0:
			# coverts: two rows of small shards over the arm
			for row in 2:
				for k in 5:
					var t := (k + 0.5) / 5.0
					var len := lerpf(0.18, 0.3, t) * scale * (1.0 - row * 0.2)
					add_shard(st, Vector3(side * L * t, 0.02 - row * 0.03, 0.02 + row * 0.06), Vector3(side * 0.25, -0.15, 1.0), len, 0.11 * scale, Vector3.UP, 0.3)
		elif si == 1:
			# secondaries trailing back, coverts over them
			for k in 10:
				var t := (k + 0.5) / 10.0
				var len := lerpf(0.55, 0.8, t) * scale * rng.randf_range(0.94, 1.06)
				add_shard(st, Vector3(side * L * t, -0.01, 0.03), Vector3(side * lerpf(0.05, 0.3, t), -0.2, 1.0), len, 0.15 * scale, Vector3.UP, 0.22)
				add_shard(st, Vector3(side * L * t, 0.015, 0.02), Vector3(side * 0.2, -0.1, 1.0), len * 0.45, 0.12 * scale, Vector3.UP, 0.25)
		else:
			# primaries fanning from backward to out past the wingtip
			for k in 11:
				var t := (k + 0.5) / 11.0
				var len := lerpf(0.82, 1.55, pow(t, 0.8)) * scale * rng.randf_range(0.95, 1.05)
				var fan := lerpf(0.25, 1.6, t)   # radians from straight back toward outward
				var dir := Vector3(side * sin(fan), lerpf(-0.18, 0.1, t), cos(fan))
				add_shard(st, Vector3(side * L * t, -0.01, 0.02), dir, len, 0.16 * scale, Vector3.UP, 0.2)
				if k % 2 == 0:
					add_shard(st, Vector3(side * L * t, 0.012, 0.015), dir.lerp(Vector3(side, 0, 0.2), 0.3), len * 0.38, 0.075 * scale, Vector3.UP, 0.32)
		var mi := MeshInstance3D.new()
		mi.mesh = st.commit()
		mi.material_override = mat
		mi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_ON
		joint.add_child(mi)
		nodes.append(joint)
		parent = joint
	return {"root": root, "arm": nodes[0], "fore": nodes[1], "hand": nodes[2]}
