extends Node3D
## Dense wind-blown grass in cells around the camera, one MultiMesh per cell.

const CELL := 16.0
var radius_cells := 4           # cells around the focus
var density := 9.0              # clumps per square metre at full lushness
var base_density := 9.0
var material: ShaderMaterial
var clump_mesh: ArrayMesh

var _cells := {}                # Vector2i -> {node, tier}
var _queue: Array[Vector2i] = []
var _center := Vector2i(999999, 999999)
var builds_per_frame := 3
var _tiers := {}


func setup(mat: ShaderMaterial, quality: int) -> void:
	material = mat
	match quality:
		0:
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
	_cells[k] = {"node": mmi, "tier": tier}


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
				st.set_uv(Vector2(0.5, uvs[qi]))
				st.add_vertex(pts[qi])
	return st.commit()
