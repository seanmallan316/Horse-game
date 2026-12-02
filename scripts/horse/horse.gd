class_name Horse
extends CharacterBody3D
## A rideable horse: physics body (Jolt), stats, stamina and gait logic.
##
## Who controls it is decided by its `brain` (PlayerBrain, RaceAIBrain,
## RemoteBrain...). A brain only fills in `cmd` each physics tick; the horse turns
## those commands into believable motion limited by its stats and the terrain.

signal stamina_empty
signal landed(impact: float)
signal footfall(surface: String, pos: Vector3, strength: float)
signal jumped(at_speed: float)

enum Gait { STOP, WALK, TROT, CANTER, GALLOP }
const GAIT_NAMES := ["Standing", "Walk", "Trot", "Canter", "Gallop"]
const GAIT_SPEED := [0.0, 1.7, 4.2, 7.5, 13.0]   # gallop replaced by the horse's own speed stat
const GRAVITY := 20.0

## The owned-horse dictionary (see HorseCatalog). Set via set_horse().
var data: Dictionary = {}
var stats: Dictionary = {}
var trait_name := ""
var can_fly := false
var crystal_touch := false     # Prismara: whatever her hooves touch turns to crystal
var _still_stamp := 0.0

## Commands written by the brain every tick.
var cmd := {
	"dir": Vector3.ZERO,      # desired world-space heading (unit) or zero
	"gait": Gait.STOP,        # requested gait
	"reverse": false,         # back up slowly
	"jump": false,            # one-tick pulse
	"rear": false,            # one-tick pulse
	"fly": 0.0,               # -1 descend .. +1 climb (flyers only)
}
var brain: Node = null

var rig: HorseRig
var heading := 0.0             # yaw in radians (0 = facing -Z)
var speed := 0.0               # m/s along heading (negative = backing up)
var stamina := 100.0
var stamina_locked := false     # exhausted: no gallop until partly recovered
var flying := false
var buffs := {}                 # temporary feed buffs: key -> [value, seconds_left]
var is_remote := false          # driven by network snapshots instead of physics
var distance_travelled := 0.0
var current_gait := Gait.STOP
var surface := "grass"

var _turn_rate := 0.0
var _rear_time := 0.0
var _was_on_floor := true
var _air_vy := 0.0
var _idle_time := 0.0
var _prev_speed := 0.0
var _accel_f := 0.0
var _impact := 0.0
var _impact_v := 0.0
var wet := 0.0
var sweat := 0.0
var mud := 0.0
var _cond_t := 0.0
var burst_t := 0.0          # seconds of spur burst left
var slipstream := 0.0       # 0..1 when tucked in behind another horse
signal burst_started


func _ready() -> void:
	collision_layer = 2
	collision_mask = 1 | 2
	floor_max_angle = deg_to_rad(50.0)
	floor_snap_length = 0.8
	safe_margin = 0.04
	# body capsule (horse-to-horse and obstacle contact) + leg column (floor)
	var body := CollisionShape3D.new()
	var cap := CapsuleShape3D.new()
	cap.radius = 0.45
	cap.height = 2.3
	body.shape = cap
	body.rotation_degrees = Vector3(90, 0, 0)
	body.position = Vector3(0, 1.3, 0)
	add_child(body)
	var legs := CollisionShape3D.new()
	var cyl := CylinderShape3D.new()
	cyl.radius = 0.32
	cyl.height = 1.0
	legs.shape = cyl
	legs.position = Vector3(0, 0.55, 0)
	add_child(legs)
	if rig == null:
		rig = HorseRig.new()
		add_child(rig)
	rig.footstep.connect(_on_rig_footstep)


func set_horse(h: Dictionary) -> void:
	data = h
	trait_name = h.get("trait", "")
	can_fly = trait_name in ["Skyborn", "Crystalstep"]
	crystal_touch = trait_name == "Crystalstep"
	recompute_stats()
	stamina = stats.stamina
	if rig == null:
		rig = HorseRig.new()
		add_child(rig)
	if rig.coat_mat == null and rig.model == null:
		rig.build()
	rig.apply_look(HorseCatalog.look_of(h))


func recompute_stats() -> void:
	var b := {}
	for k in buffs.keys():
		b[k] = buffs[k][0]
	stats = HorseCatalog.stats_of(data, b)


func add_buff(key: String, value: float, seconds: float) -> void:
	buffs[key] = [value, seconds]
	recompute_stats()


func gait_name() -> String:
	if flying:
		return "Flying"
	return GAIT_NAMES[current_gait]


func top_speed_for(g: int) -> float:
	if g == Gait.GALLOP:
		var sp: float = stats.get("speed", 13.0)
		if trait_name == "Fire-Hearted":
			sp *= 1.0 + (1.0 - stamina / maxf(stats.stamina, 1.0)) * 0.08
		return sp
	return GAIT_SPEED[g] * (1.0 + (float(stats.get("speed", 13.0)) - 13.0) * 0.02)


func _physics_process(delta: float) -> void:
	_crystal_stand(delta)
	_tick_buffs(delta)
	_tick_condition(delta)
	if brain and brain.has_method("think"):
		brain.think(self, delta)
	if is_remote:
		_update_rig(delta)
		return
	if flying:
		_fly(delta)
	else:
		_ride(delta)
	_update_rig(delta)
	cmd.jump = false
	cmd.rear = false


func _ride(delta: float) -> void:
	var on_floor := is_on_floor()
	var handling: float = stats.get("handling", 1.0)
	if trait_name == "Steady":
		handling *= 1.1

	# --- gait & stamina ---
	var want: int = cmd.gait
	if stamina_locked and want == Gait.GALLOP:
		want = Gait.CANTER
	if _rear_time > 0.0:
		want = Gait.STOP
	var target := top_speed_for(want)
	if burst_t > 0.0 and want == Gait.GALLOP:
		target += 3.2
	burst_t = maxf(burst_t - delta, 0.0)
	target *= 1.0 + slipstream * 0.04
	if cmd.reverse and want <= Gait.WALK:
		target = -1.3
	# terrain: uphill and water slow the horse
	var fwd := Vector3(sin(heading), 0.0, -cos(heading)) * -1.0
	fwd = Vector3(-sin(heading), 0.0, -cos(heading))
	var p := global_position
	var grade := (WorldGen.ride_height(p.x + fwd.x * 2.0, p.z + fwd.z * 2.0) - WorldGen.ride_height(p.x, p.z)) / 2.0
	var slope_pen := clampf((grade - 0.12) * 1.6, 0.0, 0.7)
	if trait_name == "Sure-Footed":
		slope_pen *= 0.4
	target *= 1.0 - slope_pen
	var wh := WorldGen.water_height(p.x, p.z)
	if wh > p.y + 0.3:
		target *= 0.85 if trait_name == "Cold-Blooded" else 0.6
	var accel: float = stats.get("accel", 4.0)
	if trait_name == "Sprinter":
		accel *= 1.25
	var rate := accel if absf(target) > absf(speed) else accel * 1.6
	if not on_floor:
		rate *= 0.2
	speed = move_toward(speed, target, rate * delta)

	var gallop_now := speed > GAIT_SPEED[Gait.CANTER] + 1.0
	if gallop_now:
		var drain := 5.5
		if trait_name == "Endurance":
			drain *= 0.75
		elif trait_name == "Sprinter":
			drain *= 1.15
		drain *= 1.0 - slipstream * 0.45
		stamina -= drain * delta
		if stamina <= 0.0:
			stamina = 0.0
			stamina_locked = true
			stamina_empty.emit()
	else:
		var regen := 8.0 if speed < GAIT_SPEED[Gait.TROT] + 0.5 else 4.5
		regen *= float(stats.get("regen_mult", 1.0))
		stamina = minf(stamina + regen * delta, stats.stamina)
		if stamina_locked and stamina > stats.stamina * 0.3:
			stamina_locked = false
	current_gait = _gait_from_speed(speed)

	# --- steering ---
	var d: Vector3 = cmd.dir
	var max_turn := lerpf(2.6, 1.05, clampf(absf(speed) / 14.0, 0.0, 1.0)) * handling
	var want_turn := 0.0
	if d.length_squared() > 0.01 and _rear_time <= 0.0:
		var target_yaw := atan2(-d.x, -d.z)
		var diff := wrapf(target_yaw - heading, -PI, PI)
		if cmd.reverse:
			diff = wrapf(target_yaw + PI - heading, -PI, PI) * -1.0
		want_turn = clampf(diff * 3.0, -max_turn, max_turn)
	_turn_rate = move_toward(_turn_rate, want_turn, 8.0 * delta)
	heading = wrapf(heading + _turn_rate * delta, -PI, PI)
	rotation.y = heading

	# --- jump / rear ---
	if cmd.jump and on_floor and _rear_time <= 0.0:
		var jh: float = stats.get("jump", 1.2) * (1.3 if trait_name == "Leaper" else 1.0)
		_air_vy = sqrt(2.0 * GRAVITY * jh)
		rig.play_jump()
		jumped.emit(speed)
		on_floor = false
	if cmd.rear and on_floor and absf(speed) < 3.0 and _rear_time <= 0.0:
		_rear_time = 2.2
		rig.play_rear()
	_rear_time = maxf(_rear_time - delta, 0.0)

	# --- move ---
	if on_floor and _air_vy <= 0.0:
		_air_vy = -1.0
	else:
		_air_vy -= GRAVITY * delta
	var hv := fwd * speed
	velocity = Vector3(hv.x, _air_vy, hv.z)
	move_and_slide()
	# collisions with rocks/trees/other horses bleed speed
	for i in get_slide_collision_count():
		var c := get_slide_collision(i)
		var n := c.get_normal()
		if n.y < 0.5:
			var hit := -fwd.dot(Vector3(n.x, 0, n.z).normalized())
			if hit > 0.6:
				speed *= 1.0 - (hit - 0.6) * 1.5 * delta * 10.0
	if is_on_floor() and not _was_on_floor:
		landed.emit(absf(_air_vy))
		_impact_v -= clampf(absf(_air_vy) * 0.35, 0.0, 3.0)
		_air_vy = 0.0
	_was_on_floor = is_on_floor()
	_ground_fallback()
	_world_limit()
	distance_travelled += absf(speed) * delta

	# take off (Skyborn): climb while moving
	if can_fly and cmd.fly > 0.5 and speed > 6.0:
		flying = true
		_air_vy = 4.0


func _fly(delta: float) -> void:
	var d: Vector3 = cmd.dir
	var target := 22.0 if cmd.gait >= Gait.CANTER else 12.0
	if d.length_squared() < 0.01:
		target = 6.0
	speed = move_toward(speed, target, 6.0 * delta)
	if d.length_squared() > 0.01:
		var target_yaw := atan2(-d.x, -d.z)
		var diff := wrapf(target_yaw - heading, -PI, PI)
		_turn_rate = move_toward(_turn_rate, clampf(diff * 2.0, -1.6, 1.6), 4.0 * delta)
	else:
		_turn_rate = move_toward(_turn_rate, 0.0, 4.0 * delta)
	heading = wrapf(heading + _turn_rate * delta, -PI, PI)
	rotation.y = heading
	_air_vy = move_toward(_air_vy, float(cmd.fly) * 9.0, 12.0 * delta)
	var fwd := Vector3(-sin(heading), 0.0, -cos(heading))
	velocity = fwd * speed + Vector3(0, _air_vy, 0)
	move_and_slide()
	var p := global_position
	var ground := WorldGen.ride_height(p.x, p.z)
	if p.y > ground + 900.0:
		global_position.y = ground + 900.0
	if (is_on_floor() or p.y < ground + 0.2) and cmd.fly < 0.0:
		flying = false
		_air_vy = 0.0
	if p.y < ground:
		global_position.y = ground
	_world_limit()
	current_gait = Gait.GALLOP
	distance_travelled += speed * delta


## Keep the horse on the ground even where no collision chunk is loaded (AI far away).
func _ground_fallback() -> void:
	var p := global_position
	var h := WorldGen.ride_height(p.x, p.z)
	if p.y < h - 0.25:
		global_position.y = h
		_air_vy = 0.0


func _world_limit() -> void:
	var p := global_position
	var r := Vector2(p.x, p.z).length()
	if r > WorldGen.WORLD_LIMIT and not flying:
		var back := Vector2(p.x, p.z).normalized() * WorldGen.WORLD_LIMIT
		global_position = Vector3(back.x, p.y, back.y)
		speed *= 0.5


func _gait_from_speed(s: float) -> int:
	var a := absf(s)
	if a < 0.3:
		return Gait.STOP
	if a < (GAIT_SPEED[1] + GAIT_SPEED[2]) * 0.5:
		return Gait.WALK
	if a < (GAIT_SPEED[2] + GAIT_SPEED[3]) * 0.5:
		return Gait.TROT
	if a < GAIT_SPEED[3] + 1.5:
		return Gait.CANTER
	return Gait.GALLOP


func _update_rig(delta: float) -> void:
	if rig == null:
		return
	rig.speed = speed
	rig.turn_rate = _turn_rate
	rig.grounded = is_on_floor() or is_remote
	rig.flying = flying
	var p := global_position
	var fwd := Vector3(-sin(heading), 0.0, -cos(heading))
	var right := Vector3(cos(heading), 0.0, -sin(heading))
	if not flying:
		var hf := WorldGen.ride_height(p.x + fwd.x * 1.1, p.z + fwd.z * 1.1)
		var hb := WorldGen.ride_height(p.x - fwd.x * 1.1, p.z - fwd.z * 1.1)
		var hr := WorldGen.ride_height(p.x + right.x * 0.45, p.z + right.z * 0.45)
		var hl := WorldGen.ride_height(p.x - right.x * 0.45, p.z - right.z * 0.45)
		rig.slope_pitch = lerpf(rig.slope_pitch, clampf(atan2(hf - hb, 2.2), -0.5, 0.5), 1.0 - exp(-8.0 * delta))
		rig.slope_roll = lerpf(rig.slope_roll, clampf(atan2(hl - hr, 0.9) * 0.5, -0.2, 0.2), 1.0 - exp(-8.0 * delta))
	else:
		rig.slope_pitch = lerpf(rig.slope_pitch, clampf(_air_vy * 0.05, -0.4, 0.4), 1.0 - exp(-4.0 * delta))
		rig.slope_roll = 0.0
	# acceleration and braking rock the body; landings compress it on a spring
	var acc := (speed - _prev_speed) / maxf(delta, 0.001)
	_prev_speed = speed
	_accel_f = lerpf(_accel_f, clampf(acc, -12.0, 12.0), 1.0 - exp(-5.0 * delta))
	rig.accel_pitch = clampf(_accel_f * 0.012, -0.1, 0.09)
	_impact_v += (-_impact * 140.0 - _impact_v * 14.0) * delta
	_impact += _impact_v * delta
	rig.impact = clampf(-_impact, -0.05, 0.25)
	var tired := 1.0 - stamina / maxf(float(stats.get("stamina", 100.0)), 1.0)
	rig.effort = move_toward(rig.effort, clampf(tired * 1.3 + sweat * 0.4, 0.0, 1.0), delta * 0.2)
	var target_lean := clampf(-_turn_rate * absf(speed) * 0.022, -0.28, 0.28)
	rig.lean = lerpf(rig.lean, target_lean, 1.0 - exp(-6.0 * delta))
	if absf(speed) < 0.2 and not flying:
		_idle_time += delta
	else:
		_idle_time = 0.0
	rig.graze = move_toward(rig.graze, 1.0 if _idle_time > 12.0 else 0.0, delta * 0.6)


## Coat condition: soaked by rivers and rain, sweaty after hard riding, muddy
## legs after splashing through water or wet ground. Fades slowly.
func _tick_condition(delta: float) -> void:
	var p := global_position
	var in_water := WorldGen.water_height(p.x, p.z) > p.y + 0.2
	var galloping := absf(speed) > GAIT_SPEED[Gait.CANTER] + 1.0
	sweat = clampf(sweat + (delta / 45.0 if galloping else -delta / 100.0), 0.0, 1.0)
	var wet_t := maxf(Game.rain_level * 0.9, 1.0 if in_water else 0.0)
	wet = move_toward(wet, wet_t, delta / (3.0 if wet_t > wet else 90.0))
	if (in_water or Game.ground_wet > 0.3) and absf(speed) > 2.0 and surface != "rock":
		mud = minf(mud + delta / (6.0 if in_water else 20.0), 1.0)
	else:
		mud = maxf(mud - delta / 240.0, 0.0)
	_cond_t -= delta
	if _cond_t <= 0.0 and rig:
		_cond_t = 0.25
		rig.set_condition(wet, sweat, mud)


## Spur hard while already galloping: a short surge that costs stamina.
func try_burst() -> bool:
	if current_gait != Gait.GALLOP or burst_t > 0.0 or stamina < 18.0 or flying:
		return false
	stamina -= 15.0
	burst_t = 2.0
	burst_started.emit()
	return true


## Tucked in 2-8 m behind another horse heading the same way.
func update_slipstream(others: Array) -> void:
	var best := 0.0
	var f := forward()
	for o in others:
		if o == self or not is_instance_valid(o):
			continue
		var rel: Vector3 = o.global_position - global_position
		rel.y = 0.0
		var ahead := rel.dot(f)
		var side := (rel - f * ahead).length()
		if ahead > 2.0 and ahead < 9.0 and side < 1.6 and (o as Horse).forward().dot(f) > 0.8:
			best = maxf(best, 1.0 - (ahead - 2.0) / 7.0)
	slipstream = lerpf(slipstream, best, 0.2)


func _tick_buffs(delta: float) -> void:
	if buffs.is_empty():
		return
	var changed := false
	for k in buffs.keys():
		buffs[k][1] -= delta
		if buffs[k][1] <= 0.0:
			buffs.erase(k)
			changed = true
	if changed:
		recompute_stats()


func _on_rig_footstep(_leg: int, pos: Vector3, strength: float) -> void:
	surface = WorldGen.surface_at(global_position)
	footfall.emit(surface, pos, strength)
	if crystal_touch and Game.main and Game.main.crystal_field and not flying:
		Game.main.crystal_field.stamp(pos, strength, surface)


## Standing still, Prismara's hooves crystallise the ground under them too.
func _crystal_stand(delta: float) -> void:
	if not crystal_touch or flying or absf(speed) > 0.3 or Game.main == null or Game.main.crystal_field == null:
		return
	_still_stamp -= delta
	if _still_stamp > 0.0:
		return
	_still_stamp = 2.5
	for fb in HorseRig.FEET:
		var p := rig.bone_world(fb).origin
		Game.main.crystal_field.stamp(p, 0.55, surface)


func forward() -> Vector3:
	return Vector3(-sin(heading), 0.0, -cos(heading))


## Snapshot for multiplayer and saving.
func snapshot() -> Dictionary:
	return {"p": global_position, "h": heading, "s": speed, "f": flying}


func apply_snapshot(s: Dictionary, blend: float) -> void:
	global_position = global_position.lerp(s.p, blend)
	heading = lerp_angle(heading, s.h, blend)
	rotation.y = heading
	speed = lerpf(speed, s.s, blend)
	flying = s.f
	current_gait = _gait_from_speed(speed)
