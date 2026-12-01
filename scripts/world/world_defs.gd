class_name WorldDefs
## Static description of every realm. Add a realm by appending a dictionary here;
## terrain, palette, weather, scatter, races and lore all read from it.
##
## Each realm is 4 km x 4 km of rideable land (16 km²) ringed by mountains.


static func all() -> Array[Dictionary]:
	return [
		{
			"id": "verdant_steppe",
			"ground": ["forrest_ground_01", "aerial_grass_rock", "rocky_terrain_02"],
			"name": "Verdant Steppe",
			"subtitle": "Where the wind remembers",
			"seed": 20261130,
			# terrain
			"hill_amp": 26.0, "hill_freq": 1.0 / 520.0, "swell_amp": 5.0, "detail_amp": 0.9,
			"terrace": 0.0, "river_depth": 0.0, "water": false, "mount_amp": 420.0,
			# palette (linear albedo)
			"c_lush": Color(0.070, 0.150, 0.022), "c_meadow": Color(0.150, 0.215, 0.045),
			"c_straw": Color(0.400, 0.315, 0.120), "c_soil": Color(0.090, 0.070, 0.040),
			"c_rock": Color(0.150, 0.145, 0.135), "c_alpine": Color(0.105, 0.125, 0.065),
			"dry_bias": 0.0,
			# atmosphere
			"zenith": Color(0.20, 0.42, 0.78), "horizon": Color(0.70, 0.80, 0.90),
			"fog_density": 0.00055, "cloud_cover": 0.42,
			"weather": ["clear", "clear", "breezy", "cloudy", "rain"],
			# life
			"grass_density": 1.0, "grass_height": 1.0, "shrubs": 7, "rocks": 1.4, "trees": 0.35, "pines": 0.0,
			"surface": "grass", "snowline": 260.0,
		},
		{
			"id": "pine_highlands",
			"ground": ["leaves_forest_ground", "aerial_grass_rock", "mossy_rock"],
			"name": "Pine Highlands",
			"subtitle": "Rivers that sing beneath the snow",
			"seed": 77310,
			"hill_amp": 58.0, "hill_freq": 1.0 / 640.0, "swell_amp": 9.0, "detail_amp": 1.2,
			"terrace": 0.0, "river_depth": 7.0, "water": true, "mount_amp": 520.0,
			"c_lush": Color(0.045, 0.110, 0.025), "c_meadow": Color(0.085, 0.150, 0.040),
			"c_straw": Color(0.210, 0.200, 0.090), "c_soil": Color(0.070, 0.055, 0.035),
			"c_rock": Color(0.160, 0.160, 0.165), "c_alpine": Color(0.080, 0.105, 0.060),
			"dry_bias": -0.25,
			"zenith": Color(0.16, 0.36, 0.72), "horizon": Color(0.66, 0.76, 0.86),
			"fog_density": 0.0009, "cloud_cover": 0.52,
			"weather": ["clear", "cloudy", "mist", "rain", "snow"],
			"grass_density": 0.8, "grass_height": 0.8, "shrubs": 4, "rocks": 2.2, "trees": 0.2, "pines": 9.0,
			"surface": "dirt", "snowline": 150.0,
		},
		{
			"id": "ember_canyons",
			"ground": ["red_laterite_soil_stones", "aerial_sand", "sandstone_cracks"],
			"name": "Ember Canyons",
			"subtitle": "The stone burns with old light",
			"seed": 9187,
			"hill_amp": 70.0, "hill_freq": 1.0 / 700.0, "swell_amp": 4.0, "detail_amp": 0.6,
			"terrace": 5.0, "river_depth": 4.0, "water": false, "mount_amp": 360.0,
			"c_lush": Color(0.200, 0.140, 0.050), "c_meadow": Color(0.300, 0.190, 0.080),
			"c_straw": Color(0.460, 0.300, 0.140), "c_soil": Color(0.300, 0.120, 0.055),
			"c_rock": Color(0.380, 0.150, 0.075), "c_alpine": Color(0.330, 0.170, 0.080),
			"dry_bias": 0.45,
			"zenith": Color(0.22, 0.42, 0.74), "horizon": Color(0.86, 0.78, 0.68),
			"fog_density": 0.0006, "cloud_cover": 0.22,
			"weather": ["clear", "clear", "hot", "dust", "clear"],
			"grass_density": 0.35, "grass_height": 0.7, "shrubs": 3, "rocks": 3.0, "trees": 0.05, "pines": 0.0,
			"surface": "sand",
		},
	]


static func get_def(id: String) -> Dictionary:
	for d in all():
		if d.id == id:
			return d
	return all()[0]


static func index_of(id: String) -> int:
	var a := all()
	for i in a.size():
		if a[i].id == id:
			return i
	return 0
