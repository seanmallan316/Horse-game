extends Node
## Horses (autoload, the HorseManager): the player's stable.
##
## Owns the list of horses, which one is saddled, and the bonding loop:
## feeding, grooming, training and riding raise affinity; affinity crosses
## thresholds that evolve the horse's markings (see HorseCatalog.look_of).

signal stable_changed
signal active_changed(h: Dictionary)
signal evolved(h: Dictionary, level: int)
signal horse_gained(h: Dictionary, source: String)

const EVOLUTION_AT := [30.0, 60.0, 90.0]
const GROOM_COOLDOWN := 120.0
const TRAIN_CAP := 1.5

var _groom_t := {}


func _ready() -> void:
	if owned().is_empty():
		var start := HorseCatalog.instance_of(HorseCatalog.template("bramble"), SaveData.new_uid())
		owned().append(start)
		SaveData.state.active_uid = start.uid


func owned() -> Array:
	return SaveData.state.horses


func get_horse(uid: String) -> Dictionary:
	for h in owned():
		if h.uid == uid:
			return h
	return {}


func active() -> Dictionary:
	var h := get_horse(SaveData.state.active_uid)
	if h.is_empty() and not owned().is_empty():
		h = owned()[0]
		SaveData.state.active_uid = h.uid
	return h


func set_active(uid: String) -> void:
	if get_horse(uid).is_empty():
		return
	SaveData.state.active_uid = uid
	active_changed.emit(active())


func owns_template(t: String) -> bool:
	for h in owned():
		if h.template == t:
			return true
	return false


func add_horse(h: Dictionary, source: String) -> void:
	owned().append(h)
	stable_changed.emit()
	horse_gained.emit(h, source)


## 1st place reward: a unique horse from this realm that the player doesn't own.
## Rare first, legendary once the rares are collected. Falls back to a pattern charm.
func grant_unique(realm_id: String) -> Dictionary:
	var pool := []
	for rarity in ["rare", "legendary"]:
		for t in HorseCatalog.templates():
			if t.origin == realm_id and t.rarity == rarity and not owns_template(t.template):
				pool.append(t)
		if not pool.is_empty():
			break
	if pool.is_empty():
		for t in HorseCatalog.templates():
			if t.rarity != "common" and not owns_template(t.template):
				pool.append(t)
				break
	if pool.is_empty():
		Inventory.add("evolution_token")
		return {}
	var h := HorseCatalog.instance_of(pool[0], SaveData.new_uid())
	add_horse(h, "race")
	return h


## Opening a chest: a common horse (named template if unowned, else generated).
func open_chest() -> Dictionary:
	if not Inventory.take("chest_common"):
		return {}
	var rng := RandomNumberGenerator.new()
	rng.randomize()
	var realm_id: String = SaveData.state.realm
	var named := []
	for t in HorseCatalog.templates():
		if t.rarity == "common" and t.origin == realm_id and not owns_template(t.template):
			named.append(t)
	var h: Dictionary
	if not named.is_empty() and rng.randf() < 0.6:
		h = HorseCatalog.instance_of(named[rng.randi_range(0, named.size() - 1)], SaveData.new_uid())
	else:
		var q := float(WorldDefs.index_of(realm_id)) * 0.5
		h = HorseCatalog.generate_common(rng, realm_id, SaveData.new_uid(), q)
	add_horse(h, "chest")
	return h


func add_affinity(h: Dictionary, amount: float) -> void:
	var before: float = h.affinity
	h.affinity = clampf(before + amount, 0.0, 100.0)
	for i in EVOLUTION_AT.size():
		if before < EVOLUTION_AT[i] and h.affinity >= EVOLUTION_AT[i] and int(h.evolution) <= i:
			h.evolution = i + 1
			evolved.emit(h, h.evolution)
	stable_changed.emit()


## Feed a carrot or hay. Returns a message for the UI. Buffs apply to the ridden horse.
func feed(h: Dictionary, item: String, body: Horse = null) -> String:
	if not Inventory.take(item):
		return "No %s left." % Inventory.ITEMS[item].name.to_lower()
	if item == "carrot":
		add_affinity(h, 6.0)
		if body:
			body.add_buff("stamina", 20.0, 90.0)
		return "%s crunches the carrot happily." % h.name
	add_affinity(h, 4.0)
	if body:
		body.add_buff("regen", 1.5, 180.0)
	return "%s munches the hay contentedly." % h.name


func groom(h: Dictionary) -> String:
	var now := Time.get_ticks_msec() / 1000.0
	var last: float = _groom_t.get(h.uid, -1000.0)
	if now - last < GROOM_COOLDOWN:
		return "%s is already gleaming. Try again in %d s." % [h.name, int(GROOM_COOLDOWN - (now - last))]
	_groom_t[h.uid] = now
	add_affinity(h, 5.0)
	return "You brush %s until the coat shines." % h.name


## Training costs 1 hay + 1 carrot and raises one stat a little (capped).
func train(h: Dictionary, stat: String) -> String:
	var tr: Dictionary = h.trained
	var steps := {"speed": 0.15, "accel": 0.12, "stamina": 4.0, "jump": 0.05, "handling": 0.03}
	var cap: float = TRAIN_CAP * steps[stat] / 0.15
	if float(tr.get(stat, 0.0)) >= cap:
		return "%s has mastered this drill." % h.name
	if Inventory.count("hay") < 1 or Inventory.count("carrot") < 1:
		return "Training needs 1 hay and 1 carrot."
	Inventory.take("hay")
	Inventory.take("carrot")
	tr[stat] = float(tr.get(stat, 0.0)) + steps[stat]
	add_affinity(h, 2.0)
	return "%s trained %s." % [h.name, stat]


func use_charm(h: Dictionary) -> String:
	if int(h.evolution) >= 3:
		return "%s's markings are already fully awakened." % h.name
	if not Inventory.take("evolution_token"):
		return "No pattern charms."
	h.evolution = int(h.evolution) + 1
	evolved.emit(h, h.evolution)
	stable_changed.emit()
	return "%s's markings deepen." % h.name


## Called by the game every few seconds while riding.
func on_ridden(h: Dictionary, metres: float) -> void:
	h.distance_km = float(h.distance_km) + metres / 1000.0
	add_affinity(h, metres / 1000.0 * 1.5)
