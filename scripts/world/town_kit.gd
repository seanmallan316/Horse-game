class_name TownKit
extends RefCounted
## Builds town geometry: houses, shops, roofs, windows, props and trees.
##
## Everything is written straight into per-material vertex buckets, so a whole
## block of houses becomes ONE mesh with one surface per material (a handful of
## draw calls however many houses it holds). Surfaces carry real tangents and
## world-scaled UVs, so the photographed Poly Haven materials (plaster, stone,
## sandstone, clay, planks, roof tiles, slates) tile at their true size.
##
## Faces are given as quads a, b, c, d counter-clockwise seen from the front
## (bottom-left, bottom-right, top-right, top-left).

const TEX := {
	"plaster": ["painted_plaster_wall", 2.0, 0.9],
	"stone": ["old_stone_wall", 2.0, 0.92],
	"sandstone": ["old_sandstone_02", 1.6, 0.88],
	"adobe": ["patterned_clay_plaster", 2.2, 0.93],
	"wood": ["planks_brown_10", 1.0, 0.8],
	"roof_tile": ["clay_roof_tiles_02", 2.5, 0.7],
	"roof_slate": ["roof_slates_02", 2.6, 0.55],
	"snow": ["snow_02", 2.5, 0.6],
}

class Bucket:
	var v := PackedVector3Array()
	var n := PackedVector3Array()
	var tg := PackedFloat32Array()
	var uv := PackedVector2Array()
	var c := PackedColorArray()
	var idx := PackedInt32Array()

var buckets := {}
var xf := Transform3D.IDENTITY
var _stack: Array[Transform3D] = []
var ground_y := 0.0
var ao := true
var _sides: Array = [true, false, false, false]

static var _mats := {}
static var night := 0.0


# --- materials -------------------------------------------------------------------

static func mat(key: String) -> Material:
	if _mats.has(key):
		return _mats[key]
	var m: Material
	if TEX.has(key):
		var sm := StandardMaterial3D.new()
		var set_name: String = TEX[key][0]
		var base := "res://assets/textures/%s/%s_" % [set_name, set_name]
		if ResourceLoader.exists(base + "diffuse_1k.jpg"):
			sm.albedo_texture = load(base + "diffuse_1k.jpg")
		if ResourceLoader.exists(base + "nor_gl_1k.jpg"):
			sm.normal_enabled = true
			sm.normal_texture = load(base + "nor_gl_1k.jpg")
			sm.normal_scale = 1.0
		sm.roughness = TEX[key][2]
		# the plaster scans are grey; lift them so painted colours stay bright
		var lift: float = {"plaster": 1.5, "adobe": 1.25, "snow": 1.15}.get(key, 1.0)
		sm.albedo_color = Color(lift, lift, lift)
		sm.texture_filter = BaseMaterial3D.TEXTURE_FILTER_LINEAR_WITH_MIPMAPS_ANISOTROPIC
		m = sm
	else:
		var sm := StandardMaterial3D.new()
		sm.roughness = 0.6
		match key:
			"cloth":
				sm.roughness = 0.9
				sm.cull_mode = BaseMaterial3D.CULL_DISABLED
			"leaf":
				sm.roughness = 0.85
				sm.cull_mode = BaseMaterial3D.CULL_DISABLED
				sm.backlight_enabled = true
				sm.backlight = Color(0.25, 0.2, 0.15)
			"metal":
				sm.metallic = 0.6
				sm.roughness = 0.38
			"ice":
				sm.roughness = 0.04
				sm.specular = 0.9
				sm.metallic = 0.15
			"glow":
				sm.emission_enabled = true
				sm.emission = Color(1.0, 0.72, 0.38)
				sm.emission_energy_multiplier = 0.6
				sm.roughness = 0.2
			"water_simple":
				sm.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
				sm.roughness = 0.03
				sm.specular = 0.8
			"glass":
				var gm := ShaderMaterial.new()
				gm.shader = load("res://shaders/town_glass.gdshader")
				_mats[key] = gm
				return gm
		m = sm
	(m as StandardMaterial3D).vertex_color_use_as_albedo = true
	(m as StandardMaterial3D).vertex_color_is_srgb = true
	_mats[key] = m
	return m


## Windows glow and lanterns brighten as night falls.
static func set_night(n: float) -> void:
	night = n
	if _mats.has("glass"):
		(_mats.glass as ShaderMaterial).set_shader_parameter("night", n)
	if _mats.has("glow"):
		(_mats.glow as StandardMaterial3D).emission_energy_multiplier = lerpf(0.5, 4.0, n)


# --- builder core ---------------------------------------------------------------------

func push(t: Transform3D) -> void:
	_stack.append(xf)
	xf = xf * t


func pop() -> void:
	xf = _stack.pop_back()


func _b(key: String) -> Bucket:
	if not buckets.has(key):
		buckets[key] = Bucket.new()
	return buckets[key]


func _shade(col: Color, wy: float) -> Color:
	if not ao:
		return col
	var k := lerpf(0.62, 1.0, clampf((wy - ground_y) / 1.8, 0.0, 1.0))
	return Color(col.r * k, col.g * k, col.b * k, col.a)


func quad(key: String, a: Vector3, b: Vector3, c: Vector3, d: Vector3, col := Color.WHITE) -> void:
	var wa := xf * a
	var wb := xf * b
	var wc := xf * c
	var wd := xf * d
	var nrm := (wb - wa).cross(wd - wa)
	if nrm.length_squared() < 1e-10:
		nrm = (wb - wa).cross(wc - wa)
	nrm = nrm.normalized()
	var ex := (wb - wa)
	if ex.length_squared() < 1e-10:
		ex = wc - wd
	ex = ex.normalized()
	var ey := nrm.cross(ex)
	var s: float = 1.0 / float(TEX[key][1]) if TEX.has(key) else 1.0
	var bk := _b(key)
	var base := bk.v.size()
	for p in [wa, wb, wc, wd]:
		bk.v.append(p)
		bk.n.append(nrm)
		bk.tg.append(ex.x); bk.tg.append(ex.y); bk.tg.append(ex.z); bk.tg.append(1.0)
		bk.uv.append(Vector2(p.dot(ex), -p.dot(ey)) * s)
		bk.c.append(_shade(col, p.y))
	bk.idx.append(base); bk.idx.append(base + 2); bk.idx.append(base + 1)
	bk.idx.append(base); bk.idx.append(base + 3); bk.idx.append(base + 2)


func tri(key: String, a: Vector3, b: Vector3, c: Vector3, col := Color.WHITE) -> void:
	var wa := xf * a
	var wb := xf * b
	var wc := xf * c
	var nrm := (wb - wa).cross(wc - wa).normalized()
	var ex := (wb - wa).normalized()
	var ey := nrm.cross(ex)
	var s: float = 1.0 / float(TEX[key][1]) if TEX.has(key) else 1.0
	var bk := _b(key)
	var base := bk.v.size()
	for p in [wa, wb, wc]:
		bk.v.append(p)
		bk.n.append(nrm)
		bk.tg.append(ex.x); bk.tg.append(ex.y); bk.tg.append(ex.z); bk.tg.append(1.0)
		bk.uv.append(Vector2(p.dot(ex), -p.dot(ey)) * s)
		bk.c.append(_shade(col, p.y))
	bk.idx.append(base); bk.idx.append(base + 2); bk.idx.append(base + 1)


## Axis-aligned box (in the current frame). faces: bitmask +x 1, -x 2, +y 4, -y 8, +z 16, -z 32.
func box(key: String, c: Vector3, size: Vector3, col := Color.WHITE, faces := 0b110111) -> void:
	var h := size * 0.5
	var x0 := c.x - h.x; var x1 := c.x + h.x
	var y0 := c.y - h.y; var y1 := c.y + h.y
	var z0 := c.z - h.z; var z1 := c.z + h.z
	if faces & 16:
		quad(key, Vector3(x0, y0, z1), Vector3(x1, y0, z1), Vector3(x1, y1, z1), Vector3(x0, y1, z1), col)
	if faces & 32:
		quad(key, Vector3(x1, y0, z0), Vector3(x0, y0, z0), Vector3(x0, y1, z0), Vector3(x1, y1, z0), col)
	if faces & 1:
		quad(key, Vector3(x1, y0, z1), Vector3(x1, y0, z0), Vector3(x1, y1, z0), Vector3(x1, y1, z1), col)
	if faces & 2:
		quad(key, Vector3(x0, y0, z0), Vector3(x0, y0, z1), Vector3(x0, y1, z1), Vector3(x0, y1, z0), col)
	if faces & 4:
		quad(key, Vector3(x0, y1, z1), Vector3(x1, y1, z1), Vector3(x1, y1, z0), Vector3(x0, y1, z0), col)
	if faces & 8:
		quad(key, Vector3(x0, y0, z0), Vector3(x1, y0, z0), Vector3(x1, y0, z1), Vector3(x0, y0, z1), col)


## Rotated box: transform t places a unit-centred box of the given size.
func obox(key: String, t: Transform3D, size: Vector3, col := Color.WHITE, faces := 0b111111) -> void:
	push(t)
	box(key, Vector3.ZERO, size, col, faces)
	pop()


## Cylinder / cone frustum standing on c.
func cyl(key: String, c: Vector3, r0: float, r1: float, h: float, seg := 10, col := Color.WHITE, cap := true) -> void:
	for i in seg:
		var a0 := TAU * i / seg
		var a1 := TAU * (i + 1) / seg
		var d0 := Vector3(sin(a0), 0, cos(a0))
		var d1 := Vector3(sin(a1), 0, cos(a1))
		quad(key, c + d0 * r0, c + d1 * r0, c + d1 * r1 + Vector3(0, h, 0), c + d0 * r1 + Vector3(0, h, 0), col)
		if cap and r1 > 0.001:
			tri(key, c + Vector3(0, h, 0), c + d0 * r1 + Vector3(0, h, 0), c + d1 * r1 + Vector3(0, h, 0), col)


## Smooth-shaded sphere (lat-long), optionally squashed; jitter roughens foliage.
## col_top (if alpha > 0) blends toward the top; lower > 0 cuts off the bottom part.
func blob(key: String, c: Vector3, r: Vector3, col: Color, seg := 6, rings := 4, jitter := 0.0, seed_v := 0, col_top := Color(0, 0, 0, 0), lower := 0.0) -> void:
	var rng := RandomNumberGenerator.new()
	rng.seed = seed_v
	var rows := rings - int(lower * rings)
	var bk := _b(key)
	var base := bk.v.size()
	var s: float = 1.0 / float(TEX[key][1]) if TEX.has(key) else 1.0
	var jit := []
	for i in seg:
		jit.append(1.0 + rng.randf_range(-jitter, jitter))
	for j in rows + 1:
		var th := PI * j / rings
		var ring_k := 1.0 + rng.randf_range(-jitter, jitter) * 0.5
		for i in seg + 1:
			var ph := TAU * i / seg
			var dv := Vector3(sin(th) * sin(ph), cos(th), sin(th) * cos(ph))
			var k: float = 1.0
			if j != 0 and j != rings:
				k = jit[i % seg] * ring_k
			var lp := c + dv * r * k
			var wp := xf * lp
			var nl := Vector3(dv.x / maxf(r.x, 0.001), dv.y / maxf(r.y, 0.001), dv.z / maxf(r.z, 0.001)).normalized()
			var wn := (xf.basis * nl).normalized()
			var tg := (xf.basis * Vector3(cos(ph), 0, -sin(ph))).normalized()
			bk.v.append(wp)
			bk.n.append(wn)
			bk.tg.append(tg.x); bk.tg.append(tg.y); bk.tg.append(tg.z); bk.tg.append(1.0)
			bk.uv.append(Vector2(ph * 0.5, th) * s * maxf(r.x, r.y) * 2.0)
			var cc := col
			if col_top.a > 0.0:
				cc = col.lerp(col_top, clampf(dv.y * 0.8 + 0.4, 0.0, 1.0))
			bk.c.append(_shade(cc, wp.y))
	var row := seg + 1
	for j in rows:
		for i in seg:
			var a := base + j * row + i
			var b := a + 1
			var cidx := a + row
			var d := cidx + 1
			# clockwise seen from outside
			bk.idx.append(a); bk.idx.append(b); bk.idx.append(cidx)
			bk.idx.append(b); bk.idx.append(d); bk.idx.append(cidx)


func commit() -> ArrayMesh:
	var am := ArrayMesh.new()
	for key in buckets.keys():
		var bk: Bucket = buckets[key]
		if bk.idx.is_empty():
			continue
		var arr := []
		arr.resize(Mesh.ARRAY_MAX)
		arr[Mesh.ARRAY_VERTEX] = bk.v
		arr[Mesh.ARRAY_NORMAL] = bk.n
		arr[Mesh.ARRAY_TANGENT] = bk.tg
		arr[Mesh.ARRAY_TEX_UV] = bk.uv
		arr[Mesh.ARRAY_COLOR] = bk.c
		arr[Mesh.ARRAY_INDEX] = bk.idx
		am.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, arr)
		am.surface_set_material(am.get_surface_count() - 1, mat(key))
		am.surface_set_name(am.get_surface_count() - 1, key)
	buckets.clear()
	return am


# --- facade parts (frame: x right, y up, z out of the wall) -------------------------------

## A rectangular frame standing proud of the wall around an opening.
func frame(key: String, cx: float, y0: float, w: float, h: float, t := 0.11, depth := 0.13, col := Color.WHITE) -> void:
	# front faces plus the outer sides only (the reveal and ends are too small to see)
	var x0 := cx - w * 0.5
	var x1 := cx + w * 0.5
	box(key, Vector3(x0 - t * 0.5, y0 + h * 0.5, depth * 0.5), Vector3(t, h + t * 2.0, depth), col, 0b010010)
	box(key, Vector3(x1 + t * 0.5, y0 + h * 0.5, depth * 0.5), Vector3(t, h + t * 2.0, depth), col, 0b010001)
	box(key, Vector3(cx, y0 + h + t * 0.5, depth * 0.5), Vector3(w, t, depth), col, 0b010100)
	box(key, Vector3(cx, y0 - t * 0.5, depth * 0.5), Vector3(w, t, depth), col, 0b011000)


func window(cx: float, y0: float, w: float, h: float, o: Dictionary, rng: RandomNumberGenerator) -> void:
	var trim: Color = o.get("trim", Color(0.92, 0.9, 0.85))
	var trim_key := "flat"
	# glass, a touch recessed, with a random "lit" value in COLOR.r
	var lit := rng.randf()
	quad("glass", Vector3(cx - w * 0.5, y0, 0.03), Vector3(cx + w * 0.5, y0, 0.03), Vector3(cx + w * 0.5, y0 + h, 0.03), Vector3(cx - w * 0.5, y0 + h, 0.03), Color(lit, rng.randf(), 0.0))
	var sill_key: String = o.get("sill_key", trim_key)
	if o.get("simple", false):
		# windows round the back: a flat surround and a sill
		var t := 0.1
		quad(trim_key, Vector3(cx - w * 0.5 - t, y0 - t, 0.05), Vector3(cx - w * 0.5, y0 - t, 0.05), Vector3(cx - w * 0.5, y0 + h + t, 0.05), Vector3(cx - w * 0.5 - t, y0 + h + t, 0.05), trim)
		quad(trim_key, Vector3(cx + w * 0.5, y0 - t, 0.05), Vector3(cx + w * 0.5 + t, y0 - t, 0.05), Vector3(cx + w * 0.5 + t, y0 + h + t, 0.05), Vector3(cx + w * 0.5, y0 + h + t, 0.05), trim)
		quad(trim_key, Vector3(cx - w * 0.5, y0 + h, 0.05), Vector3(cx + w * 0.5, y0 + h, 0.05), Vector3(cx + w * 0.5, y0 + h + t, 0.05), Vector3(cx - w * 0.5, y0 + h + t, 0.05), trim)
		quad(trim_key, Vector3(cx - 0.025, y0, 0.05), Vector3(cx + 0.025, y0, 0.05), Vector3(cx + 0.025, y0 + h, 0.05), Vector3(cx - 0.025, y0 + h, 0.05), trim)
		box(sill_key, Vector3(cx, y0 - 0.1, 0.12), Vector3(w + 0.3, 0.08, 0.24), o.get("sill", trim), 0b010100)
		return
	frame(trim_key, cx, y0, w, h, 0.1, 0.13, trim)
	# glazing bars
	box(trim_key, Vector3(cx, y0 + h * 0.5, 0.06), Vector3(0.05, h, 0.05), trim, 0b010000)
	if h > 1.0:
		box(trim_key, Vector3(cx, y0 + h * 0.62, 0.06), Vector3(w, 0.05, 0.05), trim, 0b010000)
	# sill
	box(sill_key, Vector3(cx, y0 - 0.14, 0.13), Vector3(w + 0.34, 0.08, 0.26), o.get("sill", trim), 0b010100)
	if o.get("lintel", false):
		box("stone", Vector3(cx, y0 + h + 0.2, 0.07), Vector3(w + 0.5, 0.26, 0.14), o.get("lintel_col", Color(0.9, 0.88, 0.85)), 0b010100)
	if o.get("shutters", false):
		var sc: Color = o.get("shutter_col", Color(0.3, 0.5, 0.4))
		for sgn in [-1.0, 1.0]:
			var sx: float = cx + sgn * (w * 0.5 + 0.12 + w * 0.26)
			box("wood", Vector3(sx, y0 + h * 0.5, 0.05), Vector3(w * 0.5, h + 0.08, 0.05), sc, 0b010000 | (1 if sgn > 0 else 2))
	if o.get("flowers", false):
		var fy := y0 - 0.34
		box("wood", Vector3(cx, fy, 0.2), Vector3(w + 0.16, 0.24, 0.28), o.get("box_col", Color(0.45, 0.3, 0.2)), 0b010011)
		var cols: Array = o.get("flower_cols", [Color(0.95, 0.35, 0.55), Color(0.98, 0.85, 0.3)])
		# a cushion of leaves with flower heads poking out of it
		blob("leaf", Vector3(cx, fy + 0.12, 0.2), Vector3(w * 0.5, 0.16, 0.16), Color(0.14, 0.32, 0.08), 6, 3, 0.25, rng.randi(), Color(0.2, 0.42, 0.12), 0.5)
		var nf := int(w / 0.4)
		for i in nf:
			var fx := cx - w * 0.5 + (i + 0.5) * w / nf
			blob("flat", Vector3(fx, fy + 0.24 + rng.randf() * 0.05, 0.22 + rng.randf_range(-0.05, 0.08)), Vector3(0.11, 0.08, 0.11),
				cols[rng.randi() % cols.size()], 4, 2, 0.2, rng.randi())


func door(cx: float, y0: float, o: Dictionary, rng: RandomNumberGenerator) -> void:
	var w: float = o.get("door_w", 1.15)
	var h: float = o.get("door_h", 2.25)
	var dc: Color = o.get("door_col", Color(0.45, 0.25, 0.15))
	box("wood", Vector3(cx, y0 + h * 0.5, 0.04), Vector3(w, h, 0.06), dc, 0b010111)
	# panels
	for py in [0.45, 1.3]:
		box("flat", Vector3(cx - w * 0.22, y0 + py + 0.3, 0.075), Vector3(w * 0.32, 0.6, 0.02), dc * 0.85, 0b010000)
		box("flat", Vector3(cx + w * 0.22, y0 + py + 0.3, 0.075), Vector3(w * 0.32, 0.6, 0.02), dc * 0.85, 0b010000)
	box("metal", Vector3(cx + w * 0.36, y0 + 1.05, 0.1), Vector3(0.05, 0.05, 0.06), Color(0.75, 0.6, 0.3), 0b011111)
	frame("flat", cx, y0, w, h, 0.14, 0.16, o.get("trim", Color(0.92, 0.9, 0.85)))
	if o.get("transom", false):
		quad("glass", Vector3(cx - w * 0.5, y0 + h + 0.14, 0.03), Vector3(cx + w * 0.5, y0 + h + 0.14, 0.03),
			Vector3(cx + w * 0.5, y0 + h + 0.55, 0.03), Vector3(cx - w * 0.5, y0 + h + 0.55, 0.03), Color(rng.randf(), 0.5, 0))
		frame("flat", cx, y0 + h + 0.14, w, 0.41, 0.1, 0.13, o.get("trim", Color(0.92, 0.9, 0.85)))
	if o.get("lintel", false):
		box("stone", Vector3(cx, y0 + h + 0.3, 0.08), Vector3(w + 0.7, 0.32, 0.16), o.get("lintel_col", Color(0.9, 0.88, 0.85)), 0b011111)


## A striped canvas awning sloping out over the pavement.
func awning(cx: float, y_top: float, w: float, depth: float, drop: float, c1: Color, c2: Color) -> void:
	var stripes := maxi(2, int(w / 0.55))
	var sw := w / stripes
	for i in stripes:
		var x0 := cx - w * 0.5 + i * sw
		var col := c1 if i % 2 == 0 else c2
		quad("cloth", Vector3(x0, y_top - drop, depth), Vector3(x0 + sw, y_top - drop, depth), Vector3(x0 + sw, y_top, 0.0), Vector3(x0, y_top, 0.0), col)
		# scalloped valance
		quad("cloth", Vector3(x0, y_top - drop - 0.28, depth), Vector3(x0 + sw, y_top - drop - 0.28, depth), Vector3(x0 + sw, y_top - drop, depth), Vector3(x0, y_top - drop, depth), col)
		tri("cloth", Vector3(x0, y_top - drop - 0.28, depth), Vector3(x0 + sw * 0.5, y_top - drop - 0.42, depth), Vector3(x0 + sw, y_top - drop - 0.28, depth), col)
	for sx in [cx - w * 0.5, cx + w * 0.5]:
		tri("cloth", Vector3(sx, y_top - drop, depth), Vector3(sx, y_top, 0.0), Vector3(sx, y_top - drop, 0.0), c1)
	box("metal", Vector3(cx, y_top - drop, depth), Vector3(w, 0.04, 0.04), Color(0.2, 0.2, 0.2))


## A roof plane with thickness: top in `key`, underside and edges in `under`.
func roof_plane(key: String, under: String, a: Vector3, b: Vector3, c: Vector3, d: Vector3, t: float, col: Color, ucol: Color) -> void:
	var n := (b - a).cross(d - a)
	if n.length_squared() < 1e-10:
		n = (b - a).cross(c - a)
	n = n.normalized() * t
	quad(key, a + n, b + n, c + n, d + n, col)
	quad(under, d, c, b, a, ucol)
	# edges (eave and verges)
	quad(under, a, b, b + n, a + n, ucol)
	quad(under, b, c, c + n, b + n, ucol)
	quad(under, d, a, a + n, d + n, ucol)


func roof_tri(key: String, under: String, a: Vector3, b: Vector3, c: Vector3, t: float, col: Color, ucol: Color) -> void:
	var n := (b - a).cross(c - a).normalized() * t
	tri(key, a + n, b + n, c + n, col)
	tri(under, c, b, a, ucol)
	quad(under, a, b, b + n, a + n, ucol)


# --- houses ------------------------------------------------------------------------------

const PASTELS := [Color(1.0, 0.7, 0.76), Color(1.0, 0.8, 0.56), Color(1.0, 0.9, 0.5), Color(0.66, 0.9, 0.72),
	Color(0.62, 0.8, 0.98), Color(0.82, 0.7, 0.96), Color(1.0, 0.95, 0.85), Color(1.0, 0.62, 0.52), Color(0.98, 0.6, 0.7)]
const DOORS := [Color(0.2, 0.45, 0.38), Color(0.55, 0.15, 0.18), Color(0.18, 0.28, 0.5), Color(0.85, 0.6, 0.2),
	Color(0.45, 0.28, 0.16), Color(0.35, 0.55, 0.7)]
const SHOP_NAMES := ["Bakery", "Flowers", "Tea Room", "Toys", "Sweets", "Saddlery", "Books", "Cakes", "Hats", "Ribbons",
	"Apples", "Carrots & Hay", "Bells", "Cheese"]


## Builds one house into the buckets. lot: {c, yaw, w, d, floors, shop, seed}; y: ground.
## Returns {"h": eave height, "top": ridge height, "chimneys": [world points], "sign": {...}}
func house(lot: Dictionary, style: String, y: float) -> Dictionary:
	var rng := RandomNumberGenerator.new()
	rng.seed = int(lot.seed)
	var w: float = lot.w
	var d: float = lot.d
	var floors: int = lot.floors
	var c2: Vector2 = lot.c
	_sides = lot.get("sides", [true, false, false, false])
	var t := Transform3D(Basis(Vector3.UP, float(lot.yaw)), Vector3(c2.x, y, c2.y))
	push(t)
	ground_y = y
	var out := {"chimneys": [], "signs": []}
	match style:
		"bloom": _bloom_house(w, d, floors, bool(lot.shop), rng, out)
		"snow": _snow_house(w, d, floors, rng, out)
		"desert": _desert_house(w, d, floors, bool(lot.shop), rng, out)
		"rainy": _rainy_house(w, d, floors, rng, out)
	# chimney points to world
	var wc := []
	for p in out.chimneys:
		wc.append(xf * p)
	out.chimneys = wc
	pop()
	return out


## Facade frames: 0 front (+z), 1 back, 2 right (+x), 3 left.
func _face(i: int, w: float, d: float) -> Transform3D:
	match i:
		0: return Transform3D(Basis.IDENTITY, Vector3(0, 0, d * 0.5))
		1: return Transform3D(Basis(Vector3.UP, PI), Vector3(0, 0, -d * 0.5))
		2: return Transform3D(Basis(Vector3.UP, PI * 0.5), Vector3(w * 0.5, 0, 0))
	return Transform3D(Basis(Vector3.UP, -PI * 0.5), Vector3(-w * 0.5, 0, 0))


func _walls(key: String, w: float, d: float, y0: float, y1: float, col: Color) -> void:
	box(key, Vector3(0, (y0 + y1) * 0.5, 0), Vector3(w, y1 - y0, d), col, 0b110011)


## Openings on one facade: windows on every floor, door (or shop front) on the ground.
func _facade(face: int, w: float, d: float, plinth: float, fh: float, floors: int, o: Dictionary, rng: RandomNumberGenerator, ground: String, out: Dictionary) -> void:
	var fw := w if face < 2 else d
	push(_face(face, w, d))
	var bays := maxi(1, int(fw / float(o.get("bay", 2.6))))
	var bw := fw / bays
	var ww: float = o.get("win_w", 1.1)
	var wh: float = o.get("win_h", 1.55)
	for f in floors:
		var fy := plinth + f * fh
		if f == 0 and ground == "shop":
			_shop_front(fw, plinth, fh, o, rng, out)
			continue
		var door_bay := -1
		if f == 0 and ground == "door":
			door_bay = bays / 2 if bays > 1 else 0
		for i in bays:
			var cx := -fw * 0.5 + bw * (i + 0.5)
			if i == door_bay:
				door(cx, fy, o, rng)
				continue
			if f == 0 and ground == "none":
				continue
			if bays == 1 and f == 0 and ground == "door":
				continue
			window(cx, fy + float(o.get("sill_h", 0.95)), ww, wh, o, rng)
	pop()


func _shop_front(fw: float, plinth: float, fh: float, o: Dictionary, rng: RandomNumberGenerator, out: Dictionary) -> void:
	var trim: Color = o.get("trim", Color(0.92, 0.9, 0.85))
	var sc: Color = o.get("shop_col", DOORS[rng.randi() % DOORS.size()])
	var dw := 1.2
	var dx := fw * 0.5 - 1.1
	# painted timber shopfront: pilasters, stall riser, big panes, fascia
	var gl := -fw * 0.5 + 0.5
	var gr := dx - dw * 0.5 - 0.25
	var gw := gr - gl
	box("flat", Vector3((gl + gr) * 0.5, plinth + 0.35, 0.07), Vector3(gw + 0.2, 0.7, 0.14), sc, 0b011111)
	var panes := maxi(1, int(gw / 1.3))
	var pw := gw / panes
	for i in panes:
		var px := gl + pw * (i + 0.5)
		quad("glass", Vector3(px - pw * 0.5 + 0.06, plinth + 0.7, 0.03), Vector3(px + pw * 0.5 - 0.06, plinth + 0.7, 0.03),
			Vector3(px + pw * 0.5 - 0.06, plinth + 2.45, 0.03), Vector3(px - pw * 0.5 + 0.06, plinth + 2.45, 0.03), Color(0.75 + rng.randf() * 0.25, 0.9, 0))
		box("flat", Vector3(px - pw * 0.5, plinth + 1.58, 0.07), Vector3(0.1, 1.76, 0.12), sc, 0b011111)
	box("flat", Vector3(gr, plinth + 1.58, 0.07), Vector3(0.1, 1.76, 0.12), sc, 0b011111)
	door(dx, plinth, {"door_col": sc, "trim": sc.lightened(0.2), "transom": true, "door_w": dw, "door_h": 2.2}, rng)
	# fascia board with the shop's name
	var fy := plinth + fh - 0.42
	box("flat", Vector3(0, fy, 0.1), Vector3(fw - 0.3, 0.56, 0.2), sc, 0b011111)
	box("flat", Vector3(0, fy + 0.33, 0.14), Vector3(fw - 0.1, 0.1, 0.28), trim, 0b011111)
	out.signs.append({"pos": xf * Vector3(0, fy, 0.215), "basis": xf.basis, "text": SHOP_NAMES[rng.randi() % SHOP_NAMES.size()]})
	if o.get("awning", true):
		var ac: Array = o.get("awning_cols", [[Color(0.9, 0.3, 0.4), Color(0.98, 0.95, 0.9)]])
		var pair: Array = ac[rng.randi() % ac.size()]
		awning(0.0, fy - 0.36, fw - 0.4, 1.5, 0.62, pair[0], pair[1])


func _gable_roof(w: float, d: float, H: float, pitch: float, ov: float, ovg: float, key: String, under: String, col: Color, ucol: Color, snow := false) -> float:
	var rise := d * 0.5 * tan(pitch)
	var yr := H + rise
	var ye := H - ov * tan(pitch)
	var x0 := -w * 0.5 - ovg
	var x1 := w * 0.5 + ovg
	var zf := d * 0.5 + ov
	var top := "snow" if snow else key
	var tc := Color(1, 1, 1) if snow else col
	roof_plane(top, under, Vector3(x0, ye, zf), Vector3(x1, ye, zf), Vector3(x1, yr, 0), Vector3(x0, yr, 0), 0.16, tc, ucol)
	roof_plane(top, under, Vector3(x1, ye, -zf), Vector3(x0, ye, -zf), Vector3(x0, yr, 0), Vector3(x1, yr, 0), 0.16, tc, ucol)
	# ridge cap
	box(under if not snow else "snow", Vector3(0, yr + 0.16, 0), Vector3(x1 - x0 + 0.04, 0.14, 0.32), ucol if not snow else Color.WHITE, 0b111111)
	return yr


func _gable_ends(key: String, w: float, d: float, H: float, yr: float, col: Color) -> void:
	tri(key, Vector3(w * 0.5, H, d * 0.5), Vector3(w * 0.5, H, -d * 0.5), Vector3(w * 0.5, yr, 0), col)
	tri(key, Vector3(-w * 0.5, H, -d * 0.5), Vector3(-w * 0.5, H, d * 0.5), Vector3(-w * 0.5, yr, 0), col)


func _hip_roof(w: float, d: float, H: float, pitch: float, ov: float, key: String, under: String, col: Color, ucol: Color, snow := false) -> float:
	var W := w + ov * 2.0
	var D := d + ov * 2.0
	var ye := H - ov * tan(pitch)
	var rise := D * 0.5 * tan(pitch)
	var yr := ye + rise
	var rl := maxf((W - D) * 0.5, 0.0)
	var top := "snow" if snow else key
	var tc := Color(1, 1, 1) if snow else col
	roof_plane(top, under, Vector3(-W * 0.5, ye, D * 0.5), Vector3(W * 0.5, ye, D * 0.5), Vector3(rl, yr, 0), Vector3(-rl, yr, 0), 0.16, tc, ucol)
	roof_plane(top, under, Vector3(W * 0.5, ye, -D * 0.5), Vector3(-W * 0.5, ye, -D * 0.5), Vector3(-rl, yr, 0), Vector3(rl, yr, 0), 0.16, tc, ucol)
	roof_tri(top, under, Vector3(W * 0.5, ye, D * 0.5), Vector3(W * 0.5, ye, -D * 0.5), Vector3(rl, yr, 0), 0.16, tc, ucol)
	roof_tri(top, under, Vector3(-W * 0.5, ye, -D * 0.5), Vector3(-W * 0.5, ye, D * 0.5), Vector3(-rl, yr, 0), 0.16, tc, ucol)
	# soffit
	quad(under, Vector3(-W * 0.5, ye, -D * 0.5), Vector3(W * 0.5, ye, -D * 0.5), Vector3(W * 0.5, ye, D * 0.5), Vector3(-W * 0.5, ye, D * 0.5), ucol)
	return yr


func _chimney(key: String, x: float, z: float, y0: float, y1: float, col: Color, out: Dictionary) -> void:
	box(key, Vector3(x, (y0 + y1) * 0.5, z), Vector3(0.75, y1 - y0, 0.75), col, 0b110111)
	box(key, Vector3(x, y1 + 0.07, z), Vector3(0.95, 0.14, 0.95), col * 0.9, 0b111111)
	cyl("flat", Vector3(x, y1 + 0.14, z), 0.13, 0.11, 0.35, 6, Color(0.55, 0.3, 0.2))
	out.chimneys.append(Vector3(x, y1 + 0.5, z))


func _bloom_house(w: float, d: float, floors: int, shop: bool, rng: RandomNumberGenerator, out: Dictionary) -> void:
	var fh := 3.1
	var plinth := 0.5
	var H := plinth + floors * fh
	var wall: Color = PASTELS[rng.randi() % PASTELS.size()]
	var trim := Color(0.97, 0.95, 0.9) if rng.randf() < 0.75 else wall.darkened(0.25)
	var stone := Color(0.85, 0.82, 0.78)
	box("stone", Vector3(0, plinth * 0.5, 0), Vector3(w + 0.16, plinth, d + 0.16), stone, 0b110111)
	_walls("plaster", w, d, plinth, H, wall)
	# string courses and a deep cornice
	for f in range(1, floors):
		box("flat", Vector3(0, plinth + f * fh, 0), Vector3(w + 0.12, 0.16, d + 0.12), trim, 0b110111)
	box("flat", Vector3(0, H - 0.12, 0), Vector3(w + 0.3, 0.26, d + 0.3), trim, 0b111111)
	# corner pilasters
	for sx in [-1.0, 1.0]:
		for sz in [-1.0, 1.0]:
			box("flat", Vector3(sx * (w * 0.5 - 0.12), (plinth + H) * 0.5, sz * (d * 0.5 - 0.12)), Vector3(0.36, H - plinth, 0.36), trim, 0b110011)
	var o := {"trim": trim, "shutters": rng.randf() < 0.55, "shutter_col": DOORS[rng.randi() % DOORS.size()],
		"flowers": rng.randf() < 0.75, "flower_cols": [Color(0.95, 0.3, 0.5), Color(0.98, 0.6, 0.75), Color(0.98, 0.9, 0.35), Color(0.9, 0.2, 0.25), Color(0.75, 0.5, 0.95)],
		"door_col": DOORS[rng.randi() % DOORS.size()], "transom": true, "win_w": 1.15, "win_h": 1.7, "bay": 2.5,
		"awning_cols": [[Color(0.92, 0.32, 0.45), Color(0.98, 0.95, 0.9)], [Color(0.3, 0.6, 0.85), Color(0.98, 0.95, 0.9)],
			[Color(0.35, 0.65, 0.4), Color(0.98, 0.95, 0.88)], [Color(0.98, 0.7, 0.2), Color(0.98, 0.95, 0.88)]]}
	_facade(0, w, d, plinth, fh, floors, o, rng, "shop" if shop else "door", out)
	var o_back := o.duplicate()
	o_back.flowers = false
	o_back.shutters = false
	o_back.simple = true
	_facade(1, w, d, plinth, fh, floors, o if _sides[1] else o_back, rng, "window", out)
	var side_any := rng.randf() < 0.6
	for f in [2, 3]:
		if _sides[f]:
			_facade(f, w, d, plinth, fh, floors, o, rng, "window", out)
		elif side_any:
			_facade(f, w, d, plinth, fh, floors, o_back, rng, "none", out)
	var roof_col := Color(1, 1, 1).lerp(Color(1.0, 0.85, 0.8), rng.randf())
	var under := Color(0.95, 0.93, 0.88)
	var kind := rng.randf()
	var yr: float
	if kind < 0.55:
		yr = _gable_roof(w, d, H, deg_to_rad(rng.randf_range(32, 40)), 0.5, 0.3, "roof_tile", "flat", roof_col, under)
		_gable_ends("plaster", w, d, H, yr, wall)
	elif kind < 0.8:
		# front gable facing the street
		push(Transform3D(Basis(Vector3.UP, PI * 0.5), Vector3.ZERO))
		yr = _gable_roof(d, w, H, deg_to_rad(rng.randf_range(38, 46)), 0.45, 0.35, "roof_tile", "flat", roof_col, under)
		_gable_ends("plaster", d, w, H, yr, wall)
		pop()
		# a round attic window in the gable
		push(_face(0, w, d))
		var gy := H + (yr - H) * 0.35
		window(0.0, gy, 0.8, 0.8, {"trim": trim}, rng)
		pop()
	else:
		yr = _hip_roof(w, d, H, deg_to_rad(rng.randf_range(30, 36)), 0.5, "roof_tile", "flat", roof_col, under)
	if rng.randf() < 0.6:
		_chimney("stone", (w * 0.5 - 1.0) * (1.0 if rng.randf() < 0.5 else -1.0), -d * 0.2, H - 0.3, yr + 0.9, Color(0.72, 0.5, 0.42), out)


func _snow_house(w: float, d: float, floors: int, rng: RandomNumberGenerator, out: Dictionary) -> void:
	var fh := 2.9
	var plinth := 0.45
	var H := plinth + floors * fh
	var stone_base := rng.randf() < 0.5
	var wall_cols := [Color(0.96, 0.92, 0.84), Color(0.78, 0.86, 0.95), Color(0.75, 0.3, 0.26), Color(0.95, 0.88, 0.7), Color(0.68, 0.8, 0.7)]
	var wall: Color = wall_cols[rng.randi() % wall_cols.size()]
	var timber := Color(0.28, 0.18, 0.12)
	box("stone", Vector3(0, plinth * 0.5, 0), Vector3(w + 0.16, plinth, d + 0.16), Color(0.8, 0.8, 0.82), 0b110111)
	if stone_base:
		_walls("stone", w, d, plinth, plinth + fh, Color(0.9, 0.88, 0.86))
		if floors > 1:
			_walls("plaster", w, d, plinth + fh, H, wall)
	else:
		_walls("plaster", w, d, plinth, H, wall)
	# timber framing on plaster floors
	var f0 := 1 if stone_base else 0
	for f in range(f0, floors):
		var yb := plinth + f * fh
		box("wood", Vector3(0, yb + 0.1, 0), Vector3(w + 0.08, 0.2, d + 0.08), timber, 0b110011)
		box("wood", Vector3(0, yb + fh - 0.1, 0), Vector3(w + 0.08, 0.2, d + 0.08), timber, 0b110011)
		for sx in [-1.0, 1.0]:
			for sz in [-1.0, 1.0]:
				box("wood", Vector3(sx * (w * 0.5 - 0.1), yb + fh * 0.5, sz * (d * 0.5 - 0.1)), Vector3(0.24, fh, 0.24), timber, 0b110011)
		# braces on the front
		for sx in [-1.0, 1.0]:
			var bt := Transform3D(Basis(Vector3(0, 0, 1), sx * 0.75), Vector3(sx * (w * 0.5 - 0.75), yb + fh * 0.5, d * 0.5 + 0.03))
			obox("wood", bt, Vector3(0.16, fh * 0.95, 0.06), timber, 0b011111)
	var o := {"trim": Color(0.95, 0.94, 0.9), "shutters": rng.randf() < 0.5, "shutter_col": [Color(0.2, 0.35, 0.25), Color(0.55, 0.15, 0.15), Color(0.2, 0.3, 0.45)][rng.randi() % 3],
		"door_col": [Color(0.55, 0.12, 0.14), Color(0.18, 0.32, 0.22), Color(0.2, 0.25, 0.45), Color(0.4, 0.25, 0.15)][rng.randi() % 4],
		"win_w": 1.0, "win_h": 1.35, "bay": 2.4, "sill": Color(1, 1, 1), "sill_key": "snow"}
	_facade(0, w, d, plinth, fh, floors, o, rng, "door", out)
	var o_s := o.duplicate()
	o_s.simple = true
	o_s.shutters = false
	_facade(1, w, d, plinth, fh, floors, o_s, rng, "window", out)
	_facade(2, w, d, plinth, fh, floors, o_s, rng, "window", out)
	_facade(3, w, d, plinth, fh, floors, o_s, rng, "window", out)
	var pitch := deg_to_rad(rng.randf_range(44, 52))
	var yr := _gable_roof(w, d, H, pitch, 0.55, 0.4, "roof_slate", "roof_slate", Color.WHITE, Color(0.55, 0.55, 0.6), true)
	_gable_ends("plaster" if not stone_base or floors > 1 else "stone", w, d, H, yr, wall if not stone_base or floors > 1 else Color(0.9, 0.88, 0.86))
	# icicles along the front and back eaves
	var ye := H - 0.55 * tan(pitch)
	for sz in [1.0, -1.0]:
		var n := int(w / 0.7)
		for i in n:
			var x := -w * 0.5 + (i + rng.randf()) * w / n
			var l := rng.randf_range(0.15, 0.5)
			var z: float = sz * (d * 0.5 + 0.5)
			tri("ice", Vector3(x - 0.05, ye, z), Vector3(x + 0.05, ye, z), Vector3(x, ye - l, z), Color(0.85, 0.92, 1.0))
	if rng.randf() < 0.9:
		_chimney("stone", (w * 0.5 - 0.9) * (1.0 if rng.randf() < 0.5 else -1.0), -d * 0.18, H - 0.3, yr + 0.8, Color(0.62, 0.6, 0.6), out)


func _desert_house(w: float, d: float, floors: int, shop: bool, rng: RandomNumberGenerator, out: Dictionary) -> void:
	var fh := 3.1
	var H := fh + 0.15
	var cols := [Color(1.0, 0.9, 0.75), Color(0.98, 0.8, 0.62), Color(0.95, 0.72, 0.55), Color(1.0, 0.97, 0.92), Color(0.92, 0.66, 0.5)]
	var wall: Color = cols[rng.randi() % cols.size()]
	var key := "adobe" if rng.randf() < 0.7 else "sandstone"
	if key == "sandstone":
		wall = Color(1.0, 0.92, 0.82)
	var teal: Color = [Color(0.15, 0.55, 0.6), Color(0.2, 0.35, 0.7), Color(0.75, 0.35, 0.2), Color(0.25, 0.5, 0.35)][rng.randi() % 4]
	_walls(key, w, d, 0.0, H, wall)
	box("sandstone", Vector3(0, 0.2, 0), Vector3(w + 0.12, 0.4, d + 0.12), Color(0.9, 0.78, 0.62), 0b110011)
	_flat_top(key, w, d, H, wall)
	# vigas: roof beams poking out of the walls
	var nv := int(w / 0.9)
	for i in nv:
		var x := -w * 0.5 + (i + 0.5) * w / nv
		box("wood", Vector3(x, H - 0.32, d * 0.5 + 0.25), Vector3(0.17, 0.17, 0.5), Color(0.55, 0.42, 0.3), 0b011111)
	var o := {"trim": Color(0.45, 0.32, 0.22), "shutters": rng.randf() < 0.5, "shutter_col": teal, "door_col": teal,
		"win_w": 0.85, "win_h": 1.15, "bay": 2.4, "sill": Color(0.9, 0.78, 0.62), "sill_key": "sandstone",
		"lintel": true, "lintel_col": Color(0.75, 0.55, 0.38), "awning": true,
		"awning_cols": [[Color(0.85, 0.35, 0.2), Color(0.98, 0.9, 0.75)], [Color(0.2, 0.5, 0.6), Color(0.98, 0.9, 0.75)],
			[Color(0.9, 0.7, 0.2), Color(0.75, 0.3, 0.25)], [Color(0.45, 0.3, 0.55), Color(0.98, 0.9, 0.75)]],
		"shop_col": Color(0.5, 0.36, 0.24)}
	_facade(0, w, d, 0.0, fh, 1, o, rng, "shop" if shop else "door", out)
	var o_s := o.duplicate()
	o_s.simple = true
	o_s.shutters = false
	o_s.lintel = false
	_facade(1, w, d, 0.0, fh, 1, o_s, rng, "window", out)
	_facade(2, w, d, 0.0, fh, 1, o_s, rng, "window", out)
	_facade(3, w, d, 0.0, fh, 1, o_s, rng, "window", out)
	var top := H
	if floors > 1:
		# a smaller upper storey set back behind a roof terrace
		var uw := w * 0.62
		var ud := d * 0.58
		var uz := -d * 0.5 + ud * 0.5 + 0.2
		push(Transform3D(Basis.IDENTITY, Vector3(0, H, uz)))
		_walls(key, uw, ud, 0.0, fh, wall)
		_flat_top(key, uw, ud, fh, wall)
		_facade(0, uw, ud, 0.0, fh, 1, o, rng, "door", out)
		_facade(2, uw, ud, 0.0, fh, 1, o, rng, "window", out)
		pop()
		top = H + fh
	if rng.randf() < 0.18:
		# a little domed tower
		var tx := (w * 0.5 - 1.6) * (1.0 if rng.randf() < 0.5 else -1.0)
		var tz := -d * 0.5 + 1.6
		box(key, Vector3(tx, (top + top + 3.0) * 0.5, tz), Vector3(3.0, 3.0, 3.0), wall, 0b110111)
		box("sandstone", Vector3(tx, top + 3.05, tz), Vector3(3.3, 0.2, 3.3), Color(0.9, 0.78, 0.62), 0b111111)
		var dome_col: Color = [Color(0.25, 0.6, 0.65), Color(1, 1, 1), Color(0.95, 0.8, 0.5)][rng.randi() % 3]
		blob("flat" if dome_col != Color(1, 1, 1) else "plaster", Vector3(tx, top + 3.15, tz), Vector3(1.45, 1.6, 1.45), dome_col, 12, 6, 0.0, 1, Color(0, 0, 0, 0), 0.5)
		cyl("metal", Vector3(tx, top + 4.7, tz), 0.06, 0.0, 0.8, 6, Color(0.85, 0.7, 0.3))


func _flat_top(key: String, w: float, d: float, H: float, wall: Color) -> void:
	box(key, Vector3(0, H, 0), Vector3(w + 0.06, 0.06, d + 0.06), wall * 0.92, 0b000100)
	for e in [[Vector3(0, H + 0.3, d * 0.5 - 0.15), Vector3(w + 0.1, 0.6, 0.32)], [Vector3(0, H + 0.3, -d * 0.5 + 0.15), Vector3(w + 0.1, 0.6, 0.32)],
			[Vector3(w * 0.5 - 0.15, H + 0.3, 0), Vector3(0.32, 0.6, d - 0.5)], [Vector3(-w * 0.5 + 0.15, H + 0.3, 0), Vector3(0.32, 0.6, d - 0.5)]]:
		box(key, e[0], e[1], wall, 0b111111)


func _rainy_house(w: float, d: float, floors: int, rng: RandomNumberGenerator, out: Dictionary) -> void:
	var fh := 2.75
	var plinth := 0.25
	var H := plinth + floors * fh
	var white := rng.randf() < 0.3
	var key := "plaster" if white else "stone"
	var wall := Color(0.97, 0.96, 0.93) if white else Color(0.95, 0.92, 0.88).lerp(Color(0.8, 0.82, 0.85), rng.randf())
	box("stone", Vector3(0, plinth * 0.5, 0), Vector3(w + 0.14, plinth, d + 0.14), Color(0.7, 0.7, 0.7), 0b110111)
	_walls(key, w, d, plinth, H, wall)
	if not white:
		# lighter quoin stones on the corners
		for sx in [-1.0, 1.0]:
			for sz in [-1.0, 1.0]:
				var yq := plinth
				var k := 0
				while yq < H - 0.3:
					var lx := 0.55 if k % 2 == 0 else 0.35
					box("stone", Vector3(sx * (w * 0.5 - lx * 0.5 + 0.03), yq + 0.15, sz * (d * 0.5 - 0.2 + 0.03)), Vector3(lx, 0.3, 0.46), Color(1.05, 1.03, 1.0), (1 if sx > 0 else 2) | (16 if sz > 0 else 32) | 4)
					yq += 0.32
					k += 1
	var dc: Color = [Color(0.2, 0.42, 0.3), Color(0.6, 0.15, 0.15), Color(0.2, 0.3, 0.5), Color(0.85, 0.65, 0.2), Color(0.3, 0.5, 0.55)][rng.randi() % 5]
	var o := {"trim": Color(0.96, 0.96, 0.94), "door_col": dc, "win_w": 0.95, "win_h": 1.25, "bay": 2.4,
		"lintel": not white, "lintel_col": Color(0.85, 0.83, 0.8), "sill_key": "stone", "sill": Color(0.85, 0.83, 0.8),
		"flowers": rng.randf() < 0.3, "flower_cols": [Color(0.95, 0.3, 0.4), Color(0.98, 0.98, 0.95), Color(0.6, 0.4, 0.9)]}
	_facade(0, w, d, plinth, fh, floors, o, rng, "door", out)
	var o_s := o.duplicate()
	o_s.simple = true
	o_s.flowers = false
	_facade(1, w, d, plinth, fh, floors, o_s, rng, "window", out)
	var pitch := deg_to_rad(rng.randf_range(38, 46))
	var slate := Color(0.85, 0.88, 0.92)
	var yr := _gable_roof(w, d, H, pitch, 0.35, 0.25, "roof_slate", "roof_slate", slate, Color(0.4, 0.42, 0.45))
	_gable_ends(key, w, d, H, yr, wall)
	# chimneys on the gable ends
	for sx in ([1.0, -1.0] if rng.randf() < 0.4 else [1.0 if rng.randf() < 0.5 else -1.0]):
		_chimney("stone", sx * (w * 0.5 - 0.45), 0.0, H - 0.5, yr + 0.7, Color(0.85, 0.83, 0.8), out)
	# little porch hood over the door
	push(_face(0, w, d))
	var bays := maxi(1, int(w / 2.4))
	var dx := -w * 0.5 + (w / bays) * ((bays / 2 if bays > 1 else 0) + 0.5)
	var py := plinth + 2.55
	roof_plane("roof_slate", "flat", Vector3(dx - 0.9, py, 0.9), Vector3(dx + 0.9, py, 0.9), Vector3(dx + 0.9, py + 0.45, 0.0), Vector3(dx - 0.9, py + 0.45, 0.0), 0.08, slate, Color(0.95, 0.95, 0.92))
	for sx in [-0.8, 0.8]:
		box("wood", Vector3(dx + sx, py - 0.25, 0.75), Vector3(0.08, 0.5, 0.08), Color(0.35, 0.25, 0.18))
	pop()
	# dry-stone garden wall along the front with a gap for the path
	var fz := d * 0.5 + 2.4
	var gap0 := dx - 0.8
	var gap1 := dx + 0.8
	var wl := -w * 0.5 - 0.6
	var wr := w * 0.5 + 0.6
	if gap0 > wl + 0.3:
		box("stone", Vector3((wl + gap0) * 0.5, 0.45, fz), Vector3(gap0 - wl, 0.9, 0.45), Color(0.82, 0.82, 0.8), 0b111111)
	if wr > gap1 + 0.3:
		box("stone", Vector3((gap1 + wr) * 0.5, 0.45, fz), Vector3(wr - gap1, 0.9, 0.45), Color(0.82, 0.82, 0.8), 0b111111)


# --- props built once into their own small meshes (for MultiMesh) -------------------------

static var _prop_cache := {}


static func prop_mesh(kind: String) -> ArrayMesh:
	if _prop_cache.has(kind):
		return _prop_cache[kind]
	var k := TownKit.new()
	k.ao = false
	var rng := RandomNumberGenerator.new()
	rng.seed = hash(kind)
	match kind:
		"lamp", "lamp_basket", "lamp_snow":
			k.box("metal", Vector3(0, 0.25, 0), Vector3(0.36, 0.5, 0.36), Color(0.12, 0.13, 0.14))
			k.cyl("metal", Vector3(0, 0.5, 0), 0.08, 0.06, 3.3, 8, Color(0.12, 0.13, 0.14))
			k.cyl("metal", Vector3(0, 3.8, 0), 0.05, 0.16, 0.12, 8, Color(0.12, 0.13, 0.14))
			k.box("glow", Vector3(0, 4.15, 0), Vector3(0.3, 0.5, 0.3), Color(1, 0.95, 0.85))
			k.cyl("metal", Vector3(0, 4.4, 0), 0.26, 0.02, 0.32, 4, Color(0.12, 0.13, 0.14))
			for sx in [-1.0, 1.0]:
				k.box("metal", Vector3(sx * 0.16, 4.15, 0), Vector3(0.03, 0.52, 0.32), Color(0.12, 0.13, 0.14))
			if kind == "lamp_basket":
				k.box("metal", Vector3(0.45, 3.35, 0), Vector3(0.9, 0.05, 0.05), Color(0.12, 0.13, 0.14))
				k.cyl("metal", Vector3(0.85, 2.8, 0), 0.2, 0.38, 0.25, 10, Color(0.15, 0.12, 0.1))
				k.blob("leaf", Vector3(0.85, 3.05, 0), Vector3(0.42, 0.3, 0.42), Color(0.16, 0.36, 0.1), 10, 5, 0.22, 3, Color(0.25, 0.48, 0.15))
				var cols := [Color(0.95, 0.3, 0.55), Color(0.98, 0.65, 0.8), Color(0.98, 0.9, 0.4), Color(0.85, 0.25, 0.3), Color(0.98, 0.98, 0.95)]
				for i in 30:
					var a := rng.randf() * TAU
					var e := rng.randf_range(-0.7, 0.9)
					var p := Vector3(cos(a) * cos(e) * 0.42, sin(e) * 0.3, sin(a) * cos(e) * 0.42) + Vector3(0.85, 3.05, 0)
					k.blob("flat", p, Vector3(0.075, 0.06, 0.075), cols[i % cols.size()], 6, 3, 0.1, i)
				# trailing ivy below the basket
				for i in 6:
					var a := TAU * i / 6.0
					k.blob("leaf", Vector3(0.85 + cos(a) * 0.3, 2.65, sin(a) * 0.3), Vector3(0.09, 0.3, 0.09), Color(0.14, 0.32, 0.09), 6, 4, 0.2, 40 + i)
			if kind == "lamp_snow":
				k.blob("snow", Vector3(0, 4.5, 0), Vector3(0.22, 0.07, 0.22), Color.WHITE, 6, 3, 0.1, 2, Color(0, 0, 0, 0), 0.5)
		"bench":
			for i in 3:
				k.box("wood", Vector3(0, 0.48, -0.2 + i * 0.16), Vector3(1.8, 0.05, 0.12), Color(0.6, 0.42, 0.28))
			for i in 2:
				k.box("wood", Vector3(0, 0.72 + i * 0.16, -0.3), Vector3(1.8, 0.1, 0.04), Color(0.6, 0.42, 0.28))
			for sx in [-0.8, 0.8]:
				k.box("metal", Vector3(sx, 0.24, 0), Vector3(0.06, 0.48, 0.5), Color(0.12, 0.13, 0.14))
				k.box("metal", Vector3(sx, 0.7, -0.32), Vector3(0.06, 0.5, 0.05), Color(0.12, 0.13, 0.14))
		"blossom", "oak":
			var bark := Color(0.32, 0.24, 0.2) if kind == "blossom" else Color(0.3, 0.25, 0.2)
			var tall := 3.3 if kind == "blossom" else 3.6
			k.cyl("wood", Vector3.ZERO, 0.24, 0.16, tall, 7, bark, false)
			for i in 4:
				var a := TAU * i / 4.0 + 0.4
				var dirv := Vector3(cos(a) * 0.8, 1.0, sin(a) * 0.8).normalized()
				var bt := Transform3D(Basis(Vector3(-dirv.z, 0, dirv.x).normalized(), -acos(dirv.y)), Vector3(0, tall - 0.2, 0))
				k.push(bt)
				k.cyl("wood", Vector3.ZERO, 0.12, 0.06, 1.6, 5, bark, false)
				k.pop()
			var cols: Array
			if kind == "blossom":
				cols = [Color(1.0, 0.72, 0.82), Color(0.98, 0.82, 0.9), Color(0.95, 0.6, 0.75), Color(1.0, 0.93, 0.95)]
			else:
				cols = [Color(0.2, 0.38, 0.12), Color(0.25, 0.42, 0.14), Color(0.18, 0.32, 0.1)]
			var sc := 1.0 if kind == "blossom" else 1.45
			for i in 11:
				var a := rng.randf() * TAU
				var r := rng.randf_range(0.5, 1.6) * sc
				var p := Vector3(cos(a) * r, tall + 0.8 * sc + rng.randf_range(-0.2, 1.0) * sc, sin(a) * r)
				var rs := rng.randf_range(0.85, 1.25) * sc
				var cc: Color = cols[rng.randi() % cols.size()]
				k.blob("leaf", p, Vector3(rs, rs * 0.8, rs), cc * 0.72, 10, 6, 0.16, rng.randi(), cc)
		"pine":
			k.cyl("wood", Vector3.ZERO, 0.22, 0.1, 2.0, 6, Color(0.28, 0.2, 0.15), false)
			for i in 5:
				var r0 := 2.3 - i * 0.38
				var y0 := 1.0 + i * 1.25
				var tip := Vector3(0, y0 + 2.0, 0)
				for sgi in 9:
					var a0 := TAU * sgi / 9.0
					var a1 := TAU * (sgi + 1) / 9.0
					var p0 := Vector3(sin(a0) * r0, y0, cos(a0) * r0)
					var p1 := Vector3(sin(a1) * r0, y0, cos(a1) * r0)
					var m0 := p0.lerp(tip, 0.4)
					var m1 := p1.lerp(tip, 0.4)
					# dark needles low down, snow lying on the upper part of each tier
					k.quad("leaf", p0, p1, m1, m0, Color(0.05, 0.14, 0.07))
					k.tri("snow", m0, m1, tip, Color(0.95, 0.97, 1.0))
					k.tri("leaf", Vector3(0, y0, 0), p1, p0, Color(0.04, 0.1, 0.05))
				k.cyl("snow", Vector3(0, y0 + 0.02, 0), r0 * 1.03, r0 * 0.8, 0.42, 9, Color.WHITE, false)
		"palm":
			var top := Vector3(0, 0, 0)
			var lean := Vector3(rng.randf_range(-0.6, 0.6), 0, rng.randf_range(-0.6, 0.6))
			var segs := 7
			for i in segs:
				var t0 := float(i) / segs
				var t1 := float(i + 1) / segs
				var p0 := Vector3(lean.x * t0 * t0, t0 * 7.0, lean.z * t0 * t0)
				var p1 := Vector3(lean.x * t1 * t1, t1 * 7.0, lean.z * t1 * t1)
				k.cyl("wood", p0, 0.26 - t0 * 0.08, 0.24 - t1 * 0.08, (p1 - p0).length(), 8, Color(0.62, 0.52, 0.4) * (0.9 if i % 2 == 0 else 1.0), false)
				top = p1
			k.blob("flat", top + Vector3(0, -0.1, 0), Vector3(0.35, 0.3, 0.35), Color(0.45, 0.35, 0.2), 6, 3, 0.2, 7)
			for f in 9:
				var a := TAU * f / 9.0 + rng.randf() * 0.3
				var dirv := Vector3(cos(a), 0, sin(a))
				var side := Vector3(-dirv.z, 0, dirv.x)
				var prev := top
				for s in 6:
					var tt := float(s + 1) / 6.0
					var p := top + dirv * tt * 3.4 + Vector3(0, 0.5 * sin(tt * PI * 0.8) - tt * tt * 1.6, 0)
					var wdt := 0.55 * sin(tt * PI) + 0.05
					var g := Color(0.2, 0.42, 0.12).lerp(Color(0.38, 0.5, 0.18), tt)
					k.quad("leaf", prev - side * wdt, prev, p, p - side * wdt + Vector3(0, -0.15, 0), g)
					k.quad("leaf", prev, prev + side * wdt, p + side * wdt + Vector3(0, -0.15, 0), p, g * 0.9)
					prev = p
		"cactus":
			var g := Color(0.24, 0.42, 0.2)
			k.cyl("flat", Vector3.ZERO, 0.38, 0.34, 3.6, 10, g, false)
			k.blob("flat", Vector3(0, 3.6, 0), Vector3(0.34, 0.3, 0.34), g, 10, 4, 0.0, 1, Color(0, 0, 0, 0), 0.5)
			for side in [-1.0, 1.0]:
				var ay := rng.randf_range(1.3, 2.2)
				k.push(Transform3D(Basis(Vector3(0, 0, 1), side * -PI * 0.5), Vector3(side * 0.3, ay, 0)))
				k.cyl("flat", Vector3.ZERO, 0.2, 0.2, 0.6, 8, g, false)
				k.pop()
				k.cyl("flat", Vector3(side * 0.85, ay - 0.15, 0), 0.22, 0.2, 1.3, 8, g, false)
				k.blob("flat", Vector3(side * 0.85, ay + 1.15, 0), Vector3(0.2, 0.18, 0.2), g, 8, 4, 0.0, 1, Color(0, 0, 0, 0), 0.5)
	var m := k.commit()
	_prop_cache[kind] = m
	return m
