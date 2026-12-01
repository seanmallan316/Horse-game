class_name HorseLookModifier
extends SkeletonModifier3D
## Procedural layer applied after the AnimationTree each frame:
## the head and neck turn into corners, the tail swings on a spring with the
## horse's motion, and the ears flick now and then.

var rig: HorseRig
var _tail_yaw := 0.0
var _tail_yaw_v := 0.0
var _tail_pitch := 0.0
var _tail_pitch_v := 0.0
var _ear_t := 0.0
var _ear_target := 0.0
var _ear := 0.0
var _neck_yaw := 0.0
var look_yaw := 0.0   # extra head turn requested by gameplay (look at something)


func _process_modification_with_delta(delta: float) -> void:
	if rig == null or delta <= 0.0:
		return
	var sk := get_skeleton()
	# neck follows the turn
	var want := clampf(rig.turn_rate * 0.28 + look_yaw, -0.6, 0.6)
	_neck_yaw = lerpf(_neck_yaw, want, 1.0 - exp(-6.0 * delta))
	_rot(sk, "Neck_01", rig.axis_up, _neck_yaw * 0.45)
	_rot(sk, "Neck_02", rig.axis_up, _neck_yaw * 0.35)
	_rot(sk, "Head", rig.axis_up, _neck_yaw * 0.3)

	# tail: damped spring driven by turning and vertical bounce
	var target_yaw := -rig.turn_rate * 0.35
	_tail_yaw_v += ((target_yaw - _tail_yaw) * 40.0 - _tail_yaw_v * 7.0) * delta
	_tail_yaw += _tail_yaw_v * delta
	var target_pitch := -clampf(absf(rig.speed) / 14.0, 0.0, 1.0) * 0.35
	_tail_pitch_v += ((target_pitch - _tail_pitch) * 30.0 - _tail_pitch_v * 6.0) * delta
	_tail_pitch += _tail_pitch_v * delta
	for t in [["Tail_01", 0.4], ["Tail_02", 0.3], ["Tail_03", 0.3]]:
		_rot(sk, t[0], rig.axis_up, _tail_yaw * t[1])
		_rot(sk, t[0], rig.axis_lat, _tail_pitch * t[1])

	# ear flicks
	_ear_t -= delta
	if _ear_t <= 0.0:
		_ear_t = randf_range(1.5, 5.0)
		_ear_target = randf_range(-0.35, 0.25)
	_ear = lerpf(_ear, _ear_target, 1.0 - exp(-10.0 * delta))
	_rot(sk, "Ear_01.L", rig.axis_lat, _ear)
	_rot(sk, "Ear_01.R", rig.axis_lat, _ear * 0.7)


func _rot(sk: Skeleton3D, name: String, axis_skel: Vector3, angle: float) -> void:
	if not rig.bone.has(name) or absf(angle) < 0.0001:
		return
	var i: int = rig.bone[name]
	var g := sk.get_bone_global_pose(i).basis.get_rotation_quaternion()
	var local_axis := (g.inverse() * axis_skel).normalized()
	sk.set_bone_pose_rotation(i, sk.get_bone_pose_rotation(i) * Quaternion(local_axis, angle))
