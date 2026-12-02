class_name HorseFX
extends Node3D
## Sound and particles for one horse.
##  Sound: hoof strikes per surface, one breath per stride at the gallop (horses
##  breathe in step with their legs), saddle creak and tack jingle in rhythm,
##  landing thud, splashes, snorts at rest, a whinny when rearing.
##  Particles: dust that hangs in dry air, turf and dirt clods flung by the
##  hooves, water spray, breath vapour on cold days. Hoofprints in soft ground.

const SURF_SETS := {"grass": ["hoof_grass_", 4], "dirt": ["hoof_dirt_", 4], "sand": ["hoof_sand_", 4],
	"rock": ["hoof_rock_", 4], "water": ["hoof_water_", 3]}

var horse: Horse
var local_player := false
var _streams := {}
var _pool: Array[AudioStreamPlayer3D] = []
var _pool_i := 0
var _breath: AudioStreamPlayer3D
var _calm: AudioStreamPlayer3D     # resting breaths while standing or walking
var _voice: AudioStreamPlayer3D
var _tack: AudioStreamPlayer3D
var _dust: GPUParticles3D
var _splash: GPUParticles3D
var _clods: GPUParticles3D
var _vapor: GPUParticles3D
var _snort_t := 8.0
var _stride_count := 0
var _was_air := false
var _gallop_time := 0.0
static var _cache := {}


func _ready() -> void:
	for k in SURF_SETS.keys():
		var set: Array = SURF_SETS[k]
		var arr := []
		for i in range(1, int(set[1]) + 1):
			var s := _load("res://assets/audio/%s%d.wav" % [set[0], i])
			if s == null:
				s = _load("res://assets/audio/hoof_dirt_%d.wav" % i)
			arr.append(s)
		_streams[k] = arr
	for i in 6:
		var p := AudioStreamPlayer3D.new()
		p.unit_size = 6.0
		p.max_distance = 90.0
		p.bus = "SFX"
		add_child(p)
		_pool.append(p)
	_breath = AudioStreamPlayer3D.new()
	_breath.unit_size = 5.0
	_breath.bus = "SFX"
	add_child(_breath)
	_voice = AudioStreamPlayer3D.new()
	_voice.unit_size = 10.0
	_voice.bus = "SFX"
	add_child(_voice)
	_calm = AudioStreamPlayer3D.new()
	_calm.unit_size = 2.5
	_calm.max_distance = 14.0
	_calm.bus = "Calm"
	_calm.stream = _load("res://assets/audio/breath_loop.wav", true)
	_calm.volume_db = 0.0
	add_child(_calm)
	_tack = AudioStreamPlayer3D.new()
	_tack.unit_size = 3.0
	_tack.bus = "SFX"
	add_child(_tack)
	var low := Game.quality == 0
	_dust = _make_particles(Color(0.62, 0.54, 0.40, 0.42), 2.2, 1.4, 0.7, 96 if not low else 32, true)
	_splash = _make_particles(Color(0.8, 0.88, 0.92, 0.75), 0.7, 3.6, 0.2, 64, false)
	_clods = _make_particles(Color(0.18, 0.14, 0.09, 1.0), 0.9, 4.0, 0.09, 64 if not low else 16, false)
	(_clods.process_material as ParticleProcessMaterial).gravity = Vector3(0, -14, 0)
	_vapor = _make_particles(Color(0.92, 0.94, 0.97, 0.35), 1.4, 0.5, 0.35, 32, true)
	(_vapor.process_material as ParticleProcessMaterial).gravity = Vector3(0, 0.25, 0)
	horse.footfall.connect(_on_footfall)
	horse.landed.connect(_on_landed)
	horse.rig.wing_beat.connect(func(): _play(_tack, "crystal_wing_flap", -8.0))
	horse.rig.tree.animation_started.connect(_on_anim_started)


## Loads (and caches) a sound; returns null if the file isn't in the project.
static func _load(path: String, loop := false) -> AudioStream:
	var key := path + ("#loop" if loop else "")
	if _cache.has(key):
		return _cache[key]
	# recorded loops and long one-shots ship as OGG Vorbis, short hits as WAV
	var ogg := path.get_basename() + ".ogg"
	if ResourceLoader.exists(ogg):
		path = ogg
	elif not ResourceLoader.exists(path):
		_cache[key] = null
		return null
	var s: AudioStream = load(path)
	if s is AudioStreamOggVorbis:
		if loop:
			var o := (s as AudioStreamOggVorbis).duplicate() as AudioStreamOggVorbis
			o.loop = true
			s = o
	elif loop and s is AudioStreamWAV:
		var w := (s as AudioStreamWAV).duplicate() as AudioStreamWAV
		w.loop_mode = AudioStreamWAV.LOOP_FORWARD
		w.loop_end = int(w.get_length() * w.mix_rate)
		s = w
	_cache[key] = s
	return s


func _make_particles(col: Color, life: float, up: float, size: float, amount: int, soft: bool) -> GPUParticles3D:
	var p := GPUParticles3D.new()
	p.amount = amount
	p.lifetime = life
	p.emitting = false
	p.local_coords = false
	p.visibility_aabb = AABB(Vector3(-20, -5, -20), Vector3(40, 20, 40))
	var m := ParticleProcessMaterial.new()
	m.direction = Vector3(0, 1, 0)
	m.spread = 60.0
	m.initial_velocity_min = 0.4
	m.initial_velocity_max = up
	m.gravity = Vector3(0, -2.5, 0)
	m.damping_min = 1.5 if soft else 0.2
	m.damping_max = 3.0 if soft else 0.6
	m.scale_min = 0.6
	m.scale_max = 1.6
	m.angle_min = -180.0
	m.angle_max = 180.0
	var curve := CurveTexture.new()
	var c := Curve.new()
	c.add_point(Vector2(0, 0.3 if soft else 1.0))
	c.add_point(Vector2(0.3, 1.0))
	c.add_point(Vector2(1, 2.2 if soft else 0.8))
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
	q.size = Vector2(size, size)
	var qm := StandardMaterial3D.new()
	qm.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	qm.vertex_color_use_as_albedo = true
	qm.billboard_mode = BaseMaterial3D.BILLBOARD_PARTICLES
	qm.particles_anim_h_frames = 1
	if soft and not Game.compat:
		# lit, soft-edged smoke so dust picks up the sun
		qm.shading_mode = BaseMaterial3D.SHADING_MODE_PER_VERTEX
		qm.proximity_fade_enabled = true
		qm.proximity_fade_distance = 0.6
	else:
		qm.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	var g2 := GradientTexture2D.new()
	var rg := Gradient.new()
	rg.set_color(0, Color(1, 1, 1, 1))
	rg.set_color(1, Color(1, 1, 1, 0))
	g2.gradient = rg
	g2.fill = GradientTexture2D.FILL_RADIAL
	g2.fill_from = Vector2(0.5, 0.5)
	g2.fill_to = Vector2(1.0 if soft else 0.75, 0.5)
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
	# hoofbeats lead the mix: the rider's own horse sits right under the camera
	pl.volume_db = linear_to_db(clampf(strength, 0.25, 1.0)) + (3.0 if local_player else -3.0)
	pl.play()
	var sp := absf(horse.speed)
	var back := -horse.forward()
	if surface == "water":
		_burst(_splash, pos, 14, back * 0.6 + Vector3(0, 1.6, 0), 1.2)
	else:
		var dry := 1.0 - Game.ground_wet
		if sp > 4.5 and surface != "rock":
			var n := int((3 + strength * 7) * (1.6 if surface == "sand" else 1.0) * dry)
			_burst(_dust, pos + Vector3(0, 0.15, 0), n, back * sp * 0.08 + Vector3(0, 0.5, 0), 0.6)
		if sp > 7.0 and surface != "rock":
			var cn := int(2 + strength * 4)
			_set_clod_color(surface)
			_burst(_clods, pos + Vector3(0, 0.05, 0), cn, back * (1.5 + sp * 0.18) + Vector3(0, 2.6, 0), 1.4)
	if Game.main and Game.main.marks and (local_player or global_position.distance_to(Game.player.global_position) < 40.0):
		Game.main.marks.place(pos, horse.heading, surface)
	# stride-locked rhythm: one breath per stride at the canter/gallop
	_stride_count += 1
	if sp > 6.5 and _stride_count % 4 == 0:
		_play(_breath, "gallop_breath_%d" % (randi() % 3 + 1), -2.0 + (1.0 - horse.stamina / maxf(horse.stats.get("stamina", 100.0), 1.0)) * 6.0)
		_breath.global_position = horse.rig.bone_world("Head_end").origin
		if Game.cold > 0.3:
			_burst(_vapor, _breath.global_position, 4, horse.forward() * (sp * 0.5) + Vector3(0, -0.3, 0), 0.25)
	if horse.rig.has_meta("rider") or local_player:
		if _stride_count % 6 == 0 and sp > 1.0:
			_play(_tack, "saddle_creak_%d" % (randi() % 3 + 1), -14.0)
		elif _stride_count % 5 == 0 and sp > 3.0:
			_play(_tack, "tack_jingle_%d" % (randi() % 3 + 1), -16.0)


## The web renderer can't emit particles one by one: fire a short one-shot
## copy of the emitter at the hoof instead (pooled).
var _compat_pool := {}
func _burst_compat(p: GPUParticles3D, pos: Vector3, n: int, vel: Vector3, jitter: float) -> void:
	if not _compat_pool.has(p):
		var arr := []
		for i in 4:
			var c := p.duplicate() as GPUParticles3D
			c.one_shot = true
			c.explosiveness = 0.9
			c.process_material = (p.process_material as ParticleProcessMaterial).duplicate()
			add_child(c)
			arr.append(c)
		_compat_pool[p] = [arr, 0]
	var entry: Array = _compat_pool[p]
	var c: GPUParticles3D = entry[0][entry[1]]
	entry[1] = (entry[1] + 1) % entry[0].size()
	var m := c.process_material as ParticleProcessMaterial
	m.direction = vel.normalized() if vel.length() > 0.01 else Vector3.UP
	m.initial_velocity_min = vel.length() * 0.6
	m.initial_velocity_max = vel.length() + jitter * 2.0
	m.spread = 25.0 + jitter * 20.0
	c.amount = maxi(n, 2)
	c.global_position = pos
	c.restart()
	c.emitting = true


func _set_clod_color(surface: String) -> void:
	var col := Color(0.16, 0.12, 0.08)
	if surface == "grass" and Game.ground_wet < 0.4:
		col = Color(0.12, 0.17, 0.06)
	elif surface == "sand":
		col = Color(0.5, 0.34, 0.2)
	elif surface == "snow":
		col = Color(0.85, 0.88, 0.95)
	var pm := _clods.process_material as ParticleProcessMaterial
	var gt := pm.color_ramp as GradientTexture1D
	gt.gradient.set_color(0, col)
	gt.gradient.set_color(1, Color(col.r, col.g, col.b, 0.0))


func _burst(p: GPUParticles3D, pos: Vector3, n: int, vel: Vector3, jitter: float) -> void:
	if Game.compat:
		_burst_compat(p, pos, n, vel, jitter)
		return
	var xf := Transform3D(Basis(), pos)
	for i in n:
		var v := vel + Vector3(randf_range(-1, 1), randf_range(-0.3, 1.0), randf_range(-1, 1)) * jitter
		p.emit_particle(xf, v, Color.WHITE, Color.WHITE, GPUParticles3D.EMIT_FLAG_POSITION | GPUParticles3D.EMIT_FLAG_VELOCITY)


func _play(player: AudioStreamPlayer3D, name: String, vol: float) -> void:
	var s := _load("res://assets/audio/%s.wav" % name)
	if s == null:
		return
	player.stream = s
	player.volume_db = vol + (0.0 if local_player else -4.0)
	player.pitch_scale = randf_range(0.94, 1.06)
	player.play()


func _on_landed(impact: float) -> void:
	if impact < 3.0:
		return
	var p := horse.global_position
	if WorldGen.water_height(p.x, p.z) > p.y:
		_play(_voice, "splash_big", 0.0)
		_burst(_splash, p, 40, Vector3(0, 3.0, 0), 2.2)
	else:
		_play(_voice, "land_thud", linear_to_db(clampf(impact / 8.0, 0.3, 1.0)))
		_burst(_dust, p, 18, Vector3(0, 0.6, 0), 1.6)


func _process(delta: float) -> void:
	if _calm and local_player and is_instance_valid(horse) and horse.rig and horse.rig.skeleton:
		# the rider's own horse: soft resting breaths fade in when it stands or
		# walks, out when it works (faded on its bus so the web build hears it)
		if not _calm.playing and _calm.stream:
			_calm.play(randf() * 5.0)
		var sp := absf(horse.speed)
		var want := (1.0 - smoothstep(1.5, 3.5, sp)) * (0.55 + 0.45 * horse.rig.effort)
		Audio.fade_bus("Calm", want * 0.5, 1.0 - exp(-delta * 2.0))
		_calm.global_position = horse.rig.bone_world("Head_end").origin
	elif _calm and _calm.playing and not local_player:
		_calm.stop()
	if absf(horse.speed) > 10.0:
		_gallop_time += delta
	elif absf(horse.speed) < 1.0 and _gallop_time > 15.0:
		_gallop_time = 0.0
		play_voice("snort")
		_snort_t = randf_range(4.0, 7.0)
	if absf(horse.speed) < 0.3:
		_snort_t -= delta
		if _snort_t <= 0.0:
			_snort_t = randf_range(9.0, 20.0)
			play_voice("snort")
			if Game.cold > 0.3:
				_burst(_vapor, horse.rig.bone_world("Head_end").origin, 8, horse.forward() * 0.8, 0.2)


func _on_anim_started(anim: StringName) -> void:
	if String(anim).ends_with("rear"):
		play_voice("whinny")


func play_voice(name: String) -> void:
	var s := _load("res://assets/audio/%s.wav" % name)
	if s == null:
		return
	_voice.stream = s
	_voice.pitch_scale = randf_range(0.92, 1.08)
	_voice.global_position = horse.rig.bone_world("Head").origin
	_voice.play()
