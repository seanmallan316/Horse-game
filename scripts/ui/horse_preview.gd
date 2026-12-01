class_name HorsePreview
extends SubViewportContainer
## A small turntable stage showing one horse in 3D (used in the stable).
## Runs in its own World3D and keeps animating while the game is paused.

var horse_data: Dictionary
var _rig: HorseRig
var _pivot: Node3D


func _ready() -> void:
	process_mode = Node.PROCESS_MODE_ALWAYS
	stretch = true
	custom_minimum_size = Vector2(300, 220)
	var vp := SubViewport.new()
	vp.own_world_3d = true
	vp.transparent_bg = false
	vp.msaa_3d = Viewport.MSAA_4X
	vp.process_mode = Node.PROCESS_MODE_ALWAYS
	add_child(vp)
	var env := WorldEnvironment.new()
	var e := Environment.new()
	var sky := Sky.new()
	var psm := ProceduralSkyMaterial.new()
	psm.sky_top_color = Color(0.32, 0.36, 0.42)
	psm.sky_horizon_color = Color(0.62, 0.58, 0.52)
	psm.ground_horizon_color = Color(0.3, 0.27, 0.22)
	psm.ground_bottom_color = Color(0.12, 0.1, 0.08)
	sky.sky_material = psm
	e.background_mode = Environment.BG_SKY
	e.sky = sky
	e.ambient_light_source = Environment.AMBIENT_SOURCE_SKY
	e.tonemap_mode = Environment.TONE_MAPPER_AGX
	env.environment = e
	vp.add_child(env)
	var key := DirectionalLight3D.new()
	key.rotation_degrees = Vector3(-35, 40, 0)
	key.light_energy = 2.0
	key.shadow_enabled = true
	vp.add_child(key)
	var rim := DirectionalLight3D.new()
	rim.rotation_degrees = Vector3(-15, 200, 0)
	rim.light_energy = 1.2
	rim.light_color = Color(1.0, 0.85, 0.7)
	vp.add_child(rim)
	var floor_m := MeshInstance3D.new()
	var cyl := CylinderMesh.new()
	cyl.top_radius = 2.2
	cyl.bottom_radius = 2.3
	cyl.height = 0.08
	floor_m.mesh = cyl
	var fm := StandardMaterial3D.new()
	fm.albedo_color = Color(0.25, 0.2, 0.15)
	fm.roughness = 0.9
	floor_m.material_override = fm
	floor_m.position.y = -0.04
	vp.add_child(floor_m)
	_pivot = Node3D.new()
	vp.add_child(_pivot)
	var was_flat := WorldGen.flat
	WorldGen.flat = true
	_rig = HorseRig.new()
	_rig.process_mode = Node.PROCESS_MODE_ALWAYS
	_pivot.add_child(_rig)
	_rig.build()
	_rig.look.ik_enabled = false
	_rig.apply_look(HorseCatalog.look_of(horse_data))
	_rig.tree.process_mode = Node.PROCESS_MODE_ALWAYS
	WorldGen.flat = was_flat
	var cam := Camera3D.new()
	cam.fov = 30.0
	cam.position = Vector3(6.4, 1.45, 0.6)
	vp.add_child(cam)
	cam.look_at(Vector3(0, 1.0, 0))
	cam.current = true


func _process(delta: float) -> void:
	if _pivot:
		_pivot.rotation.y += delta * 0.35
