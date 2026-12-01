class_name HorseLookModifier
extends SkeletonModifier3D
## Procedural layer applied after the AnimationTree each frame:
##  - hoof planting: a two-bone IK pass per leg lets every hoof that is on the
##    ground meet the real terrain (slopes, bumps) instead of floating or sinking
##  - the head and neck turn into corners and steady themselves at speed
##  - the tail is a damped spring driven by turning, bounce and wind
##  - the ears flick now and then and pin back at the gallop

var rig: HorseRig
var ik_enabled := true
var _tail_yaw := 0.0
var _tail_yaw_v := 0.0
var _tail_pitch := 0.0
var _tail_pitch_v := 0.0
var _ear_t := 0.0
var _ear_target := 0.0
var _ear := 0.0
var _neck_yaw := 0.0
var _prev_body_y := 0.0
var _body_vy := 0.0
var look_yaw := 0.0   # extra head turn requested by gameplay (look at something)
var _shake_t := randf_range(15.0, 35.0)
var _shake := 0.0
var _breath_ph := 0.0

const LEGS := [
	["F_Thigh_02.L", "F_Shin.L", "F_Ankle.L", "F_Foot.L_end"],
	["F_Thigh_02.R", "F_Shin.R", "F_Ankle.R", "F_Foot.R_end"],
	["B_Tigh_02.L", "B_Shin.L", "B_Ankle.L", "B_Foot.L_end"],
	["B_Tigh_02.R", "B_Shin.R", "B_Ankle.R", "B_Foot.R_end"],
]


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
	# now and then, a full shake of the head and neck (flies, mane, habit)
	if absf(rig.speed) < 0.5:
		_shake_t -= delta
		if _shake_t <= 0.0:
			_shake_t = randf_range(18.0, 40.0)
			_shake = 1.0
	if _shake > 0.0:
		_shake = maxf(_shake - delta * 1.1, 0.0)
		var wob := sin((1.0 - _shake) * 38.0) * _shake * _shake * 0.35
		_rot(sk, "Neck_02", rig.axis_fwd, wob * 0.6)
		_rot(sk, "Head", rig.axis_fwd, wob)
		_rot(sk, "Head", rig.axis_up, wob * 0.4)

	# tail: damped spring driven by turning, vertical bounce and speed
	var by := rig.model.global_position.y
	var vy := (by - _prev_body_y) / delta if _prev_body_y != 0.0 else 0.0
	_prev_body_y = by
	_body_vy = lerpf(_body_vy, clampf(vy, -6.0, 6.0), 0.5)
	var target_yaw := -rig.turn_rate * 0.35 + sin(Time.get_ticks_msec() * 0.0011) * 0.06
	_tail_yaw_v += ((target_yaw - _tail_yaw) * 40.0 - _tail_yaw_v * 7.0) * delta
	_tail_yaw += _tail_yaw_v * delta
	var target_pitch := -clampf(absf(rig.speed) / 14.0, 0.0, 1.0) * 0.35
	_tail_pitch_v += ((target_pitch - _tail_pitch) * 30.0 - _tail_pitch_v * 5.0) * delta + _body_vy * 0.9 * delta
	_tail_pitch += _tail_pitch_v * delta
	for t in [["Tail_01", 0.4], ["Tail_02", 0.3], ["Tail_03", 0.3], ["Tail_04", 0.2]]:
		_rot(sk, t[0], rig.axis_up, _tail_yaw * t[1])
		_rot(sk, t[0], rig.axis_lat, _tail_pitch * t[1])

	# ears: flick at rest, pinned back at a flat-out gallop
	_ear_t -= delta
	if _ear_t <= 0.0:
		_ear_t = randf_range(1.5, 5.0)
		_ear_target = randf_range(-0.35, 0.25)
	var gallop := clampf((absf(rig.speed) - 9.0) / 5.0, 0.0, 1.0)
	_ear = lerpf(_ear, lerpf(_ear_target, -0.55, gallop), 1.0 - exp(-10.0 * delta))
	_rot(sk, "Ear_01.L", rig.axis_lat, _ear)
	_rot(sk, "Ear_01.R", rig.axis_lat, _ear * 0.8)

	# visible breathing: the barrel swells, faster and deeper after hard work
	var effort := rig.effort
	_breath_ph += delta * lerpf(0.25, 1.1, effort) * TAU
	if rig.bone.has("Spine_02") and absf(rig.speed) < 6.0:
		var amp := lerpf(0.012, 0.035, effort)
		var sc := 1.0 + maxf(sin(_breath_ph), -0.4) * amp
		var bi: int = rig.bone["Spine_02"]
		sk.set_bone_pose_scale(bi, Vector3(sc, sc, sc))

	if ik_enabled and rig.grounded and not rig.flying:
		for l in 4:
			_plant(sk, l)


## Moves the end of a leg chain so a hoof that is meant to be on the ground
## touches the terrain under it. Weighted by how "planted" the animation has it.
func _plant(sk: Skeleton3D, l: int) -> void:
	var names: Array = LEGS[l]
	for n in names:
		if not rig.bone.has(n):
			return
	var iu: int = rig.bone[names[0]]
	var il: int = rig.bone[names[1]]
	var ie: int = rig.bone[names[2]]
	var it: int = rig.bone[names[3]]
	var xf := sk.global_transform
	var tip_w := xf * sk.get_bone_global_pose(it).origin
	var lift := rig.anim_lift(l, tip_w)
	var w := 1.0 - smoothstep(0.05, 0.2, lift)
	if w <= 0.01:
		return
	var ground := WorldGen.height(tip_w.x, tip_w.z)
	var e := clampf((ground - tip_w.y) * w, -0.3, 0.3)
	if absf(e) < 0.004:
		return
	var gu := sk.get_bone_global_pose(iu)
	var gl := sk.get_bone_global_pose(il)
	var ge := sk.get_bone_global_pose(ie)
	var a := gu.origin
	var b := gl.origin
	var c := ge.origin
	var t := c + xf.basis.inverse() * Vector3(0.0, e, 0.0)
	var l1 := a.distance_to(b)
	var l2 := b.distance_to(c)
	var d := clampf(a.distance_to(t), absf(l1 - l2) + 0.001, l1 + l2 - 0.001)
	var n := (b - a).cross(c - b)
	if n.length_squared() < 1e-8:
		n = rig.axis_lat
	n = n.normalized()
	var dir := (t - a).normalized()
	var alpha := acos(clampf((l1 * l1 + d * d - l2 * l2) / (2.0 * l1 * d), -1.0, 1.0))
	var b1 := a + dir.rotated(n, alpha) * l1
	var b2 := a + dir.rotated(n, -alpha) * l1
	var nb := b1 if b1.distance_squared_to(b) < b2.distance_squared_to(b) else b2
	var q1 := Quaternion((b - a).normalized(), (nb - a).normalized())
	var c_after := nb + q1 * (c - b)
	var q2 := Quaternion((c_after - nb).normalized(), (t - nb).normalized())
	var pu := sk.get_bone_parent(iu)
	var pq := sk.get_bone_global_pose(pu).basis.get_rotation_quaternion() if pu >= 0 else Quaternion()
	var gu_q := gu.basis.get_rotation_quaternion()
	var gl_q := gl.basis.get_rotation_quaternion()
	var nu_q := q1 * gu_q
	var nl_q := q2 * q1 * gl_q
	sk.set_bone_pose_rotation(iu, (pq.inverse() * nu_q).normalized())
	sk.set_bone_pose_rotation(il, (nu_q.inverse() * nl_q).normalized())


func _rot(sk: Skeleton3D, name: String, axis_skel: Vector3, angle: float) -> void:
	if not rig.bone.has(name) or absf(angle) < 0.0001:
		return
	var i: int = rig.bone[name]
	var g := sk.get_bone_global_pose(i).basis.get_rotation_quaternion()
	var local_axis := (g.inverse() * axis_skel).normalized()
	sk.set_bone_pose_rotation(i, sk.get_bone_pose_rotation(i) * Quaternion(local_axis, angle))
