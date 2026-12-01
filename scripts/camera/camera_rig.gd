class_name CameraRig
extends Node3D
## Third-person orbit camera with film-camera feel.
##  - low and wide, swings back behind the rider while moving
##  - "trauma" shake from hoofbeats at the gallop and from landings
##  - slow handheld drift so the frame never looks locked off
##  - falls back as the horse surges forward, pushes in when it slows
##  - looks a little ahead into turns, punches the field of view on a spur
##  - never dips under the ground

var target: Node3D
var camera: Camera3D
var yaw := 0.0
var pitch := -0.12
var distance := 6.2
var sensitivity := 0.0032
var recenter_delay := 1.4
var cinematic := false        # slow orbit used on the title screen
var shake := 0.0              # legacy direct shake
var trauma := 0.0             # 0..1, decays; shake = trauma^2
var touch_look := Vector2.ZERO  # set by TouchControls
## 0 chase, 1 low side tracking (like the reference footage), 2 front tracking, 3 wide
var mode := 0
const MODE_NAMES := ["Chase camera", "Side tracking camera", "Front tracking camera", "Wide camera"]
const MODE_YAW := [0.0, PI * 0.5, PI * 0.88, PI * 0.25]
const MODE_PITCH := [-0.1, 0.02, 0.0, -0.22]
const MODE_DIST := [0.0, 1.5, 0.5, 9.0]

var _since_input := 10.0
var _focus := Vector3.ZERO
var _fov := 68.0
var _fov_punch := 0.0
var _lag := 0.0
var _prev_speed := 0.0
var _ahead := 0.0
var _t := 0.0
var _noise := FastNoiseLite.new()


func _ready() -> void:
	physics_interpolation_mode = Node.PHYSICS_INTERPOLATION_MODE_OFF
	camera = Camera3D.new()
	camera.near = 0.15
	camera.far = 7000.0
	camera.fov = _fov
	add_child(camera)
	camera.current = true
	_noise.frequency = 0.6
	_noise.fractal_octaves = 2


func add_trauma(amount: float) -> void:
	trauma = clampf(trauma + amount, 0.0, 1.0)
	_rumble(clampf(amount * 0.8, 0.0, 0.6), clampf(amount * 1.2, 0.0, 1.0), 0.12 + amount * 0.25)


func punch_fov(amount: float) -> void:
	_fov_punch = maxf(_fov_punch, amount)
	_rumble(0.15, 0.35, 0.15)


## Controller rumble on every connected pad (ignored where unsupported).
func _rumble(weak: float, strong: float, secs: float) -> void:
	if not Game.pad or Game.state == "title":
		return
	for d in Input.get_connected_joypads():
		Input.start_joy_vibration(d, weak, strong, secs)


func _unhandled_input(e: InputEvent) -> void:
	if e is InputEventMouseMotion and Input.mouse_mode == Input.MOUSE_MODE_CAPTURED:
		yaw -= e.relative.x * sensitivity
		pitch = clampf(pitch - e.relative.y * sensitivity, -1.1, 0.5)
		_since_input = 0.0
	elif e is InputEventMouseButton and e.pressed:
		if e.button_index == MOUSE_BUTTON_WHEEL_UP:
			distance = clampf(distance - 0.5, 3.0, 14.0)
		elif e.button_index == MOUSE_BUTTON_WHEEL_DOWN:
			distance = clampf(distance + 0.5, 3.0, 14.0)


func _process(delta: float) -> void:
	if target == null:
		return
	_t += delta
	var look := Input.get_vector("look_left", "look_right", "look_up", "look_down") + touch_look
	if look.length() > 0.1:
		yaw -= look.x * 2.4 * delta
		pitch = clampf(pitch - look.y * 1.6 * delta, -1.1, 0.5)
		_since_input = 0.0
	touch_look = Vector2.ZERO
	_since_input += delta

	var h := target as Horse
	var sp := absf(h.speed) if h else 0.0
	if cinematic:
		yaw += delta * 0.08
	elif _since_input > recenter_delay and (sp > 1.0 or mode > 0) and h:
		var behind: float = h.heading + MODE_YAW[mode]
		var k := 1.0 - exp(-delta * clampf(sp / 6.0, 0.4, 2.0) * (2.0 if mode > 0 else 1.0))
		yaw = lerp_angle(yaw, behind, k)
		pitch = lerpf(pitch, (-0.25 if h.flying else MODE_PITCH[mode]), k * 0.5)

	# surge / brake: camera falls back as the horse accelerates
	var acc := (sp - _prev_speed) / maxf(delta, 0.001)
	_prev_speed = sp
	_lag = lerpf(_lag, clampf(acc * 0.12, -0.8, 1.4), 1.0 - exp(-3.0 * delta))
	# look into turns
	if h:
		_ahead = lerpf(_ahead, clampf(h._turn_rate * 0.35, -0.5, 0.5), 1.0 - exp(-2.5 * delta))

	var tp := target.global_position + Vector3(0, 1.75 if mode != 1 else 1.3, 0)
	_focus = tp if _focus == Vector3.ZERO else _focus.lerp(tp, 1.0 - exp(-delta * 10.0))
	var dist: float = distance + clampf(sp / 14.0, 0.0, 1.0) * 1.6 + _lag + MODE_DIST[mode]
	if h and h.flying:
		dist += 3.0
	var dir := Vector3(sin(yaw) * cos(pitch), -sin(pitch), cos(yaw) * cos(pitch))
	var pos: Vector3 = _focus + dir * dist
	var gh := WorldGen.height(pos.x, pos.z) + 0.6
	if pos.y < gh:
		pos.y = gh
	global_position = pos
	var side := Vector3(cos(yaw), 0.0, -sin(yaw))
	look_at(_focus + Vector3(0, -0.15, 0) - side * _ahead * 1.5, Vector3.UP)

	# handheld drift + trauma shake (applied to the camera, not the rig)
	trauma = maxf(trauma - delta * 1.6, 0.0)
	shake = maxf(shake - delta * 3.0, 0.0)
	var s := trauma * trauma + shake * 0.2
	var hand := 0.006 + clampf(sp / 14.0, 0.0, 1.0) * 0.006
	if cinematic:
		hand = 0.004
	var n1 := _noise.get_noise_2d(_t * 40.0, 0.0)
	var n2 := _noise.get_noise_2d(0.0, _t * 40.0)
	var n3 := _noise.get_noise_2d(_t * 40.0, 100.0)
	var h1 := _noise.get_noise_2d(_t * 2.0, 50.0)
	var h2 := _noise.get_noise_2d(50.0, _t * 2.0)
	camera.rotation = Vector3(n1 * s * 0.05 + h1 * hand, n2 * s * 0.05 + h2 * hand, n3 * s * 0.04)
	camera.position = Vector3(n2, n1, 0.0) * s * 0.08

	var want_fov := 66.0 + clampf((sp - 6.0) / 8.0, 0.0, 1.0) * 10.0 + _fov_punch
	_fov_punch = maxf(_fov_punch - delta * 8.0, 0.0)
	_fov = lerpf(_fov, want_fov, 1.0 - exp(-delta * 3.0))
	camera.fov = _fov


func cycle_mode() -> String:
	mode = (mode + 1) % MODE_NAMES.size()
	_since_input = 10.0
	return MODE_NAMES[mode]


func snap_behind() -> void:
	if target is Horse:
		yaw = (target as Horse).heading
	_focus = Vector3.ZERO
