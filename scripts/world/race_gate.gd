class_name RaceGate
extends Node3D
## Checkpoint arch for races: two banner poles and a glowing ribbon.
## The next checkpoint glows gold, passed ones fade, future ones are dim.

var index := 0
var final := false
var _ribbon: MeshInstance3D
var _mat: StandardMaterial3D
var _beacon: MeshInstance3D


func _ready() -> void:
	var pole := StandardMaterial3D.new()
	pole.albedo_color = Color(0.25, 0.16, 0.09)
	for sx in [-5.5, 5.5]:
		var m := MeshInstance3D.new()
		var b := BoxMesh.new()
		b.size = Vector3(0.18, 4.5, 0.18)
		m.mesh = b
		m.material_override = pole
		add_child(m)
		m.global_position = global_position + global_basis.x * sx
		m.global_position.y = WorldGen.height(m.global_position.x, m.global_position.z) + 2.25
	_mat = StandardMaterial3D.new()
	_mat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	_mat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	_mat.cull_mode = BaseMaterial3D.CULL_DISABLED
	_ribbon = MeshInstance3D.new()
	var q := BoxMesh.new()
	q.size = Vector3(11.0, 0.5, 0.05)
	_ribbon.mesh = q
	_ribbon.material_override = _mat
	_ribbon.position.y = 4.2
	add_child(_ribbon)
	# tall beacon so the next checkpoint is visible from far away
	_beacon = MeshInstance3D.new()
	var c := CylinderMesh.new()
	c.top_radius = 0.25
	c.bottom_radius = 0.6
	c.height = 60.0
	_beacon.mesh = c
	var bm := StandardMaterial3D.new()
	bm.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	bm.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	bm.blend_mode = BaseMaterial3D.BLEND_MODE_ADD
	bm.albedo_color = Color(1.0, 0.8, 0.3, 0.35)
	_beacon.material_override = bm
	_beacon.position.y = 30.0
	add_child(_beacon)


func set_state(next: bool, passed: bool) -> void:
	if _mat == null:
		return
	var c := Color(1.0, 0.82, 0.3, 0.95) if next else (Color(0.5, 0.5, 0.5, 0.15) if passed else Color(1, 1, 1, 0.45))
	if final:
		c = Color(1.0, 1.0, 1.0, 0.95) if next else c
	_mat.albedo_color = c
	_beacon.visible = next
