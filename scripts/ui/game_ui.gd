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
var prompt: Label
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
var _stable_sel := ""


func _ready() -> void:
	layer = 10
	theme_res = _make_theme()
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
	toasts.offset_left = -460
	toasts.offset_top = 20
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
	var l := Label.new()
	l.text = text
	l.add_theme_font_size_override("font_size", size)
	l.add_theme_color_override("font_color", col)
	l.add_theme_color_override("font_shadow_color", Color(0, 0, 0, 0.55))
	l.add_theme_constant_override("shadow_offset_y", 2)
	return l


func _button(text: String, cb: Callable, disabled := false) -> Button:
	var b := Button.new()
	b.text = text
	b.disabled = disabled
	b.pressed.connect(func(): Audio.play("ui_click", -6.0); cb.call())
	return b


# --- HUD -----------------------------------------------------------------------------

func _build_hud() -> void:
	hud = Control.new()
	hud.set_anchors_preset(Control.PRESET_FULL_RECT)
	hud.mouse_filter = Control.MOUSE_FILTER_IGNORE
	hud.visible = false
	root.add_child(hud)
	# rider card bottom-left
	var card := PanelContainer.new()
	card.set_anchors_and_offsets_preset(Control.PRESET_BOTTOM_LEFT)
	card.offset_left = 24
	card.offset_bottom = -24
	card.offset_top = -150
	card.offset_right = 330
	card.grow_vertical = Control.GROW_DIRECTION_BEGIN
	hud.add_child(card)
	var v := VBoxContainer.new()
	v.add_theme_constant_override("separation", 6)
	card.add_child(v)
	horse_label = _label("Bramble", 22, GOLD)
	v.add_child(horse_label)
	gait_label = _label("Standing", 16, DIM)
	v.add_child(gait_label)
	stamina_bar = ProgressBar.new()
	stamina_bar.custom_minimum_size = Vector2(270, 12)
	stamina_bar.show_percentage = false
	v.add_child(stamina_bar)
	bond_bar = ProgressBar.new()
	bond_bar.custom_minimum_size = Vector2(270, 6)
	bond_bar.show_percentage = false
	var bf := StyleBoxFlat.new()
	bf.bg_color = Color(0.85, 0.45, 0.5)
	bf.set_corner_radius_all(3)
	bond_bar.add_theme_stylebox_override("fill", bf)
	v.add_child(bond_bar)
	# realm + clock top-left
	realm_label = _label("", 16, DIM)
	realm_label.position = Vector2(28, 22)
	hud.add_child(realm_label)
	# compass top-centre
	compass = Compass.new()
	compass.set_anchors_and_offsets_preset(Control.PRESET_CENTER_TOP)
	compass.offset_left = -260
	compass.offset_right = 260
	compass.offset_top = 16
	compass.offset_bottom = 56
	hud.add_child(compass)
	# interaction prompt
	prompt = _label("", 20, INK)
	prompt.set_anchors_and_offsets_preset(Control.PRESET_CENTER_BOTTOM)
	prompt.offset_top = -170
	prompt.offset_bottom = -140
	prompt.offset_left = -300
	prompt.offset_right = 300
	prompt.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	hud.add_child(prompt)
	# race panel
	race_box = VBoxContainer.new()
	race_box.set_anchors_and_offsets_preset(Control.PRESET_TOP_RIGHT)
	race_box.offset_left = -260
	race_box.offset_top = 90
	race_box.offset_right = -28
	race_box.visible = false
	hud.add_child(race_box)
	race_pos = _label("1st", 54, GOLD)
	race_pos.horizontal_alignment = HORIZONTAL_ALIGNMENT_RIGHT
	race_box.add_child(race_pos)
	race_cp = _label("", 18, INK)
	race_cp.horizontal_alignment = HORIZONTAL_ALIGNMENT_RIGHT
	race_box.add_child(race_cp)
	race_time = _label("", 22, INK)
	race_time.horizontal_alignment = HORIZONTAL_ALIGNMENT_RIGHT
	race_box.add_child(race_time)
	countdown_label = _label("", 120, GOLD)
	countdown_label.set_anchors_and_offsets_preset(Control.PRESET_CENTER)
	countdown_label.offset_left = -200
	countdown_label.offset_right = 200
	countdown_label.offset_top = -120
	countdown_label.offset_bottom = 40
	countdown_label.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	hud.add_child(countdown_label)


func show_hud() -> void:
	_close_panel()
	hud.visible = true


func set_prompt(text: String) -> void:
	if prompt == null:
		return
	var key := "RB" if Game.pad else ("E" if not Game.touch else "Act")
	prompt.text = "" if text == "" else "[%s]  %s" % [key, text]


func update_hud(delta: float) -> void:
	var h := Game.player
	if h == null or not hud.visible:
		return
	horse_label.text = h.data.get("name", "")
	var extra := ""
	if h.burst_t > 0.0:
		extra = "  ·  BURST"
	elif h.slipstream > 0.3:
		extra = "  ·  slipstream"
	gait_label.text = "%s  ·  %d km/h%s" % [h.gait_name(), int(absf(h.speed) * 3.6), extra]
	stamina_bar.max_value = h.stats.get("stamina", 100.0)
	stamina_bar.value = h.stamina
	stamina_bar.modulate = Color(1, 0.45, 0.35) if h.stamina_locked else Color.WHITE
	bond_bar.value = float(Horses.active().get("affinity", 0.0))
	realm_label.text = "%s   %s" % [Worlds.def().name, Game.main.atmosphere.hour_text()]
	# fade while simply riding; show when anything changes
	var busy: bool = Game.state != "explore" or prompt.text != "" or h.stamina < h.stats.get("stamina", 100.0) * 0.95 or absf(h.speed) < 0.3
	_idle = 0.0 if busy else _idle + delta
	var target_a := 1.0 if _idle < 4.0 else 0.18
	_hud_alpha = lerpf(_hud_alpha, target_a, 1.0 - exp(-delta * 3.0))
	for c in [horse_label.get_parent().get_parent(), realm_label]:
		c.modulate.a = _hud_alpha
	compass.modulate.a = maxf(_hud_alpha, 0.45)
	if Races.state == "running" or Races.state == "countdown":
		race_box.visible = true
		var place := Races.place_of_player()
		race_pos.text = "%s / %d" % [_ordinal(place), Races.racers.size()]
		var me := Races._me()
		var total := Races.checkpoint_count()
		race_cp.text = "Checkpoint %d / %d" % [mini(int(me.cp), total - 1), total - 1]
		race_time.text = _fmt_time(Races.time)
	else:
		race_box.visible = false
	if touch:
		touch.visible = hud.visible and _open == null
	compass.queue_redraw()


func _ordinal(n: int) -> String:
	if n == 1: return "1st"
	if n == 2: return "2nd"
	if n == 3: return "3rd"
	return "%dth" % n


func _fmt_time(t: float) -> String:
	return "%d:%05.2f" % [int(t / 60.0), fmod(t, 60.0)]


func _on_countdown(n: int) -> void:
	countdown_label.text = str(n) if n > 0 else "GO!"
	Audio.play("countdown_beep" if n > 0 else "countdown_go")
	countdown_label.modulate.a = 1.0
	var tw := create_tween()
	tw.tween_property(countdown_label, "modulate:a", 0.0, 0.9).set_delay(0.1)


func toast(text: String, kind := "info") -> void:
	if toasts == null:
		return
	var p := PanelContainer.new()
	var l := _label(text, 17, GOLD if kind in ["mystery", "reward", "event"] else INK)
	l.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	l.custom_minimum_size = Vector2(380, 0)
	p.add_child(l)
	p.modulate.a = 0.0
	toasts.add_child(p)
	var tw := create_tween()
	tw.tween_property(p, "modulate:a", 1.0, 0.35)
	tw.tween_interval(5.5 if kind != "help" else 12.0)
	tw.tween_property(p, "modulate:a", 0.0, 0.8)
	tw.tween_callback(p.queue_free)


func realm_splash(d: Dictionary) -> void:
	if splash:
		splash.queue_free()
	splash = VBoxContainer.new()
	splash.set_anchors_and_offsets_preset(Control.PRESET_CENTER)
	splash.offset_left = -400
	splash.offset_right = 400
	splash.offset_top = -170
	splash.offset_bottom = -60
	splash.mouse_filter = Control.MOUSE_FILTER_IGNORE
	var t := _label(d.name, 54, INK)
	t.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	var s := _label(d.subtitle, 20, GOLD)
	s.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	splash.add_child(t)
	splash.add_child(s)
	splash.modulate.a = 0.0
	root.add_child(splash)
	var tw := create_tween()
	tw.tween_property(splash, "modulate:a", 1.0, 1.5)
	tw.tween_interval(3.0)
	tw.tween_property(splash, "modulate:a", 0.0, 2.0)


func fade(to_alpha: float, seconds: float) -> void:
	var tw := create_tween()
	tw.tween_property(fade_rect, "color:a", to_alpha, seconds)
	await tw.finished


# --- generic panels ---------------------------------------------------------------

func _open_panel(c: Control, pause := true) -> void:
	_close_panel()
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
	_focus_first.call_deferred(c)


## Puts keyboard/gamepad focus on the first usable control in a menu, so a
## controller can always drive it (d-pad/stick to move, A to press, B back).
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


func _close_panel() -> void:
	if _open and is_instance_valid(_open):
		_open.queue_free()
	_open = null
	get_tree().paused = false
	if Game.state in ["explore", "race"] and not Game.touch:
		Input.mouse_mode = Input.MOUSE_MODE_CAPTURED


func _centered_panel(min_size: Vector2) -> Array:
	var cc := CenterContainer.new()
	cc.set_anchors_preset(Control.PRESET_FULL_RECT)
	var bg := ColorRect.new()
	bg.color = Color(0, 0, 0, 0.35)
	bg.set_anchors_preset(Control.PRESET_FULL_RECT)
	cc.add_child(bg)
	var p := PanelContainer.new()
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
	if _open and e.is_action_pressed("ui_cancel") and e is InputEventJoypadButton:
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
	var c := Control.new()
	c.set_anchors_preset(Control.PRESET_FULL_RECT)
	var grad := TextureRect.new()
	var gt := GradientTexture2D.new()
	var g := Gradient.new()
	g.set_color(0, Color(0, 0, 0, 0.7))
	g.set_color(1, Color(0, 0, 0, 0.0))
	gt.gradient = g
	gt.fill_from = Vector2(0, 0)
	gt.fill_to = Vector2(0.75, 0)
	grad.texture = gt
	grad.stretch_mode = TextureRect.STRETCH_SCALE
	grad.set_anchors_preset(Control.PRESET_FULL_RECT)
	c.add_child(grad)
	var v := VBoxContainer.new()
	v.set_anchors_and_offsets_preset(Control.PRESET_CENTER_LEFT)
	v.offset_left = 90
	v.offset_top = -220
	v.offset_right = 600
	v.offset_bottom = 260
	v.add_theme_constant_override("separation", 14)
	c.add_child(v)
	var t := _label("Equinox Realms", 64, INK)
	v.add_child(t)
	v.add_child(_label("Ride far. Listen to the wind.", 20, GOLD))
	var gap := Control.new()
	gap.custom_minimum_size = Vector2(0, 30)
	v.add_child(gap)
	var has: bool = SaveData.has_save() and SaveData.state.stats.play_time > 5.0
	var cont := _button("Continue Journey" if has else "Begin Journey", func(): _close_panel(); Game.main.continue_game())
	cont.custom_minimum_size = Vector2(320, 0)
	v.add_child(cont)
	if has:
		v.add_child(_button("New Journey", func(): show_confirm("Start over? Your horses and progress will be lost.", func(): Game.main.new_game())))
	v.add_child(_button("Ride Together (Multiplayer)", func(): show_lobby()))
	v.add_child(_button("Settings", func(): show_settings()))
	if not OS.has_feature("web"):
		v.add_child(_button("Quit", func(): get_tree().quit()))
	_open = null
	panel_layer.add_child(c)
	_open = c
	Input.mouse_mode = Input.MOUSE_MODE_VISIBLE
	cont.call_deferred("grab_focus")


func show_confirm(text: String, yes: Callable) -> void:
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
	var r := _centered_panel(Vector2(980, 560))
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
	scroll.custom_minimum_size = Vector2(300, 420)
	scroll.add_child(list)
	body.add_child(scroll)
	if _stable_sel == "" or Horses.get_horse(_stable_sel).is_empty():
		_stable_sel = Horses.active().uid
	for h in Horses.owned():
		var col: Color = HorseCatalog.RARITY_COLORS.get(h.rarity, INK)
		var tag := "  (riding)" if h.uid == SaveData.state.active_uid else ""
		var b := _button("%s%s" % [h.name, tag], func(): _stable_sel = h.uid; show_stable())
		b.add_theme_color_override("font_color", col)
		b.alignment = HORIZONTAL_ALIGNMENT_LEFT
		b.custom_minimum_size = Vector2(280, 0)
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
	tl.custom_minimum_size = Vector2(560, 0)
	d.add_child(tl)
	var st := HorseCatalog.stats_of(h)
	var grid := GridContainer.new()
	grid.columns = 3
	var ranges := {"speed": [11.0, 19.0, "Speed"], "accel": [3.0, 7.0, "Acceleration"], "stamina": [70.0, 200.0, "Stamina"],
		"jump": [0.9, 2.2, "Jump"], "handling": [0.8, 1.3, "Handling"]}
	for k in ranges.keys():
		grid.add_child(_label(ranges[k][2], 15, DIM))
		var pb := ProgressBar.new()
		pb.custom_minimum_size = Vector2(300, 10)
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
	row2.add_child(_label("Train (1 hay + 1 carrot):", 15, DIM))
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
	_open_panel(r[0])


const PATTERN_NAMES := ["solid", "appaloosa", "pinto", "dapple", "roan", "dun", "tribal paint", "crystal-veined", "ember", "frost", "starfield", "storm"]


# --- map ------------------------------------------------------------------------------

func show_map() -> void:
	var c := Control.new()
	c.set_anchors_preset(Control.PRESET_FULL_RECT)
	var bg := ColorRect.new()
	bg.color = Color(0, 0, 0, 0.72)
	bg.set_anchors_preset(Control.PRESET_FULL_RECT)
	c.add_child(bg)
	var m := MapView.new()
	m.set_anchors_and_offsets_preset(Control.PRESET_CENTER)
	m.offset_left = -330
	m.offset_right = 330
	m.offset_top = -330
	m.offset_bottom = 330
	c.add_child(m)
	var side := VBoxContainer.new()
	side.set_anchors_and_offsets_preset(Control.PRESET_CENTER_RIGHT)
	side.offset_left = -330
	side.offset_right = -30
	side.offset_top = -280
	side.offset_bottom = 280
	c.add_child(side)
	side.add_child(_label(Worlds.def().name, 30, GOLD))
	side.add_child(_label("Explored %d%%" % int(Worlds.completion(Worlds.current) * 100.0), 16, DIM))
	var req := Worlds.gate_requirements(Worlds.current)
	side.add_child(_label("Ancient Key: %s" % ("carried" if req.key else "unknown"), 15, INK))
	side.add_child(_label("Race victories: %d" % req.wins, 15, INK))
	side.add_child(_label("Lore stones read: %d / %d" % [SaveData.realm(Worlds.current).lore.size(), Worlds.LORE_PER_REALM], 15, INK))
	if Worlds.total_shards() > 0:
		side.add_child(_label("Glimmers carried: %d" % Worlds.total_shards(), 15, Color(0.65, 0.85, 1.0)))
	if SaveData.state.crystal.owned:
		side.add_child(_label("Fly to another realm:", 16, GOLD))
		for id in Worlds.realm_ids():
			if id != Worlds.current:
				side.add_child(_button(WorldDefs.get_def(id).name, func(): _close_panel(); Game.main.travel_to(id)))
	side.add_child(_button("Close", _close_panel))
	_open_panel(c)


func show_journal() -> void:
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
			lv.add_child(_label("??? (a realm beyond a closed gate)", 18, DIM))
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
	var r := _centered_panel(Vector2(620, 0))
	var v: VBoxContainer = r[1]
	var place: int = res.place
	var title := "Victory!" if place == 1 else ("Second place" if place == 2 else ("Last place" if place == res.field else _ordinal(place) + " place"))
	if res.race.type == "trial":
		title = "Gold time!" if place == 1 else ("Silver time" if place == 2 else "Out of the medals")
	v.add_child(_label(title, 44, GOLD))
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
	var c := Control.new()
	c.set_anchors_preset(Control.PRESET_FULL_RECT)
	var p := PanelContainer.new()
	p.set_anchors_and_offsets_preset(Control.PRESET_CENTER_BOTTOM)
	p.offset_left = -440
	p.offset_right = 440
	p.offset_top = -230
	p.offset_bottom = -40
	c.add_child(p)
	var v := VBoxContainer.new()
	p.add_child(v)
	v.add_child(_label(speaker, 22, GOLD))
	var text := _label(lines[0] if lines.size() > 0 else "", 19, INK)
	text.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	text.custom_minimum_size = Vector2(820, 70)
	v.add_child(text)
	var idx := [0]
	var next := _button("Continue", func():
		idx[0] += 1
		if idx[0] >= lines.size():
			_close_panel()
		else:
			text.text = lines[idx[0]])
	next.size_flags_horizontal = Control.SIZE_SHRINK_END
	v.add_child(next)
	_open_panel(c)
	next.call_deferred("grab_focus")


func show_lore(title: String, text: String) -> void:
	var r := _centered_panel(Vector2(620, 0))
	var v: VBoxContainer = r[1]
	(v.get_parent() as PanelContainer).self_modulate = Color(1.0, 0.92, 0.8)
	v.add_child(_label(title, 30, GOLD))
	var l := _label(text, 20, INK)
	l.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	l.custom_minimum_size = Vector2(560, 0)
	v.add_child(l)
	v.add_child(_button("Close", _close_panel))
	_open_panel(r[0])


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


## Relief map of the realm drawn from the terrain itself, with markers.
class MapView:
	extends Control
	static var _tex := {}
	const EXTENT := 2300.0

	func _ready() -> void:
		if not _tex.has(Worlds.current):
			var n := 200
			var img := Image.create(n, n, false, Image.FORMAT_RGB8)
			var d := Worlds.def()
			for j in n:
				for i in n:
					var x := (float(i) / n * 2.0 - 1.0) * EXTENT
					var z := (float(j) / n * 2.0 - 1.0) * EXTENT
					var h := WorldGen.height(x, z)
					var hx := WorldGen.height(x + 15.0, z)
					var shade := clampf(0.75 + (h - hx) * 0.04, 0.4, 1.2)
					var c: Color = Color(d.c_meadow).lerp(Color(d.c_straw), WorldGen.dryness(x, z) * 0.6)
					c = c.lerp(Color(d.c_rock), clampf((h - 60.0) / 200.0, 0.0, 1.0))
					if WorldGen.water_height(x, z) != -INF:
						c = Color(0.1, 0.25, 0.35)
					c = Color(sqrt(c.r), sqrt(c.g), sqrt(c.b)) * shade
					img.set_pixel(i, j, c)
			_tex[Worlds.current] = ImageTexture.create_from_image(img)

	func _process(_d: float) -> void:
		queue_redraw()

	func _to_map(p: Vector2) -> Vector2:
		return (p / EXTENT * 0.5 + Vector2(0.5, 0.5)) * size

	func _draw() -> void:
		draw_texture_rect(_tex[Worlds.current], Rect2(Vector2.ZERO, size), false)
		draw_rect(Rect2(Vector2.ZERO, size), Color(0.96, 0.8, 0.45, 0.6), false, 2.0)
		var font := get_theme_default_font()
		for poi in Worlds.pois(Worlds.current):
			var known: bool = poi.type == "stable" or Worlds.is_discovered(poi.id)
			if not known or poi.type in ["lore", "shard", "herd", "npc"]:
				continue
			var mp := _to_map(poi.p)
			var col := Color(0.96, 0.8, 0.45)
			if poi.type == "gate":
				col = Color(0.6, 0.85, 1.0)
			draw_circle(mp, 5.0, col)
			draw_string(font, mp + Vector2(8, 5), poi.name, HORIZONTAL_ALIGNMENT_LEFT, -1, 13, Color(1, 1, 1, 0.9))
		for race in Races.races_for(Worlds.current):
			var s: Vector3 = race.points[0]
			var mp2 := _to_map(Vector2(s.x, s.z))
			draw_rect(Rect2(mp2 - Vector2(4, 4), Vector2(8, 8)), Color(0.95, 0.45, 0.3))
		if Game.player:
			var pp := Game.player.global_position
			var mp3 := _to_map(Vector2(pp.x, pp.z))
			var f := Game.player.forward()
			var tip := mp3 + Vector2(f.x, f.z) * 12.0
			var side := Vector2(-f.z, f.x) * 6.0
			draw_colored_polygon(PackedVector2Array([tip, mp3 - Vector2(f.x, f.z) * 5.0 + side, mp3 - Vector2(f.x, f.z) * 5.0 - side]), Color(1, 1, 1))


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
			var b := Button.new()
			b.text = d[0]
			b.custom_minimum_size = Vector2(96, 96)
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
		if _stick_id >= 0:
			draw_circle(_stick_origin, 90.0, Color(1, 1, 1, 0.12))
			draw_circle(_stick_origin + _stick * 90.0, 34.0, Color(1, 1, 1, 0.35))
		else:
			var c := Vector2(170, size.y - 170)
			draw_circle(c, 80.0, Color(1, 1, 1, 0.14))
			draw_circle(c, 34.0, Color(1, 1, 1, 0.3))
			draw_string(get_theme_default_font(), c + Vector2(-58, 112), "drag to ride", HORIZONTAL_ALIGNMENT_LEFT, -1, 18, Color(1, 1, 1, 0.7))
