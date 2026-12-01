class_name HorseFX
extends Node3D
## Sound and particles for one horse: hoof strikes that match the surface
## (grass, dirt, rock, sand, water), dust kicked up at speed, water splashes,
## breathing at the gallop, a whinny when rearing and the odd snort at rest.

const SURF_SETS := {"grass": ["hoof_grass_", 4], "dirt": ["hoof_dirt_", 4], "sand": ["hoof_dirt_", 4],
	"rock": ["hoof_rock_", 4], "water": ["hoof_water_", 3]}

var horse: Horse
var local_player := false
var _streams := {}
var _pool: Array[AudioStreamPlayer3D] = []
var _pool_i := 0
var _breath: AudioStreamPlayer3D
var _voice: AudioStreamPlayer3D
var _dust: GPUParticles3D
var _splash: GPUParticles3D
var _snort_t := 8.0
static var _cache := {}


func _ready() -> void:
	for k in SURF_SETS.keys():
		var set: Array = SURF_SETS[k]
		var arr := []
		for i in range(1, int(set[1]) + 1):
			arr.append(_load("res://assets/audio/%s%d.wav" % [set[0], i]))
		_streams[k] = arr
	for i in 6:
		var p := AudioStreamPlayer3D.new()
		p.unit_size = 6.0
		p.max_distance = 90.0
		p.bus = "SFX"
		add_child(p)
		_pool.append(p)
	_breath = AudioStreamPlayer3D.new()
	_breath.stream = _load("res://assets/audio/breath_loop.wav", true)
	_breath.unit_size = 4.0
	_breath.volume_db = -40.0
	_breath.bus = "SFX"
	add_child(_breath)
	_voice = AudioStreamPlayer3D.new()
	_voice.unit_size = 10.0
	_voice.bus = "SFX"
	add_child(_voice)
	_dust = _make_particles(Color(0.55, 0.47, 0.33, 0.55), 0.9, 1.6)
	_splash = _make_particles(Color(0.75, 0.85, 0.9, 0.7), 0.5, 3.2)
	horse.footfall.connect(_on_footfall)
	horse.rig.tree.animation_started.connect(_on_anim_started)


static func _load(path: String, loop := false) -> AudioStream:
	if _cache.has(path):
		return _cache[path]
	var s: AudioStream = load(path)
	if loop and s is AudioStreamWAV:
		var w := (s as AudioStreamWAV).duplicate() as AudioStreamWAV
		w.loop_mode = AudioStreamWAV.LOOP_FORWARD
		w.loop_end = int(w.get_length() * w.mix_rate)
		s = w
	_cache[path] = s
	return s


func _make_particles(col: Color, life: float, up: float) -> GPUParticles3D:
	var p := GPUParticles3D.new()
	p.amount = 64
	p.lifetime = life
	p.one_shot = false
	p.emitting = false
	p.explosiveness = 0.0
	p.local_coords = false
	var m := ParticleProcessMaterial.new()
	m.direction = Vector3(0, 1, 0)
	m.spread = 60.0
	m.initial_velocity_min = 0.4
	m.initial_velocity_max = up
	m.gravity = Vector3(0, -2.5, 0)
	m.damping_min = 1.5
	m.damping_max = 3.0
	m.scale_min = 0.6
	m.scale_max = 1.6
	var curve := CurveTexture.new()
	var c := Curve.new()
	c.add_point(Vector2(0, 0.3))
	c.add_point(Vector2(0.3, 1.0))
	c.add_point(Vector2(1, 1.4))
	curve.curve = c
	m.scale_curve = curve
	var grad := Gradient.new()
	grad.set_color(0, col)
	grad.set_color(1, Color(col.r, col.g, col.b, 0.0))
	var gt := GradientTexture1D.new()
	gt.gradient = grad
	m.color_ramp = gt
	p.process_material = m
	var q := QuadMesh.new()
	q.size = Vector2(0.45, 0.45)
	var qm := StandardMaterial3D.new()
	qm.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	qm.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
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


func _on_footfall(surface: String, pos: Vector3, strength: float) -> void:
	var set: Array = _streams.get(surface, _streams["grass"])
	var pl := _pool[_pool_i]
	_pool_i = (_pool_i + 1) % _pool.size()
	pl.stream = set[randi() % set.size()]
	pl.global_position = pos
	pl.pitch_scale = randf_range(0.9, 1.12)
	pl.volume_db = linear_to_db(clampf(strength, 0.2, 1.0)) + (0.0 if local_player else -4.0)
	pl.play()
	if surface == "water":
		_burst(_splash, pos, 12)
	elif absf(horse.speed) > 5.0 and surface != "rock":
		_burst(_dust, pos, int(4 + strength * 6))


func _burst(p: GPUParticles3D, pos: Vector3, n: int) -> void:
	var xf := Transform3D(Basis(), pos + Vector3(0, 0.1, 0))
	for i in n:
		p.emit_particle(xf, Vector3(randf_range(-0.6, 0.6), randf_range(0.3, 1.2), randf_range(-0.6, 0.6)),
			Color.WHITE, Color.WHITE, GPUParticles3D.EMIT_FLAG_POSITION | GPUParticles3D.EMIT_FLAG_VELOCITY)


func _process(delta: float) -> void:
	var sp := absf(horse.speed)
	var target := -40.0
	if sp > 8.0 and not horse.flying:
		target = -12.0 + (1.0 - horse.stamina / maxf(horse.stats.get("stamina", 100.0), 1.0)) * 6.0
	_breath.volume_db = lerpf(_breath.volume_db, target, 1.0 - exp(-2.0 * delta))
	if _breath.volume_db > -38.0 and not _breath.playing:
		_breath.play()
	elif _breath.volume_db <= -39.0 and _breath.playing:
		_breath.stop()
	if sp < 0.3:
		_snort_t -= delta
		if _snort_t <= 0.0:
			_snort_t = randf_range(9.0, 20.0)
			play_voice("snort")
	if not _dust.emitting and false:
		_dust.emitting = true


func _on_anim_started(anim: StringName) -> void:
	if String(anim).ends_with("rear"):
		play_voice("whinny")


func play_voice(name: String) -> void:
	_voice.stream = _load("res://assets/audio/%s.wav" % name)
	_voice.pitch_scale = randf_range(0.92, 1.08)
	_voice.global_position = horse.rig.bone_world("Head").origin
	_voice.play()
