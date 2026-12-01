extends Node
## Worlds (autoload, the WorldManager): realms, their landmarks and the rules
## that open the way between them.
##
## Landmarks (POIs) are placed deterministically from each realm's seed, so they
## never move between sessions. Progress per realm lives in SaveData.
##
## Opening the gate onward from a realm needs its Ancient Key (read 3 of the
## realm's 5 lore stones) and 2 race victories there. A realm counts as
## COMPLETE when every race has been won, every lore stone read and all three
## crystal shards found. What completing every realm does is not explained
## anywhere in the game. That is the point.

signal realm_changed(id: String)
signal progress_changed(id: String)
signal discovered(poi: Dictionary)

const LORE_PER_REALM := 5
const SHARDS_PER_REALM := 3
const KEY_LORE := 3
const GATE_WINS := 2

var current := "verdant_steppe"
var _poi_cache := {}


func _ready() -> void:
	current = SaveData.state.get("realm", "verdant_steppe")
	WorldGen.configure(WorldDefs.get_def(current))


func def() -> Dictionary:
	return WorldDefs.get_def(current)


func realm_ids() -> Array:
	return WorldDefs.all().map(func(d): return d.id)


func is_unlocked(id: String) -> bool:
	return SaveData.realm(id).unlocked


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
	used.append(Vector2.ZERO)
	list.append({"id": id + ":stable", "type": "stable", "name": "Stable", "p": Vector2(14, -6)})
	list.append({"id": id + ":wrangler", "type": "npc", "name": ["Old Maren", "Tobias Fenn", "Ishka"][idx], "p": Vector2(8, -2)})
	if id == "verdant_steppe":
		list.append({"id": "sanctum", "type": "circle", "name": "The Quiet Circle", "p": Vector2(-70, -150)})
		used.append(Vector2(-70, -150))
	var ruin_names: Array = [["Windbreak Ruins", "The Fallen Arch", "Shepherd's Altar", "Hollow Spire"],
		["Riverwatch", "The Drowned Stair", "Pinegate Keep", "Frostmoot"],
		["The Sunken Forum", "Mesa of Echoes", "The Ember Gate", "Ashen Colonnade"]][idx]
	for i in 4:
		var p: Vector2 = place.call(220.0 + i * 160.0, 420.0 + i * 220.0, 260.0)
		list.append({"id": "%s:ruin%d" % [id, i], "type": "ruin", "name": ruin_names[i], "p": p})
		list.append({"id": "%s:lore%d" % [id, i], "type": "lore", "name": "Weathered Stone", "p": p + Vector2(6, 3), "lore": i})
	# the fifth lore stone hides alone in a quiet valley
	var hv: Vector2 = place.call(600.0, 950.0, 300.0)
	list.append({"id": "%s:lore4" % id, "type": "lore", "name": "Lonely Stone", "p": hv, "lore": 4})
	# shards: two in ruins' shadows, one on the hidden valley stone
	var ruins := list.filter(func(x): return x.type == "ruin")
	list.append({"id": "%s:shard0" % id, "type": "shard", "name": "Glimmer", "p": ruins[1].p + Vector2(-9, 5)})
	list.append({"id": "%s:shard1" % id, "type": "shard", "name": "Glimmer", "p": ruins[3].p + Vector2(7, -8)})
	list.append({"id": "%s:shard2" % id, "type": "shard", "name": "Glimmer", "p": hv + Vector2(-5, -4)})
	# gates
	if idx < WorldDefs.all().size() - 1:
		var gp: Vector2 = place.call(800.0, 1000.0, 300.0)
		list.append({"id": id + ":gate_next", "type": "gate", "name": "Gate to " + WorldDefs.all()[idx + 1].name,
			"p": gp, "to": WorldDefs.all()[idx + 1].id})
	if idx > 0:
		list.append({"id": id + ":gate_back", "type": "gate", "name": "Gate to " + WorldDefs.all()[idx - 1].name,
			"p": Vector2(-40, 40), "to": WorldDefs.all()[idx - 1].id})
	# wild herds roam here
	for i in 2:
		list.append({"id": "%s:herd%d" % [id, i], "type": "herd", "name": "Wild Herd", "p": place.call(250.0, 900.0, 200.0)})
	for poi in list:
		var p2: Vector2 = poi.p
		poi["pos"] = Vector3(p2.x, WorldGen.height(p2.x, p2.y), p2.y)
	WorldGen.configure(prev)
	_poi_cache[id] = list
	return list


func poi(id: String) -> Dictionary:
	var realm_id := id.split(":")[0] if ":" in id else "verdant_steppe"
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


func gate_requirements(from_id: String) -> Dictionary:
	var r := SaveData.realm(from_id)
	return {"key": r.key, "wins": wins_in(from_id), "wins_needed": GATE_WINS,
		"open": r.key and wins_in(from_id) >= GATE_WINS}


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
	if not is_unlocked(id):
		return
	current = id
	SaveData.state.realm = id
	WorldGen.configure(WorldDefs.get_def(id))
	if arrive_at == Vector3.INF:
		arrive_at = Vector3(6, 0, 26)
	SaveData.state.pos = [arrive_at.x, arrive_at.y, arrive_at.z]
	realm_changed.emit(id)
