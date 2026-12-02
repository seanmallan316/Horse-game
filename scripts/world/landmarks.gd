class_name Landmarks
extends Node3D
## Builds every point of interest in the current realm and answers "what can the
## player interact with here?". Rebuilt whenever the realm changes.

var items := []           # [{poi, node, radius, prompt}]
var circle_stones: Array[MeshInstance3D] = []
var circle_light: OmniLight3D
var circle_beam: MeshInstance3D
var _stone_mat: StandardMaterial3D
var _wood_mat: StandardMaterial3D
var _glow_mats := {}
var _herd_horses: Array[Horse] = []
var _t := 0.0


func build(realm: String) -> void:
	for c in get_children():
		c.queue_free()
	items.clear()
	circle_stones.clear()
	_herd_horses.clear()
	_stone_mat = StandardMaterial3D.new()
	_stone_mat.vertex_color_use_as_albedo = true
	_stone_mat.roughness = 0.92
	_wood_mat = StandardMaterial3D.new()
	_wood_mat.albedo_color = Color(0.32, 0.2, 0.11)
	_wood_mat.roughness = 0.85
	var rock_tint := Color(0.33, 0.32, 0.30)
	if realm == "dry_sandy_town":
		rock_tint = Color(0.5, 0.28, 0.18)
	for p in Worlds.pois(realm):
		var pos := Vector3(p.p.x, WorldGen.height(p.p.x, p.p.y), p.p.y)
		p.pos = pos
		match p.type:
			"stable": _stable(p, pos)
			"npc": _npc(p, pos)
			"ruin": _ruin(p, pos, rock_tint)
			"lore": _lore_stone(p, pos, rock_tint)
			"shard": _shard(p, pos)
			"gate": _gate(p, pos, rock_tint)
			"circle": _circle(p, pos)
			"herd": _herd(p, pos)
	for race in Races.races_for(realm):
		_race_banner(race)
	refresh()


func _add(node: Node3D, pos: Vector3) -> Node3D:
	add_child(node)
	node.global_position = pos
	return node


func _box(size: Vector3, mat: Material, pos: Vector3, rot := Vector3.ZERO, parent: Node3D = null) -> MeshInstance3D:
	var m := MeshInstance3D.new()
	var b := BoxMesh.new()
	b.size = size
	m.mesh = b
	m.material_override = mat
	m.position = pos
	m.rotation = rot
	(parent if parent else self).add_child(m)
	return m


func _glow(col: Color, energy: float) -> StandardMaterial3D:
	var key := "%s%.2f" % [col.to_html(), energy]
	if _glow_mats.has(key):
		return _glow_mats[key]
	var m := StandardMaterial3D.new()
	m.albedo_color = col
	m.emission_enabled = true
	m.emission = col
	m.emission_energy_multiplier = energy
	_glow_mats[key] = m
	return m


## The stable yard: a timber stable with half-doors, a tiled roof, hay, a
## trough and a railed paddock, all in the town's photographed materials.
func _stable(p: Dictionary, pos: Vector3) -> void:
	var root := Node3D.new()
	_add(root, pos)
	var yaw := atan2(-pos.x, -pos.z)    # doors face the middle of town
	root.rotation.y = yaw
	var k := TownKit.new()
	k.ground_y = pos.y
	k.push(Transform3D(Basis.IDENTITY, Vector3(0, 0, 0)))
	k.ground_y = 0.0
	var w := 13.0
	var d := 6.5
	var H := 3.3
	var wood := Color(0.62, 0.45, 0.32)
	var style := WorldGen.town.style if WorldGen.town else "bloom"
	k.box("stone", Vector3(0, 0.2, 0), Vector3(w + 0.2, 0.4, d + 0.2), Color(0.8, 0.78, 0.75), 0b110111)
	k.box("wood", Vector3(0, (0.4 + H) * 0.5, 0), Vector3(w, H - 0.4, d), wood, 0b110011)
	for i in 4:
		var x := -w * 0.5 + w * (i + 0.5) / 4.0
		# stall half-doors with a dark opening above
		k.box("flat", Vector3(x, 2.0, d * 0.5 + 0.01), Vector3(1.6, 1.0, 0.02), Color(0.05, 0.04, 0.03), 0b010000)
		k.box("wood", Vector3(x, 0.95, d * 0.5 + 0.05), Vector3(1.6, 1.3, 0.08), Color(0.55, 0.22, 0.16), 0b011111)
		k.push(Transform3D(Basis.IDENTITY, Vector3(0, 0, d * 0.5)))
		k.frame("flat", x, 0.4, 1.6, 2.1, 0.14, 0.12, Color(0.95, 0.93, 0.88))
		# a cross brace on each door
		k.obox("flat", Transform3D(Basis(Vector3(0, 0, 1), 0.68), Vector3(x, 0.95, 0.1)), Vector3(0.1, 1.55, 0.04), Color(0.95, 0.93, 0.88))
		k.pop()
	var roof_key := "roof_slate" if style in ["snow", "rainy"] else "roof_tile"
	var yr := k._gable_roof(w, d, H, deg_to_rad(30.0), 0.9, 0.4, roof_key, "wood", Color(1, 1, 1), Color(0.55, 0.42, 0.3), style == "snow")
	k._gable_ends("wood", w, d, H, yr, wood)
	# a little cupola with a weather vane
	k.box("wood", Vector3(0, yr + 0.5, 0), Vector3(1.2, 1.0, 1.2), Color(0.95, 0.93, 0.88))
	k._hip_roof(1.2, 1.2, yr + 1.0, deg_to_rad(40.0), 0.2, roof_key, "wood", Color(1, 1, 1), Color(0.55, 0.42, 0.3))
	k.cyl("metal", Vector3(0, yr + 1.6, 0), 0.03, 0.03, 1.0, 5, Color(0.2, 0.2, 0.2))
	k.obox("metal", Transform3D(Basis.IDENTITY, Vector3(0.15, yr + 2.45, 0)), Vector3(0.7, 0.25, 0.03), Color(0.2, 0.2, 0.2))
	# hay bales and a trough out front
	for i in 3:
		k.box("flat", Vector3(-w * 0.5 + 0.8 + i * 1.2, 0.3, d * 0.5 + 1.6), Vector3(1.1, 0.55, 0.6), Color(0.78, 0.66, 0.35))
	k.box("flat", Vector3(-w * 0.5 + 1.4, 0.85, d * 0.5 + 1.6), Vector3(1.1, 0.55, 0.6), Color(0.74, 0.62, 0.32))
	k.box("wood", Vector3(w * 0.5 - 1.6, 0.35, d * 0.5 + 1.4), Vector3(2.2, 0.7, 0.7), Color(0.45, 0.32, 0.22))
	k.box("flat", Vector3(w * 0.5 - 1.6, 0.66, d * 0.5 + 1.4), Vector3(2.0, 0.02, 0.5), Color(0.2, 0.35, 0.4), 0b000100)
	# paddock to one side: posts and two rails
	var px := -w * 0.5 - 9.0
	var corners := [Vector2(px - 7, -6), Vector2(px + 7, -6), Vector2(px + 7, 8), Vector2(px - 7, 8)]
	for i in 4:
		var a: Vector2 = corners[i]
		var b: Vector2 = corners[(i + 1) % 4]
		var n := int(a.distance_to(b) / 2.4)
		for j in n + 1:
			var q := a.lerp(b, float(j) / n)
			k.box("wood", Vector3(q.x, 0.65, q.y), Vector3(0.16, 1.3, 0.16), wood * 0.9)
		var mid := (a + b) * 0.5
		var ang := atan2(b.y - a.y, b.x - a.x)
		for ry in [0.6, 1.1]:
			k.obox("wood", Transform3D(Basis(Vector3.UP, -ang), Vector3(mid.x, ry, mid.y)), Vector3(a.distance_to(b), 0.1, 0.07), wood)
	k.pop()
	var mi := MeshInstance3D.new()
	mi.mesh = k.commit()
	root.add_child(mi)
	var body := StaticBody3D.new()
	var cs := CollisionShape3D.new()
	var bs := BoxShape3D.new()
	bs.size = Vector3(w, H, d)
	cs.shape = bs
	cs.position = Vector3(0, H * 0.5, 0)
	body.add_child(cs)
	root.add_child(body)
	var lamp := OmniLight3D.new()
	lamp.light_color = Color(1.0, 0.75, 0.45)
	lamp.light_energy = 1.2
	lamp.omni_range = 9.0
	lamp.position = Vector3(0, 2.8, d * 0.5 + 1.0)
	root.add_child(lamp)
	items.append({"poi": p, "node": root, "radius": 11.0, "prompt": "Stable"})


func _npc(p: Dictionary, pos: Vector3) -> void:
	var r := Rider.new()
	r.standing = true
	_add(r, pos)
	r.rotation.y = PI * 0.8
	items.append({"poi": p, "node": r, "radius": 4.0, "prompt": "Talk to " + p.name})


func _ruin(p: Dictionary, pos: Vector3, tint: Color) -> void:
	var root := Node3D.new()
	_add(root, pos)
	var rng := RandomNumberGenerator.new()
	rng.seed = hash(p.id)
	root.rotation.y = rng.randf() * TAU
	var n := rng.randi_range(6, 10)
	for i in n:
		var a := TAU * i / n
		var r := rng.randf_range(5.0, 8.0)
		var standing := rng.randf() < 0.6
		var h := rng.randf_range(2.5, 6.0) if standing else rng.randf_range(0.8, 1.6)
		var mi := MeshInstance3D.new()
		mi.mesh = MeshFactory.stone_block(Vector3(1.0, h, 1.0), rng.randi(), tint)
		mi.material_override = _stone_mat
		root.add_child(mi)
		var lp := Vector3(cos(a) * r, 0.0, sin(a) * r)
		var wp := root.global_transform * lp
		lp.y = WorldGen.height(wp.x, wp.z) - pos.y + h * 0.5 - 0.3
		mi.position = lp
		if not standing:
			mi.rotation = Vector3(rng.randf_range(1.2, 1.5), rng.randf() * TAU, 0)
		else:
			mi.rotation = Vector3(rng.randf_range(-0.12, 0.12), rng.randf() * TAU, rng.randf_range(-0.12, 0.12))
		var body := StaticBody3D.new()
		var cs := CollisionShape3D.new()
		var bs := BoxShape3D.new()
		bs.size = Vector3(1.0, h, 1.0)
		cs.shape = bs
		body.add_child(cs)
		mi.add_child(body)
	# an arch over the middle
	if rng.randf() < 0.7:
		for sx in [-1.8, 1.8]:
			var col := MeshInstance3D.new()
			col.mesh = MeshFactory.stone_block(Vector3(0.9, 5.0, 0.9), rng.randi(), tint)
			col.material_override = _stone_mat
			col.position = Vector3(sx, 2.3, 0)
			root.add_child(col)
		var lintel := MeshInstance3D.new()
		lintel.mesh = MeshFactory.stone_block(Vector3(5.2, 0.8, 1.0), rng.randi(), tint)
		lintel.material_override = _stone_mat
		lintel.position = Vector3(0, 5.1, 0)
		lintel.rotation.z = rng.randf_range(-0.05, 0.05)
		root.add_child(lintel)
	items.append({"poi": p, "node": root, "radius": 0.0, "prompt": ""})


func _lore_stone(p: Dictionary, pos: Vector3, tint: Color) -> void:
	var root := Node3D.new()
	_add(root, pos)
	var mi := MeshInstance3D.new()
	mi.mesh = MeshFactory.stone_block(Vector3(1.3, 2.2, 0.45), hash(p.id), tint * 0.9)
	mi.material_override = _stone_mat
	mi.position.y = 0.9
	root.add_child(mi)
	var glyph := _box(Vector3(0.5, 0.7, 0.05), _glow(Color(0.55, 0.85, 1.0), 2.5), Vector3(0, 1.3, 0.24), Vector3.ZERO, root)
	glyph.name = "Glyph"
	items.append({"poi": p, "node": root, "radius": 3.5, "prompt": "Read the stone"})


func _shard(p: Dictionary, pos: Vector3) -> void:
	var root := Node3D.new()
	_add(root, pos + Vector3(0, 1.3, 0))
	var mi := MeshInstance3D.new()
	var pm := PrismMesh.new()
	pm.size = Vector3(0.25, 0.6, 0.25)
	mi.mesh = pm
	mi.material_override = _glow(Color(0.65, 0.85, 1.0), 4.0)
	root.add_child(mi)
	var mi2 := MeshInstance3D.new()
	mi2.mesh = pm
	mi2.material_override = mi.material_override
	mi2.rotation.z = PI
	mi2.position.y = -0.45
	mi2.scale = Vector3(0.8, 0.6, 0.8)
	root.add_child(mi2)
	var l := OmniLight3D.new()
	l.light_color = Color(0.6, 0.8, 1.0)
	l.light_energy = 1.5
	l.omni_range = 5.0
	root.add_child(l)
	root.name = "Shard"
	items.append({"poi": p, "node": root, "radius": 2.5, "prompt": "Take the glimmer", "spin": true})


func _gate(p: Dictionary, pos: Vector3, tint: Color) -> void:
	var root := Node3D.new()
	_add(root, pos)
	root.rotation.y = float(p.get("yaw", 0.0))
	for sx in [-3.2, 3.2]:
		var col := MeshInstance3D.new()
		col.mesh = MeshFactory.stone_block(Vector3(1.4, 8.0, 1.4), hash(p.id) + int(sx), tint)
		col.material_override = _stone_mat
		col.position = Vector3(sx, 3.8, 0)
		root.add_child(col)
	var top := MeshInstance3D.new()
	top.mesh = MeshFactory.stone_block(Vector3(8.6, 1.3, 1.6), hash(p.id) + 9, tint)
	top.material_override = _stone_mat
	top.position = Vector3(0, 8.2, 0)
	root.add_child(top)
	var veil := MeshInstance3D.new()
	var q := QuadMesh.new()
	q.size = Vector2(5.0, 7.5)
	veil.mesh = q
	veil.position = Vector3(0, 3.8, 0)
	var vm := ShaderMaterial.new()
	vm.shader = preload("res://shaders/portal.gdshader")
	veil.material_override = vm
	veil.name = "Veil"
	root.add_child(veil)
	items.append({"poi": p, "node": root, "radius": 5.5, "prompt": p.name})


func _circle(p: Dictionary, pos: Vector3) -> void:
	var root := Node3D.new()
	_add(root, pos)
	var tint := Color(0.36, 0.35, 0.34)
	for i in 9:
		var a := TAU * i / 9.0
		var mi := MeshInstance3D.new()
		mi.mesh = MeshFactory.stone_block(Vector3(1.2, 4.2, 0.7), 900 + i, tint)
		var m := StandardMaterial3D.new()
		m.vertex_color_use_as_albedo = true
		m.emission_enabled = true
		m.emission = Color(0.5, 0.8, 1.0)
		m.emission_energy_multiplier = 0.0
		mi.material_override = m
		var lp := Vector3(cos(a) * 11.0, 0, sin(a) * 11.0)
		lp.y = WorldGen.height(pos.x + lp.x, pos.z + lp.z) - pos.y + 1.8
		mi.position = lp
		mi.rotation.y = -a
		root.add_child(mi)
		circle_stones.append(mi)
	var altar := MeshInstance3D.new()
	altar.mesh = MeshFactory.stone_block(Vector3(2.2, 0.9, 2.2), 999, tint * 0.8)
	altar.material_override = _stone_mat
	altar.position.y = 0.3
	root.add_child(altar)
	circle_light = OmniLight3D.new()
	circle_light.light_color = Color(0.6, 0.85, 1.0)
	circle_light.omni_range = 30.0
	circle_light.light_energy = 0.0
	circle_light.position.y = 4.0
	root.add_child(circle_light)
	circle_beam = MeshInstance3D.new()
	var cyl := CylinderMesh.new()
	cyl.top_radius = 1.2
	cyl.bottom_radius = 1.6
	cyl.height = 300.0
	circle_beam.mesh = cyl
	var bm := StandardMaterial3D.new()
	bm.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	bm.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	bm.albedo_color = Color(0.6, 0.85, 1.0, 0.25)
	bm.blend_mode = BaseMaterial3D.BLEND_MODE_ADD
	circle_beam.material_override = bm
	circle_beam.position.y = 150.0
	circle_beam.visible = false
	root.add_child(circle_beam)
	items.append({"poi": p, "node": root, "radius": 7.0, "prompt": "Stand in the circle"})


func _herd(p: Dictionary, pos: Vector3) -> void:
	var rng := RandomNumberGenerator.new()
	rng.seed = hash(p.id)
	var n := rng.randi_range(3, 5)
	for i in n:
		var h := HorseCatalog.generate_common(rng, Worlds.current, "%s_%d" % [p.id, i])
		var brain := WanderBrain.new()
		brain.home = pos
		var off := Vector3(rng.randf_range(-12, 12), 0, rng.randf_range(-12, 12))
		var hp := pos + off
		hp.y = WorldGen.height(hp.x, hp.z) + 0.2
		var horse := Game.spawn_horse(h, hp, rng.randf() * TAU, brain, false)
		brain.setup(horse)
		_herd_horses.append(horse)


func _race_banner(race: Dictionary) -> void:
	var start: Vector3 = race.points[0]
	var root := Node3D.new()
	_add(root, Vector3(start.x, WorldGen.height(start.x, start.z), start.z))
	var col: Color = {"sprint": Color(0.9, 0.3, 0.15), "circuit": Color(0.95, 0.75, 0.2), "checkpoint": Color(0.3, 0.6, 0.95),
		"crosscountry": Color(0.35, 0.75, 0.35), "trial": Color(0.85, 0.85, 0.9)}.get(race.type, Color.WHITE)
	_box(Vector3(0.12, 5.5, 0.12), _wood_mat, Vector3(-2.5, 2.75, 0), Vector3.ZERO, root)
	_box(Vector3(0.12, 5.5, 0.12), _wood_mat, Vector3(2.5, 2.75, 0), Vector3.ZERO, root)
	var cloth := StandardMaterial3D.new()
	cloth.albedo_color = col
	cloth.cull_mode = BaseMaterial3D.CULL_DISABLED
	_box(Vector3(5.0, 1.0, 0.04), cloth, Vector3(0, 5.0, 0), Vector3.ZERO, root)
	var pts: PackedVector3Array = race.points
	var d := pts[1] - pts[0]
	root.rotation.y = atan2(-d.x, -d.z)
	items.append({"poi": {"id": race.id, "type": "race", "name": race.name, "race": race}, "node": root, "radius": 7.0, "prompt": race.name})


## Re-applies discovered/collected state (glyph dimmed, shards hidden, gates lit).
func refresh() -> void:
	var r := SaveData.realm(Worlds.current)
	for it in items:
		var p: Dictionary = it.poi
		match p.get("type", ""):
			"lore":
				var g: MeshInstance3D = it.node.get_node("Glyph")
				g.material_override = _glow(Color(0.55, 0.85, 1.0), 0.3 if p.lore in r.lore else 2.5)
			"shard":
				var idx := int(String(p.id).right(1))
				it.node.visible = not (idx in r.fragments)
			"gate":
				var open := _gate_open(p)
				var veil: MeshInstance3D = it.node.get_node("Veil")
				(veil.material_override as ShaderMaterial).set_shader_parameter("open", 1.0 if open else 0.0)
	var glow := Lore.circle_glow()
	var lit := int(round(glow * circle_stones.size()))
	for i in circle_stones.size():
		var m := circle_stones[i].material_override as StandardMaterial3D
		m.emission_energy_multiplier = 1.6 if i < lit else 0.0
	if circle_light:
		circle_light.light_energy = glow * 1.5 + (4.0 if SaveData.state.crystal.awakened else 0.0)
		circle_beam.visible = SaveData.state.crystal.awakened and not SaveData.state.crystal.owned


func _gate_open(p: Dictionary) -> bool:
	if SaveData.state.crystal.owned:
		return true
	if String(p.id).ends_with("gate_back"):
		return true
	return Worlds.gate_requirements(Worlds.current).open


func nearest_interactable(pos: Vector3) -> Dictionary:
	var best := {}
	var bd := INF
	for it in items:
		if it.radius <= 0.0 or not is_instance_valid(it.node) or not it.node.visible:
			continue
		var d: float = Vector2(it.node.global_position.x - pos.x, it.node.global_position.z - pos.z).length()
		if d < it.radius and d < bd:
			bd = d
			best = it
	return best


func _process(delta: float) -> void:
	_t += delta
	for it in items:
		if it.get("spin", false) and is_instance_valid(it.node):
			it.node.rotation.y += delta * 1.2
			it.node.position.y += sin(_t * 2.0) * delta * 0.15


## Wild horses: drift between grazing spots, flee when a rider gallops close.
class WanderBrain:
	extends Node
	var home := Vector3.ZERO
	var target := Vector3.ZERO
	var agent: NavigationAgent3D
	var _wait := 0.0
	var _safe := Vector3.ZERO
	var _flee := 0.0

	func setup(h: Horse) -> void:
		agent = NavigationAgent3D.new()
		agent.avoidance_enabled = true
		agent.radius = 1.2
		agent.max_speed = 14.0
		h.add_child(agent)
		agent.velocity_computed.connect(func(v: Vector3): _safe = v)
		target = h.global_position

	func think(h: Horse, delta: float) -> void:
		var p := h.global_position
		var pl := Game.player
		if pl and pl.global_position.distance_to(p) < 18.0 and absf(pl.speed) > 6.0:
			_flee = 4.0
			var away := (p - pl.global_position)
			away.y = 0.0
			target = p + away.normalized() * 60.0
		_flee -= delta
		var to := target - p
		to.y = 0.0
		if to.length() < 3.0:
			_wait -= delta
			h.cmd.gait = Horse.Gait.STOP
			h.cmd.dir = Vector3.ZERO
			if _wait <= 0.0:
				_wait = randf_range(8.0, 25.0)
				target = home + Vector3(randf_range(-40, 40), 0, randf_range(-40, 40))
			return
		var dir := to.normalized()
		agent.set_velocity(dir * maxf(h.speed, 1.5))
		if _safe.length() > 0.3:
			dir = dir.lerp(_safe.normalized(), 0.5).normalized()
		h.cmd.dir = dir
		h.cmd.gait = Horse.Gait.GALLOP if _flee > 0.0 else Horse.Gait.WALK

