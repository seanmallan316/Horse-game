class_name HorseGait
## Procedural equine locomotion, baked into ordinary Animation clips.
##
## Each gait is described by real footfall timing (which hoof lands when, and how
## long it stays on the ground). From that we compute every leg joint angle at any
## point of the stride cycle and write the result into an Animation, so the horse
## is then driven by a normal AnimationTree (BlendSpace1D on speed).
##
## All locomotion clips are exactly 1 second long = one stride. The AnimationTree's
## TimeScale node is set to the stride frequency, so blending between gaits stays
## phase-aligned (the same hoof is at the same point of its stride in both clips).

const LEGS := ["LF", "RF", "LH", "RH"]

## Footfall offsets are fractions of a stride when each hoof starts its stance.
## duty = fraction of the stride the hoof is on the ground.
const GAITS := {
	"walk":   {"speed": 1.7,  "freq": 0.95, "duty": 0.64, "amp": 0.30, "flex": 0.62, "off": [0.25, 0.75, 0.0, 0.5],  "bob": 0.015, "pitch": 0.0,   "spine": 0.0,  "neck": 0.07, "neck_k": 2.0, "neck_low": 0.0},
	"trot":   {"speed": 4.2,  "freq": 1.35, "duty": 0.44, "amp": 0.36, "flex": 0.95, "off": [0.5, 0.0, 0.0, 0.5],    "bob": 0.035, "pitch": 0.0,   "spine": 0.0,  "neck": 0.03, "neck_k": 2.0, "neck_low": 0.05},
	"canter": {"speed": 7.5,  "freq": 1.6,  "duty": 0.38, "amp": 0.48, "flex": 1.0,  "off": [0.55, 0.33, 0.33, 0.0], "bob": 0.04,  "pitch": 0.055, "spine": 0.04, "neck": 0.09, "neck_k": 1.0, "neck_low": 0.08},
	"gallop": {"speed": 14.0, "freq": 2.1,  "duty": 0.29, "amp": 0.62, "flex": 1.1,  "off": [0.52, 0.40, 0.12, 0.0], "bob": 0.035, "pitch": 0.04,  "spine": 0.07, "neck": 0.1,  "neck_k": 1.0, "neck_low": 0.18},
}

## Per-bone gains: [swing, flex, load]. swing = forward/back protraction of the
## limb, flex = folding during the swing phase, load = fetlock sink under weight.
## Angles are about the horse's lateral axis; positive moves the hoof forward.
## (F_Thigh_02 = shoulder->knee, F_Shin = cannon, F_Ankle = pastern, F_Foot = hoof;
##  B_Tigh_02 = hip->hock, B_Shin = cannon, B_Ankle = pastern, B_Foot = hoof.)
const FRONT := {
	"F_Thigh_01": [0.22, 0.05, 0.0],
	"F_Thigh_02": [0.62, 0.45, 0.0],
	"F_Shin":     [0.08, -1.85, 0.0],
	"F_Ankle":    [0.00, -0.75, 0.28],
	"F_Foot":     [0.00, -0.25, -0.12],
}
const HIND := {
	"B_Thigh_01": [0.20, 0.0, 0.0],
	"B_Tigh_02":  [0.62, 0.30, 0.0],
	"B_Shin":     [0.05, 0.85, 0.0],
	"B_Ankle":    [0.00, -0.95, 0.28],
	"B_Foot":     [0.00, -0.25, -0.12],
}


## Stride state of one leg: x = swing (-1 back .. +1 forward), y = flex 0..1, z = load 0..1
static func leg_state(phase: float, duty: float) -> Vector3:
	var p := fposmod(phase, 1.0)
	if p < duty:
		var s := p / duty
		return Vector3(lerpf(1.0, -1.0, s), 0.0, sin(PI * s))
	var s2 := (p - duty) / (1.0 - duty)
	var e := s2 * s2 * (3.0 - 2.0 * s2)
	var f := sin(PI * pow(s2, 0.75))
	return Vector3(lerpf(-1.0, 1.0, e), f, 0.0)


## Fills `out` (clean bone name -> angle about lateral axis) for a gait at phase.
static func leg_angles(g: Dictionary, phase: float, out: Dictionary) -> void:
	for li in 4:
		var leg: String = LEGS[li]
		var side := ".L" if leg[0] == "L" else ".R"
		var st := leg_state(phase + float(g.off[li]), g.duty)
		var table: Dictionary = FRONT if leg[1] == "F" else HIND
		for bone in table.keys():
			var k: Array = table[bone]
			out[bone + side] = k[0] * g.amp * st.x + k[1] * g.flex * st.y + k[2] * st.z


## Bakes one gait into a 1 s looping Animation.
## rig: HorseRig instance providing bone paths and the pose solver.
static func bake_gait(rig, name: String, reverse := false) -> Animation:
	var g: Dictionary = GAITS[name]
	var anim := Animation.new()
	anim.length = 1.0
	anim.loop_mode = Animation.LOOP_LINEAR
	var samples := 30
	var poses := []
	for i in samples + 1:
		var t := float(i) / samples
		var ph := -t if reverse else t
		var ang := {}
		leg_angles(g, ph, ang)
		var body := _body_motion(g, ph)
		ang["Body_Control"] = body.pitch
		ang["Bone"] = body.spine
		ang["Bone.001"] = -body.spine
		ang["Neck_01"] = body.neck
		ang["Neck_02"] = body.neck * 0.5
		ang["Head"] = -body.neck * 0.6 + g.neck_low * 0.4
		ang["Tail_01"] = body.tail
		ang["Tail_02"] = body.tail * 0.6
		ang["Tail_03"] = body.tail * 0.3
		poses.append([rig.solve(ang), body.bob])
	rig.write_tracks(anim, poses, samples)
	return anim


static func _body_motion(g: Dictionary, ph: float) -> Dictionary:
	var w := TAU * ph
	var bob: float
	var neck: float
	if g.neck_k > 1.5:
		bob = g.bob * cos(2.0 * w)
		neck = g.neck * sin(2.0 * w + 0.6) - g.neck_low
	else:
		bob = g.bob * cos(w + 0.9)
		neck = g.neck * sin(w + 0.4) - g.neck_low
	return {
		"bob": bob,
		"pitch": g.pitch * sin(w + 0.3),
		"spine": g.spine * sin(w + 1.2),
		"neck": neck,
		"tail": -0.25 * g.flex - 0.05 * sin(w * 2.0),
	}


## Idle: breathing, weight shifts, tail swish, ear flicks. 4 s loop.
static func bake_idle(rig) -> Animation:
	var anim := Animation.new()
	anim.length = 4.0
	anim.loop_mode = Animation.LOOP_LINEAR
	var samples := 40
	var poses := []
	for i in samples + 1:
		var t := 4.0 * i / samples
		var w := TAU * t / 4.0
		var ang := {
			"Neck_01": 0.03 * sin(w) - 0.04,
			"Neck_02": 0.02 * sin(w + 1.0),
			"Head": 0.03 * sin(w + 2.0),
			"Tail_01": 0.04 * sin(w * 2.0),
			"Tail_02": 0.06 * sin(w * 2.0 - 0.8),
			"B_Tigh_02.R": 0.06 * max(0.0, sin(w)),
			"B_Shin.R": 0.12 * max(0.0, sin(w)),
			"B_Ankle.R": -0.45 * max(0.0, sin(w)),
		}
		poses.append([rig.solve(ang, {"Tail_02": 0.12 * sin(w * 2.0 - 0.6), "Tail_03": 0.18 * sin(w * 2.0 - 1.2)}), 0.004 * sin(w * 2.0)])
	rig.write_tracks(anim, poses, samples)
	return anim


## Head down grazing loop.
static func bake_graze(rig) -> Animation:
	var anim := Animation.new()
	anim.length = 3.0
	anim.loop_mode = Animation.LOOP_LINEAR
	var samples := 30
	var poses := []
	for i in samples + 1:
		var t := 3.0 * i / samples
		var w := TAU * t / 3.0
		var ang := {
			"Neck_01": -0.75 + 0.03 * sin(w * 2.0),
			"Neck_02": -0.35,
			"Head": -0.35 + 0.08 * sin(w * 3.0),
			"F_Thigh_02.L": 0.15, "F_Shin.L": -0.05,
			"Tail_01": 0.05 * sin(w),
		}
		poses.append([rig.solve(ang, {"Tail_02": 0.15 * sin(w * 2.0)}), -0.03])
	rig.write_tracks(anim, poses, samples)
	return anim


## Jump: gather, take off, tuck, reach for the ground, land. 1.0 s one-shot.
static func bake_jump(rig) -> Animation:
	var anim := Animation.new()
	anim.length = 1.0
	var samples := 30
	var poses := []
	for i in samples + 1:
		var t := float(i) / samples
		var tuck := smoothstep(0.1, 0.35, t) * (1.0 - smoothstep(0.6, 0.85, t))
		var push := smoothstep(0.0, 0.15, t) * (1.0 - smoothstep(0.15, 0.4, t))
		var reach := smoothstep(0.55, 0.75, t) * (1.0 - smoothstep(0.85, 1.0, t))
		var pitch := 0.22 * sin(PI * clampf(t / 0.5, 0.0, 1.0)) * (1.0 - smoothstep(0.4, 0.6, t)) - 0.15 * sin(PI * clampf((t - 0.5) / 0.5, 0.0, 1.0))
		var ang := {"Body_Control": pitch, "Neck_01": -0.15 * tuck + 0.1 * reach, "Head": 0.1 * tuck}
		for side in [".L", ".R"]:
			ang["F_Thigh_02" + side] = 0.75 * tuck + 0.35 * reach
			ang["F_Shin" + side] = -2.0 * tuck
			ang["F_Ankle" + side] = -0.8 * tuck
			ang["B_Thigh_01" + side] = -0.35 * push + 0.1 * tuck
			ang["B_Tigh_02" + side] = -0.45 * push + 0.55 * tuck + 0.15 * reach
			ang["B_Shin" + side] = 0.9 * tuck
			ang["B_Ankle" + side] = -0.7 * tuck
		ang["Tail_01"] = 0.3 * tuck - 0.2
		poses.append([rig.solve(ang), 0.0])
	rig.write_tracks(anim, poses, samples)
	return anim


## Rear: rise onto the hind legs, paddle the forelegs, come down. 2.2 s one-shot.
static func bake_rear(rig) -> Animation:
	var anim := Animation.new()
	anim.length = 2.2
	var samples := 44
	var poses := []
	for i in samples + 1:
		var t := 2.2 * i / samples
		var up := smoothstep(0.0, 0.55, t) * (1.0 - smoothstep(1.6, 2.2, t))
		var paddle := sin(t * 11.0) * up
		var ang := {
			"Body_Control": 0.72 * up,
			"Neck_01": -0.25 * up, "Neck_02": -0.1 * up, "Head": 0.25 * up,
			"Tail_01": 0.35 * up,
		}
		for side in [".L", ".R"]:
			var ph := 0.0 if side == ".L" else PI
			var pd := sin(t * 11.0 + ph) * up
			ang["F_Thigh_02" + side] = 0.55 * up + 0.3 * pd
			ang["F_Shin" + side] = -1.6 * up - 0.4 * pd
			ang["F_Ankle" + side] = -0.6 * up
			ang["B_Thigh_01" + side] = -0.5 * up
			ang["B_Tigh_02" + side] = -0.1 * up
			ang["B_Shin" + side] = 0.25 * up
			ang["B_Ankle" + side] = 0.15 * up
		poses.append([rig.solve(ang), 0.42 * up])
	rig.write_tracks(anim, poses, samples)
	return anim


## Flight: legs folded, slow paddle, tail streaming. 1.5 s loop.
static func bake_fly(rig) -> Animation:
	var anim := Animation.new()
	anim.length = 1.5
	anim.loop_mode = Animation.LOOP_LINEAR
	var samples := 30
	var poses := []
	for i in samples + 1:
		var t := 1.5 * i / samples
		var w := TAU * t / 1.5
		var ang := {"Neck_01": 0.05 * sin(w), "Tail_01": -0.35, "Tail_02": -0.15 + 0.08 * sin(w), "Tail_03": 0.08 * sin(w - 1.0)}
		for side in [".L", ".R"]:
			var o := 0.0 if side == ".L" else 0.6
			ang["F_Thigh_02" + side] = 0.6 + 0.12 * sin(w + o)
			ang["F_Shin" + side] = -1.8
			ang["F_Ankle" + side] = -0.6
			ang["B_Tigh_02" + side] = -0.35 + 0.12 * sin(w + o)
			ang["B_Shin" + side] = 0.2
			ang["B_Ankle" + side] = -0.4
		poses.append([rig.solve(ang), 0.0])
	rig.write_tracks(anim, poses, samples)
	return anim


## Footfall offsets for any speed (blended between neighbouring gaits) so the
## sound and dust can be triggered in time with the animation.
static func params_for_speed(speed: float) -> Dictionary:
	var names := ["walk", "trot", "canter", "gallop"]
	var sp := absf(speed)
	if sp <= GAITS.walk.speed:
		return GAITS.walk
	for i in 3:
		var a: Dictionary = GAITS[names[i]]
		var b: Dictionary = GAITS[names[i + 1]]
		if sp <= b.speed:
			var t: float = (sp - a.speed) / (b.speed - a.speed)
			var off := []
			for l in 4:
				var d := fposmod(float(b.off[l]) - float(a.off[l]) + 0.5, 1.0) - 0.5
				off.append(fposmod(float(a.off[l]) + d * t, 1.0))
			return {"freq": lerpf(a.freq, b.freq, t), "duty": lerpf(a.duty, b.duty, t), "off": off}
	return GAITS.gallop


## Stride frequency that keeps the hooves from skating at this speed.
static func freq_for_speed(speed: float) -> float:
	var sp := absf(speed)
	if sp < 0.05:
		return 1.0
	var names := ["walk", "trot", "canter", "gallop"]
	if sp <= GAITS.walk.speed:
		return GAITS.walk.freq * lerpf(0.55, 1.0, sp / GAITS.walk.speed)
	for i in 3:
		var a: Dictionary = GAITS[names[i]]
		var b: Dictionary = GAITS[names[i + 1]]
		if sp <= b.speed:
			return lerpf(a.freq, b.freq, (sp - a.speed) / (b.speed - a.speed))
	return GAITS.gallop.freq * sqrt(sp / GAITS.gallop.speed)
