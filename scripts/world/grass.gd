extends Node3D
## Dense wind-blown grass in cells around the camera, one MultiMesh per cell.

const CELL := 16.0
var radius_cells := 4           # cells around the focus
var density := 9.0              # clumps per square metre at full lushness
var base_density := 9.0
var material: ShaderMaterial
var clump_mesh: ArrayMesh
var flower_mesh: ArrayMesh
var flower_mat: ShaderMaterial
var flower_density := 0.35

var _cells := {}                # Vector2i -> {node, tier}
var _queue: Array[Vector2i] = []
var _center := Vector2i(999999, 999999)
var builds_per_frame := 3
var _tiers := {}


func setup(mat: ShaderMaterial, quality: int) -> void:
	material = mat
	match quality:
		0:
			hero_density = 0.18
			radius_cells = 2
			density = 3.0
			builds_per_frame = 2
			mat.set_shader_parameter("fade_start", 20.0)
			mat.set_shader_parameter("fade_end", 34.0)
		1:
			radius_cells = 3
			density = 4.0
			mat.set_shader_parameter("fade_start", 30.0)
			mat.set_shader_parameter("fade_end", 46.0)
		_:
			radius_cells = 4
			density = 6.0
	base_density = density
	flower_mesh = _make_flower()
	flower_mat = ShaderMaterial.new()
	flower_mat.shader = preload("res://shaders/flower.gdshader")
	flower_mat.set_shader_parameter("wind_noise", mat.get_shader_parameter("wind_noise"))
	if quality == 0:
		flower_density = 0.12
	clump_mesh = _make_clump(5 if quality == 0 else 7)


func update_focus(p: Vector3, immediate := false) -> void:
	material.set_shader_parameter("player_pos", p)
	var c := Vector2i(floori(p.x / CELL), floori(p.z / CELL))
	if c != _center:
		_center = c
		var wanted := {}
		for dx in range(-radius_cells, radius_cells + 1):
			for dz in range(-radius_cells, radius_cells + 1):
				var d2 := dx * dx + dz * dz
				if d2 <= (radius_cells + 0.5) * (radius_cells + 0.5):
					wanted[Vector2i(c.x + dx, c.y + dz)] = 0 if d2 <= 5 else 1
		for k in _cells.keys():
			if not wanted.has(k):
				_cells[k].node.queue_free()
				_cells.erase(k)
		_queue.clear()
		for k in wanted.keys():
			if not _cells.has(k) or _cells[k].tier != wanted[k]:
				_queue.append(k)
		_tiers = wanted
		_queue.sort_custom(func(a, b): return (a - c).length_squared() < (b - c).length_squared())
	var n := 9999 if immediate else builds_per_frame
	while n > 0 and not _queue.is_empty():
		_build_cell(_queue.pop_front())
		n -= 1


func _build_cell(k: Vector2i) -> void:
	var ox := k.x * CELL
	var oz := k.y * CELL
	var rng := RandomNumberGenerator.new()
	rng.seed = hash(k) ^ 0x51f3
	var tier: int = _tiers.get(k, 1)
	var count := int(CELL * CELL * density * (1.0 if tier == 0 else 0.4))
	var buf := PackedFloat32Array()
	buf.resize(count * 16)
	var used := 0
	for i in count:
		var x := ox + rng.randf() * CELL
		var z := oz + rng.randf() * CELL
		var mf := WorldGen.mountain_factor(x, z)
		if mf > 0.0 and rng.randf() < mf * 0.9:
			continue
		if WorldGen.no_grass(x, z):
			continue
		var dry := WorldGen.dryness(x, z)
		var y := WorldGen.height(x, z)
		var yaw := rng.randf() * TAU
		var s := rng.randf_range(0.75, 1.25)
		var hs := lerpf(0.8, 1.15, dry) * rng.randf_range(0.7, 1.25)
		if tier == 1:
			s *= 1.35
		var c := cos(yaw) * s
		var sn := sin(yaw) * s
		var o := used * 16
		buf[o + 0] = c;   buf[o + 1] = 0.0;      buf[o + 2] = sn;  buf[o + 3] = x
		buf[o + 4] = 0.0; buf[o + 5] = s * hs;   buf[o + 6] = 0.0; buf[o + 7] = y - 0.05
		buf[o + 8] = -sn; buf[o + 9] = 0.0;      buf[o + 10] = c;  buf[o + 11] = z
		buf[o + 12] = rng.randf(); buf[o + 13] = rng.randf(); buf[o + 14] = rng.randf() * rng.randf(); buf[o + 15] = 0.0
		used += 1
	if used == 0:
		return
	if _cells.has(k):
		_cells[k].node.queue_free()
	buf.resize(used * 16)
	var mm := MultiMesh.new()
	mm.transform_format = MultiMesh.TRANSFORM_3D
	mm.use_custom_data = true
	mm.mesh = clump_mesh
	mm.instance_count = used
	mm.buffer = buf
	var mmi := MultiMeshInstance3D.new()
	mmi.multimesh = mm
	mmi.material_override = material
	mmi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	mmi.extra_cull_margin = 2.0
	add_child(mmi)
	if tier == 0 and flower_mesh:
		var fl := _flowers(k, rng)
		if fl:
			mmi.add_child(fl)
	if tier == 0 and not "--nohero" in OS.get_cmdline_user_args():
		for hero in _hero_clumps(k, rng):
			mmi.add_child(hero)
	_cells[k] = {"node": mmi, "tier": tier}


const FLOWER_COLS := [Color(0.95, 0.82, 0.18), Color(0.95, 0.95, 0.92), Color(0.62, 0.42, 0.85),
	Color(0.35, 0.5, 0.95), Color(0.95, 0.45, 0.6)]
const DESERT_COLS := [Color(0.95, 0.45, 0.12), Color(0.9, 0.2, 0.15), Color(0.98, 0.75, 0.25)]


## Patches of wildflowers: colour comes in drifts, density follows lush ground.
func _flowers(k: Vector2i, rng: RandomNumberGenerator) -> MultiMeshInstance3D:
	var ox := k.x * CELL
	var oz := k.y * CELL
	var desert: bool = WorldGen.def.get("id", "") == "dry_sandy_town"
	var n := int(CELL * CELL * flower_density * (0.25 if desert else 1.0))
	var patch_col: Color = (DESERT_COLS if desert else FLOWER_COLS)[rng.randi_range(0, (DESERT_COLS if desert else FLOWER_COLS).size() - 1)]
	var xs: Array[Transform3D] = []
	var cs: Array[Color] = []
	var cx := ox + rng.randf() * CELL
	var cz := oz + rng.randf() * CELL
	for i in n:
		var x := cx + rng.randfn(0.0, 3.5)
		var z := cz + rng.randfn(0.0, 3.5)
		if rng.randf() < 0.25:
			x = ox + rng.randf() * CELL
			z = oz + rng.randf() * CELL
		var dry := WorldGen.dryness(x, z)
		if dry > 0.7 and not desert:
			continue
		if WorldGen.mountain_factor(x, z) > 0.3 or WorldGen.water_height(x, z) != -INF or WorldGen.no_grass(x, z):
			continue
		var s := rng.randf_range(0.7, 1.2)
		xs.append(Transform3D(Basis(Vector3.UP, rng.randf() * TAU).scaled(Vector3.ONE * s), Vector3(x, WorldGen.height(x, z) - 0.02, z)))
		var c: Color = patch_col if rng.randf() < 0.8 else FLOWER_COLS[rng.randi_range(0, FLOWER_COLS.size() - 1)]
		cs.append(c)
	if xs.is_empty():
		return null
	var mm := MultiMesh.new()
	mm.transform_format = MultiMesh.TRANSFORM_3D
	mm.use_custom_data = true
	mm.mesh = flower_mesh
	mm.instance_count = xs.size()
	for i in xs.size():
		mm.set_instance_transform(i, xs[i])
		mm.set_instance_custom_data(i, cs[i])
	var mmi := MultiMeshInstance3D.new()
	mmi.multimesh = mm
	mmi.material_override = flower_mat
	mmi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	return mmi


var hero_density := 0.55     # scanned grass clumps per m² near the camera


## Photogrammetry grass clumps and flowers right around the rider, where the
## eye can tell real from fake. Grouped per variant into MultiMeshes.
func _hero_clumps(k: Vector2i, rng: RandomNumberGenerator) -> Array:
	var out := []
	if WorldGen.def.get("surface", "") == "snow":
		return out   # nothing green pokes through deep snow
	var desert: bool = WorldGen.def.get("id", "") == "dry_sandy_town"
	var sets := [["grass", hero_density * (0.35 if desert else 1.0)], ["flower", 0.03 if not desert else 0.015]]
	if WorldGen.def.get("id", "") in ["bloom_heart_city", "rainy_hills"]:
		sets.append(["lawn", hero_density * 0.6])
	var ox := k.x * CELL
	var oz := k.y * CELL
	for sd in sets:
		var vars := EnvAssets.variants(sd[0])
		if vars.is_empty():
			continue
		var sr := EnvAssets.scale_range(sd[0])
		var per := []
		for v in vars:
			per.append([])
		var n := int(CELL * CELL * float(sd[1]))
		for i in n:
			var x := ox + rng.randf() * CELL
			var z := oz + rng.randf() * CELL
			if WorldGen.mountain_factor(x, z) > 0.3 or WorldGen.water_height(x, z) != -INF or WorldGen.no_grass(x, z):
				continue
			var s := rng.randf_range(sr.x, sr.y) * lerpf(0.85, 1.2, WorldGen.dryness(x, z))
			var t := Transform3D(Basis(Vector3.UP, rng.randf() * TAU).scaled(Vector3(s, s * rng.randf_range(0.8, 1.2), s)),
				Vector3(x, WorldGen.height(x, z) - 0.03, z))
			per[rng.randi_range(0, vars.size() - 1)].append(t)
		for vi in vars.size():
			if per[vi].is_empty():
				continue
			var mm := MultiMesh.new()
			mm.transform_format = MultiMesh.TRANSFORM_3D
			mm.use_colors = true   # compatibility renderer needs instance colours for COLOR to survive
			mm.mesh = vars[vi].mesh
			mm.instance_count = per[vi].size()
			for i in per[vi].size():
				mm.set_instance_transform(i, per[vi][i])
				mm.set_instance_color(i, Color.WHITE)
			var m := MultiMeshInstance3D.new()
			m.multimesh = mm
			m.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
			m.visibility_range_end = 42.0 if sd[0] != "flower" else 60.0
			m.visibility_range_end_margin = 8.0
			m.visibility_range_fade_mode = GeometryInstance3D.VISIBILITY_RANGE_FADE_SELF
			out.append(m)
	return out


## A small flower: thin stem and a star of petals, ~35 cm tall.
static func _make_flower() -> ArrayMesh:
	var st := SurfaceTool.new()
	st.begin(Mesh.PRIMITIVE_TRIANGLES)
	var h := 0.35
	var w := 0.006
	for q in [[Vector3(-w, 0, 0), 0.0], [Vector3(w, 0, 0), 0.0], [Vector3(0, h, 0), 1.0]]:
		st.set_color(Color(0.5, 0, 0, 0.0))
		st.set_normal(Vector3.BACK)
		st.set_uv(Vector2(0.0, q[1]))
		st.add_vertex(q[0])
	var c := Vector3(0, h, 0)
	var petals := 5
	for i in petals:
		var a0 := TAU * i / petals
		var a1 := a0 + TAU / petals * 0.5
		var p0 := c + Vector3(cos(a0), 0.25, sin(a0)) * 0.035
		var p1 := c + Vector3(cos(a1), 0.4, sin(a1)) * 0.03
		for v in [c, p0, p1]:
			st.set_color(Color(1.0 if v == c else 0.5, 0, 0, 1.0))
			st.set_normal(Vector3.UP)
			st.set_uv(Vector2(1.0 if v == c else 0.75, 1.0))
			st.add_vertex(v)
	return st.commit()


## A clump of curved, tapering blades. UV.y = height fraction, COLOR.r = per-blade tint.
static func _make_clump(blades: int) -> ArrayMesh:
	var rng := RandomNumberGenerator.new()
	rng.seed = 7
	var st := SurfaceTool.new()
	st.begin(Mesh.PRIMITIVE_TRIANGLES)
	const SEG := 3
	for b in blades:
		var ang := rng.randf() * TAU
		var r := sqrt(rng.randf()) * 0.22
		var base := Vector3(cos(ang) * r, 0.0, sin(ang) * r)
		var facing := rng.randf() * TAU
		var side := Vector3(cos(facing), 0.0, sin(facing))
		var lean_dir := Vector3(-side.z, 0.0, side.x) * (1.0 if rng.randf() < 0.5 else -1.0)
		var height := rng.randf_range(0.28, 0.6)
		var width := rng.randf_range(0.025, 0.045)
		var lean := rng.randf_range(0.05, 0.3)
		var tint := rng.randf()
		var pts: Array[Vector3] = []
		var uvs: Array[float] = []
		for s in SEG + 1:
			var t := float(s) / SEG
			var center := base + Vector3(0.0, t * height, 0.0) + lean_dir * lean * t * t
			var w := width * (1.0 - t * 0.85)
			if s == SEG:
				pts.append(center); uvs.append(t)
			else:
				pts.append(center - side * w); uvs.append(t)
				pts.append(center + side * w); uvs.append(t)
		var nrm := lean_dir.cross(side).normalized()
		if nrm.y < 0.0:
			nrm = -nrm
		var col := Color(tint, 0, 0, 1)
		for s in SEG:
			var i0 := s * 2
			var quad: Array[int]
			if s < SEG - 1:
				quad = [i0, i0 + 1, i0 + 2, i0 + 1, i0 + 3, i0 + 2]
			else:
				quad = [i0, i0 + 1, i0 + 2]
			for qi in quad:
				st.set_color(col)
				st.set_normal(nrm)
				st.set_uv(Vector2(tint, uvs[qi]))
				st.add_vertex(pts[qi])
	return st.commit()
