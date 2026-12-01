class_name PostFX
extends CanvasLayer
## Drives the full-screen finishing shader (shaders/post.gdshader): speed blur,
## lens flare with terrain occlusion, rain on the lens, lightning flash and a
## soft blur behind menus.

var mat: ShaderMaterial
var flash := 0.0
var _sun_vis := 0.0
var _blur := 0.0
var _menu := 0.0
var _occ_t := 0.0
var _occluded := false


func _ready() -> void:
	layer = 5
	var rect := ColorRect.new()
	rect.set_anchors_preset(Control.PRESET_FULL_RECT)
	rect.mouse_filter = Control.MOUSE_FILTER_IGNORE
	mat = ShaderMaterial.new()
	mat.shader = preload("res://shaders/post.gdshader")
	rect.material = mat
	add_child(rect)
	process_mode = Node.PROCESS_MODE_ALWAYS
	if Game.quality == 0:
		mat.set_shader_parameter("grain", 0.0)


func _process(delta: float) -> void:
	var vp := get_viewport()
	var cam := vp.get_camera_3d()
	if cam == null:
		return
	var size := vp.get_visible_rect().size
	mat.set_shader_parameter("aspect", size.x / maxf(size.y, 1.0))
	# speed blur ramps in above a canter
	var sp := absf(Game.player.speed) if Game.player else 0.0
	var target := clampf((sp - 9.0) / 9.0, 0.0, 1.0) * (0.75 if Game.quality > 0 else 0.0)
	_blur = lerpf(_blur, target, 1.0 - exp(-4.0 * delta))
	mat.set_shader_parameter("speed_blur", _blur)
	# sun flare
	var atm: Atmosphere = Game.main.atmosphere if Game.main else null
	var vis := 0.0
	if atm and atm.sun:
		var sun_dir := atm.sun.global_basis.z.normalized()   # toward the sun
		var fwd := -cam.global_basis.z
		var facing := fwd.dot(sun_dir)
		if facing > 0.2 and sun_dir.y > 0.0:
			var p := cam.global_position + sun_dir * 1000.0
			if not cam.is_position_behind(p):
				var sp2 := cam.unproject_position(p) / size
				mat.set_shader_parameter("sun_uv", sp2)
				_occ_t -= delta
				if _occ_t <= 0.0:
					_occ_t = 0.15
					_occluded = _terrain_blocks(cam.global_position, sun_dir)
				var on_screen := 1.0 - smoothstep(0.45, 0.75, (sp2 - Vector2(0.5, 0.5)).length())
				vis = smoothstep(0.2, 0.7, facing) * on_screen * (0.0 if _occluded else 1.0)
				vis *= atm.sun.light_energy / 2.1
				mat.set_shader_parameter("sun_color", atm.sun.light_color)
	_sun_vis = lerpf(_sun_vis, vis, 1.0 - exp(-6.0 * delta))
	mat.set_shader_parameter("sun_vis", _sun_vis * (0.6 if Game.quality > 0 else 0.35))
	# rain on the lens, lightning
	var wet := 0.0
	if atm:
		wet = clampf(float(atm._w.get("rain", 0.0)), 0.0, 1.0)
	mat.set_shader_parameter("wet", wet)
	flash = maxf(flash - delta * 6.0, 0.0)
	mat.set_shader_parameter("flash", flash)
	# blur the world behind menus
	var menu_open := Game.main != null and Game.main.ui != null and Game.main.ui._open != null and Game.state != "title"
	_menu = lerpf(_menu, 1.0 if menu_open else 0.0, 1.0 - exp(-8.0 * delta))
	mat.set_shader_parameter("menu_blur", _menu if _menu > 0.02 else 0.0)


func _terrain_blocks(from: Vector3, dir: Vector3) -> bool:
	var d := 8.0
	while d < 3500.0:
		var p := from + dir * d
		if p.y < WorldGen.height(p.x, p.z):
			return true
		d *= 1.45
	return false
