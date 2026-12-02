extends Node
## Headless test of the progression systems (no rendering needed):
## godot --headless --path . res://scenes/dev/logic_test.tscn

var fails := 0


func check(cond: bool, what: String) -> void:
	print(("PASS  " if cond else "FAIL  ") + what)
	if not cond:
		fails += 1


func _ready() -> void:
	SaveData.state = SaveData.new_game_state()
	SaveData.state.horses.clear()
	Horses._ready()
	check(Horses.owned().size() == 1 and Horses.active().name == "Bramble", "new game starts with Bramble")

	# race reward table
	var races := Races.races_for("bloom_heart_city")
	check(races.size() == 4, "Bloom Heart City has 4 races (%d)" % races.size())
	for r in races:
		check(r.points.size() >= 3 and r.length > 300.0, "%s course generated: %d points, %.0f m" % [r.name, r.points.size(), r.length])
	var before := Horses.owned().size()
	var res := Races.grant_rewards(races[0], 1, 6, 80.0)
	check(not res.horse.is_empty() and Horses.owned().size() == before + 1, "1st place grants a unique horse (%s)" % res.horse.get("name", "?"))
	check(res.horse.get("rarity", "") in ["rare", "legendary"], "unique horse is rare or legendary")
	res = Races.grant_rewards(races[1], 2, 6, 90.0)
	check(res.chest and Inventory.count("chest_common") == 1, "2nd place grants a horse chest")
	var c0 := Inventory.count("carrot")
	var h0 := Inventory.count("hay")
	res = Races.grant_rewards(races[2], 6, 6, 120.0)
	check(Inventory.count("carrot") == c0 + 4 and Inventory.count("hay") == h0 + 3, "last place grants carrots and hay")
	var opened := Horses.open_chest()
	check(not opened.is_empty() and opened.rarity == "common" and Inventory.count("chest_common") == 0, "chest opens into a common horse (%s)" % opened.get("name", "?"))

	# feeding, grooming, evolution
	var h := Horses.active()
	var aff: float = h.affinity
	Horses.feed(h, "carrot")
	check(h.affinity > aff, "carrot raises bond")
	h.affinity = 29.0
	Horses.add_affinity(h, 2.0)
	check(int(h.evolution) == 1, "bond 30 evolves markings")
	var lk := HorseCatalog.look_of(h)
	check(float(lk.glow) > 0.0, "evolution adds glow to the coat")
	check(Horses.groom(h).begins_with("You brush"), "grooming works")
	Inventory.add("hay", 2); Inventory.add("carrot", 2)
	var sp0: float = HorseCatalog.stats_of(h).speed
	Horses.train(h, "speed")
	check(HorseCatalog.stats_of(h).speed > sp0, "training raises a stat")

	# every catalog horse has a valid look and stats
	check(HorseCatalog.templates().size() == 12, "12 unique horses in the catalog")
	var patterns := {}
	for t in HorseCatalog.templates():
		patterns[int(t.look.get("pattern", 0))] = true
	check(patterns.size() >= 10, "at least 10 different coat patterns used (%d)" % patterns.size())

	# world goals: 2 wins open the next world, in the designer's order
	check(WorldDefs.all().map(func(d): return d.name) == ["Bloom Heart City", "Snowville", "Dry Sandy Town", "Rainy Hills"], "four worlds, named as written")
	check(not Worlds.is_unlocked("snowville"), "Snowville starts locked")
	Worlds.current = "bloom_heart_city"
	for i in 3:
		Lore.read_stone("bloom_heart_city", i)
	check(SaveData.realm("bloom_heart_city").key, "3 lore stones still form the Ancient Key")
	Races.grant_rewards(races[1], 1, 6, 70.0)
	check(Worlds.gate_requirements("bloom_heart_city").open, "2 wins open the gate (%d wins)" % Worlds.wins_in("bloom_heart_city"))
	check(Worlds.check_goal("bloom_heart_city") == "snowville" and Worlds.is_unlocked("snowville"), "winning 2 races opens Snowville")
	print("GOAL ", Worlds.goal_text("snowville"))
	check(not Horses.owns_template("prismara"), "Prismara is not given at the start")
	var earned := [false]
	Worlds.prismara_earned.connect(func(): earned[0] = true)
	for r in Races.races_for("rainy_hills").slice(0, 2):
		Races.grant_rewards(r, 1, 6, 60.0)
	Worlds.check_goal("rainy_hills")
	check(earned[0] and SaveData.state.get("prismara_pending", false), "finishing Rainy Hills earns Prismara")
	# old saves: realm ids map onto the new worlds
	var old := {"realm": "pine_highlands", "pos": [1, 2, 3], "realms": {"verdant_steppe": {"unlocked": true, "fragments": [1], "lore": [0], "pois": ["verdant_steppe:ruin0"],
		"race_best": {"verdant_steppe:race0": 1}, "race_times": {}, "key": true}}, "leaderboard": {"verdant_steppe:race0": []},
		"horses": [{"origin": "ember_canyons"}]}
	SaveData._migrate_realms(old)
	check(old.realm == "snowville" and old.realms.has("bloom_heart_city") and old.realms.bloom_heart_city.race_best.has("bloom_heart_city:race0") and old.horses[0].origin == "dry_sandy_town", "old realm ids migrate")
	# every town has houses, streets and a safe spawn
	for d in WorldDefs.all():
		var plan := TownPlan.for_def(d)
		WorldGen.configure(d)
		check(plan.lots.size() > 25, "%s town has %d houses" % [d.name, plan.lots.size()])
		check(WorldGen.rideable(plan.spawn.x, plan.spawn.y), "%s spawn is on open street" % d.name)
		for r in Races.races_for(d.id):
			var bad := 0
			var pts: PackedVector3Array = Races._expanded_points(r)
			for k in pts.size() - 1:
				var n := int(pts[k].distance_to(pts[k + 1]) / 2.0) + 1
				for m in n:
					var q := pts[k].lerp(pts[k + 1], float(m) / n)
					if WorldGen.town.cell(q.x, q.z) in [TownPlan.BUILDING, TownPlan.PROP]:
						bad += 1
			check(bad == 0, "%s: %s stays clear of houses (%d blocked samples)" % [d.name, r.name, bad])
	WorldGen.configure(WorldDefs.get_def("bloom_heart_city"))

	# full completion -> awakening -> Aurelith
	check(not SaveData.state.crystal.awakened, "circle not awake before completion")
	for realm in Worlds.realm_ids():
		Worlds.unlock(realm)
		Worlds.current = realm
		for i in 5:
			Lore.read_stone(realm, i)
		for i in 3:
			Lore.take_shard(realm, i)
		for r in Races.races_for(realm):
			Races.grant_rewards(r, 1, 6, 60.0)
		check(Worlds.realm_complete(realm), "%s complete" % realm)
	check(SaveData.state.crystal.awakened, "completing every realm awakens the circle")
	check(Worlds.total_shards() == 12, "12 shards found")
	var crystal := Lore.claim_crystal_horse()
	check(crystal.get("trait", "") == "Skyborn" and SaveData.state.crystal.owned, "Aurelith claimed and can fly")
	check(Lore.claim_crystal_horse().is_empty(), "Aurelith can only be claimed once")

	# POIs
	for realm in Worlds.realm_ids():
		var p := Worlds.pois(realm)
		check(p.filter(func(x): return x.type == "lore").size() == 5 and p.filter(func(x): return x.type == "shard").size() == 3, "%s has 5 lore stones and 3 shards" % realm)

	# save round trip
	SaveData.save_game()
	var n := Horses.owned().size()
	var col: Color = Horses.owned()[0].look.base
	SaveData.state = {}
	check(SaveData.load_game(), "save loads")
	check(Horses.owned().size() == n, "horses survive save/load (%d)" % n)
	check(Horses.owned()[0].look.base is Color and (Horses.owned()[0].look.base as Color).is_equal_approx(col), "colours survive save/load")
	SaveData.wipe()
	print("RESULT: %s (%d failures)" % ["OK" if fails == 0 else "FAILED", fails])
	get_tree().quit(fails)
