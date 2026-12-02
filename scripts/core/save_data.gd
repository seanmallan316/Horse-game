extends Node
## SaveData (autoload): the single source of persistent truth.
##
## Everything that must survive a restart lives in `state` and is written as JSON
## to user://equinox_save.json. Other managers read and write through here, so
## adding a new persistent feature means adding a key to new_game_state().

signal saved
signal loaded

const PATH := "user://equinox_save.json"
const VERSION := 1

var state: Dictionary = {}
var no_save := false            # capture/test runs must not touch the player's save
var _autosave_t := 0.0


func _ready() -> void:
	if not load_game():
		state = new_game_state()


func new_game_state() -> Dictionary:
	var realms := {}
	for d in WorldDefs.all():
		realms[d.id] = {"unlocked": d.id == "bloom_heart_city", "fragments": [], "lore": [], "pois": [],
			"race_best": {}, "race_times": {}, "key": false}
	return {
		"version": VERSION,
		"currency": 50,
		"inventory": {"carrot": 3, "hay": 2, "chest_common": 0, "evolution_token": 0},
		"horses": [],
		"active_uid": "",
		"next_uid": 1,
		"realm": "bloom_heart_city",
		"pos": [0.0, 0.0, 58.0],
		"heading": 0.0,
		"realms": realms,
		"crystal": {"awakened": false, "owned": false, "whispers": 0},
		"cosmetics": [],
		"leaderboard": {},
		"stats": {"races": 0, "wins": 0, "distance_km": 0.0, "play_time": 0.0},
		"settings": {"quality": -1, "music": 0.8, "sfx": 1.0, "sensitivity": 1.0},
		"intro_seen": false,
	}


func has_save() -> bool:
	return FileAccess.file_exists(PATH)


func save_game() -> void:
	if no_save:
		return
	var f := FileAccess.open(PATH, FileAccess.WRITE)
	if f == null:
		push_warning("Could not save: %s" % FileAccess.get_open_error())
		return
	f.store_string(JSON.stringify(_encode(state), "\t"))
	f.close()
	saved.emit()


func load_game() -> bool:
	if not FileAccess.file_exists(PATH):
		return false
	var f := FileAccess.open(PATH, FileAccess.READ)
	var parsed = JSON.parse_string(f.get_as_text())
	f.close()
	if typeof(parsed) != TYPE_DICTIONARY:
		return false
	var fresh := new_game_state()
	state = _decode(parsed)
	_migrate_realms(state)
	# fill keys added in newer versions
	for k in fresh.keys():
		if not state.has(k):
			state[k] = fresh[k]
	for r in fresh.realms.keys():
		if not state.realms.has(r):
			state.realms[r] = fresh.realms[r]
	loaded.emit()
	return true


## Saves from before the four towns used realm ids that no longer exist:
## carry their progress over to the worlds that replaced them.
static func _migrate_realms(st: Dictionary) -> void:
	var swap := func(v: String) -> String:
		for old in WorldDefs.LEGACY.keys():
			if v == old:
				return WorldDefs.LEGACY[old]
			if v.begins_with(old + ":"):
				return WorldDefs.LEGACY[old] + v.substr(old.length())
		return v
	if st.has("realm"):
		var was := String(st.realm)
		st.realm = WorldDefs.canonical(was)
		if was != st.realm:
			# the old spot is probably inside a house now: start on the main street
			st.pos = [0.0, 0.0, 58.0]
			st.heading = 0.0
	var realms: Dictionary = st.get("realms", {})
	for old in WorldDefs.LEGACY.keys():
		if not realms.has(old):
			continue
		var r: Dictionary = realms[old]
		realms.erase(old)
		var nid: String = WorldDefs.LEGACY[old]
		var rb := {}
		for k in r.get("race_best", {}).keys():
			rb[swap.call(k)] = r.race_best[k]
		r.race_best = rb
		var rt := {}
		for k in r.get("race_times", {}).keys():
			rt[swap.call(k)] = r.race_times[k]
		r.race_times = rt
		r.pois = r.get("pois", []).map(func(x): return swap.call(String(x)))
		realms[nid] = r
	if st.has("leaderboard"):
		var lb := {}
		for k in st.leaderboard.keys():
			lb[swap.call(k)] = st.leaderboard[k]
		st.leaderboard = lb
	for h in st.get("horses", []):
		if h is Dictionary and h.has("origin"):
			h.origin = WorldDefs.canonical(String(h.origin))


func wipe() -> void:
	state = new_game_state()
	if FileAccess.file_exists(PATH):
		DirAccess.remove_absolute(ProjectSettings.globalize_path(PATH))


func new_uid() -> String:
	var n: int = state.next_uid
	state.next_uid = n + 1
	return "h%04d" % n


func realm(id: String) -> Dictionary:
	id = WorldDefs.canonical(id)
	if not state.realms.has(id):
		state.realms[id] = {"unlocked": false, "fragments": [], "lore": [], "pois": [],
			"race_best": {}, "race_times": {}, "key": false}
	return state.realms[id]


func _process(delta: float) -> void:
	if state.is_empty():
		return
	state.stats.play_time += delta
	_autosave_t += delta
	if _autosave_t > 60.0:
		_autosave_t = 0.0
		save_game()


# JSON has no Color/Vector types: tag them so they round-trip.
func _encode(v):
	match typeof(v):
		TYPE_DICTIONARY:
			var d := {}
			for k in v.keys():
				d[k] = _encode(v[k])
			return d
		TYPE_ARRAY:
			return v.map(func(x): return _encode(x))
		TYPE_COLOR:
			return {"__c": [v.r, v.g, v.b, v.a]}
		TYPE_VECTOR4:
			return {"__v4": [v.x, v.y, v.z, v.w]}
		TYPE_VECTOR3:
			return {"__v3": [v.x, v.y, v.z]}
	return v


func _decode(v):
	match typeof(v):
		TYPE_DICTIONARY:
			if v.has("__c"):
				return Color(v.__c[0], v.__c[1], v.__c[2], v.__c[3])
			if v.has("__v4"):
				return Vector4(v.__v4[0], v.__v4[1], v.__v4[2], v.__v4[3])
			if v.has("__v3"):
				return Vector3(v.__v3[0], v.__v3[1], v.__v3[2])
			var d := {}
			for k in v.keys():
				d[k] = _decode(v[k])
			return d
		TYPE_ARRAY:
			return v.map(func(x): return _decode(x))
	return v
