class_name CameraRig
extends Node3D
## Third-person orbit camera. Low and wide like a film camera tracking a horse:
## swings back behind the rider when moving, widens its field of view at the
## gallop, never dips under the ground. Supports mouse, right stick and touch.

var target: Node3D
var camera: Camera3D
var yaw := 0.0
var pitch := -0.12
var distance := 6.2
var sensitivity := 0.0032
var recenter_delay := 1.4
var cinematic := false        # slow orbit used on the title screen
var shake := 0.0

var _since_input := 10.0
var _focus := Vector3.ZERO
var _fov := 68.0
var touch_look := Vector2.ZERO  # set by TouchControls


func _ready() -> void:
	camera = Camera3D.new()
	camera.near = 0.15
	camera.far = 7000.0
	camera.fov = _fov
	add_child(camera)
	camera.current = true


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
	elif _since_input > recenter_delay and sp > 1.0 and h:
		# swing back behind the horse
		var behind := h.heading
		var k := 1.0 - exp(-delta * clampf(sp / 6.0, 0.4, 2.0))
		yaw = lerp_angle(yaw, behind, k)
		pitch = lerpf(pitch, -0.1 if not h.flying else -0.25, k * 0.5)

	var tp := target.global_position + Vector3(0, 1.75, 0)
	_focus = tp if _focus == Vector3.ZERO else _focus.lerp(tp, 1.0 - exp(-delta * 10.0))
	var dist := distance + clampf(sp / 14.0, 0.0, 1.0) * 1.6
	if h and h.flying:
		dist += 3.0
	var dir := Vector3(sin(yaw) * cos(pitch), -sin(pitch), cos(yaw) * cos(pitch))
	var pos := _focus + dir * dist
	# keep above terrain (raise and pull in)
	var gh := WorldGen.height(pos.x, pos.z) + 0.6
	if pos.y < gh:
		pos.y = gh
	global_position = pos
	if shake > 0.0:
		global_position += Vector3(randf_range(-1, 1), randf_range(-1, 1), randf_range(-1, 1)) * shake * 0.05
		shake = maxf(shake - delta * 3.0, 0.0)
	look_at(_focus + Vector3(0, -0.15, 0), Vector3.UP)
	var want_fov := 66.0 + clampf((sp - 6.0) / 8.0, 0.0, 1.0) * 10.0
	_fov = lerpf(_fov, want_fov, 1.0 - exp(-delta * 2.0))
	camera.fov = _fov


func snap_behind() -> void:
	if target is Horse:
		yaw = (target as Horse).heading
	_focus = Vector3.ZERO
