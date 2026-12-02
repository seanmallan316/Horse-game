class_name CrystalField
extends Node3D
## Prismara's gift: whatever her hooves touch turns to crystal.
##
## A world-space crystal map (R = strength, G = when it was touched) follows
## the rider; the terrain, grass and scanned plants read it through global
## shader uniforms and turn to crystal there, spreading outward from each
## hoofprint over a second and fading after ~40 s. Clusters of crystal shards
## burst out of every hoofprint (a ring buffer of MultiMesh instances).

const RES := 320               # map texels
const M_PER_PX := 0.35         # 112 m across; light enough to upload on the web
const LIFE := 40.0
const SHARDS := 384

var _img: Image
var _tex: ImageTexture
var _origin := Vector2.ZERO    # world xz of texel (0,0)
var _dirty := false
var _upload_t := 0.0
var _mm: MultiMesh
var _next := 0
var _last_sound := 0.0
var now := 0.0


func _ready() -> void:
	_img = Image.create(RES, RES, false, Image.FORMAT_RGF)
	_img.fill(Color(0, -1000.0, 0))
	_tex = ImageTexture.create_from_image(_img)
	RenderingServer.global_shader_parameter_set("crystal_mask", _tex)
	_set_rect()
	_mm = MultiMesh.new()
	_mm.transform_format = MultiMesh.TRANSFORM_3D
	_mm.use_custom_data = true
	_mm.mesh = CrystalKit.shard_mesh()
	_mm.instance_count = SHARDS
	for i in SHARDS:
		_mm.set_instance_transform(i, Transform3D(Basis.IDENTITY.scaled(Vector3.ONE * 0.001), Vector3(0, -1000, 0)))
		_mm.set_instance_custom_data(i, Color(-1000.0, 0.3, 0, 0))
	var mmi := MultiMeshInstance3D.new()
	mmi.multimesh = _mm
	mmi.material_override = CrystalKit.material("ground")
	mmi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	mmi.extra_cull_margin = 16384.0
	mmi.custom_aabb = AABB(Vector3(-1e5, -1e3, -1e5), Vector3(2e5, 2e3, 2e5))
	add_child(mmi)


func _set_rect() -> void:
	RenderingServer.global_shader_parameter_set("crystal_rect", Vector4(_origin.x, _origin.y, RES * M_PER_PX, RES * M_PER_PX))


func _process(delta: float) -> void:
	now += delta
	RenderingServer.global_shader_parameter_set("crystal_now", now)
	# keep the map centred on the rider (shift it when they wander off)
	if Game.player:
		var p := Vector2(Game.player.global_position.x, Game.player.global_position.z)
		var half := RES * M_PER_PX * 0.5
		var centre := _origin + Vector2(half, half)
		if p.distance_to(centre) > half * 0.45:
			var shift := ((p - centre) / M_PER_PX).round()
			var moved := Image.create(RES, RES, false, Image.FORMAT_RGF)
			moved.fill(Color(0, -1000.0, 0))
			var sh := Vector2i(shift)
			var src := Rect2i(maxi(sh.x, 0), maxi(sh.y, 0), RES - absi(sh.x), RES - absi(sh.y))
			if src.size.x > 0 and src.size.y > 0:
				moved.blit_rect(_img, src, Vector2i(maxi(-sh.x, 0), maxi(-sh.y, 0)))
			_img = moved
			_origin += shift * M_PER_PX
			_set_rect()
			_dirty = true
	_upload_t -= delta
	if _dirty and _upload_t <= 0.0:
		_tex.update(_img)
		_dirty = false
		_upload_t = 0.12


## A hoof touched the ground at world `pos`.
func stamp(pos: Vector3, strength: float, surface: String) -> void:
	var r_m := lerpf(0.9, 1.6, strength)
	var c := (Vector2(pos.x, pos.z) - _origin) / M_PER_PX
	var r := r_m / M_PER_PX
	for y in range(int(c.y - r), int(c.y + r) + 1):
		if y < 0 or y >= RES:
			continue
		for x in range(int(c.x - r), int(c.x + r) + 1):
			if x < 0 or x >= RES:
				continue
			var d := Vector2(x, y).distance_to(c) / r
			if d > 1.0:
				continue
			var v := 1.0 - d * d
			var old := _img.get_pixel(x, y)
			var alive := now - old.g < LIFE - 8.0
			if alive:
				# already crystal: keep its age, deepen it
				_img.set_pixel(x, y, Color(maxf(old.r, v), old.g, 0))
			else:
				_img.set_pixel(x, y, Color(v, now, 0))
	_dirty = true
	# a cluster of shards bursting out of the hoofprint
	var rng_n := 3 + int(strength * 3.0)
	for i in rng_n:
		var a := randf() * TAU
		var off := Vector3(cos(a), 0, sin(a)) * randf_range(0.05, 0.35)
		var h := randf_range(0.12, 0.42) * (0.7 + strength * 0.6)
		var tilt := Vector3(off.x * 2.5, 1.0, off.z * 2.5).normalized()
		var y_axis := tilt
		var x_axis := y_axis.cross(Vector3.FORWARD).normalized()
		if x_axis.length() < 0.1:
			x_axis = Vector3.RIGHT
		var z_axis := x_axis.cross(y_axis).normalized()
		var w := h * randf_range(0.28, 0.42)
		var b := Basis(x_axis * w, y_axis * h, z_axis * w)
		var gp := pos + off
		gp.y = WorldGen.height(gp.x, gp.z) - 0.03
		_mm.set_instance_transform(_next, Transform3D(b, gp))
		_mm.set_instance_custom_data(_next, Color(now + i * 0.03, randf_range(0.18, 0.32), 0, 0))
		_next = (_next + 1) % SHARDS
	if now - _last_sound > 0.16:
		_last_sound = now
		var player := AudioStreamPlayer3D.new()
		player.stream = HorseFX._load("res://assets/audio/crystal_grow_%d.wav" % (randi() % 3 + 1))
		player.bus = "SFX"
		player.unit_size = 6.0
		player.volume_db = -6.0 + strength * 4.0
		player.pitch_scale = randf_range(0.92, 1.1)
		add_child(player)
		player.global_position = pos
		if player.stream:
			player.play()
			player.finished.connect(player.queue_free)
		else:
			player.queue_free()
