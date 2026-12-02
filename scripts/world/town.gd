class_name Town
extends Node3D
## The town at the heart of each world, built from its TownPlan.
##
## Houses are merged per ~100 m block into one mesh each (one surface per
## material), trees, lamps and benches are MultiMeshes, and every building gets
## a Jolt box collider so horses ride along the streets, not through the walls.

const BLOCK := 100.0
const FH := {"bloom": 3.1, "snow": 2.9, "desert": 3.1, "rainy": 2.75}

var plan: TownPlan
var water_mat: ShaderMaterial
var _lights: Array[OmniLight3D] = []
var _wheel: Node3D
var _smoke: Array[GPUParticles3D] = []
var _rainbow: MeshInstance3D
var stats := {}


func build(p: TownPlan, water: ShaderMaterial) -> void:
	for c in get_children():
		remove_child(c)
		c.queue_free()
	_lights.clear()
	_smoke.clear()
	_wheel = null
	plan = p
	water_mat = water
	WorldGen.town_obstacles.clear()
	if p == null:
		return
	var t0 := Time.get_ticks_msec()
	var y := p.y
	var blocks := {}       # Vector2i -> TownKit
	var bodies := {}       # Vector2i -> StaticBody3D
	var chimneys := []
	var verts := 0
	for lot in p.lots:
		var c: Vector2 = lot.c
		var key := Vector2i(floori(c.x / BLOCK), floori(c.y / BLOCK))
		if not blocks.has(key):
			blocks[key] = TownKit.new()
			var sb := StaticBody3D.new()
			sb.name = "Block%d_%d" % [key.x, key.y]
			add_child(sb)
			bodies[key] = sb
		var res: Dictionary = (blocks[key] as TownKit).house(lot, p.style, y)
		chimneys.append_array(res.chimneys)
		for s in res.signs:
			_sign(s)
		# collider: the walls (roofs are out of reach anyway)
		var floors: int = lot.floors
		var h := 0.5 + floors * float(FH[p.style]) + 1.5
		_box_collider(bodies[key], Transform3D(Basis(Vector3.UP, float(lot.yaw)), Vector3(c.x, y + h * 0.5, c.y)), Vector3(lot.w, h, lot.d))
		if p.style == "rainy":
			var fz: float = float(lot.d) * 0.5 + 2.4
			var bas := Basis(Vector3.UP, float(lot.yaw))
			_box_collider(bodies[key], Transform3D(bas, Vector3(c.x, y + 0.45, c.y) + bas * Vector3(0, 0, fz)), Vector3(float(lot.w) + 1.2, 0.9, 0.45))
	for key in blocks.keys():
		var kit: TownKit = blocks[key]
		var mi := MeshInstance3D.new()
		mi.mesh = kit.commit()
		for s in mi.mesh.get_surface_count():
			verts += mi.mesh.surface_get_array_len(s)
		mi.name = "Houses%d_%d" % [key.x, key.y]
		add_child(mi)

	var deco := TownKit.new()
	deco.ground_y = y
	_build_centre(deco)
	_build_stalls(deco)
	_build_beds(deco)
	_build_snowmen(deco)
	_build_bunting(deco)
	_build_bridges(deco)
	_build_mill(deco)
	var dm := MeshInstance3D.new()
	dm.mesh = deco.commit()
	dm.name = "Deco"
	add_child(dm)
	for s in dm.mesh.get_surface_count():
		verts += dm.mesh.surface_get_array_len(s)

	_build_trees()
	_build_lamps()
	_build_benches()
	_build_water()
	_build_smoke(chimneys)
	stats = {"lots": p.lots.size(), "verts": verts, "ms": Time.get_ticks_msec() - t0}
	print("TOWN %s: %d houses, %d blocks, %d vertices, built in %d ms" % [p.id, p.lots.size(), blocks.size(), verts, stats.ms])


func _box_collider(body: StaticBody3D, t: Transform3D, size: Vector3) -> void:
	var cs := CollisionShape3D.new()
	var bs := BoxShape3D.new()
	bs.size = size
	cs.shape = bs
	cs.transform = t
	body.add_child(cs)


func _cyl_collider(body: StaticBody3D, p: Vector3, r: float, h: float) -> void:
	var cs := CollisionShape3D.new()
	var c := CylinderShape3D.new()
	c.radius = r
	c.height = h
	cs.shape = c
	cs.position = p + Vector3(0, h * 0.5, 0)
	body.add_child(cs)


func _props_body() -> StaticBody3D:
	var b := get_node_or_null("Props") as StaticBody3D
	if b == null:
		b = StaticBody3D.new()
		b.name = "Props"
		add_child(b)
	return b


func _sign(s: Dictionary) -> void:
	var l := Label3D.new()
	l.text = s.text
	l.font_size = 72
	l.pixel_size = 0.0042
	l.modulate = Color(1.0, 0.95, 0.82)
	l.outline_modulate = Color(0.15, 0.08, 0.04, 0.8)
	l.outline_size = 10
	l.font = load("res://assets/fonts/CormorantGaramond-VF.ttf")
	l.double_sided = false
	l.transform = Transform3D(s.basis, s.pos + (s.basis as Basis) * Vector3(0, 0, 0.02))
	l.visibility_range_end = 70.0
	l.shaded = true
	add_child(l)


# --- the heart of each town --------------------------------------------------------------

func _build_centre(k: TownKit) -> void:
	var y := plan.y
	var body := _props_body()
	match String(plan.t.get("centre", "")):
		"heart_fountain":
			_heart_fountain(k, y)
			_cyl_collider(body, Vector3(0, y, 1.5), 7.6, 1.2)
			_cyl_collider(body, Vector3(-3.2, y, -2.5), 5.0, 1.2)
			_cyl_collider(body, Vector3(3.2, y, -2.5), 5.0, 1.2)
			WorldGen.add_town_obstacle(Vector3(0, y, 0), 9.5, y + 1.0)
		"frozen_pond":
			var r: float = plan.pond.r
			k.cyl("ice", Vector3(0, y + 0.0, 0), r, r, 0.05, 40, Color(0.78, 0.88, 0.97))
			# stones and banked snow around the edge
			var rng := RandomNumberGenerator.new()
			rng.seed = 41
			for i in 46:
				var a := TAU * i / 46.0
				var p := Vector3(cos(a) * (r + 0.5), y, sin(a) * (r + 0.5))
				k.blob("snow", p, Vector3(rng.randf_range(0.7, 1.2), rng.randf_range(0.25, 0.45), rng.randf_range(0.6, 0.9)), Color.WHITE, 6, 3, 0.25, i, Color(0, 0, 0, 0), 0.5)
				if i % 3 == 0:
					k.blob("stone", p + Vector3(0, 0.1, 0), Vector3(0.45, 0.3, 0.4), Color(0.75, 0.75, 0.78), 5, 3, 0.25, i + 100, Color(0, 0, 0, 0), 0.5)
		"oasis":
			var r: float = plan.pond.r
			var rng := RandomNumberGenerator.new()
			rng.seed = 42
			for i in 40:
				var a := TAU * i / 40.0
				var p := Vector3(cos(a) * (r + 1.2), y - 0.25, sin(a) * (r + 1.2))
				k.blob("sandstone", p, Vector3(rng.randf_range(0.5, 0.9), rng.randf_range(0.25, 0.45), rng.randf_range(0.5, 0.8)), Color(0.95, 0.85, 0.7), 6, 3, 0.25, i, Color(0, 0, 0, 0), 0.5)
				if i % 2 == 0:
					k.blob("leaf", p + Vector3(rng.randf_range(-0.4, 0.4), 0.3, 0), Vector3(0.5, 0.6, 0.5), Color(0.25, 0.45, 0.15), 6, 3, 0.3, i + 7, Color(0.35, 0.55, 0.2))
		"village_green":
			# the old well
			k.cyl("stone", Vector3(0, y, 0), 1.25, 1.2, 0.95, 14, Color(0.85, 0.84, 0.82))
			k.cyl("flat", Vector3(0, y + 0.9, 0), 0.95, 0.95, 0.02, 14, Color(0.03, 0.04, 0.05))
			for sx in [-1.0, 1.0]:
				k.box("wood", Vector3(sx * 1.05, y + 1.7, 0), Vector3(0.16, 1.7, 0.16), Color(0.4, 0.3, 0.2))
			k.box("wood", Vector3(0, y + 2.1, 0), Vector3(2.3, 0.12, 0.12), Color(0.4, 0.3, 0.2))
			k.roof_plane("roof_slate", "flat", Vector3(-1.5, y + 2.4, 0.95), Vector3(1.5, y + 2.4, 0.95), Vector3(1.5, y + 2.95, 0), Vector3(-1.5, y + 2.95, 0), 0.08, Color(0.85, 0.88, 0.92), Color(0.4, 0.3, 0.2))
			k.roof_plane("roof_slate", "flat", Vector3(1.5, y + 2.4, -0.95), Vector3(-1.5, y + 2.4, -0.95), Vector3(-1.5, y + 2.95, 0), Vector3(1.5, y + 2.95, 0), 0.08, Color(0.85, 0.88, 0.92), Color(0.4, 0.3, 0.2))
			k.cyl("wood", Vector3(0.3, y + 1.4, 0), 0.18, 0.2, 0.32, 8, Color(0.5, 0.36, 0.22))
			_cyl_collider(body, Vector3(0, y, 0), 1.3, 1.0)
			WorldGen.add_town_obstacle(Vector3(0, y, 0), 1.6, y + 1.0)


## Outline of a heart, point toward the south (+z), lobes to the north.
static func heart_points(scale: float, n := 48) -> PackedVector2Array:
	var out := PackedVector2Array()
	for i in n:
		var tt := TAU * i / n
		var hx := 16.0 * pow(sin(tt), 3.0)
		var hy := 13.0 * cos(tt) - 5.0 * cos(2.0 * tt) - 2.0 * cos(3.0 * tt) - cos(4.0 * tt)
		out.append(Vector2(hx, -(hy + 2.5)) * scale)
	out.reverse()   # counter-clockwise seen from above
	return out


func _heart_fountain(k: TownKit, y: float) -> void:
	var pts := heart_points(0.55)
	var rim := Color(1.0, 0.86, 0.86)
	var inner := PackedVector2Array()
	var outer := PackedVector2Array()
	var cen := Vector2(0, -0.5)
	for p in pts:
		var dv := (p - cen).normalized()
		inner.append(p)
		outer.append(p + dv * 0.55)
	var n := pts.size()
	var h := 0.75
	for i in n:
		var j := (i + 1) % n
		var a := inner[i]
		var b := inner[j]
		var oa := outer[i]
		var ob := outer[j]
		# outer wall, top cap, inner wall
		k.quad("sandstone", Vector3(oa.x, y, oa.y), Vector3(ob.x, y, ob.y), Vector3(ob.x, y + h, ob.y), Vector3(oa.x, y + h, oa.y), rim)
		k.quad("sandstone", Vector3(oa.x, y + h, oa.y), Vector3(ob.x, y + h, ob.y), Vector3(b.x, y + h, b.y), Vector3(a.x, y + h, a.y), rim * 1.05)
		k.quad("sandstone", Vector3(b.x, y + 0.1, b.y), Vector3(a.x, y + 0.1, a.y), Vector3(a.x, y + h, a.y), Vector3(b.x, y + h, b.y), rim * 0.9)
		# a moulded lip
		var la := oa + (oa - cen).normalized() * 0.12
		var lb := ob + (ob - cen).normalized() * 0.12
		k.quad("sandstone", Vector3(la.x, y + h - 0.12, la.y), Vector3(lb.x, y + h - 0.12, lb.y), Vector3(lb.x, y + h + 0.04, lb.y), Vector3(la.x, y + h + 0.04, la.y), rim)
	# basin floor (pale blue tiles)
	for i in n:
		var j := (i + 1) % n
		k.tri("flat", Vector3(cen.x, y + 0.1, cen.y), Vector3(inner[i].x, y + 0.1, inner[i].y), Vector3(inner[j].x, y + 0.1, inner[j].y), Color(0.45, 0.7, 0.8))
	# tiered centrepiece
	var c := Vector3(0, y, -0.5)
	k.cyl("sandstone", c, 1.1, 0.9, 0.5, 16, rim)
	k.cyl("sandstone", c + Vector3(0, 0.5, 0), 0.45, 0.35, 1.6, 12, rim)
	k.cyl("sandstone", c + Vector3(0, 2.1, 0), 0.4, 2.2, 0.45, 20, rim)
	k.cyl("sandstone", c + Vector3(0, 2.55, 0), 2.2, 2.25, 0.15, 20, rim)
	k.cyl("sandstone", c + Vector3(0, 2.7, 0), 0.3, 0.22, 1.2, 12, rim)
	k.cyl("sandstone", c + Vector3(0, 3.9, 0), 0.22, 1.0, 0.3, 16, rim)
	k.cyl("sandstone", c + Vector3(0, 4.2, 0), 1.0, 1.02, 0.1, 16, rim)
	# a pink heart on the very top
	var hp := heart_points(0.045, 24)
	var hy := y + 4.4
	var th := 0.35
	for i in hp.size():
		var j := (i + 1) % hp.size()
		var a := Vector3(hp[i].x, 0, hp[i].y)
		var b := Vector3(hp[j].x, 0, hp[j].y)
		# heart stands upright facing south: map (x, z) -> (x, -z) in the vertical plane
		var a3 := Vector3(a.x, hy + 0.55 - a.z, c.z)
		var b3 := Vector3(b.x, hy + 0.55 - b.z, c.z)
		k.quad("cloth", a3 + Vector3(0, 0, th * 0.5), b3 + Vector3(0, 0, th * 0.5), b3 - Vector3(0, 0, th * 0.5), a3 - Vector3(0, 0, th * 0.5), Color(0.95, 0.3, 0.45))
		k.tri("cloth", Vector3(0, hy + 0.5, c.z + th * 0.5), b3 + Vector3(0, 0, th * 0.5), a3 + Vector3(0, 0, th * 0.5), Color(0.95, 0.3, 0.45))
		k.tri("cloth", Vector3(0, hy + 0.5, c.z - th * 0.5), a3 - Vector3(0, 0, th * 0.5), b3 - Vector3(0, 0, th * 0.5), Color(0.95, 0.3, 0.45))
	# water jets
	var jets := _particles(160, 1.25, Color(0.85, 0.93, 1.0, 0.55), 0.09)
	var pm := jets.process_material as ParticleProcessMaterial
	pm.direction = Vector3(0, 1, 0)
	pm.spread = 14.0
	pm.initial_velocity_min = 3.4
	pm.initial_velocity_max = 4.0
	pm.gravity = Vector3(0, -9.8, 0)
	jets.position = c + Vector3(0, 5.0, 0)
	add_child(jets)
	for tier in [[2.25, 2.75, 220], [1.02, 4.3, 120]]:
		var fall := _particles(tier[2], 0.75, Color(0.85, 0.93, 1.0, 0.45), 0.07)
		var fm := fall.process_material as ParticleProcessMaterial
		fm.emission_shape = ParticleProcessMaterial.EMISSION_SHAPE_RING
		fm.emission_ring_radius = tier[0]
		fm.emission_ring_inner_radius = tier[0] - 0.05
		fm.emission_ring_height = 0.02
		fm.emission_ring_axis = Vector3.UP
		fm.direction = Vector3(0, -1, 0)
		fm.radial_velocity_min = 0.4
		fm.radial_velocity_max = 0.7
		fm.initial_velocity_min = 0.1
		fm.initial_velocity_max = 0.3
		fm.gravity = Vector3(0, -9.8, 0)
		fall.position = c + Vector3(0, tier[1], 0)
		add_child(fall)


func _particles(amount: int, life: float, col: Color, size: float) -> GPUParticles3D:
	var p := GPUParticles3D.new()
	p.amount = amount
	p.lifetime = life
	p.visibility_aabb = AABB(Vector3(-6, -6, -6), Vector3(12, 12, 12))
	var m := ParticleProcessMaterial.new()
	p.process_material = m
	var q := QuadMesh.new()
	q.size = Vector2(size, size * 2.2)
	var qm := StandardMaterial3D.new()
	qm.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	qm.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	qm.albedo_color = col
	qm.billboard_mode = BaseMaterial3D.BILLBOARD_PARTICLES
	q.material = qm
	p.draw_pass_1 = q
	p.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	return p


func _build_beds(k: TownKit) -> void:
	var rng := RandomNumberGenerator.new()
	rng.seed = 77
	var cols := [Color(0.95, 0.25, 0.45), Color(0.98, 0.62, 0.78), Color(0.98, 0.88, 0.3), Color(0.98, 0.98, 0.95), Color(0.7, 0.45, 0.95), Color(0.95, 0.45, 0.2)]
	var y := plan.y
	for b in plan.beds:
		var p: Vector2 = b.p
		k.push(Transform3D(Basis(Vector3.UP, float(b.yaw)), Vector3(p.x, y, p.y)))
		var w: float = b.w
		var d: float = b.d
		k.box("stone", Vector3(0, 0.2, d * 0.5), Vector3(w, 0.4, 0.22), Color(0.95, 0.9, 0.88))
		k.box("stone", Vector3(0, 0.2, -d * 0.5), Vector3(w, 0.4, 0.22), Color(0.95, 0.9, 0.88))
		k.box("stone", Vector3(w * 0.5, 0.2, 0), Vector3(0.22, 0.4, d), Color(0.95, 0.9, 0.88))
		k.box("stone", Vector3(-w * 0.5, 0.2, 0), Vector3(0.22, 0.4, d), Color(0.95, 0.9, 0.88))
		k.box("flat", Vector3(0, 0.3, 0), Vector3(w - 0.2, 0.08, d - 0.2), Color(0.12, 0.08, 0.05), 0b000100)
		# drifts of colour
		var drift: Color = cols[rng.randi() % cols.size()]
		for i in int(w * d * 5.0):
			var fx := rng.randf_range(-w * 0.5 + 0.25, w * 0.5 - 0.25)
			var fz := rng.randf_range(-d * 0.5 + 0.25, d * 0.5 - 0.25)
			if rng.randf() < 0.1:
				drift = cols[rng.randi() % cols.size()]
			var green := rng.randf() < 0.3
			k.blob("leaf" if green else "flat", Vector3(fx, 0.38 + rng.randf() * 0.18, fz), Vector3.ONE * rng.randf_range(0.09, 0.15) * (1.6 if green else 1.0),
				Color(0.18, 0.4, 0.1) if green else drift, 4, 2, 0.25, rng.randi())
		k.pop()


func _build_stalls(k: TownKit) -> void:
	var rng := RandomNumberGenerator.new()
	rng.seed = 91
	var y := plan.y
	var body := _props_body()
	var canv := [[Color(0.85, 0.3, 0.2), Color(0.98, 0.9, 0.75)], [Color(0.2, 0.5, 0.6), Color(0.98, 0.9, 0.75)],
		[Color(0.95, 0.7, 0.2), Color(0.75, 0.25, 0.2)], [Color(0.5, 0.3, 0.6), Color(0.98, 0.9, 0.75)], [Color(0.3, 0.6, 0.3), Color(0.98, 0.9, 0.75)]]
	var goods := [Color(0.95, 0.5, 0.1), Color(0.9, 0.2, 0.15), Color(0.95, 0.85, 0.2), Color(0.45, 0.7, 0.2), Color(0.6, 0.3, 0.6)]
	for s in plan.stalls:
		var p: Vector2 = s.p
		var bas := Basis(Vector3.UP, float(s.yaw))
		k.push(Transform3D(bas, Vector3(p.x, y, p.y)))
		var wood := Color(0.55, 0.4, 0.28)
		for sx in [-1.7, 1.7]:
			for sz in [-1.1, 1.1]:
				k.box("wood", Vector3(sx, 1.25, sz), Vector3(0.12, 2.5 + (0.3 if sz < 0 else 0.0), 0.12), wood)
		k.box("wood", Vector3(0, 0.45, 0.6), Vector3(3.4, 0.9, 0.9), wood * 0.9)
		k.box("wood", Vector3(0, 0.93, 0.6), Vector3(3.6, 0.06, 1.0), wood)
		var pair: Array = canv[rng.randi() % canv.size()]
		k.awning(0.0, 2.85, 3.8, 2.6, 0.5, pair[0], pair[1])
		# fruit, pots and crates
		for i in 14:
			var g: Color = goods[rng.randi() % goods.size()]
			k.blob("flat", Vector3(rng.randf_range(-1.5, 1.5), 1.02 + rng.randf() * 0.1, rng.randf_range(0.25, 0.95)), Vector3.ONE * rng.randf_range(0.08, 0.13), g, 5, 3, 0.1, rng.randi())
		for i in 3:
			var px := rng.randf_range(-2.0, 2.0)
			k.cyl("adobe", Vector3(px, 0, -1.6 + rng.randf() * 0.3), 0.22, 0.32, 0.55, 10, Color(0.85, 0.5, 0.35))
			k.cyl("adobe", Vector3(px, 0.55, -1.6), 0.32, 0.14, 0.25, 10, Color(0.85, 0.5, 0.35))
		k.box("wood", Vector3(rng.randf_range(-1.6, 1.6), 0.25, 1.6), Vector3(0.6, 0.5, 0.5), wood * 1.1, 0b111111)
		k.pop()
		_box_collider(body, Transform3D(bas, Vector3(p.x, y + 1.2, p.y) + bas * Vector3(0, 0, 0.2)), Vector3(3.8, 2.4, 2.6))


func _build_snowmen(k: TownKit) -> void:
	var y := plan.y
	var body := _props_body()
	var i := 0
	for p in plan.snowmen:
		var c := Vector3(p.x, y, p.y)
		var face := Basis(Vector3.UP, atan2(-p.x, -p.y))
		k.push(Transform3D(face, c))
		k.blob("snow", Vector3(0, 0.55, 0), Vector3(0.7, 0.62, 0.7), Color.WHITE, 10, 6, 0.05, i)
		k.blob("snow", Vector3(0, 1.4, 0), Vector3(0.5, 0.46, 0.5), Color.WHITE, 10, 6, 0.05, i + 1)
		k.blob("snow", Vector3(0, 2.05, 0), Vector3(0.36, 0.34, 0.36), Color.WHITE, 10, 6, 0.05, i + 2)
		for ex in [-0.12, 0.12]:
			k.blob("flat", Vector3(ex, 2.12, 0.32), Vector3(0.04, 0.04, 0.03), Color(0.03, 0.03, 0.03), 4, 2)
		for by in [1.25, 1.45, 1.62]:
			k.blob("flat", Vector3(0, by, 0.47 - absf(by - 1.4) * 0.3), Vector3(0.05, 0.05, 0.03), Color(0.03, 0.03, 0.03), 4, 2)
		# carrot nose
		k.push(Transform3D(Basis(Vector3.RIGHT, PI * 0.5), Vector3(0, 2.02, 0.32)))
		k.cyl("flat", Vector3.ZERO, 0.055, 0.0, 0.32, 6, Color(0.95, 0.45, 0.1))
		k.pop()
		# scarf and hat
		k.cyl("cloth", Vector3(0, 1.7, 0), 0.36, 0.36, 0.14, 12, Color(0.85, 0.15, 0.2))
		k.box("cloth", Vector3(0.18, 1.5, 0.3), Vector3(0.14, 0.4, 0.05), Color(0.85, 0.15, 0.2))
		k.cyl("flat", Vector3(0, 2.32, 0), 0.32, 0.32, 0.05, 12, Color(0.05, 0.05, 0.06))
		k.cyl("flat", Vector3(0, 2.36, 0), 0.22, 0.22, 0.38, 12, Color(0.05, 0.05, 0.06))
		k.pop()
		_cyl_collider(body, c, 0.65, 2.0)
		i += 10


func _build_bunting(k: TownKit) -> void:
	var y := plan.y
	var pairs: Array = plan.bunting.duplicate()
	var hgt := 5.6
	if plan.style == "bloom":
		# loops between the plaza lamps too
		var pl := []
		for l in plan.lamps:
			if (l.p as Vector2).length() < plan.plaza:
				pl.append(l.p)
		pl.sort_custom(func(a, b): return atan2(a.y, a.x) < atan2(b.y, b.x))
		for i in pl.size():
			pairs.append([pl[i], pl[(i + 1) % pl.size()], 4.3])
	var cols := [Color(0.95, 0.3, 0.45), Color(0.98, 0.85, 0.3), Color(0.35, 0.65, 0.95), Color(0.45, 0.8, 0.45), Color(0.98, 0.98, 0.95), Color(0.75, 0.5, 0.95)]
	if plan.style == "desert":
		cols = [Color(0.85, 0.3, 0.2), Color(0.95, 0.75, 0.2), Color(0.2, 0.55, 0.6), Color(0.98, 0.9, 0.75)]
	for pr in pairs:
		var a: Vector2 = pr[0]
		var b: Vector2 = pr[1]
		var top: float = pr[2] if pr.size() > 2 else hgt
		var L := a.distance_to(b)
		var n := int(L / 0.55)
		var side := (b - a).normalized().orthogonal()
		var sag := 0.6 + L * 0.03
		var prev := Vector3(a.x, y + top, a.y)
		for i in range(1, n + 1):
			var tt := float(i) / n
			var q := a.lerp(b, tt)
			var p := Vector3(q.x, y + top - sag * 4.0 * tt * (1.0 - tt), q.y)
			# cord
			k.quad("cloth", prev - Vector3(0, 0.025, 0), p - Vector3(0, 0.025, 0), p, prev, Color(0.9, 0.9, 0.85))
			# a triangular pennant hanging from the cord
			var mid := (prev + p) * 0.5
			k.tri("cloth", prev, p, mid - Vector3(0, 0.42, 0), cols[i % cols.size()])
			prev = p


func _build_bridges(k: TownKit) -> void:
	var y := plan.y
	var body := _props_body()
	for br in plan.bridges:
		var c: Vector2 = br.c
		var bas := Basis(Vector3.UP, float(br.yaw))
		var L: float = br.len
		var W: float = br.w
		k.push(Transform3D(bas, Vector3(c.x, y, c.y)))
		var stone := Color(0.82, 0.82, 0.8)
		var water_y := WorldGen.base_height(c.x, c.y) - plan.stream_depth + 1.1 - y
		var bottom := -plan.stream_depth - 0.6
		var R := L * 0.5 - 1.0
		var segs := 14
		# deck top
		k.box("stone", Vector3(0, -0.2, 0), Vector3(W, 0.5, L), stone * 0.95, 0b000100)
		for side in [-1.0, 1.0]:
			var xs: float = side * W * 0.5
			# arched side wall: from the arch curve up to the deck
			for i in segs:
				var z0 := -L * 0.5 + L * i / segs
				var z1 := -L * 0.5 + L * (i + 1) / segs
				var arch := func(z: float) -> float:
					if absf(z) >= R:
						return bottom
					return water_y - 0.2 + 1.4 * sqrt(1.0 - (z / R) * (z / R))
				var b0: float = arch.call(z0)
				var b1: float = arch.call(z1)
				if side > 0:
					k.quad("stone", Vector3(xs, b1, z1), Vector3(xs, b0, z0), Vector3(xs, 0.05, z0), Vector3(xs, 0.05, z1), stone)
				else:
					k.quad("stone", Vector3(xs, b0, z0), Vector3(xs, b1, z1), Vector3(xs, 0.05, z1), Vector3(xs, 0.05, z0), stone)
				# the vault under the arch
				if side > 0 and absf((z0 + z1) * 0.5) < R:
					k.quad("stone", Vector3(-W * 0.5, b0, z0), Vector3(W * 0.5, b0, z0), Vector3(W * 0.5, b1, z1), Vector3(-W * 0.5, b1, z1), stone * 0.8)
			# parapet
			k.box("stone", Vector3(side * (W * 0.5 - 0.22), 0.5, 0), Vector3(0.44, 0.9, L + 0.6), stone, 0b111111)
			k.box("stone", Vector3(side * (W * 0.5 - 0.22), 0.99, 0), Vector3(0.56, 0.1, L + 0.7), stone * 1.08, 0b111111)
			_box_collider(body, Transform3D(bas, Vector3(c.x, y + 0.5, c.y) + bas * Vector3(side * (W * 0.5 - 0.22), 0, 0)), Vector3(0.44, 1.0, L + 0.6))
		k.pop()
		_box_collider(body, Transform3D(bas, Vector3(c.x, y - 0.25, c.y)), Vector3(W, 0.6, L + 2.0))


func _build_mill(k: TownKit) -> void:
	if plan.mill == Vector2.INF:
		return
	var y := plan.y
	var m: Vector2 = plan.mill
	# nearest point on the stream, and its direction
	var best := INF
	var sp := Vector2.ZERO
	var sdir := Vector2.UP
	for i in plan.stream.size() - 1:
		var a := plan.stream[i]
		var b := plan.stream[i + 1]
		var ab := b - a
		var kk := clampf((m - a).dot(ab) / ab.length_squared(), 0.0, 1.0)
		var q := a + ab * kk
		if q.distance_to(m) < best:
			best = q.distance_to(m)
			sp = q
			sdir = ab.normalized()
	var to_stream := (sp - m).normalized()
	var yaw := atan2(-to_stream.x, -to_stream.y)   # back of the mill to the water
	var lot := {"c": m, "yaw": yaw, "w": 10.0, "d": 8.0, "floors": 2, "shop": false, "seed": 4242}
	k.house(lot, "rainy", y)
	var body := _props_body()
	_box_collider(body, Transform3D(Basis(Vector3.UP, yaw), Vector3(m.x, y + 4.0, m.y)), Vector3(10, 8, 8))
	# the water wheel turns in the stream beside the mill
	var wk := TownKit.new()
	wk.ao = false
	var R := 2.8
	var wood := Color(0.42, 0.3, 0.2)
	for side in [-0.55, 0.55]:
		for i in 16:
			var a0 := TAU * i / 16.0
			var a1 := TAU * (i + 1) / 16.0
			var p0 := Vector3(0, sin(a0) * R, cos(a0) * R)
			var p1 := Vector3(0, sin(a1) * R, cos(a1) * R)
			var mid := (p0 + p1) * 0.5
			var t := Transform3D(Basis.looking_at(p1 - p0, Vector3.RIGHT), mid + Vector3(side, 0, 0))
			wk.obox("wood", t, Vector3(0.14, 0.22, (p1 - p0).length() + 0.05), wood)
		for i in 4:
			var a := TAU * i / 8.0
			var t := Transform3D(Basis(Vector3.RIGHT, a), Vector3(side, 0, 0))
			wk.obox("wood", t, Vector3(0.1, 0.16, R * 2.0), wood * 0.9)
	for i in 16:
		var a := TAU * (i + 0.5) / 16.0
		var t := Transform3D(Basis(Vector3.RIGHT, PI * 0.5 - a), Vector3(0, sin(a) * (R - 0.3), cos(a) * (R - 0.3)))
		wk.obox("wood", t, Vector3(1.25, 0.6, 0.06), wood * 1.1)
	# the wheel's plane follows the flow; its axle reaches back to the mill wall
	var th := atan2(sdir.x, sdir.y)
	var local_x := Vector2(cos(th), -sin(th))
	var to_mill := 1.0 if local_x.dot(m - sp) > 0.0 else -1.0
	var wheel := MeshInstance3D.new()
	wheel.mesh = wk.commit()
	var water_y := WorldGen.base_height(sp.x, sp.y) - plan.stream_depth + 1.1
	var wp := sp + (m - sp).normalized() * 4.2
	_wheel = Node3D.new()
	_wheel.position = Vector3(wp.x, water_y + R - 0.8, wp.y)
	_wheel.rotation.y = th
	add_child(_wheel)
	var ak := TownKit.new()
	ak.ao = false
	ak.push(Transform3D(Basis(Vector3(0, 0, 1), -PI * 0.5 * to_mill), Vector3(-0.6 * to_mill, 0, 0)))
	ak.cyl("metal", Vector3.ZERO, 0.18, 0.18, best - 4.2 - 3.4, 8, Color(0.2, 0.2, 0.22))
	ak.pop()
	var axle := MeshInstance3D.new()
	axle.mesh = ak.commit()
	_wheel.add_child(axle)
	var spin := Node3D.new()
	spin.name = "Spin"
	_wheel.add_child(spin)
	spin.add_child(wheel)


func _build_trees() -> void:
	var by_kind := {}
	var body := _props_body()
	var y := plan.y
	for tr in plan.trees:
		var p: Vector2 = tr.p
		var gy := WorldGen.height(p.x, p.y)
		if not by_kind.has(tr.kind):
			by_kind[tr.kind] = []
		var rng := RandomNumberGenerator.new()
		rng.seed = hash(p)
		var s: float = tr.s
		by_kind[tr.kind].append(Transform3D(Basis(Vector3.UP, rng.randf() * TAU).scaled(Vector3.ONE * s), Vector3(p.x, gy - 0.05, p.y)))
		var trunk := 0.3 if tr.kind != "cactus" else 0.4
		_cyl_collider(body, Vector3(p.x, gy, p.y), trunk * s, 3.0)
		WorldGen.add_town_obstacle(Vector3(p.x, gy, p.y), 0.6 * s, gy + 20.0)
	for kind in by_kind.keys():
		var mm := MultiMesh.new()
		mm.transform_format = MultiMesh.TRANSFORM_3D
		mm.mesh = TownKit.prop_mesh(kind)
		var xs: Array = by_kind[kind]
		mm.instance_count = xs.size()
		for i in xs.size():
			mm.set_instance_transform(i, xs[i])
		var mmi := MultiMeshInstance3D.new()
		mmi.multimesh = mm
		mmi.name = "Trees_" + kind
		add_child(mmi)


func _build_lamps() -> void:
	var kind := "lamp"
	match plan.style:
		"bloom": kind = "lamp_basket"
		"snow": kind = "lamp_snow"
	var mm := MultiMesh.new()
	mm.transform_format = MultiMesh.TRANSFORM_3D
	mm.mesh = TownKit.prop_mesh(kind)
	mm.instance_count = plan.lamps.size()
	var body := _props_body()
	var y := plan.y
	var lit := 0
	for i in plan.lamps.size():
		var l: Dictionary = plan.lamps[i]
		var p: Vector2 = l.p
		var gy := WorldGen.height(p.x, p.y)
		mm.set_instance_transform(i, Transform3D(Basis(Vector3.UP, float(l.yaw)), Vector3(p.x, gy, p.y)))
		_cyl_collider(body, Vector3(p.x, gy, p.y), 0.15, 3.5)
		# real light only on the lamps of the main square (cheap on the web)
		if p.length() < plan.plaza and lit < 8:
			var o := OmniLight3D.new()
			o.light_color = Color(1.0, 0.75, 0.45)
			o.omni_range = 11.0
			o.light_energy = 0.0
			o.shadow_enabled = false
			o.distance_fade_enabled = true
			o.distance_fade_begin = 90.0
			o.distance_fade_length = 30.0
			o.position = Vector3(p.x, gy + 4.1, p.y)
			add_child(o)
			_lights.append(o)
			lit += 1
	var mmi := MultiMeshInstance3D.new()
	mmi.multimesh = mm
	mmi.name = "Lamps"
	add_child(mmi)


func _build_benches() -> void:
	if plan.benches.is_empty():
		return
	var mm := MultiMesh.new()
	mm.transform_format = MultiMesh.TRANSFORM_3D
	mm.mesh = TownKit.prop_mesh("bench")
	mm.instance_count = plan.benches.size()
	for i in plan.benches.size():
		var b: Dictionary = plan.benches[i]
		var p: Vector2 = b.p
		mm.set_instance_transform(i, Transform3D(Basis(Vector3.UP, float(b.yaw)), Vector3(p.x, WorldGen.height(p.x, p.y), p.y)))
	var mmi := MultiMeshInstance3D.new()
	mmi.multimesh = mm
	add_child(mmi)


func _build_water() -> void:
	if water_mat == null:
		return
	var y := plan.y
	var centre := String(plan.t.get("centre", ""))
	if centre == "heart_fountain" or (centre == "oasis"):
		var st := SurfaceTool.new()
		st.begin(Mesh.PRIMITIVE_TRIANGLES)
		var pts: PackedVector2Array
		var wy: float
		var cen := Vector2.ZERO
		if centre == "heart_fountain":
			pts = heart_points(0.55)
			wy = y + 0.6
			cen = Vector2(0, -0.5)
		else:
			pts = PackedVector2Array()
			for i in 40:
				var a := TAU * i / 40.0
				pts.append(Vector2(cos(a), sin(a)) * (float(plan.pond.r) + 2.2))
			wy = y - 0.45
		st.set_color(Color(1, 1, 1, 1))
		st.set_normal(Vector3.UP)
		for i in pts.size():
			var j := (i + 1) % pts.size()
			st.add_vertex(Vector3(cen.x, wy, cen.y))
			st.add_vertex(Vector3(pts[j].x, wy, pts[j].y))
			st.add_vertex(Vector3(pts[i].x, wy, pts[i].y))
		var mi := MeshInstance3D.new()
		mi.mesh = st.commit()
		var wm := water_mat.duplicate() as ShaderMaterial
		if centre == "heart_fountain":
			wm.set_shader_parameter("shallow", Color(0.35, 0.62, 0.68))
			wm.set_shader_parameter("deep", Color(0.2, 0.45, 0.55))
		else:
			wm.set_shader_parameter("shallow", Color(0.2, 0.5, 0.45))
			wm.set_shader_parameter("deep", Color(0.05, 0.2, 0.22))
		mi.material_override = wm
		mi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
		add_child(mi)
	if not plan.stream.is_empty():
		# a ribbon of water along the village stream
		var st := SurfaceTool.new()
		st.begin(Mesh.PRIMITIVE_TRIANGLES)
		var hw := plan.stream_half + 1.5
		var samples := []
		for i in plan.stream.size() - 1:
			var a := plan.stream[i]
			var b := plan.stream[i + 1]
			var n := int(a.distance_to(b) / 4.0) + 1
			for k2 in n:
				samples.append(a.lerp(b, float(k2) / n))
		samples.append(plan.stream[plan.stream.size() - 1])
		for i in samples.size() - 1:
			var a: Vector2 = samples[i]
			var b: Vector2 = samples[i + 1]
			var side := (b - a).normalized().orthogonal() * hw
			var ya := WorldGen.base_height(a.x, a.y) - plan.stream_depth + 1.1
			var yb := WorldGen.base_height(b.x, b.y) - plan.stream_depth + 1.1
			var al := 1.0 if a.length() < 1500.0 else 0.0
			st.set_color(Color(1, 1, 1, al))
			st.set_normal(Vector3.UP)
			var a0 := Vector3(a.x + side.x, ya, a.y + side.y)
			var a1 := Vector3(a.x - side.x, ya, a.y - side.y)
			var b0 := Vector3(b.x + side.x, yb, b.y + side.y)
			var b1 := Vector3(b.x - side.x, yb, b.y - side.y)
			st.add_vertex(a0); st.add_vertex(b1); st.add_vertex(a1)
			st.add_vertex(a0); st.add_vertex(b0); st.add_vertex(b1)
		var mi := MeshInstance3D.new()
		mi.mesh = st.commit()
		mi.material_override = water_mat
		mi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
		add_child(mi)


func _build_smoke(chimneys: Array) -> void:
	if not plan.style in ["snow", "rainy"]:
		return
	chimneys.sort_custom(func(a, b): return Vector2(a.x, a.z).length() < Vector2(b.x, b.z).length())
	for i in mini(10, chimneys.size()):
		var p := _particles(14, 7.0, Color(0.85, 0.85, 0.88, 0.22), 1.1)
		var m := p.process_material as ParticleProcessMaterial
		m.direction = Vector3(0.2, 1, 0.1)
		m.spread = 12.0
		m.initial_velocity_min = 0.6
		m.initial_velocity_max = 1.0
		m.gravity = Vector3(0.25, 0.15, 0.05)
		m.scale_min = 0.8
		m.scale_max = 2.2
		var curve := CurveTexture.new()
		var c := Curve.new()
		c.add_point(Vector2(0, 0.4))
		c.add_point(Vector2(1, 1.6))
		curve.curve = c
		m.scale_curve = curve
		var g := GradientTexture1D.new()
		var gr := Gradient.new()
		gr.set_color(0, Color(1, 1, 1, 0.7))
		gr.set_color(1, Color(1, 1, 1, 0.0))
		g.gradient = gr
		m.color_ramp = g
		p.visibility_aabb = AABB(Vector3(-8, -2, -8), Vector3(16, 20, 16))
		var qm := (p.draw_pass_1 as QuadMesh).material as StandardMaterial3D
		qm.shading_mode = BaseMaterial3D.SHADING_MODE_PER_PIXEL
		qm.vertex_color_use_as_albedo = true
		var soft := GradientTexture2D.new()
		var sg := Gradient.new()
		sg.set_color(0, Color(1, 1, 1, 1))
		sg.set_color(1, Color(1, 1, 1, 0))
		soft.gradient = sg
		soft.fill = GradientTexture2D.FILL_RADIAL
		soft.fill_from = Vector2(0.5, 0.5)
		soft.fill_to = Vector2(1.0, 0.5)
		qm.albedo_texture = soft
		(p.draw_pass_1 as QuadMesh).size = Vector2(1.1, 1.1)
		p.position = chimneys[i]
		add_child(p)
		_smoke.append(p)


func _process(delta: float) -> void:
	if plan == null:
		return
	var night := 0.0
	if Game.main and Game.main.atmosphere:
		night = Game.main.atmosphere.night_amount
	if absf(night - TownKit.night) > 0.01:
		TownKit.set_night(night)
		for l in _lights:
			l.light_energy = night * 2.2
	if _wheel:
		var s := _wheel.get_node("Spin") as Node3D
		s.rotation.x += delta * 0.6
