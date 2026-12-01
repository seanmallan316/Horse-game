extends Node3D
## Streams detailed terrain chunks around the focus point and draws one coarse
## mesh of the whole map (including the mountain ring) behind them.

const CHUNK := 64.0
var view_chunks := 11            # Chebyshev radius in chunks (~700 m)
var builds_per_frame := 2

var material: ShaderMaterial
var far_material: ShaderMaterial
var water_material: ShaderMaterial
var focus := Vector3.ZERO

var _chunks := {}                 # Vector2i -> {node, lod}
var _queue: Array = []            # [Vector2i, lod]
var _center := Vector2i(999999, 999999)
var _far: MeshInstance3D


func setup(mat: ShaderMaterial, quality: int, water_mat: ShaderMaterial = null) -> void:
	material = mat
	water_material = water_mat
	far_material = mat.duplicate()
	if quality == 0:
		view_chunks = 7
		builds_per_frame = 1
	_build_far()


func _build_far() -> void:
	var half := 4096.0
	var res := 192 if (Game.quality == 0 or OS.has_feature("web")) else 320
	var mesh := build_patch(-half, -half, half * 2.0, res, 0.0)
	_far = MeshInstance3D.new()
	_far.mesh = mesh
	_far.material_override = far_material
	far_material.set_shader_parameter("hole_radius", view_chunks * CHUNK - 8.0)
	far_material.set_shader_parameter("sink", 3.0)
	_far.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	_far.extra_cull_margin = 500.0
	add_child(_far)


func lod_for(dist_chunks: int) -> int:
	if dist_chunks <= 2:
		return 32
	if dist_chunks <= 5:
		return 16
	return 8


func update_focus(p: Vector3, immediate := false) -> void:
	focus = p
	far_material.set_shader_parameter("focus", p)
	var c := Vector2i(floori(p.x / CHUNK), floori(p.z / CHUNK))
	if c != _center:
		_center = c
		_replan()
	var n := 60 if immediate else builds_per_frame
	while n > 0 and not _queue.is_empty():
		var job = _queue.pop_front()
		_build_chunk(job[0], job[1])
		n -= 1
	# only cut the far mesh where detailed chunks already exist
	var covered := view_chunks * CHUNK - 8.0
	for job in _queue:
		if not _chunks.has(job[0]):
			var d: Vector2i = job[0] - _center
			covered = minf(covered, (maxi(absi(d.x), absi(d.y)) - 1) * CHUNK)
			break
	far_material.set_shader_parameter("hole_radius", maxf(covered, 1.0))


func _replan() -> void:
	var wanted := {}
	for dx in range(-view_chunks, view_chunks + 1):
		for dz in range(-view_chunks, view_chunks + 1):
			var k := Vector2i(_center.x + dx, _center.y + dz)
			wanted[k] = lod_for(maxi(absi(dx), absi(dz)))
	for k in _chunks.keys():
		if not wanted.has(k):
			_chunks[k].node.queue_free()
			_chunks.erase(k)
	_queue.clear()
	var keys := wanted.keys()
	keys.sort_custom(func(a, b): return (a - _center).length_squared() < (b - _center).length_squared())
	for k in keys:
		if not _chunks.has(k) or _chunks[k].lod != wanted[k]:
			_queue.append([k, wanted[k]])


func _build_chunk(k: Vector2i, lod: int) -> void:
	var ox := k.x * CHUNK
	var oz := k.y * CHUNK
	var mi := MeshInstance3D.new()
	mi.mesh = build_patch(ox, oz, CHUNK, lod, 4.0)
	mi.material_override = material
	if lod < 16:
		mi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	add_child(mi)
	if lod == 32:
		mi.add_child(_make_collision(mi.mesh, ox, oz, lod))
	if WorldGen.water_enabled and water_material and lod >= 16:
		var w := _make_water(ox, oz, lod / 2)
		if w:
			mi.add_child(w)
	if _chunks.has(k):
		_chunks[k].node.queue_free()
	_chunks[k] = {"node": mi, "lod": lod}


## Jolt-friendly heightfield collider built from the visual mesh's own vertices.
func _make_collision(mesh: ArrayMesh, ox: float, oz: float, res: int) -> StaticBody3D:
	var step := CHUNK / res
	var verts: PackedVector3Array = mesh.surface_get_arrays(0)[Mesh.ARRAY_VERTEX]
	var vn := res + 1
	var data := PackedFloat32Array()
	data.resize(vn * vn)
	for i in vn * vn:
		data[i] = verts[i].y / step
	var shape := HeightMapShape3D.new()
	shape.map_width = vn
	shape.map_depth = vn
	shape.map_data = data
	var body := StaticBody3D.new()
	body.collision_layer = 1
	var cs := CollisionShape3D.new()
	cs.shape = shape
	body.add_child(cs)
	body.scale = Vector3.ONE * step
	body.position = Vector3(ox + CHUNK * 0.5, 0.0, oz + CHUNK * 0.5)
	return body


func _make_water(ox: float, oz: float, res: int) -> MeshInstance3D:
	var step := CHUNK / res
	var vn := res + 1
	var verts := PackedVector3Array()
	var cols := PackedColorArray()
	var idx := PackedInt32Array()
	var any := false
	for j in vn:
		for i in vn:
			var x := ox + i * step
			var z := oz + j * step
			var m := WorldGen.river_mask(x, z)
			if m > 0.25:
				any = true
			verts.append(Vector3(x, WorldGen.base_height(x, z) - WorldGen._river_depth + 1.3, z))
			cols.append(Color(1, 1, 1, m))
	if not any:
		return null
	for j in res:
		for i in res:
			var v0 := j * vn + i
			idx.append_array([v0, v0 + 1, v0 + vn, v0 + 1, v0 + vn + 1, v0 + vn])
	var arr := []
	arr.resize(Mesh.ARRAY_MAX)
	arr[Mesh.ARRAY_VERTEX] = verts
	arr[Mesh.ARRAY_COLOR] = cols
	arr[Mesh.ARRAY_INDEX] = idx
	var m := ArrayMesh.new()
	m.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, arr)
	var mi := MeshInstance3D.new()
	mi.mesh = m
	mi.material_override = water_material
	mi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	return mi


## Removes every chunk (used when travelling to another realm).
func reset() -> void:
	for k in _chunks.keys():
		_chunks[k].node.queue_free()
	_chunks.clear()
	_queue.clear()
	_center = Vector2i(999999, 999999)
	if _far:
		_far.queue_free()
	_build_far()


## Builds a res x res grid patch in world coordinates with optional skirts.
static func build_patch(ox: float, oz: float, size: float, res: int, skirt: float) -> ArrayMesh:
	var step := size / res
	var n := res + 3  # one extra ring for normals
	var hs := PackedFloat32Array()
	hs.resize(n * n)
	for j in n:
		var z := oz + (j - 1) * step
		for i in n:
			hs[j * n + i] = WorldGen.height(ox + (i - 1) * step, z)
	var verts := PackedVector3Array()
	var norms := PackedVector3Array()
	var idx := PackedInt32Array()
	var vn := res + 1
	verts.resize(vn * vn)
	norms.resize(vn * vn)
	for j in vn:
		for i in vn:
			var a := (j + 1) * n + (i + 1)
			var h := hs[a]
			verts[j * vn + i] = Vector3(ox + i * step, h, oz + j * step)
			var nx := hs[a - 1] - hs[a + 1]
			var nz := hs[a - n] - hs[a + n]
			norms[j * vn + i] = Vector3(nx, 2.0 * step, nz).normalized()
	for j in res:
		for i in res:
			var v0 := j * vn + i
			var v1 := v0 + 1
			var v2 := v0 + vn
			var v3 := v2 + 1
			idx.append_array([v0, v1, v2, v1, v3, v2])
	if skirt > 0.0:
		var ring: Array[int] = []
		for i in vn: ring.append(i)                       # top edge
		for j in range(1, vn): ring.append(j * vn + res)  # right edge
		for i in range(res - 1, -1, -1): ring.append(res * vn + i)  # bottom edge
		for j in range(res - 1, 0, -1): ring.append(j * vn)          # left edge
		ring.append(0)
		var base := verts.size()
		for r in ring:
			verts.append(verts[r] - Vector3(0, skirt, 0))
			norms.append(norms[r])
		for s in range(ring.size() - 1):
			var a := ring[s]
			var b := ring[s + 1]
			var c := base + s
			var d := base + s + 1
			idx.append_array([a, c, b, b, c, d, a, b, c, b, d, c])
	var arr := []
	arr.resize(Mesh.ARRAY_MAX)
	arr[Mesh.ARRAY_VERTEX] = verts
	arr[Mesh.ARRAY_NORMAL] = norms
	arr[Mesh.ARRAY_INDEX] = idx
	var m := ArrayMesh.new()
	m.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, arr)
	return m
