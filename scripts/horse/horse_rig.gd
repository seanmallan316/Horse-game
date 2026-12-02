class_name HorseRig
extends Node3D
## Visual horse: loads the rigged model, gives it a unique coat, bakes the gait
## clips (see HorseGait), drives them through an AnimationTree and adds a small
## procedural layer on top (head turns into corners, tail spring, ear flicks).
##
## Coordinate frame of this node: horse faces -Z, +Y up, hooves at y = 0,
## midway between front and hind hooves at z = 0. Units are metres.

signal footstep(leg: int, world_pos: Vector3, strength: float)
signal wing_beat

const MODEL_PATH := "res://assets/models/horse/horse.glb"
## Photogrammetry horse rigged onto the same skeleton (tools/bake_hd_horse.gd).
const MODEL_HD := "res://assets/models/horse/horse_hd.scn"
var hd := false
const WITHERS_HEIGHT := 1.62   # metres at the withers (a 16 hand horse)
const HD_SCALE := 0.82
const ARMOR_MESH := "res://assets/models/horse/prismara_armor.res"
const ARMOR_SKIN := "res://assets/models/horse/prismara_armor_skin.res"
const COAT_SHADER := preload("res://shaders/coat.gdshader")
const HAIR_SHADER := preload("res://shaders/hair.gdshader")
const CRYSTAL_SHADER := preload("res://shaders/crystal.gdshader")

## Bones driven by baked clips. Every clip writes all of them so blends are clean.
const ANIMATED := [
	"Body_Control", "Bone", "Bone.001", "Spine_04", "Neck_01", "Neck_02", "Head",
	"Tail_01", "Tail_02", "Tail_03", "Tail_04",
	"F_Thigh_01.L", "F_Thigh_02.L", "F_Shin.L", "F_Ankle.L", "F_Foot.L",
	"F_Thigh_01.R", "F_Thigh_02.R", "F_Shin.R", "F_Ankle.R", "F_Foot.R",
	"B_Thigh_01.L", "B_Tigh_02.L", "B_Shin.L", "B_Ankle.L", "B_Foot.L",
	"B_Thigh_01.R", "B_Tigh_02.R", "B_Shin.R", "B_Ankle.R", "B_Foot.R",
]
const FEET := ["F_Foot.L", "F_Foot.R", "B_Foot.L", "B_Foot.R"]  # LF RF LH RH

var model: Node3D
var skeleton: Skeleton3D
var anim_player: AnimationPlayer
var tree: AnimationTree
var look: HorseLookModifier
var coat_mat: ShaderMaterial
var hair_mat: ShaderMaterial

var bone := {}                  # clean name -> index
var _order: Array[int] = []      # parents before children
var _base_local: Array[Quaternion] = []
var _base_pos: Array[Vector3] = []
var axis_lat := Vector3.RIGHT    # skeleton space, positive = hoof forward
var axis_up := Vector3.UP        # skeleton space
var units_per_m := 1.0

# animation state written by the Horse body every frame
var speed := 0.0                 # signed m/s along heading
var turn_rate := 0.0             # rad/s
var grounded := true
var flying := false
var lean := 0.0
var slope_pitch := 0.0
var slope_roll := 0.0
var accel_pitch := 0.0       # nose up while accelerating, down while braking
var impact := 0.0            # landing compression (metres), set by the body
var effort := 0.0            # 0 rested .. 1 blowing hard (drives breathing)
var _rest_tip: Array[Vector3] = []
var _u_m := Vector3.UP
var _scale_m := 1.0
var graze := 0.0
var _phase := 0.0
var _prev_leg_phase := [0.0, 0.0, 0.0, 0.0]
var _model_basis := Basis()
var _model_offset := Vector3.ZERO
var _crystal := false
var _topline: PackedVector2Array = PackedVector2Array()   # (z, y) samples of the back surface, rest pose

static var _anim_cache := {}     # shared baked clips (same rig for every horse)
static var _mesh_cache := {}     # subdivided meshes shared by every horse
const SHELLS := 5                # layers of mane/tail hair
const HAIR_SHELL := preload("res://shaders/hair_shell.gdshader")
var _shell_mats: Array[ShaderMaterial] = []


func _ready() -> void:
	if model == null:
		build()


func build() -> void:
	hd = ResourceLoader.exists(MODEL_HD) and not OS.has_environment("HORSE_LOWPOLY")
	var scene: PackedScene = load(MODEL_HD if hd else MODEL_PATH)
	model = scene.instantiate()
	add_child(model)
	skeleton = model.find_children("*", "Skeleton3D", true, false)[0]
	anim_player = model.find_children("*", "AnimationPlayer", true, false)[0]
	for i in skeleton.get_bone_count():
		var n := skeleton.get_bone_name(i)
		var clean := n
		var us := n.rfind("_")
		if us > 0 and n.substr(us + 1).is_valid_int():
			clean = n.substr(0, us)
		bone[clean] = i
	_capture_base_pose()
	_compute_axes()
	if not hd:
		_neutralize()   # the HD model's rest pose already is its natural stance
	_compute_frame()
	_setup_materials()
	_setup_animation()
	look = HorseLookModifier.new()
	look.rig = self
	skeleton.add_child(look)


## Base pose = rest pose, then straightened into a natural square stance.
func _capture_base_pose() -> void:
	anim_player.stop()
	skeleton.reset_bone_poses()
	var n := skeleton.get_bone_count()
	_base_local.resize(n)
	_base_pos.resize(n)
	for i in n:
		_base_local[i] = skeleton.get_bone_pose_rotation(i)
		_base_pos[i] = skeleton.get_bone_pose_position(i)
	# topological order
	var depth := {}
	for i in n:
		var d := 0
		var p := skeleton.get_bone_parent(i)
		while p >= 0:
			d += 1
			p = skeleton.get_bone_parent(p)
		depth[i] = d
	_order.clear()
	for i in n:
		_order.append(i)
	_order.sort_custom(func(a, b): return depth[a] < depth[b])


func _base_global(i: int) -> Transform3D:
	var t := Transform3D(Basis(_base_local[i]), _base_pos[i])
	var p := skeleton.get_bone_parent(i)
	while p >= 0:
		t = Transform3D(Basis(_base_local[p]), _base_pos[p]) * t
		p = skeleton.get_bone_parent(p)
	return t


var axis_fwd := Vector3.FORWARD  # skeleton space

## Works out which way the horse faces in skeleton space.
func _compute_axes() -> void:
	var neck := _base_global(bone["Neck_01"]).origin
	var croup := _base_global(bone["Root"]).origin
	var left := (_base_global(bone["F_Thigh_02.L"]).origin - _base_global(bone["F_Thigh_02.R"]).origin).normalized()
	var fwd := (neck - croup)
	if hd:
		# the scan stands with one foreleg ahead: the thigh-to-thigh line is
		# skewed, so take "up" from it but keep forward along the spine
		var up0 := fwd.cross(left).normalized()
		fwd = (fwd - up0 * fwd.dot(up0)).normalized()
		axis_fwd = fwd
		axis_up = up0
		axis_lat = (-axis_up).cross(fwd).normalized()
		return
	fwd = (fwd - left * fwd.dot(left)).normalized()
	axis_fwd = fwd
	axis_up = fwd.cross(left).normalized()
	axis_lat = (-axis_up).cross(fwd).normalized()   # down x forward: +angle swings hoof forward


## Standing segment angles (degrees from straight down, + = toward the head).
## Rig anatomy: F_Thigh_02 = shoulder->knee, F_Shin = cannon, F_Ankle = pastern,
## F_Foot = hoof; B_Tigh_02 = hip->hock, B_Shin = cannon, B_Ankle = pastern.
const STANCE := [
	["F_Thigh_02", "F_Shin", -4.0], ["F_Shin", "F_Ankle", 0.0], ["F_Ankle", "F_Foot", 38.0], ["F_Foot", "F_Foot_end", 50.0],
	["B_Tigh_02", "B_Shin", -14.0], ["B_Shin", "B_Ankle", -3.0], ["B_Ankle", "B_Foot", 38.0], ["B_Foot", "B_Foot_end", 50.0],
]
## Extra neutral angles about the lateral axis (neck carriage etc.).
const NEUTRAL := {"Neck_01": 0.32, "Head": -0.1}


func _neutralize() -> void:
	for side in [".L", ".R"]:
		for st in STANCE:
			var bn: String = st[0] + side
			var cn: String = st[1] + side
			if not bone.has(bn) or not bone.has(cn):
				continue
			var i: int = bone[bn]
			var gb := _base_global(i)
			var d := _base_global(bone[cn]).origin - gb.origin
			d -= axis_lat * d.dot(axis_lat)
			var cur := atan2(d.dot(axis_fwd), d.dot(-axis_up))
			var delta := deg_to_rad(st[2]) - cur
			_turn_base(i, delta)
	for n in NEUTRAL.keys():
		if bone.has(n):
			_turn_base(bone[n], NEUTRAL[n])


func _turn_base(i: int, angle: float) -> void:
	var p := skeleton.get_bone_parent(i)
	var pg := _base_global(p).basis.get_rotation_quaternion() if p >= 0 else Quaternion()
	var g := pg * _base_local[i]
	g = Quaternion(axis_lat, angle) * g
	_base_local[i] = (pg.inverse() * g).normalized()


## Fits the model into this node's metric frame.
func _compute_frame() -> void:
	var fwd := axis_fwd
	var up := axis_up

	# skeleton space -> model scene space
	model.transform = Transform3D.IDENTITY
	var sk := _skel_to_model()
	var f_m := (sk.basis * fwd)
	var u_m := (sk.basis * up).normalized()
	# withers height in model units
	var withers := sk * _base_global(bone["Spine_03"]).origin
	var lowest := INF
	var zsum := 0.0
	for fb in FEET:
		var tipn: String = fb + "_end" if bone.has(fb + "_end") else fb
		var fp := sk * _base_global(bone[tipn]).origin
		lowest = minf(lowest, fp.dot(u_m))
		zsum += fp.dot(f_m.normalized())
		_rest_tip.append(fp)
	var height_units := withers.dot(u_m) - lowest
	# the withers bone sits inside the body; on the HD scan the coat over it is
	# ~25% higher than on the old mesh, so scale it to a true 16-hand horse
	var s := WITHERS_HEIGHT * (HD_SCALE if hd else 1.0) / height_units
	units_per_m = 1.0 / (s * sk.basis.get_scale().x)
	# rotate so forward -> -Z and up -> +Y
	var src := Basis.looking_at(f_m.normalized(), u_m)   # local -Z -> horse forward
	var rot := src.inverse()
	_model_basis = rot.scaled(Vector3.ONE * s)
	_u_m = u_m
	_scale_m = s
	var mid_along := zsum / 4.0
	_model_offset = -(_model_basis * (f_m.normalized() * mid_along + u_m * lowest))
	model.transform = Transform3D(_model_basis, _model_offset)


func _skel_to_model() -> Transform3D:
	var t := skeleton.transform
	var n: Node = skeleton.get_parent()
	while n != model and n is Node3D:
		t = (n as Node3D).transform * t
		n = n.get_parent()
	return t


## How high (metres) the current animation lifts hoof `leg` above its standing
## position, ignoring terrain and body tilt. Used to decide which hooves to plant.
func anim_lift(leg: int, tip_world: Vector3) -> float:
	if leg >= _rest_tip.size():
		return 0.0
	var m_inv := model.global_transform.affine_inverse()
	var lm := m_inv * tip_world
	return (lm - _rest_tip[leg]).dot(_u_m) * _scale_m


## Bone rest position (base pose) in this node's metric frame.
func bone_rest_position(name: String) -> Vector3:
	return model.transform * _skel_to_model() * _base_global(bone[name]).origin


## Current bone transform in world space.
func bone_world(name: String) -> Transform3D:
	return skeleton.global_transform * skeleton.get_bone_global_pose(bone[name])


# --- pose solving used by the baker -------------------------------------------

## angles: clean bone name -> rotation (rad) about the lateral axis (accumulates
## down the chain). yaw: clean bone name -> rotation about the up axis.
## Returns {bone_index: local Quaternion} for every ANIMATED bone.
func solve(angles: Dictionary, yaw: Dictionary = {}) -> Dictionary:
	var g := {}
	var out := {}
	for i in _order:
		var p := skeleton.get_bone_parent(i)
		var pg: Quaternion = g[p] if p >= 0 else Quaternion()
		var gi: Quaternion = pg * _base_local[i]
		var name := _clean(i)
		var a: float = angles.get(name, 0.0)
		var y: float = yaw.get(name, 0.0)
		if a != 0.0 or y != 0.0:
			var d := Quaternion(axis_lat, a) * Quaternion(axis_up, y)
			gi = d * gi
		g[i] = gi
		out[i] = pg.inverse() * gi
	var res := {}
	for n in ANIMATED:
		if bone.has(n):
			res[bone[n]] = out[bone[n]]
	return res


var _clean_cache := {}
func _clean(i: int) -> String:
	if _clean_cache.is_empty():
		for k in bone.keys():
			_clean_cache[bone[k]] = k
	return _clean_cache.get(i, "")


## poses: Array of [ {bone: Quaternion}, bob_metres ] sampled evenly over anim.length.
func write_tracks(anim: Animation, poses: Array, samples: int) -> void:
	var skel_path := String(model.get_path_to(skeleton))
	var root_path := anim_player.get_node(anim_player.root_node).get_path_to(skeleton)
	var tracks := {}
	for n in ANIMATED:
		if not bone.has(n):
			continue
		var ti := anim.add_track(Animation.TYPE_ROTATION_3D)
		anim.track_set_path(ti, NodePath(String(root_path) + ":" + skeleton.get_bone_name(bone[n])))
		tracks[bone[n]] = ti
	var bc: int = bone["Body_Control"]
	var pt := anim.add_track(Animation.TYPE_POSITION_3D)
	anim.track_set_path(pt, NodePath(String(root_path) + ":" + skeleton.get_bone_name(bc)))
	for s in poses.size():
		var t := anim.length * s / samples
		if s == poses.size() - 1:
			t = anim.length
		var pose: Array = poses[s]
		for bi in tracks.keys():
			anim.rotation_track_insert_key(tracks[bi], t, pose[0][bi])
		var p_bc := skeleton.get_bone_parent(bc)
		var up_local := axis_up
		if p_bc >= 0:
			up_local = _base_global(p_bc).basis.inverse() * axis_up
		anim.position_track_insert_key(pt, t, _base_pos[bc] + up_local.normalized() * pose[1] * units_per_m)


# --- animation tree -------------------------------------------------------------

func _setup_animation() -> void:
	var lib: AnimationLibrary
	if _anim_cache.has("lib"):
		lib = _anim_cache.lib
	else:
		lib = AnimationLibrary.new()
		lib.add_animation("idle", HorseGait.bake_idle(self))
		for gname in ["walk", "trot", "canter", "gallop"]:
			lib.add_animation(gname, HorseGait.bake_gait(self, gname))
		lib.add_animation("back", HorseGait.bake_gait(self, "walk", true))
		lib.add_animation("graze", HorseGait.bake_graze(self))
		lib.add_animation("jump", HorseGait.bake_jump(self))
		lib.add_animation("rear", HorseGait.bake_rear(self))
		lib.add_animation("fly", HorseGait.bake_fly(self))
		_anim_cache.lib = lib
	anim_player.add_animation_library("gen", lib)

	var bt := AnimationNodeBlendTree.new()
	var loco := AnimationNodeBlendSpace1D.new()
	loco.min_space = -2.0
	loco.max_space = 16.0
	loco.sync = true
	var pts := {"back": -1.3, "idle": 0.0, "walk": HorseGait.GAITS.walk.speed, "trot": HorseGait.GAITS.trot.speed,
		"canter": HorseGait.GAITS.canter.speed, "gallop": HorseGait.GAITS.gallop.speed}
	for k in pts.keys():
		var an := AnimationNodeAnimation.new()
		an.animation = "gen/" + k
		loco.add_blend_point(an, pts[k], -1, k)
	bt.add_node("loco", loco, Vector2(0, 0))
	bt.add_node("ts", AnimationNodeTimeScale.new(), Vector2(200, 0))
	bt.connect_node("ts", 0, "loco")
	for k in ["graze", "fly", "jump", "rear"]:
		var an := AnimationNodeAnimation.new()
		an.animation = "gen/" + k
		bt.add_node(k + "_anim", an, Vector2(200, 200))
	bt.add_node("graze", AnimationNodeBlend2.new(), Vector2(400, 0))
	bt.connect_node("graze", 0, "ts")
	bt.connect_node("graze", 1, "graze_anim")
	bt.add_node("fly", AnimationNodeBlend2.new(), Vector2(600, 0))
	bt.connect_node("fly", 0, "graze")
	bt.connect_node("fly", 1, "fly_anim")
	var js := AnimationNodeOneShot.new()
	js.fadein_time = 0.08
	js.fadeout_time = 0.2
	bt.add_node("jump", js, Vector2(800, 0))
	bt.connect_node("jump", 0, "fly")
	bt.connect_node("jump", 1, "jump_anim")
	var rs := AnimationNodeOneShot.new()
	rs.fadein_time = 0.25
	rs.fadeout_time = 0.35
	bt.add_node("rear", rs, Vector2(1000, 0))
	bt.connect_node("rear", 0, "jump")
	bt.connect_node("rear", 1, "rear_anim")
	bt.connect_node("output", 0, "rear")

	tree = AnimationTree.new()
	tree.tree_root = bt
	model.add_child(tree)
	tree.anim_player = tree.get_path_to(anim_player)
	tree.active = true


func play_jump() -> void:
	tree.set("parameters/jump/request", AnimationNodeOneShot.ONE_SHOT_REQUEST_FIRE)


func play_rear() -> void:
	tree.set("parameters/rear/request", AnimationNodeOneShot.ONE_SHOT_REQUEST_FIRE)


func is_rearing() -> bool:
	return tree.get("parameters/rear/active")


func _process(delta: float) -> void:
	if tree == null:
		return
	var sp := clampf(speed, -1.3, 16.0)
	tree.set("parameters/loco/blend_position", sp)
	var freq := HorseGait.freq_for_speed(speed)
	if absf(speed) < 0.05:
		freq = 1.0
	tree.set("parameters/ts/scale", freq)
	tree.set("parameters/graze/blend_amount", graze)
	var fly_t: float = tree.get("parameters/fly/blend_amount")
	tree.set("parameters/fly/blend_amount", move_toward(fly_t, 1.0 if flying else 0.0, delta * 2.0))

	# body attitude: terrain slope, lean into turns
	var b := Basis(Vector3.RIGHT, slope_pitch + accel_pitch) * Basis(Vector3.FORWARD, lean + slope_roll)
	model.transform = Transform3D(b * _model_basis, b * _model_offset - Vector3(0, impact, 0))

	_track_footfalls(delta)
	if not _shell_mats.is_empty():
		var back := global_basis.z.normalized()
		var spd := clampf(absf(speed) / 14.0, 0.0, 1.0)
		var stream := back * (spd * 0.16 + (0.18 if flying else 0.0)) + Vector3(0.02, 0.0, 0.015) * Audio.wind_amount
		for sm in _shell_mats:
			sm.set_shader_parameter("stream", stream)
	if _crystal:
		_animate_crystal(delta)
	if featherwing:
		_animate_featherwing(delta)


func _track_footfalls(delta: float) -> void:
	if absf(speed) < 0.25 or not grounded or flying:
		_phase = 0.0
		return
	var freq := HorseGait.freq_for_speed(speed)
	_phase += freq * delta * signf(speed)
	var p := HorseGait.params_for_speed(speed)
	for l in 4:
		var lp := fposmod(_phase + float(p.off[l]), 1.0)
		if lp < _prev_leg_phase[l] and _prev_leg_phase[l] - lp > 0.5:
			var wp := bone_world(FEET[l]).origin
			footstep.emit(l, wp, clampf(absf(speed) / 10.0, 0.25, 1.0))
		_prev_leg_phase[l] = lp


# --- coat -------------------------------------------------------------------------

## The coat shader needs each vertex's rest-pose position (so patterns stay glued
## to the body while it animates). We bake it into the CUSTOM0 vertex channel.
func _setup_materials() -> void:
	var to_model := model.transform * _skel_to_model()
	var head := to_model * _base_global(bone["Head"]).origin
	var nose := to_model * _base_global(bone["Head_end"]).origin
	for mi in skeleton.find_children("*", "MeshInstance3D", true, false):
		var m := mi as MeshInstance3D
		var src := m.mesh as ArrayMesh
		var mat := m.get_active_material(0)
		var is_body := mat != null and mat.resource_name == "Skin"
		var is_eye := mat != null and mat.resource_name == "Eyes"
		if is_eye:
			if mat is StandardMaterial3D:
				var em := (mat as StandardMaterial3D).duplicate() as StandardMaterial3D
				em.roughness = 0.04
				em.metallic_specular = 0.9
				em.clearcoat_enabled = true
				em.clearcoat = 1.0
				em.clearcoat_roughness = 0.02
				m.material_override = em
			continue
		var cache_key := String(m.name)
		var new_mesh: ArrayMesh
		if _mesh_cache.has(cache_key):
			new_mesh = _mesh_cache[cache_key]
		else:
			new_mesh = _with_rest_positions(m, src, to_model)
			if is_body and Game.quality >= 1 and src.surface_get_array_len(0) < 12000:
				new_mesh = _subdivided(new_mesh)
			_mesh_cache[cache_key] = new_mesh
		if is_body:
			_build_topline(new_mesh)
		m.mesh = new_mesh
		if not is_body and Game.quality >= 1 and not Game.compat:
			_add_shells(m)
		if is_body:
			coat_mat = ShaderMaterial.new()
			coat_mat.shader = COAT_SHADER
			var tex = (mat as BaseMaterial3D).albedo_texture if mat is BaseMaterial3D else null
			if tex:
				coat_mat.set_shader_parameter("detail_tex", tex)
			coat_mat.set_shader_parameter("head_pos", head)
			_set_muscles(coat_mat, to_model)
			coat_mat.set_shader_parameter("nose_pos", nose)
			if hd:
				coat_mat.set_shader_parameter("hd", 1.0)
				coat_mat.set_shader_parameter("leg_offset", 0.04)
				coat_mat.set_shader_parameter("muscle_strength", 0.25)
				if mat is BaseMaterial3D and (mat as BaseMaterial3D).normal_texture:
					coat_mat.set_shader_parameter("hd_normal", (mat as BaseMaterial3D).normal_texture)
			m.material_override = coat_mat
		else:
			if hair_mat == null:
				hair_mat = ShaderMaterial.new()
				hair_mat.shader = HAIR_SHADER
			m.material_override = hair_mat


func _with_rest_positions(mi: MeshInstance3D, src: ArrayMesh, to_model: Transform3D) -> ArrayMesh:
	var skin := mi.skin
	var out := ArrayMesh.new()
	for s in src.get_surface_count():
		var arr := src.surface_get_arrays(s)
		var verts: PackedVector3Array = arr[Mesh.ARRAY_VERTEX]
		var bones_a = arr[Mesh.ARRAY_BONES]
		var weights_a = arr[Mesh.ARRAY_WEIGHTS]
		var fmt := src.surface_get_format(s)
		var per := 8 if (fmt & Mesh.ARRAY_FLAG_USE_8_BONE_WEIGHTS) else 4
		var bind_xf := {}
		var custom := PackedFloat32Array()
		custom.resize(verts.size() * 4)
		for v in verts.size():
			var p := Vector3.ZERO
			var wsum := 0.0
			if skin and bones_a and weights_a:
				for k in per:
					var w: float = weights_a[v * per + k]
					if w <= 0.0:
						continue
					var bi: int = bones_a[v * per + k]
					if not bind_xf.has(bi):
						var sb := skin.get_bind_bone(bi)
						if sb < 0:
							sb = skeleton.find_bone(skin.get_bind_name(bi))
						bind_xf[bi] = _base_global(sb) * skin.get_bind_pose(bi) if sb >= 0 else Transform3D()
					p += (bind_xf[bi] * verts[v]) * w
					wsum += w
			p = p / wsum if wsum > 0.0 else verts[v]
			var pm := to_model * p
			custom[v * 4] = pm.x
			custom[v * 4 + 1] = pm.y
			custom[v * 4 + 2] = pm.z
			custom[v * 4 + 3] = 1.0
		arr[Mesh.ARRAY_CUSTOM0] = custom
		var flags := (fmt & Mesh.ARRAY_FLAG_USE_8_BONE_WEIGHTS) | (Mesh.ARRAY_CUSTOM_RGBA_FLOAT << Mesh.ARRAY_FORMAT_CUSTOM0_SHIFT)
		out.add_surface_from_arrays(src.surface_get_primitive_type(s), arr, [], {}, flags)
		out.surface_set_material(s, src.surface_get_material(s))
	return out


## Places muscle capsules along the neutral skeleton (rig frame, metres).
func _set_muscles(mat: ShaderMaterial, to_model: Transform3D) -> void:
	var bp := func(n: String) -> Vector3:
		var v: Vector3 = to_model * _base_global(bone[n]).origin
		return Vector3(absf(v.x), v.y, v.z)
	var up := Vector3.UP
	var segs := []
	# shoulder / scapula and the big triceps above the elbow
	segs.append([bp.call("F_Thigh_01.L") + Vector3(0.1, -0.05, 0), 0.13, bp.call("F_Thigh_02.L") + Vector3(0.06, 0.05, 0), 0.16])
	segs.append([bp.call("F_Thigh_02.L") + Vector3(0.06, -0.08, 0.12), 0.14, bp.call("F_Thigh_02.L").lerp(bp.call("F_Shin.L"), 0.45) + Vector3(0.05, 0, 0.08), 0.1])
	# forearm
	segs.append([bp.call("F_Thigh_02.L").lerp(bp.call("F_Shin.L"), 0.5) + Vector3(0.04, 0, -0.02), 0.08, bp.call("F_Thigh_02.L").lerp(bp.call("F_Shin.L"), 0.85) + Vector3(0.02, 0, 0), 0.05])
	# chest (pectorals)
	segs.append([bp.call("F_Thigh_02.L") + Vector3(-0.06, -0.12, -0.12), 0.12, bp.call("F_Thigh_02.L") + Vector3(-0.1, -0.3, -0.05), 0.1])
	# hindquarters: gluteals over the croup and the big thigh muscles
	segs.append([bp.call("Spine_01") + Vector3(0.12, 0.0, 0), 0.18, bp.call("B_Thigh_01.L") + Vector3(0.08, 0.05, 0.06), 0.2])
	segs.append([bp.call("B_Thigh_01.L") + Vector3(0.08, -0.1, 0.1), 0.18, bp.call("B_Tigh_02.L").lerp(bp.call("B_Shin.L"), 0.4) + Vector3(0.06, 0, 0.06), 0.12])
	# gaskin
	segs.append([bp.call("B_Tigh_02.L").lerp(bp.call("B_Shin.L"), 0.5) + Vector3(0.04, 0, 0.02), 0.08, bp.call("B_Tigh_02.L").lerp(bp.call("B_Shin.L"), 0.85) + Vector3(0.03, 0, 0.03), 0.05])
	# neck crest and the long neck muscles
	segs.append([bp.call("Neck_01") + up * 0.12, 0.11, bp.call("Neck_02").lerp(bp.call("Head"), 0.5) + up * 0.08, 0.07])
	segs.append([bp.call("Neck_01") + Vector3(0.08, -0.1, 0.05), 0.09, bp.call("Neck_02") + Vector3(0.06, -0.05, 0), 0.06])
	# ribs/barrel: a long shallow swell
	segs.append([bp.call("Spine_03") + Vector3(0.22, -0.35, 0.05), 0.2, bp.call("Spine_01") + Vector3(0.22, -0.3, -0.1), 0.18])
	var a := PackedVector4Array()
	var b := PackedVector4Array()
	for sgm in segs:
		var pa: Vector3 = sgm[0]
		var pb: Vector3 = sgm[2]
		a.append(Vector4(pa.x, pa.y, pa.z, sgm[1]))
		b.append(Vector4(pb.x, pb.y, pb.z, sgm[3]))
	mat.set_shader_parameter("musc_a", a)
	mat.set_shader_parameter("musc_b", b)
	mat.set_shader_parameter("muscle_count", segs.size())


## One level of Loop subdivision: smoother silhouette and muscle curvature.
func _subdivided(mesh: ArrayMesh) -> ArrayMesh:
	var out := ArrayMesh.new()
	for sidx in mesh.get_surface_count():
		var res := MeshSubdiv.subdivide(mesh, sidx)
		out.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, res[0], [], {}, res[1])
		out.surface_set_material(sidx, mesh.surface_get_material(sidx))
	return out


## Layered copies of the mane/tail pushed outward: hair with volume.
func _add_shells(m: MeshInstance3D) -> void:
	for i in SHELLS:
		var sm := ShaderMaterial.new()
		sm.shader = HAIR_SHELL
		sm.set_shader_parameter("shell", float(i + 1) / SHELLS)
		var shell := MeshInstance3D.new()
		shell.mesh = m.mesh
		shell.skin = m.skin
		shell.skeleton = NodePath("..")
		shell.material_override = sm
		shell.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF if i > 1 else GeometryInstance3D.SHADOW_CASTING_SETTING_ON
		m.get_parent().add_child(shell)
		_shell_mats.append(sm)


func _build_topline(mesh: ArrayMesh) -> void:
	var bins := {}
	var custom: PackedFloat32Array = mesh.surface_get_arrays(0)[Mesh.ARRAY_CUSTOM0]
	var cols = mesh.surface_get_arrays(0)[Mesh.ARRAY_COLOR]   # HD: r = mane/tail hair
	if OS.get_environment("HORSE_DEBUG") != "":
		var mn := Vector3(INF, INF, INF)
		var mx := -mn
		for v in custom.size() / 4:
			var q := Vector3(custom[v * 4], custom[v * 4 + 1], custom[v * 4 + 2])
			mn = mn.min(q)
			mx = mx.max(q)
		print("REST BOUNDS ", mn, " ", mx, " head ", bone_rest_position("Head"), " withers ", bone_rest_position("Spine_03"))
	for v in custom.size() / 4:
		var x := custom[v * 4]
		var y := custom[v * 4 + 1]
		var z := custom[v * 4 + 2]
		if absf(x) > 0.12:
			continue
		if hd and cols and (cols as PackedColorArray)[v].r > 0.3:
			continue
		var k := int(round(z * 20.0))
		bins[k] = maxf(float(bins.get(k, -INF)), y)
	_topline.clear()
	var keys := bins.keys()
	keys.sort()
	for k in keys:
		_topline.append(Vector2(k / 20.0, bins[k]))


## Height of the top of the back at body position z (rig frame, rest pose).
func back_top(z: float) -> float:
	var best := 0.0
	var bd := INF
	for p in _topline:
		if absf(p.x - z) < bd:
			bd = absf(p.x - z)
			best = p.y
	return best


func set_condition(wet: float, sweat: float, mud: float) -> void:
	if coat_mat:
		coat_mat.set_shader_parameter("wet", wet)
		coat_mat.set_shader_parameter("sweat", sweat)
		coat_mat.set_shader_parameter("mud", mud)
	if hair_mat:
		hair_mat.set_shader_parameter("wet", wet)
	for sm in _shell_mats:
		sm.set_shader_parameter("wet", wet)


## Applies a HorseManager appearance dictionary (see horse_catalog.gd).
func apply_look(look_d: Dictionary) -> void:
	if coat_mat == null:
		return
	_crystal = look_d.get("crystal", false)
	if _crystal:
		var cm := ShaderMaterial.new()
		cm.shader = CRYSTAL_SHADER
		cm.set_shader_parameter("tint", look_d.get("base", Color(0.6, 0.85, 1.0)))
		for mi in skeleton.find_children("*", "MeshInstance3D", true, false):
			if (mi as MeshInstance3D).material_override:
				(mi as MeshInstance3D).material_override = cm
		_add_crystal_fx()
		return
	for k in ["base", "points", "pattern_color", "glow_color"]:
		if look_d.has(k):
			coat_mat.set_shader_parameter(k, look_d[k])
	coat_mat.set_shader_parameter("pattern", int(look_d.get("pattern", 0)))
	coat_mat.set_shader_parameter("pattern_scale", look_d.get("pattern_scale", 1.0))
	coat_mat.set_shader_parameter("pattern_amount", look_d.get("pattern_amount", 1.0))
	coat_mat.set_shader_parameter("socks", look_d.get("socks", Vector4.ZERO))
	coat_mat.set_shader_parameter("blaze", look_d.get("blaze", 0.0))
	coat_mat.set_shader_parameter("glow", look_d.get("glow", 0.0))
	coat_mat.set_shader_parameter("seed", look_d.get("seed", 0.0))
	coat_mat.set_shader_parameter("gloss", look_d.get("gloss", 0.5))
	coat_mat.set_shader_parameter("hair_color", look_d.get("mane", Color(0.02, 0.015, 0.012)))
	if look_d.get("featherwing", false) and not featherwing:
		_add_featherwing()
	for sm in _shell_mats:
		sm.set_shader_parameter("hair_color", look_d.get("mane", Color(0.02, 0.015, 0.012)))
		sm.set_shader_parameter("glow_color", look_d.get("glow_color", Color.BLACK))
		sm.set_shader_parameter("glow", look_d.get("glow", 0.0) * look_d.get("mane_glow", 0.0))
	if hair_mat:
		hair_mat.set_shader_parameter("hair_color", look_d.get("mane", Color(0.02, 0.015, 0.012)))
		hair_mat.set_shader_parameter("glow_color", look_d.get("glow_color", Color.BLACK))
		hair_mat.set_shader_parameter("glow", look_d.get("glow", 0.0) * look_d.get("mane_glow", 0.0))


var featherwing := false
var _fw := []            # wings: {root, arm, fore, hand, side}
var _fw_open := 0.78
var _fw_t := 0.0


## Prismara, the Crystal Featherwing: crystal clusters on hooves and knees
## (riding the leg bones) and two jointed wings of crystal feathers.
func _add_featherwing() -> void:
	featherwing = true
	var upm := units_per_m
	# the Blender-modelled armor (plates, hoof crowns, gems), skinned in the bake
	if hd and ResourceLoader.exists(ARMOR_MESH):
		var am := MeshInstance3D.new()
		am.name = "PrismaraArmor"
		am.mesh = load(ARMOR_MESH)
		am.skin = load(ARMOR_SKIN)
		am.material_override = CrystalKit.armor_material("armor")
		skeleton.add_child(am)
		am.skeleton = am.get_path_to(skeleton)
		if coat_mat:
			coat_mat.set_shader_parameter("fw_plates", 0.0)
	else:
		_add_crystal_clusters(upm)
	for side in [-1.0, 1.0]:
		var w := CrystalKit.build_wing(side, 1.0, 11 if side > 0 else 23)
		w["side"] = side
		add_child(w.root)
		_fw.append(w)


func _add_crystal_clusters(upm: float) -> void:
	for pre in ["F_", "B_"]:
		for side in [".L", ".R"]:
			var fi: int = bone.get(pre + "Foot" + side, -1)
			var ai: int = bone.get(pre + "Ankle" + side, -1)
			var si: int = bone.get(pre + "Shin" + side, -1)
			if fi < 0 or ai < 0 or si < 0:
				continue
			# hoof ring at the coronet, up = toward the fetlock
			var gf := skeleton.get_bone_global_rest(fi)
			var ga := skeleton.get_bone_global_rest(ai)
			var up := (ga.origin - gf.origin).normalized()
			var lat := (axis_lat - up * axis_lat.dot(up)).normalized()
			var b := Basis(lat, up, lat.cross(up)).scaled(Vector3.ONE * upm)
			_attach(fi, Transform3D(b, gf.origin - up * 0.035 * upm), CrystalKit.hoof_cluster(0.085, hash(pre + side)), "hoof")
			# a plume of shards on the front of the knee / hock
			var gs := skeleton.get_bone_global_rest(si)
			var up2 := (gs.origin - ga.origin).normalized()
			var fw2 := (axis_fwd - up2 * axis_fwd.dot(up2)).normalized() * (1.0 if pre == "F_" else -1.0)
			var lat2 := up2.cross(fw2).normalized()
			var b2 := Basis(lat2, up2, -fw2).scaled(Vector3.ONE * upm)
			_attach(si, Transform3D(b2, gs.origin - up2 * 0.06 * upm + fw2 * 0.045 * upm), CrystalKit.knee_cluster(hash(pre + side) + 7), "hoof")


func _attach(bone_i: int, xf: Transform3D, mesh: Mesh, kind: String) -> void:
	var ba := BoneAttachment3D.new()
	ba.bone_idx = bone_i
	skeleton.add_child(ba)
	var mi := MeshInstance3D.new()
	mi.mesh = mesh
	mi.material_override = CrystalKit.material(kind)
	mi.transform = skeleton.get_bone_global_rest(bone_i).affine_inverse() * xf
	ba.add_child(mi)


func _animate_featherwing(delta: float) -> void:
	# open: folded against the flank at rest, half-raised at the gallop, wide in flight
	# raised in a proud V at rest (as in the concept art), swept back at
	# speed, spread wide and beating in flight
	var target := 0.78
	if flying:
		target = 1.0
	elif absf(speed) > 9.0:
		target = 0.5
	elif absf(speed) > 4.0:
		target = 0.62
	_fw_open = move_toward(_fw_open, target, delta * (1.6 if target > _fw_open else 1.0))
	var prev := sin(_fw_t)
	_fw_t += delta * (4.2 if flying else 1.6 + absf(speed) * 0.12)
	if flying and prev < 0.0 and sin(_fw_t) >= 0.0:
		wing_beat.emit()
	var withers := to_local(bone_world("Spine_03").origin)
	var body := model.transform.basis.orthonormalized()
	var e := ease(_fw_open, -1.8)
	for w in _fw:
		var side: float = w.side
		var root: Node3D = w.root
		root.transform = Transform3D(body, withers + body * Vector3(side * 0.16, -0.04, 0.12))
		# folded: arm back along the body, feathers hanging down the flank
		var fold_arm := Quaternion(Vector3.UP, -side * 1.38) * Quaternion(Vector3.RIGHT, 1.45)
		var fold_fore := Quaternion(Vector3.UP, side * 0.35)
		var fold_hand := Quaternion(Vector3.UP, -side * 0.25)
		# spread: raised up and out in a wide V, feathers trailing back
		var beat := sin(_fw_t) * (0.55 if flying else 0.06) * e
		var spread_arm := Quaternion(Vector3.BACK, side * (0.72 + beat)) * Quaternion(Vector3.UP, -side * 0.18) * Quaternion(Vector3.RIGHT, 0.2)
		var spread_fore := Quaternion(Vector3.UP, -side * 0.1) * Quaternion(Vector3.BACK, side * beat * 0.4)
		var spread_hand := Quaternion(Vector3.BACK, side * (0.12 + beat * 0.6))
		# breathing: a slow shimmer of the folded wing
		var idle := Quaternion(Vector3.RIGHT, sin(_fw_t * 0.7) * 0.03)
		(w.arm as Node3D).quaternion = fold_arm.slerp(spread_arm, e) * idle
		(w.fore as Node3D).quaternion = fold_fore.slerp(spread_fore, e)
		(w.hand as Node3D).quaternion = fold_hand.slerp(spread_hand, e)


var _wings: Array[Node3D] = []
var _sparkles: GPUParticles3D
var _wing_t := 0.0


## Aurelith only: drifting sparkles, a glittering trail in flight, and crystal
## wings that fold along the body at rest and open to beat when she flies.
func _add_crystal_fx() -> void:
	_sparkles = GPUParticles3D.new()
	_sparkles.amount = 220
	_sparkles.lifetime = 2.2
	_sparkles.local_coords = false
	var m := ParticleProcessMaterial.new()
	m.emission_shape = ParticleProcessMaterial.EMISSION_SHAPE_BOX
	m.emission_box_extents = Vector3(0.35, 0.5, 1.1)
	m.direction = Vector3(0, 1, 0)
	m.spread = 180.0
	m.initial_velocity_min = 0.05
	m.initial_velocity_max = 0.4
	m.gravity = Vector3(0, 0.15, 0)
	m.scale_min = 0.4
	m.scale_max = 1.0
	var grad := Gradient.new()
	grad.set_color(0, Color(0.8, 0.95, 1.0, 1.0))
	grad.add_point(0.5, Color(0.75, 0.6, 1.0, 0.8))
	grad.set_color(grad.get_point_count() - 1, Color(0.6, 0.8, 1.0, 0.0))
	var gt := GradientTexture1D.new()
	gt.gradient = grad
	m.color_ramp = gt
	_sparkles.process_material = m
	var q := QuadMesh.new()
	q.size = Vector2(0.06, 0.06)
	var qm := StandardMaterial3D.new()
	qm.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	qm.blend_mode = BaseMaterial3D.BLEND_MODE_ADD
	qm.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	qm.vertex_color_use_as_albedo = true
	qm.billboard_mode = BaseMaterial3D.BILLBOARD_PARTICLES
	var dot := GradientTexture2D.new()
	var dg := Gradient.new()
	dg.set_color(0, Color(1, 1, 1, 1))
	dg.set_color(1, Color(1, 1, 1, 0))
	dot.gradient = dg
	dot.fill = GradientTexture2D.FILL_RADIAL
	dot.fill_from = Vector2(0.5, 0.5)
	dot.fill_to = Vector2(1.0, 0.5)
	qm.albedo_texture = dot
	q.material = qm
	_sparkles.draw_pass_1 = q
	_sparkles.position = Vector3(0, 1.3, 0)
	add_child(_sparkles)
	# wings: a fan of crystal shards on each shoulder
	var wm := StandardMaterial3D.new()
	wm.albedo_color = Color(0.65, 0.88, 1.0, 0.45)
	wm.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	wm.emission_enabled = true
	wm.emission = Color(0.55, 0.75, 1.0)
	wm.emission_energy_multiplier = 1.4
	wm.metallic = 0.3
	wm.roughness = 0.05
	wm.cull_mode = BaseMaterial3D.CULL_DISABLED
	var root_pos := bone_rest_position("Spine_03") + Vector3(0, 0.12, 0.1)
	for side in [-1.0, 1.0]:
		var wing := Node3D.new()
		wing.position = root_pos + Vector3(side * 0.22, 0, 0)
		add_child(wing)
		for i in 7:
			var shard := MeshInstance3D.new()
			var pm := PrismMesh.new()
			var length := lerpf(1.9, 0.9, float(i) / 6.0)
			pm.size = Vector3(0.22, length, 0.03)
			shard.mesh = pm
			shard.material_override = wm
			var fan := deg_to_rad(-20.0 + i * 17.0)
			shard.rotation = Vector3(0, 0, -side * PI * 0.5)
			shard.position = Vector3(side * length * 0.5, 0, i * 0.12)
			var pivot := Node3D.new()
			pivot.rotation.y = side * fan * 0.4
			pivot.add_child(shard)
			wing.add_child(pivot)
		wing.set_meta("side", side)
		_wings.append(wing)


func _animate_crystal(delta: float) -> void:
	if _wings.is_empty():
		return
	var prev := sin(_wing_t)
	_wing_t += delta * (5.5 if flying else 1.0)
	if flying and prev < 0.0 and sin(_wing_t) >= 0.0:
		wing_beat.emit()
	for w in _wings:
		var side: float = w.get_meta("side")
		var open := 1.0 if flying else 0.0
		var cur: float = w.get_meta("open", 0.0)
		cur = move_toward(cur, open, delta * 1.5)
		w.set_meta("open", cur)
		var flap := sin(_wing_t) * 0.55 * cur
		# folded: lying back along the flank; open: spread wide and beating
		w.rotation = Vector3(0.0, lerpf(side * 1.3, 0.0, cur), side * (lerpf(0.35, 0.15, cur) + flap))
		w.scale = Vector3.ONE * lerpf(0.28, 1.0, cur)
	var pm := _sparkles.process_material as ParticleProcessMaterial
	pm.initial_velocity_max = 0.4 if not flying else 1.2
	_sparkles.amount_ratio = 0.5 if absf(speed) < 1.0 and not flying else 1.0


## How rested/excited the horse is changes ear posture etc. Reserved for traits.
func set_mood(_m: float) -> void:
	pass
