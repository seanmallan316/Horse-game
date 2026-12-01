class_name EnvFX
extends Node3D
## Ambient life and weather effects that follow the camera:
##  - pollen and dust motes catching the sun by day
##  - fireflies blinking in the grass at dusk and night
##  - raindrop splashes on the ground in rain
##  - lightning bolts, sky flash and thunder (delayed by distance) in storms
##  - day birdsong / night crickets and river sounds by proximity

var atm: Atmosphere
var _motes: GPUParticles3D
var _flies: GPUParticles3D
var _splash: GPUParticles3D
var _bolt: MeshInstance3D
var _bolt_im: ImmediateMesh
var _bolt_light: OmniLight3D
var _bolt_t := 0.0
var _next_strike := 12.0
var _amb_day: AudioStreamPlayer
var _amb_night: AudioStreamPlayer
var _river: AudioStreamPlayer
var _thunder: AudioStreamPlayer
var _eagle_t := 40.0
var _neigh_t := 30.0
var _gust_t := 20.0
var _one: AudioStreamPlayer


func _ready() -> void:
	var low := Game.quality == 0
	_motes = _cloud_particles(220 if not low else 60, 14.0, Vector3(12, 4, 12), 0.035, Color(1.0, 0.95, 0.8, 0.8), true)
	_flies = _cloud_particles(120 if not low else 30, 4.0, Vector3(18, 1.2, 18), 0.06, Color(0.85, 1.0, 0.45, 1.0), false)
	var fm := _flies.process_material as ParticleProcessMaterial
	fm.turbulence_enabled = true
	fm.turbulence_noise_strength = 1.5
	fm.turbulence_noise_scale = 3.0
	_splash = _make_splash(600 if not low else 150)
	_bolt_im = ImmediateMesh.new()
	_bolt = MeshInstance3D.new()
	_bolt.mesh = _bolt_im
	var bm := StandardMaterial3D.new()
	bm.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	bm.albedo_color = Color(0.85, 0.9, 1.0)
	bm.emission_enabled = true
	bm.emission = Color(0.8, 0.85, 1.0)
	bm.emission_energy_multiplier = 8.0
	_bolt.material_override = bm
	_bolt.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	_bolt.top_level = true
	add_child(_bolt)
	_bolt_light = OmniLight3D.new()
	_bolt_light.omni_range = 900.0
	_bolt_light.light_energy = 0.0
	_bolt_light.light_color = Color(0.75, 0.8, 1.0)
	_bolt_light.top_level = true
	add_child(_bolt_light)
	_amb_day = _loop("birds_day_loop", -60.0)
	_amb_night = _loop("crickets_night_loop", -60.0)
	_river = _loop("river_loop", -60.0)
	_thunder = AudioStreamPlayer.new()
	_thunder.bus = "Ambience"
	add_child(_thunder)
	_one = AudioStreamPlayer.new()
	_one.bus = "Ambience"
	add_child(_one)


func _loop(name: String, vol: float) -> AudioStreamPlayer:
	var p := AudioStreamPlayer.new()
	p.bus = "Ambience"
	p.stream = HorseFX._load("res://assets/audio/%s.wav" % name, true)
	p.volume_db = vol
	add_child(p)
	if p.stream:
		p.play()
	return p


func _cloud_particles(amount: int, life: float, box: Vector3, size: float, col: Color, drift: bool) -> GPUParticles3D:
	var p := GPUParticles3D.new()
	p.amount = amount
	p.lifetime = life
	p.local_coords = false
	p.preprocess = life
	p.visibility_aabb = AABB(-box * 2.0, box * 4.0)
	var m := ParticleProcessMaterial.new()
	m.emission_shape = ParticleProcessMaterial.EMISSION_SHAPE_BOX
	m.emission_box_extents = box
	m.gravity = Vector3(0.15, 0.02, 0.05) if drift else Vector3.ZERO
	m.initial_velocity_min = 0.0
	m.initial_velocity_max = 0.3
	m.spread = 180.0
	var grad := Gradient.new()
	grad.set_color(0, Color(col.r, col.g, col.b, 0.0))
	grad.add_point(0.2, col)
	grad.add_point(0.8, col)
	grad.set_color(grad.get_point_count() - 1, Color(col.r, col.g, col.b, 0.0))
	var gt := GradientTexture1D.new()
	gt.gradient = grad
	m.color_ramp = gt
	p.process_material = m
	var q := QuadMesh.new()
	q.size = Vector2(size, size)
	var qm := StandardMaterial3D.new()
	qm.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	qm.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	qm.blend_mode = BaseMaterial3D.BLEND_MODE_ADD
	qm.vertex_color_use_as_albedo = true
	qm.billboard_mode = BaseMaterial3D.BILLBOARD_PARTICLES
	var g2 := GradientTexture2D.new()
	var rg := Gradient.new()
	rg.set_color(0, Color(1, 1, 1, 1))
	rg.set_color(1, Color(1, 1, 1, 0))
	g2.gradient = rg
	g2.fill = GradientTexture2D.FILL_RADIAL
	g2.fill_from = Vector2(0.5, 0.5)
	g2.fill_to = Vector2(1.0, 0.5)
	qm.albedo_texture = g2
	q.material = qm
	p.draw_pass_1 = q
	p.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	add_child(p)
	return p


func _make_splash(amount: int) -> GPUParticles3D:
	var p := GPUParticles3D.new()
	p.amount = amount
	p.lifetime = 0.2
	p.local_coords = false
	p.emitting = false
	p.visibility_aabb = AABB(Vector3(-30, -10, -30), Vector3(60, 20, 60))
	var m := ParticleProcessMaterial.new()
	m.emission_shape = ParticleProcessMaterial.EMISSION_SHAPE_BOX
	m.emission_box_extents = Vector3(16, 0.05, 16)
	m.direction = Vector3(0, 1, 0)
	m.spread = 40.0
	m.initial_velocity_min = 0.3
	m.initial_velocity_max = 0.7
	m.gravity = Vector3(0, -9, 0)
	m.scale_min = 0.5
	m.scale_max = 1.0
	var grad := Gradient.new()
	grad.set_color(0, Color(0.85, 0.9, 1.0, 0.3))
	grad.set_color(1, Color(0.85, 0.9, 1.0, 0.0))
	var gt := GradientTexture1D.new()
	gt.gradient = grad
	m.color_ramp = gt
	p.process_material = m
	var q := QuadMesh.new()
	q.size = Vector2(0.03, 0.03)
	var qm := StandardMaterial3D.new()
	qm.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	qm.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	qm.vertex_color_use_as_albedo = true
	qm.billboard_mode = BaseMaterial3D.BILLBOARD_PARTICLES
	q.material = qm
	p.draw_pass_1 = q
	p.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	add_child(p)
	return p


func _process(delta: float) -> void:
	var cam := get_viewport().get_camera_3d()
	if cam == null or atm == null:
		return
	var cp := cam.global_position
	var gy := WorldGen.height(cp.x, cp.z)
	var night: float = atm.sky_mat.get_shader_parameter("night")
	var rain: float = atm._w.get("rain", 0.0)
	# motes float in daylight, fireflies come out at dusk in green realms
	_motes.global_position = cp + (-cam.global_basis.z) * 6.0
	_motes.amount_ratio = clampf((1.0 - night) * (1.0 - rain) * (0.4 + Audio.wind_amount * 0.6), 0.0, 1.0)
	_motes.emitting = _motes.amount_ratio > 0.02
	var green: bool = WorldGen.def.get("id", "") != "ember_canyons"
	_flies.global_position = Vector3(cp.x, gy + 0.8, cp.z)
	_flies.amount_ratio = clampf(night * 1.4 - 0.2, 0.0, 1.0) * (1.0 - rain) * (1.0 if green else 0.2)
	_flies.emitting = _flies.amount_ratio > 0.02
	# rain splashes around the camera at ground level
	_splash.global_position = Vector3(cp.x, gy + 0.05, cp.z)
	_splash.emitting = rain > 0.3
	_splash.amount_ratio = clampf(rain, 0.0, 1.0)
	_storm(delta, cp, rain)
	_ambience(delta, cp, night, rain)


func _storm(delta: float, cp: Vector3, rain: float) -> void:
	_bolt_t -= delta
	if _bolt_t <= 0.0:
		_bolt.visible = false
		_bolt_light.light_energy = 0.0
	else:
		_bolt_light.light_energy = 6.0 * (_bolt_t / 0.25) * (0.6 + 0.4 * sin(_bolt_t * 90.0))
	if rain < 0.75:
		return
	_next_strike -= delta
	if _next_strike > 0.0:
		return
	_next_strike = randf_range(7.0, 22.0)
	var ang := randf() * TAU
	var dist := randf_range(250.0, 1400.0)
	var base := cp + Vector3(cos(ang), 0, sin(ang)) * dist
	base.y = WorldGen.height(base.x, base.z)
	var top := base + Vector3(randf_range(-60, 60), 420.0, randf_range(-60, 60))
	_bolt_im.clear_surfaces()
	_bolt_im.surface_begin(Mesh.PRIMITIVE_LINES)
	_branch(top, base, 7, 30.0)
	_bolt_im.surface_end()
	_bolt.visible = true
	_bolt_t = 0.25
	_bolt_light.global_position = base + Vector3(0, 150, 0)
	var fx: PostFX = Game.main.get_node_or_null("PostFX") if Game.main else null
	if fx:
		fx.flash = clampf(600.0 / dist, 0.15, 0.6)
	var delay := dist / 343.0
	var t := get_tree().create_timer(delay)
	t.timeout.connect(func():
		var s := HorseFX._load("res://assets/audio/thunder_%d.wav" % (randi() % 3 + 1))
		if s:
			_thunder.stream = s
			_thunder.volume_db = linear_to_db(clampf(500.0 / dist, 0.2, 1.0))
			_thunder.play()
			if Game.camera_rig and dist < 600.0:
				Game.camera_rig.add_trauma(0.15))


func _branch(a: Vector3, b: Vector3, depth: int, jitter: float) -> void:
	if depth == 0:
		_bolt_im.surface_add_vertex(a)
		_bolt_im.surface_add_vertex(b)
		return
	var mid := a.lerp(b, 0.5) + Vector3(randf_range(-1, 1), 0, randf_range(-1, 1)) * jitter
	_branch(a, mid, depth - 1, jitter * 0.55)
	_branch(mid, b, depth - 1, jitter * 0.55)
	if depth > 3 and randf() < 0.35:
		var fork := mid + (b - a) * 0.3 + Vector3(randf_range(-1, 1), 0, randf_range(-1, 1)) * jitter * 1.5
		_branch(mid, fork, depth - 2, jitter * 0.5)


func _ambience(delta: float, cp: Vector3, night: float, rain: float) -> void:
	var k := 1.0 - exp(-delta * 1.5)
	var quiet := 1.0 - rain * 0.8
	var green: bool = WorldGen.def.get("id", "") != "ember_canyons"
	var day_v := (1.0 - night) * quiet * (1.0 if green else 0.35) * 0.55
	_amb_day.volume_db = lerpf(_amb_day.volume_db, linear_to_db(maxf(day_v, 0.001)), k)
	_amb_night.volume_db = lerpf(_amb_night.volume_db, linear_to_db(maxf(night * quiet * 0.5, 0.001)), k)
	# river: loudest when the nearest channel is close
	var near := 0.0
	if WorldGen.water_enabled:
		for r in [0.0, 15.0, 35.0, 60.0]:
			for a in 6:
				var q: Vector3 = cp + Vector3(cos(a * TAU / 6.0), 0, sin(a * TAU / 6.0)) * r
				if WorldGen.river_mask(q.x, q.z) > 0.3:
					near = maxf(near, 1.0 - r / 70.0)
	_river.volume_db = lerpf(_river.volume_db, linear_to_db(maxf(near * 0.8, 0.001)), k)
	# occasional distant calls
	_eagle_t -= delta
	_neigh_t -= delta
	if _eagle_t <= 0.0:
		_eagle_t = randf_range(50.0, 120.0)
		if night < 0.3:
			_play_one("eagle_cry", -10.0)
	# gusts sweep through when the wind is up
	_gust_t -= delta * (0.4 + Audio.wind_amount * 1.6)
	if _gust_t <= 0.0:
		_gust_t = randf_range(18.0, 40.0)
		if Audio.wind_amount > 0.25:
			_play_one("wind_gust_%d" % (randi() % 2 + 1), -14.0 + Audio.wind_amount * 6.0)
	if _neigh_t <= 0.0:
		_neigh_t = randf_range(40.0, 90.0)
		_play_one("distant_neigh", -12.0)


func _play_one(name: String, vol: float) -> void:
	var s := HorseFX._load("res://assets/audio/%s.wav" % name)
	if s:
		_one.stream = s
		_one.volume_db = vol
		_one.play()
