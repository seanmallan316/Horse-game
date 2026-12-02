class_name Atmosphere
extends Node3D
## Sun, sky, fog, day/night and weather for the current realm.
##
## A full day lasts DAY_MINUTES real minutes. Weather picks from the realm's
## list every few minutes and blends over ~20 s: clouds, wind in the grass,
## fog, light and rain all move together.

const DAY_MINUTES := 24.0
const WEATHER := {
	"clear":  {"clouds": 0.38, "dark": 0.0, "wind": 0.8, "fog": 1.0, "rain": 0.0, "light": 1.0},
	"breezy": {"clouds": 0.45, "dark": 0.0, "wind": 1.6, "fog": 1.0, "rain": 0.0, "light": 1.0},
	"cloudy": {"clouds": 0.68, "dark": 0.25, "wind": 1.2, "fog": 1.4, "rain": 0.0, "light": 0.7},
	"rain":   {"clouds": 0.9, "dark": 0.7, "wind": 1.8, "fog": 2.6, "rain": 1.0, "light": 0.42},
	"mist":   {"clouds": 0.6, "dark": 0.2, "wind": 0.4, "fog": 5.0, "rain": 0.0, "light": 0.65},
	"hot":    {"clouds": 0.1, "dark": 0.0, "wind": 0.5, "fog": 1.3, "rain": 0.0, "light": 1.12},
	"snow":   {"clouds": 0.85, "dark": 0.35, "wind": 1.0, "fog": 3.0, "rain": 0.0, "light": 0.6, "snow": 1.0},
	"dust":   {"clouds": 0.25, "dark": 0.1, "wind": 2.2, "fog": 3.5, "rain": 0.0, "light": 0.8},
}

var time_of_day := 16.3          # hours; golden afternoon like the reference footage
var day_speed := 24.0 / (DAY_MINUTES * 60.0)
var weather := "clear"
var env: Environment
var sun: DirectionalLight3D
var sky_mat: ShaderMaterial
var grass_mat: ShaderMaterial
var rain: GPUParticles3D
var snow_fx: GPUParticles3D
var _w := {}                     # current blended weather values
var _weather_t := 180.0
var night_amount := 0.0          # 0 day .. 1 night (town windows and lamps follow it)
var rainbow: MeshInstance3D
var _rain_memory := 0.0          # how recently it rained hard (for rainbows)
var _def: Dictionary

## Photographed sky series (hour, Poly Haven HDRI). Blended pairwise by time.
const SKY_SERIES := [[5.6, "qwantani_dawn_puresky"], [6.4, "qwantani_sunrise_puresky"], [7.9, "qwantani_morning_puresky"],
	[9.8, "qwantani_mid_morning_puresky"], [12.3, "qwantani_noon_puresky"], [15.0, "qwantani_afternoon_puresky"],
	[16.9, "qwantani_late_afternoon_puresky"], [18.2, "qwantani_sunset_puresky"], [19.0, "qwantani_dusk_2_puresky"],
	[21.0, "qwantani_night_puresky"]]
var _suns := {}
var _sky_tex := {}
var _pair := [-1, -1]
var _sky_res := "2k"
var hdri_enabled := false


func setup(grass_m: ShaderMaterial, noise_tex: Texture2D, noise_tex2: Texture2D, quality: int) -> void:
	grass_mat = grass_m
	sky_mat = ShaderMaterial.new()
	sky_mat.shader = preload("res://shaders/sky.gdshader")
	sky_mat.set_shader_parameter("cloud_noise", noise_tex)
	sky_mat.set_shader_parameter("cloud_detail", noise_tex2)
	var sky := Sky.new()
	sky.sky_material = sky_mat
	sky.process_mode = Sky.PROCESS_MODE_INCREMENTAL
	sky.radiance_size = Sky.RADIANCE_SIZE_128
	env = Environment.new()
	env.background_mode = Environment.BG_SKY
	env.sky = sky
	env.ambient_light_source = Environment.AMBIENT_SOURCE_SKY
	env.ambient_light_sky_contribution = 1.0
	env.ambient_light_energy = 1.0
	env.reflected_light_source = Environment.REFLECTION_SOURCE_SKY
	env.tonemap_mode = Environment.TONE_MAPPER_AGX
	env.tonemap_exposure = 1.05
	env.fog_enabled = true
	env.fog_mode = Environment.FOG_MODE_EXPONENTIAL
	env.fog_light_color = Color(0.7, 0.78, 0.88)
	env.fog_sun_scatter = 0.25
	env.fog_aerial_perspective = 0.85
	env.fog_sky_affect = 0.25
	env.adjustment_enabled = true
	env.adjustment_saturation = 1.12
	env.adjustment_contrast = 1.05
	env.glow_enabled = true
	env.glow_intensity = 0.35
	env.glow_bloom = 0.04
	if quality >= 2:
		env.ssao_enabled = true
		env.ssao_radius = 1.2
		env.ssao_intensity = 1.6
		env.ssil_enabled = true
		env.ssil_radius = 4.0
		env.ssil_intensity = 0.8
		env.ssr_enabled = true
		env.ssr_max_steps = 48
		# volumetric fog: light shafts through clouds and trees, haze in valleys
		env.volumetric_fog_enabled = true
		env.volumetric_fog_density = 0.006
		env.volumetric_fog_anisotropy = 0.72
		env.volumetric_fog_length = 160.0
		env.volumetric_fog_detail_spread = 2.0
		env.volumetric_fog_sky_affect = 0.0
		env.volumetric_fog_ambient_inject = 0.15
		env.volumetric_fog_albedo = Color(0.92, 0.94, 1.0)
	var we := WorldEnvironment.new()
	we.environment = env
	add_child(we)
	sun = DirectionalLight3D.new()
	sun.shadow_enabled = true
	sun.directional_shadow_mode = DirectionalLight3D.SHADOW_PARALLEL_4_SPLITS if quality >= 1 else DirectionalLight3D.SHADOW_PARALLEL_2_SPLITS
	sun.directional_shadow_max_distance = 160.0 if quality >= 1 else 60.0
	sun.shadow_blur = 1.5
	sun.light_angular_distance = 0.6
	add_child(sun)
	rain = _make_rain()
	add_child(rain)
	snow_fx = _make_snow()
	add_child(snow_fx)


func _load_sky_data() -> void:
	# desktop: 2k HDR photographs; web and phones: small 8-bit versions
	_sky_res = "web" if (OS.has_feature("web") or OS.has_feature("mobile") or Game.quality == 0) else "2k"
	if not ResourceLoader.exists(_sky_path(SKY_SERIES[0][1])):
		_sky_res = "2k" if _sky_res == "web" else "web"
	sky_mat.set_shader_parameter("hdri_ldr", 1.0 if _sky_res == "web" else 0.0)
	if FileAccess.file_exists("res://assets/sky/sky_suns.json"):
		_suns = JSON.parse_string(FileAccess.get_file_as_string("res://assets/sky/sky_suns.json"))
	hdri_enabled = not "--nohdri" in OS.get_cmdline_user_args() and not _suns.is_empty() and ResourceLoader.exists(_sky_path(SKY_SERIES[0][1]))
	sky_mat.set_shader_parameter("hdri_on", 1.0 if hdri_enabled else 0.0)


func _sky_path(name: String) -> String:
	return "res://assets/sky/%s/%s.%s" % [_sky_res, name, "webp" if _sky_res == "web" else "hdr"]


func _sky(name: String) -> Texture2D:
	if not _sky_tex.has(name):
		_sky_tex[name] = load(_sky_path(name))
	return _sky_tex[name]


## Picks the two photographed skies around the current hour, sets the blend,
## and returns the photographed sun direction (az, el) at this moment.
func _update_hdri() -> Vector2:
	var n := SKY_SERIES.size()
	var t := time_of_day
	var i := n - 1
	for j in n:
		if t >= SKY_SERIES[j][0]:
			i = j
	var t0: float = SKY_SERIES[i][0]
	var j2 := (i + 1) % n
	var t1: float = SKY_SERIES[j2][0] + (24.0 if j2 == 0 else 0.0)
	if t < SKY_SERIES[0][0]:
		t += 24.0
	var f := clampf((t - t0) / maxf(t1 - t0, 0.01), 0.0, 1.0)
	if _pair[0] != i or _pair[1] != j2:
		_pair = [i, j2]
		sky_mat.set_shader_parameter("hdri_a", _sky(SKY_SERIES[i][1]))
		sky_mat.set_shader_parameter("hdri_b", _sky(SKY_SERIES[j2][1]))
	sky_mat.set_shader_parameter("hdri_mix", f * f * (3.0 - 2.0 * f))
	var a: Array = _suns.get(SKY_SERIES[i][1], [0.0, 0.5])
	var b: Array = _suns.get(SKY_SERIES[j2][1], [0.0, 0.5])
	return Vector2(lerp_angle(float(a[0]), float(b[0]), f), lerpf(float(a[1]), float(b[1]), f))


func configure(def: Dictionary) -> void:
	if _suns.is_empty():
		_load_sky_data()
	_def = def
	sky_mat.set_shader_parameter("zenith", def.zenith)
	sky_mat.set_shader_parameter("horizon", def.horizon)
	weather = def.weather[0]
	_w = WEATHER[weather].duplicate()
	_weather_t = randf_range(150.0, 300.0)


func _make_rain() -> GPUParticles3D:
	var p := GPUParticles3D.new()
	p.amount = 3000
	p.lifetime = 1.2
	p.visibility_aabb = AABB(Vector3(-30, -30, -30), Vector3(60, 60, 60))
	var m := ParticleProcessMaterial.new()
	m.emission_shape = ParticleProcessMaterial.EMISSION_SHAPE_BOX
	m.emission_box_extents = Vector3(28, 1, 28)
	m.direction = Vector3(0.15, -1, 0.05)
	m.spread = 3.0
	m.initial_velocity_min = 16.0
	m.initial_velocity_max = 20.0
	m.gravity = Vector3(0, -10, 0)
	p.process_material = m
	var q := QuadMesh.new()
	q.size = Vector2(0.012, 0.42)
	var qm := StandardMaterial3D.new()
	qm.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	qm.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	qm.albedo_color = Color(0.8, 0.85, 0.95, 0.16)
	qm.billboard_mode = BaseMaterial3D.BILLBOARD_FIXED_Y
	q.material = qm
	p.draw_pass_1 = q
	p.emitting = false
	p.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	return p


func _make_snow() -> GPUParticles3D:
	var p := GPUParticles3D.new()
	p.amount = 2500
	p.lifetime = 6.0
	p.emitting = false
	p.visibility_aabb = AABB(Vector3(-30, -30, -30), Vector3(60, 60, 60))
	var m := ParticleProcessMaterial.new()
	m.emission_shape = ParticleProcessMaterial.EMISSION_SHAPE_BOX
	m.emission_box_extents = Vector3(26, 1, 26)
	m.direction = Vector3(0.2, -1, 0.1)
	m.spread = 15.0
	m.initial_velocity_min = 1.0
	m.initial_velocity_max = 2.0
	m.gravity = Vector3(0, -0.6, 0)
	m.turbulence_enabled = true
	m.turbulence_noise_strength = 1.2
	p.process_material = m
	var q := QuadMesh.new()
	q.size = Vector2(0.05, 0.05)
	var qm := StandardMaterial3D.new()
	qm.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	qm.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	qm.albedo_color = Color(1, 1, 1, 0.85)
	qm.billboard_mode = BaseMaterial3D.BILLBOARD_ENABLED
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
	return p


func set_weather(w: String) -> void:
	if WEATHER.has(w):
		weather = w


func _process(delta: float) -> void:
	if sun == null or _def.is_empty():
		return
	time_of_day = fposmod(time_of_day + delta * day_speed, 24.0)
	_weather_t -= delta
	if _weather_t <= 0.0:
		_weather_t = randf_range(180.0, 360.0)
		var opts: Array = _def.weather
		weather = opts[randi() % opts.size()]
	var target: Dictionary = WEATHER[weather]
	var k := 1.0 - exp(-delta / 6.0)
	for key in ["clouds", "dark", "wind", "fog", "rain", "light", "snow"]:
		var tv := float(target.get(key, 0.0))
		_w[key] = lerpf(float(_w.get(key, tv)), tv, k)

	# sun path: rises at 6, sets at 18, tilted to the south
	var day_f := (time_of_day - 6.0) / 12.0
	var elev := sin(day_f * PI) * deg_to_rad(58.0)
	var az := lerpf(deg_to_rad(100.0), deg_to_rad(260.0), clampf(day_f, 0.0, 1.0))
	var is_day := elev > -0.05
	var moon := not is_day
	if moon:
		var nf := fposmod(time_of_day - 18.0, 24.0) / 12.0
		elev = sin(nf * PI) * deg_to_rad(45.0)
		az = lerpf(deg_to_rad(100.0), deg_to_rad(260.0), nf)
	sun.rotation = Vector3(-maxf(elev, 0.04), az, 0.0)
	var night := 1.0 - smoothstep(-0.12, 0.12, sin(day_f * PI) * 0.6)
	night_amount = night
	if hdri_enabled:
		var ae := _update_hdri()
		if not moon:
			# aim the light at the sun in the photograph
			var e := maxf(ae.y, 0.03)
			var sd := Vector3(sin(ae.x) * cos(e), sin(e), -cos(ae.x) * cos(e))
			sun.global_basis = Basis.looking_at(-sd, Vector3.UP)
			elev = e
		sky_mat.set_shader_parameter("overcast", clampf(float(_w.dark) * 1.25, 0.0, 1.0))
		sky_mat.set_shader_parameter("hdri_exposure", 0.85 * float(_w.light))
	var low := 1.0 - smoothstep(0.05, 0.45, maxf(elev, 0.0))
	var sunset := low * (1.0 - night)
	var light: float = _w.light
	if moon:
		sun.light_color = Color(0.55, 0.65, 0.9)
		sun.light_energy = 0.12
	else:
		sun.light_color = Color(1.0, 0.96, 0.9).lerp(Color(1.0, 0.62, 0.35), sunset)
		sun.light_energy = lerpf(2.1, 1.1, sunset) * light
	sky_mat.set_shader_parameter("night", night)
	sky_mat.set_shader_parameter("sunset_amount", sunset * 0.9)
	sky_mat.set_shader_parameter("coverage", _w.clouds)
	sky_mat.set_shader_parameter("cloud_dark", _w.dark)
	env.ambient_light_energy = lerpf(1.0, 0.25, night) * lerpf(1.0, 0.8, _w.dark)
	env.fog_density = float(_def.fog_density) * float(_w.fog)
	if env.volumetric_fog_enabled:
		env.volumetric_fog_density = 0.004 * float(_w.fog) + sunset * 0.004 + (0.006 if weather == "mist" else 0.0)
		env.volumetric_fog_albedo = Color(0.92, 0.94, 1.0).lerp(Color(0.9, 0.7, 0.5), 0.5 if weather == "dust" else 0.0)
	var fogc := Color(_def.horizon).lerp(Color(0.95, 0.65, 0.45), sunset * 0.5).lerp(Color(0.04, 0.05, 0.09), night)
	fogc = fogc.lerp(Color(0.45, 0.47, 0.5), _w.dark * 0.6)
	if weather == "dust":
		fogc = fogc.lerp(Color(0.75, 0.55, 0.38), 0.6)
	if Game.compat:
		# no aerial perspective on the web renderer: thinner, sky-tinted fog
		env.fog_density *= 0.4
		fogc = fogc.lerp(Color(_def.zenith), 0.35)
	env.fog_light_color = fogc
	if grass_mat:
		grass_mat.set_shader_parameter("wind_strength", _w.wind)
	var snowing := float(_w.get("snow", 0.0))
	if snow_fx:
		snow_fx.emitting = snowing > 0.3
		snow_fx.amount_ratio = clampf(snowing, 0.0, 1.0)
		var cam2 := get_viewport().get_camera_3d()
		if cam2:
			snow_fx.global_position = cam2.global_position + Vector3(0, 10, 0)
	rain.emitting = _w.rain > 0.3
	rain.amount_ratio = clampf(_w.rain, 0.0, 1.0)
	var cam := get_viewport().get_camera_3d()
	if cam:
		rain.global_position = cam.global_position + Vector3(0, 14, 0)
	Audio.rain_amount = _w.rain
	Game.rain_level = _w.rain
	var wet_target := clampf(_w.rain * 1.2, 0.0, 1.0)
	Game.ground_wet = move_toward(Game.ground_wet, wet_target, delta / (25.0 if wet_target > Game.ground_wet else 160.0))
	Game.cold = clampf(night * 0.7 + float(_def.get("cold", 0.0)) + _w.rain * 0.2, 0.0, 1.0)
	Audio.wind_amount = clampf(_w.wind / 2.0, 0.0, 1.0)
	_update_rainbow(delta, elev, az, night)


## After a shower, with the sun out behind you, a rainbow stands in the sky.
func _update_rainbow(delta: float, elev: float, az: float, night: float) -> void:
	var rain_now := float(_w.get("rain", 0.0))
	if rain_now > 0.5:
		_rain_memory = 1.0
	else:
		_rain_memory = maxf(_rain_memory - delta / 150.0, 0.0)
	var want := _rain_memory * smoothstep(0.55, 0.15, rain_now) * (1.0 - night) * (1.0 - smoothstep(0.55, 0.75, elev))
	if _def.get("rainbows", false) or _def.get("id", "") == "rainy_hills":
		want = maxf(want, float(_def.get("force_rainbow", 0.0)))
	else:
		want = 0.0
	if rainbow == null:
		if want < 0.01:
			return
		rainbow = MeshInstance3D.new()
		var tm := TorusMesh.new()
		tm.inner_radius = 0.9
		tm.outer_radius = 1.0
		tm.rings = 96
		tm.ring_segments = 8
		rainbow.mesh = tm
		var sm := ShaderMaterial.new()
		sm.shader = load("res://shaders/rainbow.gdshader")
		rainbow.material_override = sm
		rainbow.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
		rainbow.extra_cull_margin = 10000.0
		add_child(rainbow)
	var cam := get_viewport().get_camera_3d()
	if cam == null:
		return
	rainbow.visible = want > 0.01
	if not rainbow.visible:
		return
	(rainbow.material_override as ShaderMaterial).set_shader_parameter("strength", want)
	# centred on the anti-solar point, far away, facing the viewer
	# a DirectionalLight shines along its -Z, so its -Z points away from the sun:
	# exactly where a rainbow's centre (the anti-solar point) lies
	var anti := -sun.global_basis.z
	anti.y = minf(anti.y, -0.05)
	var dist := 1800.0
	var centre := cam.global_position + anti.normalized() * dist
	var r := dist * tan(deg_to_rad(42.0))
	rainbow.global_position = centre
	var ya := (cam.global_position - centre).normalized()
	var xa := Vector3.UP.cross(ya).normalized()
	var za := xa.cross(ya)
	rainbow.global_transform = Transform3D(Basis(xa * r, ya * r * 0.02, za * r), centre)


func hour_text() -> String:
	return "%02d:%02d" % [int(time_of_day), int(fposmod(time_of_day, 1.0) * 60.0)]
