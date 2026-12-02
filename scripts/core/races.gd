extends Node
## Races (autoload, the RaceManager).
##
## Courses are generated from each realm's real terrain and landmarks, so they
## always ride over actual hills, rivers and past real ruins. Race types:
##   sprint       point to point
##   circuit      laps of a loop
##   checkpoint   visit landmarks in order
##   crosscountry long route over rough ground
##   trial        alone against the clock (gold = 1st, silver = 2nd)
##   challenge    random event race that appears near the player
##
## Rewards by final position (exactly as designed):
##   1st  -> a new unique horse from this realm
##   2nd  -> a chest containing a common horse
##   last -> carrots and hay
##   anyone else -> crowns and a carrot
## plus crowns for everyone, race wins count toward opening the next realm.

signal race_prepared(race: Dictionary)
signal race_started(race: Dictionary)
signal checkpoint_passed(index: int, total: int)
signal lap_completed(lap: int, laps: int)
signal standings_changed(standings: Array)
signal race_finished(result: Dictionary)
signal countdown(n: int)

const CP_RADIUS := 13.0

var active: Dictionary = {}
var racers: Array = []          # [{horse, name, player, brain, cp, lap, done, time, uid}]
var state := "idle"             # idle, countdown, running, results
var time := 0.0
var _cd := 0.0
var _rubber_t := 0.0
var _gates: Node3D
var _cache := {}
var challenge: Dictionary = {}  # the current dynamic event race, if any
var _challenge_t := 240.0
var multiplayer_race := false


func races_for(realm: String) -> Array:
	realm = WorldDefs.canonical(realm)
	if _cache.has(realm):
		return _cache[realm]
	var prev := WorldGen.def
	var d := WorldDefs.get_def(realm)
	WorldGen.configure(d)
	var plan := WorldGen.town
	var out_r := plan.core + plan.blend + 40.0
	# a point out in the countryside in the direction of compass bearing deg
	var away := func(deg: float, r: float) -> Vector2:
		return TownPlan.dir_of(deg) * r
	var list := []
	match realm:
		"bloom_heart_city":
			list.append(_make(realm, 0, "Blossom Ring Race", "circuit", 2, _exact(plan.ring_loop(12))))
			list.append(_make(realm, 1, "Petal Street Dash", "sprint", 1, _town(plan, 2, 0)))
			list.append(_make(realm, 2, "Meadow Gallop", "sprint", 1, _path(plan.avenue_end(1, 30.0), away.call(115.0, out_r + 480.0), 110.0, 2)))
			list.append(_make(realm, 3, "Heart Hills Trial", "trial", 1, _loop(away.call(225.0, out_r + 200.0), 210.0, 160.0, 12, 5)))
		"snowville":
			list.append(_make(realm, 0, "Snowy Streets Sprint", "sprint", 1, _town(plan, 1, 0)))
			list.append(_make(realm, 1, "Frosty Ring Run", "circuit", 2, _exact(plan.ring_loop(12))))
			list.append(_make(realm, 2, "Pine Forest Loop", "circuit", 1, _loop(away.call(240.0, out_r + 190.0), 200.0, 160.0, 10, 7)))
		"dry_sandy_town":
			list.append(_make(realm, 0, "Market Street Dash", "sprint", 1, _town(plan, 2, 0)))
			list.append(_make(realm, 1, "Dune Gallop", "sprint", 1, _path(plan.avenue_end(1, 30.0), away.call(110.0, out_r + 460.0), 110.0, 9)))
			list.append(_make(realm, 2, "Canyon Gauntlet", "crosscountry", 1, _via([plan.avenue_end(2, 30.0), away.call(200.0, out_r + 160.0), away.call(225.0, out_r + 420.0), away.call(255.0, out_r + 220.0)], 10)))
		"rainy_hills":
			list.append(_make(realm, 0, "Village Lanes Race", "sprint", 1, _town(plan, 1, 0)))
			list.append(_make(realm, 1, "Rolling Hills Circuit", "circuit", 2, _loop(away.call(150.0, out_r + 180.0), 190.0, 150.0, 10, 13)))
			list.append(_make(realm, 2, "Puddle Splash Trial", "trial", 1, _loop(away.call(30.0, out_r + 200.0), 220.0, 160.0, 12, 14)))
	WorldGen.configure(prev)
	_cache[realm] = list
	return list


## Town routes follow the streets exactly; only the last stretch out of town snaps to good ground.
func _town(plan: TownPlan, from_i: int, to_i: int) -> PackedVector3Array:
	var pts := plan.town_route(from_i, to_i)
	var out := _exact(pts)
	var rng := RandomNumberGenerator.new()
	rng.seed = from_i * 31 + to_i
	out[out.size() - 1] = _snap(pts[pts.size() - 1], rng)
	return out


func _exact(pts: PackedVector2Array) -> PackedVector3Array:
	var out := PackedVector3Array()
	for p in pts:
		out.append(Vector3(p.x, WorldGen.height(p.x, p.y), p.y))
	return out


func _make(realm: String, i: int, name: String, type: String, laps: int, pts: PackedVector3Array) -> Dictionary:
	var length := 0.0
	for k in range(1, pts.size()):
		length += pts[k].distance_to(pts[k - 1])
	if type == "circuit" or type == "trial":
		length += pts[pts.size() - 1].distance_to(pts[0])
	length *= laps
	var tier := WorldDefs.index_of(realm)
	return {"id": "%s:race%d" % [realm, i], "realm": realm, "name": name, "type": type, "laps": laps,
		"points": pts, "length": length, "start": pts[0], "opponents": 0 if type == "trial" else 5,
		"skill": [0.82, 0.86, 0.9, 0.94][mini(tier, 3)], "gold": length / (10.2 + tier * 0.4), "silver": length / (8.9 + tier * 0.4)}


func _snap(p: Vector2, rng: RandomNumberGenerator) -> Vector3:
	var q := p
	for attempt in 40:
		if WorldGen.rideable(q.x, q.y):
			break
		q = p + Vector2(rng.randf_range(-1, 1), rng.randf_range(-1, 1)) * (20.0 + attempt * 6.0)
	return Vector3(q.x, WorldGen.height(q.x, q.y), q.y)


func _path(a: Vector2, b: Vector2, step: float, seed_v: int) -> PackedVector3Array:
	var rng := RandomNumberGenerator.new()
	rng.seed = seed_v
	var out := PackedVector3Array()
	var n := maxi(2, int(a.distance_to(b) / step))
	var side := (b - a).orthogonal().normalized()
	for i in n + 1:
		var t := float(i) / n
		var off := sin(t * PI * 2.0 + rng.randf()) * 40.0 * sin(t * PI)
		out.append(_snap(a.lerp(b, t) + side * off, rng))
	return out


func _loop(c: Vector2, rx: float, rz: float, n: int, seed_v: int) -> PackedVector3Array:
	var rng := RandomNumberGenerator.new()
	rng.seed = seed_v
	var out := PackedVector3Array()
	for i in n:
		var a := TAU * i / n
		var j := rng.randf_range(0.85, 1.15)
		out.append(_snap(c + Vector2(cos(a) * rx * j, sin(a) * rz * j), rng))
	return out


func _via(stops: Array, seed_v: int) -> PackedVector3Array:
	var out := PackedVector3Array()
	for i in range(1, stops.size()):
		var seg := _path(stops[i - 1], stops[i], 130.0, seed_v + i)
		for k in seg.size():
			if i > 1 and k == 0:
				continue
			out.append(seg[k])
	return out


# --- running a race ------------------------------------------------------------

## Builds the field and starts the countdown. extra_players: remote multiplayer racers.
func start(race: Dictionary, extra_players: Array = []) -> void:
	if state != "idle":
		return
	active = race
	racers.clear()
	time = 0.0
	var pts: PackedVector3Array = race.points
	var fwd := (pts[1] - pts[0])
	fwd.y = 0.0
	fwd = fwd.normalized()
	var right := fwd.cross(Vector3.UP)
	var heading := atan2(-fwd.x, -fwd.z)
	var grid := func(slot: int) -> Vector3:
		var row := slot / 2
		var col := (slot % 2) * 2 - 1
		var p := pts[0] - fwd * (6.0 + row * 5.0) + right * col * 2.6
		p.y = WorldGen.height(p.x, p.z) + 0.3
		return p
	var player: Horse = Game.player
	player.global_position = grid.call(0)
	player.heading = heading
	player.speed = 0.0
	player.stamina = player.stats.stamina
	racers.append({"horse": player, "name": "You", "player": true, "cp": 1, "lap": 0, "done": false, "time": 0.0, "uid": player.data.uid, "local": true})
	var slot := 1
	for rp in extra_players:
		racers.append({"horse": rp.horse, "name": rp.name, "player": true, "cp": 1, "lap": 0, "done": false, "time": 0.0, "uid": "", "local": false, "peer": rp.peer})
		slot += 1
	var rng := RandomNumberGenerator.new()
	rng.seed = hash(race.id) + Time.get_ticks_msec()
	var pool := HorseCatalog.templates().filter(func(t): return t.origin == race.realm or t.rarity == "common")
	for i in int(race.opponents) - extra_players.size():
		var h: Dictionary
		if rng.randf() < 0.5 and not pool.is_empty():
			h = HorseCatalog.instance_of(pool[rng.randi_range(0, pool.size() - 1)], "ai%d" % i)
		else:
			h = HorseCatalog.generate_common(rng, race.realm, "ai%d" % i, WorldDefs.index_of(race.realm) * 0.6)
		var brain := Brains.RaceAIBrain.new()
		brain.waypoints = _expanded_points(race)
		brain.index = 1
		brain.skill = clampf(float(race.skill) + rng.randf_range(-0.05, 0.05), 0.7, 1.02)
		brain.aggression = rng.randf()
		var horse := Game.spawn_horse(h, grid.call(slot), heading, brain, true)
		brain.setup(horse)
		racers.append({"horse": horse, "name": RIDER_NAMES[rng.randi_range(0, RIDER_NAMES.size() - 1)] + " on " + h.name,
			"player": false, "brain": brain, "cp": 1, "lap": 0, "done": false, "time": 0.0, "uid": ""})
		slot += 1
	_build_gates()
	# film the field head-on during the countdown, swing behind on GO
	if Game.camera_rig:
		Game.camera_rig.yaw = heading + PI * 0.92
		Game.camera_rig.pitch = -0.06
		Game.camera_rig.recenter_delay = 9999.0
	state = "countdown"
	_cd = 3.99
	race_prepared.emit(race)
	Audio.set_mood("race")


const RIDER_NAMES := ["Ada", "Bram", "Cass", "Dmitri", "Esme", "Faro", "Greta", "Hal", "Imre", "Juno", "Kit", "Lio", "Mara", "Nico", "Odile", "Pell"]


## Laps unrolled into one waypoint list (AI convenience).
func _expanded_points(race: Dictionary) -> PackedVector3Array:
	var pts: PackedVector3Array = race.points
	var out := PackedVector3Array()
	var loop: bool = race.type in ["circuit", "trial"]
	for l in int(race.laps):
		for i in pts.size():
			if l > 0 and i == 0 and not loop:
				continue
			out.append(pts[i])
	if loop:
		out.append(pts[0])
	return out


func checkpoint_count() -> int:
	return _expanded_points(active).size()


func _build_gates() -> void:
	if _gates:
		_gates.queue_free()
	_gates = Node3D.new()
	Game.world.add_child(_gates)
	var pts := _expanded_points(active)
	for i in pts.size():
		var g := RaceGate.new()
		g.index = i
		g.final = i == pts.size() - 1
		g.position = pts[i]
		var nxt := pts[mini(i + 1, pts.size() - 1)] if i < pts.size() - 1 else pts[i] + (pts[i] - pts[maxi(i - 1, 0)])
		var d := nxt - pts[i]
		g.rotation.y = atan2(-d.x, -d.z)
		_gates.add_child(g)
	_update_gate_highlight()


func _update_gate_highlight() -> void:
	if not _gates:
		return
	var me := _me()
	for g in _gates.get_children():
		(g as RaceGate).set_state(g.index == me.cp, g.index < me.cp)


func _me() -> Dictionary:
	for r in racers:
		if r.get("local", false):
			return r
	return racers[0]


func _process(delta: float) -> void:
	match state:
		"countdown":
			var before := int(ceil(_cd))
			_cd -= delta
			for r in racers:
				r.horse.cmd.gait = Horse.Gait.STOP
				r.horse.speed = 0.0
			if int(ceil(_cd)) != before and _cd > 0.0:
				countdown.emit(int(ceil(_cd)))
			if _cd <= 0.0:
				state = "running"
				countdown.emit(0)
				if Game.camera_rig:
					Game.camera_rig.recenter_delay = 0.0
					get_tree().create_timer(2.5).timeout.connect(func(): Game.camera_rig.recenter_delay = 1.4)
					Game.camera_rig.punch_fov(6.0)
				race_started.emit(active)
		"running":
			time += delta
			_tick_running(delta)
		_:
			_tick_challenge(delta)


func _tick_running(delta: float) -> void:
	var pts := _expanded_points(active)
	var total := pts.size()
	for r in racers:
		if r.done:
			continue
		var h: Horse = r.horse
		if r.cp < total and h.global_position.distance_to(pts[r.cp]) < CP_RADIUS + (4.0 if not r.player else 0.0):
			r.cp += 1
			if r.has("brain"):
				r.brain.index = r.cp
			if r.get("local", false):
				checkpoint_passed.emit(r.cp - 1, total)
				_update_gate_highlight()
			if r.cp >= total:
				r.done = true
				r.time = time
				if r.get("local", false):
					Audio.play("crowd_cheer", -2.0 if _place_now(r) <= 3 else -8.0)
					_confetti(r.horse.global_position + Vector3(0, 3.0, 0))
				if r.has("brain"):
					r.brain.finished = true
	_overtakes(delta)
	var horses := racers.map(func(r): return r.horse)
	for r in racers:
		if is_instance_valid(r.horse):
			(r.horse as Horse).update_slipstream(horses)
	_rubber_t -= delta
	if _rubber_t <= 0.0:
		_rubber_t = 1.0
		_apply_rubber_band(pts)
		standings_changed.emit(standings())
	var me := _me()
	if me.done:
		# let the others finish for a moment, then close the race
		var all_done := racers.all(func(r): return r.done)
		if all_done or time - float(me.time) > 15.0:
			_finish()


## Confetti burst over the finish.
func _confetti(pos: Vector3) -> void:
	var p := GPUParticles3D.new()
	p.amount = 260
	p.lifetime = 3.5
	p.one_shot = true
	p.explosiveness = 0.95
	p.local_coords = false
	var m := ParticleProcessMaterial.new()
	m.direction = Vector3(0, 1, 0)
	m.spread = 70.0
	m.initial_velocity_min = 6.0
	m.initial_velocity_max = 11.0
	m.gravity = Vector3(0, -4.0, 0)
	m.damping_min = 2.0
	m.damping_max = 3.5
	m.angular_velocity_min = -720.0
	m.angular_velocity_max = 720.0
	m.hue_variation_min = -1.0
	m.hue_variation_max = 1.0
	m.color = Color(1.0, 0.45, 0.35)
	m.turbulence_enabled = true
	m.turbulence_noise_strength = 2.0
	p.process_material = m
	var q := QuadMesh.new()
	q.size = Vector2(0.09, 0.05)
	var qm := StandardMaterial3D.new()
	qm.vertex_color_use_as_albedo = true
	qm.cull_mode = BaseMaterial3D.CULL_DISABLED
	qm.metallic = 0.6
	qm.roughness = 0.3
	q.material = qm
	p.draw_pass_1 = q
	Game.world.add_child(p)
	p.global_position = pos
	p.emitting = true
	get_tree().create_timer(4.0).timeout.connect(p.queue_free)


var _whoosh_cd := 0.0
## A rival thundering past close by gets a whoosh and a little camera kick.
func _overtakes(delta: float) -> void:
	_whoosh_cd -= delta
	if _whoosh_cd > 0.0 or Game.player == null:
		return
	var me: Horse = Game.player
	for r in racers:
		if r.get("local", false) or not is_instance_valid(r.horse):
			continue
		var h: Horse = r.horse
		var d := h.global_position.distance_to(me.global_position)
		var rel := absf(h.speed - me.speed)
		if d < 3.5 and rel > 1.5 and h.speed > 8.0:
			Audio.play("whoosh_pass", -6.0)
			Game.camera_rig.add_trauma(0.12)
			_whoosh_cd = 1.5
			return


func _place_now(r: Dictionary) -> int:
	var s := standings()
	return s.find(r) + 1


func _progress(r: Dictionary, pts: PackedVector3Array) -> float:
	if r.done:
		return 1e9 - float(r.time)
	var cp: int = mini(r.cp, pts.size() - 1)
	return float(r.cp) * 10000.0 - r.horse.global_position.distance_to(pts[cp])


func standings() -> Array:
	var pts := _expanded_points(active)
	var s := racers.duplicate()
	s.sort_custom(func(a, b): return _progress(a, pts) > _progress(b, pts))
	return s


func _apply_rubber_band(pts: PackedVector3Array) -> void:
	var me := _me()
	var mp := _progress(me, pts)
	for r in racers:
		if not r.has("brain"):
			continue
		var diff := (_progress(r, pts) - mp) / 10000.0
		r.brain.rubber = clampf(1.0 - diff * 0.03, 0.94, 1.06)


func place_of_player() -> int:
	var s := standings()
	for i in s.size():
		if s[i].get("local", false):
			return i + 1
	return s.size()


func _finish() -> void:
	state = "results"
	var s := standings()
	var me := _me()
	var place := place_of_player()
	var field := s.size()
	if active.type == "trial":
		var t: float = me.time
		place = 1 if t <= active.gold else (2 if t <= active.silver else 3)
		field = 3
	var result := grant_rewards(active, place, field, float(me.time))
	result["standings"] = s.map(func(r): return {"name": r.name, "time": r.time if r.done else -1.0, "player": r.get("local", false)})
	race_finished.emit(result)
	Audio.set_mood("explore")


## Applies the reward table and records progress. Returns what was granted.
func grant_rewards(race: Dictionary, place: int, field: int, t: float) -> Dictionary:
	var realm: String = race.realm
	var r := SaveData.realm(realm)
	var result := {"race": race, "place": place, "field": field, "time": t, "horse": {}, "chest": false,
		"carrots": 0, "hay": 0, "crowns": 0, "first_win": false}
	var best: int = int(r.race_best.get(race.id, 99))
	if place == 1:
		result.first_win = best != 1
		result.horse = Horses.grant_unique(realm)
		result.crowns = 60
	elif place == 2:
		Inventory.add("chest_common")
		result.chest = true
		result.crowns = 35
	elif place == field:
		Inventory.add("carrot", 4)
		Inventory.add("hay", 3)
		result.carrots = 4
		result.hay = 3
		result.crowns = 5
	else:
		Inventory.add("carrot", 1)
		result.carrots = 1
		result.crowns = 25 - place * 2
	Inventory.add_crowns(result.crowns)
	if place < best:
		r.race_best[race.id] = place
	var prev_t: float = float(r.race_times.get(race.id, 1e9))
	if place == 1 or race.type == "trial":
		if t < prev_t:
			r.race_times[race.id] = t
	var lb: Dictionary = SaveData.state.leaderboard
	if not lb.has(race.id):
		lb[race.id] = []
	lb[race.id].append({"t": t, "place": place, "horse": Horses.active().name})
	lb[race.id].sort_custom(func(a, b): return a.t < b.t)
	lb[race.id] = lb[race.id].slice(0, 10)
	SaveData.state.stats.races += 1
	if place == 1:
		SaveData.state.stats.wins += 1
	var h := Horses.active()
	h.races = int(h.races) + 1
	if place == 1:
		h.wins = int(h.wins) + 1
	Horses.add_affinity(h, 4.0 if place == 1 else 2.0)
	Worlds.progress_changed.emit(realm)
	Lore.check_awakening()
	SaveData.save_game()
	return result


## Clears the field after the results screen.
func cleanup() -> void:
	for r in racers:
		if not r.player and is_instance_valid(r.horse):
			r.horse.queue_free()
	racers.clear()
	if _gates:
		_gates.queue_free()
		_gates = null
	active = {}
	state = "idle"


func abandon() -> void:
	if state == "idle":
		return
	cleanup()
	Audio.set_mood("explore")


# --- dynamic challenge events ---------------------------------------------------

func _tick_challenge(delta: float) -> void:
	if Game.player == null or Game.state != "explore" or not challenge.is_empty():
		return
	_challenge_t -= delta
	if _challenge_t > 0.0:
		return
	_challenge_t = randf_range(240.0, 420.0)
	var p := Game.player.global_position
	if WorldGen.in_town(p.x, p.z, 60.0):
		_challenge_t = 60.0
		return
	var targets: Array = Worlds.pois(Worlds.current).filter(func(x): return x.type in ["ruin", "lore", "stable"] and Vector2(x.p.x - p.x, x.p.y - p.z).length() > 450.0 and Vector2(x.p.x - p.x, x.p.y - p.z).length() < 1100.0)
	if targets.is_empty():
		return
	var dest: Dictionary = targets[randi() % targets.size()]
	var start2 := Vector2(p.x, p.z) + Vector2(randf_range(-1, 1), randf_range(-1, 1)).normalized() * 25.0
	var pts := _path(start2, dest.p, 120.0, randi())
	challenge = _make(Worlds.current, 90, "Challenge: Race to " + dest.name, "challenge", 1, pts)
	challenge.id = "%s:challenge" % Worlds.current
	challenge.opponents = 3
	Game.notify("A rider is waving you over. A challenge!", "event")
	race_prepared.emit(challenge)
