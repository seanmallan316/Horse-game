class_name Rider
extends Node3D
## The rider in the saddle. The Mixamo-rigged cowboy is posed procedurally:
## seated with legs around the barrel, hands on the reins, leaning forward and
## rising out of the saddle at speed, and absorbing the horse's motion with a
## soft spring so the upper body stays calm while the horse moves beneath.

const MODEL_PATH := "res://assets/models/rider/cowboy.glb"
const HEIGHT := 1.78

var horse: Horse
var model: Node3D
var skeleton: Skeleton3D
var saddle: MeshInstance3D
var reins: MeshInstance3D
var _im: ImmediateMesh

var bone := {}
var _order: Array[int] = []
var _rest_local: Array[Quaternion] = []
var ax_left := Vector3.RIGHT
var ax_up := Vector3.UP
var ax_fwd := Vector3.BACK

var _spring_y := 0.0
var _spring_v := 0.0
var _lean := 0.0
var _rise := 0.0
var _last_saddle := Vector3.ZERO
var _phase := 0.0
var standing := false   # NPC on foot instead of a rider
var _seat_off := -1.0
var _jump := 0.0   # spine line -> top of the back, measured from the mesh


func _ready() -> void:
	var scene: PackedScene = load(MODEL_PATH)
	model = scene.instantiate()
	add_child(model)
	skeleton = model.find_children("*", "Skeleton3D", true, false)[0]
	for ap in model.find_children("*", "AnimationPlayer", true, false):
		(ap as AnimationPlayer).stop()
	for i in skeleton.get_bone_count():
		var n := skeleton.get_bone_name(i)
		var clean := n.replace("mixamorig_", "")
		var us := clean.rfind("_")
		if us > 0 and clean.substr(us + 1).is_valid_int():
			clean = clean.substr(0, us)
		bone[clean] = i
	skeleton.reset_bone_poses()
	var n := skeleton.get_bone_count()
	_rest_local.resize(n)
	var depth := {}
	for i in n:
		_rest_local[i] = skeleton.get_bone_pose_rotation(i)
		var d := 0
		var p := skeleton.get_bone_parent(i)
		while p >= 0:
			d += 1
			p = skeleton.get_bone_parent(p)
		depth[i] = d
		_order.append(i)
	_order.sort_custom(func(a, b): return depth[a] < depth[b])
	var hips := skeleton.get_bone_global_rest(bone["Hips"]).origin
	var head := skeleton.get_bone_global_rest(bone["Head"]).origin
	ax_up = (head - hips).normalized()
	ax_left = (skeleton.get_bone_global_rest(bone["LeftUpLeg"]).origin - skeleton.get_bone_global_rest(bone["RightUpLeg"]).origin).normalized()
	ax_left = (ax_left - ax_up * ax_left.dot(ax_up)).normalized()
	ax_fwd = ax_left.cross(ax_up).normalized()

	# scale and orient: model faces +Z in its own frame, we want it facing -Z;
	# place the hips at this node's origin.
	model.transform = Transform3D.IDENTITY
	var top := _to_model(skeleton.get_bone_global_rest(bone["HeadTop_End"]).origin) if bone.has("HeadTop_End") else _to_model(head)
	var toe := _to_model(skeleton.get_bone_global_rest(bone["LeftToe_End"]).origin)
	var s := HEIGHT / maxf(top.y - toe.y, 0.01)
	var hip_m := _to_model(hips)
	var b := Basis(Vector3.UP, PI).scaled(Vector3.ONE * s)
	model.transform = Transform3D(b, -(b * hip_m))

	if standing:
		model.position.y += HEIGHT * 0.53
		_pose_standing()
		return
	saddle = MeshInstance3D.new()
	saddle.mesh = MeshFactory.saddle()
	var sm := StandardMaterial3D.new()
	sm.vertex_color_use_as_albedo = true
	sm.albedo_color = Color(0.42, 0.3, 0.22)   # oiled saddle leather
	sm.roughness = 0.62
	sm.rim_enabled = true
	sm.rim = 0.15
	saddle.material_override = sm
	add_child(saddle)

	_im = ImmediateMesh.new()
	reins = MeshInstance3D.new()
	reins.mesh = _im
	var rm := StandardMaterial3D.new()
	rm.albedo_color = Color(0.09, 0.05, 0.03)
	rm.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	reins.material_override = rm
	reins.top_level = true
	reins.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	add_child(reins)


func _to_model(p_skel: Vector3) -> Vector3:
	var t := skeleton.transform
	var n: Node = skeleton.get_parent()
	while n != model and n is Node3D:
		t = (n as Node3D).transform * t
		n = n.get_parent()
	return t * p_skel


func _pose_standing() -> void:
	var a := {}
	for side in ["Left", "Right"]:
		var sgn := 1.0 if side == "Left" else -1.0
		a[side + "Arm"] = [[ax_fwd, -sgn * 1.3], [ax_left, -0.1]]
		a[side + "ForeArm"] = [[ax_left, -0.25]]
	a["Spine2"] = [[ax_left, 0.05]]
	_apply(a)


func _process(delta: float) -> void:
	if standing:
		return
	if horse == null or horse.rig == null or horse.rig.skeleton == null:
		return
	var rig := horse.rig
	# saddle point: just behind the withers on the horse's back
	var spine := rig.bone_world("Spine_02").origin
	var withers := rig.bone_world("Spine_03").origin
	var seat_point := spine.lerp(withers, 0.35)
	var hb := rig.global_transform.basis * Basis(Vector3.RIGHT, rig.slope_pitch) * Basis(Vector3.FORWARD, rig.lean)
	hb = hb.orthonormalized()
	if _seat_off < 0.0:
		var rest_seat := rig.bone_rest_position("Spine_02").lerp(rig.bone_rest_position("Spine_03"), 0.35)
		_seat_off = rig.back_top(rest_seat.z) - rest_seat.y
	var seat := seat_point + hb.y * (_seat_off + 0.06)
	# spring: the rider soaks up the horse's vertical motion
	var dy := 0.0
	if _last_saddle != Vector3.ZERO and delta > 0.0:
		dy = (seat.y - _last_saddle.y)
	_last_saddle = seat
	_spring_v += (-_spring_y * 160.0 - _spring_v * 18.0) * delta - dy / maxf(delta, 0.001) * 0.0
	_spring_y += _spring_v * delta
	var sp := absf(horse.speed)
	var gallop := clampf((sp - 7.0) / 5.0, 0.0, 1.0)
	_rise = lerpf(_rise, gallop * 0.11, 1.0 - exp(-4.0 * delta))
	_phase += HorseGait.freq_for_speed(horse.speed) * delta
	var post := 0.0
	if sp > 3.0 and sp < 6.5:
		post = maxf(0.0, sin(_phase * TAU)) * 0.06   # rising trot
	saddle.global_transform = Transform3D(hb, seat - hb.y * 0.05)
	global_transform = Transform3D(hb, seat + hb.y * (0.06 + _rise + post))
	_pose(delta, sp, gallop)
	_draw_reins(rig)


func _pose(delta: float, sp: float, gallop: float) -> void:
	var lean_target := 0.05 + clampf(sp / 14.0, 0.0, 1.0) * 0.16 + gallop * 0.12
	if horse.flying:
		lean_target = 0.35
	if horse.rig.is_rearing():
		lean_target = 0.55
	_lean = lerpf(_lean, lean_target, 1.0 - exp(-3.0 * delta))
	var turn := clampf(horse.rig.turn_rate * 0.3, -0.35, 0.35)
	var t := Time.get_ticks_msec() / 1000.0
	var a := {}   # clean name -> [axis, angle] list
	var jump := 0.0
	if horse.rig.tree:
		jump = 1.0 if bool(horse.rig.tree.get("parameters/jump/active")) else 0.0
	_jump = lerpf(_jump, jump, 1.0 - exp(-8.0 * delta))
	a["Hips"] = [[ax_left, _lean * 0.6 + _jump * 0.35], [ax_fwd, -turn * 0.5]]
	a["Spine"] = [[ax_left, _lean * 0.2], [ax_up, turn * 0.3]]
	a["Spine1"] = [[ax_left, _lean * 0.15], [ax_up, turn * 0.3]]
	a["Spine2"] = [[ax_left, _lean * 0.05 + 0.01 * sin(t * 1.3)]]
	a["Neck"] = [[ax_left, -_lean * 0.5], [ax_up, turn * 0.4]]
	a["Head"] = [[ax_left, -_lean * 0.45], [ax_up, turn * 0.5]]
	var stir := gallop * 0.25
	for side in ["Left", "Right"]:
		var sgn := 1.0 if side == "Left" else -1.0
		# classic seat: thigh angled down along the barrel, lower leg hanging
		# so the heel sits under the hip, heel down in the stirrup
		a[side + "UpLeg"] = [[ax_fwd, sgn * 0.5], [ax_left, -0.62 - stir * 0.35]]
		a[side + "Leg"] = [[ax_left, 0.78 + stir], [ax_fwd, -sgn * 0.22]]
		a[side + "Foot"] = [[ax_left, -0.12]]
		var lean_total := _lean * 1.0 + _jump * 0.35
		var ik := _arm_ik(side, sgn, lean_total, t)
		if not ik.is_empty():
			a[side + "Arm"] = ik[0]
			a[side + "ForeArm"] = ik[1]
		else:
			a[side + "Arm"] = [[ax_fwd, -sgn * 1.2], [ax_left, -0.3 - _lean * 0.4]]
			a[side + "ForeArm"] = [[ax_left, -1.25], [ax_up, -sgn * 0.5]]
		a[side + "Hand"] = [[ax_left, 0.35], [ax_fwd, sgn * 0.2]]
		for f in ["Index", "Middle", "Ring"]:
			for j in [1, 2, 3]:
				a[side + "Hand" + f + str(j)] = [[ax_fwd, -sgn * 0.75]]
		a[side + "HandThumb2"] = [[ax_fwd, -sgn * 0.3]]
	_apply(a)


## Two-bone IK for an arm: the hand goes to the reins just above the withers,
## the elbow bends down, back and slightly out. Returns absolute global
## rotations (skeleton space) for the upper arm and the forearm.
func _arm_ik(side: String, sgn: float, lean: float, t: float) -> Array:
	var ia: int = bone.get(side + "Arm", -1)
	var ifo: int = bone.get(side + "ForeArm", -1)
	var ih: int = bone.get(side + "Hand", -1)
	if ia < 0 or ifo < 0 or ih < 0:
		return []
	var ra := skeleton.get_bone_global_rest(ia)
	var rf := skeleton.get_bone_global_rest(ifo)
	var rh := skeleton.get_bone_global_rest(ih)
	var hips := skeleton.get_bone_global_rest(bone["Hips"]).origin
	var body := (skeleton.get_bone_global_rest(bone["Head"]).origin - hips).length()
	# shoulder follows the torso lean around the hips
	var lq := Quaternion(ax_left, lean)
	var sh := hips + lq * (ra.origin - hips)
	var bob := sin(t * 2.0) * 0.01 * body
	var target := hips + ax_fwd * 0.62 * body + ax_up * (0.42 * body + bob) + ax_left * sgn * 0.11 * body
	var la := ra.origin.distance_to(rf.origin)
	var lb := rf.origin.distance_to(rh.origin)
	var to := target - sh
	var dist := clampf(to.length(), absf(la - lb) + 0.001, (la + lb) * 0.985)
	var dir := to.normalized()
	var pole := (-ax_up * 0.7 - ax_fwd * 0.3 + ax_left * sgn * 0.55).normalized()
	pole = (pole - dir * pole.dot(dir)).normalized()
	var cos_a := clampf((la * la + dist * dist - lb * lb) / (2.0 * la * dist), -1.0, 1.0)
	var elbow := sh + (dir * cos_a + pole * sqrt(1.0 - cos_a * cos_a)) * la
	var hand := sh + dir * dist
	var u0 := (rf.origin - ra.origin).normalized()
	var f0 := (rh.origin - rf.origin).normalized()
	var u1 := (elbow - sh).normalized()
	var f1 := (hand - elbow).normalized()
	var qa := Quaternion(u0, u1) * ra.basis.get_rotation_quaternion()
	# forearm: carry the upper-arm swing, then swing the forearm itself
	var f_after := Quaternion(u0, u1) * f0
	var qf := Quaternion(f_after, f1) * Quaternion(u0, u1) * rf.basis.get_rotation_quaternion()
	return [qa.normalized(), qf.normalized()]


func _apply(a: Dictionary) -> void:
	var g := {}
	for i in _order:
		var p := skeleton.get_bone_parent(i)
		var pg: Quaternion = g[p] if p >= 0 else Quaternion()
		var gi: Quaternion = pg * _rest_local[i]
		var name := _clean(i)
		if a.has(name) and a[name] is Quaternion:
			gi = a[name]
		elif a.has(name):
			var d := Quaternion()
			for e in a[name]:
				d = Quaternion(e[0], e[1]) * d
			gi = d * gi
		g[i] = gi
		if a.has(name):
			skeleton.set_bone_pose_rotation(i, (pg.inverse() * gi).normalized())
		elif p >= 0 and g.has(p):
			pass


var _clean_cache := {}
func _clean(i: int) -> String:
	if _clean_cache.is_empty():
		for k in bone.keys():
			_clean_cache[bone[k]] = k
	return _clean_cache.get(i, "")


func _draw_reins(rig: HorseRig) -> void:
	_im.clear_surfaces()
	if not bone.has("LeftHand") or not rig.bone.has("Head"):
		return
	var head := rig.bone_world("Head")
	var nose := rig.bone_world("Head_end").origin
	var bit := head.origin.lerp(nose, 0.75)
	var lh := (skeleton.global_transform * skeleton.get_bone_global_pose(bone["LeftHand"])).origin
	var rh := (skeleton.global_transform * skeleton.get_bone_global_pose(bone["RightHand"])).origin
	var side := rig.global_transform.basis.x.normalized() * 0.09
	_im.surface_begin(Mesh.PRIMITIVE_LINES)
	for pair in [[lh, bit - side], [rh, bit + side]]:
		var a: Vector3 = pair[0]
		var b: Vector3 = pair[1]
		var prev := a
		for k in range(1, 9):
			var t := k / 8.0
			var pt := a.lerp(b, t) + Vector3(0, -sin(t * PI) * 0.08, 0)
			_im.surface_add_vertex(prev)
			_im.surface_add_vertex(pt)
			prev = pt
	_im.surface_end()
