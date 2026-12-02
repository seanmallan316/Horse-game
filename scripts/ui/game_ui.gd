class_name GameUI
extends CanvasLayer
## All interface: HUD (fades while you simply ride), title, pause, stable, map,
## race info/results, dialogue, lore, lobby, settings and touch controls.
## Built in code with one shared theme so every panel looks consistent.

const GOLD := Color(0.96, 0.80, 0.45)
const INK := Color(0.96, 0.94, 0.89)
const DIM := Color(0.80, 0.76, 0.68)
const PANEL := Color(0.07, 0.065, 0.06, 0.86)

var theme_res: Theme
var root: Control
var hud: Control
var panel_layer: Control
var fade_rect: ColorRect
var toasts: VBoxContainer
var prompt: HudWidgets.PromptBadge
var gait_label: Label
var horse_label: Label
var stamina_bar: ProgressBar
var bond_bar: ProgressBar
var realm_label: Label
var compass: Control
var race_box: VBoxContainer
var race_pos: Label
var race_cp: Label
var race_time: Label
var countdown_label: Label
var splash: VBoxContainer
var touch: TouchControls
var _hud_alpha := 1.0
var _idle := 0.0
var _open: Control = null
var goal_label: Label
var _goal_t := 0.0
var _stable_sel := ""
var medallion: HudWidgets.Medallion
var clock: HudWidgets.ClockDial
var race_board: HudWidgets.RaceBoard
var countdown_fx: HudWidgets.CountdownFX
var _kind_cur := ""
var _kind_next := ""
var _title_root: Control


func _ready() -> void:
	layer = 10
	theme_res = UIKit.make_theme()
	if not Game.touch:
		Input.set_custom_mouse_cursor(ImageTexture.create_from_image(UIKit.make_cursor()), Input.CURSOR_ARROW, Vector2(2, 2))
	root = Control.new()
	root.set_anchors_preset(Control.PRESET_FULL_RECT)
	root.mouse_filter = Control.MOUSE_FILTER_IGNORE
	root.theme = theme_res
	add_child(root)
	_build_hud()
	panel_layer = Control.new()
	panel_layer.set_anchors_preset(Control.PRESET_FULL_RECT)
	panel_layer.mouse_filter = Control.MOUSE_FILTER_IGNORE
	root.add_child(panel_layer)
	toasts = VBoxContainer.new()
	toasts.set_anchors_and_offsets_preset(Control.PRESET_TOP_RIGHT)
	toasts.offset_left = -470
	toasts.offset_top = 120
	toasts.offset_right = -20
	toasts.alignment = BoxContainer.ALIGNMENT_BEGIN
	toasts.mouse_filter = Control.MOUSE_FILTER_IGNORE
	root.add_child(toasts)
	fade_rect = ColorRect.new()
	fade_rect.color = Color(0, 0, 0, 0)
	fade_rect.set_anchors_preset(Control.PRESET_FULL_RECT)
	fade_rect.mouse_filter = Control.MOUSE_FILTER_IGNORE
	root.add_child(fade_rect)
	Game.notified.connect(toast)
	Races.countdown.connect(_on_countdown)
	Races.checkpoint_passed.connect(func(i, n): Audio.play("checkpoint", -4.0))
	Races.race_prepared.connect(func(r): if r.get("type", "") == "challenge": compass.queue_redraw())
	if Game.touch:
		touch = TouchControls.new()
		root.add_child(touch)


func _make_theme() -> Theme:
	var t := Theme.new()
	t.default_font_size = 18
	var sb := StyleBoxFlat.new()
	sb.bg_color = PANEL
	sb.corner_radius_top_left = 14
	sb.corner_radius_top_right = 14
	sb.corner_radius_bottom_left = 14
	sb.corner_radius_bottom_right = 14
	sb.border_color = Color(GOLD.r, GOLD.g, GOLD.b, 0.35)
	sb.set_border_width_all(1)
	sb.content_margin_left = 22
	sb.content_margin_right = 22
	sb.content_margin_top = 18
	sb.content_margin_bottom = 18
	t.set_stylebox("panel", "PanelContainer", sb)
	var bn := StyleBoxFlat.new()
	bn.bg_color = Color(0.16, 0.14, 0.12, 0.9)
	bn.set_corner_radius_all(9)
	bn.content_margin_left = 18
	bn.content_margin_right = 18
	bn.content_margin_top = 9
	bn.content_margin_bottom = 9
	var bh := bn.duplicate() as StyleBoxFlat
	bh.bg_color = Color(0.32, 0.25, 0.14, 0.95)
	bh.border_color = GOLD
	bh.set_border_width_all(1)
	var bp := bh.duplicate() as StyleBoxFlat
	bp.bg_color = Color(0.45, 0.34, 0.16, 1)
	var bd := bn.duplicate() as StyleBoxFlat
	bd.bg_color = Color(0.1, 0.1, 0.1, 0.6)
	t.set_stylebox("normal", "Button", bn)
	t.set_stylebox("hover", "Button", bh)
	t.set_stylebox("focus", "Button", bh)
	t.set_stylebox("pressed", "Button", bp)
	t.set_stylebox("disabled", "Button", bd)
	t.set_color("font_color", "Button", INK)
	t.set_color("font_hover_color", "Button", GOLD)
	t.set_color("font_disabled_color", "Button", Color(0.5, 0.48, 0.45))
	t.set_color("font_color", "Label", INK)
	t.set_constant("outline_size", "Label", 0)
	var pb_bg := StyleBoxFlat.new()
	pb_bg.bg_color = Color(0, 0, 0, 0.45)
	pb_bg.set_corner_radius_all(5)
	var pb_fill := StyleBoxFlat.new()
	pb_fill.bg_color = GOLD
	pb_fill.set_corner_radius_all(5)
	t.set_stylebox("background", "ProgressBar", pb_bg)
	t.set_stylebox("fill", "ProgressBar", pb_fill)
	t.set_constant("separation", "VBoxContainer", 10)
	t.set_constant("separation", "HBoxContainer", 10)
	var le := StyleBoxFlat.new()
	le.bg_color = Color(0, 0, 0, 0.5)
	le.set_corner_radius_all(7)
	le.content_margin_left = 12
	le.content_margin_right = 12
	le.content_margin_top = 8
	le.content_margin_bottom = 8
	t.set_stylebox("normal", "LineEdit", le)
	t.set_stylebox("panel", "ItemList", le)
	return t


func _label(text: String, size := 18, col := INK) -> Label:
	# big gold headings are gilded capitals; gold sub-heads are engraved; the
	# rest is the book face, set a touch larger because it runs small
	if col == GOLD and size >= 28:
		return UIKit.gold_title(text.to_upper(), size)
	if col == GOLD:
		return UIKit.label(text, int(size * 0.95), UIKit.GOLD_HI, UIKit.display)
	return UIKit.label(text, int(size * 1.15), col)


func _button(text: String, cb: Callable, disabled := false) -> Button:
	var b := UIKit.PlaqueButton.new()
	b.text = text
	b.disabled = disabled
	b.pressed.connect(func(): Audio.play("ui_select", -6.0); cb.call())
	return b


# --- HUD -----------------------------------------------------------------------------

func _build_hud() -> void:
	hud = Control.new()
	hud.set_anchors_preset(Control.PRESET_FULL_RECT)
	hud.mouse_filter = Control.MOUSE_FILTER_IGNORE
	hud.visible = false
	root.add_child(hud)
	# cinematic vignette that deepens at speed
	var vig := ColorRect.new()
	vig.set_anchors_preset(Control.PRESET_FULL_RECT)
	vig.mouse_filter = Control.MOUSE_FILTER_IGNORE
	var vm := ShaderMaterial.new()
	var vs := Shader.new()
	vs.code = "shader_type canvas_item;\nuniform float amount = 0.3;\nvoid fragment(){ vec2 q = UV - 0.5; float v = smoothstep(0.35, 0.85, length(q * vec2(1.0, 0.75))); COLOR = vec4(0.03, 0.02, 0.01, v * amount); }"
	vm.shader = vs
	vig.material = vm
	vig.name = "Vignette"
	hud.add_child(vig)
	# rider medallion bottom-left
	medallion = HudWidgets.Medallion.new()
	medallion.set_anchors_and_offsets_preset(Control.PRESET_BOTTOM_LEFT)
	medallion.offset_left = 22
	medallion.offset_top = -176
	medallion.offset_right = 470
	medallion.offset_bottom = -20
	hud.add_child(medallion)
	# realm dial top-left
	clock = HudWidgets.ClockDial.new()
	clock.position = Vector2(18, 10)
	clock.size = Vector2(380, 80)
	hud.add_child(clock)
	# this world's goal, in plain words, under the dial
	goal_label = UIKit.label("", 18, Color(1.0, 0.96, 0.86))
	goal_label.add_theme_font_override("font", UIKit.body_bold)
	goal_label.add_theme_color_override("font_shadow_color", Color(0, 0, 0, 0.75))
	goal_label.add_theme_constant_override("shadow_offset_x", 1)
	goal_label.add_theme_constant_override("shadow_offset_y", 2)
	goal_label.position = Vector2(26, 86)
	goal_label.size = Vector2(520, 30)
	goal_label.mouse_filter = Control.MOUSE_FILTER_IGNORE
	hud.add_child(goal_label)
	# compass top-centre
	compass = HudWidgets.CompassBar.new()
	compass.set_anchors_and_offsets_preset(Control.PRESET_CENTER_TOP)
	compass.offset_left = -300
	compass.offset_right = 300
	compass.offset_top = 8
	compass.offset_bottom = 110
	hud.add_child(compass)
	# interaction prompt
	prompt = HudWidgets.PromptBadge.new()
	prompt.set_anchors_and_offsets_preset(Control.PRESET_CENTER_BOTTOM)
	prompt.offset_top = -190
	prompt.offset_bottom = -130
	prompt.offset_left = -320
	prompt.offset_right = 320
	hud.add_child(prompt)
	# race board
	race_box = VBoxContainer.new()
	race_box.visible = false
	race_board = HudWidgets.RaceBoard.new()
	race_board.set_anchors_and_offsets_preset(Control.PRESET_TOP_RIGHT)
	race_board.offset_left = -330
	race_board.offset_top = 100
	race_board.offset_right = -30
	race_board.offset_bottom = 300
	race_board.visible = false
	hud.add_child(race_board)
	countdown_fx = HudWidgets.CountdownFX.new()
	countdown_fx.set_anchors_preset(Control.PRESET_FULL_RECT)
	hud.add_child(countdown_fx)


func show_hud() -> void:
	_kind_next = "show_hud"
	_close_panel()
	hud.visible = true
	hud.modulate.a = 1.0


func set_prompt(text: String) -> void:
	if prompt == null:
		return
	prompt.set_text(text, "RB" if Game.pad else ("E" if not Game.touch else "ACT"))


func update_hud(delta: float) -> void:
	var h := Game.player
	if h == null or not hud.visible:
		return
	medallion.update_from(h, delta)
	clock.realm = Worlds.def().name
	_goal_t -= delta
	if _goal_t <= 0.0:
		_goal_t = 0.5
		goal_label.text = Worlds.goal_text()
	clock.hour_text = Game.main.atmosphere.hour_text()
	clock.hour = Game.main.atmosphere.time_of_day
	clock.queue_redraw()
	# fade while simply riding; show when anything changes
	var busy: bool = Game.state != "explore" or prompt.text != "" or h.stamina < h.stats.get("stamina", 100.0) * 0.95 or absf(h.speed) < 0.3
	_idle = 0.0 if busy else _idle + delta
	var target_a := 1.0 if _idle < 4.0 else 0.22
	_hud_alpha = lerpf(_hud_alpha, target_a, 1.0 - exp(-delta * 3.0))
	medallion.modulate.a = maxf(_hud_alpha, 0.35)
	clock.modulate.a = _hud_alpha
	goal_label.modulate.a = maxf(_hud_alpha, 0.6)
	goal_label.visible = Races.state == "idle"
	compass.modulate.a = maxf(_hud_alpha, 0.5)
	var vig := hud.get_node_or_null("Vignette") as ColorRect
	if vig:
		(vig.material as ShaderMaterial).set_shader_parameter("amount", 0.28 + clampf(absf(h.speed) / 18.0, 0.0, 1.0) * 0.35)
	if Races.state == "running" or Races.state == "countdown":
		race_board.visible = true
		var me := Races._me()
		var total := Races.checkpoint_count()
		race_board.set_state(Races.place_of_player(), Races.racers.size(), mini(int(me.cp), total - 1), total, Races.time)
	else:
		race_board.visible = false
	if touch:
		touch.visible = hud.visible and _open == null and not Game.pad


func _ordinal(n: int) -> String:
	if n == 1: return "1st"
	if n == 2: return "2nd"
	if n == 3: return "3rd"
	return "%dth" % n


func _fmt_time(t: float) -> String:
	return "%d:%05.2f" % [int(t / 60.0), fmod(t, 60.0)]


func _on_countdown(n: int) -> void:
	countdown_fx.show_count(n)
	Audio.play("countdown_beep" if n > 0 else "countdown_go")
	if n == 0 and Game.camera_rig:
		Game.camera_rig.add_trauma(0.35)


func toast(text: String, kind := "info") -> void:
	if toasts == null:
		return
	# a parchment slip that unrolls in from the right, with a wax-seal icon
	var p := UIKit.ornate_panel(true, false)
	var bg := p.get_meta("bg") as ColorRect
	(bg.material as ShaderMaterial).set_shader_parameter("corner", 0.0)
	var m := MarginContainer.new()
	m.add_theme_constant_override("margin_left", 0)
	p.add_theme_stylebox_override("panel", _toast_box())
	var hb := HBoxContainer.new()
	var seal := ToastSeal.new()
	seal.kind = kind
	seal.custom_minimum_size = Vector2(40, 40)
	seal.size_flags_vertical = Control.SIZE_SHRINK_CENTER
	hb.add_child(seal)
	var l := UIKit.label(text, 20, UIKit.SEPIA if kind != "mystery" else Color(0.2, 0.15, 0.35))
	l.add_theme_color_override("font_shadow_color", Color(1, 1, 1, 0.0))
	l.add_theme_font_override("font", UIKit.body_bold)
	l.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	l.custom_minimum_size = Vector2(350, 0)
	hb.add_child(l)
	p.add_child(hb)
	p.modulate.a = 0.0
	toasts.add_child(p)
	p.pivot_offset = Vector2(440, 0)
	p.scale = Vector2(0.2, 1.0)
	Audio.play("ui_sparkle" if kind in ["reward", "mystery"] else "ui_hover", -8.0 if kind in ["reward", "mystery"] else -12.0)
	var tw := create_tween().set_parallel(true)
	tw.tween_property(p, "modulate:a", 1.0, 0.25)
	tw.tween_property(p, "scale", Vector2.ONE, 0.45).set_trans(Tween.TRANS_BACK).set_ease(Tween.EASE_OUT)
	tw.chain().tween_interval(5.5 if kind != "help" else 12.0)
	tw.chain().tween_property(p, "modulate:a", 0.0, 0.6)
	tw.chain().tween_callback(p.queue_free)


func _toast_box() -> StyleBoxEmpty:
	var e := StyleBoxEmpty.new()
	e.content_margin_left = 18
	e.content_margin_right = 22
	e.content_margin_top = 14
	e.content_margin_bottom = 14
	return e


func realm_splash(d: Dictionary) -> void:
	if splash:
		splash.queue_free()
		splash = null
	if "--nosplash" in OS.get_cmdline_user_args():
		return
	splash = VBoxContainer.new()
	splash.set_anchors_and_offsets_preset(Control.PRESET_CENTER)
	splash.offset_left = -500
	splash.offset_right = 500
	splash.offset_top = -200
	splash.offset_bottom = -40
	splash.alignment = BoxContainer.ALIGNMENT_CENTER
	splash.mouse_filter = Control.MOUSE_FILTER_IGNORE
	splash.add_theme_constant_override("separation", 6)
	var t := UIKit.gold_title(str(d.name), 64, UIKit.deco)
	t.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	var dv := UIKit.divider(460.0)
	dv.size_flags_horizontal = Control.SIZE_SHRINK_CENTER
	var s := UIKit.label(str(d.subtitle), 28, UIKit.INK)
	s.add_theme_font_override("font", UIKit.body)
	s.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	splash.add_child(t)
	splash.add_child(dv)
	splash.add_child(s)
	var g := UIKit.label(Worlds.goal_text(str(d.id)), 22, Color(1.0, 0.95, 0.8))
	g.add_theme_font_override("font", UIKit.body_bold)
	g.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	splash.add_child(g)
	splash.modulate.a = 0.0
	root.add_child(splash)
	splash.pivot_offset = Vector2(500, 80)
	splash.scale = Vector2(1.08, 1.08)
	var tw := create_tween().set_parallel(true)
	tw.tween_property(splash, "modulate:a", 1.0, 1.6)
	tw.tween_property(splash, "scale", Vector2.ONE, 5.5).set_trans(Tween.TRANS_SINE).set_ease(Tween.EASE_OUT)
	tw.chain().tween_interval(2.4)
	tw.chain().tween_property(splash, "modulate:a", 0.0, 2.0)


## Cinema bars for cutscenes. Returns the bars so the caller can remove them.
func letterbox(on: bool, bars: Array = []) -> Array:
	if on:
		bars = []
		for top in [true, false]:
			var r := ColorRect.new()
			r.color = Color(0, 0, 0, 1)
			r.mouse_filter = Control.MOUSE_FILTER_IGNORE
			r.set_anchors_and_offsets_preset(Control.PRESET_TOP_WIDE if top else Control.PRESET_BOTTOM_WIDE)
			if top:
				r.offset_bottom = 0
			else:
				r.offset_top = 0
			root.add_child(r)
			var tw := create_tween()
			tw.tween_property(r, "offset_bottom" if top else "offset_top", 84.0 if top else -84.0, 0.8).set_trans(Tween.TRANS_SINE)
			bars.append(r)
		return bars
	for r in bars:
		if is_instance_valid(r):
			r.queue_free()
	return []


func fade(to_alpha: float, seconds: float) -> void:
	var tw := create_tween()
	tw.tween_property(fade_rect, "color:a", to_alpha, seconds)
	await tw.finished


# --- generic panels ---------------------------------------------------------------

func _open_panel(c: Control, pause := true) -> void:
	var reopening := _open != null and is_instance_valid(_open) and _kind_cur == _kind_next and _kind_next != ""
	_close_panel(true)
	_kind_cur = _kind_next
	_kind_next = ""
	_open = c
	panel_layer.add_child(c)
	if splash and is_instance_valid(splash):
		splash.visible = false
	if pause and Game.state != "race":
		get_tree().paused = true
	process_mode = Node.PROCESS_MODE_ALWAYS
	Input.mouse_mode = Input.MOUSE_MODE_VISIBLE
	if touch:
		touch.visible = false
	_decorate(c)
	if hud.visible:
		create_tween().tween_property(hud, "modulate:a", 0.0, 0.2)
	if not reopening:
		Audio.play("ui_open", -9.0)
		# backdrop fades in, the panel rises and settles, buttons cascade in
		c.modulate.a = 0.0
		var tw := create_tween().set_parallel(true)
		tw.tween_property(c, "modulate:a", 1.0, 0.22)
		for pc in c.find_children("*", "PanelContainer", true, false):
			var pn := pc as PanelContainer
			if pn.get_parent() == c or pn.get_parent().get_parent() == c:
				pn.pivot_offset = pn.size * 0.5
				pn.scale = Vector2(0.94, 0.94)
				pn.position.y += 18.0
				tw.tween_property(pn, "scale", Vector2.ONE, 0.4).set_trans(Tween.TRANS_BACK).set_ease(Tween.EASE_OUT)
				tw.tween_property(pn, "position:y", pn.position.y - 18.0, 0.35).set_trans(Tween.TRANS_CUBIC).set_ease(Tween.EASE_OUT)
		var i := 0
		for b in c.find_children("*", "BaseButton", true, false):
			var bb := b as Control
			bb.modulate.a = 0.0
			var t2 := create_tween()
			t2.tween_interval(0.06 + i * 0.035)
			t2.tween_property(bb, "modulate:a", 1.0, 0.2)
			i += 1
	else:
		# same panel redrawn after an action: keep the frame drawn, no fanfare
		for pc2 in c.find_children("*", "PanelContainer", true, false):
			if pc2.has_meta("bg"):
				var m := (pc2.get_meta("bg") as ColorRect).material as ShaderMaterial
				m.set_shader_parameter("reveal", 1.0)
	_focus_first.call_deferred(c)


## Adds a gilt divider under each panel's title.
func _decorate(c: Control) -> void:
	for l in c.find_children("*", "Label", true, false):
		var lab := l as Label
		if lab.material is ShaderMaterial and (lab.material as ShaderMaterial).shader == UIKit.GOLD_TEXT_SHADER and lab.get_parent() is VBoxContainer:
			var dv := UIKit.divider(minf(maxf(lab.get_minimum_size().x + 60.0, 220.0), 520.0))
			dv.size_flags_horizontal = Control.SIZE_SHRINK_BEGIN
			lab.get_parent().add_child(dv)
			lab.get_parent().move_child(dv, lab.get_index() + 1)
			return


func _focus_first(root_c: Control) -> void:
	if not is_instance_valid(root_c) or not root_c.is_inside_tree():
		return
	if get_viewport().gui_get_focus_owner() and root_c.is_ancestor_of(get_viewport().gui_get_focus_owner()):
		return
	for n in root_c.find_children("*", "Control", true, false):
		var c := n as Control
		if c.is_visible_in_tree() and c.focus_mode != Control.FOCUS_NONE and (c is BaseButton or c is Range):
			if c is BaseButton and (c as BaseButton).disabled:
				continue
			c.grab_focus()
			return


func _close_panel(quiet := false) -> void:
	if _open and is_instance_valid(_open):
		if not quiet:
			Audio.play("ui_close", -10.0)
			# fade the old panel out instead of popping it away
			var old := _open
			old.mouse_filter = Control.MOUSE_FILTER_IGNORE
			for n in old.find_children("*", "Control", true, false):
				(n as Control).mouse_filter = Control.MOUSE_FILTER_IGNORE
				(n as Control).focus_mode = Control.FOCUS_NONE
			var tw := create_tween()
			tw.tween_property(old, "modulate:a", 0.0, 0.16)
			tw.tween_callback(old.queue_free)
		else:
			_open.queue_free()
	_open = null
	_kind_cur = ""
	if hud and not quiet:
		create_tween().tween_property(hud, "modulate:a", 1.0, 0.3)
	get_tree().paused = false
	if Game.state in ["explore", "race"] and not Game.touch:
		Input.mouse_mode = Input.MOUSE_MODE_CAPTURED


func _centered_panel(min_size: Vector2, parchment := false) -> Array:
	var cc := CenterContainer.new()
	cc.set_anchors_preset(Control.PRESET_FULL_RECT)
	var dim := ColorRect.new()
	dim.set_anchors_preset(Control.PRESET_FULL_RECT)
	dim.color = Color(0.02, 0.012, 0.005, 0.45)
	dim.mouse_filter = Control.MOUSE_FILTER_STOP
	cc.add_child(dim)
	var p := UIKit.ornate_panel(parchment)
	p.custom_minimum_size = min_size
	cc.add_child(p)
	var v := VBoxContainer.new()
	p.add_child(v)
	return [cc, v]


func _input(e: InputEvent) -> void:
	# a controller took over: hide the on-screen controls, steer menus by focus
	var pad_event := e is InputEventJoypadButton or (e is InputEventJoypadMotion and absf((e as InputEventJoypadMotion).axis_value) > 0.4)
	if pad_event:
		if not Game.pad:
			Game.pad = true
			if touch:
				touch.visible = false
		if _open and get_viewport().gui_get_focus_owner() == null:
			_focus_first(_open)
	elif Game.pad and (e is InputEventKey or e is InputEventScreenTouch or (e is InputEventMouseMotion and (e as InputEventMouseMotion).relative.length() > 4.0)):
		Game.pad = false
		if touch and e is InputEventScreenTouch and _open == null:
			touch.visible = true
	# first real finger on the glass: switch to touch controls for good
	if e is InputEventScreenTouch and not Game.touch:
		Game.touch = true
		Input.mouse_mode = Input.MOUSE_MODE_VISIBLE
		if touch == null:
			touch = TouchControls.new()
			root.add_child(touch)
			# let the new controls see the very touch that created them
			touch._input(e)


func _unhandled_input(e: InputEvent) -> void:
	if _open and _open != _title_root and e.is_action_pressed("ui_cancel") and e is InputEventJoypadButton:
		# B backs out of any menu
		_close_panel()
		if Game.state == "title":
			show_title()
		get_viewport().set_input_as_handled()
	elif e.is_action_pressed("pause"):
		if _open:
			_close_panel()
			if Game.state == "title":
				show_title()
		elif Game.state in ["explore", "race"]:
			show_pause()
		get_viewport().set_input_as_handled()
	elif e.is_action_pressed("map") and Game.state == "explore":
		if _open:
			_close_panel()
		else:
			show_map()
		get_viewport().set_input_as_handled()
	elif e is InputEventMouseButton and e.pressed and _open == null and Game.state in ["explore", "race"] and not Game.touch:
		Input.mouse_mode = Input.MOUSE_MODE_CAPTURED


# --- title ---------------------------------------------------------------------------

func show_title() -> void:
	hud.visible = false
	_kind_next = ""
	var c := Control.new()
	c.set_anchors_preset(Control.PRESET_FULL_RECT)
	_title_root = c
	# warm gradient from the left so the type reads over the landscape
	var grad := TextureRect.new()
	var gt := GradientTexture2D.new()
	var g := Gradient.new()
	g.set_color(0, Color(0.05, 0.03, 0.015, 0.88))
	g.set_color(1, Color(0.05, 0.03, 0.015, 0.0))
	g.add_point(0.55, Color(0.05, 0.03, 0.015, 0.55))
	gt.gradient = g
	gt.fill_from = Vector2(0, 0)
	gt.fill_to = Vector2(0.8, 0)
	grad.texture = gt
	grad.stretch_mode = TextureRect.STRETCH_SCALE
	grad.set_anchors_preset(Control.PRESET_FULL_RECT)
	grad.mouse_filter = Control.MOUSE_FILTER_IGNORE
	c.add_child(grad)
	var motes := HudWidgets.Motes.new()
	motes.set_anchors_preset(Control.PRESET_FULL_RECT)
	c.add_child(motes)
	var v := VBoxContainer.new()
	v.name = "Menu"
	v.set_anchors_and_offsets_preset(Control.PRESET_CENTER_LEFT)
	v.offset_left = 96
	v.offset_top = -340
	v.offset_right = 700
	v.offset_bottom = 340
	v.alignment = BoxContainer.ALIGNMENT_CENTER
	v.add_theme_constant_override("separation", 7)
	c.add_child(v)
	var crest := TitleCrest.new()
	crest.custom_minimum_size = Vector2(96, 96)
	crest.size_flags_horizontal = Control.SIZE_SHRINK_BEGIN
	v.add_child(crest)
	var t1 := UIKit.gold_title("EQUINOX", 76, UIKit.deco)
	v.add_child(t1)
	var t2 := UIKit.label("R  E  A  L  M  S", 26, UIKit.INK, UIKit.display)
	t2.add_theme_constant_override("outline_size", 0)
	v.add_child(t2)
	var dv := UIKit.divider(420.0)
	dv.size_flags_horizontal = Control.SIZE_SHRINK_BEGIN
	v.add_child(dv)
	var tag := UIKit.label("Ride far. Listen to the wind.", 26, UIKit.GOLD)
	v.add_child(tag)
	var gap := Control.new()
	gap.custom_minimum_size = Vector2(0, 10)
	v.add_child(gap)
	var has: bool = SaveData.has_save() and SaveData.state.stats.play_time > 5.0
	var buttons: Array[Button] = []
	var cont := _button("Continue Journey" if has else "Begin Journey", func(): _close_panel(); Game.main.continue_game())
	cont.custom_minimum_size = Vector2(380, 50)
	cont.add_theme_font_size_override("font_size", 21)
	buttons.append(cont)
	if has:
		buttons.append(_button("New Journey", func(): show_confirm("Start over? Your horses and progress will be lost.", func(): Game.main.new_game())))
	buttons.append(_button("Ride Together", func(): show_lobby()))
	buttons.append(_button("Settings", func(): show_settings()))
	if not OS.has_feature("web"):
		buttons.append(_button("Quit", func(): get_tree().quit()))
	for b in buttons:
		if b != cont:
			b.custom_minimum_size = Vector2(340, 42)
		b.size_flags_horizontal = Control.SIZE_SHRINK_BEGIN
		v.add_child(b)
	# footer hint
	var hint := UIKit.label("", 18, UIKit.DIM, UIKit.display)
	hint.set_anchors_and_offsets_preset(Control.PRESET_BOTTOM_RIGHT)
	hint.offset_left = -700
	hint.offset_top = -56
	hint.offset_right = -36
	hint.offset_bottom = -22
	hint.horizontal_alignment = HORIZONTAL_ALIGNMENT_RIGHT
	hint.text = "Ⓐ Select    Ⓑ Back    ✥ Move" if Game.pad else ("Tap to choose" if Game.touch else "Click or press Enter to ride")
	c.add_child(hint)
	_open = null
	panel_layer.add_child(c)
	_open = c
	Input.mouse_mode = Input.MOUSE_MODE_VISIBLE
	# entrance: crest and title rise in, buttons slide in one by one
	var items := v.get_children()
	for k in items.size():
		var it := items[k] as Control
		it.modulate.a = 0.0
		var tw := create_tween()
		tw.tween_interval(0.15 + k * 0.09)
		tw.tween_property(it, "modulate:a", 1.0, 0.5)
	v.position.x -= 40.0
	var tv := create_tween()
	tv.tween_property(v, "position:x", v.position.x + 40.0, 1.1).set_trans(Tween.TRANS_QUART).set_ease(Tween.EASE_OUT)
	hint.modulate.a = 0.0
	create_tween().tween_property(hint, "modulate:a", 0.8, 1.0).set_delay(1.2)
	var par := TitleParallax.new()
	par.target = v
	par.motes = motes
	c.add_child(par)
	cont.call_deferred("grab_focus")


func show_confirm(text: String, yes: Callable) -> void:
	_kind_next = "show_confirm"
	var r := _centered_panel(Vector2(480, 0))
	var v: VBoxContainer = r[1]
	var l := _label(text, 19)
	l.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	v.add_child(l)
	var hb := HBoxContainer.new()
	hb.add_child(_button("Yes", yes))
	hb.add_child(_button("No", func(): _close_panel(); if Game.state == "title": show_title()))
	v.add_child(hb)
	_open_panel(r[0])


# --- pause ---------------------------------------------------------------------------

func show_pause() -> void:
	_kind_next = "show_pause"
	var r := _centered_panel(Vector2(420, 0))
	var v: VBoxContainer = r[1]
	v.add_child(_label("Paused", 34, GOLD))
	v.add_child(_label("%s  ·  %d crowns  ·  %d carrots  ·  %d hay" % [Worlds.def().name, Inventory.crowns(), Inventory.count("carrot"), Inventory.count("hay")], 15, DIM))
	v.add_child(_button("Resume", _close_panel))
	v.add_child(_button("Map", show_map))
	v.add_child(_button("Journal", show_journal))
	var near_stable := false
	for it in Game.main.landmarks.items:
		if it.poi.get("type", "") == "stable" and it.node.global_position.distance_to(Game.player.global_position) < 30.0:
			near_stable = true
	v.add_child(_button("Stable" if near_stable else "Stable (visit one to switch horses)", show_stable, not near_stable))
	v.add_child(_button("Feed %s a carrot (%d)" % [Horses.active().name, Inventory.count("carrot")], func():
		toast(Horses.feed(Horses.active(), "carrot", Game.player)); _close_panel(), Inventory.count("carrot") == 0))
	v.add_child(_button("Ride Together", show_lobby))
	v.add_child(_button("Settings", show_settings))
	if Races.state != "idle":
		v.add_child(_button("Abandon Race", func(): _close_panel(); Game.main.end_race()))
	v.add_child(_button("Save & Return to Title", func():
		SaveData.save_game()
		_close_panel()
		get_tree().reload_current_scene()))
	_open_panel(r[0])


# --- stable ----------------------------------------------------------------------------

func show_stable() -> void:
	_kind_next = "show_stable"
	var r := _centered_panel(Vector2(1000, 0))
	var v: VBoxContainer = r[1]
	var head := HBoxContainer.new()
	head.add_child(_label("Stable", 34, GOLD))
	var sp := Control.new()
	sp.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	head.add_child(sp)
	head.add_child(_label("%d crowns   %d carrots   %d hay   %d chests   %d charms" % [Inventory.crowns(), Inventory.count("carrot"),
		Inventory.count("hay"), Inventory.count("chest_common"), Inventory.count("evolution_token")], 16, DIM))
	v.add_child(head)
	var body := HBoxContainer.new()
	body.size_flags_vertical = Control.SIZE_EXPAND_FILL
	v.add_child(body)
	var list := VBoxContainer.new()
	var scroll := ScrollContainer.new()
	scroll.custom_minimum_size = Vector2(270, 380)
	scroll.add_child(list)
	body.add_child(scroll)
	if _stable_sel == "" or Horses.get_horse(_stable_sel).is_empty():
		_stable_sel = Horses.active().uid
	for h in Horses.owned():
		var col: Color = HorseCatalog.RARITY_COLORS.get(h.rarity, INK)
		var tag := "  (riding)" if h.uid == SaveData.state.active_uid else ""
		var b := _button("%s%s" % [h.name, tag], func(): _stable_sel = h.uid; show_stable())
		b.add_theme_color_override("font_color", col)
		(b as UIKit.PlaqueButton).accent = col if h.rarity != "common" else GOLD
		(b as UIKit.PlaqueButton).skew = 0.0
		b.alignment = HORIZONTAL_ALIGNMENT_LEFT
		b.custom_minimum_size = Vector2(250, 0)
		list.add_child(b)
	var h := Horses.get_horse(_stable_sel)
	var d := VBoxContainer.new()
	d.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	body.add_child(d)
	var top := HBoxContainer.new()
	var pv := HorsePreview.new()
	pv.horse_data = h
	top.add_child(pv)
	var nv := VBoxContainer.new()
	nv.add_child(_label(h.name, 28, HorseCatalog.RARITY_COLORS.get(h.rarity, INK)))
	nv.add_child(_label("%s · %s · from %s" % [h.rarity.capitalize(), h.get("coat", PATTERN_NAMES[int(h.look.get("pattern", 0))]) if not h.look.get("crystal", false) else "living crystal",
		WorldDefs.get_def(h.origin).name if h.origin != "" else "beyond the realms"], 15, DIM))
	top.add_child(nv)
	d.add_child(top)
	var tl := _label("Trait: %s. %s" % [h.trait, HorseCatalog.TRAITS.get(h.trait, "")], 16, INK)
	tl.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	tl.custom_minimum_size = Vector2(520, 0)
	d.add_child(tl)
	var st := HorseCatalog.stats_of(h)
	var grid := GridContainer.new()
	grid.columns = 3
	var ranges := {"speed": [11.0, 19.0, "Speed"], "accel": [3.0, 7.0, "Acceleration"], "stamina": [70.0, 200.0, "Stamina"],
		"jump": [0.9, 2.2, "Jump"], "handling": [0.8, 1.3, "Handling"]}
	for k in ranges.keys():
		grid.add_child(_label(ranges[k][2], 15, DIM))
		var pb := ProgressBar.new()
		pb.custom_minimum_size = Vector2(260, 10)
		pb.show_percentage = false
		pb.min_value = ranges[k][0]
		pb.max_value = ranges[k][1]
		pb.value = st[k]
		pb.size_flags_vertical = Control.SIZE_SHRINK_CENTER
		grid.add_child(pb)
		grid.add_child(_label("%.1f" % st[k], 15, INK))
	d.add_child(grid)
	var bond := _label("Bond %d / 100   ·   Markings %s   ·   %d wins in %d races   ·   %.1f km together" % [int(h.affinity),
		["unawakened", "stirring", "awakened", "radiant"][int(h.evolution)], int(h.wins), int(h.races), float(h.distance_km)], 15, Color(0.95, 0.6, 0.65))
	d.add_child(bond)
	var row1 := HBoxContainer.new()
	row1.add_child(_button("Ride %s" % h.name, func(): Horses.set_active(h.uid); _close_panel(); toast("You saddle up %s." % h.name), h.uid == SaveData.state.active_uid))
	row1.add_child(_button("Groom", func(): toast(Horses.groom(h)); show_stable()))
	row1.add_child(_button("Carrot", func(): toast(Horses.feed(h, "carrot", Game.player if h.uid == SaveData.state.active_uid else null)); show_stable(), Inventory.count("carrot") == 0))
	row1.add_child(_button("Hay", func(): toast(Horses.feed(h, "hay", Game.player if h.uid == SaveData.state.active_uid else null)); show_stable(), Inventory.count("hay") == 0))
	d.add_child(row1)
	var row2 := HBoxContainer.new()
	var trl := _label("Train", 15, DIM)
	trl.tooltip_text = "Costs 1 hay + 1 carrot"
	row2.add_child(trl)
	for k in ["speed", "accel", "stamina", "jump", "handling"]:
		row2.add_child(_button(ranges[k][2].left(5), func(): toast(Horses.train(h, k)); show_stable()))
	d.add_child(row2)
	var row3 := HBoxContainer.new()
	row3.add_child(_button("Use Pattern Charm", func(): toast(Horses.use_charm(h)); show_stable(), Inventory.count("evolution_token") == 0))
	row3.add_child(_button("Open Chest (%d)" % Inventory.count("chest_common"), func():
		Audio.play("chest_open")
		var nh := Horses.open_chest()
		if not nh.is_empty():
			_stable_sel = nh.uid
			toast("The chest bursts open: %s the %s!" % [nh.name, nh.get("coat", "horse")], "reward")
		show_stable(), Inventory.count("chest_common") == 0))
	row3.add_child(_button("Close", _close_panel))
	d.add_child(row3)
	for row in [row1, row2, row3]:
		row.add_theme_constant_override("separation", 6)
		for b in row.get_children():
			if b is UIKit.PlaqueButton:
				(b as UIKit.PlaqueButton).compact = true
				(b as Button).add_theme_font_size_override("font_size", 14)
	_open_panel(r[0])


const PATTERN_NAMES := ["solid", "appaloosa", "pinto", "dapple", "roan", "dun", "tribal paint", "crystal-veined", "ember", "frost", "starfield", "storm"]


# --- map ------------------------------------------------------------------------------

func show_map() -> void:
	_kind_next = "show_map"
	var c := Control.new()
	c.set_anchors_preset(Control.PRESET_FULL_RECT)
	var bg := ColorRect.new()
	bg.color = Color(0.03, 0.02, 0.01, 0.8)
	bg.set_anchors_preset(Control.PRESET_FULL_RECT)
	c.add_child(bg)
	var frame := UIKit.ornate_panel()
	frame.set_anchors_and_offsets_preset(Control.PRESET_CENTER)
	frame.offset_left = -400
	frame.offset_right = 290
	frame.offset_top = -350
	frame.offset_bottom = 350
	frame.add_theme_stylebox_override("panel", _map_margin())
	c.add_child(frame)
	var m := MapView.new()
	frame.add_child(m)
	var side := VBoxContainer.new()
	side.set_anchors_and_offsets_preset(Control.PRESET_CENTER_RIGHT)
	side.offset_left = -360
	side.offset_right = -40
	side.offset_top = -280
	side.offset_bottom = 280
	c.add_child(side)
	side.add_child(_label(Worlds.def().name, 30, GOLD))
	side.add_child(_label("Explored %d%%" % int(Worlds.completion(Worlds.current) * 100.0), 16, DIM))
	var req := Worlds.gate_requirements(Worlds.current)
	var gl := _label(Worlds.goal_text(), 17, Color(1.0, 0.93, 0.7))
	gl.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	gl.custom_minimum_size = Vector2(300, 0)
	side.add_child(gl)
	side.add_child(_label("Races won here: %d" % req.wins, 15, INK))
	side.add_child(_label("Lore stones read: %d / %d" % [SaveData.realm(Worlds.current).lore.size(), Worlds.LORE_PER_REALM], 15, INK))
	if Worlds.total_shards() > 0:
		side.add_child(_label("Glimmers carried: %d" % Worlds.total_shards(), 15, Color(0.65, 0.85, 1.0)))
	side.add_child(_label("Worlds:", 18, GOLD))
	for id in Worlds.realm_ids():
		var wname: String = WorldDefs.get_def(id).name
		if id == Worlds.current:
			side.add_child(_label("%s  (you are here)" % wname, 15, Color(1.0, 0.95, 0.8)))
		elif Worlds.is_unlocked(id):
			side.add_child(_button("Ride to " + wname, func(): _close_panel(); Game.main.travel_to(id)))
		else:
			side.add_child(_label("Locked: %s" % wname, 15, DIM))
	side.add_child(_button("Close", _close_panel))
	_open_panel(c)


func _map_margin() -> StyleBoxEmpty:
	var e := StyleBoxEmpty.new()
	e.set_content_margin_all(26)
	return e


func show_journal() -> void:
	_kind_next = "show_journal"
	var r := _centered_panel(Vector2(760, 520))
	var v: VBoxContainer = r[1]
	v.add_child(_label("Journal", 34, GOLD))
	var sc := ScrollContainer.new()
	sc.custom_minimum_size = Vector2(700, 400)
	var lv := VBoxContainer.new()
	lv.custom_minimum_size = Vector2(680, 0)
	sc.add_child(lv)
	v.add_child(sc)
	for d in WorldDefs.all():
		var rr := SaveData.realm(d.id)
		if not rr.unlocked:
			lv.add_child(_label("Locked: %s" % d.name, 18, DIM))
			continue
		lv.add_child(_label("%s  ·  %d%% explored" % [d.name, int(Worlds.completion(d.id) * 100.0)], 20, GOLD))
		var any := false
		for i in Worlds.LORE_PER_REALM:
			if i in rr.lore:
				any = true
				var e: Array = Lore.STONES[d.id][i]
				var l := _label("%s: %s" % [e[0], e[1]], 15, INK)
				l.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
				l.custom_minimum_size = Vector2(660, 0)
				lv.add_child(l)
		if not any:
			lv.add_child(_label("No stones read yet.", 15, DIM))
		var races := Races.races_for(d.id)
		var rl := []
		for race in races:
			var best = rr.race_best.get(race.id, 0)
			rl.append("%s %s" % [race.name, "(won)" if int(best) == 1 else ("(%s)" % _ordinal(int(best)) if int(best) > 0 else "")])
		lv.add_child(_label("Races: " + ", ".join(rl), 14, DIM))
	v.add_child(_button("Close", _close_panel))
	_open_panel(r[0])


# --- races ----------------------------------------------------------------------------

func show_race_info(race: Dictionary) -> void:
	_kind_next = "show_race_info"
	var r := _centered_panel(Vector2(560, 0))
	var v: VBoxContainer = r[1]
	v.add_child(_label(race.name, 32, GOLD))
	var tname: String = {"sprint": "Sprint", "circuit": "Circuit", "checkpoint": "Checkpoint Run", "crosscountry": "Cross-Country",
		"trial": "Time Trial", "challenge": "Challenge"}.get(race.type, race.type)
	v.add_child(_label("%s  ·  %.1f km%s  ·  %s" % [tname, race.length / 1000.0, ("  ·  %d laps" % race.laps) if race.laps > 1 else "",
		"solo against the clock" if race.type == "trial" else "%d rivals" % race.opponents], 16, DIM))
	var rr := SaveData.realm(race.realm)
	var best = rr.race_best.get(race.id, 0)
	if int(best) > 0:
		v.add_child(_label("Your best: %s%s" % [_ordinal(int(best)), ("  ·  " + _fmt_time(rr.race_times[race.id])) if rr.race_times.has(race.id) else ""], 16, INK))
	if race.type == "trial":
		v.add_child(_label("Gold %s  ·  Silver %s" % [_fmt_time(race.gold), _fmt_time(race.silver)], 16, INK))
	var rw := _label("1st: a new horse from this land.  2nd: a horse chest.  Last: carrots and hay.", 15, Color(0.85, 0.8, 0.65))
	rw.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	v.add_child(rw)
	var lb: Array = SaveData.state.leaderboard.get(race.id, [])
	if not lb.is_empty():
		v.add_child(_label("Leaderboard", 18, GOLD))
		for i in mini(5, lb.size()):
			v.add_child(_label("%d.  %s  ·  %s" % [i + 1, _fmt_time(lb[i].t), lb[i].horse], 15, INK))
	var hb := HBoxContainer.new()
	var label := "Start Race" if not Net.is_host() else "Start for Everyone"
	hb.add_child(_button(label, func(): _close_panel(); Game.main.begin_race(race), Net.online() and not Net.is_host()))
	hb.add_child(_button("Not now", _close_panel))
	v.add_child(hb)
	if Net.online() and not Net.is_host():
		v.add_child(_label("The host starts multiplayer races.", 14, DIM))
	_open_panel(r[0])


func show_results(res: Dictionary) -> void:
	_kind_next = "show_results"
	var r := _centered_panel(Vector2(620, 0))
	var v: VBoxContainer = r[1]
	var place: int = res.place
	var title := "Victory!" if place == 1 else ("Second place" if place == 2 else ("Last place" if place == res.field else _ordinal(place) + " place"))
	if res.race.type == "trial":
		title = "Gold time!" if place == 1 else ("Silver time" if place == 2 else "Out of the medals")
	v.add_child(_label(title, 44, GOLD))
	if place == 1:
		var mo := HudWidgets.Motes.new()
		mo.count = 120
		mo.set_anchors_preset(Control.PRESET_FULL_RECT)
		r[0].add_child(mo)
		r[0].move_child(mo, 1)
		Audio.play("ui_sparkle", -4.0)
	v.add_child(_label("%s  ·  %s" % [res.race.name, _fmt_time(res.time)], 18, DIM))
	if res.has("standings") and res.race.type != "trial":
		for i in mini(res.standings.size(), 8):
			var s: Dictionary = res.standings[i]
			v.add_child(_label("%d.  %s  %s" % [i + 1, s.name, _fmt_time(s.time) if s.time >= 0.0 else "(riding)"], 16, GOLD if s.player else INK))
	v.add_child(_label("Rewards", 22, GOLD))
	if not res.horse.is_empty():
		var hh: Dictionary = res.horse
		v.add_child(_label("A new horse joins your stable: %s (%s)" % [hh.name, hh.rarity], 19, HorseCatalog.RARITY_COLORS.get(hh.rarity, INK)))
		Audio.play("reward_fanfare")
	if res.chest:
		v.add_child(_label("A horse chest. Something is moving inside.", 18, INK))
		Audio.play("chest_open")
	if res.carrots > 0 or res.hay > 0:
		v.add_child(_label("%d carrots and %d bundles of hay." % [res.carrots, res.hay], 18, INK))
	v.add_child(_label("+%d crowns" % res.crowns, 16, DIM))
	var hb := HBoxContainer.new()
	if res.chest:
		hb.add_child(_button("Open the chest", func():
			var nh := Horses.open_chest()
			if not nh.is_empty():
				Audio.play("reward_fanfare")
				toast("Out steps %s, a %s %s!" % [nh.name, nh.get("coat", ""), "horse"], "reward")
			_close_panel()
			Game.main.end_race()))
	hb.add_child(_button("Continue", func(): _close_panel(); Game.main.end_race()))
	v.add_child(hb)
	_open_panel(r[0], false)


# --- dialogue, lore ------------------------------------------------------------------

func show_dialogue(speaker: String, lines: Array) -> void:
	_kind_next = "show_dialogue"
	var c := Control.new()
	c.set_anchors_preset(Control.PRESET_FULL_RECT)
	var p := UIKit.ornate_panel()
	p.set_anchors_and_offsets_preset(Control.PRESET_CENTER_BOTTOM)
	p.offset_left = -470
	p.offset_right = 470
	p.offset_top = -260
	p.offset_bottom = -36
	c.add_child(p)
	var v := VBoxContainer.new()
	p.add_child(v)
	var sp := UIKit.label(speaker.to_upper(), 22, UIKit.GOLD_HI, UIKit.display)
	v.add_child(sp)
	var text := UIKit.label(lines[0] if lines.size() > 0 else "", 25, INK)
	text.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	text.custom_minimum_size = Vector2(860, 84)
	v.add_child(text)
	var idx := [0]
	var tw_ref := [null]
	var type_line := func():
		# typewriter, with a soft tick every few letters
		text.visible_ratio = 0.0
		var n := maxi(text.text.length(), 1)
		var tw := create_tween()
		tw.tween_method(func(r: float):
			var before := int(text.visible_ratio * n)
			text.visible_ratio = r
			if int(r * n) / 4 != before / 4:
				Audio.play("ui_hover", -22.0), 0.0, 1.0, n * 0.028)
		tw_ref[0] = tw
	var next := _button("Continue", func():
		if text.visible_ratio < 1.0:
			if tw_ref[0]:
				(tw_ref[0] as Tween).kill()
			text.visible_ratio = 1.0
			return
		idx[0] += 1
		if idx[0] >= lines.size():
			_close_panel()
		else:
			text.text = lines[idx[0]]
			type_line.call())
	next.size_flags_horizontal = Control.SIZE_SHRINK_END
	v.add_child(next)
	_open_panel(c)
	type_line.call()
	next.call_deferred("grab_focus")


func show_lore(title: String, text: String) -> void:
	_kind_next = "show_lore"
	var r := _centered_panel(Vector2(660, 0), true)
	var v: VBoxContainer = r[1]
	var t := UIKit.label(title.to_upper(), 30, UIKit.SEPIA, UIKit.display)
	t.add_theme_color_override("font_shadow_color", Color(1, 1, 1, 0.0))
	v.add_child(t)
	var dv := UIKit.divider(360.0, Color(0.35, 0.22, 0.1))
	dv.size_flags_horizontal = Control.SIZE_SHRINK_BEGIN
	v.add_child(dv)
	var l := UIKit.label(text, 25, UIKit.SEPIA, UIKit.body_bold)
	l.add_theme_color_override("font_shadow_color", Color(1, 1, 1, 0.0))
	l.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	l.custom_minimum_size = Vector2(600, 0)
	v.add_child(l)
	v.add_child(_button("Close", _close_panel))
	_open_panel(r[0])
	l.visible_ratio = 0.0
	create_tween().tween_property(l, "visible_ratio", 1.0, clampf(text.length() * 0.012, 0.6, 3.0)).set_delay(0.3)


func cinematic_reveal(h: Dictionary) -> void:
	await fade(1.0, 1.2)
	Audio.set_mood("mystery")
	var c := VBoxContainer.new()
	c.set_anchors_and_offsets_preset(Control.PRESET_CENTER)
	c.offset_left = -420
	c.offset_right = 420
	c.offset_top = -120
	c.offset_bottom = 120
	for line in ["The stones sing.", "Light gathers in the hollow of the circle, shard by shard,", "and something steps out of it that has never needed the ground.", h.name]:
		var l := _label(line, 26 if line != h.name else 60, INK if line != h.name else Color(0.7, 0.9, 1.0))
		l.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
		l.modulate.a = 0.0
		c.add_child(l)
	root.add_child(c)
	for l in c.get_children():
		var tw := create_tween()
		tw.tween_property(l, "modulate:a", 1.0, 1.4)
		await tw.finished
		await get_tree().create_timer(0.8).timeout
	await get_tree().create_timer(1.5).timeout
	c.queue_free()
	await fade(0.0, 1.5)


# --- multiplayer lobby ------------------------------------------------------------------

func show_lobby() -> void:
	_kind_next = "show_lobby"
	var r := _centered_panel(Vector2(640, 0))
	var v: VBoxContainer = r[1]
	v.add_child(_label("Ride Together", 32, GOLD))
	var name_row := HBoxContainer.new()
	name_row.add_child(_label("Your name", 16, DIM))
	var ne := LineEdit.new()
	ne.text = Net.player_name
	ne.custom_minimum_size = Vector2(240, 0)
	ne.text_changed.connect(func(t): Net.player_name = t)
	name_row.add_child(ne)
	v.add_child(name_row)
	if Net.online():
		v.add_child(_label("Riders (%d / %d)" % [Net.peers.size(), Net.MAX_PLAYERS], 18, GOLD))
		for id in Net.peers.keys():
			var p: Dictionary = Net.peers[id]
			v.add_child(_label("%s on %s%s" % [p.name, p.get("horse", "?"), "  (host)" if int(id) == 1 else ""], 16, INK))
		v.add_child(_label("Ride to a race banner together; the host starts the race for everyone." if Net.is_host() else "Waiting for the host to start a race.", 14, DIM))
		v.add_child(_button("Leave", func(): Net.leave(); show_lobby()))
	else:
		v.add_child(_button("Host a Lobby", func():
			Net.host()
			if Game.state == "title":
				_close_panel()
				Game.main.continue_game()
			else:
				show_lobby()))
		var jr := HBoxContainer.new()
		var ip := LineEdit.new()
		ip.placeholder_text = "Host IP address"
		ip.custom_minimum_size = Vector2(260, 0)
		jr.add_child(ip)
		jr.add_child(_button("Join", func():
			Net.join(ip.text.strip_edges())
			if Game.state == "title":
				_close_panel()
				Game.main.continue_game()))
		v.add_child(jr)
		Net.start_discovery()
		var found := VBoxContainer.new()
		v.add_child(_label("Lobbies on your network", 16, DIM))
		v.add_child(found)
		var refresh := func():
			for ch in found.get_children():
				ch.queue_free()
			for hip in Net.found_hosts.keys():
				var fh: Dictionary = Net.found_hosts[hip]
				found.add_child(_button("%s's lobby (%d riders)" % [fh.name, fh.players], func():
					Net.join(hip)
					if Game.state == "title":
						_close_panel()
						Game.main.continue_game()))
			if Net.found_hosts.is_empty():
				found.add_child(_label("Searching...", 14, DIM))
		refresh.call()
		Net.hosts_found_changed.connect(refresh, CONNECT_ONE_SHOT)
	v.add_child(_button("Back", func(): _close_panel(); if Game.state == "title": show_title()))
	_open_panel(r[0], Game.state != "title")


# --- settings -------------------------------------------------------------------------

func show_settings() -> void:
	_kind_next = "show_settings"
	var r := _centered_panel(Vector2(520, 0))
	var v: VBoxContainer = r[1]
	v.add_child(_label("Settings", 32, GOLD))
	var s: Dictionary = SaveData.state.settings
	var q := OptionButton.new()
	for n in ["Phone (fast)", "Laptop", "Desktop (best)"]:
		q.add_item(n)
	q.selected = Game.quality
	q.item_selected.connect(func(i): s.quality = i; toast("Graphics quality applies after returning to the title."))
	var qr := HBoxContainer.new()
	qr.add_child(_label("Graphics", 16, DIM))
	qr.add_child(q)
	v.add_child(qr)
	for key in [["music", "Music"], ["sfx", "Sound"], ["sensitivity", "Camera speed"]]:
		var row := HBoxContainer.new()
		var lab := _label(key[1], 16, DIM)
		lab.custom_minimum_size = Vector2(140, 0)
		row.add_child(lab)
		var sl := HSlider.new()
		sl.min_value = 0.0 if key[0] != "sensitivity" else 0.3
		sl.max_value = 1.0 if key[0] != "sensitivity" else 2.5
		sl.step = 0.05
		sl.value = float(s.get(key[0], 1.0))
		sl.custom_minimum_size = Vector2(260, 0)
		sl.value_changed.connect(func(x):
			s[key[0]] = x
			Audio.music_volume = s.music
			Audio.sfx_volume = s.sfx
			if Game.camera_rig:
				Game.camera_rig.sensitivity = 0.0032 * float(s.sensitivity))
		row.add_child(sl)
		v.add_child(row)
	v.add_child(_button("Done", func(): SaveData.save_game(); _close_panel(); if Game.state == "title": show_title()))
	_open_panel(r[0], Game.state != "title")


# --- small widgets ----------------------------------------------------------------------

## Heading strip with cardinal points and markers (discovered landmarks, next checkpoint).
class Compass:
	extends Control
	func _draw() -> void:
		var w := size.x
		draw_rect(Rect2(Vector2(0, 8), Vector2(w, 26)), Color(0, 0, 0, 0.35))
		var cam := get_viewport().get_camera_3d()
		if cam == null or Game.player == null:
			return
		var f := -cam.global_basis.z
		var yaw := atan2(f.x, -f.z)
		var font := get_theme_default_font()
		var mark := func(world_yaw: float, label: String, col: Color, size_px: int) -> void:
			var d := wrapf(world_yaw - yaw, -PI, PI)
			if absf(d) > 1.2:
				return
			var x := w * 0.5 + d / 1.2 * w * 0.5
			draw_string(font, Vector2(x - 8, 28), label, HORIZONTAL_ALIGNMENT_CENTER, -1, size_px, col)
		var names := ["N", "E", "S", "W"]
		for i in 4:
			mark.call(i * PI * 0.5, names[i], Color(1, 1, 1, 0.9), 16)
		var p := Game.player.global_position
		for poi in Worlds.pois(Worlds.current):
			if not (poi.type in ["stable", "ruin", "gate", "circle"]):
				continue
			if poi.type != "stable" and not Worlds.is_discovered(poi.id):
				continue
			var dx: float = poi.p.x - p.x
			var dz: float = poi.p.y - p.z
			mark.call(atan2(dx, -dz), "◆" if poi.type != "stable" else "⌂", Color(0.95, 0.8, 0.45), 14)
		if Races.state == "running":
			var me := Races._me()
			var pts := Races._expanded_points(Races.active)
			if int(me.cp) < pts.size():
				var t: Vector3 = pts[me.cp]
				mark.call(atan2(t.x - p.x, -(t.z - p.z)), "▼", Color(1, 0.85, 0.3), 20)
		elif not Races.challenge.is_empty() and Races.state == "idle":
			var t2: Vector3 = Races.challenge.points[0]
			mark.call(atan2(t2.x - p.x, -(t2.z - p.z)), "!", Color(1, 0.5, 0.3), 22)
		draw_line(Vector2(w * 0.5, 4), Vector2(w * 0.5, 12), Color(1, 0.85, 0.4), 2.0)


## 3D relief map: the realm as a table-top diorama on a wooden base, with
## parchment and inked contours on top, cut-away strata on the sides and 3D
## markers. Drag to turn, scroll/pinch to zoom, right-drag to pan.
class MapView:
	extends Control
	const EXTENT := 2300.0
	const SIZE := 10.0          # map units across the block
	const EXAG := 1.8           # vertical exaggeration
	const RELIEF := preload("res://shaders/map_relief.gdshader")
	const STRATA := preload("res://shaders/map_strata.gdshader")
	static var _cache := {}     # realm -> {top, walls, miny, maxy}

	var cam: Camera3D
	var vp: SubViewport
	var world_root: Node3D
	var player_pin: Node3D
	var pulse_ring: MeshInstance3D
	var crystals: Array[Node3D] = []
	var overlay: Control
	var _yaw := 0.6
	var _pitch := deg_to_rad(52.0)
	var _dist := 25.0
	var _target := Vector3.ZERO
	var _yaw_t := 0.6
	var _pitch_t := deg_to_rad(52.0)
	var _dist_t := 25.0
	var _target_t := Vector3.ZERO
	var _touched := false
	var _intro := 0.0
	var _drag := 0          # 0 none, 1 rotate, 2 pan
	var _touches := {}
	var _pinch := 0.0
	var _base_y := 0.0

	static func scale() -> float:
		return SIZE / (2.0 * EXTENT)

	static func to_map(x: float, z: float, h: float) -> Vector3:
		var s := scale()
		return Vector3(x * s, h * s * EXAG, z * s)

	func _ready() -> void:
		process_mode = Node.PROCESS_MODE_ALWAYS
		mouse_filter = Control.MOUSE_FILTER_STOP
		size_flags_horizontal = Control.SIZE_EXPAND_FILL
		size_flags_vertical = Control.SIZE_EXPAND_FILL
		var svc := SubViewportContainer.new()
		svc.stretch = true
		svc.set_anchors_preset(Control.PRESET_FULL_RECT)
		svc.mouse_filter = Control.MOUSE_FILTER_PASS
		add_child(svc)
		vp = SubViewport.new()
		vp.own_world_3d = true
		vp.transparent_bg = true
		vp.msaa_3d = Viewport.MSAA_4X
		vp.process_mode = Node.PROCESS_MODE_ALWAYS
		vp.render_target_update_mode = SubViewport.UPDATE_ALWAYS
		svc.add_child(vp)
		world_root = Node3D.new()
		vp.add_child(world_root)
		_build_scene()
		overlay = MapOverlay.new()
		overlay.map = self
		overlay.set_anchors_preset(Control.PRESET_FULL_RECT)
		overlay.mouse_filter = Control.MOUSE_FILTER_IGNORE
		add_child(overlay)
		gui_input.connect(_on_input)
		_recentre(false)
		_target = _target_t

	# --- building --------------------------------------------------------------------

	func _build_scene() -> void:
		var data := _relief(Worlds.current)
		var miny: float = data.miny
		var maxy: float = data.maxy
		_base_y = miny - 0.55
		var top := MeshInstance3D.new()
		top.mesh = data.top
		var tm := ShaderMaterial.new()
		tm.shader = RELIEF
		top.material_override = tm
		world_root.add_child(top)
		var walls := MeshInstance3D.new()
		walls.mesh = data.walls
		var wm := ShaderMaterial.new()
		wm.shader = STRATA
		walls.material_override = wm
		world_root.add_child(walls)
		# wooden plinth with a gilt edge
		var slab := MeshInstance3D.new()
		var bm := BoxMesh.new()
		bm.size = Vector3(SIZE + 0.9, 0.38, SIZE + 0.9)
		slab.mesh = bm
		var wood := StandardMaterial3D.new()
		wood.albedo_color = Color(0.13, 0.07, 0.035)
		wood.roughness = 0.4
		wood.clearcoat_enabled = true
		slab.material_override = wood
		slab.position = Vector3(0, _base_y - 0.19, 0)
		world_root.add_child(slab)
		var trim := MeshInstance3D.new()
		var tbm := BoxMesh.new()
		tbm.size = Vector3(SIZE + 0.96, 0.035, SIZE + 0.96)
		trim.mesh = tbm
		var gold := StandardMaterial3D.new()
		gold.albedo_color = Color(0.85, 0.62, 0.28)
		gold.metallic = 0.3
		gold.roughness = 0.45
		gold.albedo_color = Color(0.62, 0.45, 0.2)
		trim.material_override = gold
		trim.position = Vector3(0, _base_y - 0.035, 0)   # a thin gilt lip below the rim
		world_root.add_child(trim)
		# light, ambience, camera
		var sun := DirectionalLight3D.new()
		sun.rotation = Vector3(deg_to_rad(-38.0), deg_to_rad(-35.0), 0.0)
		sun.light_energy = 0.95
		sun.light_color = Color(1.0, 0.97, 0.92)
		sun.shadow_enabled = true
		sun.shadow_bias = 0.02
		sun.directional_shadow_max_distance = 70.0
		sun.directional_shadow_mode = DirectionalLight3D.SHADOW_ORTHOGONAL
		world_root.add_child(sun)
		var env := Environment.new()
		env.background_mode = Environment.BG_CLEAR_COLOR
		env.ambient_light_source = Environment.AMBIENT_SOURCE_COLOR
		env.ambient_light_color = Color(0.72, 0.7, 0.66)
		env.ambient_light_energy = 0.38
		env.tonemap_exposure = 0.92
		env.tonemap_mode = Environment.TONE_MAPPER_FILMIC
		var we := WorldEnvironment.new()
		we.environment = env
		world_root.add_child(we)
		cam = Camera3D.new()
		cam.fov = 36.0
		cam.near = 0.05
		cam.far = 200.0
		cam.current = true
		world_root.add_child(cam)
		_target_t = Vector3(0, (miny + maxy) * 0.35, 0)
		_add_markers()

	## Builds (once per realm) the parchment top surface and the strata walls.
	static func _relief(realm: String) -> Dictionary:
		if _cache.has(realm):
			return _cache[realm]
		var small := OS.has_feature("web") or Game.quality == 0
		var n := 160 if small else 256
		var d := Worlds.def()
		var meadow: Color = d.c_meadow
		var straw: Color = d.c_straw
		var rock: Color = d.c_rock
		var s := scale()
		var hs := PackedFloat32Array()
		hs.resize((n + 1) * (n + 1))
		var verts := PackedVector3Array()
		var cols := PackedColorArray()
		var uvs := PackedVector2Array()
		verts.resize((n + 1) * (n + 1))
		cols.resize(verts.size())
		uvs.resize(verts.size())
		var miny := INF
		var maxy := -INF
		for j in n + 1:
			for i in n + 1:
				var x := (float(i) / n * 2.0 - 1.0) * EXTENT
				var z := (float(j) / n * 2.0 - 1.0) * EXTENT
				var h := WorldGen.height(x, z)
				var wh := WorldGen.water_height(x, z)
				var wet := 0.0
				if wh != -INF:
					wet = 1.0
					h = maxf(h, wh)
				var k := j * (n + 1) + i
				hs[k] = h
				var y := h * s * EXAG
				miny = minf(miny, y)
				maxy = maxf(maxy, y)
				verts[k] = Vector3(x * s, y, z * s)
				var c: Color = meadow.lerp(straw, WorldGen.dryness(x, z) * 0.7)
				c = c.lerp(rock, clampf((h - 60.0) / 180.0, 0.0, 1.0))
				c = Color(sqrt(c.r), sqrt(c.g), sqrt(c.b))
				cols[k] = Color(c.r, c.g, c.b, wet)
		# contour heights come from a softened copy of the ground so the inked
		# lines flow like a surveyor's, instead of tracing every little bump
		var soft := _blur(hs, n + 1, 3)
		for k in soft.size():
			uvs[k] = Vector2(soft[k], 0.0)
		var nrm := PackedVector3Array()
		nrm.resize(verts.size())
		var cell := 2.0 * EXTENT / n * s
		for j in n + 1:
			for i in n + 1:
				var l := hs[j * (n + 1) + maxi(i - 1, 0)]
				var r := hs[j * (n + 1) + mini(i + 1, n)]
				var u := hs[maxi(j - 1, 0) * (n + 1) + i]
				var dn := hs[mini(j + 1, n) * (n + 1) + i]
				nrm[j * (n + 1) + i] = Vector3((l - r) * s * EXAG, 2.0 * cell, (u - dn) * s * EXAG).normalized()
		var idx := PackedInt32Array()
		idx.resize(n * n * 6)
		var t := 0
		for j in n:
			for i in n:
				var a := j * (n + 1) + i
				var b := a + 1
				var c2 := a + n + 1
				var e := c2 + 1
				idx[t] = a; idx[t + 1] = b; idx[t + 2] = c2
				idx[t + 3] = b; idx[t + 4] = e; idx[t + 5] = c2
				t += 6
		var arr := []
		arr.resize(Mesh.ARRAY_MAX)
		arr[Mesh.ARRAY_VERTEX] = verts
		arr[Mesh.ARRAY_NORMAL] = nrm
		arr[Mesh.ARRAY_COLOR] = cols
		arr[Mesh.ARRAY_TEX_UV] = uvs
		arr[Mesh.ARRAY_INDEX] = idx
		var top := ArrayMesh.new()
		top.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, arr)
		# cut-away walls down to the plinth
		var bottom := miny - 0.55
		var st := SurfaceTool.new()
		st.begin(Mesh.PRIMITIVE_TRIANGLES)
		var edges := [[0, 1, 0, 0, Vector3(0, 0, -1)], [0, 1, n, 0, Vector3(0, 0, 1)], [0, 0, 0, 1, Vector3(-1, 0, 0)], [n, 0, 0, 1, Vector3(1, 0, 0)]]
		for ed in edges:
			var outward: Vector3 = ed[4]
			for k2 in n:
				var p0 := _edge_vert(verts, n, ed, k2)
				var p1 := _edge_vert(verts, n, ed, k2 + 1)
				var q0 := Vector3(p0.x, bottom, p0.z)
				var q1 := Vector3(p1.x, bottom, p1.z)
				st.set_normal(outward)
				for v in [[p0, 0.0], [p1, 0.0], [q1, p1.y - bottom], [p0, 0.0], [q1, p1.y - bottom], [q0, p0.y - bottom]]:
					var vv: Vector3 = v[0]
					var depth: float = v[1]
					if depth == 0.0:
						depth = 0.0
					st.set_uv(Vector2(0.0, (p0.y if vv.x == p0.x and vv.z == p0.z else p1.y) - vv.y))
					st.add_vertex(vv)
		var walls := st.commit()
		var out := {"top": top, "walls": walls, "miny": miny, "maxy": maxy}
		_cache[realm] = out
		return out

	static func _blur(src: PackedFloat32Array, w: int, r: int) -> PackedFloat32Array:
		var a := src.duplicate()
		var b := src.duplicate()
		for pass_i in 2:
			for j in w:
				for i in w:
					var acc := 0.0
					var cnt := 0
					for o in range(-r, r + 1):
						var ii := i + o if pass_i == 0 else i
						var jj := j if pass_i == 0 else j + o
						if ii >= 0 and ii < w and jj >= 0 and jj < w:
							acc += a[jj * w + ii]
							cnt += 1
					b[j * w + i] = acc / cnt
			a = b.duplicate()
		return a

	static func _edge_vert(verts: PackedVector3Array, n: int, ed: Array, k: int) -> Vector3:
		var i: int = ed[0] + ed[1] * k
		var j: int = ed[2] + ed[3] * k
		return verts[j * (n + 1) + i]

	# --- markers ---------------------------------------------------------------------

	func _ground(x: float, z: float) -> Vector3:
		var h := WorldGen.height(x, z)
		var wh := WorldGen.water_height(x, z)
		if wh != -INF:
			h = maxf(h, wh)
		return to_map(x, z, h)

	func _mat(col: Color, emit := 0.0, unshaded := false) -> StandardMaterial3D:
		var m := StandardMaterial3D.new()
		m.albedo_color = col
		m.roughness = 0.6
		if emit > 0.0:
			m.emission_enabled = true
			m.emission = col
			m.emission_energy_multiplier = emit
		if unshaded:
			m.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
		return m

	func _label(text: String, pos: Vector3, size := 34, col := Color(0.2, 0.11, 0.05)) -> void:
		var l := Label3D.new()
		l.text = text
		l.font = UIKit.display
		l.font_size = size
		l.pixel_size = 0.00048
		l.fixed_size = true
		l.billboard = BaseMaterial3D.BILLBOARD_ENABLED
		l.no_depth_test = true
		l.modulate = col
		l.outline_modulate = Color(0.96, 0.9, 0.74, 0.95)
		l.outline_size = 10
		l.render_priority = 10
		l.outline_render_priority = 9
		l.position = pos
		world_root.add_child(l)

	func _add_markers() -> void:
		var ink := Color(0.38, 0.1, 0.06)
		# the town in the middle: a little block for every house, and its name
		var plan: TownPlan = WorldGen.town
		if plan:
			var mm := MultiMesh.new()
			mm.transform_format = MultiMesh.TRANSFORM_3D
			var bm := BoxMesh.new()
			bm.size = Vector3.ONE
			mm.mesh = bm
			mm.instance_count = plan.lots.size()
			var sc := scale()
			for i in plan.lots.size():
				var lot: Dictionary = plan.lots[i]
				var lc: Vector2 = lot.c
				var g0 := _ground(lc.x, lc.y)
				var hh := maxf(9.0 * sc * EXAG, 0.04)
				mm.set_instance_transform(i, Transform3D(Basis(Vector3.UP, float(lot.yaw)).scaled(Vector3(float(lot.w) * sc, hh, float(lot.d) * sc)), g0 + Vector3(0, hh * 0.5, 0)))
			var mmi := MultiMeshInstance3D.new()
			mmi.multimesh = mm
			mmi.material_override = _mat(Color(0.72, 0.36, 0.24))
			world_root.add_child(mmi)
			_label(WorldDefs.get_def(Worlds.current).name, _ground(0, 0) + Vector3(0, 0.75, 0), 56, ink)
		for poi in Worlds.pois(Worlds.current):
			var known: bool = poi.type == "stable" or Worlds.is_discovered(poi.id)
			if not known or poi.type in ["lore", "shard", "herd", "npc"]:
				continue
			var pp: Vector2 = poi.p
			var g := _ground(pp.x, pp.y)
			var n3 := Node3D.new()
			n3.position = g
			world_root.add_child(n3)
			match str(poi.type):
				"stable":
					var body := MeshInstance3D.new()
					var bx := BoxMesh.new()
					bx.size = Vector3(0.16, 0.1, 0.12)
					body.mesh = bx
					body.material_override = _mat(Color(0.55, 0.3, 0.16))
					body.position.y = 0.05
					n3.add_child(body)
					var roof := MeshInstance3D.new()
					var pr := PrismMesh.new()
					pr.size = Vector3(0.2, 0.08, 0.14)
					roof.mesh = pr
					roof.material_override = _mat(Color(0.45, 0.12, 0.07))
					roof.position.y = 0.14
					n3.add_child(roof)
				"gate":
					var cr := Node3D.new()
					cr.position.y = 0.3
					n3.add_child(cr)
					for sgn in [1.0, -1.0]:
						var cone := MeshInstance3D.new()
						var cm := CylinderMesh.new()
						cm.top_radius = 0.0 if sgn > 0.0 else 0.09
						cm.bottom_radius = 0.09 if sgn > 0.0 else 0.0
						cm.height = 0.18
						cm.radial_segments = 6
						cone.mesh = cm
						cone.position.y = 0.09 * sgn
						cone.material_override = _mat(Color(0.45, 0.8, 1.0), 2.5)
						cr.add_child(cone)
					var ol := OmniLight3D.new()
					ol.light_color = Color(0.5, 0.8, 1.0)
					ol.omni_range = 1.2
					ol.light_energy = 1.5
					cr.add_child(ol)
					crystals.append(cr)
				_:
					# ruins / stone circles: a little standing stone
					var stone := MeshInstance3D.new()
					var sb := BoxMesh.new()
					sb.size = Vector3(0.05, 0.16, 0.05)
					stone.mesh = sb
					stone.material_override = _mat(Color(0.42, 0.38, 0.33))
					stone.position.y = 0.08
					n3.add_child(stone)
					var cap := MeshInstance3D.new()
					var cb := BoxMesh.new()
					cb.size = Vector3(0.14, 0.035, 0.05)
					cap.mesh = cb
					cap.material_override = _mat(Color(0.42, 0.38, 0.33))
					cap.position.y = 0.17
					n3.add_child(cap)
			_label(str(poi.name), g + Vector3(0, 0.42, 0), 40, ink if poi.type != "gate" else Color(0.1, 0.22, 0.42))
		for race in Races.races_for(Worlds.current):
			var s0: Vector3 = race.points[0]
			var g2 := _ground(s0.x, s0.z)
			var pole := MeshInstance3D.new()
			var cy := CylinderMesh.new()
			cy.top_radius = 0.008
			cy.bottom_radius = 0.008
			cy.height = 0.32
			pole.mesh = cy
			pole.material_override = _mat(Color(0.3, 0.2, 0.12))
			pole.position = g2 + Vector3(0, 0.16, 0)
			world_root.add_child(pole)
			var flag := MeshInstance3D.new()
			var fm := PrismMesh.new()
			fm.size = Vector3(0.1, 0.13, 0.01)
			flag.mesh = fm
			flag.material_override = _mat(Color(0.75, 0.1, 0.06), 0.4)
			flag.rotation.z = -PI * 0.5
			flag.position = g2 + Vector3(0.055, 0.27, 0)
			world_root.add_child(flag)
		# the player: a red pin with a pulsing ring
		player_pin = Node3D.new()
		world_root.add_child(player_pin)
		var arrow := MeshInstance3D.new()
		var am := PrismMesh.new()
		am.size = Vector3(0.18, 0.28, 0.06)
		arrow.mesh = am
		arrow.material_override = _mat(Color(0.8, 0.1, 0.06), 0.8)
		arrow.rotation.x = -PI * 0.5     # tip points along -Z (forward)
		arrow.position.y = 0.0
		player_pin.add_child(arrow)
		var stem := MeshInstance3D.new()
		var sm := CylinderMesh.new()
		sm.top_radius = 0.012
		sm.bottom_radius = 0.004
		sm.height = 0.3
		stem.mesh = sm
		stem.material_override = _mat(Color(0.5, 0.08, 0.05))
		stem.position.y = -0.17
		player_pin.add_child(stem)
		pulse_ring = MeshInstance3D.new()
		var tor := TorusMesh.new()
		tor.inner_radius = 0.14
		tor.outer_radius = 0.17
		pulse_ring.mesh = tor
		var rm := _mat(Color(0.85, 0.12, 0.06, 0.8), 1.0, true)
		rm.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
		pulse_ring.material_override = rm
		world_root.add_child(pulse_ring)

	# --- camera & input --------------------------------------------------------------

	func _player_map() -> Vector3:
		if Game.player == null:
			return Vector3.ZERO
		var p := Game.player.global_position
		return _ground(p.x, p.z)

	func _recentre(on_player := true) -> void:
		if on_player and Game.player:
			var pm := _player_map()
			_target_t = Vector3(pm.x, pm.y, pm.z)
			_dist_t = 12.0
		else:
			_dist_t = 25.0
		_touched = true if on_player else _touched

	func _on_input(e: InputEvent) -> void:
		if e is InputEventMouseButton:
			var mb := e as InputEventMouseButton
			if mb.pressed and mb.button_index == MOUSE_BUTTON_WHEEL_UP:
				_dist_t = clampf(_dist_t * 0.88, 5.0, 34.0)
				_touched = true
			elif mb.pressed and mb.button_index == MOUSE_BUTTON_WHEEL_DOWN:
				_dist_t = clampf(_dist_t * 1.13, 5.0, 34.0)
				_touched = true
			elif mb.button_index == MOUSE_BUTTON_LEFT:
				if mb.double_click:
					_recentre(true)
				_drag = 1 if mb.pressed else 0
			elif mb.button_index == MOUSE_BUTTON_RIGHT or mb.button_index == MOUSE_BUTTON_MIDDLE:
				_drag = 2 if mb.pressed else 0
			accept_event()
		elif e is InputEventMouseMotion and _drag > 0 and _touches.is_empty():
			var mm := e as InputEventMouseMotion
			_touched = true
			if _drag == 1:
				_yaw_t -= mm.relative.x * 0.008
				_pitch_t = clampf(_pitch_t + mm.relative.y * 0.006, deg_to_rad(25.0), deg_to_rad(80.0))
			else:
				_pan(Vector2(-mm.relative.x, -mm.relative.y) * _dist * 0.0016)
			accept_event()
		elif e is InputEventScreenTouch:
			var tt := e as InputEventScreenTouch
			if tt.pressed:
				_touches[tt.index] = tt.position
				if tt.double_tap:
					_recentre(true)
			else:
				_touches.erase(tt.index)
			_pinch = 0.0
			accept_event()
		elif e is InputEventScreenDrag:
			var sd := e as InputEventScreenDrag
			_touched = true
			_touches[sd.index] = sd.position
			if _touches.size() >= 2:
				var ks := _touches.keys()
				var dd: float = (_touches[ks[0]] as Vector2).distance_to(_touches[ks[1]] as Vector2)
				if _pinch > 0.0:
					_dist_t = clampf(_dist_t * _pinch / maxf(dd, 1.0), 5.0, 34.0)
				_pinch = dd
			else:
				_yaw_t -= sd.relative.x * 0.008
				_pitch_t = clampf(_pitch_t + sd.relative.y * 0.006, deg_to_rad(25.0), deg_to_rad(80.0))
			accept_event()

	func _pan(d: Vector2) -> void:
		var right := Vector3(cos(_yaw), 0, -sin(_yaw))
		var fwd := Vector3(-sin(_yaw), 0, -cos(_yaw))
		_target_t += right * d.x - fwd * d.y
		_target_t.x = clampf(_target_t.x, -SIZE * 0.5, SIZE * 0.5)
		_target_t.z = clampf(_target_t.z, -SIZE * 0.5, SIZE * 0.5)

	func _process(delta: float) -> void:
		if cam == null:
			return
		# gamepad: right stick turns/tilts, left stick pans, triggers zoom, Y recentres
		var look := Input.get_vector("look_left", "look_right", "look_up", "look_down")
		var mv := Input.get_vector("move_left", "move_right", "move_forward", "move_back")
		var zin := 0.0
		for dev in Input.get_connected_joypads():
			zin += Input.get_joy_axis(dev, JOY_AXIS_TRIGGER_RIGHT) - Input.get_joy_axis(dev, JOY_AXIS_TRIGGER_LEFT)
			if Input.is_joy_button_pressed(dev, JOY_BUTTON_Y):
				_recentre(true)
		if look.length() > 0.15 or mv.length() > 0.15 or absf(zin) > 0.1:
			_touched = true
			_yaw_t -= look.x * delta * 2.0
			_pitch_t = clampf(_pitch_t + look.y * delta * 1.5, deg_to_rad(25.0), deg_to_rad(80.0))
			if mv.length() > 0.15:
				_pan(mv * delta * _dist * 0.5)
			_dist_t = clampf(_dist_t * (1.0 - zin * delta * 1.2), 5.0, 34.0)
		if not _touched:
			_yaw_t += delta * 0.06
		var k := 1.0 - exp(-delta * 7.0)
		_yaw = lerp_angle(_yaw, _yaw_t, k)
		_pitch = lerpf(_pitch, _pitch_t, k)
		_dist = lerpf(_dist, _dist_t, k)
		_target = _target.lerp(_target_t, k)
		# opening swoop from high above
		_intro = minf(_intro + delta / 1.2, 1.0)
		var ei := ease(_intro, 0.35)
		var pitch := lerpf(deg_to_rad(86.0), _pitch, ei)
		var dist := lerpf(_dist * 2.1, _dist, ei)
		var yaw := _yaw + (1.0 - ei) * 0.9
		var dir := Vector3(sin(yaw) * cos(pitch), sin(pitch), cos(yaw) * cos(pitch))
		cam.position = _target + dir * dist
		cam.look_at(_target, Vector3.UP)
		# markers
		var t := Time.get_ticks_msec() / 1000.0
		if Game.player and player_pin:
			var pm := _player_map()
			player_pin.position = pm + Vector3(0, 0.36 + sin(t * 3.0) * 0.04, 0)
			var f := Game.player.forward()
			player_pin.rotation.y = atan2(-f.x, -f.z)
			var ph := fmod(t * 0.8, 1.0)
			pulse_ring.position = pm + Vector3(0, 0.02, 0)
			pulse_ring.scale = Vector3.ONE * (0.6 + ph * 1.8)
			(pulse_ring.material_override as StandardMaterial3D).albedo_color.a = (1.0 - ph) * 0.85
			for c in world_root.get_children():
				if c.has_meta("follow"):
					(c as Node3D).position = pm + Vector3(0, 0.72, 0)
		for cr in crystals:
			cr.rotation.y = t * 0.9
			cr.position.y = 0.3 + sin(t * 2.0) * 0.04
		overlay.queue_redraw()


## 2D layer over the 3D map: a compass rose that turns with the view, and the hint.
class MapOverlay:
	extends Control
	var map: MapView

	func _draw() -> void:
		if map == null or map.cam == null:
			return
		var rc := Vector2(size.x - 64, size.y - 72)
		# north on screen = projection of a point north of the view target
		var a0 := map.cam.unproject_position(map._target)
		var a1 := map.cam.unproject_position(map._target + Vector3(0, 0, -1))
		var ang := (a1 - a0).angle() + PI * 0.5
		draw_circle(rc, 40.0, Color(0.88, 0.8, 0.62, 0.85))
		draw_arc(rc, 40.0, 0, TAU, 48, Color(0.3, 0.18, 0.08, 0.9), 2.0, true)
		draw_arc(rc, 33.0, 0, TAU, 48, Color(0.3, 0.18, 0.08, 0.5), 1.0, true)
		for i in 8:
			var a := ang + i * PI / 4.0 - PI * 0.5
			var ln := 32.0 if i % 2 == 0 else 20.0
			var tip := rc + Vector2(cos(a), sin(a)) * ln
			var s1 := rc + Vector2(cos(a + 0.5), sin(a + 0.5)) * 6.0
			var s2 := rc + Vector2(cos(a - 0.5), sin(a - 0.5)) * 6.0
			var dark := Color(0.5, 0.1, 0.06) if i == 0 else Color(0.28, 0.17, 0.08)
			draw_colored_polygon(PackedVector2Array([rc, s1, tip]), dark)
			draw_colored_polygon(PackedVector2Array([rc, tip, s2]), Color(0.62, 0.44, 0.22))
		var np := rc + Vector2(cos(ang - PI * 0.5), sin(ang - PI * 0.5)) * 52.0
		draw_string(UIKit.display, np + Vector2(-10, 7), "N", HORIZONTAL_ALIGNMENT_CENTER, 20, 18, Color(0.5, 0.1, 0.06))
		# control hint
		var hint := "Drag to turn  ·  Scroll to zoom  ·  Right-drag to pan  ·  Double-click: find me"
		if Game.pad:
			hint = "Right stick: turn  ·  Left stick: pan  ·  Triggers: zoom  ·  Y: find me"
		elif Game.touch:
			hint = "Drag to turn  ·  Pinch to zoom  ·  Double-tap: find me"
		var f: Font = UIKit.display
		var w := f.get_string_size(hint, HORIZONTAL_ALIGNMENT_LEFT, -1, 13).x + 28.0
		var r := Rect2(Vector2((size.x - w) * 0.5, 8), Vector2(w, 26))
		draw_rect(r, Color(0.08, 0.05, 0.03, 0.7))
		draw_rect(r, Color(0.85, 0.65, 0.35, 0.6), false, 1.0)
		draw_string(f, Vector2(r.position.x, r.position.y + 18), hint, HORIZONTAL_ALIGNMENT_CENTER, w, 13, Color(0.96, 0.9, 0.76))


## On-screen controls for phones and tablets.
class TouchControls:
	extends Control
	var _stick_id := -1
	var _stick_origin := Vector2.ZERO
	var _stick := Vector2.ZERO
	var _look_id := -1
	var _look_last := Vector2.ZERO
	var _buttons := {}

	func _ready() -> void:
		set_anchors_preset(Control.PRESET_FULL_RECT)
		mouse_filter = Control.MOUSE_FILTER_IGNORE
		var defs := [["Gallop", "spur", Vector2(-150, -230)], ["Jump", "jump", Vector2(-260, -130)],
			["Rear", "rear", Vector2(-150, -110)], ["Act", "interact", Vector2(-280, -250)], ["Menu", "pause", Vector2(-110, 30)]]
		for d in defs:
			var b := UIKit.MedallionButton.new()
			b.text = d[0]
			b.glyph = {"spur": "shoe", "jump": "jump", "rear": "rear", "interact": "act", "pause": "menu"}[d[1]]
			b.custom_minimum_size = Vector2(96, 96) if d[0] != "Menu" else Vector2(76, 76)
			b.set_anchors_preset(Control.PRESET_BOTTOM_RIGHT if d[0] != "Menu" else Control.PRESET_TOP_RIGHT)
			b.position = Vector2(d[2].x, d[2].y)
			b.button_down.connect(func(): _press(d[1], true))
			b.button_up.connect(func(): _press(d[1], false))
			add_child(b)
			_buttons[d[1]] = b
		await get_tree().process_frame
		for d in defs:
			var b: Button = _buttons[d[1]]
			var anchor := Vector2(size.x, size.y) if d[0] != "Menu" else Vector2(size.x, 0)
			b.position = anchor + d[2]

	func _press(action: String, down: bool) -> void:
		if action == "spur":
			var pb = (Game.main.player_brain if Game.main else null)
			if pb:
				pb.touch_gallop = down
		if down:
			Input.action_press(action)
		else:
			Input.action_release(action)

	func _input(e: InputEvent) -> void:
		var vw := get_viewport().get_visible_rect().size.x
		if OS.get_environment("TOUCH_DEBUG") != "" and (e is InputEventScreenTouch or e is InputEventScreenDrag):
			print("TC ", e.get_class(), " idx=", e.index, " pos=", e.position, " vw=", vw, " stick_id=", _stick_id, " look_id=", _look_id)
		if e is InputEventScreenTouch:
			if e.pressed:
				if e.position.x < vw * 0.4 and _stick_id < 0:
					_stick_id = e.index
					_stick_origin = e.position
				elif e.position.x >= vw * 0.4 and _look_id < 0:
					_look_id = e.index
					_look_last = e.position
			else:
				if e.index == _stick_id:
					_stick_id = -1
					_stick = Vector2.ZERO
				if e.index == _look_id:
					_look_id = -1
		elif e is InputEventScreenDrag:
			if e.index == _stick_id:
				_stick = ((e.position - _stick_origin) / 90.0).limit_length(1.0)
			elif e.index == _look_id:
				if Game.camera_rig:
					Game.camera_rig.yaw -= (e.position.x - _look_last.x) * 0.006
					Game.camera_rig.pitch = clampf(Game.camera_rig.pitch - (e.position.y - _look_last.y) * 0.004, -1.1, 0.5)
				_look_last = e.position
		if Game.main and Game.main.player_brain:
			Game.main.player_brain.touch_stick = _stick
		queue_redraw()

	func _draw() -> void:
		# brass joystick: tooled ring, gilt knob with a horseshoe
		var active := _stick_id >= 0
		var c := _stick_origin if active else Vector2(170, size.y - 170)
		var knob := c + _stick * 90.0
		draw_circle(c, 92.0, Color(0.08, 0.05, 0.03, 0.35 if active else 0.25))
		draw_arc(c, 92.0, 0, TAU, 64, Color(UIKit.GOLD.r, UIKit.GOLD.g, UIKit.GOLD.b, 0.7), 2.0, true)
		draw_arc(c, 84.0, 0, TAU, 64, Color(UIKit.GOLD.r, UIKit.GOLD.g, UIKit.GOLD.b, 0.25), 1.0, true)
		for i in 4:
			var a := i * PI * 0.5 - PI * 0.5
			var tp := c + Vector2(cos(a), sin(a)) * 74.0
			draw_colored_polygon(PackedVector2Array([tp + Vector2(cos(a), sin(a)) * 7.0, tp + Vector2(cos(a + 1.6), sin(a + 1.6)) * 5.0, tp + Vector2(cos(a - 1.6), sin(a - 1.6)) * 5.0]), Color(UIKit.GOLD.r, UIKit.GOLD.g, UIKit.GOLD.b, 0.6))
		if active:
			draw_line(c, knob, Color(UIKit.GOLD.r, UIKit.GOLD.g, UIKit.GOLD.b, 0.35), 6.0, true)
		draw_circle(knob, 38.0, Color(0, 0, 0, 0.3))
		draw_circle(knob, 34.0, Color(0.32, 0.21, 0.09, 0.92) if active else Color(0.16, 0.1, 0.05, 0.75))
		draw_arc(knob, 34.0, 0, TAU, 48, UIKit.GOLD, 2.5, true)
		UIKit.draw_horseshoe(self, knob + Vector2(0, 1), 13.0, UIKit.GOLD_HI, 5.0)
		if not active:
			draw_string(UIKit.display, c + Vector2(-90, 122), "DRAG TO RIDE", HORIZONTAL_ALIGNMENT_CENTER, 180, 15, Color(1, 0.95, 0.85, 0.75))


## Title crest: a gilt horseshoe round a four-point star, slow light rays behind.
class TitleCrest:
	extends Control
	func _ready() -> void:
		mouse_filter = Control.MOUSE_FILTER_IGNORE
	func _process(_d: float) -> void:
		queue_redraw()
	func _draw() -> void:
		var t := Time.get_ticks_msec() / 1000.0
		var c := size * 0.5
		for i in 12:
			var a := t * 0.15 + i * TAU / 12.0
			var pts := PackedVector2Array([c, c + Vector2(cos(a - 0.08), sin(a - 0.08)) * 70.0, c + Vector2(cos(a + 0.08), sin(a + 0.08)) * 70.0])
			draw_colored_polygon(pts, Color(1, 0.85, 0.5, 0.05 + 0.03 * sin(t + i)))
		draw_circle(c, 44.0, Color(0.08, 0.05, 0.03, 0.85))
		draw_arc(c, 44.0, 0, TAU, 64, UIKit.GOLD, 2.0, true)
		draw_arc(c, 39.0, 0, TAU, 64, Color(UIKit.GOLD.r, UIKit.GOLD.g, UIKit.GOLD.b, 0.4), 1.0, true)
		UIKit.draw_horseshoe(self, c + Vector2(0, 2), 24.0, UIKit.GOLD, 8.0)
		var pulse := 0.85 + 0.15 * sin(t * 2.0)
		UIKit.draw_star(self, c + Vector2(0, -2), 13.0 * pulse, UIKit.GOLD_HI, t * 0.3)
		UIKit.draw_star(self, c + Vector2(0, -2), 5.0, Color(1, 1, 1, 0.9), -t * 0.5)


## Wax seal on a toast, its emblem chosen by the kind of news.
class ToastSeal:
	extends Control
	var kind := "info"
	func _draw() -> void:
		var c := size * 0.5
		var col: Color = {"reward": Color(0.62, 0.12, 0.1), "mystery": Color(0.25, 0.2, 0.55), "event": Color(0.55, 0.32, 0.08), "help": Color(0.2, 0.35, 0.25)}.get(kind, Color(0.45, 0.12, 0.1))
		for i in 10:
			var a := i * TAU / 10.0
			draw_circle(c + Vector2(cos(a), sin(a)) * 13.0, 6.0, col.darkened(0.15))
		draw_circle(c, 15.0, col)
		draw_arc(c, 11.0, 0, TAU, 32, col.lightened(0.25), 1.5, true)
		var ic := Color(1, 0.85, 0.6, 0.9)
		match kind:
			"reward":
				UIKit.draw_star(self, c, 8.0, ic, PI * 0.25)
			"mystery":
				UIKit.draw_star(self, c, 9.0, Color(0.8, 0.9, 1.0), 0.0)
			"help":
				draw_string(UIKit.display, c + Vector2(-10, 6), "?", HORIZONTAL_ALIGNMENT_CENTER, 20, 16, ic)
			_:
				UIKit.draw_horseshoe(self, c + Vector2(0, 1), 6.0, ic, 2.5)


## Title parallax: the logo and menu drift against the cursor, motes the other way.
class TitleParallax:
	extends Node
	var target: Control
	var motes: Control
	var _base := Vector2.INF
	var _off := Vector2.ZERO
	var _wait := 0.0
	func _process(delta: float) -> void:
		if not is_instance_valid(target):
			return
		if _base == Vector2.INF:
			_wait += delta
			if _wait > 1.2:   # after the entrance slide has settled
				_base = target.position
			return
		var vp := target.get_viewport()
		var m := (vp.get_mouse_position() / vp.get_visible_rect().size - Vector2(0.5, 0.5)) * 2.0
		if Game.touch or Game.pad:
			m = Vector2(sin(Time.get_ticks_msec() / 4000.0), cos(Time.get_ticks_msec() / 5300.0)) * 0.3
		_off = _off.lerp(m, 1.0 - exp(-delta * 3.0))
		target.position = _base - _off * Vector2(14, 8)
		if is_instance_valid(motes):
			motes.position = _off * Vector2(26, 14)
