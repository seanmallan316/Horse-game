class_name Birds
extends Node3D
## Ambient wildlife overhead: loose flocks wheeling over the land.
## One MultiMesh, wing flapping done in the vertex shader.

const FLOCKS := 4
const PER_FLOCK := 9
var _mm: MultiMesh
var _centers: Array[Vector3] = []
var _phase: Array[float] = []
var _t := 0.0


func _ready() -> void:
	var st := SurfaceTool.new()
	st.begin(Mesh.PRIMITIVE_TRIANGLES)
	# body + two wings; COLOR.r = 1 on wing tips so the shader can flap them
	var pts := [
		[Vector3(0, 0, -0.25), 0.0], [Vector3(-0.07, 0, 0.2), 0.0], [Vector3(0.07, 0, 0.2), 0.0],
		[Vector3(0, 0, -0.05), 0.0], [Vector3(-0.75, 0.05, 0.12), 1.0], [Vector3(0, 0, 0.12), 0.0],
		[Vector3(0, 0, -0.05), 0.0], [Vector3(0, 0, 0.12), 0.0], [Vector3(0.75, 0.05, 0.12), 1.0],
	]
	for p in pts:
		st.set_color(Color(p[1], 0, 0))
		st.set_normal(Vector3.UP)
		st.add_vertex(p[0])
	var mesh := st.commit()
	var mat := ShaderMaterial.new()
	var sh := Shader.new()
	sh.code = """
shader_type spatial;
render_mode cull_disabled, unshaded;
void vertex() {
	float ph = INSTANCE_CUSTOM.x * 6.28;
	VERTEX.y += COLOR.r * sin(TIME * 9.0 + ph) * 0.45 * abs(VERTEX.x);
}
void fragment() { ALBEDO = vec3(0.06, 0.06, 0.07); }
"""
	mat.shader = sh
	_mm = MultiMesh.new()
	_mm.transform_format = MultiMesh.TRANSFORM_3D
	_mm.use_custom_data = true
	_mm.use_colors = true
	_mm.mesh = mesh
	_mm.instance_count = FLOCKS * PER_FLOCK
	for i in _mm.instance_count:
		_mm.set_instance_custom_data(i, Color(randf(), 0, 0, 0))
		_mm.set_instance_color(i, Color.WHITE)
	var mmi := MultiMeshInstance3D.new()
	mmi.multimesh = _mm
	mmi.material_override = mat
	mmi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	mmi.extra_cull_margin = 2000.0
	mmi.physics_interpolation_mode = Node.PHYSICS_INTERPOLATION_MODE_OFF
	add_child(mmi)
	for f in FLOCKS:
		_centers.append(Vector3(randf_range(-600, 600), 0, randf_range(-600, 600)))
		_phase.append(randf() * TAU)


func _process(delta: float) -> void:
	_t += delta
	var focus := Game.player.global_position if Game.player else Vector3.ZERO
	for f in FLOCKS:
		var c := _centers[f]
		if c.distance_to(Vector3(focus.x, 0, focus.z)) > 900.0:
			c = Vector3(focus.x + randf_range(-400, 400), 0, focus.z + randf_range(-400, 400))
			_centers[f] = c
		var a := _t * 0.12 + _phase[f]
		var lead := c + Vector3(cos(a) * 90.0, 0, sin(a) * 90.0)
		lead.y = WorldGen.height(lead.x, lead.z) + 55.0 + sin(_t * 0.3 + f) * 10.0
		var dir := Vector3(-sin(a), 0, cos(a))
		for b in PER_FLOCK:
			var i := f * PER_FLOCK + b
			var side: float = float(b % 2 * 2 - 1) * ceil(b / 2.0)
			var off: Vector3 = Vector3(dir.z, 0, -dir.x) * side * 2.2 - dir * absf(side) * 2.0
			off += Vector3(sin(_t * 0.7 + i), sin(_t * 0.9 + i * 1.3) * 0.6, cos(_t * 0.6 + i)) * 1.2
			var basis := Basis.looking_at(dir, Vector3.UP).scaled(Vector3.ONE * 1.4)
			_mm.set_instance_transform(i, Transform3D(basis, lead + off))
