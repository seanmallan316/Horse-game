extends Node
## Worlds (autoload, the WorldManager): the four worlds, their landmarks and the
## rules that open the way between them.
##
## The worlds come in the designer's order: Bloom Heart City, Snowville,
## Dry Sandy Town and Rainy Hills. Each world's goal is simple and shown on
## screen: win 2 races there. That opens the next world (its gate lights up and
## it appears on the map). Finishing Rainy Hills brings Prismara, the flying
## crystal feather-wing horse.
##
## Landmarks (POIs) are placed deterministically from each world's seed and its
## town plan, so they never move between sessions. Progress lives in SaveData.
##
## The older, quieter secret is still there: read every lore stone, find every
## glimmer and win every race, and the Quiet Circle wakes.

signal realm_changed(id: String)
signal progress_changed(id: String)
signal discovered(poi: Dictionary)
signal world_unlocked(id: String)          # a new world just opened
signal prismara_earned                     # the last world's goal is done

const LORE_PER_REALM := 5
const SHARDS_PER_REALM := 3
const KEY_LORE := 3
const GATE_WINS := 2

var current := "bloom_heart_city"
var _poi_cache := {}


func _ready() -> void:
	current = WorldDefs.canonical(SaveData.state.get("realm", "bloom_heart_city"))
	SaveData.state.realm = current
	WorldGen.configure(WorldDefs.get_def(current))


func def() -> Dictionary:
	return WorldDefs.get_def(current)


func realm_ids() -> Array:
	return WorldDefs.all().map(func(d): return d.id)


func is_unlocked(id: String) -> bool:
	return SaveData.realm(WorldDefs.canonical(id)).unlocked


## All landmarks of a realm: stable, wrangler, ruins, lore stones, shards, gates,
## the stone circle and wild herds. y is filled in when the realm is active.
func pois(id: String) -> Array:
	if _poi_cache.has(id):
		return _poi_cache[id]
	var d := WorldDefs.get_def(id)
	var prev := WorldGen.def
	WorldGen.configure(d)
	var rng := RandomNumberGenerator.new()
	rng.seed = int(d.seed) * 7 + 3
	var list := []
	var used: Array[Vector2] = []
	var place_near := func(c: Vector2, spread: float) -> Vector2:
		for attempt in 200:
			var q := c + Vector2(rng.randf_range(-1, 1), rng.randf_range(-1, 1)) * spread * (1.0 + attempt * 0.05)
			if WorldGen.rideable(q.x, q.y):
				return q
		return c
	var place := func(rmin: float, rmax: float, spacing: float) -> Vector2:
		for attempt in 400:
			var a := rng.randf() * TAU
			var r := rng.randf_range(rmin, rmax)
			var p := Vector2(cos(a), sin(a)) * r
			if not WorldGen.rideable(p.x, p.y):
				continue
			var ok := true
			for u in used:
				if u.distance_to(p) < spacing:
					ok = false
					break
			if ok:
				used.append(p)
				return p
		return Vector2(rng.randf_range(-300, 300), rng.randf_range(-300, 300))
	var idx := WorldDefs.index_of(id)
	var plan := TownPlan.for_def(d)
	var far0 := plan.core + plan.blend * 0.6 if plan else 220.0
	used.append(Vector2.ZERO)
	var st: Vector2 = plan.stable if plan else Vector2(14, -6)
	list.append({"id": id + ":stable", "type": "stable", "name": "Stable", "p": st})
	var inward := -st.normalized() if st.length() > 1.0 else Vector2(0, 1)
	list.append({"id": id + ":wrangler", "type": "npc", "name": ["Old Maren", "Tobias Fenn", "Ishka", "Bronwen"][idx % 4], "p": st + inward * 9.5 + inward.orthogonal() * 4.0})
	if idx == 0:
		var cp: Vector2 = place_near.call(Vector2(-330, -300), 60.0)
		list.append({"id": "sanctum", "type": "circle", "name": "The Quiet Circle", "p": cp})
		used.append(cp)
	var ruin_names: Array = [["Windbreak Ruins", "The Fallen Arch", "Shepherd's Altar", "Hollow Spire"],
		["Frostwatch", "The Drowned Stair", "Pinegate Keep", "Icefall Tower"],
		["The Sunken Forum", "Mesa of Echoes", "The Ember Gate", "Ashen Colonnade"],
		["Mistmoor Abbey", "The Mossy Arch", "Rainwell", "Thornhill Tower"]][idx % 4]
	for i in 4:
		var p: Vector2 = place.call(far0 + 60.0 + i * 150.0, far0 + 260.0 + i * 200.0, 260.0)
		list.append({"id": "%s:ruin%d" % [id, i], "type": "ruin", "name": ruin_names[i], "p": p})
		list.append({"id": "%s:lore%d" % [id, i], "type": "lore", "name": "Weathered Stone", "p": p + Vector2(6, 3), "lore": i})
	# the fifth lore stone hides alone in a quiet valley
	var hv: Vector2 = place.call(650.0, 980.0, 300.0)
	list.append({"id": "%s:lore4" % id, "type": "lore", "name": "Lonely Stone", "p": hv, "lore": 4})
	# shards: two in ruins' shadows, one on the hidden valley stone
	var ruins := list.filter(func(x): return x.type == "ruin")
	list.append({"id": "%s:shard0" % id, "type": "shard", "name": "Glimmer", "p": ruins[1].p + Vector2(-9, 5)})
	list.append({"id": "%s:shard1" % id, "type": "shard", "name": "Glimmer", "p": ruins[3].p + Vector2(7, -8)})
	list.append({"id": "%s:shard2" % id, "type": "shard", "name": "Glimmer", "p": hv + Vector2(-5, -4)})
	# gates stand just past the end of the town's avenues
	var avs: int = plan.t.avenues.size() if plan else 1
	if idx < WorldDefs.all().size() - 1:
		var gp: Vector2 = plan.avenue_end(0, 34.0, 26.0) if plan else Vector2(0, -900)
		var dv := TownPlan.dir_of(plan.t.avenues[0]) if plan else gp.normalized()
		list.append({"id": id + ":gate_next", "type": "gate", "name": "Gate to " + WorldDefs.all()[idx + 1].name,
			"p": gp, "yaw": atan2(dv.x, dv.y), "to": WorldDefs.all()[idx + 1].id})
	if idx > 0:
		var gb: Vector2 = plan.avenue_end(avs - 1, 34.0, 26.0) if plan else Vector2(-40, 40)
		var dvb := TownPlan.dir_of(plan.t.avenues[avs - 1]) if plan else gb.normalized()
		list.append({"id": id + ":gate_back", "type": "gate", "name": "Gate to " + WorldDefs.all()[idx - 1].name,
			"p": gb, "yaw": atan2(dvb.x, dvb.y), "to": WorldDefs.all()[idx - 1].id})
	# wild herds roam here
	for i in 2:
		list.append({"id": "%s:herd%d" % [id, i], "type": "herd", "name": "Wild Herd", "p": place.call(far0 + 80.0, 900.0, 200.0)})
	for poi in list:
		var p2: Vector2 = poi.p
		poi["pos"] = Vector3(p2.x, WorldGen.height(p2.x, p2.y), p2.y)
	WorldGen.configure(prev)
	_poi_cache[id] = list
	return list


func poi(id: String) -> Dictionary:
	var realm_id := id.split(":")[0] if ":" in id else "bloom_heart_city"
	for p in pois(realm_id):
		if p.id == id:
			return p
	return {}


func pois_of_type(t: String, id := "") -> Array:
	return pois(current if id == "" else id).filter(func(p): return p.type == t)


func mark_discovered(p: Dictionary) -> void:
	var r := SaveData.realm(current)
	if p.id in r.pois:
		return
	r.pois.append(p.id)
	discovered.emit(p)


func is_discovered(id: String) -> bool:
	return id in SaveData.realm(current).pois


# --- progression ---------------------------------------------------------------

func wins_in(id: String) -> int:
	var n := 0
	for k in SaveData.realm(id).race_best.keys():
		if int(SaveData.realm(id).race_best[k]) == 1:
			n += 1
	return n


## The way onward opens with 2 race wins (lore stones are optional now).
func gate_requirements(from_id: String) -> Dictionary:
	var r := SaveData.realm(from_id)
	return {"key": r.key, "wins": wins_in(from_id), "wins_needed": GATE_WINS,
		"open": wins_in(from_id) >= GATE_WINS}


func goal_done(id: String) -> bool:
	return wins_in(id) >= GATE_WINS


## Short goal line for the HUD, map and toasts, in the designer's words.
func goal_text(id := "") -> String:
	if id == "":
		id = current
	var d := WorldDefs.get_def(id)
	var nxt := WorldDefs.next_of(id)
	var w := mini(wins_in(id), GATE_WINS)
	if goal_done(id):
		if nxt == "":
			return "You finished Rainy Hills! Prismara is yours." if Horses.owns_template("prismara") else "Rainy Hills done!"
		return "%s is open! Ride to the gate or pick it on the map." % WorldDefs.get_def(nxt).name
	if nxt == "":
		return "Win 2 races in %s to meet the crystal horse! (%d/2)" % [d.name, w]
	return "Win 2 races in %s to open %s! (%d/2)" % [d.name, WorldDefs.get_def(nxt).name, w]


## Opens the next world when this one's goal is met. Returns the id it opened, or "".
func check_goal(id: String) -> String:
	if not goal_done(id):
		return ""
	var nxt := WorldDefs.next_of(id)
	if nxt == "":
		if not Horses.owns_template("prismara") and not SaveData.state.get("prismara_pending", false):
			SaveData.state.prismara_pending = true
			prismara_earned.emit()
		return ""
	if not is_unlocked(nxt):
		unlock(nxt)
		world_unlocked.emit(nxt)
		return nxt
	return ""


## Arrival point in a world: on its main street, facing the centre of town.
func spawn_point(id: String) -> Vector3:
	var plan := TownPlan.for_def(WorldDefs.get_def(id))
	if plan == null:
		return Vector3(6, 0, 26)
	return Vector3(plan.spawn.x, 0, plan.spawn.y)


func spawn_heading(id: String) -> float:
	var plan := TownPlan.for_def(WorldDefs.get_def(id))
	return plan.spawn_heading if plan else 0.0


func on_lore_read(id: String) -> void:
	var r := SaveData.realm(current)
	if r.lore.size() >= KEY_LORE and not r.key:
		r.key = true
	progress_changed.emit(current)


func realm_complete(id: String) -> bool:
	var r := SaveData.realm(id)
	var races := Races.races_for(id).size()
	return r.lore.size() >= LORE_PER_REALM and r.fragments.size() >= SHARDS_PER_REALM and wins_in(id) >= races


func completion(id: String) -> float:
	var r := SaveData.realm(id)
	var races := maxi(Races.races_for(id).size(), 1)
	var parts := float(r.lore.size()) / LORE_PER_REALM + float(r.fragments.size()) / SHARDS_PER_REALM \
		+ float(wins_in(id)) / races
	return clampf(parts / 3.0, 0.0, 1.0)


func total_shards() -> int:
	var n := 0
	for id in realm_ids():
		n += SaveData.realm(id).fragments.size()
	return n


func all_complete() -> bool:
	for id in realm_ids():
		if not realm_complete(id):
			return false
	return true


func unlock(id: String) -> void:
	SaveData.realm(id).unlocked = true
	progress_changed.emit(id)


## Travel: the game listens to realm_changed and rebuilds the world.
func travel(id: String, arrive_at := Vector3.INF) -> void:
	id = WorldDefs.canonical(id)
	if not is_unlocked(id):
		return
	current = id
	SaveData.state.realm = id
	WorldGen.configure(WorldDefs.get_def(id))
	if arrive_at == Vector3.INF:
		arrive_at = spawn_point(id)
		SaveData.state.heading = spawn_heading(id)
	SaveData.state.pos = [arrive_at.x, arrive_at.y, arrive_at.z]
	realm_changed.emit(id)
