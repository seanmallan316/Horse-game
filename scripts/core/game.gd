extends Node
## Game (autoload, the GameManager): who the player is, what mode we're in, and
## helpers every system shares (spawning horses, notifications, input map).

signal state_changed(s: String)
signal notified(text: String, kind: String)
signal player_horse_changed(h: Horse)

var state := "title"            # title, explore, race, menu, cutscene
var player: Horse
var camera_rig: CameraRig
var world: Node3D               # container for spawned gameplay objects
var main: Node
var quality := 2                # 0 phone, 1 laptop, 2 desktop
var rain_level := 0.0           # current rain 0..1 (set by Atmosphere)
var ground_wet := 0.0           # how soaked the ground is 0..1
var cold := 0.0                 # 0 warm .. 1 cold enough to see breath
var compat := false             # running on the Compatibility renderer (web browsers)
var touch := false              # phone/tablet (native or in a browser): on-screen controls, no pointer lock


func _ready() -> void:
	process_mode = Node.PROCESS_MODE_ALWAYS
	compat = RenderingServer.get_current_rendering_method() == "gl_compatibility"
	touch = OS.has_feature("mobile") or OS.has_feature("web_android") or OS.has_feature("web_ios")
	if OS.has_feature("web") and DisplayServer.is_touchscreen_available() and not touch:
		# a touchscreen laptop still has a mouse; only treat small screens as phones
		touch = DisplayServer.screen_get_size().x < 1400
	_setup_input()
	var q: int = SaveData.state.settings.get("quality", -1)
	if q < 0:
		q = 0 if OS.has_feature("mobile") else 2
		if OS.has_feature("web"):
			q = 0 if (OS.has_feature("web_android") or OS.has_feature("web_ios")) else 1
	quality = q


func set_state(s: String) -> void:
	state = s
	state_changed.emit(s)


func notify(text: String, kind := "info") -> void:
	notified.emit(text, kind)


## Creates a horse with rider and effects. brain may be null (idle horse).
func spawn_horse(h: Dictionary, pos: Vector3, heading: float, brain: Node = null, with_rider := true) -> Horse:
	var horse := Horse.new()
	world.add_child(horse)
	horse.set_horse(h)
	horse.global_position = pos
	horse.heading = heading
	horse.rotation.y = heading
	if brain:
		horse.brain = brain
		horse.add_child(brain)
	var fx := HorseFX.new()
	fx.horse = horse
	horse.add_child(fx)
	if with_rider:
		var r := Rider.new()
		r.horse = horse
		horse.add_child(r)
	return horse


func begin_race(race: Dictionary, extra: Array = []) -> void:
	set_state("race")
	Races.start(race, extra)


## True while the player is using a gamepad (prompts and hints follow it).
var pad := false


func _setup_ui_pad_input() -> void:
	var nav := {"ui_up": [JOY_BUTTON_DPAD_UP, JOY_AXIS_LEFT_Y, -1.0], "ui_down": [JOY_BUTTON_DPAD_DOWN, JOY_AXIS_LEFT_Y, 1.0],
		"ui_left": [JOY_BUTTON_DPAD_LEFT, JOY_AXIS_LEFT_X, -1.0], "ui_right": [JOY_BUTTON_DPAD_RIGHT, JOY_AXIS_LEFT_X, 1.0]}
	for a in nav:
		InputMap.action_erase_events(a)
		for k in {"ui_up": [KEY_UP], "ui_down": [KEY_DOWN], "ui_left": [KEY_LEFT], "ui_right": [KEY_RIGHT]}[a]:
			var ke := InputEventKey.new()
			ke.physical_keycode = k
			InputMap.action_add_event(a, ke)
		var b := InputEventJoypadButton.new()
		b.device = -1
		b.button_index = nav[a][0]
		InputMap.action_add_event(a, b)
		var m := InputEventJoypadMotion.new()
		m.device = -1
		m.axis = nav[a][1]
		m.axis_value = nav[a][2]
		InputMap.action_add_event(a, m)
	for pair in [["ui_accept", JOY_BUTTON_A], ["ui_cancel", JOY_BUTTON_B]]:
		var e := InputEventJoypadButton.new()
		e.device = -1
		e.button_index = pair[1]
		InputMap.action_add_event(pair[0], e)


func _setup_input() -> void:
	_setup_ui_pad_input()
	var keys := {
		"move_forward": [KEY_W, KEY_UP], "move_back": [KEY_S, KEY_DOWN],
		"move_left": [KEY_A, KEY_LEFT], "move_right": [KEY_D, KEY_RIGHT],
		"spur": [KEY_SHIFT], "slow": [KEY_CTRL, KEY_C], "jump": [KEY_SPACE], "rear": [KEY_R],
		"interact": [KEY_E], "ascend": [KEY_SPACE], "descend": [KEY_CTRL, KEY_Q],
		"map": [KEY_M], "pause": [KEY_ESCAPE, KEY_TAB], "feed": [KEY_F], "call": [KEY_H], "camera_mode": [KEY_V],
		"look_left": [], "look_right": [], "look_up": [], "look_down": [],
	}
	var pads := {
		"spur": [JOY_BUTTON_A], "slow": [JOY_BUTTON_B], "jump": [JOY_BUTTON_X], "rear": [JOY_BUTTON_Y],
		"interact": [JOY_BUTTON_RIGHT_SHOULDER], "map": [JOY_BUTTON_BACK], "pause": [JOY_BUTTON_START],
		"ascend": [JOY_BUTTON_X], "descend": [JOY_BUTTON_LEFT_SHOULDER], "feed": [JOY_BUTTON_DPAD_UP],
		"camera_mode": [JOY_BUTTON_RIGHT_STICK], "call": [JOY_BUTTON_DPAD_DOWN],
	}
	var axes := {
		"move_left": [JOY_AXIS_LEFT_X, -1.0], "move_right": [JOY_AXIS_LEFT_X, 1.0],
		"move_forward": [JOY_AXIS_LEFT_Y, -1.0], "move_back": [JOY_AXIS_LEFT_Y, 1.0],
		"look_left": [JOY_AXIS_RIGHT_X, -1.0], "look_right": [JOY_AXIS_RIGHT_X, 1.0],
		"look_up": [JOY_AXIS_RIGHT_Y, -1.0], "look_down": [JOY_AXIS_RIGHT_Y, 1.0],
		# triggers: right = urge on / gallop, left = ease off
		"spur": [JOY_AXIS_TRIGGER_RIGHT, 1.0], "slow": [JOY_AXIS_TRIGGER_LEFT, 1.0],
	}
	for a in keys.keys():
		if not InputMap.has_action(a):
			InputMap.add_action(a, 0.2)
		for k in keys[a]:
			var e := InputEventKey.new()
			e.physical_keycode = k
			InputMap.action_add_event(a, e)
	for a in pads.keys():
		for b in pads[a]:
			var e := InputEventJoypadButton.new()
			e.device = -1   # any controller: Bluetooth pads often connect as #1, #2...
			e.button_index = b
			InputMap.action_add_event(a, e)
	for a in axes.keys():
		var e := InputEventJoypadMotion.new()
		e.device = -1
		e.axis = axes[a][0]
		e.axis_value = axes[a][1]
		InputMap.action_add_event(a, e)
