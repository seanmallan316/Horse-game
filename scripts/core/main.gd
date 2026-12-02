extends Node3D
## Main scene: builds the realm around the player and runs the moment-to-moment
## game (interactions, discoveries, realm travel, the awakening).
##
## Debug / capture flags (after `--` on the command line):
##   --shot=path.png --frames=N   save a screenshot after N frames and quit
##   --demo=explore|gallop|race|stable|map|title|results|lobby|crystal|lore
##   --cam=chase|side|front|low|aerial   --pos=x,z   --time=16.5
##   --weather=rain   --realm=pine_highlands   --horse=windsong   --speed=14

var terrain: Node3D
var crystal_field: CrystalField
var grass: Node3D
var scatter: Node3D
var landmarks: Landmarks
var atmosphere: Atmosphere
var ui: GameUI
var marks: GroundMarks
var env_fx: EnvFX
var post: PostFX
var player_brain: Brains.PlayerBrain
var mats := {}
var _interact: Dictionary = {}
var _ride_acc := 0.0
var _args := {}
var _frames := 0
var _discover_t := 0.0
var _travelling := false


## Debug: captures the master mix to a WAV (checks levels and what is audible).
func _record_audio(path: String, secs: float) -> void:
	var rec := AudioEffectRecord.new()
	AudioServer.add_bus_effect(0, rec)
	rec.set_recording_active(true)
	await get_tree().create_timer(secs, true, false, true).timeout
	rec.set_recording_active(false)
	var w := rec.get_recording()
	if w:
		w.save_to_wav(path)
	print("RECAUDIO saved ", path, " ", w.get_length() if w else -1.0)
	get_tree().quit()


## Prismara arrives at every rider's stable (once).
func _gift_featherwing() -> void:
	if Horses.owns_template("prismara"):
		return
	var h := HorseCatalog.instance_of(HorseCatalog.featherwing_horse(), SaveData.new_uid())
	h.affinity = 60.0
	Horses.add_horse(h, "gift")
	SaveData.save_game()
	await get_tree().create_timer(6.0).timeout
	ui.toast("A crystal featherwing has landed at your stable: Prismara. Whatever her hooves touch turns to crystal.", "mystery")


func _trace(label: String) -> void:
	if _args.has("trace"):
		print("TRACE %6d ms  %s" % [Time.get_ticks_msec(), label])


func _ready() -> void:
	Game.main = self
	for a in OS.get_cmdline_user_args():
		var kv := a.trim_prefix("--").split("=")
		_args[kv[0]] = kv[1] if kv.size() > 1 else "1"
	if _args.has("quality"):
		Game.quality = int(_args.quality)
	if _args.has("realm"):
		Worlds.unlock(_args.realm)
		Worlds.current = _args.realm
		SaveData.state.realm = _args.realm
		WorldGen.configure(WorldDefs.get_def(_args.realm))
	Engine.max_fps = 0
	if _args.has("shot"):
		process_mode = Node.PROCESS_MODE_ALWAYS   # screenshots must fire even while a menu pauses the game
	_make_materials()
	_trace('_make_materials()')
	atmosphere = Atmosphere.new()
	add_child(atmosphere)
	atmosphere.setup(mats.grass, mats.cloud_noise, mats.cloud_detail, Game.quality)
	_trace('atmosphere.setup(mats.grass, mats.cloud_noise, mats.cloud_detail, Game.quality)')
	terrain = preload("res://scripts/world/terrain.gd").new()
	add_child(terrain)
	terrain.setup(mats.terrain, Game.quality, mats.water)
	_trace('terrain.setup(mats.terrain, Game.quality, mats.water)')
	grass = preload("res://scripts/world/grass.gd").new()
	add_child(grass)
	grass.setup(mats.grass, Game.quality)
	_trace('grass.setup(mats.grass, Game.quality)')
	scatter = preload("res://scripts/world/scatter.gd").new()
	add_child(scatter)
	scatter.setup(mats.rock, mats.foliage, Game.quality)
	_trace('scatter.setup(mats.rock, mats.foliage, Game.quality)')
	var w := Node3D.new()
	w.name = "World"
	add_child(w)
	Game.world = w
	landmarks = Landmarks.new()
	add_child(landmarks)
	add_child(Birds.new())
	_trace('add_child(Birds.new())')

	var rig := CameraRig.new()
	add_child(rig)
	Game.camera_rig = rig
	ui = GameUI.new()
	add_child(ui)
	post = PostFX.new()
	post.name = "PostFX"
	add_child(post)
	marks = GroundMarks.new()
	add_child(marks)
	crystal_field = CrystalField.new()
	add_child(crystal_field)
	env_fx = EnvFX.new()
	env_fx.atm = atmosphere
	add_child(env_fx)
	_trace('add_child(env_fx)')

	_apply_realm(true)
	_trace('_apply_realm(true)')
	_spawn_player()
	_trace('_spawn_player()')
	_connect_signals()
	_trace('_connect_signals()')

	if _args.has("time"):
		atmosphere.time_of_day = float(_args.time)
	if _args.has("weather"):
		atmosphere.set_weather(_args.weather)
		atmosphere._w = Atmosphere.WEATHER[_args.weather].duplicate()
	if _args.has("recaudio"):
		_record_audio(String(_args.recaudio), float(_args.get("secs", "12")))
	var demo: String = _args.get("demo", "")
	if demo == "intro":
		SaveData.state.intro_played = false
		continue_game()
		return
	if demo == "" or demo == "title":
		Game.set_state("title")
		rig.cinematic = true
		ui.show_title()
		Audio.set_mood("explore")
	else:
		_start_explore()
		_run_demo(demo)


func _make_materials() -> void:
	var noise := FastNoiseLite.new()
	noise.noise_type = FastNoiseLite.TYPE_SIMPLEX_SMOOTH
	noise.frequency = 0.008
	noise.fractal_octaves = 4
	var patch := NoiseTexture2D.new()
	patch.width = 512
	patch.height = 512
	patch.seamless = true
	patch.noise = noise
	patch.generate_mipmaps = true
	var dn := FastNoiseLite.new()
	dn.frequency = 0.04
	dn.fractal_octaves = 3
	var detail := NoiseTexture2D.new()
	detail.width = 256
	detail.height = 256
	detail.seamless = true
	detail.noise = dn
	var cn := FastNoiseLite.new()
	cn.noise_type = FastNoiseLite.TYPE_SIMPLEX_SMOOTH
	cn.frequency = 0.006
	cn.fractal_octaves = 5
	var clouds := NoiseTexture2D.new()
	clouds.width = 512
	clouds.height = 512
	clouds.seamless = true
	clouds.noise = cn
	var cn2 := FastNoiseLite.new()
	cn2.noise_type = FastNoiseLite.TYPE_CELLULAR
	cn2.frequency = 0.02
	cn2.cellular_return_type = FastNoiseLite.RETURN_DISTANCE
	var cdetail := NoiseTexture2D.new()
	cdetail.width = 256
	cdetail.height = 256
	cdetail.seamless = true
	cdetail.invert = true
	cdetail.noise = cn2
	mats.cloud_noise = clouds
	mats.cloud_detail = cdetail
	var make := func(path: String) -> ShaderMaterial:
		var m := ShaderMaterial.new()
		m.shader = load(path)
		m.set_shader_parameter("patch_noise", patch)
		m.set_shader_parameter("detail_noise", detail)
		return m
	mats.terrain = make.call("res://shaders/terrain.gdshader")
	mats.grass = make.call("res://shaders/grass.gdshader")
	mats.grass.set_shader_parameter("wind_noise", patch)
	EnvAssets.wind_tex = patch
	mats.rock = make.call("res://shaders/rock.gdshader")
	mats.foliage = make.call("res://shaders/foliage.gdshader")
	mats.water = make.call("res://shaders/water.gdshader")
	for k in ["terrain", "grass"]:
		mats[k].set_shader_parameter("cloud_tex", clouds)


## Photographed ground textures for the realm (soil, field, rock, snow).
func _apply_ground(d: Dictionary) -> void:
	var sets: Array = d.get("ground", [])
	var tex := func(set_name: String, kind: String) -> Texture2D:
		var p := "res://assets/textures/%s/%s_%s_1k.jpg" % [set_name, set_name, kind]
		return load(p) if ResourceLoader.exists(p) else null
	var targets: Array = [mats.terrain]
	if terrain and terrain.far_material:
		targets.append(terrain.far_material)
	for m: ShaderMaterial in targets:
		if sets.size() < 3 or tex.call(sets[0], "diffuse") == null:
			m.set_shader_parameter("photo_on", 0.0)
			continue
		m.set_shader_parameter("soil_tex", tex.call(sets[0], "diffuse"))
		m.set_shader_parameter("soil_nrm", tex.call(sets[0], "nor_gl"))
		m.set_shader_parameter("field_tex", tex.call(sets[1], "diffuse"))
		m.set_shader_parameter("rock_tex", tex.call(sets[2], "diffuse"))
		m.set_shader_parameter("rock_nrm", tex.call(sets[2], "nor_gl"))
		m.set_shader_parameter("snow_tex", tex.call("snow_02", "diffuse"))
		m.set_shader_parameter("photo_on", 1.0)


## Pushes the realm's palette into the shaders and rebuilds everything.
func _apply_realm(first := false) -> void:
	var d := Worlds.def()
	for key in ["terrain", "grass"]:
		var m: ShaderMaterial = mats[key]
		for c in ["c_lush", "c_meadow", "c_straw", "c_soil", "c_rock", "c_alpine"]:
			var col: Color = d[c]
			m.set_shader_parameter(c.to_upper(), Vector3(col.r, col.g, col.b))
		m.set_shader_parameter("dry_bias", float(d.dry_bias) * 0.5)
		m.set_shader_parameter("snowline", float(d.get("snowline", 9999.0)))
	_apply_ground(d)
	atmosphere.configure(d)
	Audio.set_space(d.id)
	if not first:
		terrain.reset()
		scatter.reset()
		for c in grass.get_children():
			c.queue_free()
		grass._cells.clear()
		grass._center = Vector2i(999999, 999999)
		for c in Game.world.get_children():
			if c != Game.player:
				c.queue_free()
	grass.density = grass.base_density * float(d.grass_density)
	landmarks.build(Worlds.current)


func _spawn_player() -> void:
	var p: Array = SaveData.state.pos
	var pos := Vector3(p[0], 0, p[2])
	pos.y = WorldGen.height(pos.x, pos.z) + 0.5
	player_brain = Brains.PlayerBrain.new()
	player_brain.camera = Game.camera_rig
	var h := Horses.active()
	if _args.has("horse"):
		var t := HorseCatalog.template(_args.horse)
		h = HorseCatalog.instance_of(t, "debug")
	Game.player = Game.spawn_horse(h, pos, float(SaveData.state.heading), player_brain, true)
	for c in Game.player.get_children():
		if c is HorseFX:
			(c as HorseFX).local_player = true
	Game.camera_rig.target = Game.player
	Game.camera_rig.snap_behind()
	terrain.update_focus(pos, true)
	grass.update_focus(pos, true)
	scatter.update_focus(pos, true)
	_wire_player()
	Game.player_horse_changed.emit(Game.player)


func _connect_signals() -> void:
	Horses.active_changed.connect(_on_active_changed)
	Worlds.realm_changed.connect(_on_realm_changed)
	Races.race_finished.connect(func(res): ui.show_results(res))
	Races.race_prepared.connect(func(r):
		if r.get("type", "") == "challenge" and Races.state == "idle":
			landmarks._race_banner(r))
	Lore.circle_awakened.connect(func():
		landmarks.refresh()
		ui.toast("The wind has stopped. Far away, something old is listening.", "mystery")
		Audio.set_mood("mystery"))
	Horses.evolved.connect(func(h, lvl): ui.toast("%s's markings have deepened. (Bond %d)" % [h.name, lvl], "bond"))


## Opening flyover for a new journey: over the Quiet Circle, across the
## steppe, down to the rider. Any key skips it.
func _play_intro() -> void:
	var cam := Camera3D.new()
	cam.fov = 55.0
	cam.far = 7000.0
	add_child(cam)
	var circle := Worlds.poi("sanctum")
	var cpos: Vector3 = circle.get("pos", Vector3(-70, 0, -150))
	var hp := Game.player.global_position
	var shots := [
		[cpos + Vector3(-60, 70, 90), cpos + Vector3(0, 2, 0)],
		[cpos + Vector3(40, 25, 30), cpos + Vector3(0, 3, 0)],
		[hp + Vector3(-80, 30, -60), hp + Vector3(0, 1.5, 0)],
		[hp + Vector3(-6, 2.2, 7), hp + Vector3(0, 1.6, 0)],
	]
	var lines := ["Long ago, the realms were one land.", "Something ran between them, faster than the wind.", "The stones still remember.", ""]
	var player_was := Game.state
	Game.set_state("cutscene")
	ui.hud.visible = false
	if ui.splash and is_instance_valid(ui.splash):
		ui.splash.visible = false
	cam.global_position = shots[0][0]
	cam.look_at(shots[0][1])
	cam.current = true
	await ui.fade(0.0, 1.5)
	for i in range(1, shots.size()):
		if lines[i - 1] != "":
			ui.toast(lines[i - 1], "mystery")
		var from_pos: Vector3 = cam.global_position
		var to_pos: Vector3 = shots[i][0]
		var to_look: Vector3 = shots[i][1]
		var t := 0.0
		var dur := 4.5
		var start_basis := cam.global_basis
		var end_basis := Basis.looking_at(to_look - to_pos, Vector3.UP)
		while t < dur:
			if Input.is_anything_pressed() and t > 0.3:
				t = dur
				break
			var k := smoothstep(0.0, 1.0, t / dur)
			cam.global_position = from_pos.lerp(to_pos, k)
			cam.global_basis = start_basis.slerp(end_basis, k)
			await get_tree().process_frame
			t += get_process_delta_time()
	Game.camera_rig.snap_behind()
	Game.camera_rig.camera.current = true
	cam.queue_free()
	ui.hud.visible = true
	Game.set_state(player_was)
	ui.realm_splash(Worlds.def())


## Connects the ridden horse to camera feel, toasts and sound.
func _wire_player() -> void:
	var h := Game.player
	h.stamina_empty.connect(func(): ui.toast("%s is blown. Ease off to let them recover." % h.data.name, "warn"))
	h.footfall.connect(func(_s, _p, strength):
		if absf(h.speed) > 9.0:
			Game.camera_rig.add_trauma(0.06 * strength))
	h.landed.connect(func(impact): Game.camera_rig.add_trauma(clampf(impact * 0.05, 0.05, 0.45)))
	h.burst_started.connect(func():
		Game.camera_rig.punch_fov(9.0)
		Game.camera_rig.add_trauma(0.2)
		for c in h.get_children():
			if c is HorseFX:
				(c as HorseFX).play_voice("snort"))
	h.jumped.connect(func(at_speed):
		# a moment of film-style slow motion over big jumps at full gallop
		if at_speed > 10.0 and Game.state == "explore":
			var tw := create_tween().set_ignore_time_scale(true)
			tw.tween_property(Engine, "time_scale", 0.45, 0.12).set_delay(0.18)
			tw.tween_property(Engine, "time_scale", 1.0, 0.35).set_delay(0.3))


func _start_explore() -> void:
	Game.set_state("explore")
	Game.camera_rig.cinematic = false
	ui.show_hud()
	if not Game.touch and not _args.has("shot"):
		Input.mouse_mode = Input.MOUSE_MODE_CAPTURED
	Audio.set_mood("explore")
	ui.realm_splash(Worlds.def())


func new_game() -> void:
	SaveData.wipe()
	get_tree().reload_current_scene()


func continue_game() -> void:
	_start_explore()
	_gift_featherwing()
	if not SaveData.state.get("intro_played", false):
		SaveData.state.intro_played = true
		await _play_intro()
	if not SaveData.state.intro_seen:
		if Game.pad or Input.get_connected_joypads().size() > 0:
			ui.toast("Left stick ride  RT/A urge on  LT/B ease off  X jump  Y rear  RB interact  Back map  Start menu", "help")
		else:
			ui.toast("W/A/S/D ride  Shift spur on  Ctrl ease off  Space jump  R rear  E interact  M map  Esc menu", "help")


func _on_active_changed(h: Dictionary) -> void:
	var pos := Game.player.global_position
	var heading := Game.player.heading
	Game.player.queue_free()
	player_brain = Brains.PlayerBrain.new()
	player_brain.camera = Game.camera_rig
	Game.player = Game.spawn_horse(h, pos, heading, player_brain, true)
	for c in Game.player.get_children():
		if c is HorseFX:
			(c as HorseFX).local_player = true
	Game.camera_rig.target = Game.player
	_wire_player()
	Game.player_horse_changed.emit(Game.player)


func travel_to(realm: String, arrive_at := Vector3.INF) -> void:
	if _travelling:
		return
	_travelling = true
	await ui.fade(1.0, 0.8)
	Worlds.travel(realm, arrive_at)


func _on_realm_changed(_id: String) -> void:
	_apply_realm(false)
	var p: Array = SaveData.state.pos
	var pos := Vector3(p[0], 0, p[2])
	pos.y = WorldGen.height(pos.x, pos.z) + 0.5
	Game.player.global_position = pos
	Game.player.speed = 0.0
	terrain.update_focus(pos, true)
	grass.update_focus(pos, true)
	scatter.update_focus(pos, true)
	Game.camera_rig.snap_behind()
	SaveData.save_game()
	await get_tree().process_frame
	await ui.fade(0.0, 1.0)
	ui.realm_splash(Worlds.def())
	_travelling = false


var photo_mode := false


func _unhandled_input(e: InputEvent) -> void:
	if e.is_action_pressed("camera_mode") and Game.state in ["explore", "race"]:
		ui.toast(Game.camera_rig.cycle_mode(), "info")
	if e is InputEventKey and e.pressed and e.physical_keycode == KEY_P and Game.state == "explore":
		photo_mode = not photo_mode
		ui.root.visible = not photo_mode
		get_tree().paused = photo_mode
		Game.camera_rig.process_mode = Node.PROCESS_MODE_ALWAYS if photo_mode else Node.PROCESS_MODE_INHERIT
		Game.camera_rig.recenter_delay = 9999.0 if photo_mode else 1.4
		if photo_mode:
			Input.mouse_mode = Input.MOUSE_MODE_CAPTURED


func _process(delta: float) -> void:
	if Game.player == null:
		return
	var p := Game.player.global_position
	terrain.update_focus(p)
	grass.update_focus(p)
	scatter.update_focus(p)
	Audio.speed_factor = clampf(absf(Game.player.speed) / 16.0, 0.0, 1.0) * (0.0 if Game.player.flying else 1.0)
	Audio.fly_amount = clampf(absf(Game.player.speed) / 20.0, 0.0, 1.0) if Game.player.flying else 0.0
	Audio.grass_amount = clampf(absf(Game.player.speed) / 8.0, 0.0, 1.0) * (1.0 if Game.player.surface in ["grass", "sand"] and not Game.player.flying else 0.0)
	var cover: float = atmosphere._w.get("clouds", 0.4)
	for m in [mats.terrain, mats.grass, terrain.far_material]:
		m.set_shader_parameter("wet", Game.ground_wet)
		m.set_shader_parameter("cloud_cover", cover)
	if Game.state == "explore" or Game.state == "race":
		_update_interaction(p)
		_ride_acc += absf(Game.player.speed) * delta
		if _ride_acc > 100.0:
			Horses.on_ridden(Horses.active(), _ride_acc)
			SaveData.state.stats.distance_km += _ride_acc / 1000.0
			_ride_acc = 0.0
		_discover_t -= delta
		if _discover_t <= 0.0:
			_discover_t = 0.5
			_check_discoveries(p)
		SaveData.state.pos = [p.x, p.y, p.z]
		SaveData.state.heading = Game.player.heading
	ui.update_hud(delta)
	_auto_quality(delta)
	_debug_capture()


func _check_discoveries(p: Vector3) -> void:
	var reach := 60.0 if Game.player.trait_name != "Pathfinder" else 110.0
	for poi in Worlds.pois(Worlds.current):
		if poi.type in ["ruin", "gate", "circle", "stable", "herd"] and not Worlds.is_discovered(poi.id):
			var d := Vector2(poi.p.x - p.x, poi.p.y - p.z).length()
			if d < reach:
				Worlds.mark_discovered(poi)
				if poi.type != "herd" and poi.type != "stable":
					ui.toast("Discovered: " + poi.name, "discover")
	# the Quiet Circle reacts when the awakened rider arrives
	if SaveData.state.crystal.awakened and not SaveData.state.crystal.owned and Worlds.current == "verdant_steppe":
		var c := Worlds.poi("sanctum")
		if not c.is_empty() and Vector2(c.p.x - p.x, c.p.y - p.z).length() < 9.0:
			_claim_crystal()


func _update_interaction(p: Vector3) -> void:
	_interact = landmarks.nearest_interactable(p)
	if Races.state == "idle" and not Races.challenge.is_empty():
		var cs: Vector3 = Races.challenge.points[0]
		if Vector2(cs.x - p.x, cs.z - p.z).length() < 10.0:
			_interact = {"poi": {"type": "race", "race": Races.challenge, "name": Races.challenge.name}, "prompt": Races.challenge.name}
	if Races.state != "idle":
		_interact = {}
	ui.set_prompt(_interact.get("prompt", ""))
	if not _interact.is_empty() and Input.is_action_just_pressed("interact") and Game.state == "explore":
		_do_interact(_interact)


func _do_interact(it: Dictionary) -> void:
	var poi: Dictionary = it.poi
	match poi.type:
		"stable":
			ui.show_stable()
		"npc":
			ui.show_dialogue(poi.name, Lore.wrangler_lines(Worlds.current))
			SaveData.state.intro_seen = true
		"lore":
			var res := Lore.read_stone(Worlds.current, int(poi.lore))
			ui.show_lore(res.title, res.text)
			if res.first:
				Audio.play("lore_discover")
			if res.key_formed:
				ui.toast("The marks on the stones join into a single sign. You carry the Key of " + Worlds.def().name + ".", "mystery")
			landmarks.refresh()
		"shard":
			var idx := int(String(poi.id).right(1))
			if Lore.take_shard(Worlds.current, idx):
				Audio.play("crystal_chime")
				ui.toast("A glimmer of living crystal. It is warm. (%d found)" % Worlds.total_shards(), "mystery")
				landmarks.refresh()
		"gate":
			var open := landmarks._gate_open(poi)
			if open:
				var dest_gate := "%s:gate_back" % poi.to
				var arrive := Vector3(-30, 0, 55)
				if String(poi.id).ends_with("gate_back"):
					for g in Worlds.pois(poi.to):
						if String(g.id).ends_with("gate_next"):
							arrive = Vector3(g.p.x + 12.0, 0, g.p.y + 12.0)
				Worlds.unlock(poi.to)
				travel_to(poi.to, arrive)
			else:
				var req := Worlds.gate_requirements(Worlds.current)
				var lines := ["The gate is cold and silent."]
				if not req.key:
					lines.append("Worn marks on the pillars match the weathered stones of this land. Perhaps they hold the key.")
				if req.wins < req.wins_needed:
					lines.append("Carved riders gallop around the lintel: %d of them are painted gold. (%d of %d)" % [req.wins, req.wins, req.wins_needed])
				ui.show_dialogue("Ancient Gate", lines)
		"circle":
			if SaveData.state.crystal.awakened and not SaveData.state.crystal.owned:
				_claim_crystal()
			else:
				var lit := int(round(Lore.circle_glow() * 9.0))
				var lines := ["Nine stones stand in a ring. The air inside is perfectly still."]
				if lit > 0:
					lines.append("%d of the stones hold a faint inner light, like frost catching the sun." % lit)
				else:
					lines.append("Each stone has a hollow carved at its heart, about the size of a closed hand.")
				ui.show_dialogue("The Quiet Circle", lines)
		"race":
			ui.show_race_info(poi.race)


func _claim_crystal() -> void:
	var h := Lore.claim_crystal_horse()
	if h.is_empty():
		return
	Game.set_state("cutscene")
	landmarks.refresh()
	Audio.play("crystal_chime")
	await ui.cinematic_reveal(h)
	Horses.set_active(h.uid)
	Game.set_state("explore")
	ui.toast("Aurelith is yours. Hold Space at speed to rise. Every gate is open to her.", "mystery")


func begin_race(race: Dictionary) -> void:
	if Net.is_host():
		Net.host_start_race(race.id)
	else:
		Races.multiplayer_race = false
		Game.begin_race(race)
	if race.get("type", "") == "challenge":
		Races.challenge = {}


func end_race() -> void:
	Races.cleanup()
	Game.set_state("explore")
	landmarks.refresh()


var _slow_t := 0.0
var _boot_t := 0.0
## Keeps the game smooth on weaker machines: after a sustained low frame rate
## it switches off the most expensive effects, one step at a time.
func _auto_quality(delta: float) -> void:
	if _args.has("shot") or Game.state == "title":
		return
	_boot_t += delta
	if _boot_t < 12.0:
		return
	var fps := Engine.get_frames_per_second()
	_slow_t = _slow_t + delta if fps < 40.0 else maxf(_slow_t - delta * 2.0, 0.0)
	if _slow_t < 6.0:
		return
	_slow_t = 0.0
	var env: Environment = atmosphere.env
	if env.volumetric_fog_enabled:
		env.volumetric_fog_enabled = false
		env.ssil_enabled = false
		ui.toast("Performance: volumetric light disabled.", "info")
	elif env.ssr_enabled or env.ssao_enabled:
		env.ssr_enabled = false
		env.ssao_enabled = false
		ui.toast("Performance: screen-space effects disabled.", "info")
	elif grass.density > grass.base_density * 0.45:
		grass.density *= 0.6
		grass._center = Vector2i(999999, 999999)
		atmosphere.sun.directional_shadow_max_distance = 80.0
		ui.toast("Performance: lighter grass and shadows.", "info")
	else:
		return
	SaveData.state.settings.quality = maxi(Game.quality - 1, 0)


# --- capture helpers ---------------------------------------------------------------

func _run_demo(demo: String) -> void:
	var rig := Game.camera_rig
	if _args.has("pos"):
		var xz: PackedStringArray = String(_args.pos).split(",")
		var pp := Vector3(float(xz[0]), 0, float(xz[1]))
		pp.y = WorldGen.height(pp.x, pp.z) + 0.3
		Game.player.global_position = pp
		terrain.update_focus(pp, true)
		grass.update_focus(pp, true)
		scatter.update_focus(pp, true)
	if _args.has("heading"):
		Game.player.heading = float(_args.heading)
	match demo:
		"gallop":
			player_brain.queue_free()
			Game.player.brain = null
			Game.player.speed = float(_args.get("speed", "14"))
			Game.player.cmd.gait = Horse.Gait.GALLOP
			Game.player.cmd.dir = Game.player.forward()
		"stable":
			ui.show_stable()
		"map":
			ui.show_map()
		"results":
			var race: Dictionary = Races.races_for(Worlds.current)[0]
			ui.show_results({"race": race, "place": 1, "field": 6, "time": 83.4,
				"horse": HorseCatalog.instance_of(HorseCatalog.template("windsong"), "demo"), "chest": false,
				"carrots": 0, "hay": 0, "crowns": 60, "first_win": true,
				"standings": [{"name": "You", "time": 83.4, "player": true}, {"name": "Esme on Dusty", "time": 85.1, "player": false}]})
		"race", "autorace":
			var rc: Dictionary = Races.races_for(Worlds.current)[int(_args.get("race", "0"))]
			Game.begin_race(rc)
			if demo == "autorace":
				# soak test: the player's horse rides itself
				player_brain.queue_free()
				var ai := Brains.RaceAIBrain.new()
				ai.waypoints = Races._expanded_points(rc)
				ai.index = 1
				ai.skill = 1.02
				Game.player.brain = ai
				Game.player.add_child(ai)
				ai.setup(Game.player)
				for r in Races.racers:
					if r.get("local", false):
						r["brain"] = ai
				Races.race_finished.connect(func(res): print("SOAK RESULT place=", res.place, "/", res.field, " time=", res.time, " horse=", res.horse.get("name", "-"), " chest=", res.chest))
		"lobby":
			ui.show_lobby()
		"pause":
			ui.show_pause()
			ui.toast("Bramble nickers softly. Your bond grows.", "reward")
		"dialogue":
			ui.show_dialogue("Esme the Wrangler", ["Fine horse you have there. The steppe wind favours a steady rider.", "Ride to the red banners if you fancy a race."])
		"touchtest":
			# feeds a finger drag on the left stick and reports whether the horse moves
			await get_tree().create_timer(1.0).timeout
			var vs := get_viewport().get_visible_rect().size
			var k := Vector2(DisplayServer.window_get_size()) / vs   # events are given in window pixels
			var t := InputEventScreenTouch.new()
			t.index = 0
			t.pressed = true
			t.position = Vector2(150, vs.y - 150) * k
			Input.parse_input_event(t)
			for i in 10:
				var d := InputEventScreenDrag.new()
				d.index = 0
				d.position = Vector2(150, vs.y - 150 - i * 10) * k
				d.relative = Vector2(0, -10) * k
				Input.parse_input_event(d)
				await get_tree().process_frame
			await get_tree().create_timer(4.0).timeout
			print("TOUCHTEST touch_mode=", Game.touch, " controls=", ui.touch != null, " stick=", player_brain.touch_stick, " speed=", Game.player.speed, " gait=", Game.player.gait_name())
			get_tree().quit()
		"padtest":
			# a Bluetooth pad connected as device 2: stick + right trigger, then menus
			await get_tree().create_timer(1.0).timeout
			var dev := 2
			var mv := InputEventJoypadMotion.new()
			mv.device = dev
			mv.axis = JOY_AXIS_LEFT_Y
			mv.axis_value = -1.0
			Input.parse_input_event(mv)
			await get_tree().create_timer(2.5).timeout
			var walk_speed := Game.player.speed
			var walk_gait := Game.player.gait_name()
			var rt := InputEventJoypadMotion.new()
			rt.device = dev
			rt.axis = JOY_AXIS_TRIGGER_RIGHT
			rt.axis_value = 1.0
			Input.parse_input_event(rt)
			await get_tree().create_timer(3.0).timeout
			print("PADTEST pad=", Game.pad, " stick_speed=", snappedf(walk_speed, 0.1), " ", walk_gait, " trigger_speed=", snappedf(Game.player.speed, 0.1), " ", Game.player.gait_name())
			for ax in [JOY_AXIS_LEFT_Y, JOY_AXIS_TRIGGER_RIGHT]:
				var z := InputEventJoypadMotion.new()
				z.device = dev
				z.axis = ax
				z.axis_value = 0.0
				Input.parse_input_event(z)
			var press := func(btn: JoyButton) -> void:
				for p in [true, false]:
					var b := InputEventJoypadButton.new()
					b.device = dev
					b.button_index = btn
					b.pressed = p
					Input.parse_input_event(b)
					await get_tree().process_frame
			await press.call(JOY_BUTTON_START)
			await get_tree().create_timer(0.5).timeout
			var f := get_viewport().gui_get_focus_owner()
			print("PADTEST pause_open=", ui._open != null, " focus=", f.get("text") if f else "none")
			await press.call(JOY_BUTTON_DPAD_DOWN)
			await get_tree().create_timer(0.3).timeout
			f = get_viewport().gui_get_focus_owner()
			print("PADTEST after_down focus=", f.get("text") if f else "none")
			await press.call(JOY_BUTTON_B)
			await get_tree().create_timer(0.5).timeout
			print("PADTEST after_B open=", ui._open != null, " paused=", get_tree().paused)
			get_tree().quit()
		"lore":
			ui.show_lore(Lore.STONES.verdant_steppe[0][0], Lore.STONES.verdant_steppe[0][1])
		"featherwing":
			var hf := HorseCatalog.instance_of(HorseCatalog.featherwing_horse(), "demo")
			_on_active_changed(hf)
			if _args.has("fly"):
				Game.player.brain = null
				Game.player.flying = true
				Game.player.speed = 16.0
				Game.player.global_position.y += 14.0
				Game.player.cmd.dir = Game.player.forward()
				Game.player.cmd.gait = Horse.Gait.GALLOP
			elif _args.has("run"):
				Game.player.brain = null
				Game.player.cmd.gait = Horse.Gait.GALLOP
				Game.player.cmd.dir = Game.player.forward()
		"crystal":
			var h := HorseCatalog.instance_of(HorseCatalog.crystal_horse(), "demo")
			_on_active_changed(h)
			if _args.has("fly"):
				Game.player.brain = null
				Game.player.flying = true
				Game.player.speed = 18.0
				Game.player.global_position.y += 22.0
				Game.player.cmd.dir = Game.player.forward()
				Game.player.cmd.gait = Horse.Gait.GALLOP
	rig.snap_behind()
	match String(_args.get("cam", "chase")):
		"track":
			rig.mode = 1
			rig.yaw = Game.player.heading + PI * 0.5
			rig.pitch = 0.02
		"side":
			rig.yaw = Game.player.heading + PI * 0.5
			rig.pitch = -0.03
			rig.recenter_delay = 9999.0
		"front":
			rig.yaw = Game.player.heading + PI * 0.85
			rig.pitch = -0.05
			rig.recenter_delay = 9999.0
		"low":
			rig.yaw = Game.player.heading + PI * 0.3
			rig.pitch = 0.08
			rig.distance = 5.0
			rig.recenter_delay = 9999.0
		"aerial":
			rig.pitch = -0.55
			rig.distance = 40.0
			rig.recenter_delay = 9999.0


func _debug_capture() -> void:
	if not _args.has("shot"):
		return
	_frames += 1
	if _frames % 10 == 0:
		print("FRAME ", _frames, " t=", Time.get_ticks_msec() / 1000.0, " pos=", Game.player.global_position.snapped(Vector3.ONE))
	if _args.get("demo", "") == "gallop" and Game.player.brain == null:
		Game.player.cmd.gait = Horse.Gait.GALLOP
		Game.player.cmd.dir = Game.player.forward()
	if _frames == int(_args.get("frames", "90")):
		var img := get_viewport().get_texture().get_image()
		img.save_png(_args.shot)
		print("SHOT saved ", _args.shot, " fps=", Engine.get_frames_per_second())
		get_tree().quit()
