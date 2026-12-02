extends Node3D
## Places boulders, shrubs, broadleaf trees and pines around the rider.
## Everything is seeded by chunk coordinates, so a place always looks the same.
## Nearby rocks and trunks get Jolt colliders; all of them register with WorldGen
## so AI riders can steer around them.

const CHUNK := 64.0
var radius := 7            # chunks of visible scatter
var collide_radius := 2    # chunks with physics colliders

var rock_meshes: Array[ArrayMesh] = []
var shrub_meshes: Array[ArrayMesh] = []
var tree_parts: Array = []      # [trunk, crown, height]
var pine_parts: Array = []
var rock_mat: ShaderMaterial
var foliage_mat: ShaderMaterial

var _chunks := {}               # Vector2i -> {node, collide}
var _queue: Array = []
var _center := Vector2i(999999, 999999)
var _def: Dictionary


func setup(rock_m: ShaderMaterial, foliage_m: ShaderMaterial, quality: int) -> void:
	rock_mat = rock_m
	foliage_mat = foliage_m
	if quality == 0:
		radius = 4
	for i in 4:
		rock_meshes.append(MeshFactory.rock(i))
	for i in 4:
		shrub_meshes.append(MeshFactory.shrub(i))
	for i in 3:
		tree_parts.append(MeshFactory.tree(i))
	for i in 3:
		pine_parts.append(MeshFactory.pine(i))


func reset() -> void:
	for k in _chunks.keys():
		_chunks[k].node.queue_free()
		WorldGen.clear_obstacles(k)
	_chunks.clear()
	_queue.clear()
	_center = Vector2i(999999, 999999)


func update_focus(p: Vector3, immediate := false) -> void:
	_def = WorldGen.def
	var c := Vector2i(floori(p.x / CHUNK), floori(p.z / CHUNK))
	if c != _center:
		_center = c
		var wanted := {}
		for dx in range(-radius, radius + 1):
			for dz in range(-radius, radius + 1):
				if dx * dx + dz * dz <= radius * radius + 1:
					wanted[Vector2i(c.x + dx, c.y + dz)] = maxi(absi(dx), absi(dz)) <= collide_radius
		for k in _chunks.keys():
			if not wanted.has(k):
				_chunks[k].node.queue_free()
				_chunks.erase(k)
				WorldGen.clear_obstacles(k)
		_queue.clear()
		for k in wanted.keys():
			if not _chunks.has(k) or _chunks[k].collide != wanted[k]:
				_queue.append([k, wanted[k]])
		_queue.sort_custom(func(a, b): return (a[0] - c).length_squared() < (b[0] - c).length_squared())
	var n := 30 if immediate else 2
	while n > 0 and not _queue.is_empty():
		var job = _queue.pop_front()
		_build(job[0], job[1])
		n -= 1


func _build(k: Vector2i, collide: bool) -> void:
	var ox := k.x * CHUNK
	var oz := k.y * CHUNK
	var rng := RandomNumberGenerator.new()
	rng.seed = hash(Vector3i(k.x, k.y, int(_def.seed)))
	var root := Node3D.new()
	var obst := []
	var per_variant := {}  # "type:i" -> Array[Transform3D]

	var mf := WorldGen.mountain_factor(ox + 32.0, oz + 32.0)
	var clear_spawn := func(x: float, z: float) -> bool:
		if WorldGen.in_town(x, z, 18.0) or WorldGen.no_grass(x, z):
			return false
		return x * x + z * z > 30.0 * 30.0

	# shrubs grow in loose clusters
	var shrub_n := int(_def.shrubs * rng.randf_range(0.3, 1.6) * (1.0 - mf))
	var cx := ox + rng.randf() * CHUNK
	var cz := oz + rng.randf() * CHUNK
	for i in shrub_n:
		if rng.randf() < 0.3:
			cx = ox + rng.randf() * CHUNK
			cz = oz + rng.randf() * CHUNK
		var x := clampf(cx + rng.randfn(0.0, 7.0), ox, ox + CHUNK)
		var z := clampf(cz + rng.randfn(0.0, 7.0), oz, oz + CHUNK)
		if not clear_spawn.call(x, z) or WorldGen.water_height(x, z) != -INF:
			continue
		var sset := _shrub_set(rng)
		var vars := EnvAssets.variants(sset)
		if vars.is_empty():
			var s0 := rng.randf_range(0.6, 1.5)
			_add(per_variant, "shrub:%d" % rng.randi_range(0, shrub_meshes.size() - 1),
				Transform3D(Basis(Vector3.UP, rng.randf() * TAU).scaled(Vector3.ONE * s0), Vector3(x, WorldGen.height(x, z) - 0.15, z)))
			continue
		var sr := EnvAssets.scale_range(sset)
		var s := rng.randf_range(sr.x, sr.y)
		var t := Transform3D(Basis(Vector3.UP, rng.randf() * TAU).scaled(Vector3(s, s * rng.randf_range(0.85, 1.15), s)),
			Vector3(x, WorldGen.height(x, z) - 0.05, z))
		_add(per_variant, "env:%s:%d" % [sset, rng.randi_range(0, vars.size() - 1)], t)

	# boulders, occasionally big enough to climb onto
	var rock_n := int(floor(_def.rocks * rng.randf_range(0.0, 1.6) + mf * 3.0))
	for i in rock_n:
		var x := ox + rng.randf() * CHUNK
		var z := oz + rng.randf() * CHUNK
		if not clear_spawn.call(x, z):
			continue
		var big := rng.randf() < 0.22
		var y := WorldGen.height(x, z)
		var rset := _rock_set(rng, big)
		var rvars := EnvAssets.variants(rset)
		if rvars.is_empty():
			continue
		var rvi := rng.randi_range(0, rvars.size() - 1)
		var rv: Dictionary = rvars[rvi]
		var rr := EnvAssets.scale_range(rset)
		var s := rng.randf_range(rr.x, rr.y) * (1.6 if big else 1.0)
		var tilt := Basis(Vector3.UP, rng.randf() * TAU) * Basis(Vector3.RIGHT, rng.randf_range(-0.15, 0.15))
		var t := Transform3D(tilt.scaled(Vector3.ONE * s), Vector3(x, y - float(rv.height) * s * 0.18, z))
		_add(per_variant, "env:%s:%d" % [rset, rvi], t)
		var rad := float(rv.radius) * s
		if rad > 0.4:
			obst.append([Vector3(x, y, z), rad, y + float(rv.height) * s * 0.82])
			if collide:
				var body := StaticBody3D.new()
				var cs := CollisionShape3D.new()
				cs.shape = _env_shape(rset, rvi)
				body.add_child(cs)
				body.transform = t
				root.add_child(body)
	# fallen logs and stumps in the highlands
	if _def.get("id", "") == "snowville" and rng.randf() < 0.5:
		var lv := EnvAssets.variants("log")
		if not lv.is_empty():
			var lx := ox + rng.randf() * CHUNK
			var lz := oz + rng.randf() * CHUNK
			if clear_spawn.call(lx, lz) and WorldGen.water_height(lx, lz) == -INF:
				_add(per_variant, "env:log:%d" % rng.randi_range(0, lv.size() - 1),
					Transform3D(Basis(Vector3.UP, rng.randf() * TAU), Vector3(lx, WorldGen.height(lx, lz) - 0.05, lz)))

	# broadleaf trees in small groves, pines in forests
	var groves := [["tree", _def.trees], ["pine", _def.pines]]
	for g in groves:
		var amount: float = g[1] * (1.0 - mf * 0.6)
		var count := int(floor(amount * rng.randf_range(0.0, 2.0)))
		var gx := ox + rng.randf() * CHUNK
		var gz := oz + rng.randf() * CHUNK
		for i in count:
			var x := clampf(gx + rng.randfn(0.0, 14.0), ox, ox + CHUNK)
			var z := clampf(gz + rng.randfn(0.0, 14.0), oz, oz + CHUNK)
			if not clear_spawn.call(x, z) or WorldGen.water_height(x, z) != -INF:
				continue
			var y := WorldGen.height(x, z)
			if y > 190.0:
				continue
			var vi := rng.randi_range(0, 2)
			var s := rng.randf_range(0.8, 1.25)
			var t := Transform3D(Basis(Vector3.UP, rng.randf() * TAU).scaled(Vector3.ONE * s), Vector3(x, y - 0.3, z))
			_add(per_variant, "%s:%d" % [g[0], vi], t)
			obst.append([Vector3(x, y, z), 0.6 * s, y + 30.0])
			if collide:
				var body := StaticBody3D.new()
				var cs := CollisionShape3D.new()
				var cyl := CylinderShape3D.new()
				cyl.radius = 0.35 * s
				cyl.height = 6.0
				cs.shape = cyl
				body.add_child(cs)
				body.position = Vector3(x, y + 3.0, z)
				root.add_child(body)

	# saguaro cacti dotted over the desert
	var cacti: float = _def.get("cacti", 0.0)
	if cacti > 0.0:
		var cn := int(floor(cacti * rng.randf_range(0.0, 2.4) * (1.0 - mf)))
		for i in cn:
			var x := ox + rng.randf() * CHUNK
			var z := oz + rng.randf() * CHUNK
			if not clear_spawn.call(x, z):
				continue
			var y := WorldGen.height(x, z)
			var s := rng.randf_range(0.7, 1.3)
			_add(per_variant, "cactus:0", Transform3D(Basis(Vector3.UP, rng.randf() * TAU).scaled(Vector3.ONE * s), Vector3(x, y - 0.1, z)))
			obst.append([Vector3(x, y, z), 0.5 * s, y + 4.0 * s])
			if collide:
				var body := StaticBody3D.new()
				var cs := CollisionShape3D.new()
				var cyl := CylinderShape3D.new()
				cyl.radius = 0.4 * s
				cyl.height = 3.5 * s
				cs.shape = cyl
				body.add_child(cs)
				body.position = Vector3(x, y + 1.75 * s, z)
				root.add_child(body)

	for key in per_variant.keys():
		var parts: PackedStringArray = key.split(":")
		var typ := parts[0]
		var vi := int(parts[1])
		var xf: Array = per_variant[key]
		match typ:
			"env":
				var ev: Array = EnvAssets.variants(parts[1])
				var mesh: Mesh = ev[int(parts[2])].mesh
				var veg: bool = EnvAssets.SETS[parts[1]][1]
				var m := _mmi(mesh, null, xf, true)
				m.visibility_range_end = 260.0 if veg else 520.0
				m.visibility_range_end_margin = 30.0
				m.visibility_range_fade_mode = GeometryInstance3D.VISIBILITY_RANGE_FADE_SELF
				if veg and parts[1] != "shrub":
					m.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
				root.add_child(m)
			"shrub":
				root.add_child(_mmi(shrub_meshes[vi], foliage_mat, xf, true))
			"rock":
				root.add_child(_mmi(rock_meshes[vi], rock_mat, xf, true))
			"tree":
				root.add_child(_mmi(tree_parts[vi][0], foliage_mat, xf, true))
				root.add_child(_mmi(tree_parts[vi][1], foliage_mat, xf, true))
			"cactus":
				root.add_child(_mmi(TownKit.prop_mesh("cactus"), null, xf, true))
			"pine":
				root.add_child(_mmi(pine_parts[vi][0], foliage_mat, xf, true))
				root.add_child(_mmi(pine_parts[vi][1], foliage_mat, xf, true))
	add_child(root)
	if _chunks.has(k):
		_chunks[k].node.queue_free()
	_chunks[k] = {"node": root, "collide": collide}
	WorldGen.set_obstacles(k, obst)


var _env_shapes := {}
func _env_shape(set_name: String, i: int) -> Shape3D:
	var key := "%s:%d" % [set_name, i]
	if not _env_shapes.has(key):
		_env_shapes[key] = (EnvAssets.variants(set_name)[i].mesh as Mesh).create_convex_shape(true, true)
	return _env_shapes[key]


func _shrub_set(rng: RandomNumberGenerator) -> String:
	match _def.get("id", ""):
		"snowville", "rainy_hills":
			return "fern" if rng.randf() < 0.55 else "shrub"
		"dry_sandy_town":
			return "small_plant"
	return "shrub" if rng.randf() < 0.6 else "small_plant"


func _rock_set(rng: RandomNumberGenerator, big: bool) -> String:
	if _def.get("id", "") == "dry_sandy_town":
		return "desert_boulder"
	if big:
		return "boulder"
	return "stone" if rng.randf() < 0.55 else "boulder"


var _rock_shapes := {}
func _rock_shape(i: int) -> Shape3D:
	if not _rock_shapes.has(i):
		_rock_shapes[i] = rock_meshes[i].create_convex_shape(true, true)
	return _rock_shapes[i]


func _add(d: Dictionary, key: String, t: Transform3D) -> void:
	if not d.has(key):
		d[key] = []
	d[key].append(t)


func _mmi(mesh: Mesh, mat: Material, xf: Array, shadows: bool) -> MultiMeshInstance3D:
	var mm := MultiMesh.new()
	mm.transform_format = MultiMesh.TRANSFORM_3D
	mm.use_colors = true   # keeps vertex colours intact on every renderer
	mm.mesh = mesh
	mm.instance_count = xf.size()
	for i in xf.size():
		mm.set_instance_transform(i, xf[i])
		mm.set_instance_color(i, Color.WHITE)
	var mmi := MultiMeshInstance3D.new()
	mmi.multimesh = mm
	if mat:
		mmi.material_override = mat
	mmi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_ON if shadows else GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	mmi.visibility_range_end = 900.0
	return mmi
