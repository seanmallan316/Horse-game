class_name UIKit
## The look of Equinox Realms: engraved serif type, tooled leather and parchment
## panels with gold inlay, brass plaque buttons that light up, slide and spark,
## and drawn emblems (horseshoes, hoofprints, crests). Everything is built in
## code so it stays sharp at any resolution.

const GOLD := Color(0.96, 0.80, 0.45)
const GOLD_HI := Color(1.0, 0.93, 0.72)
const GOLD_DK := Color(0.55, 0.38, 0.16)
const INK := Color(0.96, 0.93, 0.86)
const DIM := Color(0.78, 0.71, 0.60)
const SEPIA := Color(0.24, 0.15, 0.08)    # ink on parchment
const ROSE := Color(0.92, 0.52, 0.55)
const EMBER := Color(1.0, 0.46, 0.28)
const FROST := Color(0.62, 0.86, 1.0)

const PANEL_SHADER := preload("res://shaders/ui_panel.gdshader")
const GOLD_TEXT_SHADER := preload("res://shaders/ui_gold_text.gdshader")

static var display: Font      # engraved capitals for titles and names
static var deco: Font         # decorative capitals for the logo and big numbers
static var body: Font         # book face for reading
static var body_bold: Font


static func load_fonts() -> void:
	if display:
		return
	var fb: Array[Font] = [ThemeDB.fallback_font]
	var cz: FontFile = (load("res://assets/fonts/Cinzel-VF.ttf") as FontFile).duplicate()
	cz.fallbacks = fb
	var dv := FontVariation.new()
	dv.base_font = cz
	dv.variation_opentype = {"wght": 700}
	dv.spacing_glyph = 1
	display = dv
	var dc: FontFile = (load("res://assets/fonts/CinzelDecorative-Bold.ttf") as FontFile).duplicate()
	dc.fallbacks = fb
	deco = dc
	var cg: FontFile = (load("res://assets/fonts/CormorantGaramond-VF.ttf") as FontFile).duplicate()
	cg.fallbacks = fb
	var bv := FontVariation.new()
	bv.base_font = cg
	bv.variation_opentype = {"wght": 600}
	body = bv
	var bb := FontVariation.new()
	bb.base_font = cg
	bb.variation_opentype = {"wght": 700}
	body_bold = bb


static func make_theme() -> Theme:
	load_fonts()
	var t := Theme.new()
	t.default_font = body
	t.default_font_size = 21
	var empty := StyleBoxEmpty.new()
	empty.content_margin_left = 44
	empty.content_margin_right = 44
	empty.content_margin_top = 40
	empty.content_margin_bottom = 38
	t.set_stylebox("panel", "PanelContainer", empty)
	# buttons draw themselves (PlaqueButton); this is the fallback look
	var bn := plaque_style(0.0)
	t.set_stylebox("normal", "Button", bn)
	t.set_stylebox("hover", "Button", plaque_style(1.0))
	t.set_stylebox("focus", "Button", StyleBoxEmpty.new())
	t.set_stylebox("pressed", "Button", plaque_style(1.0))
	t.set_stylebox("disabled", "Button", plaque_style(0.0, true))
	t.set_font("font", "Button", display)
	t.set_font_size("font_size", "Button", 17)
	t.set_color("font_color", "Button", INK)
	t.set_color("font_hover_color", "Button", GOLD_HI)
	t.set_color("font_focus_color", "Button", GOLD_HI)
	t.set_color("font_pressed_color", "Button", GOLD_HI)
	t.set_color("font_disabled_color", "Button", Color(0.55, 0.5, 0.45, 0.7))
	t.set_color("font_color", "Label", INK)
	# option buttons and their popups
	for k in ["normal", "hover", "pressed", "focus"]:
		t.set_stylebox(k, "OptionButton", plaque_style(1.0 if k != "normal" else 0.0))
	t.set_font("font", "OptionButton", display)
	t.set_font_size("font_size", "OptionButton", 16)
	var pop := StyleBoxFlat.new()
	pop.bg_color = Color(0.09, 0.06, 0.04, 0.97)
	pop.border_color = GOLD
	pop.set_border_width_all(1)
	pop.set_content_margin_all(8)
	t.set_stylebox("panel", "PopupMenu", pop)
	var hov := StyleBoxFlat.new()
	hov.bg_color = Color(0.4, 0.28, 0.1, 0.9)
	t.set_stylebox("hover", "PopupMenu", hov)
	t.set_font("font", "PopupMenu", body_bold)
	t.set_color("font_hover_color", "PopupMenu", GOLD_HI)
	# progress bars: slanted gilt bars in a dark groove
	var pb_bg := StyleBoxFlat.new()
	pb_bg.bg_color = Color(0.03, 0.02, 0.015, 0.75)
	pb_bg.border_color = Color(GOLD.r, GOLD.g, GOLD.b, 0.35)
	pb_bg.set_border_width_all(1)
	pb_bg.skew = Vector2(0.35, 0)
	var pb_fill := StyleBoxFlat.new()
	pb_fill.bg_color = GOLD
	pb_fill.skew = Vector2(0.35, 0)
	pb_fill.border_color = GOLD_HI
	pb_fill.border_width_top = 1
	t.set_stylebox("background", "ProgressBar", pb_bg)
	t.set_stylebox("fill", "ProgressBar", pb_fill)
	# sliders: groove with a gold diamond grabber
	var groove := StyleBoxFlat.new()
	groove.bg_color = Color(0.03, 0.02, 0.015, 0.8)
	groove.border_color = Color(GOLD.r, GOLD.g, GOLD.b, 0.4)
	groove.set_border_width_all(1)
	groove.content_margin_top = 3
	groove.content_margin_bottom = 3
	var gfill := groove.duplicate() as StyleBoxFlat
	gfill.bg_color = GOLD_DK
	t.set_stylebox("slider", "HSlider", groove)
	t.set_stylebox("grabber_area", "HSlider", gfill)
	t.set_stylebox("grabber_area_highlight", "HSlider", gfill)
	t.set_icon("grabber", "HSlider", diamond_icon(22, GOLD))
	t.set_icon("grabber_highlight", "HSlider", diamond_icon(26, GOLD_HI))
	# text fields
	var le := StyleBoxFlat.new()
	le.bg_color = Color(0.03, 0.02, 0.015, 0.7)
	le.border_color = Color(GOLD.r, GOLD.g, GOLD.b, 0.4)
	le.border_width_bottom = 2
	le.content_margin_left = 12
	le.content_margin_right = 12
	le.content_margin_top = 8
	le.content_margin_bottom = 8
	t.set_stylebox("normal", "LineEdit", le)
	var lef := le.duplicate() as StyleBoxFlat
	lef.border_color = GOLD_HI
	t.set_stylebox("focus", "LineEdit", lef)
	t.set_font("font", "LineEdit", body_bold)
	# thin gilt scrollbars
	var sg := StyleBoxFlat.new()
	sg.bg_color = Color(GOLD.r, GOLD.g, GOLD.b, 0.55)
	sg.set_corner_radius_all(3)
	sg.content_margin_left = 3
	sg.content_margin_right = 3
	var sgh := sg.duplicate() as StyleBoxFlat
	sgh.bg_color = GOLD_HI
	var sbg := StyleBoxFlat.new()
	sbg.bg_color = Color(0, 0, 0, 0.3)
	sbg.content_margin_left = 3
	sbg.content_margin_right = 3
	for k in ["grabber", "grabber_pressed"]:
		t.set_stylebox(k, "VScrollBar", sg)
	t.set_stylebox("grabber_highlight", "VScrollBar", sgh)
	t.set_stylebox("scroll", "VScrollBar", sbg)
	t.set_constant("separation", "VBoxContainer", 10)
	t.set_constant("separation", "HBoxContainer", 12)
	return t


## The brass-edged plaque behind a button; h = highlight 0..1.
static func plaque_style(h: float, disabled := false, skew := 0.18, accent := GOLD, compact := false) -> StyleBoxFlat:
	var s := StyleBoxFlat.new()
	var base := Color(0.10, 0.065, 0.04, 0.78)
	var lit := Color(0.36, 0.22, 0.08, 0.95)
	s.bg_color = base.lerp(lit, h) if not disabled else Color(0.08, 0.07, 0.06, 0.5)
	s.border_color = Color(accent.r, accent.g, accent.b, lerpf(0.28, 1.0, h)) if not disabled else Color(0.4, 0.38, 0.35, 0.25)
	s.set_border_width_all(1)
	s.border_width_bottom = 2
	s.skew = Vector2(skew, 0)
	s.shadow_color = Color(accent.r, accent.g, accent.b, 0.4 * h)
	s.shadow_size = int(14.0 * h)
	var m := 14.0 if compact else 26.0
	s.content_margin_left = m + (8.0 if compact else 14.0) * h
	s.content_margin_right = m
	s.content_margin_top = 8 if compact else 11
	s.content_margin_bottom = 8 if compact else 11
	return s


static func diamond_icon(px: int, col: Color) -> ImageTexture:
	var img := Image.create(px, px, false, Image.FORMAT_RGBA8)
	var c := (px - 1) * 0.5
	for y in px:
		for x in px:
			var d := absf(x - c) + absf(y - c)
			var a := clampf(c - d, 0.0, 1.0)
			var shade := 1.0 - (y / float(px)) * 0.45
			var edge := 1.0 if d > c - 2.0 else 0.0
			var cc := col * shade
			cc = cc.lerp(Color(0.25, 0.14, 0.05), edge * 0.7)
			img.set_pixel(x, y, Color(cc.r, cc.g, cc.b, a))
	return ImageTexture.create_from_image(img)


## A label in one of the kit's faces.
static func label(text: String, size := 20, col := INK, font: Font = null) -> Label:
	var l := Label.new()
	l.text = text
	if font:
		l.add_theme_font_override("font", font)
	l.add_theme_font_size_override("font_size", size)
	l.add_theme_color_override("font_color", col)
	l.add_theme_color_override("font_shadow_color", Color(0, 0, 0, 0.6))
	l.add_theme_constant_override("shadow_offset_y", 2)
	l.add_theme_constant_override("shadow_offset_x", 0)
	l.add_theme_constant_override("shadow_outline_size", 4)
	return l


## A gilded title: Cinzel capitals with the gold metal shader.
static func gold_title(text: String, size := 40, font: Font = null) -> Label:
	var l := label(text, size, Color.WHITE, font if font else display)
	var m := ShaderMaterial.new()
	m.shader = GOLD_TEXT_SHADER
	m.set_shader_parameter("text_height", size * 1.35)
	m.set_shader_parameter("glint_offset", randf() * 1.6)
	l.material = m
	l.resized.connect(func(): m.set_shader_parameter("text_width", maxf(l.size.x, 1.0)))
	return l


## Background for a PanelContainer: add as its FIRST child.
static func panel_bg(parchment := false, reveal_anim := true) -> ColorRect:
	var r := ColorRect.new()
	r.mouse_filter = Control.MOUSE_FILTER_IGNORE
	var m := ShaderMaterial.new()
	m.shader = PANEL_SHADER
	m.set_shader_parameter("parchment", 1.0 if parchment else 0.0)
	m.set_shader_parameter("reveal", 0.0 if reveal_anim else 1.0)
	r.material = m
	r.resized.connect(func(): m.set_shader_parameter("rect_size", r.size))
	if reveal_anim:
		r.ready.connect(func():
			var tw := r.create_tween()
			tw.tween_method(func(v: float): m.set_shader_parameter("reveal", v), 0.0, 1.0, 0.75).set_trans(Tween.TRANS_SINE).set_ease(Tween.EASE_OUT))
	return r


static func ornate_panel(parchment := false, reveal_anim := true) -> PanelContainer:
	# the frame is an internal child: containers don't lay it out, so it always
	# covers the whole panel while the content sits inside the padding
	var p := PanelContainer.new()
	var bg := panel_bg(parchment, reveal_anim)
	bg.show_behind_parent = false
	p.add_child(bg, false, Node.INTERNAL_MODE_FRONT)
	p.set_meta("bg", bg)
	var fill := func():
		bg.position = Vector2.ZERO
		bg.size = p.size
	# containers lay out every child, internal ones too: re-expand the frame
	# right after each layout pass so it wraps the padding
	p.sort_children.connect(fill)
	p.resized.connect(fill)
	return p


## A gold rule with a diamond in the middle, for under titles.
static func divider(width := 320.0, col := GOLD) -> Control:
	var d := Divider.new()
	d.col = col
	d.custom_minimum_size = Vector2(width, 16)
	return d


class Divider:
	extends Control
	var col := Color(0.96, 0.8, 0.45)
	var grow := 0.0
	func _ready() -> void:
		mouse_filter = Control.MOUSE_FILTER_IGNORE
		var tw := create_tween()
		tw.tween_property(self, "grow", 1.0, 0.7).set_trans(Tween.TRANS_QUART).set_ease(Tween.EASE_OUT)
	func _process(_d: float) -> void:
		if grow < 1.0:
			queue_redraw()
	func _draw() -> void:
		var c := Vector2(size.x * 0.5, size.y * 0.5)
		var hw := size.x * 0.5 * grow
		for side in [-1.0, 1.0]:
			var pts := PackedVector2Array()
			var cols := PackedColorArray()
			pts.append(c + Vector2(side * 9.0, 0))
			pts.append(c + Vector2(side * hw, 0))
			cols.append(col)
			cols.append(Color(col.r, col.g, col.b, 0.0))
			draw_polyline_colors(pts, cols, 1.5, true)
			draw_circle(c + Vector2(side * 16.0 * grow, 0), 1.8, col)
		var dm := PackedVector2Array([c + Vector2(0, -5), c + Vector2(5, 0), c + Vector2(0, 5), c + Vector2(-5, 0)])
		draw_colored_polygon(dm, col)


# --- drawn emblems ---------------------------------------------------------------------

## A horseshoe, opening downward, centred at c.
static func draw_horseshoe(ci: CanvasItem, c: Vector2, r: float, col: Color, width := 0.0) -> void:
	var w := width if width > 0.0 else r * 0.32
	ci.draw_arc(c, r, deg_to_rad(140), deg_to_rad(400), 40, col, w, true)
	# nail holes
	for i in 6:
		var a := deg_to_rad(165 + i * 42.0)
		ci.draw_circle(c + Vector2(cos(a), sin(a)) * r, w * 0.16, Color(0, 0, 0, 0.55 * col.a))
	# heels
	for s in [-1.0, 1.0]:
		var a2 := deg_to_rad(90 + s * 50.0)
		var p := c + Vector2(cos(a2), sin(a2)) * r
		ci.draw_rect(Rect2(p - Vector2(w * 0.55, w * 0.25), Vector2(w * 1.1, w * 0.5)), col)


## A single unshod hoof print (U shape with a frog), pointing up.
static func draw_hoofprint(ci: CanvasItem, c: Vector2, r: float, col: Color) -> void:
	ci.draw_arc(c, r, deg_to_rad(160), deg_to_rad(380), 18, col, r * 0.42, true)
	var frog := PackedVector2Array([c + Vector2(0, -r * 0.35), c + Vector2(r * 0.32, r * 0.55), c + Vector2(-r * 0.32, r * 0.55)])
	ci.draw_colored_polygon(frog, col)


## Four-pointed star (crystal glint / reward marker).
static func draw_star(ci: CanvasItem, c: Vector2, r: float, col: Color, rot := 0.0) -> void:
	var pts := PackedVector2Array()
	for i in 8:
		var a := rot + i * PI / 4.0
		var rr := r if i % 2 == 0 else r * 0.28
		pts.append(c + Vector2(cos(a), sin(a)) * rr)
	ci.draw_colored_polygon(pts, col)


static func draw_flag(ci: CanvasItem, base: Vector2, h: float, col: Color) -> void:
	ci.draw_line(base, base + Vector2(0, -h), col, 2.0, true)
	ci.draw_colored_polygon(PackedVector2Array([base + Vector2(1, -h), base + Vector2(h * 0.6, -h * 0.8), base + Vector2(1, -h * 0.6)]), col)


static func draw_house(ci: CanvasItem, c: Vector2, r: float, col: Color) -> void:
	ci.draw_colored_polygon(PackedVector2Array([c + Vector2(-r, 0), c + Vector2(0, -r), c + Vector2(r, 0)]), col)
	ci.draw_rect(Rect2(c + Vector2(-r * 0.7, 0), Vector2(r * 1.4, r * 0.8)), col)


## A gamepad/keyboard prompt glyph: coloured face buttons on a pad, keycaps otherwise.
static func draw_key_glyph(ci: CanvasItem, c: Vector2, key: String, font: Font, pad: bool) -> void:
	var cols := {"A": Color(0.45, 0.8, 0.35), "B": Color(0.9, 0.35, 0.3), "X": Color(0.35, 0.6, 0.95), "Y": Color(0.95, 0.8, 0.3)}
	if pad and cols.has(key):
		ci.draw_circle(c, 15.0, Color(0.05, 0.04, 0.03, 0.9))
		ci.draw_arc(c, 15.0, 0, TAU, 32, cols[key], 2.0, true)
		ci.draw_string(font, c + Vector2(-15, 6), key, HORIZONTAL_ALIGNMENT_CENTER, 30, 17, cols[key])
		return
	var w := maxf(30.0, font.get_string_size(key, HORIZONTAL_ALIGNMENT_LEFT, -1, 15).x + 16.0)
	var r := Rect2(c - Vector2(w * 0.5, 15), Vector2(w, 30))
	var sb := StyleBoxFlat.new()
	sb.bg_color = Color(0.08, 0.06, 0.04, 0.92)
	sb.border_color = GOLD
	sb.set_border_width_all(1)
	sb.border_width_bottom = 3
	sb.set_corner_radius_all(5 if not pad else 12)
	ci.draw_style_box(sb, r)
	ci.draw_string(font, Vector2(r.position.x, c.y + 6), key, HORIZONTAL_ALIGNMENT_CENTER, w, 15, GOLD_HI)


## Mouse cursor: a small gilt arrow with a dark outline.
static func make_cursor() -> Image:
	var n := 32
	var img := Image.create(n, n, false, Image.FORMAT_RGBA8)
	var tri := PackedVector2Array([Vector2(2, 2), Vector2(22, 13), Vector2(13, 15), Vector2(9, 25)])
	for y in n:
		for x in n:
			var p := Vector2(x + 0.5, y + 0.5)
			if Geometry2D.is_point_in_polygon(p, tri):
				var shade := 1.0 - (p.x + p.y) / 50.0
				var c := GOLD_HI.lerp(GOLD_DK, 1.0 - shade)
				img.set_pixel(x, y, c)
			else:
				var near := false
				for o in [Vector2(1, 0), Vector2(-1, 0), Vector2(0, 1), Vector2(0, -1), Vector2(1.4, 1.4), Vector2(-1.4, -1.4)]:
					if Geometry2D.is_point_in_polygon(p + o, tri):
						near = true
				if near:
					img.set_pixel(x, y, Color(0.08, 0.05, 0.02, 0.95))
	return img


# --- buttons ---------------------------------------------------------------------------

## A brass plaque button: lights up and slides its caption on hover/focus, shows
## a horseshoe marker, sweeps a gilt underline, punches and throws sparks when
## pressed, with sounds for each.
class PlaqueButton:
	extends Button
	var accent := Color(0.96, 0.8, 0.45)
	var skew := 0.18
	var icon_kind := "shoe"     # shoe | none
	var compact := false
	var _h := 0.0
	var _target := 0.0
	var _sparks: Array = []
	var _boxes := {}

	func _ready() -> void:
		focus_mode = Control.FOCUS_ALL
		mouse_entered.connect(_on_enter)
		mouse_exited.connect(func(): _target = 1.0 if has_focus() else 0.0)
		focus_entered.connect(_on_enter)
		focus_exited.connect(func(): _target = 1.0 if is_hovered() else 0.0)
		button_down.connect(_on_down)
		resized.connect(func(): pivot_offset = size * 0.5)
		pivot_offset = size * 0.5
		_apply()

	func _on_enter() -> void:
		if disabled:
			return
		if _target < 1.0:
			Audio.play("ui_hover", -10.0)
		_target = 1.0
		if has_focus() == false and not Game.touch:
			grab_focus()

	func _on_down() -> void:
		if disabled:
			return
		var tw := create_tween()
		tw.tween_property(self, "scale", Vector2(0.95, 0.95), 0.05)
		tw.tween_property(self, "scale", Vector2(1.03, 1.03), 0.09).set_trans(Tween.TRANS_BACK)
		tw.tween_property(self, "scale", Vector2.ONE, 0.12)
		for i in 14:
			var a := randf() * TAU
			_sparks.append({"p": Vector2(randf_range(0.2, 0.8) * size.x, size.y * 0.5), "v": Vector2(cos(a), sin(a) - 0.6) * randf_range(60, 220), "t": 0.0, "life": randf_range(0.35, 0.7)})

	func _apply() -> void:
		var key := int(_h * 20.0)
		if not _boxes.has(key):
			_boxes[key] = UIKit.plaque_style(key / 20.0, false, skew, accent, compact)
		var sb: StyleBoxFlat = _boxes[key]
		add_theme_stylebox_override("normal", sb)
		add_theme_stylebox_override("hover", sb)
		add_theme_stylebox_override("pressed", sb)
		add_theme_stylebox_override("focus", StyleBoxEmpty.new())
		if not _boxes.has("dis"):
			_boxes["dis"] = UIKit.plaque_style(0.0, true, skew, accent, compact)
		add_theme_stylebox_override("disabled", _boxes["dis"])

	func _process(delta: float) -> void:
		var t := 0.0 if disabled else _target
		if absf(_h - t) > 0.01 or not _sparks.is_empty():
			_h = move_toward(_h, t, delta * 6.0)
			_apply()
			for s in _sparks:
				s.t += delta
				s.v.y += 420.0 * delta
				s.p += s.v * delta
			_sparks = _sparks.filter(func(s): return s.t < s.life)
			queue_redraw()
		elif _h > 0.99:
			queue_redraw()   # keeps the glint moving

	func _draw() -> void:
		var e := ease(_h, -2.0)
		if icon_kind == "shoe" and e > 0.02 and not compact:
			var c := Vector2(10.0 + 8.0 * e, size.y * 0.5)
			UIKit.draw_horseshoe(self, c, 6.5, Color(accent.r, accent.g, accent.b, e), 3.0)
		if e > 0.02:
			# gilt underline sweeping out from the left
			var y := size.y - 5.0
			var x0 := 24.0
			var x1 := x0 + (size.x - 48.0) * e
			draw_line(Vector2(x0, y), Vector2(x1, y), Color(1, 0.93, 0.7, 0.75 * e), 1.0, true)
			# a glint travelling along it
			var gx := fmod(Time.get_ticks_msec() / 1000.0 * 0.6, 1.6) * size.x - size.x * 0.3
			if gx > x0 and gx < x1:
				draw_circle(Vector2(gx, y), 2.2, Color(1, 1, 0.9, 0.9 * e))
		for s in _sparks:
			var k: float = 1.0 - s.t / s.life
			draw_circle(s.p, 1.6 * k + 0.4, Color(1.0, 0.85, 0.5, k))


## Brass medallion button (touch controls): round, with a glyph and a caption.
class MedallionButton:
	extends Button
	var glyph := "shoe"
	var _press := 0.0

	func _ready() -> void:
		focus_mode = Control.FOCUS_NONE
		var e := StyleBoxEmpty.new()
		for k in ["normal", "hover", "pressed", "focus", "disabled"]:
			add_theme_stylebox_override(k, e)
		add_theme_color_override("font_color", Color(0, 0, 0, 0))
		add_theme_color_override("font_pressed_color", Color(0, 0, 0, 0))
		add_theme_color_override("font_hover_color", Color(0, 0, 0, 0))
		button_down.connect(func(): _press = 1.0; queue_redraw())
		button_up.connect(func(): queue_redraw())

	func _process(delta: float) -> void:
		var t := 1.0 if button_pressed else 0.0
		if absf(_press - t) > 0.01:
			_press = move_toward(_press, t, delta * 8.0)
			queue_redraw()

	func _draw() -> void:
		var c := size * 0.5
		var r := minf(size.x, size.y) * 0.5 - 4.0
		draw_circle(c, r + 3.0, Color(0, 0, 0, 0.35))
		draw_circle(c, r, Color(0.12, 0.08, 0.05, 0.78).lerp(Color(0.42, 0.28, 0.1, 0.95), _press))
		draw_arc(c, r, 0, TAU, 48, UIKit.GOLD, 2.5, true)
		draw_arc(c, r - 6.0, 0, TAU, 48, Color(UIKit.GOLD.r, UIKit.GOLD.g, UIKit.GOLD.b, 0.35), 1.0, true)
		var gc := c + Vector2(0, -8)
		var col := UIKit.GOLD_HI
		match glyph:
			"shoe":
				UIKit.draw_horseshoe(self, gc, r * 0.3, col, 5.0)
			"jump":
				draw_polyline(PackedVector2Array([gc + Vector2(-14, 8), gc + Vector2(0, -10), gc + Vector2(14, 8)]), col, 4.0, true)
			"rear":
				draw_arc(gc + Vector2(0, 6), 12.0, PI, TAU, 16, col, 4.0, true)
				draw_line(gc + Vector2(12, 6), gc + Vector2(12, -8), col, 4.0, true)
			"act":
				UIKit.draw_star(self, gc, 13.0, col, PI * 0.25)
			"menu":
				for i in 3:
					draw_line(gc + Vector2(-12, -7 + i * 7), gc + Vector2(12, -7 + i * 7), col, 3.0)
		var f: Font = UIKit.display
		draw_string(f, Vector2(0, c.y + r * 0.62), text.to_upper(), HORIZONTAL_ALIGNMENT_CENTER, size.x, 12, UIKit.INK)
