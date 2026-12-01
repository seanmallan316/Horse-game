class_name GroundMarks
extends Node3D
## Hoofprints pressed into soft ground (dirt, sand, wet grass, mud). A fixed pool
## of Decals is recycled, oldest first; prints fade out over half a minute.

const POOL := 96
const LIFE := 30.0
var _decals: Array[Decal] = []
var _age: Array[float] = []
var _i := 0
var _tex: ImageTexture
var _nrm: ImageTexture


func _ready() -> void:
	_make_textures()
	for i in POOL:
		var d := Decal.new()
		d.size = Vector3(0.16, 0.25, 0.2)
		d.texture_albedo = _tex
		d.texture_normal = _nrm
		d.albedo_mix = 0.85
		d.cull_mask = 1
		d.upper_fade = 0.3
		d.lower_fade = 0.3
		d.visible = false
		d.distance_fade_enabled = true
		d.distance_fade_begin = 40.0
		d.distance_fade_length = 15.0
		add_child(d)
		_decals.append(d)
		_age.append(999.0)


## Horseshoe-shaped impression drawn procedurally (albedo + normal).
func _make_textures() -> void:
	var n := 64
	var img := Image.create(n, n, false, Image.FORMAT_RGBA8)
	var nimg := Image.create(n, n, false, Image.FORMAT_RGBA8)
	var hmap := PackedFloat32Array()
	hmap.resize(n * n)
	for y in n:
		for x in n:
			var u := (x + 0.5) / n * 2.0 - 1.0
			var v := (y + 0.5) / n * 2.0 - 1.0
			var r := sqrt(u * u / 0.62 + v * v * 0.95)
			var depth := 1.0 - smoothstep(0.75, 0.92, r)          # the whole hoof
			var shoe := smoothstep(0.55, 0.68, r) * (1.0 - smoothstep(0.82, 0.92, r))
			var frog := (1.0 - smoothstep(0.0, 0.25, sqrt(u * u * 4.0 + (v - 0.45) * (v - 0.45))))
			if v > 0.55:
				shoe *= 1.0 - smoothstep(0.55, 0.75, v)  # open heel
			hmap[y * n + x] = depth * 0.6 + shoe * 0.4 - frog * 0.25
	for y in n:
		for x in n:
			var h := hmap[y * n + x]
			var a := clampf(h * 1.4, 0.0, 1.0)
			img.set_pixel(x, y, Color(0.12, 0.09, 0.06, a * 0.85))
			var hx := hmap[y * n + mini(x + 1, n - 1)] - hmap[y * n + maxi(x - 1, 0)]
			var hy := hmap[mini(y + 1, n - 1) * n + x] - hmap[maxi(y - 1, 0) * n + x]
			var nv := Vector3(hx * 3.0, hy * 3.0, 1.0).normalized()
			nimg.set_pixel(x, y, Color(nv.x * 0.5 + 0.5, nv.y * 0.5 + 0.5, nv.z * 0.5 + 0.5, a))
	img.generate_mipmaps()
	nimg.generate_mipmaps()
	_tex = ImageTexture.create_from_image(img)
	_nrm = ImageTexture.create_from_image(nimg)


func place(pos: Vector3, heading: float, surface: String) -> void:
	if surface == "rock" or surface == "water":
		return
	if surface == "grass" and Game.ground_wet < 0.25:
		return
	var d := _decals[_i]
	_age[_i] = 0.0
	_i = (_i + 1) % POOL
	var y := WorldGen.height(pos.x, pos.z)
	d.global_position = Vector3(pos.x, y, pos.z)
	d.rotation = Vector3(0, heading, 0)
	d.modulate = Color(1, 1, 1, 1)
	d.visible = true


func _process(delta: float) -> void:
	for k in POOL:
		if _age[k] < LIFE:
			_age[k] += delta
			var a := 1.0 - smoothstep(LIFE * 0.5, LIFE, _age[k])
			_decals[k].modulate.a = a
			if _age[k] >= LIFE:
				_decals[k].visible = false
