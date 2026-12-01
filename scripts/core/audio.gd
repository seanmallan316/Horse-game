extends Node
## Audio (autoload): dynamic music, ambience and interface sounds.
##
## Music has three moods (explore, race, mystery) that crossfade. Ambience mixes
## wind (always), rushing air (scaled by the player's speed) and rain (weather).

var _music: Array[AudioStreamPlayer] = []
var _active := 0
var _mood := ""
var _wind: AudioStreamPlayer
var _rush: AudioStreamPlayer
var _rain: AudioStreamPlayer
var _rain_heavy: AudioStreamPlayer
var _grass: AudioStreamPlayer
var _fly: AudioStreamPlayer
var grass_amount := 0.0
var fly_amount := 0.0
var _ui: Array[AudioStreamPlayer] = []
var _ui_i := 0
var speed_factor := 0.0
var rain_amount := 0.0
var wind_amount := 0.5
var music_volume := 0.8
var sfx_volume := 1.0


func _ready() -> void:
	process_mode = Node.PROCESS_MODE_ALWAYS
	for b in ["Music", "SFX", "Ambience"]:
		if AudioServer.get_bus_index(b) < 0:
			AudioServer.add_bus()
			AudioServer.set_bus_name(AudioServer.bus_count - 1, b)
			AudioServer.set_bus_send(AudioServer.bus_count - 1, "Master")
	for i in 2:
		var m := AudioStreamPlayer.new()
		m.bus = "Music"
		m.volume_db = -80.0
		add_child(m)
		_music.append(m)
	_wind = _loop_player("wind_loop", "Ambience")
	_rush = _loop_player("rush_loop", "Ambience")
	_rain = _loop_player("rain_loop", "Ambience")
	_rain_heavy = _loop_player("rain_heavy_loop", "Ambience")
	_grass = _loop_player("grass_rustle_loop", "Ambience")
	_fly = _loop_player("fly_wind_loop", "Ambience")
	for i in 4:
		var u := AudioStreamPlayer.new()
		u.bus = "SFX"
		add_child(u)
		_ui.append(u)


func _loop_player(name: String, bus: String) -> AudioStreamPlayer:
	var p := AudioStreamPlayer.new()
	p.stream = HorseFX._load("res://assets/audio/%s.wav" % name, true)
	p.bus = bus
	p.volume_db = -60.0
	add_child(p)
	if p.stream:
		p.play()
	return p


## Room acoustics per realm: canyon walls echo, forests damp, open steppe is dry.
func set_space(realm: String) -> void:
	for bus_name in ["SFX", "Ambience"]:
		var bi := AudioServer.get_bus_index(bus_name)
		while AudioServer.get_bus_effect_count(bi) > 0:
			AudioServer.remove_bus_effect(bi, 0)
		var rv := AudioEffectReverb.new()
		match realm:
			"ember_canyons":
				rv.room_size = 0.85
				rv.damping = 0.25
				rv.wet = 0.22 if bus_name == "SFX" else 0.12
				rv.predelay_msec = 90.0
			"pine_highlands":
				rv.room_size = 0.5
				rv.damping = 0.7
				rv.wet = 0.1
			_:
				rv.room_size = 0.3
				rv.damping = 0.8
				rv.wet = 0.04
		rv.dry = 1.0
		AudioServer.add_bus_effect(bi, rv)


func set_mood(mood: String) -> void:
	if mood == _mood:
		return
	_mood = mood
	var next := 1 - _active
	_music[next].stream = HorseFX._load("res://assets/audio/music_%s.wav" % mood, true)
	_music[next].play()
	var tw := create_tween().set_parallel(true)
	tw.tween_property(_music[next], "volume_db", linear_to_db(music_volume * 0.55), 3.0)
	tw.tween_property(_music[_active], "volume_db", -80.0, 3.0)
	_active = next


func play(name: String, volume := 0.0) -> void:
	var u := _ui[_ui_i]
	_ui_i = (_ui_i + 1) % _ui.size()
	u.stream = HorseFX._load("res://assets/audio/%s.wav" % name)
	# a touch of variation so repeated interface sounds never feel canned
	u.pitch_scale = randf_range(0.97, 1.03) if name.begins_with("ui_") else 1.0
	u.volume_db = volume + randf_range(-0.8, 0.4)
	u.play()


func _process(delta: float) -> void:
	var k := 1.0 - exp(-delta * 2.0)
	_wind.volume_db = lerpf(_wind.volume_db, linear_to_db(0.1 + wind_amount * 0.3), k)
	_rush.volume_db = lerpf(_rush.volume_db, linear_to_db(maxf(speed_factor * speed_factor * 0.32, 0.001)), k)
	_rain.volume_db = lerpf(_rain.volume_db, linear_to_db(maxf(rain_amount * 0.7, 0.001)), k)
	_rain_heavy.volume_db = lerpf(_rain_heavy.volume_db, linear_to_db(maxf((rain_amount - 0.6) * 1.5, 0.001)), k)
	_grass.volume_db = lerpf(_grass.volume_db, linear_to_db(maxf(grass_amount * 0.35, 0.001)), k)
	_fly.volume_db = lerpf(_fly.volume_db, linear_to_db(maxf(fly_amount * 0.7, 0.001)), k)
	AudioServer.set_bus_volume_db(AudioServer.get_bus_index("SFX"), linear_to_db(maxf(sfx_volume, 0.001)))
	# the score swells as you ride harder
	var mus := AudioServer.get_bus_index("Music")
	var swell := 1.0 + speed_factor * 0.5 if _mood == "explore" else 1.0
	AudioServer.set_bus_volume_db(mus, lerpf(AudioServer.get_bus_volume_db(mus), linear_to_db(swell), k))
