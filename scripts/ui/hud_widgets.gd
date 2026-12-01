class_name HudWidgets
## Drawn HUD pieces. Each one animates itself from game state every frame.


## Bottom-left rider medallion: stamina ring round a horseshoe with the speed
## inside, the horse's name on a ribbon, gait hoofprints and bond hearts.
class Medallion:
	extends Control
	var _stam := 1.0
	var _flash := 0.0
	var _gait := 0.0
	var _speed := 0.0
	var _bond := 0.0
	var _burst := 0.0
	var _name := ""
	var _gait_name := ""
	var _tag := ""
	var _locked := false
	var _pulse := 0.0

	func _ready() -> void:
		mouse_filter = Control.MOUSE_FILTER_IGNORE
		custom_minimum_size = Vector2(430, 150)

	func update_from(h: Horse, delta: float) -> void:
		var mx: float = h.stats.get("stamina", 100.0)
		var s := clampf(h.stamina / maxf(mx, 1.0), 0.0, 1.0)
		if s < _stam - 0.15:
			_flash = 1.0
		_stam = lerpf(_stam, s, 1.0 - exp(-delta * 6.0))
		_flash = maxf(_flash - delta * 2.0, 0.0)
		var gi := {"Standing": 0.0, "Walk": 1.0, "Trot": 2.0, "Canter": 3.0, "Gallop": 4.0}
		var gn := h.gait_name()
		if gn != _gait_name and gn != "":
			_pulse = 1.0
		_gait_name = gn
		_gait = lerpf(_gait, float(gi.get(gn, 1.0 if absf(h.speed) > 0.3 else 0.0)), 1.0 - exp(-delta * 8.0))
		_speed = lerpf(_speed, absf(h.speed) * 3.6, 1.0 - exp(-delta * 5.0))
		_bond = float(Horses.active().get("affinity", 0.0))
		_burst = lerpf(_burst, 1.0 if h.burst_t > 0.0 else 0.0, 1.0 - exp(-delta * 6.0))
		_name = str(h.data.get("name", ""))
		_locked = h.stamina_locked
		_tag = "BURST" if h.burst_t > 0.0 else ("SLIPSTREAM" if h.slipstream > 0.3 else "")
		_pulse = maxf(_pulse - delta * 2.5, 0.0)
		queue_redraw()

	func _draw() -> void:
		var t := Time.get_ticks_msec() / 1000.0
		var c := Vector2(72, 76)
		var R := 62.0
		# backplate: dark disc with gilt rims
		draw_circle(c, R + 8.0, Color(0, 0, 0, 0.35))
		draw_circle(c, R + 4.0, Color(0.09, 0.06, 0.04, 0.88))
		draw_arc(c, R + 4.0, 0, TAU, 64, UIKit.GOLD_DK, 2.0, true)
		draw_arc(c, R - 12.0, 0, TAU, 64, Color(UIKit.GOLD.r, UIKit.GOLD.g, UIKit.GOLD.b, 0.25), 1.0, true)
		# stamina ring: 300 degrees, gold -> ember as it empties
		var a0 := deg_to_rad(120.0)
		var span := deg_to_rad(300.0)
		draw_arc(c, R - 3.0, a0, a0 + span, 64, Color(0, 0, 0, 0.55), 9.0, true)
		var col := UIKit.EMBER.lerp(UIKit.GOLD, smoothstep(0.1, 0.5, _stam))
		if _locked:
			col = UIKit.EMBER.lerp(Color(1, 0.2, 0.15), 0.5 + 0.5 * sin(t * 12.0))
		col = col.lerp(UIKit.GOLD_HI, _burst * (0.5 + 0.5 * sin(t * 18.0)))
		if _stam > 0.005:
			draw_arc(c, R - 3.0, a0, a0 + span * _stam, 64, col, 7.0, true)
			# bright tip
			var tip := c + Vector2(cos(a0 + span * _stam), sin(a0 + span * _stam)) * (R - 3.0)
			draw_circle(tip, 4.0 + _flash * 3.0, Color(1, 0.95, 0.8, 0.9))
		# tick marks
		for i in 11:
			var a := a0 + span * i / 10.0
			draw_line(c + Vector2(cos(a), sin(a)) * (R + 3.0), c + Vector2(cos(a), sin(a)) * (R + (7.0 if i % 5 == 0 else 5.0)), UIKit.GOLD_DK, 1.5)
		if _flash > 0.0:
			draw_arc(c, R + 4.0 + (1.0 - _flash) * 18.0, 0, TAU, 48, Color(1, 0.5, 0.3, _flash * 0.6), 3.0, true)
		# horseshoe emblem with the speed inside
		UIKit.draw_horseshoe(self, c + Vector2(0, -6), 30.0, Color(UIKit.GOLD.r, UIKit.GOLD.g, UIKit.GOLD.b, 0.16), 9.0)
		var f: Font = UIKit.deco
		var sp := str(int(round(_speed)))
		draw_string_outline(f, c + Vector2(-60, 12), sp, HORIZONTAL_ALIGNMENT_CENTER, 120, 38, 6, Color(0, 0, 0, 0.6))
		draw_string(f, c + Vector2(-60, 12), sp, HORIZONTAL_ALIGNMENT_CENTER, 120, 38, UIKit.GOLD_HI)
		draw_string(UIKit.display, c + Vector2(-60, 32), "KM/H", HORIZONTAL_ALIGNMENT_CENTER, 120, 11, UIKit.DIM)
		# bond hearts along the bottom of the disc
		var hearts := 5
		for i in hearts:
			var hx := c + Vector2((i - 2) * 13.0, R - 18.0)
			var fill := clampf(_bond / 20.0 - i, 0.0, 1.0)
			_heart(hx, 4.5, Color(0.3, 0.15, 0.15, 0.7))
			if fill > 0.0:
				_heart(hx, 4.5 * fill, UIKit.ROSE)
		# ribbon with the name
		var rx := c.x + R + 14.0
		var ry := 34.0
		var nm := _name.to_upper()
		var nw := UIKit.display.get_string_size(nm, HORIZONTAL_ALIGNMENT_LEFT, -1, 24).x + 46.0
		var rib := PackedVector2Array([Vector2(rx - 10, ry), Vector2(rx + nw, ry), Vector2(rx + nw - 12, ry + 19), Vector2(rx + nw, ry + 38), Vector2(rx - 10, ry + 38)])
		draw_colored_polygon(rib, Color(0.24, 0.07, 0.05, 0.92))
		draw_polyline(PackedVector2Array([rib[0], rib[1], rib[2], rib[3], rib[4], rib[0]]), UIKit.GOLD_DK, 1.5, true)
		draw_line(Vector2(rx - 10, ry + 4), Vector2(rx + nw - 4, ry + 4), Color(UIKit.GOLD.r, UIKit.GOLD.g, UIKit.GOLD.b, 0.4), 1.0)
		draw_line(Vector2(rx - 10, ry + 34), Vector2(rx + nw - 4, ry + 34), Color(UIKit.GOLD.r, UIKit.GOLD.g, UIKit.GOLD.b, 0.4), 1.0)
		draw_string_outline(UIKit.display, Vector2(rx + 6, ry + 28), nm, HORIZONTAL_ALIGNMENT_LEFT, -1, 24, 4, Color(0, 0, 0, 0.5))
		draw_string(UIKit.display, Vector2(rx + 6, ry + 28), nm, HORIZONTAL_ALIGNMENT_LEFT, -1, 24, UIKit.GOLD_HI)
		# gait: four hoofprints lighting up, the gait name beside
		var gy := ry + 66.0
		for i in 4:
			var lit := clampf(_gait - i, 0.0, 1.0)
			var pc := Vector2(rx + 8.0 + i * 26.0, gy + (4.0 if i % 2 == 0 else -2.0))
			UIKit.draw_hoofprint(self, pc, 8.0, Color(1, 0.95, 0.85, 0.22))
			if lit > 0.0:
				var gc := UIKit.GOLD.lerp(UIKit.GOLD_HI, _pulse) if i < 3 else UIKit.EMBER.lerp(UIKit.GOLD_HI, _pulse)
				UIKit.draw_hoofprint(self, pc, 8.0 * (0.6 + 0.4 * lit) * (1.0 + _pulse * 0.3), Color(gc.r, gc.g, gc.b, lit))
		var gname := _gait_name.to_upper()
		draw_string(UIKit.display, Vector2(rx + 116, gy + 7), gname, HORIZONTAL_ALIGNMENT_LEFT, -1, 16 + int(_pulse * 4.0), UIKit.INK)
		if _tag != "":
			var tc := UIKit.GOLD_HI if _tag == "BURST" else UIKit.FROST
			tc.a = 0.6 + 0.4 * sin(t * 10.0)
			draw_string(UIKit.display, Vector2(rx + 6, gy + 34), "✦ " + _tag, HORIZONTAL_ALIGNMENT_LEFT, -1, 14, tc)

	func _heart(p: Vector2, r: float, col: Color) -> void:
		draw_circle(p + Vector2(-r * 0.5, -r * 0.2), r * 0.6, col)
		draw_circle(p + Vector2(r * 0.5, -r * 0.2), r * 0.6, col)
		draw_colored_polygon(PackedVector2Array([p + Vector2(-r * 1.08, 0), p + Vector2(r * 1.08, 0), p + Vector2(0, r * 1.2)]), col)


## Top-left realm dial: sun/moon travelling over a half disc with the hour.
class ClockDial:
	extends Control
	var realm := ""
	var hour_text := ""
	var hour := 12.0

	func _ready() -> void:
		mouse_filter = Control.MOUSE_FILTER_IGNORE
		custom_minimum_size = Vector2(360, 70)

	func _draw() -> void:
		var c := Vector2(40, 46)
		var r := 30.0
		# sky half-disc tinted by time of day
		var day := clampf(sin((hour - 6.0) / 12.0 * PI), -1.0, 1.0)
		var sky := Color(0.05, 0.07, 0.16).lerp(Color(0.35, 0.6, 0.9), clampf(day * 1.5, 0.0, 1.0))
		var dusk := 1.0 - absf(day)
		sky = sky.lerp(Color(0.95, 0.45, 0.25), dusk * 0.5 * float(day > -0.3))
		var pts := PackedVector2Array([c])
		for i in 25:
			var a := PI + PI * i / 24.0
			pts.append(c + Vector2(cos(a), sin(a)) * r)
		draw_colored_polygon(pts, Color(sky.r, sky.g, sky.b, 0.85))
		draw_arc(c, r, PI, TAU, 32, UIKit.GOLD, 2.0, true)
		draw_line(c + Vector2(-r - 6, 0), c + Vector2(r + 6, 0), UIKit.GOLD, 2.0)
		# sun by day, moon by night
		var f := fmod(hour - 6.0 + 24.0, 12.0) / 12.0
		var a2 := PI + PI * f
		var bp := c + Vector2(cos(a2), sin(a2)) * (r - 8.0)
		if hour >= 6.0 and hour < 18.0:
			draw_circle(bp, 6.0, Color(1, 0.85, 0.4))
			for i in 8:
				var ra := i * PI / 4.0 + Time.get_ticks_msec() / 2000.0
				draw_line(bp + Vector2(cos(ra), sin(ra)) * 8.0, bp + Vector2(cos(ra), sin(ra)) * 11.0, Color(1, 0.85, 0.4, 0.8), 1.5)
		else:
			draw_circle(bp, 6.0, Color(0.9, 0.92, 1.0))
			draw_circle(bp + Vector2(2.5, -1.5), 5.0, Color(sky.r, sky.g, sky.b))
		draw_string(UIKit.display, Vector2(84, 34), realm.to_upper(), HORIZONTAL_ALIGNMENT_LEFT, -1, 17, UIKit.GOLD_HI)
		draw_string(UIKit.body_bold, Vector2(84, 58), hour_text, HORIZONTAL_ALIGNMENT_LEFT, -1, 19, UIKit.INK)


## Top compass: brass ribbon with degree ticks, cardinal capitals and drawn
## markers that fade toward the ends.
class CompassBar:
	extends Control
	const FOV := 1.25

	func _ready() -> void:
		mouse_filter = Control.MOUSE_FILTER_IGNORE

	func _process(_d: float) -> void:
		queue_redraw()

	func _draw() -> void:
		var w := size.x
		var mid := w * 0.5
		var y0 := 10.0
		var hgt := 34.0
		# ribbon body with soft faded ends
		var steps := 24
		for i in steps:
			var x0 := w * i / steps
			var x1 := w * (i + 1) / steps
			var k := 1.0 - absf((x0 + x1) * 0.5 - mid) / mid
			k = smoothstep(0.0, 0.35, k)
			draw_rect(Rect2(x0, y0, x1 - x0 + 0.5, hgt), Color(0.08, 0.055, 0.035, 0.78 * k))
			draw_line(Vector2(x0, y0), Vector2(x1, y0), Color(UIKit.GOLD.r, UIKit.GOLD.g, UIKit.GOLD.b, 0.8 * k), 1.5)
			draw_line(Vector2(x0, y0 + hgt), Vector2(x1, y0 + hgt), Color(UIKit.GOLD.r, UIKit.GOLD.g, UIKit.GOLD.b, 0.8 * k), 1.5)
		var cam := get_viewport().get_camera_3d()
		if cam == null or Game.player == null:
			return
		var fw := -cam.global_basis.z
		var yaw := atan2(fw.x, -fw.z)
		var to_x := func(world_yaw: float) -> float:
			return mid + wrapf(world_yaw - yaw, -PI, PI) / FOV * mid
		var fade := func(x: float) -> float:
			return smoothstep(0.0, 0.3, 1.0 - absf(x - mid) / mid)
		# ticks every 15 degrees
		for i in 24:
			var wy := i * TAU / 24.0
			var x: float = to_x.call(wy)
			if absf(x - mid) > mid:
				continue
			var a: float = fade.call(x)
			var major := i % 6 == 0
			if major:
				var names := ["N", "E", "S", "W"]
				var nm: String = names[i / 6]
				var col := Color(1, 0.4, 0.3, a) if nm == "N" else Color(UIKit.INK.r, UIKit.INK.g, UIKit.INK.b, a)
				draw_string(UIKit.display, Vector2(x - 20, y0 + 25), nm, HORIZONTAL_ALIGNMENT_CENTER, 40, 19, col)
			else:
				var tl := 9.0 if i % 3 == 0 else 5.0
				draw_line(Vector2(x, y0 + 3), Vector2(x, y0 + 3 + tl), Color(UIKit.GOLD.r, UIKit.GOLD.g, UIKit.GOLD.b, a * 0.8), 1.0)
				draw_line(Vector2(x, y0 + hgt - 3), Vector2(x, y0 + hgt - 3 - tl), Color(UIKit.GOLD.r, UIKit.GOLD.g, UIKit.GOLD.b, a * 0.8), 1.0)
		var p := Game.player.global_position
		var t := Time.get_ticks_msec() / 1000.0
		for poi in Worlds.pois(Worlds.current):
			if not (poi.type in ["stable", "ruin", "gate", "circle"]):
				continue
			if poi.type != "stable" and not Worlds.is_discovered(poi.id):
				continue
			var x2: float = to_x.call(atan2(poi.p.x - p.x, -(poi.p.y - p.z)))
			if absf(x2 - mid) > mid:
				continue
			var a2: float = fade.call(x2)
			var pc := Vector2(x2, y0 + hgt + 14.0)
			if poi.type == "stable":
				UIKit.draw_house(self, pc + Vector2(0, 2), 7.0, Color(UIKit.GOLD.r, UIKit.GOLD.g, UIKit.GOLD.b, a2))
			elif poi.type == "gate":
				UIKit.draw_star(self, pc, 8.0, Color(UIKit.FROST.r, UIKit.FROST.g, UIKit.FROST.b, a2))
			else:
				draw_colored_polygon(PackedVector2Array([pc + Vector2(0, -6), pc + Vector2(5, 0), pc + Vector2(0, 6), pc + Vector2(-5, 0)]), Color(UIKit.GOLD.r, UIKit.GOLD.g, UIKit.GOLD.b, a2))
		var target := Vector3.INF
		var tcol := Color(1, 0.85, 0.3)
		if Races.state == "running":
			var me := Races._me()
			var pts := Races._expanded_points(Races.active)
			if int(me.cp) < pts.size():
				target = pts[me.cp]
		elif not Races.challenge.is_empty() and Races.state == "idle":
			target = Races.challenge.points[0]
			tcol = UIKit.EMBER
		if target != Vector3.INF:
			var x3: float = to_x.call(atan2(target.x - p.x, -(target.z - p.z)))
			x3 = clampf(x3, 14.0, w - 14.0)
			var bob := sin(t * 5.0) * 2.0
			UIKit.draw_flag(self, Vector2(x3 - 4, y0 + hgt + 26.0 + bob), 20.0, tcol)
			var dist := Vector2(target.x - p.x, target.z - p.z).length()
			draw_string(UIKit.body_bold, Vector2(x3 - 40, y0 + hgt + 44.0), "%d m" % int(dist), HORIZONTAL_ALIGNMENT_CENTER, 80, 15, tcol)
		# centre notch
		draw_colored_polygon(PackedVector2Array([Vector2(mid - 7, y0 - 6), Vector2(mid + 7, y0 - 6), Vector2(mid, y0 + 5)]), UIKit.GOLD_HI)
		draw_colored_polygon(PackedVector2Array([Vector2(mid - 5, y0 + hgt + 5), Vector2(mid + 5, y0 + hgt + 5), Vector2(mid, y0 + hgt - 3)]), UIKit.GOLD)


## Interaction prompt: key glyph plus the action, popping in when it changes.
class PromptBadge:
	extends Control
	var text := ""
	var key := "E"
	var _show := 0.0
	var _pop := 0.0

	func _ready() -> void:
		mouse_filter = Control.MOUSE_FILTER_IGNORE

	func set_text(t: String, k: String) -> void:
		if t != text and t != "":
			_pop = 1.0
			Audio.play("ui_hover", -14.0)
		text = t
		key = k

	func _process(delta: float) -> void:
		_show = move_toward(_show, 1.0 if text != "" else 0.0, delta * 6.0)
		_pop = maxf(_pop - delta * 4.0, 0.0)
		queue_redraw()

	func _draw() -> void:
		if _show <= 0.0:
			return
		var e := ease(_show, -2.0)
		var f: Font = UIKit.display
		var tw := f.get_string_size(text.to_upper(), HORIZONTAL_ALIGNMENT_LEFT, -1, 18).x
		var total := tw + 80.0
		var c := Vector2(size.x * 0.5, size.y * 0.5)
		var s := 1.0 + _pop * 0.12
		draw_set_transform(c, 0.0, Vector2(s, s) * (0.85 + 0.15 * e))
		var r := Rect2(Vector2(-total * 0.5, -22), Vector2(total, 44))
		var sb := StyleBoxFlat.new()
		sb.bg_color = Color(0.07, 0.045, 0.03, 0.86 * e)
		sb.border_color = Color(UIKit.GOLD.r, UIKit.GOLD.g, UIKit.GOLD.b, e)
		sb.set_border_width_all(1)
		sb.skew = Vector2(0.2, 0)
		sb.shadow_color = Color(UIKit.GOLD.r, UIKit.GOLD.g, UIKit.GOLD.b, 0.25 * e)
		sb.shadow_size = 10
		draw_style_box(sb, r)
		UIKit.draw_key_glyph(self, Vector2(-total * 0.5 + 30, 0), key, f, Game.pad)
		draw_string(f, Vector2(-total * 0.5 + 58, 7), text.to_upper(), HORIZONTAL_ALIGNMENT_LEFT, -1, 18, Color(UIKit.INK.r, UIKit.INK.g, UIKit.INK.b, e))
		draw_set_transform(Vector2.ZERO)


## Race standings: a big engraved place numeral, checkpoint flags, the clock.
class RaceBoard:
	extends Control
	var place := 1
	var field := 1
	var cp := 0
	var cp_total := 1
	var time := 0.0
	var _punch := 0.0
	var _last_place := 0

	func _ready() -> void:
		mouse_filter = Control.MOUSE_FILTER_IGNORE
		custom_minimum_size = Vector2(300, 190)

	func set_state(p: int, f: int, c: int, ct: int, t: float) -> void:
		if p != _last_place:
			if _last_place != 0:
				_punch = 1.0
				Audio.play("ui_select" if p < _last_place else "ui_close", -6.0)
			_last_place = p
		place = p
		field = f
		cp = c
		cp_total = ct
		time = t

	func _process(delta: float) -> void:
		_punch = maxf(_punch - delta * 2.5, 0.0)
		queue_redraw()

	func _draw() -> void:
		var right := size.x
		var num := str(place)
		var suf := "st" if place == 1 else ("nd" if place == 2 else ("rd" if place == 3 else "th"))
		var sz := int(86.0 * (1.0 + _punch * 0.25))
		var nw := UIKit.deco.get_string_size(num, HORIZONTAL_ALIGNMENT_LEFT, -1, sz).x
		var sw := UIKit.display.get_string_size(suf.to_upper(), HORIZONTAL_ALIGNMENT_LEFT, -1, 24).x
		var x := right - nw - sw - 8.0
		var col := UIKit.GOLD_HI if place == 1 else (Color(0.85, 0.87, 0.92) if place == 2 else (Color(0.85, 0.55, 0.32) if place == 3 else UIKit.INK))
		draw_string_outline(UIKit.deco, Vector2(x, 84), num, HORIZONTAL_ALIGNMENT_LEFT, -1, sz, 8, Color(0, 0, 0, 0.55))
		draw_string(UIKit.deco, Vector2(x, 84), num, HORIZONTAL_ALIGNMENT_LEFT, -1, sz, col)
		draw_string(UIKit.display, Vector2(x + nw + 4, 50), suf.to_upper(), HORIZONTAL_ALIGNMENT_LEFT, -1, 24, col)
		draw_string(UIKit.display, Vector2(x + nw + 4, 80), "/ %d" % field, HORIZONTAL_ALIGNMENT_LEFT, -1, 18, UIKit.DIM)
		if _punch > 0.0:
			draw_arc(Vector2(x + nw * 0.5, 54), 40.0 + (1.0 - _punch) * 50.0, 0, TAU, 40, Color(col.r, col.g, col.b, _punch * 0.6), 3.0, true)
		# checkpoint flags
		var n := maxi(cp_total - 1, 1)
		var spacing := minf(24.0, 240.0 / n)
		for i in n:
			var fx := right - (n - i) * spacing + 4.0
			var done := i < cp
			UIKit.draw_flag(self, Vector2(fx, 128), 16.0, UIKit.GOLD if done else Color(1, 1, 1, 0.25))
		# timer
		var ts := "%d:%05.2f" % [int(time / 60.0), fmod(time, 60.0)]
		draw_string_outline(UIKit.display, Vector2(0, 168), ts, HORIZONTAL_ALIGNMENT_RIGHT, right, 28, 5, Color(0, 0, 0, 0.5))
		draw_string(UIKit.display, Vector2(0, 168), ts, HORIZONTAL_ALIGNMENT_RIGHT, right, 28, UIKit.INK)


## Countdown numerals that slam in with a shockwave, then GO! in a gold burst.
class CountdownFX:
	extends Control
	var _text := ""
	var _t := 9.0

	func _ready() -> void:
		mouse_filter = Control.MOUSE_FILTER_IGNORE

	func show_count(n: int) -> void:
		_text = str(n) if n > 0 else "GO!"
		_t = 0.0

	func _process(delta: float) -> void:
		_t += delta
		if _t < 1.2:
			queue_redraw()
		elif _t < 1.3:
			queue_redraw()

	func _draw() -> void:
		if _t > 1.2:
			return
		var c := size * 0.5
		var go := _text == "GO!"
		var k := clampf(_t / 0.18, 0.0, 1.0)
		var s := lerpf(2.4, 1.0, ease(k, 0.3))
		var a := clampf(1.0 - (_t - 0.6) / 0.6, 0.0, 1.0) * k
		var col := UIKit.GOLD_HI if go else UIKit.INK
		var sz := 150 if not go else 170
		# shockwave rings
		for i in 2:
			var rt := clampf((_t - i * 0.08) / 0.7, 0.0, 1.0)
			if rt > 0.0:
				draw_arc(c, 60.0 + rt * 260.0, 0, TAU, 64, Color(UIKit.GOLD.r, UIKit.GOLD.g, UIKit.GOLD.b, (1.0 - rt) * 0.7 * a), 6.0 * (1.0 - rt) + 1.0, true)
		if go:
			for i in 16:
				var ang := i * TAU / 16.0
				var r0 := 80.0 + _t * 300.0
				draw_line(c + Vector2(cos(ang), sin(ang)) * r0, c + Vector2(cos(ang), sin(ang)) * (r0 + 40.0), Color(1, 0.9, 0.6, a * 0.8), 4.0, true)
		draw_set_transform(c, 0.0, Vector2(s, s))
		var w := UIKit.deco.get_string_size(_text, HORIZONTAL_ALIGNMENT_LEFT, -1, sz).x
		draw_string_outline(UIKit.deco, Vector2(-w * 0.5, sz * 0.35), _text, HORIZONTAL_ALIGNMENT_LEFT, -1, sz, 12, Color(0, 0, 0, a * 0.6))
		draw_string(UIKit.deco, Vector2(-w * 0.5, sz * 0.35), _text, HORIZONTAL_ALIGNMENT_LEFT, -1, sz, Color(col.r, col.g, col.b, a))
		draw_set_transform(Vector2.ZERO)


## Drifting gold motes / pollen for the title and big moments.
class Motes:
	extends Control
	var count := 70
	var _m: Array = []

	func _ready() -> void:
		mouse_filter = Control.MOUSE_FILTER_IGNORE
		for i in count:
			_m.append(_spawn(true))

	func _spawn(anywhere: bool) -> Dictionary:
		var vs := get_viewport_rect().size
		return {"p": Vector2(randf() * vs.x, randf() * vs.y if anywhere else vs.y + 10.0), "v": Vector2(randf_range(-8, 14), randf_range(-26, -8)),
			"r": randf_range(0.8, 2.6), "ph": randf() * TAU, "tw": randf_range(1.0, 3.0)}

	func _process(delta: float) -> void:
		var vs := get_viewport_rect().size
		var t := Time.get_ticks_msec() / 1000.0
		for i in _m.size():
			var m: Dictionary = _m[i]
			m.p += (m.v + Vector2(sin(t * 0.7 + m.ph) * 10.0, 0)) * delta
			if m.p.y < -10.0 or m.p.x > vs.x + 10.0:
				_m[i] = _spawn(false)
		queue_redraw()

	func _draw() -> void:
		var t := Time.get_ticks_msec() / 1000.0
		for m in _m:
			var a := 0.35 + 0.35 * sin(t * m.tw + m.ph)
			draw_circle(m.p, m.r * 2.4, Color(1, 0.8, 0.45, a * 0.12))
			draw_circle(m.p, m.r, Color(1, 0.9, 0.65, a))
