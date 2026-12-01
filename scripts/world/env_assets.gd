class_name EnvAssets
## Photogrammetry assets from Poly Haven (CC0): scanned grass, shrubs, ferns,
## flowers, stones and boulders. Each source file may hold several variants side
## by side; they are split into separate meshes, re-centred on their base, and
## vegetation gets a wind-swaying version of its photographic material.

const VEG_SHADER := preload("res://shaders/veg.gdshader")

## set name -> [source asset, is_vegetation, scale range]
const SETS := {
	"grass": [["grass_medium_02", "grass_medium_01"], true, Vector2(0.9, 1.4)],
	"lawn": [["grass_bermuda_01"], true, Vector2(2.2, 3.2)],
	"shrub": [["shrub_02"], true, Vector2(0.6, 1.1)],
	"small_plant": [["shrub_03", "shrub_04"], true, Vector2(1.5, 2.6)],
	"fern": [["fern_02"], true, Vector2(0.9, 1.5)],
	"flower": [["flower_gazania", "flower_ursinia"], true, Vector2(1.0, 1.5)],
	"boulder": [["boulder_01", "rock_moss_set_01", "rock_moss_set_02"], false, Vector2(0.7, 1.8)],
	"stone": [["rock_07", "rock_09", "stone_01"], false, Vector2(4.0, 9.0)],
	"desert_boulder": [["namaqualand_boulder_02", "namaqualand_boulder_03", "namaqualand_boulder_05"], false, Vector2(0.7, 1.6)],
	"log": [["tree_stump_01", "dead_tree_trunk"], false, Vector2(0.9, 1.2)],
}

static var _cache := {}
static var wind_tex: Texture2D


## Returns an array of {mesh: Mesh, height: float, radius: float} for a set.
static func variants(set_name: String) -> Array:
	if _cache.has(set_name):
		return _cache[set_name]
	var out := []
	var def: Array = SETS[set_name]
	for src in def[0]:
		var path := "res://assets/env/%s/%s_1k.gltf" % [src, src]
		if not ResourceLoader.exists(path):
			continue
		var scene: PackedScene = load(path)
		var inst := scene.instantiate()
		for mi in inst.find_children("*", "MeshInstance3D", true, false):
			var m: MeshInstance3D = mi
			var xf := _global_in(m, inst)
			var mesh := _recentred(m.mesh, xf, def[1], src)
			if mesh:
				var aabb := mesh.get_aabb()
				out.append({"mesh": mesh, "height": aabb.size.y, "radius": maxf(aabb.size.x, aabb.size.z) * 0.5})
		inst.free()
	_cache[set_name] = out
	return out


static func scale_range(set_name: String) -> Vector2:
	return SETS[set_name][2]


static func _global_in(n: Node3D, root: Node) -> Transform3D:
	var t := n.transform
	var p := n.get_parent()
	while p and p != root and p is Node3D:
		t = (p as Node3D).transform * t
		p = p.get_parent()
	return t


## Bakes the node transform into the vertices, puts the base centre at the
## origin, and swaps vegetation materials for the wind shader.
static func _recentred(src: Mesh, xf: Transform3D, vegetation: bool, asset := "") -> ArrayMesh:
	if src == null:
		return null
	# find the bounds after transform
	var mn := Vector3(INF, INF, INF)
	var mx := -mn
	for s in src.get_surface_count():
		var verts: PackedVector3Array = src.surface_get_arrays(s)[Mesh.ARRAY_VERTEX]
		for v in verts:
			var w := xf * v
			mn = mn.min(w)
			mx = mx.max(w)
	var offset := Vector3((mn.x + mx.x) * 0.5, mn.y, (mn.z + mx.z) * 0.5)
	var height := maxf(mx.y - mn.y, 0.01)
	var out := ArrayMesh.new()
	for s in src.get_surface_count():
		var arr := src.surface_get_arrays(s)
		var verts: PackedVector3Array = arr[Mesh.ARRAY_VERTEX]
		var nrm = arr[Mesh.ARRAY_NORMAL]
		var tan = arr[Mesh.ARRAY_TANGENT]
		var basis := xf.basis
		for i in verts.size():
			verts[i] = xf * verts[i] - offset
		arr[Mesh.ARRAY_VERTEX] = verts
		if nrm:
			var n2: PackedVector3Array = nrm
			for i in n2.size():
				n2[i] = (basis * n2[i]).normalized()
			arr[Mesh.ARRAY_NORMAL] = n2
		if tan:
			var t2: PackedFloat32Array = tan
			for i in t2.size() / 4:
				var tv := (basis * Vector3(t2[i * 4], t2[i * 4 + 1], t2[i * 4 + 2])).normalized()
				t2[i * 4] = tv.x
				t2[i * 4 + 1] = tv.y
				t2[i * 4 + 2] = tv.z
			arr[Mesh.ARRAY_TANGENT] = t2
		# sway weight for the wind: 0 at the base, 1 at the top
		if vegetation:
			var cols := PackedColorArray()
			cols.resize(verts.size())
			for i in verts.size():
				var w := clampf(verts[i].y / height, 0.0, 1.0)
				cols[i] = Color(1, 1, 1, w * w)
			arr[Mesh.ARRAY_COLOR] = cols
		out.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, arr)
		var mat := src.surface_get_material(s)
		if vegetation and mat is StandardMaterial3D:
			out.surface_set_material(s, _veg_material(mat as StandardMaterial3D, asset))
		else:
			out.surface_set_material(s, mat)
	return out


static var _veg_mats := {}
static func _veg_material(sm: StandardMaterial3D, asset: String) -> ShaderMaterial:
	if _veg_mats.has(sm):
		return _veg_mats[sm]
	var m := ShaderMaterial.new()
	m.shader = VEG_SHADER
	var ap := "res://assets/env/%s/textures/%s_alpha_1k.jpg" % [asset, asset]
	if ResourceLoader.exists(ap):
		m.set_shader_parameter("alpha_tex", load(ap))
		m.set_shader_parameter("use_alpha", true)
	m.set_shader_parameter("albedo_tex", sm.albedo_texture)
	if wind_tex:
		m.set_shader_parameter("wind_noise", wind_tex)
	m.set_shader_parameter("normal_tex", sm.normal_texture)
	m.set_shader_parameter("arm_tex", sm.roughness_texture if sm.roughness_texture else sm.ao_texture)
	m.set_shader_parameter("alpha_cut", sm.alpha_scissor_threshold if sm.transparency == BaseMaterial3D.TRANSPARENCY_ALPHA_SCISSOR else 0.5)
	_veg_mats[sm] = m
	return m
