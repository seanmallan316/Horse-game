class_name HorseCatalog
## Every unique horse in the game, plus a generator for common horses.
##
## A horse instance (what the player owns, what gets saved) is a plain Dictionary:
##   uid, template, name, rarity, origin (realm id), trait, look {...},
##   stats {speed, accel, stamina, jump, handling}, trained {...}, affinity 0..100,
##   evolution 0..3, wins, races, distance_km
## look keys are coat shader parameters (see shaders/coat.gdshader).

const RARITY_COLORS := {
	"common": Color(0.78, 0.78, 0.74),
	"rare": Color(0.35, 0.7, 1.0),
	"legendary": Color(1.0, 0.72, 0.25),
	"mythic": Color(0.75, 0.55, 1.0),
}

const TRAITS := {
	"Steady": "Keeps calm: handling +10% at every gait.",
	"Sure-Footed": "Barely slows on steep slopes and rocky ground.",
	"Sprinter": "Explosive acceleration, burns stamina 15% faster.",
	"Endurance": "Stamina drains 25% slower at the gallop.",
	"Leaper": "Jumps 30% higher.",
	"Cold-Blooded": "Unbothered by rain, mist and rivers.",
	"Fire-Hearted": "Gains speed as stamina runs low.",
	"Pathfinder": "Spots hidden things: lore glows from further away.",
	"Skyborn": "Flies. Nothing else is like it.",
	"Crystalstep": "Flies on crystal wings, and whatever its hooves touch turns to crystal.",
}


static func templates() -> Array[Dictionary]:
	return [
		# --- Verdant Steppe -------------------------------------------------------
		{"template": "bramble", "name": "Bramble", "rarity": "common", "origin": "verdant_steppe", "trait": "Steady",
			"look": {"base": Color(0.42, 0.16, 0.065), "points": Color(0.03, 0.022, 0.018), "mane": Color(0.02, 0.015, 0.012),
				"pattern": 0, "socks": Vector4(0, 0, 0.32, 0), "blaze": 0.6, "gloss": 0.7},
			"stats": {"speed": 13.0, "accel": 4.0, "stamina": 100.0, "jump": 1.2, "handling": 1.0}},
		{"template": "dusty", "name": "Dusty", "rarity": "common", "origin": "verdant_steppe", "trait": "Endurance",
			"look": {"base": Color(0.85, 0.62, 0.34), "points": Color(0.06, 0.045, 0.03), "mane": Color(0.05, 0.035, 0.025),
				"pattern": 5, "pattern_scale": 1.0, "gloss": 0.4},
			"stats": {"speed": 12.6, "accel": 3.6, "stamina": 125.0, "jump": 1.1, "handling": 0.95}},
		{"template": "juniper", "name": "Juniper", "rarity": "common", "origin": "verdant_steppe", "trait": "Leaper",
			"look": {"base": Color(0.74, 0.29, 0.09), "points": Color(0.40, 0.16, 0.05), "mane": Color(0.62, 0.48, 0.30),
				"pattern": 0, "socks": Vector4(0.25, 0.25, 0, 0), "blaze": 1.0, "gloss": 0.65},
			"stats": {"speed": 13.2, "accel": 4.2, "stamina": 95.0, "jump": 1.55, "handling": 1.05}},
		{"template": "windsong", "name": "Windsong", "rarity": "rare", "origin": "verdant_steppe", "trait": "Sure-Footed",
			"look": {"base": Color(0.65, 0.67, 0.70), "points": Color(0.10, 0.10, 0.11), "mane": Color(0.75, 0.75, 0.74),
				"pattern": 3, "pattern_color": Color(0.85, 0.86, 0.88), "pattern_scale": 1.0, "gloss": 0.6},
			"stats": {"speed": 14.4, "accel": 4.6, "stamina": 115.0, "jump": 1.35, "handling": 1.1}},
		{"template": "patchwork", "name": "Patchwork", "rarity": "rare", "origin": "verdant_steppe", "trait": "Sprinter",
			"look": {"base": Color(0.51, 0.22, 0.08), "points": Color(0.03, 0.022, 0.018), "mane": Color(0.02, 0.015, 0.012),
				"pattern": 2, "pattern_color": Color(0.92, 0.9, 0.86), "gloss": 0.6},
			"stats": {"speed": 14.8, "accel": 5.6, "stamina": 95.0, "jump": 1.25, "handling": 1.0}},
		# --- Pine Highlands ---------------------------------------------------------
		{"template": "moss", "name": "Moss", "rarity": "common", "origin": "pine_highlands", "trait": "Cold-Blooded",
			"look": {"base": Color(0.46, 0.20, 0.09), "points": Color(0.03, 0.022, 0.018), "mane": Color(0.03, 0.02, 0.015),
				"pattern": 1, "pattern_color": Color(0.88, 0.86, 0.82), "pattern_scale": 1.0, "gloss": 0.5},
			"stats": {"speed": 13.4, "accel": 4.1, "stamina": 120.0, "jump": 1.3, "handling": 1.0}},
		{"template": "pepper", "name": "Pepper", "rarity": "common", "origin": "pine_highlands", "trait": "Sure-Footed",
			"look": {"base": Color(0.16, 0.16, 0.17), "points": Color(0.02, 0.02, 0.022), "mane": Color(0.015, 0.015, 0.017),
				"pattern": 4, "pattern_color": Color(0.7, 0.72, 0.75), "gloss": 0.55},
			"stats": {"speed": 13.3, "accel": 4.3, "stamina": 110.0, "jump": 1.2, "handling": 1.1}},
		{"template": "rimeheart", "name": "Rimeheart", "rarity": "rare", "origin": "pine_highlands", "trait": "Cold-Blooded",
			"look": {"base": Color(0.95, 0.95, 0.95), "points": Color(0.30, 0.38, 0.48), "mane": Color(0.85, 0.92, 1.0),
				"pattern": 9, "pattern_color": Color(0.9, 0.96, 1.0), "glow_color": Color(0.45, 0.75, 1.0), "glow": 0.25, "mane_glow": 0.4, "gloss": 0.75},
			"stats": {"speed": 15.0, "accel": 4.8, "stamina": 125.0, "jump": 1.4, "handling": 1.05}},
		{"template": "thunder", "name": "Thunder", "rarity": "rare", "origin": "pine_highlands", "trait": "Sprinter",
			"look": {"base": Color(0.11, 0.11, 0.12), "points": Color(0.02, 0.02, 0.025), "mane": Color(0.5, 0.52, 0.58),
				"pattern": 11, "pattern_color": Color(0.55, 0.58, 0.65), "glow_color": Color(0.55, 0.7, 1.0), "glow": 0.15, "pattern_scale": 1.0, "gloss": 0.8},
			"stats": {"speed": 15.6, "accel": 6.0, "stamina": 100.0, "jump": 1.3, "handling": 1.0}},
		# --- Ember Canyons ------------------------------------------------------------
		{"template": "painted_sky", "name": "Painted Sky", "rarity": "common", "origin": "ember_canyons", "trait": "Pathfinder",
			"look": {"base": Color(0.95, 0.70, 0.31), "points": Color(0.55, 0.40, 0.18), "mane": Color(0.85, 0.80, 0.68),
				"pattern": 6, "pattern_color": Color(0.75, 0.1, 0.05), "glow_color": Color(1.0, 0.3, 0.1), "glow": 0.0, "pattern_scale": 1.0, "blaze": 0.8, "gloss": 0.55},
			"stats": {"speed": 13.6, "accel": 4.4, "stamina": 115.0, "jump": 1.45, "handling": 1.1}},
		{"template": "cinder", "name": "Cinder", "rarity": "rare", "origin": "ember_canyons", "trait": "Fire-Hearted",
			"look": {"base": Color(0.05, 0.04, 0.03), "points": Color(0.02, 0.015, 0.012), "mane": Color(0.35, 0.08, 0.02),
				"pattern": 8, "pattern_color": Color(0.9, 0.35, 0.05), "glow_color": Color(1.0, 0.45, 0.08), "glow": 0.35, "mane_glow": 0.8, "gloss": 0.7},
			"stats": {"speed": 15.8, "accel": 5.2, "stamina": 110.0, "jump": 1.5, "handling": 1.05}},
		{"template": "nightveil", "name": "Nightveil", "rarity": "legendary", "origin": "ember_canyons", "trait": "Endurance",
			"look": {"base": Color(0.03, 0.04, 0.09), "points": Color(0.01, 0.012, 0.03), "mane": Color(0.06, 0.08, 0.2),
				"pattern": 10, "pattern_color": Color(0.9, 0.92, 1.0), "glow_color": Color(0.7, 0.8, 1.0), "glow": 0.4, "mane_glow": 0.5, "gloss": 0.85},
			"stats": {"speed": 16.4, "accel": 5.4, "stamina": 140.0, "jump": 1.6, "handling": 1.15}},
	]


## The legendary flying steed. Never listed anywhere the player can see early on.
static func crystal_horse() -> Dictionary:
	return {"template": "aurelith", "name": "Aurelith", "rarity": "mythic", "origin": "", "trait": "Skyborn",
		"look": {"crystal": true, "base": Color(0.95, 0.95, 0.95)},
		"stats": {"speed": 19.0, "accel": 7.0, "stamina": 200.0, "jump": 2.2, "handling": 1.25}}


## Prismara, the Crystal Featherwing.
static func featherwing_horse() -> Dictionary:
	return {"template": "prismara", "name": "Prismara", "rarity": "mythic", "origin": "", "trait": "Crystalstep",
		"coat": "crystal featherwing",
		"look": {"featherwing": true, "pattern": 12, "pattern_amount": 1.0, "pattern_scale": 1.0,
			"base": Color(0.5, 0.46, 0.58), "points": Color(0.4, 0.36, 0.5), "mane": Color(0.4, 0.18, 0.82),
			"pattern_color": Color(0.35, 0.92, 0.88), "glow_color": Color(0.5, 0.72, 1.0), "glow": 0.35, "gloss": 0.7,
			"socks": Vector4.ZERO, "blaze": 0.0},
		"stats": {"speed": 18.5, "accel": 6.8, "stamina": 190.0, "jump": 2.2, "handling": 1.2}}


static func template(id: String) -> Dictionary:
	if id == "aurelith":
		return crystal_horse()
	if id == "prismara":
		return featherwing_horse()
	for t in templates():
		if t.template == id:
			return t
	return templates()[0]


## Builds an owned-horse instance from a template.
static func instance_of(t: Dictionary, uid: String) -> Dictionary:
	var h := t.duplicate(true)
	h["uid"] = uid
	h["look"]["seed"] = float(hash(uid) % 1000)
	h["trained"] = {"speed": 0.0, "accel": 0.0, "stamina": 0.0, "jump": 0.0, "handling": 0.0}
	h["affinity"] = 10.0
	h["evolution"] = 0
	h["wins"] = 0
	h["races"] = 0
	h["distance_km"] = 0.0
	return h


const COMMON_NAMES := ["Hazel", "Copper", "Sage", "Clover", "Rusty", "Willow", "Maple", "Flint", "Ash", "Birch",
	"Tumbleweed", "Sorrel", "Marigold", "Pebble", "Bluebell", "Cobalt", "Fennel", "Rook", "Saffron", "Thistle",
	"Ember", "Drift", "Quill", "Briar", "Nutmeg", "Shale", "Harlow", "Wren", "Dune", "Cedar"]

const COMMON_COATS := [
	["bay", Color(0.42, 0.16, 0.065), Color(0.03, 0.022, 0.018), Color(0.02, 0.015, 0.012)],
	["dark bay", Color(0.26, 0.11, 0.05), Color(0.02, 0.016, 0.013), Color(0.015, 0.012, 0.01)],
	["chestnut", Color(0.71, 0.28, 0.09), Color(0.40, 0.16, 0.05), Color(0.38, 0.15, 0.05)],
	["black", Color(0.04, 0.03, 0.03), Color(0.015, 0.013, 0.013), Color(0.012, 0.01, 0.01)],
	["grey", Color(0.74, 0.74, 0.76), Color(0.2, 0.2, 0.21), Color(0.7, 0.7, 0.7)],
	["palomino", Color(0.95, 0.74, 0.34), Color(0.6, 0.44, 0.2), Color(0.9, 0.85, 0.72)],
	["buckskin", Color(0.93, 0.67, 0.31), Color(0.03, 0.022, 0.018), Color(0.02, 0.015, 0.012)],
	["roan", Color(0.46, 0.22, 0.12), Color(0.05, 0.03, 0.02), Color(0.05, 0.03, 0.02)],
]


## A brand new common horse: random coat, markings and modest stats.
static func generate_common(rng: RandomNumberGenerator, origin: String, uid: String, quality := 0.0) -> Dictionary:
	var coat: Array = COMMON_COATS[rng.randi_range(0, COMMON_COATS.size() - 1)]
	var pattern := 0
	var roll := rng.randf()
	if coat[0] == "roan":
		pattern = 4
	elif roll < 0.15:
		pattern = 2
	elif roll < 0.25:
		pattern = 1
	elif roll < 0.33 and coat[0] == "grey":
		pattern = 3
	elif roll < 0.4:
		pattern = 5
	var socks := Vector4.ZERO
	for i in 4:
		if rng.randf() < 0.3:
			socks[i] = rng.randf_range(0.12, 0.4)
	var t := {
		"template": "common", "name": COMMON_NAMES[rng.randi_range(0, COMMON_NAMES.size() - 1)], "rarity": "common",
		"origin": origin, "trait": ["Steady", "Endurance", "Leaper", "Sure-Footed", "Sprinter"][rng.randi_range(0, 4)],
		"coat": coat[0],
		"look": {"base": (coat[1] as Color) * rng.randf_range(0.9, 1.1), "points": coat[2], "mane": coat[3],
			"pattern": pattern, "pattern_color": Color(0.9, 0.88, 0.84), "socks": socks,
			"blaze": rng.randf_range(0.5, 1.2) if rng.randf() < 0.35 else 0.0, "gloss": rng.randf_range(0.4, 0.75)},
		"stats": {"speed": rng.randf_range(12.2, 13.4) + quality, "accel": rng.randf_range(3.5, 4.5) + quality * 0.4,
			"stamina": rng.randf_range(85.0, 115.0) + quality * 8.0, "jump": rng.randf_range(1.0, 1.4),
			"handling": rng.randf_range(0.9, 1.05)},
	}
	return instance_of(t, uid)


## Shader parameters for a horse, including bond evolution: at higher bond levels
## markings deepen and faint crystal light starts to show in the coat and mane.
## (A quiet hint that crystal runs in the blood of every horse here.)
static func look_of(h: Dictionary) -> Dictionary:
	var lk: Dictionary = h.get("look", {}).duplicate()
	var evo: int = h.get("evolution", 0)
	if lk.get("crystal", false):
		return lk
	lk["glow"] = float(lk.get("glow", 0.0)) + evo * 0.08
	if evo >= 2 and not lk.has("glow_color"):
		lk["glow_color"] = Color(0.5, 0.8, 1.0)
	if evo >= 3:
		lk["mane_glow"] = maxf(float(lk.get("mane_glow", 0.0)), 0.35)
		lk["pattern_amount"] = 1.0
		lk["gloss"] = minf(float(lk.get("gloss", 0.5)) + 0.15, 1.0)
	return lk


## Effective stats after training, bond and active feed buffs.
static func stats_of(h: Dictionary, buffs: Dictionary = {}) -> Dictionary:
	var s: Dictionary = h.stats.duplicate()
	var tr: Dictionary = h.get("trained", {})
	for k in s.keys():
		s[k] = float(s[k]) + float(tr.get(k, 0.0))
	var bond := float(h.get("affinity", 0.0)) / 100.0
	s.speed *= 1.0 + bond * 0.04
	s.handling *= 1.0 + bond * 0.08
	if buffs.has("stamina"):
		s.stamina += buffs.stamina
	if buffs.has("regen"):
		s["regen_mult"] = buffs.regen
	return s
