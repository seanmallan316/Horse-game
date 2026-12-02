class_name WorldDefs
## Static description of every world, in the order the player unlocks them.
## Terrain, palette, weather, scatter, races, lore and the town at the centre of
## each world all read from here.
##
## Each world is 4 km x 4 km of rideable land ringed by mountains, with a real
## town in the middle (see TownPlan for how the "town" block is used).
##
## The names are the game designer's own: Bloom Heart City, Snowville,
## Dry Sandy Town and Rainy Hills. Finish all four to meet Prismara.

## Old realm ids from earlier saves, mapped onto the worlds that replaced them.
const LEGACY := {
	"verdant_steppe": "bloom_heart_city",
	"pine_highlands": "snowville",
	"ember_canyons": "dry_sandy_town",
}


static func canonical(id: String) -> String:
	return LEGACY.get(id, id)


static var _all: Array[Dictionary] = []


static func all() -> Array[Dictionary]:
	if not _all.is_empty():
		return _all
	_all = [
		{
			"id": "bloom_heart_city",
			"ground": ["forrest_ground_01", "aerial_grass_rock", "rocky_terrain_02"],
			"name": "Bloom Heart City",
			"subtitle": "Where every street is full of flowers",
			"goal_short": "Win 2 races",
			"seed": 20261130,
			# terrain: soft green hills for galloping
			"hill_amp": 20.0, "hill_freq": 1.0 / 560.0, "swell_amp": 4.0, "detail_amp": 0.7,
			"terrace": 0.0, "river_depth": 0.0, "water": false, "mount_amp": 400.0,
			# palette (linear albedo): bright spring greens
			"c_lush": Color(0.085, 0.185, 0.030), "c_meadow": Color(0.165, 0.250, 0.055),
			"c_straw": Color(0.360, 0.320, 0.120), "c_soil": Color(0.090, 0.070, 0.040),
			"c_rock": Color(0.150, 0.145, 0.135), "c_alpine": Color(0.105, 0.135, 0.065),
			"dry_bias": -0.12,
			"zenith": Color(0.20, 0.44, 0.82), "horizon": Color(0.74, 0.83, 0.92),
			"fog_density": 0.00045, "cloud_cover": 0.38,
			"weather": ["clear", "clear", "breezy", "clear", "cloudy"],
			"grass_density": 1.0, "grass_height": 1.0, "shrubs": 7, "rocks": 1.0, "trees": 0.45, "pines": 0.0,
			"surface": "grass", "snowline": 260.0,
			"town": {"style": "bloom", "core": 156.0, "blend": 120.0, "y": 0.0,
				"plaza": 28.0, "avenues": [0.0, 90.0, 180.0, 270.0], "avenue_w": 11.0, "avenue_len": 205.0,
				"setback": 4.0, "ring": 84.0, "ring_w": 11.0, "edge": 156.0,
				"lanes": [[45.0, 84.0, 160.0, 8.0], [135.0, 84.0, 160.0, 8.0], [225.0, 84.0, 160.0, 8.0], [315.0, 84.0, 160.0, 8.0],
					[45.0, 31.0, 84.0, 7.0], [135.0, 31.0, 84.0, 7.0], [225.0, 31.0, 84.0, 7.0], [315.0, 31.0, 84.0, 7.0]],
				"lot_w": [7.5, 11.0], "lot_d": [8.0, 11.0], "gap": [0.2, 1.2], "floors": [2, 3],
				"stable": Vector2(58, 118), "centre": "heart_fountain"},
		},
		{
			"id": "snowville",
			"ground": ["leaves_forest_ground", "aerial_grass_rock", "mossy_rock"],
			"name": "Snowville",
			"subtitle": "Snowy roofs and warm windows",
			"goal_short": "Win 2 races",
			"seed": 77310,
			"hill_amp": 44.0, "hill_freq": 1.0 / 600.0, "swell_amp": 7.0, "detail_amp": 1.0,
			"terrace": 0.0, "river_depth": 0.0, "water": false, "mount_amp": 540.0,
			"c_lush": Color(0.045, 0.100, 0.030), "c_meadow": Color(0.075, 0.130, 0.045),
			"c_straw": Color(0.200, 0.190, 0.100), "c_soil": Color(0.070, 0.055, 0.035),
			"c_rock": Color(0.160, 0.160, 0.170), "c_alpine": Color(0.080, 0.100, 0.060),
			"dry_bias": -0.2,
			"zenith": Color(0.22, 0.38, 0.68), "horizon": Color(0.78, 0.82, 0.88),
			"fog_density": 0.0008, "cloud_cover": 0.55,
			"weather": ["snow", "clear", "snow", "cloudy", "snow", "clear"],
			"grass_density": 0.05, "grass_height": 0.5, "shrubs": 2, "rocks": 1.4, "trees": 0.0, "pines": 8.0,
			"surface": "snow", "snowline": -400.0, "cold": 0.6,
			"town": {"style": "snow", "core": 125.0, "blend": 110.0, "y": 0.0,
				"plaza": 32.0, "avenues": [60.0, 180.0, 300.0], "avenue_w": 10.0, "avenue_len": 175.0,
				"setback": 3.0, "pave": 1.2, "ring": 72.0, "ring_w": 10.0, "edge": 128.0,
				"lot_w": [7.0, 10.0], "lot_d": [7.0, 9.5], "gap": [1.5, 4.0], "floors": [1, 2],
				"stable": Vector2(91, 52), "centre": "frozen_pond",
				"pond": {"c": Vector2.ZERO, "r": 17.0, "ice": true}},
		},
		{
			"id": "dry_sandy_town",
			"ground": ["red_laterite_soil_stones", "aerial_sand", "sandstone_cracks"],
			"name": "Dry Sandy Town",
			"subtitle": "Market stalls, palm trees and hot sand",
			"goal_short": "Win 2 races",
			"seed": 9187,
			"hill_amp": 70.0, "hill_freq": 1.0 / 700.0, "swell_amp": 4.0, "detail_amp": 0.6,
			"terrace": 5.0, "river_depth": 0.0, "water": false, "mount_amp": 360.0,
			"dune_amp": 5.0,
			"c_lush": Color(0.230, 0.165, 0.070), "c_meadow": Color(0.330, 0.225, 0.100),
			"c_straw": Color(0.480, 0.330, 0.160), "c_soil": Color(0.320, 0.150, 0.070),
			"c_rock": Color(0.380, 0.160, 0.080), "c_alpine": Color(0.330, 0.180, 0.090),
			"dry_bias": 0.5,
			"zenith": Color(0.22, 0.44, 0.78), "horizon": Color(0.88, 0.80, 0.68),
			"fog_density": 0.0005, "cloud_cover": 0.18,
			"weather": ["clear", "hot", "clear", "dust", "hot"],
			"grass_density": 0.25, "grass_height": 0.6, "shrubs": 3, "rocks": 2.4, "trees": 0.0, "pines": 0.0,
			"cacti": 1.2, "surface": "sand", "cold": -0.6,
			"town": {"style": "desert", "core": 138.0, "blend": 120.0, "y": 0.0,
				"plaza": 32.0, "avenues": [0.0, 90.0, 180.0, 270.0], "avenue_w": 10.0, "avenue_len": 190.0,
				"setback": 2.5, "ring": 76.0, "ring_w": 10.0, "edge": 138.0,
				"lanes": [[45.0, 76.0, 142.0, 7.0], [135.0, 76.0, 142.0, 7.0], [225.0, 76.0, 142.0, 7.0], [300.0, 76.0, 142.0, 7.0]],
				"lot_w": [7.0, 11.0], "lot_d": [7.0, 10.0], "gap": [0.3, 2.5], "floors": [1, 2],
				"stable": Vector2(-46, -110), "centre": "oasis",
				"pond": {"c": Vector2.ZERO, "r": 14.0, "ice": false}},
		},
		{
			"id": "rainy_hills",
			"ground": ["forrest_ground_01", "aerial_grass_rock", "mossy_rock"],
			"name": "Rainy Hills",
			"subtitle": "Rolling hills, puddles and rainbows",
			"goal_short": "Win 2 races",
			"seed": 55021,
			"hill_amp": 40.0, "hill_freq": 1.0 / 430.0, "swell_amp": 8.0, "detail_amp": 1.0,
			"terrace": 0.0, "river_depth": 5.0, "water": true, "mount_amp": 420.0,
			"c_lush": Color(0.050, 0.140, 0.030), "c_meadow": Color(0.100, 0.190, 0.045),
			"c_straw": Color(0.260, 0.240, 0.100), "c_soil": Color(0.080, 0.062, 0.040),
			"c_rock": Color(0.150, 0.150, 0.150), "c_alpine": Color(0.090, 0.130, 0.060),
			"dry_bias": -0.3,
			"zenith": Color(0.24, 0.38, 0.62), "horizon": Color(0.70, 0.76, 0.82),
			"fog_density": 0.0009, "cloud_cover": 0.62,
			"weather": ["rain", "cloudy", "rain", "mist", "clear", "rain"],
			"grass_density": 1.0, "grass_height": 1.1, "shrubs": 6, "rocks": 1.6, "trees": 0.55, "pines": 0.0,
			"surface": "grass", "snowline": 400.0,
			"town": {"style": "rainy", "core": 112.0, "blend": 120.0, "y": 0.0,
				"plaza": 24.0, "avenues": [90.0, 200.0, 320.0], "avenue_w": 9.0, "avenue_len": 170.0,
				"setback": 3.0, "pave": 0.8, "ring": 0.0, "ring_w": 0.0, "edge": 112.0,
				"lot_w": [7.0, 9.5], "lot_d": [6.5, 8.5], "gap": [3.0, 6.0], "floors": [1, 2],
				"stable": Vector2(-58, 62), "centre": "village_green",
				"stream": [Vector2(140, -900), Vector2(70, -260), Vector2(46, -70), Vector2(50, 40),
					Vector2(34, 150), Vector2(80, 420), Vector2(40, 900)],
				"mill": Vector2(62, -16)},
		},
	]
	return _all


static func get_def(id: String) -> Dictionary:
	id = canonical(id)
	for d in all():
		if d.id == id:
			return d
	return all()[0]


static func index_of(id: String) -> int:
	id = canonical(id)
	var a := all()
	for i in a.size():
		if a[i].id == id:
			return i
	return 0


## The world after this one, or "" for the last.
static func next_of(id: String) -> String:
	var i := index_of(id)
	return all()[i + 1].id if i + 1 < all().size() else ""
