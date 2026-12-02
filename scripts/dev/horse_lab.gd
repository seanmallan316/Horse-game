extends Node3D
## Dev scene: renders a horse from the side at fixed animation times.
## godot --path . res://scenes/dev/horse_lab.tscn -- --speed=7.5 --out=/tmp/x --n=8 [--look=pattern]

func _ready() -> void:
	WorldGen.flat = true
	var args := {}
	for a in OS.get_cmdline_user_args():
		var kv := a.trim_prefix("--").split("=")
		args[kv[0]] = kv[1] if kv.size() > 1 else "1"
	var env := WorldEnvironment.new()
	var e := Environment.new()
	var sky := Sky.new()
	var psm := ProceduralSkyMaterial.new()
	psm.sky_top_color = Color(0.25, 0.45, 0.8)
	psm.sky_horizon_color = Color(0.7, 0.78, 0.88)
	psm.ground_bottom_color = Color(0.2, 0.25, 0.15)
	psm.ground_horizon_color = Color(0.5, 0.55, 0.45)
	sky.sky_material = psm
	e.background_mode = Environment.BG_SKY
	e.sky = sky
	e.ambient_light_source = Environment.AMBIENT_SOURCE_SKY
	e.reflected_light_source = Environment.REFLECTION_SOURCE_SKY
	e.tonemap_mode = Environment.TONE_MAPPER_AGX
	env.environment = e
	add_child(env)
	var sun := DirectionalLight3D.new()
	sun.rotation_degrees = Vector3(-35, 60, 0)
	sun.light_energy = 2.0
	sun.shadow_enabled = true
	add_child(sun)
	var ground := MeshInstance3D.new()
	var pm := PlaneMesh.new()
	pm.size = Vector2(40, 40)
	ground.mesh = pm
	var gm := StandardMaterial3D.new()
	gm.albedo_color = Color(0.25, 0.32, 0.15)
	ground.material_override = gm
	add_child(ground)
	# grid lines every metre to judge hoof slip
	for i in range(-10, 11):
		var l := MeshInstance3D.new()
		var bm := BoxMesh.new()
		bm.size = Vector3(0.02, 0.01, 40)
		l.mesh = bm
		l.position = Vector3(0, 0.005, 0)
		l.rotation_degrees.y = 90
		l.position.z = i
		var lm := StandardMaterial3D.new()
		lm.albedo_color = Color(0.1, 0.1, 0.1)
		l.material_override = lm
		add_child(l)
	var looks := HorseCatalog.templates()
	looks.append(HorseCatalog.featherwing_horse())   # last index: Prismara
	var li := int(args.get("look", "0"))
	var horse := Horse.new()
	add_child(horse)
	horse.set_physics_process(false)
	horse.set_horse(HorseCatalog.instance_of(looks[li % looks.size()], "lab"))
	var rig := horse.rig
	if args.has("debugcoat"):
		rig.coat_mat.set_shader_parameter("debug_view", 1)
	var speed := float(args.get("speed", "0"))
	horse.speed = speed
	rig.speed = speed
	if args.has("rider"):
		var rd := Rider.new()
		rd.horse = horse
		horse.add_child(rd)
	var cam := Camera3D.new()
	add_child(cam)
	var view: String = args.get("view", "side")
	if view == "side":
		cam.position = Vector3(5.5, 1.1, 0.0)
		cam.look_at(Vector3(0, 0.95, 0))
	elif view == "close":
		cam.position = Vector3(2.3, 1.45, -0.6)
		cam.look_at(Vector3(0, 1.25, -0.45))
	elif view == "legs":
		cam.position = Vector3(2.6, 0.45, -0.2)
		cam.look_at(Vector3(0, 0.35, -0.2))
	elif view == "head":
		cam.position = Vector3(1.3, 1.75, -2.0)
		cam.look_at(Vector3(0, 1.55, -1.15))
	elif view == "front":
		cam.position = Vector3(2.5, 1.8, -5.0)
		cam.look_at(Vector3(0, 1.0, 0))
	else:
		cam.position = Vector3(-3.5, 2.0, 4.5)
		cam.look_at(Vector3(0, 1.0, 0))
	cam.fov = 45
	cam.current = true
	var n := int(args.get("n", "1"))
	var out: String = args.get("out", "/tmp/lab")
	var anim: String = args.get("anim", "")
	await get_tree().process_frame
	await get_tree().process_frame
	if args.has("noik"):
		rig.look.ik_enabled = false
	if anim != "":
		rig.tree.active = false
		rig.anim_player.play("gen/" + anim)
	var length := 1.0
	if anim != "":
		length = rig.anim_player.current_animation_length
	for i in n:
		var t := length * i / n
		if anim != "":
			rig.anim_player.seek(t, true)
		else:
			# drive the tree manually to time t of the stride
			rig.tree.advance(0.0)
		await get_tree().process_frame
		await get_tree().process_frame
		var img := get_viewport().get_texture().get_image()
		img.save_png("%s_%02d.png" % [out, i])
		if anim == "":
			rig.tree.advance(1.0 / n / HorseGait.freq_for_speed(speed))
	get_tree().quit()
